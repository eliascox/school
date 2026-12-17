-- =============================================================================
-- Baraitali High School Management System — Supabase PostgreSQL 17 Schema & RLS
-- Complete 40-table Hybrid Relational + JSONB Architecture with 4-Role RBAC
-- Roles (stored strictly in server-controlled JWT app_metadata):
--   super_admin | admin | accounts | teacher | public (anon)
-- =============================================================================

-- 1. Private Security Helper Schema (non-exposed via Data API)
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

create or replace function private.current_app_role()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select auth.jwt() -> 'app_metadata' ->> 'role'),
    ''
  );
$$;

create or replace function private.current_teacher_id()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select auth.jwt() -> 'app_metadata' ->> 'teacherId'),
    ''
  );
$$;

create or replace function private.current_account_id()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select auth.jwt() -> 'app_metadata' ->> 'accountId'),
    ''
  );
$$;

create or replace function private.is_super_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.current_app_role() = 'super_admin';
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.current_app_role() in ('super_admin', 'admin');
$$;

create or replace function private.is_accounts()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.current_app_role() in ('super_admin', 'admin', 'accounts');
$$;

create or replace function private.is_teacher()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.current_app_role() = 'teacher';
$$;

create or replace function private.is_academic_staff()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.current_app_role() in ('super_admin', 'admin', 'teacher');
$$;

create or replace function private.is_staff()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.current_app_role() in ('super_admin', 'admin', 'accounts', 'teacher');
$$;

-- =============================================================================
-- 2. Immutable Audit & Column-Level RBAC Guard Trigger Functions
-- =============================================================================

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.id := old.id;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.guard_student_role_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_role text;
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  v_role := private.current_app_role();
  if v_role in ('super_admin', 'admin') then
    return new;
  end if;

  if v_role = 'accounts' then
    if (
      new.roll_norm is distinct from old.roll_norm or
      new.grade_key is distinct from old.grade_key or
      new.section_norm is distinct from old.section_norm or
      new.group_key is distinct from old.group_key or
      (new.data - array['isStipend','stipendCategory','stipendStatus','stipendAmount','stipendAccountNo','updatedAt','schoolId'])
        is distinct from
      (old.data - array['isStipend','stipendCategory','stipendStatus','stipendAmount','stipendAccountNo','updatedAt','schoolId'])
    ) then
      raise exception 'Accounts role may only update student stipend fields' using errcode = '42501';
    end if;
    return new;
  end if;

  if v_role = 'teacher' then
    if (
      new.roll_norm is distinct from old.roll_norm or
      new.grade_key is distinct from old.grade_key or
      new.section_norm is distinct from old.section_norm or
      new.group_key is distinct from old.group_key or
      (new.data - array['phone','mobile','guardianPhone','currentAddress','permanentAddress','address','bloodGroup','dob','photo','photoUrl','updatedAt','schoolId'])
        is distinct from
      (old.data - array['phone','mobile','guardianPhone','currentAddress','permanentAddress','address','bloodGroup','dob','photo','photoUrl','updatedAt','schoolId'])
    ) then
      raise exception 'Teacher role may only update student contact and demographic fields' using errcode = '42501';
    end if;
    return new;
  end if;

  raise exception 'Unauthorized student update' using errcode = '42501';
end;
$$;

create or replace function private.guard_revoked_certificate()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.status in ('cancelled', 'revoked') and coalesce(new.status, '') <> old.status then
    raise exception 'Cancelled or revoked certificates cannot change status' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function private.guard_public_online_application()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user not in ('postgres', 'service_role', 'supabase_admin') and not private.is_admin() then
    new.status := 'pending';
    new.data := (coalesce(new.data, '{}'::jsonb) - array['adminRemarks', 'reviewedBy', 'reviewedAt', 'approvedBy'])
                || jsonb_build_object('status', 'pending');
  end if;
  return new;
end;
$$;

-- =============================================================================
-- 3. Core Institutional Tables (40 Tables)
-- =============================================================================

-- 3.1 settings
create table if not exists public.settings (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.settings enable row level security;

-- 3.2 landing_page
create table if not exists public.landing_page (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.landing_page enable row level security;

-- 3.3 classes
create table if not exists public.classes (
  id text primary key,
  code text not null default '',
  grade_number integer not null default 99,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_classes_grade_number on public.classes (grade_number asc);
alter table public.classes enable row level security;

-- 3.4 notices
create table if not exists public.notices (
  id text primary key,
  is_pinned boolean not null default false,
  published_at timestamptz not null default now(),
  category text not null default 'general',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_notices_pin_pub on public.notices (is_pinned desc, published_at desc);
alter table public.notices enable row level security;

-- 3.5 exam_setup
create table if not exists public.exam_setup (
  id text primary key,
  title text not null default '',
  is_active boolean not null default true,
  is_default boolean not null default false,
  is_published boolean not null default false,
  publish_max_fail_count integer,
  show_online_marksheet boolean not null default false,
  special_considered_map jsonb not null default '{}'::jsonb,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_exam_setup_published on public.exam_setup (is_published, is_active);
alter table public.exam_setup enable row level security;

-- 3.6 curriculum_subjects
create table if not exists public.curriculum_subjects (
  id text primary key,
  code text not null default '',
  grade_key text not null default '',
  group_key text not null default 'general',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_curriculum_grade_group on public.curriculum_subjects (grade_key, group_key);
alter table public.curriculum_subjects enable row level security;

-- 3.7 academic_data
create table if not exists public.academic_data (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.academic_data enable row level security;

-- 3.8 result_views
create table if not exists public.result_views (
  id text primary key default 'global',
  total_views bigint not null default 0,
  unique_visitors bigint not null default 0,
  eligible_views bigint not null default 0,
  withheld_views bigint not null default 0,
  per_exam jsonb not null default '{}'::jsonb,
  last_viewed_at timestamptz,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.result_views enable row level security;

-- 3.9 workspace_config
create table if not exists public.workspace_config (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.workspace_config enable row level security;

-- 3.10 staff_accounts (strictly server service_role only)
create table if not exists public.staff_accounts (
  id text primary key,
  username_lower text not null default '',
  mobile_norm text not null default '',
  email_lower text not null default '',
  role text not null default 'admin',
  active boolean not null default true,
  status text not null default 'active',
  password_hash text not null default '',
  last_login_at timestamptz,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_staff_accounts_username on public.staff_accounts (username_lower);
create index if not exists idx_staff_accounts_mobile on public.staff_accounts (mobile_norm);
create index if not exists idx_staff_accounts_email on public.staff_accounts (email_lower);
alter table public.staff_accounts enable row level security;

-- 3.11 teachers
create table if not exists public.teachers (
  id text primary key,
  mobile_norm text not null default '',
  email_lower text not null default '',
  status text not null default 'active',
  staff_category text not null default 'teacher',
  signature_url text not null default '',
  photo_url text not null default '',
  password_hash text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_teachers_mobile on public.teachers (mobile_norm);
create index if not exists idx_teachers_email on public.teachers (email_lower);
create index if not exists idx_teachers_status_cat on public.teachers (status, staff_category);
alter table public.teachers enable row level security;

-- 3.12 students
create table if not exists public.students (
  id text primary key,
  roll_norm text not null default '',
  grade_key text not null default '',
  section_norm text not null default 'A',
  group_key text not null default 'general',
  gender_bucket text not null default '',
  religion text not null default 'islam',
  mobile_norm text not null default '',
  is_stipend boolean not null default false,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_students_grade_group_roll on public.students (grade_key, group_key, roll_norm);
create index if not exists idx_students_grade_roll on public.students (grade_key, roll_norm);
create index if not exists idx_students_grade_section on public.students (grade_key, section_norm);
create index if not exists idx_students_mobile on public.students (mobile_norm);
alter table public.students enable row level security;

-- 3.13 exam_marks
create table if not exists public.exam_marks (
  id text primary key,
  storage_key text not null unique,
  exam_title text not null default '',
  grade_key text not null default '',
  section_norm text not null default '',
  group_key text not null default 'general',
  subject_name text not null default '',
  value_text text not null default '[]',
  rows_json jsonb not null default '[]'::jsonb,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_exam_marks_grade_scope on public.exam_marks (grade_key, section_norm, group_key);
create index if not exists idx_exam_marks_exam_title on public.exam_marks (exam_title);
create index if not exists idx_exam_marks_rows_gin on public.exam_marks using gin (rows_json jsonb_path_ops);
alter table public.exam_marks enable row level security;

-- 3.14 attendance_records
create table if not exists public.attendance_records (
  id text primary key,
  storage_key text not null unique,
  grade_key text not null default '',
  section_norm text not null default '',
  record_date text not null default '',
  value_text text not null default '{}',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_attendance_grade_date on public.attendance_records (grade_key, record_date);
alter table public.attendance_records enable row level security;

-- 3.15 certificates
create table if not exists public.certificates (
  id text primary key,
  student_id text not null default '',
  verification_code_lower text not null default '',
  ref_no_lower text not null default '',
  cert_type text not null default '',
  status text not null default 'active',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_certificates_verification_code on public.certificates (verification_code_lower);
create index if not exists idx_certificates_ref_no on public.certificates (ref_no_lower);
create index if not exists idx_certificates_student_id on public.certificates (student_id);
alter table public.certificates enable row level security;

-- 3.16 ssc_testimonials
create table if not exists public.ssc_testimonials (
  id text primary key,
  student_id text not null default '',
  verification_code_lower text not null default '',
  ref_no_lower text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_ssc_testimonials_ver_code on public.ssc_testimonials (verification_code_lower);
create index if not exists idx_ssc_testimonials_ref_no on public.ssc_testimonials (ref_no_lower);
alter table public.ssc_testimonials enable row level security;

-- 3.17 online_applications
create table if not exists public.online_applications (
  id text primary key,
  app_id_lower text not null default '',
  mobile_norm text not null default '',
  applied_class text not null default '',
  status text not null default 'pending',
  applied_at timestamptz not null default now(),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_online_apps_app_id on public.online_applications (app_id_lower);
create index if not exists idx_online_apps_mobile on public.online_applications (mobile_norm);
create index if not exists idx_online_apps_status on public.online_applications (status, applied_at desc);
alter table public.online_applications enable row level security;

-- 3.18 fee_invoices
create table if not exists public.fee_invoices (
  id text primary key,
  student_id text not null default '',
  status text not null default '',
  month_key text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_fee_invoices_student on public.fee_invoices (student_id, status);
alter table public.fee_invoices enable row level security;

-- 3.19 fee_ledgers
create table if not exists public.fee_ledgers (
  id text primary key,
  student_id text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_fee_ledgers_student on public.fee_ledgers (student_id);
alter table public.fee_ledgers enable row level security;

-- 3.20 payroll_records
create table if not exists public.payroll_records (
  id text primary key,
  teacher_id text not null default '',
  month_key text not null default '',
  status text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_payroll_teacher_month on public.payroll_records (teacher_id, month_key);
alter table public.payroll_records enable row level security;

-- 3.21 expense_records
create table if not exists public.expense_records (
  id text primary key,
  category text not null default '',
  expense_date text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_expense_date on public.expense_records (expense_date desc);
alter table public.expense_records enable row level security;

-- 3.22 ledger_records
create table if not exists public.ledger_records (
  id text primary key,
  entry_type text not null default '',
  entry_date text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_ledger_date on public.ledger_records (entry_date desc);
alter table public.ledger_records enable row level security;

-- 3.23 stipend_students
create table if not exists public.stipend_students (
  id text primary key,
  student_id text not null default '',
  status text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_stipend_student_id on public.stipend_students (student_id);
alter table public.stipend_students enable row level security;

-- 3.24 fee_payment_transactions
create table if not exists public.fee_payment_transactions (
  id text primary key,
  student_id text not null default '',
  receipt_id_lower text not null default '',
  trx_id_lower text not null default '',
  status text not null default 'pending',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_fee_tx_receipt_id on public.fee_payment_transactions (receipt_id_lower);
create index if not exists idx_fee_tx_trx_id on public.fee_payment_transactions (trx_id_lower);
create index if not exists idx_fee_tx_student_id on public.fee_payment_transactions (student_id);
alter table public.fee_payment_transactions enable row level security;

-- 3.25 teacher_leaves
create table if not exists public.teacher_leaves (
  id text primary key,
  teacher_id text not null default '',
  status text not null default 'pending',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_teacher_leaves_teacher on public.teacher_leaves (teacher_id, status);
alter table public.teacher_leaves enable row level security;

-- 3.26 class_routines
create table if not exists public.class_routines (
  id text primary key,
  grade_key text not null default '',
  section_norm text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_class_routines_grade on public.class_routines (grade_key, section_norm);
alter table public.class_routines enable row level security;

-- 3.27 routine_substitutions
create table if not exists public.routine_substitutions (
  id text primary key,
  sub_date text not null default '',
  teacher_id text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_routine_subs_date on public.routine_substitutions (sub_date desc);
alter table public.routine_substitutions enable row level security;

-- 3.28 exam_seat_plans
create table if not exists public.exam_seat_plans (
  id text primary key,
  exam_id text not null default '',
  student_id text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_exam_seat_plans_exam on public.exam_seat_plans (exam_id);
alter table public.exam_seat_plans enable row level security;

-- 3.29 homework_assignments
create table if not exists public.homework_assignments (
  id text primary key,
  grade_key text not null default '',
  section_norm text not null default '',
  teacher_id text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_homework_grade on public.homework_assignments (grade_key, section_norm);
alter table public.homework_assignments enable row level security;

-- 3.30 library_books
create table if not exists public.library_books (
  id text primary key,
  category text not null default '',
  isbn text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_library_books_category on public.library_books (category);
alter table public.library_books enable row level security;

-- 3.31 library_loans
create table if not exists public.library_loans (
  id text primary key,
  book_id text not null default '',
  borrower_id text not null default '',
  status text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_library_loans_book on public.library_loans (book_id, status);
alter table public.library_loans enable row level security;

-- 3.32 transport_routes
create table if not exists public.transport_routes (
  id text primary key,
  route_code text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.transport_routes enable row level security;

-- 3.33 hostel_allocations
create table if not exists public.hostel_allocations (
  id text primary key,
  student_id text not null default '',
  hostel_name text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_hostel_student_id on public.hostel_allocations (student_id);
alter table public.hostel_allocations enable row level security;

-- 3.34 alumni_archive
create table if not exists public.alumni_archive (
  id text primary key,
  student_id text not null default '',
  passing_year text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_alumni_passing_year on public.alumni_archive (passing_year desc);
alter table public.alumni_archive enable row level security;

-- 3.35 sms_gateway (admin/super_admin only; secrets masked by server API)
create table if not exists public.sms_gateway (
  id text primary key,
  provider text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.sms_gateway enable row level security;

-- 3.36 otp_challenges (strictly server service_role only)
create table if not exists public.otp_challenges (
  id text primary key,
  phone_norm text not null default '',
  role text not null default '',
  attempts integer not null default 0,
  consumed boolean not null default false,
  expires_at timestamptz,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_otp_challenges_phone on public.otp_challenges (phone_norm, expires_at desc);
alter table public.otp_challenges enable row level security;

-- 3.37 sms_logs
create table if not exists public.sms_logs (
  id text primary key,
  mobile_norm text not null default '',
  recipient_category text not null default '',
  status text not null default '',
  sms_count integer not null default 1,
  sent_at timestamptz not null default now(),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_sms_logs_sent_at on public.sms_logs (sent_at desc);
create index if not exists idx_sms_logs_mobile on public.sms_logs (mobile_norm);
alter table public.sms_logs enable row level security;

-- 3.38 audit_logs
create table if not exists public.audit_logs (
  id text primary key,
  action text not null default '',
  category text not null default 'SYSTEM',
  performed_by text not null default '',
  target_id text not null default '',
  severity text not null default 'info',
  status text not null default 'SUCCESS',
  details text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_category_created on public.audit_logs (category, created_at desc);
alter table public.audit_logs enable row level security;

-- 3.39 fcm_tokens
create table if not exists public.fcm_tokens (
  id text primary key,
  uid text not null default '',
  role text not null default 'guardian',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_fcm_tokens_uid on public.fcm_tokens (uid);
alter table public.fcm_tokens enable row level security;

-- 3.40 system_health (maps legacy _system_health)
create table if not exists public.system_health (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.system_health enable row level security;

-- =============================================================================
-- 4. Attach Immutable Timestamp & Column-Guard Triggers
-- =============================================================================

do $$
declare
  t text;
  all_tables text[] := array[
    'settings','landing_page','classes','notices','exam_setup','curriculum_subjects',
    'academic_data','result_views','workspace_config','staff_accounts','teachers',
    'students','exam_marks','attendance_records','certificates','ssc_testimonials',
    'online_applications','fee_invoices','fee_ledgers','payroll_records',
    'expense_records','ledger_records','stipend_students','fee_payment_transactions',
    'teacher_leaves','class_routines','routine_substitutions','exam_seat_plans',
    'homework_assignments','library_books','library_loans','transport_routes',
    'hostel_allocations','alumni_archive','sms_gateway','otp_challenges',
    'sms_logs','audit_logs','fcm_tokens','system_health'
  ];
begin
  foreach t in array all_tables loop
    execute format('drop trigger if exists trg_%I_touch_updated_at on public.%I;', t, t);
    execute format(
      'create trigger trg_%I_touch_updated_at before update on public.%I for each row execute function private.touch_updated_at();',
      t, t
    );
  end loop;
end $$;

drop trigger if exists trg_students_guard_role_columns on public.students;
create trigger trg_students_guard_role_columns
  before update on public.students
  for each row execute function private.guard_student_role_columns();

drop trigger if exists trg_certificates_guard_revoked on public.certificates;
create trigger trg_certificates_guard_revoked
  before update on public.certificates
  for each row execute function private.guard_revoked_certificate();

drop trigger if exists trg_online_apps_guard_public on public.online_applications;
create trigger trg_online_apps_guard_public
  before insert on public.online_applications
  for each row execute function private.guard_public_online_application();

-- =============================================================================
-- 5. Table Grants & 4-Role Row Level Security Policies
--    (One policy per operation/role, wrapped in SELECT for InitPlan caching)
-- =============================================================================

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.settings, public.landing_page, public.classes, public.notices,
  public.exam_setup, public.curriculum_subjects, public.academic_data, public.result_views,
  public.routine_substitutions, public.homework_assignments, public.certificates,
  public.fee_payment_transactions to anon;
grant insert on public.online_applications to anon;

-- Explicitly revoke direct Data API privileges on server-only credential tables
revoke all on public.staff_accounts, public.otp_challenges from anon, authenticated;

-- 5.1 settings ('general' readable by public/staff; admin CRUD)
create policy "settings_select" on public.settings
  for select to anon, authenticated
  using (id = 'general' or (select private.is_admin()));
create policy "settings_insert" on public.settings
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "settings_update" on public.settings
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "settings_delete" on public.settings
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.2 landing_page ('published' readable by public/staff; admin CRUD)
create policy "landing_page_select" on public.landing_page
  for select to anon, authenticated
  using (id = 'published' or (select private.is_admin()));
create policy "landing_page_insert" on public.landing_page
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "landing_page_update" on public.landing_page
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "landing_page_delete" on public.landing_page
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.3 classes (public read; admin CRUD)
create policy "classes_select" on public.classes
  for select to anon, authenticated
  using (true);
create policy "classes_insert" on public.classes
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "classes_update" on public.classes
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "classes_delete" on public.classes
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.4 notices (public read; academic staff CRUD)
create policy "notices_select" on public.notices
  for select to anon, authenticated
  using (true);
create policy "notices_insert" on public.notices
  for insert to authenticated
  with check ((select private.is_academic_staff()));
create policy "notices_update" on public.notices
  for update to authenticated
  using ((select private.is_academic_staff()))
  with check ((select private.is_academic_staff()));
create policy "notices_delete" on public.notices
  for delete to authenticated
  using ((select private.is_academic_staff()));

-- 5.5 exam_setup (public read; admin CRUD)
create policy "exam_setup_select" on public.exam_setup
  for select to anon, authenticated
  using (true);
create policy "exam_setup_insert" on public.exam_setup
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "exam_setup_update" on public.exam_setup
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "exam_setup_delete" on public.exam_setup
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.6 curriculum_subjects (public read; admin CRUD)
create policy "curriculum_subjects_select" on public.curriculum_subjects
  for select to anon, authenticated
  using (true);
create policy "curriculum_subjects_insert" on public.curriculum_subjects
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "curriculum_subjects_update" on public.curriculum_subjects
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "curriculum_subjects_delete" on public.curriculum_subjects
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.7 academic_data (4 public docs + staff read; admin CRUD; teacher write omr_store)
create policy "academic_data_select" on public.academic_data
  for select to anon, authenticated
  using (
    id in ('exam_setup', 'curriculum_subjects', 'session_setup', 'class_routines', 'result_views')
    or (select private.is_staff())
  );
create policy "academic_data_insert" on public.academic_data
  for insert to authenticated
  with check (
    (select private.is_admin())
    or ((select private.is_teacher()) and id = 'omr_store')
  );
create policy "academic_data_update" on public.academic_data
  for update to authenticated
  using (
    (select private.is_admin())
    or ((select private.is_teacher()) and id = 'omr_store')
  )
  with check (
    (select private.is_admin())
    or ((select private.is_teacher()) and id = 'omr_store')
  );
create policy "academic_data_delete" on public.academic_data
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.8 result_views (public read aggregate counters; admin write)
create policy "result_views_select" on public.result_views
  for select to anon, authenticated
  using (true);
create policy "result_views_insert" on public.result_views
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "result_views_update" on public.result_views
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "result_views_delete" on public.result_views
  for delete to authenticated
  using ((select private.is_super_admin()));

-- 5.9 workspace_config (staff read; admin + accounts finance/payroll write; super_admin delete)
create policy "workspace_config_select" on public.workspace_config
  for select to authenticated
  using ((select private.is_staff()));
create policy "workspace_config_insert" on public.workspace_config
  for insert to authenticated
  with check (
    (select private.is_admin())
    or ((select private.is_accounts()) and id in ('finance_config', 'payroll_profiles'))
  );
create policy "workspace_config_update" on public.workspace_config
  for update to authenticated
  using (
    (select private.is_admin())
    or ((select private.is_accounts()) and id in ('finance_config', 'payroll_profiles'))
  )
  with check (
    (select private.is_admin())
    or ((select private.is_accounts()) and id in ('finance_config', 'payroll_profiles'))
  );
create policy "workspace_config_delete" on public.workspace_config
  for delete to authenticated
  using ((select private.is_super_admin()));

-- 5.10 staff_accounts & otp_challenges (zero client access; service_role only)
create policy "staff_accounts_deny_client" on public.staff_accounts
  for all to anon, authenticated
  using (false)
  with check (false);

create policy "otp_challenges_deny_client" on public.otp_challenges
  for all to anon, authenticated
  using (false)
  with check (false);

-- 5.11 teachers (admin & accounts read; teacher reads own profile; admin CRUD)
create policy "teachers_select" on public.teachers
  for select to authenticated
  using (
    (select private.is_accounts())
    or ((select private.is_teacher()) and id = (select private.current_teacher_id()))
  );
create policy "teachers_insert" on public.teachers
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "teachers_update" on public.teachers
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "teachers_delete" on public.teachers
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.12 students (staff read; admin CRUD; accounts/teacher scoped update via trigger)
create policy "students_select" on public.students
  for select to authenticated
  using ((select private.is_staff()));
create policy "students_insert" on public.students
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "students_update" on public.students
  for update to authenticated
  using ((select private.is_staff()))
  with check ((select private.is_staff()));
create policy "students_delete" on public.students
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.13 exam_marks (staff read; academic staff create/update; admin delete)
create policy "exam_marks_select" on public.exam_marks
  for select to authenticated
  using ((select private.is_staff()));
create policy "exam_marks_insert" on public.exam_marks
  for insert to authenticated
  with check ((select private.is_academic_staff()));
create policy "exam_marks_update" on public.exam_marks
  for update to authenticated
  using ((select private.is_academic_staff()))
  with check ((select private.is_academic_staff()));
create policy "exam_marks_delete" on public.exam_marks
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.14 attendance_records (staff read; academic staff create/update; admin delete)
create policy "attendance_records_select" on public.attendance_records
  for select to authenticated
  using ((select private.is_staff()));
create policy "attendance_records_insert" on public.attendance_records
  for insert to authenticated
  with check ((select private.is_academic_staff()));
create policy "attendance_records_update" on public.attendance_records
  for update to authenticated
  using ((select private.is_academic_staff()))
  with check ((select private.is_academic_staff()));
create policy "attendance_records_delete" on public.attendance_records
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.15 certificates (staff list/read; public verification goes via sanitized /api/public/verify)
create policy "certificates_select" on public.certificates
  for select to authenticated
  using ((select private.is_staff()));
create policy "certificates_insert" on public.certificates
  for insert to authenticated
  with check ((select private.is_academic_staff()));
create policy "certificates_update" on public.certificates
  for update to authenticated
  using ((select private.is_academic_staff()))
  with check ((select private.is_academic_staff()));
create policy "certificates_delete" on public.certificates
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.16 ssc_testimonials (admin CRUD)
create policy "ssc_testimonials_select" on public.ssc_testimonials
  for select to authenticated
  using ((select private.is_admin()));
create policy "ssc_testimonials_insert" on public.ssc_testimonials
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "ssc_testimonials_update" on public.ssc_testimonials
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "ssc_testimonials_delete" on public.ssc_testimonials
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.17 online_applications (public insert pending; admin read/update/delete)
create policy "online_applications_select" on public.online_applications
  for select to authenticated
  using ((select private.is_admin()));
create policy "online_applications_insert" on public.online_applications
  for insert to anon, authenticated
  with check (status = 'pending' or (select private.is_admin()));
create policy "online_applications_update" on public.online_applications
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "online_applications_delete" on public.online_applications
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.18 Financial Tables (Accounts + Admin + Super Admin CRUD)
do $$
declare
  ft text;
  fin_tables text[] := array[
    'fee_invoices','fee_ledgers','payroll_records','expense_records',
    'ledger_records','stipend_students','fee_payment_transactions'
  ];
begin
  foreach ft in array fin_tables loop
    execute format(
      'create policy "%I_select" on public.%I for select to authenticated using ((select private.is_accounts()));',
      ft, ft
    );
    execute format(
      'create policy "%I_insert" on public.%I for insert to authenticated with check ((select private.is_accounts()));',
      ft, ft
    );
    execute format(
      'create policy "%I_update" on public.%I for update to authenticated using ((select private.is_accounts())) with check ((select private.is_accounts()));',
      ft, ft
    );
    execute format(
      'create policy "%I_delete" on public.%I for delete to authenticated using ((select private.is_accounts()));',
      ft, ft
    );
  end loop;
end $$;

-- 5.19 teacher_leaves (admin all; teacher own read/insert pending/delete pending)
create policy "teacher_leaves_select" on public.teacher_leaves
  for select to authenticated
  using (
    (select private.is_admin())
    or ((select private.is_teacher()) and teacher_id = (select private.current_teacher_id()))
  );
create policy "teacher_leaves_insert" on public.teacher_leaves
  for insert to authenticated
  with check (
    (select private.is_admin())
    or (
      (select private.is_teacher())
      and teacher_id = (select private.current_teacher_id())
      and lower(status) = 'pending'
    )
  );
create policy "teacher_leaves_update" on public.teacher_leaves
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "teacher_leaves_delete" on public.teacher_leaves
  for delete to authenticated
  using (
    (select private.is_admin())
    or (
      (select private.is_teacher())
      and teacher_id = (select private.current_teacher_id())
      and lower(status) = 'pending'
    )
  );

-- 5.20 class_routines, exam_seat_plans, transport_routes, hostel_allocations, system_health (staff read; admin CRUD)
do $$
declare
  st text;
  staff_read_admin_write text[] := array[
    'class_routines','exam_seat_plans','transport_routes','hostel_allocations','system_health'
  ];
begin
  foreach st in array staff_read_admin_write loop
    execute format(
      'create policy "%I_select" on public.%I for select to authenticated using ((select private.is_staff()));',
      st, st
    );
    execute format(
      'create policy "%I_insert" on public.%I for insert to authenticated with check ((select private.is_admin()));',
      st, st
    );
    execute format(
      'create policy "%I_update" on public.%I for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));',
      st, st
    );
    execute format(
      'create policy "%I_delete" on public.%I for delete to authenticated using ((select private.is_admin()));',
      st, st
    );
  end loop;
end $$;

-- 5.21 routine_substitutions & homework_assignments (public read; academic staff create/update)
create policy "routine_substitutions_select" on public.routine_substitutions
  for select to anon, authenticated
  using (true);
create policy "routine_substitutions_insert" on public.routine_substitutions
  for insert to authenticated
  with check ((select private.is_academic_staff()));
create policy "routine_substitutions_update" on public.routine_substitutions
  for update to authenticated
  using ((select private.is_academic_staff()))
  with check ((select private.is_academic_staff()));
create policy "routine_substitutions_delete" on public.routine_substitutions
  for delete to authenticated
  using ((select private.is_admin()));

create policy "homework_assignments_select" on public.homework_assignments
  for select to anon, authenticated
  using (true);
create policy "homework_assignments_insert" on public.homework_assignments
  for insert to authenticated
  with check ((select private.is_academic_staff()));
create policy "homework_assignments_update" on public.homework_assignments
  for update to authenticated
  using ((select private.is_academic_staff()))
  with check ((select private.is_academic_staff()));
create policy "homework_assignments_delete" on public.homework_assignments
  for delete to authenticated
  using ((select private.is_academic_staff()));

-- 5.22 library_books & library_loans
create policy "library_books_select" on public.library_books
  for select to authenticated
  using ((select private.is_staff()));
create policy "library_books_insert" on public.library_books
  for insert to authenticated
  with check ((select private.is_academic_staff()));
create policy "library_books_update" on public.library_books
  for update to authenticated
  using ((select private.is_academic_staff()))
  with check ((select private.is_academic_staff()));
create policy "library_books_delete" on public.library_books
  for delete to authenticated
  using ((select private.is_admin()));

create policy "library_loans_select" on public.library_loans
  for select to authenticated
  using ((select private.is_academic_staff()));
create policy "library_loans_insert" on public.library_loans
  for insert to authenticated
  with check ((select private.is_academic_staff()));
create policy "library_loans_update" on public.library_loans
  for update to authenticated
  using ((select private.is_academic_staff()))
  with check ((select private.is_academic_staff()));
create policy "library_loans_delete" on public.library_loans
  for delete to authenticated
  using ((select private.is_admin()));

-- 5.23 alumni_archive & sms_gateway
create policy "alumni_archive_select" on public.alumni_archive
  for select to authenticated
  using ((select private.is_admin()));
create policy "alumni_archive_insert" on public.alumni_archive
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "alumni_archive_update" on public.alumni_archive
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "alumni_archive_delete" on public.alumni_archive
  for delete to authenticated
  using ((select private.is_admin()));

create policy "sms_gateway_select" on public.sms_gateway
  for select to authenticated
  using ((select private.is_admin()));
create policy "sms_gateway_insert" on public.sms_gateway
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "sms_gateway_update" on public.sms_gateway
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "sms_gateway_delete" on public.sms_gateway
  for delete to authenticated
  using ((select private.is_super_admin()));

-- 5.24 sms_logs & audit_logs (admin read; staff append; super_admin delete)
create policy "sms_logs_select" on public.sms_logs
  for select to authenticated
  using ((select private.is_admin()));
create policy "sms_logs_insert" on public.sms_logs
  for insert to authenticated
  with check ((select private.is_staff()));
create policy "sms_logs_update" on public.sms_logs
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy "sms_logs_delete" on public.sms_logs
  for delete to authenticated
  using ((select private.is_super_admin()));

create policy "audit_logs_select" on public.audit_logs
  for select to authenticated
  using ((select private.is_admin()));
create policy "audit_logs_insert" on public.audit_logs
  for insert to authenticated
  with check ((select private.is_staff()));
create policy "audit_logs_update" on public.audit_logs
  for update to authenticated
  using ((select private.is_super_admin()))
  with check ((select private.is_super_admin()));
create policy "audit_logs_delete" on public.audit_logs
  for delete to authenticated
  using ((select private.is_super_admin()));

-- 5.25 fcm_tokens
create policy "fcm_tokens_select" on public.fcm_tokens
  for select to authenticated
  using ((select private.is_admin()) or uid = ((select auth.uid())::text));
create policy "fcm_tokens_insert" on public.fcm_tokens
  for insert to authenticated
  with check ((select private.is_admin()) or uid = ((select auth.uid())::text));
create policy "fcm_tokens_update" on public.fcm_tokens
  for update to authenticated
  using ((select private.is_admin()) or uid = ((select auth.uid())::text))
  with check ((select private.is_admin()) or uid = ((select auth.uid())::text));
create policy "fcm_tokens_delete" on public.fcm_tokens
  for delete to authenticated
  using ((select private.is_admin()) or uid = ((select auth.uid())::text));

-- =============================================================================
-- 6. Atomic Server RPCs (Result View Counter + Fast Public Student Aggregation)
-- =============================================================================

create or replace function public.increment_result_view_counters(
  p_exam_key text,
  p_is_unique boolean default false,
  p_is_withheld boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_clean_key text := coalesce(nullif(trim(p_exam_key), ''), 'default_exam');
  v_row public.result_views;
  v_payload jsonb;
begin
  insert into public.result_views (
    id,
    total_views,
    unique_visitors,
    eligible_views,
    withheld_views,
    per_exam,
    last_viewed_at,
    updated_at
  )
  values (
    'global',
    1,
    case when p_is_unique then 1 else 0 end,
    case when p_is_withheld then 0 else 1 end,
    case when p_is_withheld then 1 else 0 end,
    jsonb_build_object(v_clean_key, 1),
    now(),
    now()
  )
  on conflict (id) do update set
    total_views = public.result_views.total_views + 1,
    unique_visitors = public.result_views.unique_visitors + (case when p_is_unique then 1 else 0 end),
    eligible_views = public.result_views.eligible_views + (case when p_is_withheld then 0 else 1 end),
    withheld_views = public.result_views.withheld_views + (case when p_is_withheld then 1 else 0 end),
    per_exam = jsonb_set(
      coalesce(public.result_views.per_exam, '{}'::jsonb),
      array[v_clean_key],
      to_jsonb(coalesce((public.result_views.per_exam ->> v_clean_key)::bigint, 0) + 1),
      true
    ),
    last_viewed_at = now(),
    updated_at = now()
  returning * into v_row;

  v_payload := jsonb_build_object(
    'totalViews', v_row.total_views,
    'uniqueVisitors', v_row.unique_visitors,
    'eligibleViews', v_row.eligible_views,
    'withheldViews', v_row.withheld_views,
    'perExam', v_row.per_exam,
    'lastViewedAt', v_row.last_viewed_at
  );

  insert into public.academic_data (id, data, updated_at)
  values ('result_views', v_payload, now())
  on conflict (id) do update set
    data = excluded.data,
    updated_at = now();

  return v_payload;
end;
$$;

revoke execute on function public.increment_result_view_counters(text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.increment_result_view_counters(text, boolean, boolean) to service_role;

create or replace function public.get_public_student_counts()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'totalStudents', count(*)::int,
    'countsByGrade', jsonb_build_object(
      '6th', count(*) filter (where grade_key = '6th')::int,
      '7th', count(*) filter (where grade_key = '7th')::int,
      '8th', count(*) filter (where grade_key = '8th')::int,
      '9th', count(*) filter (where grade_key = '9th')::int,
      '10th', count(*) filter (where grade_key = '10th')::int
    ),
    'genderCounts', jsonb_build_object(
      'boys', count(*) filter (where gender_bucket = 'boys')::int,
      'girls', count(*) filter (where gender_bucket = 'girls')::int
    )
  )
  from public.students;
$$;

revoke execute on function public.get_public_student_counts() from public, anon, authenticated;
grant execute on function public.get_public_student_counts() to service_role;

-- =============================================================================
-- 7. Supabase Storage Bucket ('school-assets') & Upsert-Safe RLS Policies
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'school-assets',
  'school-assets',
  true,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif', 'application/pdf']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "school_assets_public_select" on storage.objects;
create policy "school_assets_public_select"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'school-assets');

drop policy if exists "school_assets_staff_insert" on storage.objects;
create policy "school_assets_staff_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'school-assets' and (select private.is_academic_staff()));

drop policy if exists "school_assets_staff_update" on storage.objects;
create policy "school_assets_staff_update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'school-assets' and (select private.is_academic_staff()))
  with check (bucket_id = 'school-assets' and (select private.is_academic_staff()));

drop policy if exists "school_assets_admin_delete" on storage.objects;
create policy "school_assets_admin_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'school-assets' and (select private.is_admin()));

-- =============================================================================
-- 8. Realtime Publication Registration (Idempotent)
-- =============================================================================

do $$
declare
  rt text;
  rt_tables text[] := array[
    'settings','landing_page','notices','classes','academic_data','exam_setup',
    'curriculum_subjects','students','teachers','exam_marks','attendance_records',
    'online_applications','certificates','workspace_config','fee_invoices',
    'fee_ledgers','routine_substitutions','homework_assignments','teacher_leaves'
  ];
begin
  foreach rt in array rt_tables loop
    begin
      execute format('alter publication supabase_realtime add table public.%I;', rt);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;

-- Lock down Supabase template event-trigger helper if present in public schema
do $$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rls_auto_enable'
  ) then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

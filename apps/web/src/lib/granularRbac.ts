/**
 * Full 34-Permission Granular Bilingual RBAC Catalog (11 Modules)
 * Adapted from examassist-school-php/config/auth.php for safe additive integration.
 *
 * Backward Compatibility Guarantee:
 * - `super_admin` always has all permissions.
 * - Existing accounts WITHOUT a custom `permissions` array automatically inherit
 *   `DEFAULT_ROLE_PERMISSIONS[role]`, ensuring zero sudden access lockouts.
 */

export type RbacRole = 'super_admin' | 'admin' | 'accounts' | 'teacher';

export interface PermissionItem {
  key: string;
  labelEn: string;
  labelBn: string;
}

export interface PermissionSection {
  id: string;
  titleEn: string;
  titleBn: string;
  items: PermissionItem[];
}

export const PERMISSION_SECTIONS: PermissionSection[] = [
  {
    id: 'dashboard',
    titleEn: 'Dashboard',
    titleBn: 'ড্যাশবোর্ড',
    items: [
      { key: 'dashboard_view', labelEn: 'Open the dashboard', labelBn: 'ড্যাশবোর্ড দেখা' },
    ],
  },
  {
    id: 'admission',
    titleEn: 'Admission',
    titleBn: 'ভর্তি ব্যবস্থাপনা',
    items: [
      {
        key: 'admission_settings',
        labelEn: 'Change online admission settings',
        labelBn: 'অনলাইন ভর্তি সেটিংস পরিবর্তন',
      },
      {
        key: 'admission_manage',
        labelEn: 'See and process admission applications',
        labelBn: 'ভর্তির আবেদন দেখা ও প্রক্রিয়াকরণ',
      },
    ],
  },
  {
    id: 'students',
    titleEn: 'Students',
    titleBn: 'শিক্ষার্থী ব্যবস্থাপনা',
    items: [
      { key: 'students_view', labelEn: 'See student list', labelBn: 'শিক্ষার্থী তালিকা দেখা' },
      { key: 'students_add', labelEn: 'Add new students', labelBn: 'নতুন শিক্ষার্থী যোগ করা' },
      { key: 'students_edit', labelEn: 'Change student info', labelBn: 'শিক্ষার্থীর তথ্য পরিবর্তন' },
      { key: 'students_delete', labelEn: 'Delete students', labelBn: 'শিক্ষার্থী মুছে ফেলা' },
      {
        key: 'students_import',
        labelEn: 'Import students from Excel/CSV',
        labelBn: 'এক্সেল/সিএসভি থেকে শিক্ষার্থী ইম্পোর্ট',
      },
      {
        key: 'students_bulk_add',
        labelEn: 'Add many students at once',
        labelBn: 'একসাথে অনেক শিক্ষার্থী যোগ করা',
      },
      {
        key: 'students_bulk_edit',
        labelEn: 'Edit many students at once & assign subjects',
        labelBn: 'বাল্ক এডিট ও বিষয় নির্ধারণ',
      },
      {
        key: 'settings_sessions',
        labelEn: 'Manage academic years/sessions',
        labelBn: 'শিক্ষাবর্ষ ব্যবস্থাপনা',
      },
      {
        key: 'settings_classes',
        labelEn: 'Add classes and sections',
        labelBn: 'শ্রেণি ও শাখা যোগ/সম্পাদনা',
      },
    ],
  },
  {
    id: 'subjects',
    titleEn: 'Subjects',
    titleBn: 'বিষয় ও নম্বর বণ্টন',
    items: [
      {
        key: 'subjects_marks',
        labelEn: 'Subjects & Marks (add subjects, full marks, pass rules)',
        labelBn: 'বিষয় ও নম্বর বণ্টন',
      },
      {
        key: 'subjects_assign_teacher',
        labelEn: 'Assign teacher to subjects',
        labelBn: 'বিষয়ে শিক্ষক নির্ধারণ',
      },
    ],
  },
  {
    id: 'attendance',
    titleEn: 'Attendance',
    titleBn: 'উপস্থিতি ও হাজিরা',
    items: [
      {
        key: 'attendance_take',
        labelEn: 'Take daily attendance (web & Teacher App)',
        labelBn: 'দৈনিক হাজিরা গ্রহণ (ওয়েব ও টিচার অ্যাপ)',
      },
      {
        key: 'attendance_records',
        labelEn: 'View attendance records & statements',
        labelBn: 'হাজিরা খাতা ও শিক্ষার্থী বিবরণী দেখা',
      },
      {
        key: 'attendance_summary',
        labelEn: 'Manage yearly attendance summary',
        labelBn: 'বার্ষিক হাজিরা সারাংশ ব্যবস্থাপনা',
      },
      {
        key: 'attendance_machine',
        labelEn: 'Configure attendance machine & student IDs',
        labelBn: 'হাজিরা মেশিন ও আইডি সেটআপ',
      },
    ],
  },
  {
    id: 'exams',
    titleEn: 'Exams & Marks',
    titleBn: 'পরীক্ষা ও নম্বর',
    items: [
      { key: 'exams_manage', labelEn: 'See and manage exams', labelBn: 'পরীক্ষা দেখা ও ব্যবস্থাপনা' },
      {
        key: 'exam_routine',
        labelEn: 'Create and print exam routines',
        labelBn: 'পরীক্ষার রুটিন তৈরি ও প্রিন্ট',
      },
      { key: 'exam_mark_input', labelEn: 'Enter marks', labelBn: 'নম্বর এন্ট্রি করা' },
      {
        key: 'exam_mark_manage',
        labelEn: 'Edit or delete entered marks',
        labelBn: 'এন্ট্রিকৃত নম্বর সম্পাদনা বা মুছে ফেলা',
      },
    ],
  },
  {
    id: 'results',
    titleEn: 'Results',
    titleBn: 'ফলাফল',
    items: [
      { key: 'results_view', labelEn: 'Build and print results', labelBn: 'ফলাফল তৈরি ও প্রিন্ট করা' },
    ],
  },
  {
    id: 'print',
    titleEn: 'Print & Plan',
    titleBn: 'প্রিন্ট ও আসন বিন্যাস',
    items: [
      { key: 'print_admit_card', labelEn: 'Print admit cards', labelBn: 'প্রবেশপত্র প্রিন্ট করা' },
      { key: 'print_seat_plan', labelEn: 'Make seat plans', labelBn: 'আসন বিন্যাস তৈরি করা' },
      { key: 'print_seat_label', labelEn: 'Print seat labels', labelBn: 'আসন লেবেল প্রিন্ট করা' },
      {
        key: 'print_attendance',
        labelEn: 'Print attendance sheets',
        labelBn: 'উপস্থিতি শীট প্রিন্ট করা',
      },
      {
        key: 'print_mcq_sheet',
        labelEn: 'Make and print MCQ answer sheets',
        labelBn: 'MCQ উত্তরপত্র তৈরি ও প্রিন্ট',
      },
    ],
  },
  {
    id: 'publish_sms',
    titleEn: 'Publish & SMS',
    titleBn: 'প্রকাশ ও এসএমএস',
    items: [
      {
        key: 'online_publish',
        labelEn: 'Publish results online',
        labelBn: 'অনলাইনে ফলাফল প্রকাশ',
      },
      { key: 'sms_result', labelEn: 'Send result SMS', labelBn: 'ফলাফল এসএমএস পাঠানো' },
      { key: 'sms_bulk', labelEn: 'Send bulk SMS', labelBn: 'বাল্ক এসএমএস পাঠানো' },
    ],
  },
  {
    id: 'users',
    titleEn: 'User Manager',
    titleBn: 'ইউজার ম্যানেজার',
    items: [
      {
        key: 'users_manage',
        labelEn: 'Add and edit users (and permissions)',
        labelBn: 'ইউজার ও পারমিশন ব্যবস্থাপনা',
      },
    ],
  },
  {
    id: 'settings',
    titleEn: 'Settings',
    titleBn: 'সেটিংস',
    items: [
      {
        key: 'settings_institute',
        labelEn: 'Change school settings',
        labelBn: 'প্রতিষ্ঠান সেটিংস পরিবর্তন',
      },
      {
        key: 'settings_own_profile',
        labelEn: 'Edit own profile',
        labelBn: 'নিজের প্রোফাইল সম্পাদনা',
      },
      {
        key: 'settings_own_password',
        labelEn: 'Change own password',
        labelBn: 'নিজের পাসওয়ার্ড পরিবর্তন',
      },
    ],
  },
];

export const ALL_PERMISSION_KEYS: string[] = PERMISSION_SECTIONS.flatMap((sec) =>
  sec.items.map((item) => item.key),
);

export const VALID_PERMISSION_SET = new Set<string>(ALL_PERMISSION_KEYS);

export const TOTAL_PERMISSION_COUNT = ALL_PERMISSION_KEYS.length;

export const DEFAULT_ROLE_PERMISSIONS: Record<RbacRole, string[]> = {
  super_admin: [...ALL_PERMISSION_KEYS],
  admin: ALL_PERMISSION_KEYS.filter((k) => k !== 'users_manage'),
  accounts: [
    'dashboard_view',
    'students_view',
    'settings_own_profile',
    'settings_own_password',
  ],
  teacher: [
    'dashboard_view',
    'students_view',
    'attendance_take',
    'attendance_records',
    'exam_mark_input',
    'settings_own_profile',
    'settings_own_password',
  ],
};

export function normalizePermissionList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const deduped = new Set<string>();
  for (const entry of raw) {
    const k = String(entry || '').trim();
    if (VALID_PERMISSION_SET.has(k)) {
      deduped.add(k);
    }
  }
  return Array.from(deduped);
}

export function getEffectivePermissions(
  role: string,
  customPermissions?: string[] | null,
): string[] {
  const normRole = String(role || 'teacher').toLowerCase() as RbacRole;
  if (normRole === 'super_admin') {
    return [...ALL_PERMISSION_KEYS];
  }
  if (Array.isArray(customPermissions)) {
    return normalizePermissionList(customPermissions) || [];
  }
  return [...(DEFAULT_ROLE_PERMISSIONS[normRole] || DEFAULT_ROLE_PERMISSIONS.teacher)];
}

export function hasGranularPermission(
  role: string,
  customPermissions: string[] | null | undefined,
  permissionKey: string,
): boolean {
  const normRole = String(role || 'teacher').toLowerCase();
  if (normRole === 'super_admin') return true;
  if (!VALID_PERMISSION_SET.has(permissionKey)) return false;
  const effective = getEffectivePermissions(normRole, customPermissions);
  return effective.includes(permissionKey);
}

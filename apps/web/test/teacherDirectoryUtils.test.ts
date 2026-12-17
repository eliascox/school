import { beforeEach, describe, expect, it } from 'vitest';

const store: Record<string, string> = {};
const mockStorage = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => {
    for (const k of Object.keys(store)) delete store[k];
  },
  get length() {
    return Object.keys(store).length;
  },
  key: (i: number) => Object.keys(store)[i] ?? null,
};
if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = mockStorage;
}
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = {
    localStorage: mockStorage,
    dispatchEvent: () => true,
  };
}

import {
  computeTeacherDirectoryCounts,
  filterTeacherDirectory,
  formatClassSectionLabelBn,
  formatClassShortLabelBn,
  generateSecureTeacherPassword,
  getDesignationSeniorityRank,
  getEffectiveStaffCategory,
  sortTeachersExecutive,
  toAsciiDigits,
  toBanglaDigits,
} from '@/components/teacher/teacherUtils';
import {
  teacherRBACService,
  type ClassTeacherAssignment,
  type SubjectAssignment,
  type TeacherRecord,
} from '@/services/teacherRBACService';
import { teacherAuthService } from '@/services/teacherAuthService';

const SAMPLE_TEACHERS: TeacherRecord[] = [
  {
    id: 'TCH-001',
    name: 'মোঃ আব্দুর রহমান',
    phone: '01711000001',
    designation: 'সিনিয়র শিক্ষক',
    dob: '1985-04-12',
    status: 'active',
    passwordHash: 'hash1',
    mustChangePassword: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'TCH-002',
    name: 'ফারহানা আক্তার',
    phone: '01812000002',
    designation: 'সহকারী শিক্ষক',
    dob: '1991-08-20',
    status: 'active',
    passwordHash: 'hash2',
    mustChangePassword: true,
    createdAt: '2026-01-02T00:00:00.000Z',
  },
  {
    id: 'TCH-003',
    name: 'সুমন চন্দ্র দাস',
    phone: '01913000003',
    designation: 'সহকারী শিক্ষক (ধর্ম)',
    dob: '1988-11-05',
    status: 'inactive',
    passwordHash: 'hash3',
    mustChangePassword: false,
    createdAt: '2026-01-03T00:00:00.000Z',
  },
];

const SAMPLE_ASSIGNMENTS: SubjectAssignment[] = [
  {
    id: 'SA-1',
    teacherId: 'TCH-001',
    classId: '8th',
    subjectId: 'সাধারণ গণিত',
    academicYear: 2026,
  },
  {
    id: 'SA-2',
    teacherId: 'TCH-002',
    classId: '9th',
    subjectId: 'ইংরেজি ১ম পত্র',
    academicYear: 2026,
  },
  {
    id: 'SA-3',
    teacherId: 'TCH-003',
    classId: '6th',
    subjectId: 'হিন্দুধর্ম ও নৈতিক শিক্ষা',
    academicYear: 2026,
  },
];

const SAMPLE_CLASS_TEACHERS: ClassTeacherAssignment[] = [
  {
    id: 'CT-1',
    teacherId: 'TCH-001',
    classId: '8th-A',
    academicYear: 2026,
  },
  {
    id: 'CT-2',
    teacherId: 'TCH-001',
    classId: '9th-A',
    academicYear: 2026,
  },
];

describe('teacherDirectoryUtils', () => {
  it('converts digits accurately between Bangla and ASCII', () => {
    expect(toAsciiDigits('০১৭১১-০০০০০১')).toBe('01711-000001');
    expect(toBanglaDigits(2026)).toBe('২০২৬');
    expect(toBanglaDigits('8th-A')).toBe('৮th-A');
  });

  it('formats class and section IDs into natural Bangla labels', () => {
    expect(formatClassSectionLabelBn('8th-A')).toBe('৮ম শ্রেণি — শাখা A');
    expect(formatClassSectionLabelBn('9th')).toBe('৯ম শ্রেণি');
    expect(formatClassSectionLabelBn('10th-B')).toBe('১০ম শ্রেণি — শাখা B');
    expect(formatClassSectionLabelBn('6th')).toBe('৬ষ্ঠ শ্রেণি');
    expect(formatClassSectionLabelBn('')).toBe('');
    expect(formatClassShortLabelBn('7th')).toBe('৭ম');
    expect(formatClassShortLabelBn('8th-A')).toBe('৮ম (A)');
  });

  it('computes accurate directory counts with unique class teachers', () => {
    const counts = computeTeacherDirectoryCounts(SAMPLE_TEACHERS, SAMPLE_CLASS_TEACHERS);
    expect(counts).toEqual({
      all: 3,
      active: 2,
      inactive: 1,
      classTeacher: 1,
      mustChangePassword: 1,
      teachersOnly: 3,
      staffOnly: 0,
    });
  });

  it('filters teachers by status, class teacher role, and password flag', () => {
    expect(
      filterTeacherDirectory(SAMPLE_TEACHERS, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        filter: 'active',
      }).map((t) => t.id)
    ).toEqual(['TCH-001', 'TCH-002']);

    expect(
      filterTeacherDirectory(SAMPLE_TEACHERS, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        filter: 'inactive',
      }).map((t) => t.id)
    ).toEqual(['TCH-003']);

    expect(
      filterTeacherDirectory(SAMPLE_TEACHERS, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        filter: 'class_teacher',
      }).map((t) => t.id)
    ).toEqual(['TCH-001']);

    expect(
      filterTeacherDirectory(SAMPLE_TEACHERS, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        filter: 'must_change_password',
      }).map((t) => t.id)
    ).toEqual(['TCH-002']);
  });

  it('supports Bangla-digit phone search, subject search, class search, and combined filters', () => {
    // Bangla digits matching ASCII phone
    expect(
      filterTeacherDirectory(SAMPLE_TEACHERS, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        query: '০১৭১১',
      }).map((t) => t.id)
    ).toEqual(['TCH-001']);

    // Assigned subject search
    expect(
      filterTeacherDirectory(SAMPLE_TEACHERS, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        query: 'ইংরেজি',
      }).map((t) => t.id)
    ).toEqual(['TCH-002']);

    // Bangla class label search
    expect(
      filterTeacherDirectory(SAMPLE_TEACHERS, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        query: '৮ম শ্রেণি',
      }).map((t) => t.id)
    ).toEqual(['TCH-001']);

    // Combined filter + query excludes inactive teacher
    expect(
      filterTeacherDirectory(SAMPLE_TEACHERS, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        query: 'হিন্দুধর্ম',
        filter: 'active',
      })
    ).toEqual([]);

    expect(
      filterTeacherDirectory(SAMPLE_TEACHERS, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        query: 'হিন্দুধর্ম',
        filter: 'inactive',
      }).map((t) => t.id)
    ).toEqual(['TCH-003']);
  });

  it('ranks designations by Bangladeshi institutional seniority and sorts active teachers first', () => {
    expect(getDesignationSeniorityRank('প্রধান শিক্ষক')).toBeLessThan(
      getDesignationSeniorityRank('সহকারী প্রধান শিক্ষক')
    );
    expect(getDesignationSeniorityRank('সহকারী প্রধান শিক্ষক')).toBeLessThan(
      getDesignationSeniorityRank('সিনিয়র শিক্ষক')
    );
    expect(getDesignationSeniorityRank('সিনিয়র শিক্ষক')).toBeLessThan(
      getDesignationSeniorityRank('সহকারী শিক্ষক (গণিত)')
    );
    expect(getDesignationSeniorityRank('সহকারী শিক্ষক')).toBeLessThan(
      getDesignationSeniorityRank('সহকারী গ্রন্থাগারিক')
    );

    const mixed: TeacherRecord[] = [
      { ...SAMPLE_TEACHERS[2], id: 'T-INACTIVE', designation: 'প্রধান শিক্ষক', status: 'inactive' },
      { ...SAMPLE_TEACHERS[1], id: 'T-ASST', designation: 'সহকারী শিক্ষক', status: 'active' },
      { ...SAMPLE_TEACHERS[0], id: 'T-HEAD', designation: 'প্রধান শিক্ষক', status: 'active' },
      { ...SAMPLE_TEACHERS[0], id: 'T-ASST-HEAD', designation: 'সহকারী প্রধান শিক্ষক', status: 'active' },
      { ...SAMPLE_TEACHERS[0], id: 'T-SENIOR', designation: 'সিনিয়র শিক্ষক', status: 'active' },
    ];

    expect(sortTeachersExecutive(mixed).map((t) => t.id)).toEqual([
      'T-HEAD',
      'T-ASST-HEAD',
      'T-SENIOR',
      'T-ASST',
      'T-INACTIVE',
    ]);
  });

  it('filters by designation, indexNo (Bangla/ASCII), qualification, and generates secure passwords', () => {
    const enriched: TeacherRecord[] = [
      {
        ...SAMPLE_TEACHERS[0],
        indexNo: 'N1048291',
        qualification: 'এম.এসসি (গণিত), বি.এড',
        email: 'rahman@school.edu.bd',
      },
      {
        ...SAMPLE_TEACHERS[1],
        indexNo: 'N2091144',
        qualification: 'এম.এ (ইংরেজি)',
      },
    ];

    expect(
      filterTeacherDirectory(enriched, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        designation: 'সিনিয়র শিক্ষক',
      }).map((t) => t.id)
    ).toEqual(['TCH-001']);

    expect(
      filterTeacherDirectory(enriched, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        query: '১০৪৮২৯১',
      }).map((t) => t.id)
    ).toEqual(['TCH-001']);

    expect(
      filterTeacherDirectory(enriched, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        query: 'বি.এড',
      }).map((t) => t.id)
    ).toEqual(['TCH-001']);

    const pwd = generateSecureTeacherPassword(8);
    expect(pwd).toHaveLength(8);
    expect(pwd).toMatch(/^[A-Za-z0-9]+$/);
    expect(pwd).not.toMatch(/[0O1lI]/);
  });
});

describe('staffCategory & custom designation entry workflows', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('infers staffCategory correctly, segments directory filters, and counts teachers vs support staff', () => {
    const mixedRecords: TeacherRecord[] = [
      ...SAMPLE_TEACHERS,
      {
        id: 'STF-101',
        name: 'আব্দুল মালেক',
        phone: '',
        designation: 'কাস্টম অফিস সমন্বয়ক',
        staffCategory: 'staff',
        dob: '1989-03-10',
        status: 'active',
        passwordHash: '',
        mustChangePassword: false,
        createdAt: '2026-01-04T00:00:00.000Z',
      },
      {
        id: 'STF-102',
        name: 'নজরুল ইসলাম',
        phone: '01755000005',
        designation: 'অফিস সহায়ক (এমএলএসএস)',
        dob: '1982-05-15',
        status: 'active',
        passwordHash: '',
        mustChangePassword: true,
        createdAt: '2026-01-05T00:00:00.000Z',
      },
    ];

    expect(getEffectiveStaffCategory(mixedRecords[0])).toBe('teacher');
    expect(getEffectiveStaffCategory(mixedRecords[3])).toBe('staff');
    expect(getEffectiveStaffCategory(mixedRecords[4])).toBe('staff');

    const counts = computeTeacherDirectoryCounts(mixedRecords, SAMPLE_CLASS_TEACHERS);
    expect(counts.all).toBe(5);
    expect(counts.teachersOnly).toBe(3);
    expect(counts.staffOnly).toBe(2);
    // Staff record with empty passwordHash should not be flagged as mustChangePassword
    expect(counts.mustChangePassword).toBe(1);

    expect(
      filterTeacherDirectory(mixedRecords, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        filter: 'teachers_only',
      }).map((t) => t.id)
    ).toEqual(['TCH-001', 'TCH-002', 'TCH-003']);

    expect(
      filterTeacherDirectory(mixedRecords, SAMPLE_ASSIGNMENTS, SAMPLE_CLASS_TEACHERS, {
        filter: 'staff_only',
      }).map((t) => t.id)
    ).toEqual(['STF-101', 'STF-102']);
  });

  it('creates support staff with custom typed designation and optional phone/password, and blocks empty-password portal login', async () => {
    const staffRes = await teacherRBACService.createTeacher({
      name: 'রফিকুল আলম',
      phone: '',
      designation: 'আইটি ও ল্যাব অপারেটর',
      dob: '1990-01-01',
      status: 'active',
      staffCategory: 'staff',
      passwordHash: '',
    });

    expect(staffRes.success).toBe(true);
    const createdStaff = staffRes.teacher!;
    expect(createdStaff.id).toMatch(/^STF-/);
    expect(createdStaff.staffCategory).toBe('staff');
    expect(createdStaff.designation).toBe('আইটি ও ল্যাব অপারেটর');
    expect(createdStaff.phone).toBe('');
    expect(createdStaff.passwordHash).toBe('');
    expect(createdStaff.mustChangePassword).toBe(false);

    const allInAuth = teacherAuthService.getAllTeachers();
    const mapped = allInAuth.find((t) => t.id === createdStaff.id);
    expect(mapped?.staffCategory).toBe('staff');
    expect(mapped?.designation).toBe('আইটি ও ল্যাব অপারেটর');

    const loginAttempt = await teacherAuthService.unifiedLogin(createdStaff.id, 'anypass123');
    expect(loginAttempt.success).toBe(false);
    expect(loginAttempt.message).toContain('কর্মচারীর');

    const teacherRes = await teacherRBACService.createTeacher({
      name: 'তানজিনা আক্তার',
      phone: '01799887766',
      designation: 'খণ্ডকালীন আইসিটি শিক্ষক',
      dob: '1993-02-14',
      status: 'active',
      staffCategory: 'teacher',
      passwordHash: 'Password1',
    });

    expect(teacherRes.success).toBe(true);
    const createdTeacher = teacherRes.teacher!;
    expect(createdTeacher.id).toMatch(/^TCH-/);
    expect(createdTeacher.staffCategory).toBe('teacher');
    expect(createdTeacher.designation).toBe('খণ্ডকালীন আইসিটি শিক্ষক');
    expect(createdTeacher.passwordHash).toBeTruthy();
  });
});

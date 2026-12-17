import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildTableRowForUpsert,
  decodeRowToDocument,
  isSupabaseAdminConfigured,
  normalizeBdMobileDigits,
  normalizeDigitsToAscii,
  normalizeSchoolGradeKey,
  normalizeSchoolGroupKey,
  parseMarkStorageKeyMeta,
  resolveTableName,
} from '../src/lib/supabaseServerAdmin';
import { isSupabaseConfigured, supabaseConfig } from '../src/lib/supabaseClient';

describe('supabaseClient & supabaseServerAdmin Indexed Row Mappers', () => {
  beforeEach(() => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
  });

  it('exposes verified default public baraitalihs URL and requires server service_role key for admin operations', () => {
    expect(isSupabaseConfigured()).toBe(true);
    expect(supabaseConfig.url).toContain('supabase.co');
    expect(isSupabaseAdminConfigured({})).toBe(false);
    expect(
      isSupabaseAdminConfigured({
        NEXT_PUBLIC_SUPABASE_URL: 'https://jwwtfpshjngmdlhyfbyd.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key_12345',
      })
    ).toBe(true);
  });

  it('normalizes Bangla/English rolls, grades, groups, and BD mobile numbers deterministically', () => {
    expect(normalizeDigitsToAscii('০১')).toBe('1');
    expect(normalizeDigitsToAscii('007')).toBe('7');
    expect(normalizeDigitsToAscii('০')).toBe('0');
    expect(normalizeBdMobileDigits('+৮৮০১৮১২-৩৪৫৬৭৮')).toBe('01812345678');
    expect(normalizeBdMobileDigits('1711223344')).toBe('01711223344');
    expect(normalizeSchoolGradeKey('৮ম শ্রেণি')).toBe('8th');
    expect(normalizeSchoolGradeKey('', 'দশম শ্রেণি')).toBe('10th');
    expect(normalizeSchoolGroupKey('বিজ্ঞান বিভাগ')).toBe('science');
    expect(normalizeSchoolGroupKey('ব্যবসায় শিক্ষা')).toBe('business');
    expect(normalizeSchoolGroupKey('সাধারণ')).toBe('general');
  });

  it('parses sms_marks_* storage keys across raw Bangla, English, and URL-encoded doc IDs', () => {
    const sci = parseMarkStorageKeyMeta(
      'sms_marks_বার্ষিক পরীক্ষা ২০২৬_9th_Science_বিজ্ঞান_পদার্থবিজ্ঞান'
    );
    expect(sci.examTitle).toBe('বার্ষিক পরীক্ষা ২০২৬');
    expect(sci.gradeKey).toBe('9th');
    expect(sci.groupKey).toBe('science');
    expect(sci.subjectName).toBe('পদার্থবিজ্ঞান');

    const cls8 = parseMarkStorageKeyMeta(
      'sms_marks_Annual Examination 2026_8th_B_সাধারণ_গণিত'
    );
    expect(cls8.examTitle).toBe('Annual Examination 2026');
    expect(cls8.gradeKey).toBe('8th');
    expect(cls8.sectionNorm).toBe('B');
    expect(cls8.groupKey).toBe('general');
    expect(cls8.subjectName).toBe('গণিত');
  });

  it('extracts indexed SQL columns while preserving 100% of nested JSONB fields on round-trip', () => {
    expect(resolveTableName('_system_health')).toBe('system_health');
    expect(() => resolveTableName('DROP TABLE students;--')).toThrow();

    const studentRow = buildTableRowForUpsert('students', 'ST-801', {
      name: 'তানিশা সুলতানা সিমরান',
      roll: '০১',
      grade: '৮ম শ্রেণি',
      section: 'a',
      gender: 'ছাত্রী',
      religion: 'ইসলাম',
      mobile: '০১৮১২৩৪৫৬৭৮',
      isStipend: true,
      fatherName: 'মোঃ সাইফুল আলম',
      customExtraField: { badge: 'A+' },
    });

    expect(studentRow.id).toBe('ST-801');
    expect(studentRow.roll_norm).toBe('1');
    expect(studentRow.grade_key).toBe('8th');
    expect(studentRow.section_norm).toBe('A');
    expect(studentRow.gender_bucket).toBe('girls');
    expect(studentRow.mobile_norm).toBe('01812345678');
    expect(studentRow.is_stipend).toBe(true);

    const decoded = decodeRowToDocument(studentRow);
    expect(decoded.id).toBe('ST-801');
    expect(decoded.name).toBe('তানিশা সুলতানা সিমরান');
    expect((decoded.customExtraField as { badge: string }).badge).toBe('A+');

    const teacherRow = buildTableRowForUpsert('teachers', 'TCH-105', {
      name: 'দিদারুল কবির',
      designation: 'প্রধান শিক্ষক',
      mobile: '8801711001122',
      staffCategory: 'teacher',
      signatureUrl: 'https://jwwtfpshjngmdlhyfbyd.supabase.co/storage/v1/object/public/school-assets/sig.png',
      passwordHash: 'pbkdf2$100000$salt$hash',
    });
    expect(teacherRow.mobile_norm).toBe('01711001122');
    expect(teacherRow.staff_category).toBe('teacher');
    expect(teacherRow.signature_url).toContain('school-assets/sig.png');
    expect(teacherRow.password_hash).toBe('pbkdf2$100000$salt$hash');
  });
});

import { describe, expect, it } from 'vitest';
import {
  type AdmitScheduleEntry,
  buildAutoFilledAdmitSchedule,
  filterAndNormalizeAdmitStudents,
  getAdmitInstitutionHeader,
  mirrorCardsForDuplexBack,
  normalizeEnglishInstitutionText,
  resolveStudentAdmitSchedule,
  resolveSubjectNames,
} from '@/lib/admitCardStudioUtils';
import type { Student } from '@/services/studentService';

describe('Admit Card Professional Redesign, Per-Student Routine Subjects & Duplex Printing', () => {
  it('normalizes minor casing and spacing typos in English school header without breaking custom titles', () => {
    expect(normalizeEnglishInstitutionText('Baraitali High school')).toBe('Baraitali High School');
    expect(normalizeEnglishInstitutionText("Baraitali, Chakaria, Cox' s Bzar.")).toBe(
      "Baraitali, Chakaria, Cox's Bazar.",
    );

    const header = getAdmitInstitutionHeader(
      {
        schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
        schoolNameEn: 'Baraitali High school',
        addressEn: "Baraitali, Chakaria, Cox' s Bzar.",
        eiin: '106184',
        estdYear: '1969',
      },
      'en',
    );
    expect(header.schoolName).toBe('Baraitali High School');
    expect(header.address).toBe("Baraitali, Chakaria, Cox's Bazar.");
    expect(header.metaLine).toBe('EIIN: 106184 • Estd: 1969');
  });

  it('prioritizes permanent Phase 4A Unique Student ID (`studentUid`) on Admit Card Reg/ID field', () => {
    const rawStudents: Student[] = [
      {
        id: 'STD-6th-A-11',
        studentUid: '2606011',
        name: 'Nazifa Tanzim Afnan',
        roll: '11',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        religion: 'ইসলাম',
      },
    ];
    const normalized = filterAndNormalizeAdmitStudents({
      allStudents: rawStudents,
      grade: '6th',
      section: 'A',
      groupBn: 'সাধারণ',
      photoMap: {},
      sessionYear: '2026',
    });
    expect(normalized).toHaveLength(1);
    expect(normalized[0].studentUid).toBe('2606011');
    expect(normalized[0].regNo).toBe('2606011');
  });

  it('resolves per-student religion (111 vs 112) and Class 9-10 4th optional subject sorted chronologically by routine date', () => {
    const masterSchedule: AdmitScheduleEntry[] = [
      {
        id: 's-math',
        subjectCode: '109',
        subjectNameBn: 'সাধারণ গণিত',
        subjectNameEn: 'General Mathematics',
        examDate: '18/11/2026',
        examTime: '10:00 AM - 01:00 PM',
      },
      {
        id: 's-b1',
        subjectCode: '101',
        subjectNameBn: 'বাংলা ১ম পত্র',
        subjectNameEn: 'Bangla 1st Paper',
        examDate: '15/11/2026',
        examTime: '10:00 AM - 01:00 PM',
      },
      {
        id: 's-rel',
        subjectCode: '111',
        subjectNameBn: 'ইসলাম ও নৈতিক শিক্ষা',
        subjectNameEn: 'Islam & Moral Education',
        examDate: '17/11/2026',
        examTime: '10:00 AM - 01:00 PM',
      },
      {
        id: 's-hmath',
        subjectCode: '126',
        subjectNameBn: 'উচ্চতর গণিত',
        subjectNameEn: 'Higher Mathematics',
        examDate: '22/11/2026',
        examTime: '10:00 AM - 01:00 PM',
      },
      {
        id: 's-agri',
        subjectCode: '134',
        subjectNameBn: 'কৃষি শিক্ষা',
        subjectNameEn: 'Agriculture Studies',
        examDate: '23/11/2026',
        examTime: '10:00 AM - 01:00 PM',
      },
    ];

    const hinduScienceStudent = resolveStudentAdmitSchedule(
      {
        gradeKey: '9th',
        groupBn: 'বিজ্ঞান',
        religion: 'Hindu',
        optionalSubject: 'উচ্চতর গণিত',
      },
      masterSchedule,
    );

    // Chronologically sorted: 15/11 (101) -> 17/11 (112 Hindu!) -> 18/11 (109) -> 22/11 (126 [4th]); excludes Agriculture (134)
    expect(hinduScienceStudent.map((r) => r.subjectCode)).toEqual(['101', '112', '109', '126']);
    expect(hinduScienceStudent[1].subjectNameEn).toBe('Hindu Religion & Moral Education');
    expect(hinduScienceStudent[3].isOptional).toBe(true);

    const muslimAgriStudent = resolveStudentAdmitSchedule(
      {
        gradeKey: '9th',
        groupBn: 'বিজ্ঞান',
        religion: 'Muslim',
        optionalSubject: 'কৃষি শিক্ষা',
      },
      masterSchedule,
    );
    expect(muslimAgriStudent.map((r) => r.subjectCode)).toEqual(['101', '111', '109', '126', '134']);
    expect(muslimAgriStudent.find((r) => r.subjectCode === '134')?.isOptional).toBe(true);
  });

  it('auto-fills sequential exam routine dates skipping Friday & Saturday in Bangladesh', () => {
    const auto = buildAutoFilledAdmitSchedule(
      [
        { code: '101', name: 'বাংলা ১ম পত্র' },
        { code: '102', name: 'বাংলা ২য় পত্র' },
        { code: '107', name: 'ইংরেজি ১ম পত্র' },
      ],
      '2026-11-12', // Thursday -> next valid is Sunday 2026-11-15, Monday 2026-11-16
    );
    expect(auto.map((a) => a.examDate)).toEqual(['12/11/2026', '15/11/2026', '16/11/2026']);
    expect(auto.map((a) => a.dayEn)).toEqual(['Thursday', 'Sunday', 'Monday']);
  });

  it('mirrors horizontal columns accurately on duplex back sheets so front and back cards align on long-edge flip', () => {
    expect(mirrorCardsForDuplexBack(['C1', 'C2'], 'two_col_grid', true)).toEqual(['C2', 'C1']);
    expect(mirrorCardsForDuplexBack(['C1'], 'two_col_grid', true)).toEqual([null, 'C1']);
    expect(mirrorCardsForDuplexBack(['C1', 'C2', 'C3', 'C4'], 'compact_four_per_a4', true)).toEqual([
      'C2',
      'C1',
      'C4',
      'C3',
    ]);
    // Portrait vertical stack keeps top-to-bottom order on long-edge flip
    expect(mirrorCardsForDuplexBack(['Top', 'Bottom'], 'a5_two_per_a4', true)).toEqual([
      'Top',
      'Bottom',
    ]);
  });

  it('resolves Bangladesh & Global Studies (150) properly instead of truncating to Bangla and heals stale cached labels', () => {
    expect(resolveSubjectNames('বাংলাদেশ ও বিশ্বপরিচয়').en).toBe('Bangladesh & Global Studies');
    expect(resolveSubjectNames('বাংলা ১ম পত্র').en).toBe('Bangla 1st Paper');

    const healed = resolveStudentAdmitSchedule(
      { gradeKey: '6th', groupBn: 'সাধারণ', religion: 'Muslim' },
      [
        {
          id: 'bgs',
          subjectCode: '150',
          subjectNameBn: 'বাংলাদেশ ও বিশ্বপরিচয়',
          subjectNameEn: 'Bangla', // stale cached value
          examDate: '24/11/2026',
          examTime: '10:00 AM - 01:00 PM',
        },
      ],
    );
    expect(healed[0].subjectNameEn).toBe('Bangladesh & Global Studies');
  });
});

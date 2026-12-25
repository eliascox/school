import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import { getStoredExamRoutine } from '@/lib/examRoutineUtils';

export type ExamAttendanceSheetFormat = 'by_subject_a4' | 'all_subjects_legal';

export interface ExamAttendanceSubjectCol {
  code: string;
  name: string;
  shortName: string;
  examDate: string;
}

export interface ExamAttendanceStudentRow {
  id: string;
  roll: string;
  name: string;
  section: string;
  group: string;
}

export function resolveExamAttendanceSubjects(params: {
  examTitle: string;
  grade: string;
  group?: string;
}): ExamAttendanceSubjectCol[] {
  const routine = getStoredExamRoutine(params.examTitle, params.grade);
  if (routine.length > 0) {
    return routine.map((r, idx) => ({
      code: r.subjectCode || String(101 + idx),
      name: r.subjectName,
      shortName: r.subjectName.length > 14 ? `${r.subjectName.slice(0, 13)}…` : r.subjectName,
      examDate: r.examDate || '',
    }));
  }

  const curriculum = getActiveCurriculumSubjects(params.grade, params.group || 'সাধারণ');
  if (curriculum.length > 0) {
    return curriculum.map((c) => ({
      code: c.code,
      name: c.name,
      shortName: c.name.length > 14 ? `${c.name.slice(0, 13)}…` : c.name,
      examDate: '',
    }));
  }

  return [
    { code: '101', name: 'বাংলা ১ম পত্র', shortName: 'বাংলা ১ম', examDate: '' },
    { code: '102', name: 'বাংলা ২য় পত্র', shortName: 'বাংলা ২য়', examDate: '' },
    { code: '107', name: 'ইংরেজি ১ম পত্র', shortName: 'ইংরেজি ১ম', examDate: '' },
    { code: '108', name: 'ইংরেজি ২য় পত্র', shortName: 'ইংরেজি ২য়', examDate: '' },
    { code: '109', name: 'গণিত', shortName: 'গণিত', examDate: '' },
    { code: '127', name: 'বিজ্ঞান', shortName: 'বিজ্ঞান', examDate: '' },
    { code: '154', name: 'আইসিটি', shortName: 'আইসিটি', examDate: '' },
  ];
}

export function sortAttendanceRowsByRoll(
  rows: ExamAttendanceStudentRow[],
): ExamAttendanceStudentRow[] {
  return [...rows].sort((a, b) => {
    const rA = parseInt(String(a.roll).replace(/\D/g, '') || '0', 10);
    const rB = parseInt(String(b.roll).replace(/\D/g, '') || '0', 10);
    return rA - rB;
  });
}

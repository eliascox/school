import { describe, it, expect } from 'vitest';
import {
  findExamRoutineSlotConflicts,
  formatExamDateBn,
  formatExamTimeRangeBn,
  generateAutoFilledExamRoutine,
  reflowExamRoutineDates,
  reorderExamRoutineEntries,
} from '@/lib/examRoutineUtils';

describe('Exam routine drag-and-drop reorder & morning/afternoon shifts', () => {
  it('moves subject WITH date/time when moveWithDate is true (default)', () => {
    const entries = generateAutoFilledExamRoutine({
      subjects: [
        { name: 'বাংলা ১ম পত্র', code: '101' },
        { name: 'ইংরেজি ১ম পত্র', code: '107' },
        { name: 'গণিত', code: '109' },
      ],
      startDate: '2026-12-01',
      startTime: '10:00',
      endTime: '13:00',
      skipWeekdays: [5, 6],
    });

    const reordered = reorderExamRoutineEntries(entries, 2, 0, { moveWithDate: true });
    expect(reordered.map((r) => r.subjectName)).toEqual([
      'গণিত',
      'বাংলা ১ম পত্র',
      'ইংরেজি ১ম পত্র',
    ]);
    // Dates moved together with their subjects
    expect(reordered[0].examDate).toBe('2026-12-03');
    expect(reordered[1].examDate).toBe('2026-12-01');
  });

  it('keeps date slots fixed while reordering subjects when moveWithDate is false', () => {
    const entries = generateAutoFilledExamRoutine({
      subjects: [
        { name: 'বাংলা ১ম পত্র', code: '101' },
        { name: 'ইংরেজি ১ম পত্র', code: '107' },
        { name: 'গণিত', code: '109', shift: 'afternoon' },
      ],
      startDate: '2026-12-01',
      startTime: '10:00',
      endTime: '13:00',
      afternoonStartTime: '14:00',
      afternoonEndTime: '17:00',
      skipWeekdays: [5, 6],
    });

    const reordered = reorderExamRoutineEntries(entries, 2, 0, { moveWithDate: false });
    expect(reordered.map((r) => r.subjectName)).toEqual([
      'গণিত',
      'বাংলা ১ম পত্র',
      'ইংরেজি ১ম পত্র',
    ]);
    // Date slots stayed fixed, while afternoon shift moved with গণিত
    expect(reordered[0].examDate).toBe('2026-12-01');
    expect(reordered[0].shift).toBe('afternoon');
    expect(reordered[0].startTime).toBe('14:00');
  });

  it('reflows dates skipping Fri/Sat while preserving afternoon exam shifts', () => {
    const entries = [
      {
        id: '1',
        subjectName: 'বাংলা ১ম',
        examDate: '2026-12-03',
        dayLabelBn: 'বৃহস্পতিবার',
        startTime: '10:00',
        endTime: '13:00',
        shift: 'morning' as const,
      },
      {
        id: '2',
        subjectName: 'তথ্য ও যোগাযোগ প্রযুক্তি',
        examDate: '2026-12-03',
        dayLabelBn: 'বৃহস্পতিবার',
        startTime: '14:00',
        endTime: '17:00',
        shift: 'afternoon' as const,
      },
    ];

    const reflowed = reflowExamRoutineDates(entries, {
      startDate: '2026-12-03',
      skipWeekdays: [5, 6],
      gapDays: 0,
    });
    expect(reflowed[0].examDate).toBe('2026-12-03');
    expect(reflowed[1].examDate).toBe('2026-12-06');
    expect(reflowed[1].shift).toBe('afternoon');
    expect(reflowed[1].startTime).toBe('14:00');
  });

  it('allows 1 morning + 1 afternoon exam on the same date without conflict, flags same-shift overlaps', () => {
    const validDoubleShift = [
      { id: 'A', subjectName: 'গণিত', examDate: '2026-12-01', dayLabelBn: 'মঙ্গলবার', startTime: '10:00', endTime: '13:00', shift: 'morning' as const },
      { id: 'B', subjectName: 'ICT', examDate: '2026-12-01', dayLabelBn: 'মঙ্গলবার', startTime: '14:00', endTime: '17:00', shift: 'afternoon' as const },
    ];
    expect(findExamRoutineSlotConflicts(validDoubleShift).size).toBe(0);

    const clash = [
      { id: 'A', subjectName: 'গণিত', examDate: '2026-12-01', dayLabelBn: 'মঙ্গলবার', startTime: '10:00', endTime: '13:00', shift: 'morning' as const },
      { id: 'B', subjectName: 'বিজ্ঞান', examDate: '2026-12-01', dayLabelBn: 'মঙ্গলবার', startTime: '10:00', endTime: '13:00', shift: 'morning' as const },
    ];
    expect(findExamRoutineSlotConflicts(clash)).toEqual(new Set(['A', 'B']));
  });

  it('formats Bangladesh DD/MM/YYYY date and 12-hour Bengali shift time cleanly', () => {
    expect(formatExamDateBn('2026-12-01')).toBe('০১/১২/২০২৬');
    expect(formatExamTimeRangeBn('10:00', '13:00', 'morning')).toBe('সকাল ১০:০০ – ০১:০০');
    expect(formatExamTimeRangeBn('14:00', '17:00', 'afternoon')).toBe('বিকাল ০২:০০ – ০৫:০০');
  });
});

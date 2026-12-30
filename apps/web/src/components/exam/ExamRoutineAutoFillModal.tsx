'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Copy,
  GripVertical,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Sparkles,
  Sun,
  Sunset,
  Trash2,
  X,
} from 'lucide-react';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import { settingsService } from '@/services/settingsService';
import {
  copyExamRoutineToGrade,
  type ExamRoutineEntry,
  type ExamRoutineGradeKey,
  type ExamRoutineShift,
  findExamRoutineSlotConflicts,
  formatExamDateBn,
  formatExamTimeRangeBn,
  generateAutoFilledExamRoutine,
  getBanglaWeekdayLabel,
  getStoredExamRoutine,
  reflowExamRoutineDates,
  reorderExamRoutineEntries,
  resolveEntryShift,
  saveStoredExamRoutine,
} from '@/lib/examRoutineUtils';

const GRADES: Array<{ id: ExamRoutineGradeKey; labelBn: string }> = [
  { id: '6th', labelBn: '৬ষ্ঠ শ্রেণি' },
  { id: '7th', labelBn: '৭ম শ্রেণি' },
  { id: '8th', labelBn: '৮ম শ্রেণি' },
  { id: '9th', labelBn: '৯ম শ্রেণি' },
  { id: '10th', labelBn: '১০ম শ্রেণি' },
];

const DEFAULT_SUBJECTS_BY_GRADE: Record<ExamRoutineGradeKey, Array<{ name: string; code: string }>> = {
  '6th': [
    { name: 'বাংলা ১ম পত্র', code: '101' },
    { name: 'বাংলা ২য় পত্র', code: '102' },
    { name: 'ইংরেজি ১ম পত্র', code: '107' },
    { name: 'ইংরেজি ২য় পত্র', code: '108' },
    { name: 'গণিত', code: '109' },
    { name: 'বিজ্ঞান', code: '127' },
    { name: 'তথ্য ও যোগাযোগ প্রযুক্তি', code: '154' },
    { name: 'বাংলাদেশ ও বিশ্বপরিচয়', code: '150' },
    { name: 'ধর্ম ও নৈতিক শিক্ষা', code: '111' },
  ],
  '7th': [
    { name: 'বাংলা ১ম পত্র', code: '101' },
    { name: 'বাংলা ২য় পত্র', code: '102' },
    { name: 'ইংরেজি ১ম পত্র', code: '107' },
    { name: 'ইংরেজি ২য় পত্র', code: '108' },
    { name: 'গণিত', code: '109' },
    { name: 'বিজ্ঞান', code: '127' },
    { name: 'তথ্য ও যোগাযোগ প্রযুক্তি', code: '154' },
    { name: 'বাংলাদেশ ও বিশ্বপরিচয়', code: '150' },
    { name: 'ধর্ম ও নৈতিক শিক্ষা', code: '111' },
  ],
  '8th': [
    { name: 'বাংলা ১ম পত্র', code: '101' },
    { name: 'বাংলা ২য় পত্র', code: '102' },
    { name: 'ইংরেজি ১ম পত্র', code: '107' },
    { name: 'ইংরেজি ২য় পত্র', code: '108' },
    { name: 'গণিত', code: '109' },
    { name: 'বিজ্ঞান', code: '127' },
    { name: 'তথ্য ও যোগাযোগ প্রযুক্তি', code: '154' },
    { name: 'বাংলাদেশ ও বিশ্বপরিচয়', code: '150' },
    { name: 'ধর্ম ও নৈতিক শিক্ষা', code: '111' },
  ],
  '9th': [
    { name: 'বাংলা ১ম পত্র', code: '101' },
    { name: 'বাংলা ২য় পত্র', code: '102' },
    { name: 'ইংরেজি ১ম পত্র', code: '107' },
    { name: 'ইংরেজি ২য় পত্র', code: '108' },
    { name: 'গণিত', code: '109' },
    { name: 'ধর্ম ও নৈতিক শিক্ষা', code: '111' },
    { name: 'তথ্য ও যোগাযোগ প্রযুক্তি', code: '154' },
    { name: 'পদার্থবিজ্ঞান / ইতিহাস / হিসাববিজ্ঞান', code: '136' },
    { name: 'রসায়ন / ভূগোল / ফিন্যান্স', code: '137' },
    { name: 'জীববিজ্ঞান / পৌরনীতি / ব্যবসায় উদ্যোগ', code: '138' },
  ],
  '10th': [
    { name: 'বাংলা ১ম পত্র', code: '101' },
    { name: 'বাংলা ২য় পত্র', code: '102' },
    { name: 'ইংরেজি ১ম পত্র', code: '107' },
    { name: 'ইংরেজি ২য় পত্র', code: '108' },
    { name: 'গণিত', code: '109' },
    { name: 'ধর্ম ও নৈতিক শিক্ষা', code: '111' },
    { name: 'তথ্য ও যোগাযোগ প্রযুক্তি', code: '154' },
    { name: 'পদার্থবিজ্ঞান / ইতিহাস / হিসাববিজ্ঞান', code: '136' },
    { name: 'রসায়ন / ভূগোল / ফিন্যান্স', code: '137' },
    { name: 'জীববিজ্ঞান / পৌরনীতি / ব্যবসায় উদ্যোগ', code: '138' },
  ],
};

export interface ExamRoutineAutoFillModalProps {
  open: boolean;
  onClose: () => void;
  examOptions: string[];
  initialExam?: string;
}

export function ExamRoutineAutoFillModal({
  open,
  onClose,
  examOptions,
  initialExam,
}: ExamRoutineAutoFillModalProps) {
  const [selectedExam, setSelectedExam] = useState(
    initialExam || examOptions[0] || 'বার্ষিক পরীক্ষা ২০২৬',
  );
  const [selectedGrade, setSelectedGrade] = useState<ExamRoutineGradeKey>('6th');
  const [startDate, setStartDate] = useState('2026-12-01');
  const [morningStartTime, setMorningStartTime] = useState('10:00');
  const [morningEndTime, setMorningEndTime] = useState('13:00');
  const [afternoonStartTime, setAfternoonStartTime] = useState('14:00');
  const [afternoonEndTime, setAfternoonEndTime] = useState('17:00');
  const [skipFriSat, setSkipFriSat] = useState(true);
  const [gapDays, setGapDays] = useState(0);
  const [copyTargetGrade, setCopyTargetGrade] = useState<ExamRoutineGradeKey>('7th');
  const [moveWithDate, setMoveWithDate] = useState<boolean>(true);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [entries, setEntries] = useState<ExamRoutineEntry[]>(() =>
    getStoredExamRoutine(initialExam || examOptions[0] || '', '6th'),
  );
  const [statusMsg, setStatusMsg] = useState<string>('');

  const schoolMeta = useMemo(() => {
    if (typeof window === 'undefined') {
      return { name: 'শিক্ষা প্রতিষ্ঠান', address: '', eiin: '', principalTitle: 'প্রধান শিক্ষক' };
    }
    const s = settingsService.getSettings();
    return {
      name: s.schoolName || 'শিক্ষা প্রতিষ্ঠান',
      address: s.address || '',
      eiin: s.eiin || '',
      principalTitle: s.principalTitle || 'প্রধান শিক্ষক',
    };
  }, []);

  const conflictIds = useMemo(() => findExamRoutineSlotConflicts(entries), [entries]);

  const shiftCounts = useMemo(() => {
    let morning = 0;
    let afternoon = 0;
    for (const row of entries) {
      if (resolveEntryShift(row) === 'afternoon') afternoon += 1;
      else morning += 1;
    }
    return { morning, afternoon };
  }, [entries]);

  if (!open) return null;

  const notify = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(''), 4000);
  };

  const handleLoadScope = (exam: string, grade: ExamRoutineGradeKey) => {
    setSelectedExam(exam);
    setSelectedGrade(grade);
    const saved = getStoredExamRoutine(exam, grade);
    setEntries(saved);
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleAutoFill = () => {
    // Preserve any existing afternoon shift preference per subject name when re-running auto-fill
    const existingShiftByName = new Map<string, ExamRoutineShift>();
    for (const row of entries) {
      existingShiftByName.set(row.subjectName.trim(), resolveEntryShift(row));
    }
    const baseSubjects =
      entries.length > 0
        ? entries.map((e) => ({
            name: e.subjectName,
            code: e.subjectCode,
            shift: resolveEntryShift(e),
          }))
        : DEFAULT_SUBJECTS_BY_GRADE[selectedGrade].map((s) => ({
            ...s,
            shift: existingShiftByName.get(s.name.trim()) || 'morning',
          }));

    const generated = generateAutoFilledExamRoutine({
      subjects: baseSubjects,
      startDate,
      startTime: morningStartTime,
      endTime: morningEndTime,
      afternoonStartTime,
      afternoonEndTime,
      skipWeekdays: skipFriSat ? [5, 6] : [],
      gapDays,
    });
    setEntries(generated);
    notify(`${toBanglaDigits(generated.length)}টি বিষয়ের রুটিন স্বয়ংক্রিয়ভাবে পূরণ করা হয়েছে।`);
  };

  const handleResetDefaultSubjects = () => {
    const generated = generateAutoFilledExamRoutine({
      subjects: DEFAULT_SUBJECTS_BY_GRADE[selectedGrade],
      startDate,
      startTime: morningStartTime,
      endTime: morningEndTime,
      afternoonStartTime,
      afternoonEndTime,
      skipWeekdays: skipFriSat ? [5, 6] : [],
      gapDays,
    });
    setEntries(generated);
    notify('ডিফল্ট বিষয় তালিকা অনুযায়ী রুটিন পুনরায় তৈরি হয়েছে।');
  };

  const handleReflowDates = () => {
    if (entries.length === 0) return;
    const reflowed = reflowExamRoutineDates(entries, {
      startDate,
      skipWeekdays: skipFriSat ? [5, 6] : [],
      gapDays,
    });
    setEntries(reflowed);
    notify('বর্তমান ক্রম ও সকাল/বিকাল শিফট ঠিক রেখে তারিখগুলো পুনঃবিন্যাস করা হয়েছে।');
  };

  const handleSave = () => {
    saveStoredExamRoutine(selectedExam, selectedGrade, entries);
    notify('পরীক্ষার রুটিন সফলভাবে সংরক্ষিত হয়েছে।');
  };

  const handleCopy = () => {
    if (entries.length === 0) return;
    copyExamRoutineToGrade(selectedExam, entries, copyTargetGrade);
    notify(
      `${GRADES.find((g) => g.id === copyTargetGrade)?.labelBn || copyTargetGrade}-এ রুটিন কপি করা হয়েছে।`,
    );
  };

  const updateEntry = (id: string, patch: Partial<ExamRoutineEntry>) => {
    setEntries((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch };
        if (patch.examDate) {
          next.dayLabelBn = getBanglaWeekdayLabel(patch.examDate);
        }
        return next;
      }),
    );
  };

  const handleShiftChange = (id: string, shift: ExamRoutineShift) => {
    updateEntry(id, {
      shift,
      startTime: shift === 'afternoon' ? afternoonStartTime : morningStartTime,
      endTime: shift === 'afternoon' ? afternoonEndTime : morningEndTime,
    });
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= entries.length) return;
    setEntries((prev) => reorderExamRoutineEntries(prev, fromIndex, toIndex, { moveWithDate }));
  };

  const handleAddRow = () => {
    const lastDate = entries[entries.length - 1]?.examDate || startDate;
    const newId = `ER-CUSTOM-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    setEntries((prev) => [
      ...prev,
      {
        id: newId,
        subjectName: 'নতুন বিষয়',
        subjectCode: '',
        examDate: lastDate,
        dayLabelBn: getBanglaWeekdayLabel(lastDate),
        startTime: morningStartTime,
        endTime: morningEndTime,
        shift: 'morning',
        note: '',
      },
    ]);
  };

  const handleDeleteRow = (id: string) => {
    setEntries((prev) => prev.filter((r) => r.id !== id));
  };

  const gradeLabel = GRADES.find((g) => g.id === selectedGrade)?.labelBn || selectedGrade;

  return (
    <div
      className="print-modal-active fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="পরীক্ষার রুটিন অটো-ফিল"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-5xl w-full max-h-[93vh] overflow-y-auto print:shadow-none print:border-none print:max-h-none print:max-w-none print:overflow-visible"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-20 bg-white dark:bg-slate-900 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              পরীক্ষার রুটিন অটো-ফিল ও প্রিন্ট
            </h3>
            {entries.length > 0 && (
              <span className="hidden sm:inline-flex items-center gap-1.5 ml-2 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                <span>মোট {toBanglaDigits(entries.length)}টি</span>
                <span>•</span>
                <span className="text-[#0B5D3B] dark:text-emerald-400">
                  সকাল {toBanglaDigits(shiftCounts.morning)}
                </span>
                {shiftCounts.afternoon > 0 && (
                  <>
                    <span>•</span>
                    <span className="text-amber-700 dark:text-amber-400">
                      বিকাল {toBanglaDigits(shiftCounts.afternoon)}
                    </span>
                  </>
                )}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={entries.length === 0}
              className="h-8.5 px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট / PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Controls */}
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/40 space-y-3 text-xs print:hidden">
          {/* Row 1: Exam (wide), Class, Start Date, Gap Days */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <label className="space-y-1 col-span-2">
              <span className="font-bold text-slate-500 dark:text-slate-400">পরীক্ষা</span>
              <select
                value={selectedExam}
                onChange={(e) => handleLoadScope(e.target.value, selectedGrade)}
                className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              >
                {(examOptions.length > 0 ? examOptions : [selectedExam]).map((ex) => (
                  <option key={ex} value={ex}>
                    {ex}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-500 dark:text-slate-400">শ্রেণি</span>
              <select
                value={selectedGrade}
                onChange={(e) => handleLoadScope(selectedExam, e.target.value as ExamRoutineGradeKey)}
                className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              >
                {GRADES.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.labelBn}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-500 dark:text-slate-400">শুরুর তারিখ</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-9 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-500 dark:text-slate-400">বিরতি (দিন)</span>
              <input
                type="number"
                min={0}
                max={7}
                value={gapDays}
                onChange={(e) => setGapDays(Number(e.target.value) || 0)}
                className="w-full h-9 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-center text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
            </label>
          </div>

          {/* Row 2: Morning & Afternoon Shift Time Presets */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/60">
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0B5D3B] dark:text-emerald-300 whitespace-nowrap shrink-0">
                <Sun className="w-3.5 h-3.5" /> সকাল শিফট:
              </span>
              <input
                type="time"
                aria-label="সকাল শুরুর সময়"
                value={morningStartTime}
                onChange={(e) => setMorningStartTime(e.target.value)}
                className="flex-1 min-w-0 h-7.5 px-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-[11px] focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
              <span className="text-slate-400 font-bold">–</span>
              <input
                type="time"
                aria-label="সকাল শেষের সময়"
                value={morningEndTime}
                onChange={(e) => setMorningEndTime(e.target.value)}
                className="flex-1 min-w-0 h-7.5 px-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-[11px] focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
            </div>

            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-200/90 dark:border-amber-900/60">
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0">
                <Sunset className="w-3.5 h-3.5" /> বিকাল শিফট:
              </span>
              <input
                type="time"
                aria-label="বিকাল শুরুর সময়"
                value={afternoonStartTime}
                onChange={(e) => setAfternoonStartTime(e.target.value)}
                className="flex-1 min-w-0 h-7.5 px-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-[11px] focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
              <span className="text-slate-400 font-bold">–</span>
              <input
                type="time"
                aria-label="বিকাল শেষের সময়"
                value={afternoonEndTime}
                onChange={(e) => setAfternoonEndTime(e.target.value)}
                className="flex-1 min-w-0 h-7.5 px-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-[11px] focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
            </div>
          </div>

          {/* Row 3: Weekend Skip + Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={skipFriSat}
                onChange={(e) => setSkipFriSat(e.target.checked)}
                className="rounded accent-[#0B5D3B]"
              />
              <span>শুক্রবার ও শনিবার সাপ্তাহিক ছুটি বাদ দিন</span>
            </label>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleAutoFill}
                className="h-8.5 px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>অটো-ফিল</span>
              </button>
              <button
                type="button"
                onClick={handleReflowDates}
                disabled={entries.length === 0}
                title="বর্তমান ক্রম ও সকাল/বিকাল শিফট ঠিক রেখে তারিখগুলো ধারাবাহিকভাবে সাজান"
                className="h-8.5 px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                <RefreshCw className="w-3 h-3" />
                <span>তারিখ পুনঃবিন্যাস</span>
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={entries.length === 0}
                className="h-8.5 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <Save className="w-3.5 h-3.5" />
                <span>সংরক্ষণ</span>
              </button>
              <div className="inline-flex items-center gap-1">
                <select
                  value={copyTargetGrade}
                  onChange={(e) => setCopyTargetGrade(e.target.value as ExamRoutineGradeKey)}
                  aria-label="কপি করার টার্গেট শ্রেণি"
                  className="h-8.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                >
                  {GRADES.filter((g) => g.id !== selectedGrade).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.labelBn}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={entries.length === 0}
                  className="h-8.5 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  <Copy className="w-3 h-3" />
                  <span>কপি</span>
                </button>
              </div>
            </div>
          </div>

          {statusMsg && (
            <p className="text-[11px] font-bold text-[#0B5D3B] dark:text-emerald-300">{statusMsg}</p>
          )}
        </div>

        {/* Drag Mode Helper Strip (Screen Only) */}
        {entries.length > 0 && (
          <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] bg-white dark:bg-slate-900 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-500 dark:text-slate-400">
                ড্র্যাগ / ↑↓ মোড:
              </span>
              <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setMoveWithDate(true)}
                  className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                    moveWithDate
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  বিষয় + তারিখসহ সরবে
                </button>
                <button
                  type="button"
                  onClick={() => setMoveWithDate(false)}
                  className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                    !moveWithDate
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  তারিখ ঠিক রেখে বিষয় সরবে
                </button>
              </div>
              {conflictIds.size > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 font-bold">
                  <AlertTriangle className="w-3 h-3" />
                  একই দিনে ও একই সময়ে একাধিক পরীক্ষা পড়েছে
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetDefaultSubjects}
                className="px-2 py-1 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold cursor-pointer"
              >
                ডিফল্ট বিষয়
              </button>
              <button
                type="button"
                onClick={handleAddRow}
                className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-extrabold inline-flex items-center gap-1 cursor-pointer hover:bg-emerald-100"
              >
                <Plus className="w-3 h-3" />
                <span>বিষয় যোগ</span>
              </button>
            </div>
          </div>
        )}

        {/* Printable Table Body */}
        <div className="p-5 space-y-4">
          <div className="text-center space-y-0.5 border-b border-transparent print:border-slate-900 print:pb-2.5">
            <h2 className="text-lg font-black text-slate-900 dark:text-white print:text-slate-900">
              {schoolMeta.name}
            </h2>
            {(schoolMeta.address || schoolMeta.eiin) && (
              <p className="hidden print:block text-[11px] font-medium text-slate-700">
                {schoolMeta.address}
                {schoolMeta.address && schoolMeta.eiin ? ' • ' : ''}
                {schoolMeta.eiin ? `EIIN: ${schoolMeta.eiin}` : ''}
              </p>
            )}
            <p className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-300 print:text-slate-900">
              {selectedExam} — পরীক্ষার সময়সূচি ({gradeLabel})
            </p>
          </div>

          {entries.length === 0 ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl space-y-3">
              <p>
                উপরের &ldquo;অটো-ফিল&rdquo; বাটনে ক্লিক করে শুক্র-শনি বাদ দিয়ে স্বয়ংক্রিয় রুটিন তৈরি করুন।
              </p>
              <button
                type="button"
                onClick={handleAddRow}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> খালি সারি যোগ করুন
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse border border-slate-300 dark:border-slate-700 print:border-slate-500">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-extrabold print:bg-slate-100 print:text-slate-900">
                    <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-2 text-center w-16 print:hidden">
                      সাজান
                    </th>
                    <th className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-2.5 py-2 text-center w-11">
                      ক্রম
                    </th>
                    <th className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-3 py-2 text-left">
                      বিষয়ের নাম
                    </th>
                    <th className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-2.5 py-2 text-center w-36">
                      তারিখ
                    </th>
                    <th className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-2.5 py-2 text-center w-24">
                      বার
                    </th>
                    <th className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-2.5 py-2 text-center w-56">
                      শিফট ও সময়
                    </th>
                    <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-2 text-center w-10 print:hidden">
                      মুছুন
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((row, idx) => {
                    const shift = resolveEntryShift(row);
                    const isAfternoon = shift === 'afternoon';
                    const isConflict = conflictIds.has(row.id);
                    const isDragging = draggedIndex === idx;
                    const isDragOver = dragOverIndex === idx && draggedIndex !== null && draggedIndex !== idx;

                    return (
                      <tr
                        key={row.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedIndex(idx);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(idx));
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverIndex !== idx) setDragOverIndex(idx);
                        }}
                        onDragLeave={() => {
                          if (dragOverIndex === idx) setDragOverIndex(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const fromIdx =
                            draggedIndex !== null
                              ? draggedIndex
                              : Number(e.dataTransfer.getData('text/plain'));
                          if (Number.isInteger(fromIdx)) {
                            handleMove(fromIdx, idx);
                          }
                          setDraggedIndex(null);
                          setDragOverIndex(null);
                        }}
                        onDragEnd={() => {
                          setDraggedIndex(null);
                          setDragOverIndex(null);
                        }}
                        className={`transition-colors ${
                          isDragging ? 'opacity-40 bg-emerald-50 dark:bg-emerald-950/30' : ''
                        } ${
                          isDragOver
                            ? 'outline-2 outline-[#0B5D3B] bg-emerald-50/70 dark:bg-emerald-950/40'
                            : isConflict
                            ? 'bg-amber-50/70 dark:bg-amber-950/25'
                            : isAfternoon
                            ? 'bg-amber-50/35 dark:bg-amber-950/15 print:bg-white'
                            : ''
                        }`}
                      >
                        {/* Drag Handle + Up/Down Buttons (Screen Only) */}
                        <td className="border border-slate-300 dark:border-slate-700 px-1 py-1 text-center print:hidden">
                          <div className="inline-flex items-center gap-0.5">
                            <span
                              className="p-1 text-slate-400 hover:text-[#0B5D3B] cursor-grab active:cursor-grabbing"
                              title="ড্র্যাগ করে উপরে বা নিচে নিন"
                            >
                              <GripVertical className="w-3.5 h-3.5" />
                            </span>
                            <div className="flex flex-col">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMove(idx, idx - 1)}
                                className="p-0.5 text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-25 cursor-pointer"
                                aria-label="উপরে নিন"
                                title="উপরে নিন"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === entries.length - 1}
                                onClick={() => handleMove(idx, idx + 1)}
                                className="p-0.5 text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-25 cursor-pointer"
                                aria-label="নিচে নিন"
                                title="নিচে নিন"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </td>

                        <td className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-2 py-1.5 text-center font-bold">
                          {toBanglaDigits(idx + 1)}
                        </td>

                        {/* Subject Name (Editable on screen, crisp text on print) */}
                        <td className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-2.5 py-1 font-bold">
                          <input
                            type="text"
                            value={row.subjectName}
                            onChange={(e) => updateEntry(row.id, { subjectName: e.target.value })}
                            className="w-full bg-transparent font-bold outline-none focus:bg-slate-50 dark:focus:bg-slate-800 rounded px-1 py-0.5 print:hidden"
                            aria-label="বিষয়ের নাম"
                          />
                          <span className="hidden print:inline font-extrabold text-slate-900">
                            {row.subjectName}
                          </span>
                        </td>

                        {/* Date (Editable picker on screen, Bangladesh DD/MM/YYYY on print) */}
                        <td className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-2 py-1 text-center">
                          <input
                            type="date"
                            value={row.examDate}
                            onChange={(e) => updateEntry(row.id, { examDate: e.target.value })}
                            className="bg-transparent text-center font-mono font-bold outline-none print:hidden"
                            aria-label="পরীক্ষার তারিখ"
                          />
                          <span className="hidden print:inline font-bold text-slate-900">
                            {formatExamDateBn(row.examDate)}
                          </span>
                        </td>

                        <td className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-2.5 py-1.5 text-center font-semibold">
                          {row.dayLabelBn}
                        </td>

                        {/* Shift Toggle (Morning/Afternoon) + Editable Time */}
                        <td className="border border-slate-300 dark:border-slate-700 print:border-slate-500 px-2 py-1 text-center">
                          <div className="flex flex-col items-center gap-1 print:hidden">
                            <div className="inline-flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-700">
                              <button
                                type="button"
                                onClick={() => handleShiftChange(row.id, 'morning')}
                                className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[10px] font-extrabold transition cursor-pointer ${
                                  !isAfternoon
                                    ? 'bg-[#0B5D3B] text-white'
                                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                <Sun className="w-2.5 h-2.5" /> সকাল
                              </button>
                              <button
                                type="button"
                                onClick={() => handleShiftChange(row.id, 'afternoon')}
                                className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[10px] font-extrabold transition cursor-pointer ${
                                  isAfternoon
                                    ? 'bg-amber-600 text-white'
                                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                <Sunset className="w-2.5 h-2.5" /> বিকাল
                              </button>
                            </div>
                            <div className="inline-flex items-center gap-1 text-[10.5px] font-mono font-bold">
                              <input
                                type="time"
                                value={row.startTime}
                                onChange={(e) => updateEntry(row.id, { startTime: e.target.value })}
                                className="w-[82px] bg-transparent border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 text-center"
                                aria-label="শুরুর সময়"
                              />
                              <span className="text-slate-400">–</span>
                              <input
                                type="time"
                                value={row.endTime}
                                onChange={(e) => updateEntry(row.id, { endTime: e.target.value })}
                                className="w-[82px] bg-transparent border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 text-center"
                                aria-label="শেষের সময়"
                              />
                            </div>
                          </div>
                          <span className="hidden print:inline font-bold text-slate-900 whitespace-nowrap">
                            {formatExamTimeRangeBn(row.startTime, row.endTime, shift)}
                          </span>
                        </td>

                        {/* Delete Row (Screen Only) */}
                        <td className="border border-slate-300 dark:border-slate-700 px-1 py-1 text-center print:hidden">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                            aria-label="বিষয়টি বাদ দিন"
                            title="বিষয়টি বাদ দিন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Print-only Instructions & Signature Footer */}
          {entries.length > 0 && (
            <div className="hidden print:block pt-5 space-y-8 text-[11px] text-slate-800">
              <div className="space-y-1 border-t border-slate-300 pt-2">
                <p className="font-extrabold">বিশেষ নির্দেশাবলি:</p>
                <p>• পরীক্ষা শুরুর কমপক্ষে ১৫ মিনিট পূর্বে সকল পরীক্ষার্থীকে নিজ নিজ আসনে উপস্থিত থাকতে হবে।</p>
                <p>• সকাল ও বিকাল উভয় শিফটের পরীক্ষার সময়সূচি ভালোভাবে লক্ষ্য করার জন্য অনুরোধ করা হলো।</p>
              </div>
              <div className="flex items-end justify-between font-bold pt-4">
                <div className="text-center">
                  <div className="w-44 border-t border-slate-500 pt-1">পরীক্ষা নিয়ন্ত্রক / সহকারী প্রধান শিক্ষক</div>
                </div>
                <div className="text-center">
                  <div className="w-48 border-t border-slate-900 pt-1 font-extrabold text-slate-900">
                    {schoolMeta.principalTitle}
                  </div>
                  <div className="text-[10px] font-normal text-slate-600">{schoolMeta.name}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

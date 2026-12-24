'use client';

import React, { useMemo, useState } from 'react';
import { CalendarDays, Copy, Printer, Save, Sparkles, X } from 'lucide-react';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import { settingsService } from '@/services/settingsService';
import {
  copyExamRoutineToGrade,
  type ExamRoutineEntry,
  type ExamRoutineGradeKey,
  generateAutoFilledExamRoutine,
  getBanglaWeekdayLabel,
  getStoredExamRoutine,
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
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('13:00');
  const [skipFriSat, setSkipFriSat] = useState(true);
  const [gapDays, setGapDays] = useState(0);
  const [copyTargetGrade, setCopyTargetGrade] = useState<ExamRoutineGradeKey>('7th');
  const [entries, setEntries] = useState<ExamRoutineEntry[]>(() =>
    getStoredExamRoutine(initialExam || examOptions[0] || '', '6th'),
  );
  const [statusMsg, setStatusMsg] = useState<string>('');

  const schoolName = useMemo(
    () => (typeof window !== 'undefined' ? settingsService.getSettings().schoolName : '') || 'শিক্ষা প্রতিষ্ঠান',
    [],
  );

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
  };

  const handleAutoFill = () => {
    const generated = generateAutoFilledExamRoutine({
      subjects: DEFAULT_SUBJECTS_BY_GRADE[selectedGrade],
      startDate,
      startTime,
      endTime,
      skipWeekdays: skipFriSat ? [5, 6] : [],
      gapDays,
    });
    setEntries(generated);
    notify(`${toBanglaDigits(generated.length)}টি বিষয়ের রুটিন স্বয়ংক্রিয়ভাবে পূরণ করা হয়েছে।`);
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

  const gradeLabel = GRADES.find((g) => g.id === selectedGrade)?.labelBn || selectedGrade;

  return (
    <div
      className="print-modal-active fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      aria-label="পরীক্ষার রুটিন অটো-ফিল"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto print:shadow-none print:border-none print:max-h-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#0B5D3B]" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              পরীক্ষার রুটিন অটো-ফিল ও প্রিন্ট
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={entries.length === 0}
              className="h-8.5 px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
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
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3 text-xs print:hidden">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <label className="space-y-1">
              <span className="font-bold text-slate-500">পরীক্ষা</span>
              <select
                value={selectedExam}
                onChange={(e) => handleLoadScope(e.target.value, selectedGrade)}
                className="w-full h-8.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
              >
                {(examOptions.length > 0 ? examOptions : [selectedExam]).map((ex) => (
                  <option key={ex} value={ex}>
                    {ex}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-500">শ্রেণি</span>
              <select
                value={selectedGrade}
                onChange={(e) => handleLoadScope(selectedExam, e.target.value as ExamRoutineGradeKey)}
                className="w-full h-8.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
              >
                {GRADES.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.labelBn}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-500">শুরুর তারিখ</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-8.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
              />
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-500">শুরু সময়</span>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full h-8.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
              />
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-500">শেষ সময়</span>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full h-8.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
              />
            </label>

            <label className="space-y-1">
              <span className="font-bold text-slate-500">বিরতি (দিন)</span>
              <input
                type="number"
                min={0}
                max={7}
                value={gapDays}
                onChange={(e) => setGapDays(Number(e.target.value) || 0)}
                className="w-full h-8.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-center"
              />
            </label>
          </div>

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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAutoFill}
                className="h-8.5 px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>অটো-ফিল তৈরি করুন</span>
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
                  className="h-8.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold"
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

        {/* Printable Table Body */}
        <div className="p-5 space-y-4">
          <div className="text-center space-y-0.5">
            <h2 className="text-lg font-black text-slate-900 dark:text-white">{schoolName}</h2>
            <p className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-300">
              {selectedExam} — পরীক্ষার সময়সূচি ({gradeLabel})
            </p>
          </div>

          {entries.length === 0 ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
              উপরের &ldquo;অটো-ফিল তৈরি করুন&rdquo; বাটনে ক্লিক করে শুক্র-শনি বাদ দিয়ে স্বয়ংক্রিয় রুটিন তৈরি করুন।
            </div>
          ) : (
            <table className="w-full text-xs border-collapse border border-slate-300 dark:border-slate-700">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-extrabold">
                  <th className="border border-slate-300 dark:border-slate-700 px-3 py-2 text-center w-12">ক্রম</th>
                  <th className="border border-slate-300 dark:border-slate-700 px-3 py-2 text-left">বিষয়ের নাম</th>
                  <th className="border border-slate-300 dark:border-slate-700 px-3 py-2 text-center w-36">তারিখ</th>
                  <th className="border border-slate-300 dark:border-slate-700 px-3 py-2 text-center w-24">বার</th>
                  <th className="border border-slate-300 dark:border-slate-700 px-3 py-2 text-center w-36">সময়</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-center font-bold">
                      {toBanglaDigits(idx + 1)}
                    </td>
                    <td className="border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-bold">
                      {row.subjectName}
                    </td>
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-center">
                      <input
                        type="date"
                        value={row.examDate}
                        onChange={(e) => updateEntry(row.id, { examDate: e.target.value })}
                        className="bg-transparent text-center font-mono font-bold outline-none print:appearance-none"
                      />
                    </td>
                    <td className="border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-center font-semibold">
                      {row.dayLabelBn}
                    </td>
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-center font-mono font-bold">
                      {row.startTime} – {row.endTime}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

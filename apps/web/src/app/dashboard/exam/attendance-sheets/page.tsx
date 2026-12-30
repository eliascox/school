'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Printer } from 'lucide-react';
import { studentService } from '@/services/studentService';
import {
  settingsService,
  type SchoolSettings,
  getEnglishAddress,
  getEnglishSchoolName,
} from '@/services/settingsService';
import { languageService } from '@/services/languageService';
import { formatAdmitExamTitle } from '@/lib/admitCardStudioUtils';
import { getSyncedExamSetup, useAcademicSetupSync } from '@/lib/academicSetupSync';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import {
  type ExamAttendanceSheetFormat,
  resolveExamAttendanceSubjects,
  sortAttendanceRowsByRoll,
} from '@/lib/examAttendanceSheetUtils';

type GradeKey = '6th' | '7th' | '8th' | '9th' | '10th';

const GRADES: Array<{ id: GradeKey; labelBn: string }> = [
  { id: '6th', labelBn: '৬ষ্ঠ শ্রেণি' },
  { id: '7th', labelBn: '৭ম শ্রেণি' },
  { id: '8th', labelBn: '৮ম শ্রেণি' },
  { id: '9th', labelBn: '৯ম শ্রেণি' },
  { id: '10th', labelBn: '১০ম শ্রেণি' },
];

export default function ExamAttendanceSheetsPage() {
  const [mounted, setMounted] = useState(false);
  const [format, setFormat] = useState<ExamAttendanceSheetFormat>('by_subject_a4');
  const [selectedGrade, setSelectedGrade] = useState<GradeKey>('6th');
  const [selectedSection, setSelectedSection] = useState('A');
  const [selectedGroup, setSelectedGroup] = useState('বিজ্ঞান');
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('');
  const [examDateOverride, setExamDateOverride] = useState('');
  const [roomLabel, setRoomLabel] = useState('');
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [appLang, setAppLang] = useState<'bn' | 'en'>(() => languageService.getLanguage());
  const isEn = appLang === 'en';

  const { examOptions, defaultActiveExam, sectionsForGrade } = useAcademicSetupSync(selectedGrade);
  const [selectedExam, setSelectedExam] = useState(() => getSyncedExamSetup().defaultActiveExam);

  useEffect(() => {
    setMounted(true);
    setSchoolSettings(settingsService.getSettings());
    return languageService.subscribe((next) => setAppLang(next));
  }, []);

  useEffect(() => {
    if (examOptions.length > 0 && !examOptions.includes(selectedExam)) {
      setSelectedExam(defaultActiveExam);
    }
  }, [examOptions, selectedExam, defaultActiveExam]);

  const isUpper = selectedGrade === '9th' || selectedGrade === '10th';

  const subjects = useMemo(() => {
    if (!mounted) return [];
    return resolveExamAttendanceSubjects({
      examTitle: selectedExam,
      grade: selectedGrade,
      group: isUpper ? selectedGroup : 'সাধারণ',
    });
  }, [mounted, selectedExam, selectedGrade, selectedGroup, isUpper]);

  const activeSubject = useMemo(() => {
    return subjects.find((s) => s.code === selectedSubjectCode) || subjects[0] || null;
  }, [subjects, selectedSubjectCode]);

  const students = useMemo(() => {
    if (!mounted) return [];
    const list = studentService.getStudentsByFilter(
      selectedGrade,
      isUpper ? undefined : selectedSection,
      isUpper ? selectedGroup : undefined,
    );
    return sortAttendanceRowsByRoll(
      list.map((s, idx) => ({
        id: s.id,
        roll: String(s.roll || String(idx + 1).padStart(2, '0')).trim(),
        name: s.name,
        section: s.section || s.branch || selectedSection || 'A',
        group: isUpper ? selectedGroup : s.group || 'সাধারণ',
      })),
    );
  }, [mounted, selectedGrade, selectedSection, selectedGroup, isUpper]);

  const printCss = useMemo(() => {
    if (format === 'all_subjects_legal') {
      return `@media print { @page { size: legal landscape; margin: 8mm; } }`;
    }
    return `@media print { @page { size: A4 portrait; margin: 10mm; } }`;
  }, [format]);

  if (!mounted) {
    return <div className="p-10 text-center text-xs font-bold text-slate-400">লোড হচ্ছে...</div>;
  }

  const gradeLabel = GRADES.find((g) => g.id === selectedGrade)?.labelBn || selectedGrade;
  const effectiveDate = examDateOverride || activeSubject?.examDate || '';

  return (
    <div className="min-h-full bg-slate-50/70 dark:bg-slate-950 print:bg-white pb-10">
      <style>{printCss}</style>

      {/* Single h-14 Sticky Command Bar */}
      <nav
        aria-label="পরীক্ষার হাজিরা ও স্বাক্ষর শীট কমান্ড বার"
        className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 flex items-center justify-between gap-2 print:hidden"
      >
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
          <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0 text-xs font-bold">
            <button
              type="button"
              onClick={() => setFormat('by_subject_a4')}
              className={`h-8 px-2.5 rounded-lg cursor-pointer whitespace-nowrap ${
                format === 'by_subject_a4'
                  ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              বিষয়ভিত্তিক (A4)
            </button>
            <button
              type="button"
              onClick={() => setFormat('all_subjects_legal')}
              className={`h-8 px-2.5 rounded-lg cursor-pointer whitespace-nowrap ${
                format === 'all_subjects_legal'
                  ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              সকল বিষয় রেজিস্টার (Legal)
            </button>
          </div>

          <select
            value={selectedExam}
            onChange={(e) => setSelectedExam(e.target.value)}
            aria-label="পরীক্ষা নির্বাচন"
            className="h-8.5 max-w-[180px] px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold truncate focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
          >
            {examOptions.map((ex) => (
              <option key={ex} value={ex}>
                {ex}
              </option>
            ))}
          </select>

          <select
            value={selectedGrade}
            onChange={(e) => setSelectedGrade(e.target.value as GradeKey)}
            aria-label="শ্রেণি নির্বাচন"
            className="h-8.5 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
          >
            {GRADES.map((g) => (
              <option key={g.id} value={g.id}>
                {g.labelBn}
              </option>
            ))}
          </select>

          {isUpper ? (
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              aria-label="বিভাগ নির্বাচন"
              className="h-8.5 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
            >
              <option value="বিজ্ঞান">বিজ্ঞান</option>
              <option value="মানবিক">মানবিক</option>
              <option value="ব্যবসায় শিক্ষা">ব্যবসায় শিক্ষা</option>
            </select>
          ) : (
            <select
              value={selectedSection}
              onChange={(e) => setSelectedSection(e.target.value)}
              aria-label="শাখা নির্বাচন"
              className="h-8.5 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
            >
              {(sectionsForGrade.length > 0
                ? sectionsForGrade.map((s) => s.value)
                : ['A']
              ).map((sec) => (
                <option key={sec} value={sec}>
                  শাখা {sec}
                </option>
              ))}
            </select>
          )}

          {format === 'by_subject_a4' && (
            <>
              <select
                value={activeSubject?.code || ''}
                onChange={(e) => setSelectedSubjectCode(e.target.value)}
                aria-label="বিষয় নির্বাচন"
                className="h-8.5 max-w-[175px] px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold truncate focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              >
                {subjects.map((sub) => (
                  <option key={sub.code} value={sub.code}>
                    {sub.name}
                  </option>
                ))}
              </select>

              <input
                type="date"
                value={examDateOverride}
                onChange={(e) => setExamDateOverride(e.target.value)}
                aria-label="পরীক্ষার তারিখ"
                className="h-8.5 px-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
            </>
          )}

          <input
            type="text"
            value={roomLabel}
            onChange={(e) => setRoomLabel(e.target.value)}
            placeholder="কক্ষ নং (ঐচ্ছিক)"
            className="h-8.5 w-28 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
          />
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="h-9 px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Printer className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">প্রিন্ট / PDF</span>
        </button>
      </nav>

      {/* Printable Sheet Canvas */}
      <div className="max-w-[1360px] mx-auto p-3 sm:p-5 print:p-0 print:max-w-none">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs print:shadow-none print:border-none print:p-0 space-y-4 text-slate-900 dark:text-white print:text-black">
          <div className="text-center border-b-2 border-slate-900 pb-3 space-y-1">
            <h1 className="text-xl font-black">
              {isEn
                ? getEnglishSchoolName(schoolSettings, 'Baraitali High School')
                : schoolSettings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়'}
            </h1>
            {(isEn ? getEnglishAddress(schoolSettings, '') : schoolSettings?.address) && (
              <p className="text-xs font-semibold text-slate-600 print:text-black">
                {isEn ? getEnglishAddress(schoolSettings, '') : schoolSettings?.address}
              </p>
            )}
            <p className="text-xs font-extrabold pt-0.5">
              {formatAdmitExamTitle(selectedExam, appLang)} —{' '}
              {format === 'by_subject_a4'
                ? isEn
                  ? 'Examinee Attendance & Script Signature Sheet'
                  : 'পরীক্ষার্থীর উপস্থিতি ও উত্তরপত্র স্বাক্ষর শীট'
                : isEn
                  ? 'All-Subjects Combined Exam Attendance Register'
                  : 'সকল বিষয়ের সম্মিলিত পরীক্ষার হাজিরা রেজিস্টার'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4 text-[11.5px] font-bold pt-1">
              <span>{isEn ? `Class: ${selectedGrade}` : `শ্রেণি: ${gradeLabel}`}</span>
              <span>
                {isUpper
                  ? isEn
                    ? `Group: ${selectedGroup}`
                    : `বিভাগ: ${selectedGroup}`
                  : isEn
                    ? `Section: ${selectedSection}`
                    : `শাখা: ${selectedSection}`}
              </span>
              {format === 'by_subject_a4' && activeSubject && (
                <span>
                  {isEn ? 'Subject:' : 'বিষয়:'} {activeSubject.name} (
                  {isEn ? activeSubject.code : toBanglaDigits(activeSubject.code)})
                </span>
              )}
              {format === 'by_subject_a4' && effectiveDate && <span>তারিখ: {effectiveDate}</span>}
              {roomLabel && <span>কক্ষ নং: {roomLabel}</span>}
              <span>মোট পরীক্ষার্থী: {toBanglaDigits(students.length)} জন</span>
            </div>
          </div>

          {students.length === 0 ? (
            <div className="py-14 text-center text-xs font-bold text-slate-400 flex flex-col items-center gap-2">
              <ClipboardCheck className="w-7 h-7 text-slate-300" />
              <span>নির্বাচিত শ্রেণি ও শাখায় কোনো শিক্ষার্থী নেই।</span>
            </div>
          ) : format === 'by_subject_a4' ? (
            <table className="w-full text-xs border-collapse border border-slate-900">
              <thead>
                <tr className="bg-slate-100 print:bg-slate-100 font-extrabold">
                  <th className="border border-slate-900 px-2 py-2 text-center w-12">ক্রম</th>
                  <th className="border border-slate-900 px-2 py-2 text-center w-16">রোল</th>
                  <th className="border border-slate-900 px-3 py-2 text-left">পরীক্ষার্থীর নাম</th>
                  <th className="border border-slate-900 px-2 py-2 text-center w-36">উত্তরপত্র নং</th>
                  <th className="border border-slate-900 px-2 py-2 text-center w-20">অতিরিক্ত পাতা</th>
                  <th className="border border-slate-900 px-3 py-2 text-center w-40">পরীক্ষার্থীর স্বাক্ষর</th>
                  <th className="border border-slate-900 px-2 py-2 text-center w-24">মন্তব্য</th>
                </tr>
              </thead>
              <tbody>
                {students.map((st, idx) => (
                  <tr key={st.id} className="h-8">
                    <td className="border border-slate-900 px-2 py-1.5 text-center font-bold">
                      {toBanglaDigits(idx + 1)}
                    </td>
                    <td className="border border-slate-900 px-2 py-1.5 text-center font-mono font-extrabold">
                      {toBanglaDigits(st.roll)}
                    </td>
                    <td className="border border-slate-900 px-3 py-1.5 font-bold">{st.name}</td>
                    <td className="border border-slate-900 px-2 py-1.5" />
                    <td className="border border-slate-900 px-2 py-1.5" />
                    <td className="border border-slate-900 px-3 py-1.5" />
                    <td className="border border-slate-900 px-2 py-1.5" />
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-[10.5px] border-collapse border border-slate-900">
                <thead>
                  <tr className="bg-slate-100 print:bg-slate-100 font-extrabold">
                    <th className="border border-slate-900 px-1.5 py-2 text-center w-12">রোল</th>
                    <th className="border border-slate-900 px-2.5 py-2 text-left min-w-[140px]">
                      পরীক্ষার্থীর নাম
                    </th>
                    {subjects.map((sub) => (
                      <th key={sub.code} className="border border-slate-900 px-1.5 py-1.5 text-center">
                        <div className="font-extrabold leading-tight">{sub.shortName}</div>
                        {sub.examDate && (
                          <div className="font-mono text-[9px] font-semibold opacity-80">
                            {sub.examDate}
                          </div>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {students.map((st) => (
                    <tr key={st.id} className="h-7.5">
                      <td className="border border-slate-900 px-1.5 py-1 text-center font-mono font-extrabold">
                        {toBanglaDigits(st.roll)}
                      </td>
                      <td className="border border-slate-900 px-2.5 py-1 font-bold">{st.name}</td>
                      {subjects.map((sub) => (
                        <td key={`${st.id}-${sub.code}`} className="border border-slate-900 px-1 py-1" />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Invigilator Summary Footer */}
          <div className="pt-8 grid grid-cols-3 gap-4 text-xs font-bold">
            <div>
              মোট পরীক্ষার্থী: {toBanglaDigits(students.length)} জন · উপস্থিত: ______ জন · অনুপস্থিত: ______ জন
            </div>
            <div className="text-center">
              <span className="inline-block border-t border-slate-900 px-6 pt-1">
                কক্ষ পরিদর্শকের স্বাক্ষর ও তারিখ
              </span>
            </div>
            <div className="text-right">
              <span className="inline-block border-t border-slate-900 px-6 pt-1">
                পরীক্ষা নিয়ন্ত্রক / প্রধান শিক্ষক
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

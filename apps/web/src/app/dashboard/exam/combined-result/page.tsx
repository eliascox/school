'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Layers,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import { studentService } from '@/services/studentService';
import { resultService } from '@/services/resultService';
import {
  settingsService,
  type SchoolSettings,
  getEnglishAddress,
  getEnglishSchoolName,
} from '@/services/settingsService';
import { languageService } from '@/services/languageService';
import { formatAdmitExamTitle } from '@/lib/admitCardStudioUtils';
import { useAcademicSetupSync } from '@/lib/academicSetupSync';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import { getStudentReligion } from '@/lib/religionUtils';
import { showToast } from '@/components/ui/ToastProvider';
import {
  buildCombinedExamExcelRows,
  computeCombinedMultiExamResults,
  type ExamWeightTerm,
} from '@/lib/combinedExamResultUtils';

type GradeKey = '6th' | '7th' | '8th' | '9th' | '10th';

const GRADES: Array<{ id: GradeKey; labelBn: string }> = [
  { id: '6th', labelBn: '৬ষ্ঠ শ্রেণি' },
  { id: '7th', labelBn: '৭ম শ্রেণি' },
  { id: '8th', labelBn: '৮ম শ্রেণি' },
  { id: '9th', labelBn: '৯ম শ্রেণি' },
  { id: '10th', labelBn: '১০ম শ্রেণি' },
];

export default function CombinedMultiExamResultPage() {
  const [mounted, setMounted] = useState(false);
  const [selectedGrade, setSelectedGrade] = useState<GradeKey>('6th');
  const [selectedSection, setSelectedSection] = useState('A');
  const [selectedGroup, setSelectedGroup] = useState('বিজ্ঞান');
  const [maxFailAllowed, setMaxFailAllowed] = useState<number | null>(0);
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [appLang, setAppLang] = useState<'bn' | 'en'>(() => languageService.getLanguage());
  const isEn = appLang === 'en';

  const { examOptions, sectionsForGrade } = useAcademicSetupSync(selectedGrade);

  const [terms, setTerms] = useState<ExamWeightTerm[]>([
    { examTitle: 'অর্ধ-বার্ষিক পরীক্ষা ২০২৬', weightPct: 40 },
    { examTitle: 'বার্ষিক পরীক্ষা ২০২৬', weightPct: 60 },
  ]);

  useEffect(() => {
    setMounted(true);
    setSchoolSettings(settingsService.getSettings());
    return languageService.subscribe((next) => setAppLang(next));
  }, []);

  useEffect(() => {
    if (examOptions.length >= 2) {
      setTerms((prev) => {
        const allValid = prev.every((t) => examOptions.includes(t.examTitle));
        if (allValid) return prev;
        return [
          { examTitle: examOptions[1] || examOptions[0], weightPct: 40 },
          { examTitle: examOptions[0], weightPct: 60 },
        ];
      });
    } else if (examOptions.length === 1) {
      setTerms([{ examTitle: examOptions[0], weightPct: 100 }]);
    }
  }, [examOptions]);

  const isUpper = selectedGrade === '9th' || selectedGrade === '10th';

  const cohortStudents = useMemo(() => {
    if (!mounted) return [];
    const list = studentService.getStudentsByFilter(
      selectedGrade,
      isUpper ? undefined : selectedSection,
      isUpper ? selectedGroup : undefined,
    );
    return list.map((s, idx) => ({
      id: s.id,
      roll: String(s.roll || String(idx + 1).padStart(2, '0')).trim(),
      name: s.name,
      grade: selectedGrade,
      section: s.section || s.branch || selectedSection || 'A',
      group: isUpper ? selectedGroup : s.group || 'সাধারণ',
      optionalSubject: s.optionalSubject || '',
      religion: getStudentReligion(s as { religion?: string; name?: string }),
    }));
  }, [mounted, selectedGrade, selectedSection, selectedGroup, isUpper]);

  const combined = useMemo(() => {
    return computeCombinedMultiExamResults({
      students: cohortStudents,
      terms,
      publishMaxFailCount: maxFailAllowed,
      evaluateExam: (examTitle, st) => {
        const fullStudent = cohortStudents.find((c) => c.id === st.id) || st;
        return resultService.calculateStudentResult({
          examId: examTitle,
          student: fullStudent,
          grade: st.grade,
          branch: isUpper ? st.group : st.section,
          group: st.group,
        });
      },
    });
  }, [cohortStudents, terms, maxFailAllowed, isUpper]);

  const weightSum = terms.reduce((s, t) => s + (Number(t.weightPct) || 0), 0);

  const applyPreset = (weights: number[]) => {
    setTerms((prev) =>
      weights.map((w, idx) => ({
        examTitle:
          prev[idx]?.examTitle ||
          examOptions[idx % Math.max(1, examOptions.length)] ||
          `পরীক্ষা ${idx + 1}`,
        weightPct: w,
      })),
    );
  };

  const handleExportExcel = async () => {
    if (combined.rows.length === 0) {
      showToast('এক্সপোর্ট করার মতো কোনো সমন্বিত ফলাফল নেই।', 'info');
      return;
    }
    const XLSX = await import('xlsx');
    const excelRows = buildCombinedExamExcelRows(combined.rows, combined.normalizedTerms);
    const ws = XLSX.utils.json_to_sheet(excelRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Combined_Result');
    XLSX.writeFile(wb, `Combined_Result_${selectedGrade}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('সমন্বিত ফলাফল Excel ফাইলে ডাউনলোড হয়েছে।', 'success');
  };

  const handleExportWord = async () => {
    if (combined.rows.length === 0) {
      showToast('এক্সপোর্ট করার মতো কোনো সমন্বিত ফলাফল নেই।', 'info');
      return;
    }
    const { downloadWordDocument } = await import('@/lib/wordExportUtils');
    const wordRows = buildCombinedExamExcelRows(combined.rows, combined.normalizedTerms);
    downloadWordDocument({
      fileName: `Combined_Result_${selectedGrade}_${new Date().toISOString().slice(0, 10)}.doc`,
      title: 'সমন্বিত বহু-পরীক্ষা ফলাফল ও মেধাক্রম',
      metaPairs: [
        { label: 'শ্রেণি', value: selectedGrade },
        { label: 'শাখা/বিভাগ', value: isUpper ? selectedGroup : selectedSection },
      ],
      rows: wordRows,
      settings: schoolSettings,
      lang: appLang,
    });
    showToast('সমন্বিত ফলাফল Word (.doc) ফাইলে ডাউনলোড হয়েছে।', 'success');
  };

  if (!mounted) {
    return <div className="p-10 text-center text-xs font-bold text-slate-400">লোড হচ্ছে...</div>;
  }

  const gradeLabel = GRADES.find((g) => g.id === selectedGrade)?.labelBn || selectedGrade;

  return (
    <div className="min-h-full bg-slate-50/70 dark:bg-slate-950 print:bg-white pb-10">
      {/* Single h-14 Sticky Command Bar */}
      <nav
        aria-label="সমন্বিত বহু-পরীক্ষা ফলাফল কমান্ড বার"
        className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 flex items-center justify-between gap-2 print:hidden"
      >
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#0B5D3B] dark:text-emerald-300 shrink-0">
            <Layers className="w-4 h-4" />
            <span className="hidden md:inline">সমন্বিত ফলাফল (Multi-Exam)</span>
          </span>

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

          <select
            value={maxFailAllowed === null ? 'all' : String(maxFailAllowed)}
            onChange={(e) =>
              setMaxFailAllowed(e.target.value === 'all' ? null : Number(e.target.value))
            }
            aria-label="র‍্যাংকিং অনুমোদন সীমা"
            className="h-8.5 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
          >
            <option value="0">র‍্যাংক: সকল পাশ</option>
            <option value="1">র‍্যাংক: +১ ফেল</option>
            <option value="2">র‍্যাংক: +২ ফেল</option>
            <option value="all">র‍্যাংক: সবাই</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span className="hidden sm:inline">Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportWord}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-blue-600" />
            <span className="hidden sm:inline">Word</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">প্রিন্ট / PDF</span>
          </button>
        </div>
      </nav>

      <div className="max-w-[1360px] mx-auto p-3 sm:p-4 space-y-4 print:p-0 print:max-w-none">
        {/* Compact Exam Weights Configurator (Hidden on Print) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 text-xs print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-extrabold text-slate-700 dark:text-slate-200">ওয়েট প্রিসেট:</span>
              {[
                { label: '৪০% + ৬০%', w: [40, 60] },
                { label: '৫০% + ৫০%', w: [50, 50] },
                { label: '৩০% + ৭০%', w: [30, 70] },
                { label: '২০% + ৩০% + ৫০%', w: [20, 30, 50] },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyPreset(p.w)}
                  className="h-7 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 text-[11px] font-bold cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                  weightSum === 100
                    ? 'bg-emerald-50 text-[#0B5D3B] border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                মোট ওয়েট: {toBanglaDigits(weightSum)}%
              </span>
              {terms.length < 4 && (
                <button
                  type="button"
                  onClick={() =>
                    setTerms((prev) => [
                      ...prev,
                      { examTitle: examOptions[0] || 'বার্ষিক পরীক্ষা ২০২৬', weightPct: 20 },
                    ])
                  }
                  className="h-7 px-2.5 rounded-lg bg-[#0B5D3B] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> পরীক্ষা যোগ
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {terms.map((term, idx) => (
              <div
                key={`term-${idx}`}
                className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              >
                <select
                  value={term.examTitle}
                  onChange={(e) =>
                    setTerms((prev) =>
                      prev.map((t, i) => (i === idx ? { ...t, examTitle: e.target.value } : t)),
                    )
                  }
                  className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold truncate focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                >
                  {(examOptions.length > 0 ? examOptions : [term.examTitle]).map((ex) => (
                    <option key={ex} value={ex}>
                      {ex}
                    </option>
                  ))}
                </select>
                <div className="inline-flex items-center gap-1 shrink-0">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={term.weightPct}
                    onChange={(e) =>
                      setTerms((prev) =>
                        prev.map((t, i) =>
                          i === idx ? { ...t, weightPct: Number(e.target.value) || 0 } : t,
                        ),
                      )
                    }
                    className="w-14 h-8 px-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center font-mono font-extrabold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                  <span className="font-bold">%</span>
                </div>
                {terms.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setTerms((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                    aria-label="পরীক্ষা বাদ দিন"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Printable A4 Combined Result Sheet */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-7 shadow-xs print:shadow-none print:border-none print:p-0 space-y-4">
          <div className="text-center border-b-2 border-slate-900 dark:border-slate-700 pb-3 space-y-1">
            <h1 className="text-xl font-black text-slate-900 dark:text-white">
              {isEn
                ? getEnglishSchoolName(schoolSettings, 'Baraitali High School')
                : schoolSettings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়'}
            </h1>
            {(isEn ? getEnglishAddress(schoolSettings, '') : schoolSettings?.address) && (
              <p className="text-xs font-semibold text-slate-500">
                {isEn ? getEnglishAddress(schoolSettings, '') : schoolSettings?.address}
              </p>
            )}
            <div className="pt-1">
              <span className="inline-block px-4 py-1 rounded-full bg-[#0B5D3B] text-white text-xs font-extrabold">
                {isEn
                  ? `Combined Multi-Exam Final Result & Merit List (Class ${selectedGrade} — ${isUpper ? selectedGroup : `Section ${selectedSection}`})`
                  : `সমন্বিত বহু-পরীক্ষা চূড়ান্ত ফলাফল ও মেধা তালিকা (${gradeLabel} — ${isUpper ? selectedGroup : `শাখা ${selectedSection}`})`}
              </span>
            </div>
            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 pt-1">
              {isEn ? 'Combined Exams: ' : 'সমন্বয়কৃত পরীক্ষাসমূহ: '}
              {combined.normalizedTerms
                .map(
                  (t) =>
                    `${formatAdmitExamTitle(t.examTitle, appLang)} (${isEn ? t.weightPct : toBanglaDigits(t.weightPct)}%)`,
                )
                .join(' + ')}{' '}
              {isEn
                ? `· Total: ${combined.rows.length} · Passed: ${combined.passedCount} · Failed: ${combined.failedCount}`
                : `· মোট পরীক্ষার্থী: ${toBanglaDigits(combined.rows.length)} · উত্তীর্ণ: ${toBanglaDigits(combined.passedCount)} · অকৃতকার্য: ${toBanglaDigits(combined.failedCount)}`}
            </p>
          </div>

          {combined.rows.length === 0 ? (
            <div className="py-12 text-center text-xs font-bold text-slate-400">
              নির্বাচিত শ্রেণি ও শাখায় কোনো শিক্ষার্থী পাওয়া যায়নি।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse border border-slate-300 dark:border-slate-700">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 font-extrabold text-slate-800 dark:text-slate-100">
                    <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-center">মেধা</th>
                    <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-center">রোল</th>
                    <th className="border border-slate-300 dark:border-slate-700 px-3 py-2 text-left">শিক্ষার্থীর নাম</th>
                    {combined.normalizedTerms.map((t) => (
                      <th
                        key={t.examTitle}
                        className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-center"
                      >
                        {t.examTitle} ({toBanglaDigits(t.weightPct)}%)
                      </th>
                    ))}
                    <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-center">সমন্বিত নম্বর</th>
                    <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-center">শতকরা</th>
                    <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-center">চূড়ান্ত GPA</th>
                    <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-center">গ্রেড</th>
                  </tr>
                </thead>
                <tbody>
                  {combined.rows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-center font-black text-[#0B5D3B] dark:text-emerald-300">
                        {row.meritPosition ? toBanglaDigits(row.meritPosition) : '—'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-center font-mono font-bold">
                        {toBanglaDigits(row.roll)}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-bold">
                        {row.name}
                      </td>
                      {row.termSnapshots.map((snap) => (
                        <td
                          key={snap.examTitle}
                          className="border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-center font-mono"
                        >
                          {snap.hasData
                            ? `${toBanglaDigits(snap.obtainedMarks)} (${snap.gpa.toFixed(2)})`
                            : '—'}
                        </td>
                      ))}
                      <td className="border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-center font-mono font-bold">
                        {toBanglaDigits(row.weightedObtained)}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-center font-mono">
                        {toBanglaDigits(row.weightedPercentage)}%
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-center font-mono font-black">
                        {row.finalGPA.toFixed(2)}
                      </td>
                      <td
                        className={`border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-center font-black ${
                          row.hasFailed ? 'text-rose-600' : 'text-[#0B5D3B] dark:text-emerald-300'
                        }`}
                      >
                        {row.hasFailed
                          ? `F (${toBanglaDigits(row.failedCount)})`
                          : row.letterGrade}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

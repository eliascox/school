'use client';

import React, { useState, useMemo, useId } from 'react';
import Link from 'next/link';
import {
  TrendingUp,
  BarChart3,
  LayoutGrid,
  Table2,
  Download,
  ArrowUpRight,
  CheckCircle2,
  AlertTriangle,
  BookOpen,
} from 'lucide-react';
import { ExamItem } from '@/services/examService';
import { exportAnalyticsRowsToCsv } from '@/lib/dashboardAnalyticsUtils';
import { toBanglaDigits } from '@/lib/academicSessionUtils';

export interface SubjectHeatmapCell {
  gradeKey: string;
  gradeLabel: string;
  subjectName: string;
  assessedCount: number;
  passCount: number;
  failCount: number;
  passRate: number;
  avgMarks: number;
}

interface Props {
  rows: SubjectHeatmapCell[];
  exams: ExamItem[];
  selectedExam: string;
  onChangeExam: (examTitle: string) => void;
  selectedGrade: string;
  onChangeGrade: (grade: string) => void;
  lang?: 'bn' | 'en';
  hideInlineFilters?: boolean;
}

const GRADE_OPTIONS = [
  { key: '6th', labelBn: '৬ষ্ঠ শ্রেণি', labelEn: 'Class 6' },
  { key: '7th', labelBn: '৭ম শ্রেণি', labelEn: 'Class 7' },
  { key: '8th', labelBn: '৮ম শ্রেণি', labelEn: 'Class 8' },
  { key: '9th', labelBn: '৯ম শ্রেণি', labelEn: 'Class 9' },
  { key: '10th', labelBn: '১০ম শ্রেণি', labelEn: 'Class 10' },
];

export default function SubjectPerformanceHeatmap({
  rows,
  exams,
  selectedExam,
  onChangeExam,
  selectedGrade,
  onChangeGrade,
  lang = 'bn',
  hideInlineFilters = false,
}: Props) {
  const [displayMode, setDisplayMode] = useState<'chart' | 'heatmap' | 'table'>('chart');
  const examSelectId = useId();
  const gradeSelectId = useId();
  const isBn = lang === 'bn';
  const fmt = (n: number) => (isBn ? toBanglaDigits(n) : String(n));
  const formatGradeText = (label: string) =>
    isBn ? (label.includes('শ্রেণি') ? label : `${label} শ্রেণি`) : label;

  const summary = useMemo(() => {
    if (rows.length === 0) {
      return { avgPassRate: 0, avgScore: 0, strongCount: 0, riskCount: 0 };
    }
    const avgPassRate = Math.round(rows.reduce((s, r) => s + r.passRate, 0) / rows.length);
    const avgScore = Math.round(rows.reduce((s, r) => s + r.avgMarks, 0) / rows.length);
    const strongCount = rows.filter((r) => r.passRate >= 80).length;
    const riskCount = rows.filter((r) => r.passRate < 60).length;
    return { avgPassRate, avgScore, strongCount, riskCount };
  }, [rows]);

  const sortedForChart = useMemo(
    () => [...rows].sort((a, b) => b.passRate - a.passRate || b.avgMarks - a.avgMarks),
    [rows],
  );

  const handleExportCsv = () => {
    if (rows.length === 0 || typeof document === 'undefined') return;
    const csv = exportAnalyticsRowsToCsv(sortedForChart, lang);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `subject-analytics-${selectedGrade}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-2xs space-y-4">
      {/* Header + Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center shrink-0">
            <TrendingUp size={19} aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight">
              {isBn
                ? 'বিষয়ভিত্তিক ফলাফল চার্ট ও পাস/ফেল হিটম্যাপ'
                : 'Subject Performance Analytics & Pass/Fail Heatmap'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              {isBn
                ? 'পরীক্ষা ও শ্রেণি অনুযায়ী প্রতিটি বিষয়ের গড় নম্বর এবং পাসের হার (সবুজ ≥৮০%, হলুদ ৬০–৭৯%, লাল <৬০%)'
                : 'Pass percentage & mean score per subject (Green ≥80%, Amber 60–79%, Red <60%)'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {/* Chart / Heatmap / Table Toggle */}
          <div
            role="tablist"
            aria-label={isBn ? 'প্রদর্শনের ধরন' : 'Display mode'}
            className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700 text-xs font-bold"
          >
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === 'chart'}
              onClick={() => setDisplayMode('chart')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1.5 cursor-pointer ${
                displayMode === 'chart'
                  ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BarChart3 size={13} aria-hidden="true" />
              <span>{isBn ? 'বার চার্ট' : 'Bar Chart'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === 'heatmap'}
              onClick={() => setDisplayMode('heatmap')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1.5 cursor-pointer ${
                displayMode === 'heatmap'
                  ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <LayoutGrid size={13} aria-hidden="true" />
              <span>{isBn ? 'হিটম্যাপ' : 'Heatmap'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === 'table'}
              onClick={() => setDisplayMode('table')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1.5 cursor-pointer ${
                displayMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Table2 size={13} aria-hidden="true" />
              <span>{isBn ? 'ডেটা টেবিল' : 'Table'}</span>
            </button>
          </div>

          {!hideInlineFilters && (
            <>
              <label htmlFor={examSelectId} className="sr-only">
                {isBn ? 'পরীক্ষা নির্বাচন করুন' : 'Select examination'}
              </label>
              <select
                id={examSelectId}
                value={selectedExam}
                onChange={(e) => onChangeExam(e.target.value)}
                className="form-select form-select-compact w-auto min-w-[160px]"
              >
                {exams.length === 0 ? (
                  <option value={selectedExam}>{selectedExam || (isBn ? 'কোনো পরীক্ষা নেই' : 'No exams')}</option>
                ) : (
                  exams.map((ex) => (
                    <option key={ex.id} value={ex.title}>
                      {ex.title}
                    </option>
                  ))
                )}
              </select>

              <label htmlFor={gradeSelectId} className="sr-only">
                {isBn ? 'শ্রেণি নির্বাচন করুন' : 'Select class'}
              </label>
              <select
                id={gradeSelectId}
                value={selectedGrade}
                onChange={(e) => onChangeGrade(e.target.value)}
                className="form-select form-select-compact w-auto min-w-[125px]"
              >
                <option value="all">{isBn ? 'সকল শ্রেণি' : 'All Classes'}</option>
                {GRADE_OPTIONS.map((g) => (
                  <option key={g.key} value={g.key}>
                    {isBn ? g.labelBn : g.labelEn}
                  </option>
                ))}
              </select>
            </>
          )}

          {rows.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              <Download size={13} aria-hidden="true" />
              <span>CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Summary Pills */}
      {rows.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-between">
            <div>
              <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 block">
                {isBn ? 'গড় পাসের হার' : 'Avg Pass Rate'}
              </span>
              <span className="text-lg font-black tabular-nums text-[#0B5D3B] dark:text-emerald-300">
                {fmt(summary.avgPassRate)}%
              </span>
            </div>
            <TrendingUp size={18} className="text-[#0B5D3B]/70 dark:text-emerald-400/70" aria-hidden="true" />
          </div>

          <div className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
            <div>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
                {isBn ? 'গড় প্রাপ্ত নম্বর' : 'Mean Score'}
              </span>
              <span className="text-lg font-black tabular-nums text-slate-900 dark:text-white">
                {fmt(summary.avgScore)}
              </span>
            </div>
            <BookOpen size={18} className="text-teal-600/70 dark:text-teal-400/70" aria-hidden="true" />
          </div>

          <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-between">
            <div>
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 block">
                {isBn ? 'উত্তম বিষয় (≥৮০%)' : 'Strong (≥80%)'}
              </span>
              <span className="text-lg font-black tabular-nums text-emerald-700 dark:text-emerald-300">
                {fmt(summary.strongCount)}
              </span>
            </div>
            <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>

          <div className="p-3 rounded-xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/60 flex items-center justify-between">
            <div>
              <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 block">
                {isBn ? 'দুর্বল বিষয় (<৬০%)' : 'Needs Focus (<60%)'}
              </span>
              <span className="text-lg font-black tabular-nums text-rose-700 dark:text-rose-300">
                {fmt(summary.riskCount)}
              </span>
            </div>
            <AlertTriangle size={18} className="text-rose-600 dark:text-rose-400" aria-hidden="true" />
          </div>
        </div>
      )}

      {/* Body */}
      {rows.length === 0 ? (
        <div className="py-10 px-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-3">
          <div className="w-11 h-11 mx-auto rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center">
            <BarChart3 size={20} aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
              {isBn
                ? 'নির্বাচিত ফিল্টারের জন্য এখনো কোনো নম্বর এন্ট্রি পাওয়া যায়নি'
                : 'No marks recorded for the selected filters yet'}
            </p>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              {isBn
                ? 'শিক্ষকরা পরীক্ষার নম্বর এন্ট্রি সম্পন্ন করলেই এখানে বিষয়ভিত্তিক বার চার্ট, হিটম্যাপ ও ডেটা টেবিল স্বয়ংক্রিয়ভাবে প্রদর্শিত হবে।'
                : 'Once teachers submit subject scores, interactive pass-rate bar charts, heatmaps, and data tables will populate automatically.'}
            </p>
          </div>
          <Link
            href="/dashboard/exam/mark-entry"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08492E] text-white text-xs font-black transition print:hidden"
          >
            <span>{isBn ? 'নম্বর এন্ট্রি প্যানেলে যান' : 'Go to Mark Entry'}</span>
            <ArrowUpRight size={13} aria-hidden="true" />
          </Link>
        </div>
      ) : displayMode === 'chart' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {sortedForChart.map((cell) => {
            const barTone =
              cell.passRate >= 80
                ? 'from-emerald-600 to-teal-500'
                : cell.passRate >= 60
                  ? 'from-amber-400 to-orange-500'
                  : 'from-rose-500 to-red-600';
            const badgeTone =
              cell.passRate >= 80
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60'
                : cell.passRate >= 60
                  ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60'
                  : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60';

            return (
              <div
                key={`${cell.gradeKey}-${cell.subjectName}`}
                className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 hover:border-[#0B5D3B]/40 dark:hover:border-emerald-500/40 transition space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-black text-[#0B5D3B] dark:text-emerald-400">
                      {formatGradeText(cell.gradeLabel)}
                    </span>
                    <h4 className="text-xs font-black text-slate-900 dark:text-white truncate">
                      {cell.subjectName}
                    </h4>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-[11px] tabular-nums font-bold text-slate-600 dark:text-slate-300">
                      {isBn ? 'গড়' : 'Avg'}: {fmt(cell.avgMarks)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[11px] tabular-nums font-black ${badgeTone}`}
                    >
                      {fmt(cell.passRate)}%
                    </span>
                  </div>
                </div>

                <div className="w-full h-2.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${barTone} transition-all duration-500`}
                    style={{ width: `${Math.max(4, Math.min(100, cell.passRate))}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span>
                    {isBn ? 'উত্তীর্ণ' : 'Passed'}:{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {fmt(cell.passCount)}
                    </strong>{' '}
                    • {isBn ? 'অকৃতকার্য' : 'Failed'}:{' '}
                    <strong className="text-rose-600 dark:text-rose-400 tabular-nums">
                      {fmt(cell.failCount)}
                    </strong>
                  </span>
                  <span className="tabular-nums">
                    {isBn ? 'পরীক্ষার্থী' : 'Assessed'}: {fmt(cell.assessedCount)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : displayMode === 'heatmap' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {rows.map((cell) => {
            const toneClass =
              cell.passRate >= 80
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40'
                : cell.passRate >= 60
                  ? 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40'
                  : 'border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40';
            const badgeClass =
              cell.passRate >= 80
                ? 'bg-[#0B5D3B] text-white dark:bg-emerald-500 dark:text-slate-950'
                : cell.passRate >= 60
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-rose-600 text-white';

            return (
              <div
                key={`${cell.gradeKey}-${cell.subjectName}`}
                className={`p-3.5 rounded-2xl border space-y-2 ${toneClass}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-black text-slate-600 dark:text-slate-300">
                      {formatGradeText(cell.gradeLabel)}
                    </span>
                    <h3 className="text-xs font-black text-slate-900 dark:text-white leading-snug truncate">
                      {cell.subjectName}
                    </h3>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-black tabular-nums shrink-0 ${badgeClass}`}
                  >
                    {fmt(cell.passRate)}% {isBn ? 'পাস' : 'Pass'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                  <span>
                    {isBn ? 'উত্তীর্ণ' : 'Pass'}: {fmt(cell.passCount)} •{' '}
                    {isBn ? 'অকৃতকার্য' : 'Fail'}: {fmt(cell.failCount)}
                  </span>
                  <span>
                    {isBn ? 'গড়' : 'Avg'}: {fmt(cell.avgMarks)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 font-black border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th scope="col" className="px-3.5 py-2.5">{isBn ? 'শ্রেণি' : 'Class'}</th>
                <th scope="col" className="px-3.5 py-2.5">{isBn ? 'বিষয়' : 'Subject'}</th>
                <th scope="col" className="px-3.5 py-2.5 text-right">{isBn ? 'পরীক্ষার্থী' : 'Assessed'}</th>
                <th scope="col" className="px-3.5 py-2.5 text-right">{isBn ? 'উত্তীর্ণ' : 'Passed'}</th>
                <th scope="col" className="px-3.5 py-2.5 text-right">{isBn ? 'অকৃতকার্য' : 'Failed'}</th>
                <th scope="col" className="px-3.5 py-2.5 text-right">{isBn ? 'গড় নম্বর' : 'Mean'}</th>
                <th scope="col" className="px-3.5 py-2.5 text-right">{isBn ? 'পাসের হার' : 'Pass Rate'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
              {sortedForChart.map((cell) => (
                <tr
                  key={`${cell.gradeKey}-${cell.subjectName}`}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <td className="px-3.5 py-2.5 font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {formatGradeText(cell.gradeLabel)}
                  </td>
                  <td className="px-3.5 py-2.5 font-black text-slate-900 dark:text-white">
                    {cell.subjectName}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-semibold text-slate-700 dark:text-slate-300">
                    {fmt(cell.assessedCount)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-bold text-emerald-700 dark:text-emerald-400">
                    {fmt(cell.passCount)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-bold text-rose-600 dark:text-rose-400">
                    {fmt(cell.failCount)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-semibold text-slate-800 dark:text-slate-200">
                    {fmt(cell.avgMarks)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-black border ${
                        cell.passRate >= 80
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60'
                          : cell.passRate >= 60
                            ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60'
                            : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60'
                      }`}
                    >
                      {fmt(cell.passRate)}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

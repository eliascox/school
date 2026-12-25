'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Award, ChevronDown, ChevronUp, ExternalLink, Lock } from 'lucide-react';
import type { AppLanguage } from '@/services/languageService';
import type { PortalExamResultSummary } from '@/lib/studentPortalUtils';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';

interface StudentResultsTabProps {
  examResults: PortalExamResultSummary[];
  lang: AppLanguage;
}

function getTierLabel(tier: string, failedCount: number, isEn: boolean): string {
  if (tier === 'passed') return isEn ? 'Passed' : 'উত্তীর্ণ';
  if (tier === 'fail_1') return isEn ? '1st Consideration (1 Fail)' : '১ম বিবেচনা (১ বিষয়ে ফেল)';
  if (tier === 'fail_2') return isEn ? '2nd Consideration (2 Fail)' : '২য় বিবেচনা (২ বিষয়ে ফেল)';
  if (tier === 'special_approved') return isEn ? 'Special Consideration' : 'বিশেষ বিবেচনা';
  if (tier === 'fail_other') {
    return isEn
      ? `Special Consideration (${failedCount} Fail)`
      : `বিশেষ বিবেচনা (${toBanglaDigits(failedCount)} বিষয়ে ফেল)`;
  }
  if (tier === 'pending') return isEn ? 'Marks Pending' : 'নম্বর এন্ট্রি বাকি';
  return isEn ? 'Withheld' : 'স্থগিত';
}

export function StudentResultsTab({ examResults, lang }: StudentResultsTabProps) {
  const [expandedExamId, setExpandedExamId] = useState<string | null>(
    examResults.find((e) => e.showMarksheet && e.subjects && e.subjects.length > 0)?.examId || null,
  );
  const isEn = lang === 'en';
  const fmt = (val: number | string) => (isEn ? String(val) : toBanglaDigits(val));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
          <Award className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
          <span>{isEn ? 'Published Exam Results' : 'প্রকাশিত পরীক্ষার ফলাফল ও মার্কশিট'}</span>
        </h3>
        <Link
          href="/result"
          className="h-9 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-extrabold inline-flex items-center gap-1"
        >
          <span>{isEn ? 'Result Portal' : 'পূর্ণাঙ্গ রেজাল্ট পোর্টাল'}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>

      {examResults.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
          {isEn
            ? 'No published exam results are available yet.'
            : 'বর্তমানে কোনো প্রকাশিত পরীক্ষার ফলাফল নেই।'}
        </div>
      ) : (
        <div className="space-y-4">
          {examResults.map((ex) => {
            const expanded = expandedExamId === ex.examId;
            const hasMarksheet = Boolean(ex.showMarksheet && ex.subjects && ex.subjects.length > 0);
            const tierLabel = getTierLabel(ex.meritTier, ex.failedCount, isEn);

            return (
              <div
                key={ex.examId}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm"
              >
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100">
                        {ex.examTitle}
                      </h4>
                      {ex.date && (
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                          {ex.date}
                        </p>
                      )}
                    </div>

                    <span
                      className={`px-3 py-1 rounded-full text-[11px] font-black border ${
                        ex.meritTier === 'passed'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                          : ex.meritTier === 'withheld' || ex.meritTier === 'pending'
                            ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                            : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                      }`}
                    >
                      {tierLabel}
                    </span>
                  </div>

                  {ex.isWithheld ? (
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                      <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>
                        {isEn
                          ? 'Result is currently withheld per institution publication policy.'
                          : 'প্রতিষ্ঠানের প্রকাশনা নীতি অনুযায়ী এই পরীক্ষার ফলাফলটি বর্তমানে স্থগিত রয়েছে।'}
                      </span>
                    </div>
                  ) : ex.meritTier === 'pending' ? (
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-500">
                      {isEn
                        ? 'Marks for this exam have not been synced yet.'
                        : 'এই পরীক্ষার নম্বর এখনো এন্ট্রি/সিংক হয়নি।'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3">
                        <span className="text-[10.5px] font-bold text-slate-500 block">
                          {isEn ? 'Total Marks' : 'মোট প্রাপ্ত নম্বর'}
                        </span>
                        <strong className="text-lg font-black text-slate-900 dark:text-slate-100">
                          {fmt(ex.totalObtained)}{' '}
                          <span className="text-xs font-semibold text-slate-500">/ {fmt(ex.totalFull)}</span>
                        </strong>
                      </div>

                      <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3">
                        <span className="text-[10.5px] font-bold text-slate-500 block">
                          {isEn ? 'Final GPA' : 'চূড়ান্ত জিপিএ'}
                        </span>
                        <strong className="text-lg font-black text-[#0B5D3B] dark:text-emerald-400">
                          {fmt(ex.gpa.toFixed(2))}
                        </strong>
                      </div>

                      <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3">
                        <span className="text-[10.5px] font-bold text-slate-500 block">
                          {isEn ? 'Letter Grade' : 'লেটার গ্রেড'}
                        </span>
                        <strong className="text-lg font-black text-slate-900 dark:text-slate-100">
                          {ex.letterGrade}{' '}
                          <span className="text-xs font-semibold text-slate-500">
                            ({fmt(ex.percentage)}%)
                          </span>
                        </strong>
                      </div>

                      <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 p-3">
                        <span className="text-[10.5px] font-bold text-amber-800 dark:text-amber-300 block">
                          {ex.meritTier === 'passed'
                            ? isEn
                              ? 'Merit Position'
                              : 'মেধাক্রম'
                            : isEn
                              ? 'Consideration Pos.'
                              : 'বিবেচনা ক্রম'}
                        </span>
                        <strong className="text-lg font-black text-amber-900 dark:text-amber-200">
                          {ex.meritPosition !== null ? fmt(ex.meritPosition) : '—'}
                          {ex.totalCohort > 0 && (
                            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400 ml-1">
                              / {fmt(ex.totalCohort)}
                            </span>
                          )}
                        </strong>
                      </div>
                    </div>
                  )}

                  {/* Footer controls */}
                  {!ex.isWithheld && ex.meritTier !== 'pending' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {hasMarksheet ? (
                        <button
                          type="button"
                          onClick={() => setExpandedExamId(expanded ? null : ex.examId)}
                          className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <span>
                            {expanded
                              ? isEn
                                ? 'Hide Subject Marksheet'
                                : 'বিষয়ভিত্তিক মার্কশিট লুকান'
                              : isEn
                                ? 'View Subject Marksheet'
                                : 'বিষয়ভিত্তিক মার্কশিট দেখুন'}
                          </span>
                          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {isEn
                            ? 'Summary mode active (official subject-wise marksheet is switched off).'
                            : 'সংক্ষিপ্ত ফলাফল মোড সক্রিয় (অফিশিয়াল মার্কশিট বন্ধ রাখা হয়েছে)।'}
                        </span>
                      )}

                      <Link
                        href="/result"
                        className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                      >
                        <span>{isEn ? 'Open /result' : '/result এ দেখুন'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>
                  )}
                </div>

                {/* Inline Subject-wise Marksheet (ONLY when showOnlineMarksheet is ON) */}
                {hasMarksheet && expanded && ex.subjects && (
                  <div className="border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-xs text-left min-w-[540px]">
                      <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 font-black">
                        <tr>
                          <th className="px-4 py-2.5">{isEn ? 'Code' : 'কোড'}</th>
                          <th className="px-4 py-2.5">{isEn ? 'Subject' : 'বিষয়ের নাম'}</th>
                          <th className="px-3 py-2.5 text-center">{isEn ? 'Full' : 'পূর্ণমান'}</th>
                          <th className="px-3 py-2.5 text-center">CQ</th>
                          <th className="px-3 py-2.5 text-center">MCQ</th>
                          <th className="px-3 py-2.5 text-center">PR</th>
                          <th className="px-3 py-2.5 text-center">{isEn ? 'Total' : 'মোট'}</th>
                          <th className="px-3 py-2.5 text-center">{isEn ? 'Grade' : 'গ্রেড'}</th>
                          <th className="px-3 py-2.5 text-center">{isEn ? 'GP' : 'পয়েন্ট'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {ex.subjects.map((row) => (
                          <tr key={`${row.code}-${row.subjectName}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-4 py-2.5 font-mono text-slate-500">{fmt(row.code)}</td>
                            <td className="px-4 py-2.5 font-bold text-slate-800 dark:text-slate-100">
                              {row.subjectName}
                              {row.isOptional && (
                                <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                                  {isEn ? '4th' : '৪র্থ'}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono">{fmt(row.fullMarks)}</td>
                            <td className="px-3 py-2.5 text-center font-mono">{row.cq === '-' ? '-' : fmt(row.cq)}</td>
                            <td className="px-3 py-2.5 text-center font-mono">{row.mcq === '-' ? '-' : fmt(row.mcq)}</td>
                            <td className="px-3 py-2.5 text-center font-mono">{row.practical === '-' ? '-' : fmt(row.practical)}</td>
                            <td className="px-3 py-2.5 text-center font-black">{fmt(row.total)}</td>
                            <td className="px-3 py-2.5 text-center">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-black ${
                                  row.grade === 'F'
                                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                }`}
                              >
                                {row.grade}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono font-bold">
                              {fmt(row.point.toFixed(2))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

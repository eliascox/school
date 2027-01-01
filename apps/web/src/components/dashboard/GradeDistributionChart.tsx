'use client';

import React, { useState } from 'react';
import { BarChart3, MessageSquareText } from 'lucide-react';
import {
  GRADE_SCALE_ORDER,
  type GradeBucket,
  type ExamGradeDistributionSnapshot,
} from '@/lib/askSchoolReportAdapter';

interface GradeDistributionChartProps {
  snapshot: ExamGradeDistributionSnapshot;
  lang?: 'bn' | 'en';
  isLoading?: boolean;
  onSelectGrade?: (grade: GradeBucket) => void;
  onOpenAskAi?: () => void;
}

const GRADE_BAR_COLOR: Record<GradeBucket, string> = {
  'A+': 'bg-[#0B5D3B] dark:bg-emerald-500',
  A: 'bg-emerald-600 dark:bg-emerald-400',
  'A-': 'bg-teal-600 dark:bg-teal-400',
  B: 'bg-teal-500 dark:bg-teal-300',
  C: 'bg-amber-500 dark:bg-amber-400',
  D: 'bg-amber-600 dark:bg-amber-500',
  F: 'bg-rose-600 dark:bg-rose-500',
};

export default function GradeDistributionChart({
  snapshot,
  lang = 'bn',
  isLoading = false,
  onSelectGrade,
  onOpenAskAi,
}: GradeDistributionChartProps) {
  const [hovered, setHovered] = useState<GradeBucket | null>(null);
  const isBn = lang === 'bn';
  const fmt = (n: number | string) =>
    isBn ? String(n).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]) : String(n);

  const maxCount = Math.max(1, ...GRADE_SCALE_ORDER.map((g) => snapshot.grades[g] || 0));
  const activeBucket = hovered;
  const activeCount = activeBucket ? snapshot.grades[activeBucket] || 0 : 0;
  const activePct =
    activeBucket && snapshot.appeared > 0 ? Math.round((activeCount / snapshot.appeared) * 100) : 0;

  return (
    <section
      aria-label={isBn ? 'গ্রেড বিভাজন ও ফলাফল বিশ্লেষণ' : 'Grade Distribution & Insights'}
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-5 shadow-2xs flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="size-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
            <BarChart3 size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-black text-slate-900 dark:text-white tracking-tight truncate">
              {isBn ? 'গ্রেড বিভাজন ও ফলাফল বিশ্লেষণ' : 'Grade Distribution & Insights'}
            </h2>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {isLoading
                ? isBn
                  ? 'ফলাফল বিশ্লেষণ তৈরি হচ্ছে...'
                  : 'Calculating live grade breakdown...'
                : snapshot.examTitle
                  ? `${snapshot.examTitle} · ${isBn ? 'বিস্তারিত দেখতে যেকোনো বারে ক্লিক করুন' : 'Click any bar to inspect students'}`
                  : isBn
                    ? 'পরীক্ষার নম্বর এন্ট্রি হলে লাইভ গ্রেড বিভাজন দেখাবে'
                    : 'Live grade distribution appears once exam marks are entered'}
            </p>
          </div>
        </div>

        {onOpenAskAi && (
          <button
            type="button"
            onClick={onOpenAskAi}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer shrink-0"
          >
            <MessageSquareText size={14} aria-hidden="true" />
            <span>{isBn ? 'Ask AI রিপোর্ট' : 'Ask AI Report'}</span>
          </button>
        )}
      </div>

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {isBn ? 'পরীক্ষার্থী' : 'Appeared'}
          </div>
          <div className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
            {fmt(snapshot.appeared)}
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/60">
          <div className="text-[11px] font-bold text-[#0B5D3B] dark:text-emerald-300">
            {isBn ? 'পাশের হার' : 'Pass Rate'}
          </div>
          <div className="text-lg font-black text-[#0B5D3B] dark:text-emerald-300 tabular-nums mt-0.5">
            {fmt(snapshot.passRate)}%
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {isBn ? 'গড় GPA' : 'Avg GPA'}
          </div>
          <div className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
            {snapshot.avgGpa.toFixed(2)}
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-800/60">
          <div className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
            {isBn ? 'অকৃতকার্য (F)' : 'Failed (F)'}
          </div>
          <div className="text-lg font-black text-rose-700 dark:text-rose-300 tabular-nums mt-0.5">
            {fmt(snapshot.failed)}
          </div>
        </div>
      </div>

      {/* Interactive Bar Chart with Hover / Focus Tooltip */}
      <div className="relative rounded-xl bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-4">
        <div className="flex items-center justify-between min-h-[20px] mb-2 text-[11px]">
          <span className="font-bold text-slate-500 dark:text-slate-400">
            {isBn ? 'A+ থেকে F বিভাজন' : 'Distribution (A+ to F)'}
          </span>
          {activeBucket ? (
            <span
              role="status"
              className="px-2 py-0.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-bold tabular-nums"
            >
              {isBn
                ? `গ্রেড ${activeBucket}: ${fmt(activeCount)} জন (${fmt(activePct)}%)`
                : `Grade ${activeBucket}: ${activeCount} (${activePct}%)`}
            </span>
          ) : (
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {isLoading
                ? isBn
                  ? 'লোড হচ্ছে...'
                  : 'Loading...'
                : snapshot.appeared > 0
                  ? isBn
                    ? 'হোভার বা ক্লিক করুন'
                    : 'Hover or click a bar'
                  : isBn
                    ? 'কোনো ফলাফল ডেটা নেই'
                    : 'No result data yet'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-36 pt-2">
          {GRADE_SCALE_ORDER.map((gr) => {
            const count = snapshot.grades[gr] || 0;
            const pct = snapshot.appeared > 0 ? Math.round((count / snapshot.appeared) * 100) : 0;
            const heightPct = count > 0 ? Math.max(12, Math.round((count / maxCount) * 100)) : 5;
            const isSelected = hovered === gr;
            return (
              <button
                key={gr}
                type="button"
                onMouseEnter={() => setHovered(gr)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(gr)}
                onBlur={() => setHovered(null)}
                onClick={() => onSelectGrade?.(gr)}
                aria-label={
                  isBn
                    ? `গ্রেড ${gr}: ${count} জন শিক্ষার্থী (${pct}%)`
                    : `Grade ${gr}: ${count} students (${pct}%)`
                }
                className="group h-full flex flex-col items-center justify-end gap-1.5 rounded-lg p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] cursor-pointer"
              >
                <span className="text-[11px] font-black text-slate-700 dark:text-slate-200 tabular-nums">
                  {fmt(count)}
                </span>
                <div className="w-full flex-1 flex items-end justify-center">
                  <div
                    className={`w-full max-w-[38px] rounded-t-lg transition-all duration-200 ${
                      count > 0 ? GRADE_BAR_COLOR[gr] : 'bg-slate-200 dark:bg-slate-700'
                    } ${isSelected ? 'opacity-100 scale-x-105 ring-2 ring-[#0B5D3B]/30' : 'opacity-90 group-hover:opacity-100'}`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                  {gr}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

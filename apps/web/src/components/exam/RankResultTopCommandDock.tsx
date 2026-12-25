'use client';

import React from 'react';
import {
  Crown,
  Layers,
  Lock,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import { useAcademicSetupSync } from '@/lib/academicSetupSync';
import type { EvaluatedRankStudent } from '@/lib/rankResultUtils';

export type RankMainTab = 'class_rank' | 'school_champions';
export type RankPrintPaperMode = 'standard' | 'auto_pad' | 'preprinted_pad';
export type RankPrintOrientation = 'portrait' | 'landscape';
export type RankGradeId = '6th' | '7th' | '8th' | '9th' | '10th';
export type RankGroupBn = 'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা';

const GRADES_OPTIONS: Array<{ id: RankGradeId; shortBn: string }> = [
  { id: '6th', shortBn: '৬ষ্ঠ' },
  { id: '7th', shortBn: '৭ম' },
  { id: '8th', shortBn: '৮ম' },
  { id: '9th', shortBn: '৯ম' },
  { id: '10th', shortBn: '১০ম' },
];

export interface RankResultTopCommandDockProps {
  activeMainTab: RankMainTab;
  onSelectMainTab: (tab: RankMainTab) => void;
  examOptions: string[];
  selectedExam: string;
  onSelectExam: (exam: string) => void;
  selectedGrade: RankGradeId;
  onSelectGrade: (grade: RankGradeId) => void;
  selectedBranch: string;
  onSelectBranch: (branch: string) => void;
  selectedGroup: RankGroupBn;
  onSelectGroup: (group: RankGroupBn) => void;
  gradeStudentCounts: Record<RankGradeId, number>;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  split910ByGroup: boolean;
  onSplit910Change: (v: boolean) => void;
  schoolChampion: EvaluatedRankStudent | null;
  isExamPublished: boolean;
  isScopeRankPrepared: boolean;
  hasMissingBlocker?: boolean;
  activeRuleBadgeBn?: string;
  onOpenRulesSettings: () => void;
  settingsSlot: React.ReactNode;
  onPrint: () => void;
}

export function RankResultTopCommandDock({
  activeMainTab,
  onSelectMainTab,
  examOptions,
  selectedExam,
  onSelectExam,
  selectedGrade,
  onSelectGrade,
  selectedBranch,
  onSelectBranch,
  selectedGroup,
  onSelectGroup,
  gradeStudentCounts,
  searchQuery,
  onSearchChange,
  split910ByGroup,
  onSplit910Change,
  schoolChampion,
  isExamPublished,
  isScopeRankPrepared,
  hasMissingBlocker = false,
  activeRuleBadgeBn,
  onOpenRulesSettings,
  settingsSlot,
  onPrint,
}: RankResultTopCommandDockProps) {
  const isClass9or10 = selectedGrade === '9th' || selectedGrade === '10th';
  const { sectionsForGrade, groupsForGrade } = useAcademicSetupSync(selectedGrade);

  const statusTone = hasMissingBlocker
    ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-950/80'
    : isExamPublished
      ? 'bg-emerald-50 dark:bg-emerald-950/55 text-[#0B5D3B] dark:text-emerald-300 border-emerald-300/90 dark:border-emerald-700 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/80'
      : isScopeRankPrepared
        ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border-teal-300/90 dark:border-teal-700 hover:bg-teal-100/80'
        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300/90 dark:border-amber-800 hover:bg-amber-100/80';

  const statusText = hasMissingBlocker
    ? 'M মিসিং'
    : isExamPublished
      ? 'প্রকাশিত'
      : isScopeRankPrepared
        ? 'খসড়া'
        : 'অপ্রকাশিত';

  return (
    <nav
      aria-label="মেধা তালিকা ও ফলাফল একক কমান্ড বার"
      className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-2.5 sm:px-4 flex items-center justify-between gap-2 print:hidden @container"
    >
      {/* Left + Center Scrollable Context Cluster (isolated overflow so popovers on right never clip) */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 overflow-x-auto no-scrollbar py-1">
        {/* Segmented Main View Switcher */}
        <div
          role="tablist"
          aria-label="ফলাফল ভিউ"
          className="inline-flex items-center bg-slate-100 dark:bg-slate-800/90 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeMainTab === 'class_rank'}
            onClick={() => onSelectMainTab('class_rank')}
            className={`h-8 px-2.5 rounded-lg text-[11.5px] font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]/40 ${
              activeMainTab === 'class_rank'
                ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden @xl:inline">মেধা তালিকা</span>
            <span className="@xl:hidden">তালিকা</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeMainTab === 'school_champions'}
            onClick={() => onSelectMainTab('school_champions')}
            className={`h-8 px-2.5 rounded-lg text-[11.5px] font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]/40 ${
              activeMainTab === 'school_champions'
                ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Crown className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden @xl:inline">শীর্ষ ৩</span>
            <span className="@xl:hidden">শীর্ষ ৩</span>
          </button>
        </div>

        <span
          className="h-5 w-px bg-slate-200 dark:bg-slate-700/80 shrink-0 hidden sm:block"
          aria-hidden="true"
        />

        {/* Compact Exam Selector */}
        <select
          id="rank-dock-exam"
          aria-label="পরীক্ষা নির্বাচন"
          value={selectedExam}
          onChange={(e) => onSelectExam(e.target.value)}
          className="h-8.5 w-[148px] sm:w-[172px] xl:w-[196px] shrink-0 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0B5D3B] cursor-pointer text-xs truncate"
        >
          {examOptions.map((title) => (
            <option key={title} value={title}>
              {title}
            </option>
          ))}
        </select>

        {activeMainTab === 'class_rank' ? (
          <>
            {/* Compact Class Selector */}
            <select
              id="rank-dock-grade"
              aria-label="শ্রেণি নির্বাচন"
              value={selectedGrade}
              onChange={(e) => onSelectGrade(e.target.value as RankGradeId)}
              className="h-8.5 shrink-0 px-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0B5D3B] cursor-pointer text-xs"
            >
              {GRADES_OPTIONS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.shortBn} ({toBanglaDigits(gradeStudentCounts[g.id] || 0)})
                </option>
              ))}
            </select>

            {/* Compact Section / Group Selector */}
            {isClass9or10 ? (
              <select
                id="rank-dock-group"
                aria-label="বিভাগ নির্বাচন"
                value={selectedGroup}
                onChange={(e) => onSelectGroup(e.target.value as RankGroupBn)}
                className="h-8.5 shrink-0 px-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0B5D3B] cursor-pointer text-xs"
              >
                {groupsForGrade.map((g) => (
                  <option key={g.groupBn} value={g.groupBn}>
                    {g.shortBn}
                  </option>
                ))}
              </select>
            ) : sectionsForGrade.length > 1 ? (
              <select
                id="rank-dock-branch"
                aria-label="শাখা নির্বাচন"
                value={selectedBranch}
                onChange={(e) => onSelectBranch(e.target.value)}
                className="h-8.5 shrink-0 px-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0B5D3B] cursor-pointer text-xs"
              >
                {sectionsForGrade.map((sec) => (
                  <option key={sec.id} value={sec.value}>
                    শাখা {sec.value}
                  </option>
                ))}
              </select>
            ) : (
              <span
                className="h-8.5 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center whitespace-nowrap shrink-0"
                title={sectionsForGrade[0]?.label || `শাখা ${selectedBranch}`}
              >
                শাখা {sectionsForGrade[0]?.value || selectedBranch}
              </span>
            )}

            {/* Compact Instant Search */}
            <div className="relative w-32 sm:w-40 xl:w-44 shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="রোল বা নাম..."
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                aria-label="রোল বা নাম খুঁজুন"
                className="w-full h-8.5 pl-8 pr-6 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0B5D3B] text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="অনুসন্ধান মুছুন"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            {/* Tab 2: Champions Top-3 Grouping */}
            <div className="inline-flex items-center gap-0.5 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => onSplit910Change(false)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                  !split910ByGroup
                    ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                সম্মিলিত শীর্ষ ৩
              </button>
              <button
                type="button"
                onClick={() => onSplit910Change(true)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                  split910ByGroup
                    ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                বিভাগভিত্তিক
              </button>
            </div>

            {schoolChampion && (
              <span className="hidden @4xl:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] font-extrabold text-amber-900 dark:text-amber-200 whitespace-nowrap shrink-0">
                <Crown className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="truncate max-w-[180px]">
                  {schoolChampion.name} ({schoolChampion.finalGPA.toFixed(2)})
                </span>
              </span>
            )}
          </>
        )}
      </div>

      {/* Right Fixed Action Cluster (Live Status Pill + Settings Popover + Single Primary CTA) */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenRulesSettings}
          title="র‍্যাংকিং নিয়ম ও ফলাফল প্রকাশ কন্ট্রোল খুলুন"
          className={`h-9 px-2.5 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]/40 ${statusTone}`}
        >
          {hasMissingBlocker ? (
            <Lock className="w-3 h-3 shrink-0" />
          ) : (
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                isExamPublished
                  ? 'bg-[#0B5D3B] dark:bg-emerald-400'
                  : isScopeRankPrepared
                    ? 'bg-teal-600 dark:bg-teal-400'
                    : 'bg-amber-500'
              }`}
            />
          )}
          <span className="hidden md:inline">{statusText}</span>
          {activeRuleBadgeBn && !hasMissingBlocker && (
            <span className="hidden lg:inline opacity-80">· {activeRuleBadgeBn}</span>
          )}
          {hasMissingBlocker && <span className="md:hidden">M</span>}
        </button>

        {settingsSlot}

        <button
          type="button"
          onClick={onPrint}
          className="h-9 px-3 sm:px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]/50"
        >
          <Printer className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">প্রিন্ট / PDF</span>
        </button>
      </div>
    </nav>
  );
}

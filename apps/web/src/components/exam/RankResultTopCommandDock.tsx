'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronDown,
  Crown,
  EyeOff,
  Filter,
  Globe,
  Lock,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import { useAcademicSetupSync } from '@/lib/academicSetupSync';
import type { ClassPublicationOverviewItem } from '@/services/examService';
import {
  ClassRankSummaryStats,
  CombinedPassSimulationResult,
  CombinedRankCriteria,
  EvaluatedRankStudent,
  RankPresetMode,
  detectRankPresetMode,
  parseCustomFailCountInput,
} from '@/lib/rankResultUtils';

export type RankMainTab = 'class_rank' | 'school_champions';
export type RankPrintPaperMode = 'standard' | 'preprinted_pad';
export type RankPrintOrientation = 'portrait' | 'landscape';
export type RankGradeId = '6th' | '7th' | '8th' | '9th' | '10th';
export type RankGroupBn = 'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা';

const GRADES_OPTIONS: Array<{ id: RankGradeId; labelBn: string }> = [
  { id: '6th', labelBn: '৬ষ্ঠ শ্রেণি' },
  { id: '7th', labelBn: '৭ম শ্রেণি' },
  { id: '8th', labelBn: '৮ম শ্রেণি' },
  { id: '9th', labelBn: '৯ম শ্রেণি' },
  { id: '10th', labelBn: '১০ম শ্রেণি' },
];

export interface RankResultTopCommandDockProps {
  activeMainTab: RankMainTab;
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
  criteria: CombinedRankCriteria;
  onApplyPreset: (preset: Exclude<RankPresetMode, 'custom' | 'custom_threshold'>) => void;
  customFailInput: string;
  onCustomFailInputChange: (val: string) => void;
  onApplyCustomFailThreshold: (count: number) => void;
  onToggleSpecificFailBucket: (bucket: number | '5plus' | 'pass' | 'considered') => void;
  classSimulation: CombinedPassSimulationResult;
  schoolSimulation: CombinedPassSimulationResult;
  hasPendingGenerate: boolean;
  isExamPublished: boolean;
  activeScopeLabelBn: string;
  hasScopeOverride: boolean;
  isScopeRankPrepared: boolean;
  applyToAllClasses: boolean;
  onApplyToAllClassesChange: (all: boolean) => void;
  onResetScopeOverride: () => void;
  onGeneratePreview: () => void;
  onGenerateAndPublish: () => void;
  onUnpublishExam: () => void;
  hasMissingBlocker?: boolean;
  split910ByGroup: boolean;
  onSplit910Change: (v: boolean) => void;
  summary: ClassRankSummaryStats;
  schoolChampion: EvaluatedRankStudent | null;
  classPublicationOverview: ClassPublicationOverviewItem[];
  onJumpToOverviewItem: (item: ClassPublicationOverviewItem) => void;
}

export function RankResultTopCommandDock({
  activeMainTab,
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
  criteria,
  onApplyPreset,
  customFailInput,
  onCustomFailInputChange,
  onApplyCustomFailThreshold,
  onToggleSpecificFailBucket,
  classSimulation,
  schoolSimulation,
  hasPendingGenerate,
  isExamPublished,
  activeScopeLabelBn,
  hasScopeOverride,
  isScopeRankPrepared,
  applyToAllClasses,
  onApplyToAllClassesChange,
  onResetScopeOverride,
  onGeneratePreview,
  onGenerateAndPublish,
  onUnpublishExam,
  hasMissingBlocker = false,
  split910ByGroup,
  onSplit910Change,
  summary,
  schoolChampion,
  classPublicationOverview,
  onJumpToOverviewItem,
}: RankResultTopCommandDockProps) {
  const activePreset = detectRankPresetMode(criteria);
  const [customInputError, setCustomInputError] = useState<string | null>(null);
  const [chipsPopoverOpen, setChipsPopoverOpen] = useState(false);
  const chipsPopoverRef = useRef<HTMLDivElement | null>(null);
  const isClass9or10 = selectedGrade === '9th' || selectedGrade === '10th';
  const { sectionsForGrade, groupsForGrade } = useAcademicSetupSync(selectedGrade);

  useEffect(() => {
    if (!chipsPopoverOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (chipsPopoverRef.current && !chipsPopoverRef.current.contains(e.target as Node)) {
        setChipsPopoverOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setChipsPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [chipsPopoverOpen]);

  const isBucketActive = (bucket: number | '5plus' | 'pass' | 'considered'): boolean => {
    if (bucket === 'pass') return Boolean(criteria.includePass);
    if (bucket === 'considered') return Boolean(criteria.includeConsidered);
    if (Array.isArray(criteria.selectedFailCounts)) {
      if (bucket === '5plus') return Boolean(criteria.includeFail4Plus);
      return criteria.selectedFailCounts.includes(bucket);
    }
    if (
      typeof criteria.customMaxFailCount === 'number' &&
      Number.isFinite(criteria.customMaxFailCount) &&
      criteria.customMaxFailCount >= 0
    ) {
      const limit = Math.floor(criteria.customMaxFailCount);
      if (bucket === '5plus') return limit >= 5;
      return bucket <= limit;
    }
    if (bucket === 1) return Boolean(criteria.includeFail1);
    if (bucket === 2) return Boolean(criteria.includeFail2);
    if (bucket === 3) return Boolean(criteria.includeFail3);
    if (bucket === 4 || bucket === '5plus') return Boolean(criteria.includeFail4Plus);
    return false;
  };

  const handleCustomSubmit = () => {
    const parsed = parseCustomFailCountInput(customFailInput);
    if (parsed === null) {
      setCustomInputError('০–২০ সংখ্যা দিন');
      return;
    }
    setCustomInputError(null);
    onApplyCustomFailThreshold(parsed);
  };

  const isCurrentScopeItem = (item: ClassPublicationOverviewItem): boolean => {
    if (item.grade !== selectedGrade) return false;
    if (item.grade === '9th' || item.grade === '10th') {
      return item.group === selectedGroup;
    }
    return item.section.toLowerCase() === selectedBranch.toLowerCase();
  };

  return (
    <section
      aria-label="মেধা তালিকা ও ফলাফল কমান্ড বার"
      className="space-y-2.5 print:hidden"
    >
      {/* ─── ROW 1: CLASS-WISE PUBLICATION & ALLOWED FAIL-LIMIT OVERVIEW STRIP ─── */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 px-3.5 py-2.5 shadow-2xs flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
              {isExamPublished ? (
                <Globe className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              )}
              <span>শ্রেণিভিত্তিক ফলাফল প্রকাশ ও অনুমোদিত বিষয় চিত্র:</span>
            </span>

            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                isExamPublished
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border-emerald-300/80 dark:border-emerald-700'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300/80 dark:border-amber-800'
              }`}
            >
              {isExamPublished ? '● অনলাইনে প্রকাশিত (Live)' : 'অনলাইনে অপ্রকাশিত'}
            </span>
          </div>

          {isExamPublished && (
            <button
              type="button"
              onClick={onUnpublishExam}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50/80 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-800/80 transition cursor-pointer"
              title="সম্পূর্ণ পরীক্ষার অনলাইন ফলাফল বন্ধ করুন"
            >
              <EyeOff className="w-3 h-3" />
              <span>অপ্রকাশিত করুন</span>
            </button>
          )}
        </div>

        {/* Clickable Per-Class Publication Status Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
          {classPublicationOverview.map((item) => {
            const active = isCurrentScopeItem(item);
            const stateTone =
              item.visualState === 'published_custom'
                ? 'bg-emerald-100/90 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-200 border-emerald-400 dark:border-emerald-600'
                : item.visualState === 'published_default'
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/80'
                  : item.visualState === 'prepared_draft'
                    ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border-teal-300/80 dark:border-teal-800'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800';

            return (
              <button
                key={item.scopeKey}
                type="button"
                onClick={() => onJumpToOverviewItem(item)}
                title={item.tooltipBn}
                className={`h-7.5 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer shrink-0 ${stateTone} ${
                  active
                    ? 'ring-2 ring-[#0B5D3B] dark:ring-emerald-400 shadow-2xs'
                    : 'hover:border-slate-400 dark:hover:border-slate-600'
                }`}
              >
                <span className="font-extrabold">{item.shortScopeBn}</span>
                <span className="opacity-50">·</span>
                <span className="font-extrabold">{item.ruleBadgeBn}</span>
                {item.visualState === 'published_custom' && (
                  <Star className="w-2.5 h-2.5 fill-[#0B5D3B] text-[#0B5D3B] dark:fill-emerald-300 dark:text-emerald-300 shrink-0" />
                )}
                {item.visualState === 'published_default' && (
                  <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ─── ROW 2: UNIFIED HORIZONTAL COMMAND BAR (SCOPE + RULE + PUBLISH) ─── */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-2xs divide-y divide-slate-100 dark:divide-slate-800/90 text-xs">
        {/* TIER A: Exam, Class, Section/Group, Instant Search & Inline KPI Summary */}
        <div className="p-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            {/* Exam Select */}
            <div className="flex items-center gap-1.5 min-w-[190px] sm:min-w-[210px]">
              <label
                htmlFor="rank-dock-exam"
                className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0"
              >
                পরীক্ষা:
              </label>
              <select
                id="rank-dock-exam"
                aria-label="পরীক্ষা নির্বাচন"
                value={selectedExam}
                onChange={(e) => onSelectExam(e.target.value)}
                className="h-8.5 flex-1 min-w-0 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0B5D3B] cursor-pointer text-xs"
              >
                {examOptions.map((title) => (
                  <option key={title} value={title}>
                    {title}
                  </option>
                ))}
              </select>
            </div>

            {activeMainTab === 'class_rank' ? (
              <>
                {/* Class Select */}
                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="rank-dock-grade"
                    className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0"
                  >
                    শ্রেণি:
                  </label>
                  <select
                    id="rank-dock-grade"
                    aria-label="শ্রেণি নির্বাচন"
                    value={selectedGrade}
                    onChange={(e) => onSelectGrade(e.target.value as RankGradeId)}
                    className="h-8.5 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0B5D3B] cursor-pointer text-xs"
                  >
                    {GRADES_OPTIONS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.labelBn} ({toBanglaDigits(gradeStudentCounts[g.id] || 0)} জন)
                      </option>
                    ))}
                  </select>
                </div>

                {/* Section / Group Segmented Pills */}
                <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800">
                  {isClass9or10
                    ? groupsForGrade.map((g) => (
                        <button
                          key={g.groupBn}
                          type="button"
                          onClick={() => onSelectGroup(g.groupBn)}
                          className={`h-6.5 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                            selectedGroup === g.groupBn
                              ? 'bg-[#0B5D3B] text-white shadow-2xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {g.shortBn}
                        </button>
                      ))
                    : sectionsForGrade.map((sec) => (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => onSelectBranch(sec.value)}
                          title={sec.label}
                          className={`h-6.5 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                            selectedBranch === sec.value
                              ? 'bg-[#0B5D3B] text-white shadow-2xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {sectionsForGrade.length === 1 ? sec.pillLabel : `শাখা ${sec.value}`}
                        </button>
                      ))}
                </div>

                {/* Instant Roll / Name Search */}
                <div className="relative w-44 sm:w-52">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="রোল বা নাম খুঁজুন..."
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    className="w-full h-8.5 pl-8 pr-7 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0B5D3B] text-xs"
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
              /* Tab 2: Champions Top-3 Grouping Segmented Control */
              <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onSplit910Change(false)}
                  className={`h-6.5 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    !split910ByGroup
                      ? 'bg-[#0B5D3B] text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  প্রতি শ্রেণিতে সম্মিলিত শীর্ষ ৩
                </button>
                <button
                  type="button"
                  onClick={() => onSplit910Change(true)}
                  className={`h-6.5 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    split910ByGroup
                      ? 'bg-[#0B5D3B] text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  ৯ম–১০ম বিভাগভিত্তিক শীর্ষ ৩
                </button>
              </div>
            )}
          </div>

          {/* Right Inline Compact KPI Pills */}
          {activeMainTab === 'class_rank' ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                <Users className="w-3 h-3 text-slate-400" />
                <span>মোট: {toBanglaDigits(summary.totalStudents)}</span>
              </span>

              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/70 text-[11px] font-extrabold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>
                  পাস: {toBanglaDigits(summary.passedCount)} ({toBanglaDigits(summary.passRate)}%)
                </span>
              </span>

              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/60 text-[11px] font-extrabold text-amber-800 dark:text-amber-300 tabular-nums">
                <Award className="w-3 h-3 text-amber-500" />
                <span>A+: {toBanglaDigits(summary.aPlusCount)}</span>
              </span>

              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#0B5D3B]/10 dark:bg-emerald-950/60 border border-[#0B5D3B]/25 dark:border-emerald-700/70 text-[11px] font-extrabold text-[#0B5D3B] dark:text-emerald-200 tabular-nums">
                <Trophy className="w-3 h-3 text-[#0B5D3B] dark:text-emerald-400" />
                <span>তালিকায়: {toBanglaDigits(summary.selectedCount)} জন</span>
              </span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px]">
              <Crown className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="font-extrabold text-slate-900 dark:text-white">
                {schoolChampion
                  ? `স্কুল ফার্স্ট: ${schoolChampion.name} (${schoolChampion.gradeBn} · GPA ${schoolChampion.finalGPA.toFixed(2)})`
                  : 'স্কুল ফার্স্ট এখনো নির্ধারিত হয়নি'}
              </span>
            </div>
          )}
        </div>

        {/* TIER B: Ranking Presets, Custom Fail Input, Granular Popover, Combined Simulator & Generate/Publish CTAs */}
        {activeMainTab === 'class_rank' && (
          <div className="p-3 bg-slate-50/60 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2.5">
            {/* Left Cluster: Rule Presets + Inline Custom Input + Granular Popover */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 mr-0.5">
                <Filter className="w-3 h-3 text-[#0B5D3B]" />
                <span>র‍্যাংকিং নিয়ম:</span>
              </span>

              {(
                [
                  { id: 'pass_only', label: 'সকল পাশ' },
                  { id: 'pass_plus_1', label: '+১ ফেল' },
                  { id: 'notice_default', label: '+১–২ ফেল' },
                  { id: 'fail_only', label: 'শুধু ফেল' },
                  { id: 'all', label: 'সবাই' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setCustomInputError(null);
                    onApplyPreset(p.id);
                  }}
                  className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                    activePreset === p.id
                      ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white shadow-2xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  {p.label}
                </button>
              ))}

              {/* Inline Custom Fail Count Pill */}
              <div
                className={`inline-flex items-center gap-1 h-8 pl-2.5 pr-1 rounded-xl border transition-all ${
                  activePreset === 'custom_threshold'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#0B5D3B] dark:border-emerald-600'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                }`}
              >
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  কাস্টম ফেল:
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={customFailInput}
                  onChange={(e) => {
                    onCustomFailInputChange(e.target.value);
                    if (customInputError) setCustomInputError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCustomSubmit();
                    }
                  }}
                  placeholder="৩/৪/৫"
                  aria-label="কাস্টম সর্বোচ্চ ফেল বিষয় সংখ্যা"
                  className="w-11 h-6 px-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-center text-[11px] font-extrabold text-slate-900 dark:text-white focus:outline-none focus:border-[#0B5D3B]"
                />
                <button
                  type="button"
                  onClick={handleCustomSubmit}
                  className="h-6 px-2 rounded-lg bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-[10.5px] font-extrabold cursor-pointer transition-colors"
                >
                  ফিল্টার
                </button>
              </div>

              {customInputError && (
                <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                  {customInputError}
                </span>
              )}

              {/* Progressive Disclosure Popover for Multi-Select Fail Buckets */}
              <div className="relative" ref={chipsPopoverRef}>
                <button
                  type="button"
                  onClick={() => setChipsPopoverOpen((v) => !v)}
                  aria-expanded={chipsPopoverOpen}
                  className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    activePreset === 'custom'
                      ? 'bg-indigo-600 border-indigo-600 text-white shadow-2xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>বিস্তারিত চিপ</span>
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${chipsPopoverOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {chipsPopoverOpen && (
                  <div className="absolute left-0 mt-2 w-72 max-w-[90vw] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-3 space-y-2 z-40">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                        একত্রিত পাস ও ফেল চিপ নির্বাচন
                      </span>
                      <span className="text-[9.5px] font-semibold text-slate-400">
                        একাধিক চালু/বন্ধ করুন
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          {
                            bucket: 'pass' as const,
                            label: `পাস (${toBanglaDigits(classSimulation.directPassedCount)})`,
                          },
                          {
                            bucket: 1 as const,
                            label: `১ ফেল (${toBanglaDigits(classSimulation.failCountsBySubject[1] || 0)})`,
                          },
                          {
                            bucket: 2 as const,
                            label: `২ ফেল (${toBanglaDigits(classSimulation.failCountsBySubject[2] || 0)})`,
                          },
                          {
                            bucket: 3 as const,
                            label: `৩ ফেল (${toBanglaDigits(classSimulation.failCountsBySubject[3] || 0)})`,
                          },
                          {
                            bucket: 4 as const,
                            label: `৪ ফেল (${toBanglaDigits(classSimulation.failCountsBySubject[4] || 0)})`,
                          },
                          {
                            bucket: '5plus' as const,
                            label: `৫+ ফেল (${toBanglaDigits(classSimulation.fail5PlusCount + classSimulation.incompleteFailCount)})`,
                          },
                          {
                            bucket: 'considered' as const,
                            label: `বিবেচনা (${toBanglaDigits(summary.consideredCount)})`,
                          },
                        ]
                      ).map((item) => {
                        const active = isBucketActive(item.bucket);
                        return (
                          <button
                            key={String(item.bucket)}
                            type="button"
                            onClick={() => onToggleSpecificFailBucket(item.bucket)}
                            className={`h-7.5 px-2 rounded-lg border text-[10.5px] font-bold text-left truncate transition-all cursor-pointer ${
                              active
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400 line-through'
                            }`}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right Cluster: Live Combined Counter + Scope Target + Generate & Publish CTAs */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Compact Combined Simulation Pill */}
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/40 border border-emerald-200/90 dark:border-emerald-800/80">
                <div className="text-[11px] leading-tight">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    একত্রিত প্রকাশযোগ্য:{' '}
                  </span>
                  <span className="font-extrabold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                    {toBanglaDigits(classSimulation.combinedTotalEligible)}/
                    {toBanglaDigits(classSimulation.totalStudents)} (
                    {toBanglaDigits(classSimulation.combinedEligibleRate)}%)
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 ml-1.5">
                    · অপেক্ষামান {toBanglaDigits(classSimulation.withheldCount)} · বিদ্যালয়{' '}
                    {toBanglaDigits(schoolSimulation.combinedTotalEligible)}/
                    {toBanglaDigits(schoolSimulation.totalStudents)}
                  </span>
                </div>

                {isScopeRankPrepared && !hasPendingGenerate && (
                  <span
                    className="px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[9.5px] font-extrabold text-teal-700 dark:text-teal-300 whitespace-nowrap"
                    title="প্রস্তুতকৃত র‍্যাংক মাস্টার টেবুলেশন শিট ও মার্কশিটে অটো বসে গেছে"
                  >
                    টেবুলেশনে সিঙ্কড ✓
                  </span>
                )}

                {hasScopeOverride && (
                  <button
                    type="button"
                    onClick={onResetScopeOverride}
                    title={`${activeScopeLabelBn}-এর আলাদা নিয়ম সরিয়ে সাধারণ নিয়মে ফেরান`}
                    className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>ডিফল্ট</span>
                  </button>
                )}
              </div>

              {/* Per-Class vs All-Classes Scope Target */}
              <div
                className="inline-flex items-center bg-slate-200/70 dark:bg-slate-900 p-0.5 rounded-xl border border-slate-200 dark:border-slate-800"
                title="অনুমোদন ও র‍্যাংক শুধু এই শ্রেণিতে নাকি সব শ্রেণিতে প্রযোজ্য হবে তা বেছে নিন"
              >
                <button
                  type="button"
                  onClick={() => onApplyToAllClassesChange(false)}
                  className={`h-7 px-2 rounded-lg text-[10.5px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                    !applyToAllClasses
                      ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  শুধু এই শ্রেণি
                </button>
                <button
                  type="button"
                  onClick={() => onApplyToAllClassesChange(true)}
                  className={`h-7 px-2 rounded-lg text-[10.5px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                    applyToAllClasses
                      ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  সকল শ্রেণি
                </button>
              </div>

              {/* Secondary CTA: Prepare Rank & Sync Tabulation */}
              <button
                type="button"
                onClick={onGeneratePreview}
                className={`h-8.5 px-3 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  hasPendingGenerate
                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200 shadow-2xs ring-1 ring-amber-300/70'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>র‍্যাংক প্রস্তুত</span>
              </button>

              {/* Single Primary CTA: Generate & Publish (Locked with alert style when 'M' exists) */}
              <button
                type="button"
                onClick={onGenerateAndPublish}
                title={
                  hasMissingBlocker
                    ? 'খাতার নম্বর মিসিং (M) থাকায় ফলাফল প্রকাশ বন্ধ রয়েছে — M-এর ঘরে ০ বা ডিজিট বসান'
                    : undefined
                }
                className={`h-8.5 px-3.5 rounded-xl text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer whitespace-nowrap ${
                  hasMissingBlocker
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-[#0B5D3B] hover:bg-[#094a2f]'
                }`}
              >
                {hasMissingBlocker ? (
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Send className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {hasMissingBlocker
                    ? 'পাবলিশ লকড (M মিসিং)'
                    : applyToAllClasses
                      ? 'সব শ্রেণিতে পাবলিশ'
                      : 'জেনারেট ও পাবলিশ'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

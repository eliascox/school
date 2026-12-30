'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Filter,
  Globe,
  Lock,
  Printer,
  RotateCcw,
  Send,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import type { ClassPublicationOverviewItem } from '@/services/examService';
import {
  type CombinedPassSimulationResult,
  type CombinedRankCriteria,
  type RankColumnConfig,
  type RankDocLang,
  type RankPresetMode,
  type RankSortMode,
  type RankTieBreakerMode,
  type RankTopNLimit,
  detectRankPresetMode,
  parseCustomFailCountInput,
} from '@/lib/rankResultUtils';
import type {
  RankGradeId,
  RankGroupBn,
  RankMainTab,
  RankPrintOrientation,
  RankPrintPaperMode,
} from './RankResultTopCommandDock';

export type RankSettingsTab = 'rules' | 'print' | 'tools';

const TOP_N_OPTIONS: Array<{ value: RankTopNLimit; labelBn: string }> = [
  { value: 'all', labelBn: 'সব' },
  { value: 3, labelBn: '৩' },
  { value: 5, labelBn: '৫' },
  { value: 10, labelBn: '১০' },
  { value: 20, labelBn: '২০' },
];

export interface RankResultSettingsPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: RankSettingsTab;
  onActiveTabChange: (tab: RankSettingsTab) => void;

  activeMainTab: RankMainTab;
  isClass9or10: boolean;
  selectedGrade: RankGradeId;
  selectedBranch: string;
  selectedGroup: RankGroupBn;

  // Rules & Publish Controls (Tab 1)
  criteria: CombinedRankCriteria;
  onApplyPreset: (preset: Exclude<RankPresetMode, 'custom' | 'custom_threshold'>) => void;
  customFailInput: string;
  onCustomFailInputChange: (val: string) => void;
  onApplyCustomFailThreshold: (count: number) => void;
  onToggleSpecificFailBucket: (bucket: number | '5plus' | 'pass' | 'considered') => void;
  classSimulation: CombinedPassSimulationResult;
  schoolSimulation: CombinedPassSimulationResult;
  consideredCount: number;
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
  publishScheduledAt?: string | null;
  onSchedulePublishChange?: (iso: string | null) => void;
  hasMissingBlocker?: boolean;
  classPublicationOverview: ClassPublicationOverviewItem[];
  onJumpToOverviewItem: (item: ClassPublicationOverviewItem) => void;

  // Print & Layout Controls (Tab 2)
  topN: RankTopNLimit;
  onTopNChange: (n: RankTopNLimit) => void;
  sortMode: RankSortMode;
  onSortModeChange: (m: RankSortMode) => void;
  tieBreaker: RankTieBreakerMode;
  onTieBreakerChange: (t: RankTieBreakerMode) => void;
  docLang: RankDocLang;
  onDocLangChange: (l: RankDocLang) => void;
  printMode: RankPrintPaperMode;
  onPrintModeChange: (m: RankPrintPaperMode) => void;
  padFillMode?: 'auto' | 'manual_blank';
  onPadFillModeChange?: (f: 'auto' | 'manual_blank') => void;
  printOrientation: RankPrintOrientation;
  onPrintOrientationChange: (o: RankPrintOrientation) => void;
  officeCopyMode: boolean;
  onToggleOfficeCopy: () => void;
  columns: RankColumnConfig;
  onToggleColumn: (key: keyof RankColumnConfig) => void;

  // Portal & Tools (Tab 3)
  showOnlineMarksheet: boolean;
  onToggleOnlineMarksheet: (enabled: boolean) => void;
  onExportExcel: () => void;
  onExportWord?: () => void;
  onOpenBlankPad: () => void;
}

export function RankResultSettingsPopover({
  open,
  onOpenChange,
  activeTab,
  onActiveTabChange,
  activeMainTab,
  isClass9or10,
  selectedGrade,
  selectedBranch,
  selectedGroup,
  criteria,
  onApplyPreset,
  customFailInput,
  onCustomFailInputChange,
  onApplyCustomFailThreshold,
  onToggleSpecificFailBucket,
  classSimulation,
  schoolSimulation,
  consideredCount,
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
  publishScheduledAt = null,
  onSchedulePublishChange,
  hasMissingBlocker = false,
  classPublicationOverview,
  onJumpToOverviewItem,
  topN,
  onTopNChange,
  sortMode,
  onSortModeChange,
  tieBreaker,
  onTieBreakerChange,
  docLang,
  onDocLangChange,
  printMode,
  onPrintModeChange,
  padFillMode = 'auto',
  onPadFillModeChange,
  printOrientation,
  onPrintOrientationChange,
  officeCopyMode,
  onToggleOfficeCopy,
  columns,
  onToggleColumn,
  showOnlineMarksheet,
  onToggleOnlineMarksheet,
  onExportExcel,
  onExportWord,
  onOpenBlankPad,
}: RankResultSettingsPopoverProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [customInputError, setCustomInputError] = useState<string | null>(null);
  const [showGranularChips, setShowGranularChips] = useState(false);

  const activePreset = detectRankPresetMode(criteria);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onOpenChange(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onOpenChange]);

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

  const tabs: Array<{ id: RankSettingsTab; label: string }> = [
    { id: 'rules', label: 'র‍্যাংক ও প্রকাশ' },
    { id: 'print', label: 'প্রিন্ট ও লেআউট' },
    { id: 'tools', label: 'পোর্টাল ও টুলস' },
  ];

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`relative h-9 px-2.5 sm:px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]/40 ${
          open
            ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
        }`}
      >
        <Settings2 className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
        <span className="hidden sm:inline">সেটিংস</span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform shrink-0 ${open ? 'rotate-180' : ''}`}
        />
        {hasMissingBlocker && (
          <span
            className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900"
            aria-label="খাতার নম্বর মিসিং সতর্কতা"
          />
        )}
        {!hasMissingBlocker && hasPendingGenerate && (
          <span
            className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900"
            aria-label="অপ্রস্তুত র‍্যাংক পরিবর্তন"
          />
        )}
      </button>

      {open && (
        <>
          {/* Mobile backdrop */}
          <div
            className="fixed inset-0 bg-slate-950/35 backdrop-blur-[1px] z-40 sm:hidden"
            aria-hidden="true"
            onClick={() => onOpenChange(false)}
          />

          <div
            role="dialog"
            aria-modal="false"
            aria-label="মেধা তালিকা সেটিংস ও প্রকাশ কন্ট্রোল"
            className="fixed inset-x-2.5 bottom-16 max-h-[80vh] sm:bottom-auto sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-[440px] sm:max-h-[82vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl z-50 text-xs flex flex-col"
          >
            {/* Sticky Tab Header */}
            <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-100 dark:border-slate-800 px-3 pt-2.5 pb-2 flex items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="সেটিংস বিভাগ"
                className="flex-1 grid grid-cols-3 gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200/70 dark:border-slate-800"
              >
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => onActiveTabChange(tab.id)}
                      className={`h-7.5 px-1.5 rounded-lg text-[10.5px] font-extrabold transition-all cursor-pointer whitespace-nowrap truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]/40 ${
                        isActive
                          ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="সেটিংস বন্ধ করুন"
                className="w-7.5 h-7.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tab Panel Body */}
            <div className="p-3.5 space-y-3.5">
              {/* ─── TAB 1: র‍্যাংক ও প্রকাশ ─── */}
              {activeTab === 'rules' && (
                <div role="tabpanel" className="space-y-3.5">
                  {/* Class-wise Publication Overview */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                        {isExamPublished ? (
                          <Globe className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        )}
                        <span>শ্রেণিভিত্তিক প্রকাশ চিত্র</span>
                      </span>

                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                            isExamPublished
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border-emerald-300/80 dark:border-emerald-700'
                              : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300/80 dark:border-amber-800'
                          }`}
                        >
                          {isExamPublished ? '● লাইভ প্রকাশিত' : 'অপ্রকাশিত'}
                        </span>
                        {isExamPublished && (
                          <button
                            type="button"
                            onClick={onUnpublishExam}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-800/80 transition cursor-pointer"
                            title="সম্পূর্ণ পরীক্ষার অনলাইন ফলাফল বন্ধ করুন"
                          >
                            <EyeOff className="w-3 h-3" />
                            <span>বন্ধ করুন</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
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
                            className={`h-7 px-2 rounded-xl border text-[10.5px] font-bold inline-flex items-center gap-1 whitespace-nowrap transition-all cursor-pointer ${stateTone} ${
                              active
                                ? 'ring-2 ring-[#0B5D3B] dark:ring-emerald-400'
                                : 'hover:border-slate-400 dark:hover:border-slate-600'
                            }`}
                          >
                            <span className="font-extrabold">{item.shortScopeBn}</span>
                            <span className="opacity-45">·</span>
                            <span>{item.ruleBadgeBn}</span>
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

                  {activeMainTab === 'class_rank' ? (
                    <>
                      {/* Presets */}
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                            <Filter className="w-3.5 h-3.5 text-[#0B5D3B]" />
                            <span>র‍্যাংকিং নিয়ম ({activeScopeLabelBn})</span>
                          </span>
                          {hasScopeOverride && (
                            <button
                              type="button"
                              onClick={onResetScopeOverride}
                              title={`${activeScopeLabelBn}-এর আলাদা নিয়ম সরিয়ে সাধারণ নিয়মে ফেরান`}
                              className="inline-flex items-center gap-0.5 text-[10.5px] font-extrabold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>ডিফল্টে ফিরুন</span>
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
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
                              className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                                activePreset === p.id
                                  ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white shadow-2xs'
                                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                              }`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>

                        {/* Inline Custom Fail Threshold + Multi-Select Accordion */}
                        <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                          <div
                            className={`inline-flex items-center gap-1.5 h-8.5 pl-2.5 pr-1 rounded-xl border transition-all ${
                              activePreset === 'custom_threshold'
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#0B5D3B] dark:border-emerald-600'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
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
                              className="w-11 h-6.5 px-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center text-[11px] font-extrabold text-slate-900 dark:text-white focus:outline-none focus:border-[#0B5D3B]"
                            />
                            <button
                              type="button"
                              onClick={handleCustomSubmit}
                              className="h-6.5 px-2.5 rounded-lg bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-[10.5px] font-extrabold cursor-pointer transition-colors"
                            >
                              ফিল্টার
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => setShowGranularChips((v) => !v)}
                            aria-expanded={showGranularChips}
                            className={`h-8.5 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                              activePreset === 'custom'
                                ? 'bg-indigo-600 border-indigo-600 text-white shadow-2xs'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                            }`}
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>বিস্তারিত চিপ</span>
                            <ChevronDown
                              className={`w-3 h-3 transition-transform ${showGranularChips ? 'rotate-180' : ''}`}
                            />
                          </button>
                        </div>

                        {customInputError && (
                          <p className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400">
                            {customInputError}
                          </p>
                        )}

                        {showGranularChips && (
                          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/90 dark:border-slate-800 space-y-2">
                            <span className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
                              একাধিক পাস/ফেল গ্রুপ আলাদাভাবে চালু বা বন্ধ করুন:
                            </span>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                              {[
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
                                  label: `৫+ (${toBanglaDigits(classSimulation.fail5PlusCount + classSimulation.incompleteFailCount)})`,
                                },
                                {
                                  bucket: 'considered' as const,
                                  label: `বিবেচনা (${toBanglaDigits(consideredCount)})`,
                                },
                              ].map((item) => {
                                const active = isBucketActive(item.bucket);
                                return (
                                  <button
                                    key={String(item.bucket)}
                                    type="button"
                                    onClick={() => onToggleSpecificFailBucket(item.bucket)}
                                    className={`h-7.5 px-2 rounded-lg border text-[10.5px] font-bold text-left truncate transition-all cursor-pointer ${
                                      active
                                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400 line-through'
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

                      {/* Combined Simulator & Sync Status */}
                      <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200/90 dark:border-emerald-800/80 p-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            একত্রিত প্রকাশযোগ্য:{' '}
                            <strong className="text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                              {toBanglaDigits(classSimulation.combinedTotalEligible)}/
                              {toBanglaDigits(classSimulation.totalStudents)} (
                              {toBanglaDigits(classSimulation.combinedEligibleRate)}%)
                            </strong>
                          </span>
                          {isScopeRankPrepared && !hasPendingGenerate && (
                            <span className="px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[9.5px] font-extrabold text-teal-700 dark:text-teal-300">
                              টেবুলেশনে সিঙ্কড ✓
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          অপেক্ষামান: {toBanglaDigits(classSimulation.withheldCount)} জন · সমগ্র বিদ্যালয়:{' '}
                          {toBanglaDigits(schoolSimulation.combinedTotalEligible)}/
                          {toBanglaDigits(schoolSimulation.totalStudents)} জন
                        </p>
                      </div>

                      {/* Scope Target + Action Buttons */}
                      <div className="space-y-2 pt-1">
                        <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => onApplyToAllClassesChange(false)}
                            className={`h-7.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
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
                            className={`h-7.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                              applyToAllClasses
                                ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            সকল শ্রেণি
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={onGeneratePreview}
                            className={`h-9 px-3 rounded-xl border text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                              hasPendingGenerate
                                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200 ring-1 ring-amber-300/70'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            <span>র‍্যাংক প্রস্তুত</span>
                          </button>

                          <button
                            type="button"
                            onClick={onGenerateAndPublish}
                            title={
                              hasMissingBlocker
                                ? 'খাতার নম্বর মিসিং (M) থাকায় ফলাফল প্রকাশ বন্ধ রয়েছে — M-এর ঘরে ০ বা ডিজিট বসান'
                                : undefined
                            }
                            className={`h-9 px-3 rounded-xl text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer ${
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
                                ? 'লকড (M মিসিং)'
                                : applyToAllClasses
                                  ? 'সব শ্রেণিতে পাবলিশ'
                                  : 'জেনারেট ও পাবলিশ'}
                            </span>
                          </button>
                        </div>

                        {/* Optional Scheduled Auto-Publish */}
                        {!isExamPublished && onSchedulePublishChange && (
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/90 dark:border-slate-800 p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10.5px] font-extrabold text-slate-700 dark:text-slate-200">
                                স্বয়ংক্রিয় প্রকাশের সময়সূচি (ঐচ্ছিক)
                              </span>
                              {publishScheduledAt && (
                                <button
                                  type="button"
                                  onClick={() => onSchedulePublishChange(null)}
                                  className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                                >
                                  বাতিল
                                </button>
                              )}
                            </div>
                            <input
                              type="datetime-local"
                              disabled={hasMissingBlocker}
                              value={
                                publishScheduledAt
                                  ? new Date(
                                      Date.parse(publishScheduledAt) -
                                        new Date(publishScheduledAt).getTimezoneOffset() * 60000,
                                    )
                                      .toISOString()
                                      .slice(0, 16)
                                  : ''
                              }
                              onChange={(e) => {
                                const v = e.target.value;
                                if (!v) {
                                  onSchedulePublishChange(null);
                                  return;
                                }
                                const parsed = new Date(v);
                                if (!Number.isNaN(parsed.getTime())) {
                                  onSchedulePublishChange(parsed.toISOString());
                                }
                              }}
                              aria-label="স্বয়ংক্রিয় ফলাফল প্রকাশের তারিখ ও সময়"
                              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-100 disabled:opacity-45 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                            />
                            {publishScheduledAt && (
                              <p className="text-[10px] font-semibold text-teal-700 dark:text-teal-300">
                                নির্ধারিত সময়ে /result পোর্টালে ফলাফল অটোমেটিক লাইভ হবে।
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3">
                      শ্রেণিভিত্তিক ফেল-সীমা ও র‍্যাংক পরিবর্তন করতে বাম পাশের{' '}
                      <strong className="text-slate-700 dark:text-slate-200">মেধা তালিকা</strong>{' '}
                      ট্যাবে ফিরে যান।
                    </p>
                  )}
                </div>
              )}

              {/* ─── TAB 2: প্রিন্ট ও লেআউট ─── */}
              {activeTab === 'print' && (
                <div role="tabpanel" className="space-y-3">
                  {activeMainTab === 'class_rank' && (
                    <>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <span className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                            সাজানোর ক্রম
                          </span>
                          <div className="grid grid-cols-2 gap-0.5 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
                            <button
                              type="button"
                              onClick={() => onSortModeChange('merit')}
                              className={`h-7.5 rounded-md text-[10.5px] font-bold cursor-pointer ${
                                sortMode === 'merit'
                                  ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              মেধাক্রম
                            </button>
                            <button
                              type="button"
                              onClick={() => onSortModeChange('roll')}
                              className={`h-7.5 rounded-md text-[10.5px] font-bold cursor-pointer ${
                                sortMode === 'roll'
                                  ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              রোল ক্রম
                            </button>
                          </div>
                        </div>

                        <div>
                          <span className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                            র‍্যাংকিং অগ্রাধিকার
                          </span>
                          <div className="grid grid-cols-2 gap-0.5 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
                            <button
                              type="button"
                              onClick={() => onTieBreakerChange('gpa_first')}
                              className={`h-7.5 rounded-md text-[10.5px] font-bold cursor-pointer ${
                                tieBreaker === 'gpa_first'
                                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              GPA আগে
                            </button>
                            <button
                              type="button"
                              onClick={() => onTieBreakerChange('marks_first')}
                              className={`h-7.5 rounded-md text-[10.5px] font-bold cursor-pointer ${
                                tieBreaker === 'marks_first'
                                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              নম্বর আগে
                            </button>
                          </div>
                        </div>
                      </div>

                      <div>
                        <span className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                          শীর্ষ সংখ্যা প্রদর্শন (Top-N)
                        </span>
                        <div className="grid grid-cols-5 gap-1 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
                          {TOP_N_OPTIONS.map((opt) => (
                            <button
                              key={String(opt.value)}
                              type="button"
                              onClick={() => onTopNChange(opt.value)}
                              className={`h-7.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                topN === opt.value
                                  ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              {opt.labelBn}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-slate-400" />
                        শিটের ভাষা
                      </span>
                      <div className="inline-flex bg-slate-100 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => onDocLangChange('bn')}
                          className={`h-7 px-3 rounded-md text-[11px] font-bold cursor-pointer ${
                            docLang === 'bn'
                              ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          বাংলা
                        </button>
                        <button
                          type="button"
                          onClick={() => onDocLangChange('en')}
                          className={`h-7 px-3 rounded-md text-[11px] font-bold cursor-pointer ${
                            docLang === 'en'
                              ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          English
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => onPrintModeChange('auto_pad')}
                        className={`h-8 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                          printMode === 'auto_pad'
                            ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        অটো প্যাড
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintModeChange('standard')}
                        className={`h-8 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                          printMode === 'standard'
                            ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        সাধারণ A4
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintModeChange('preprinted_pad')}
                        className={`h-8 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                          printMode === 'preprinted_pad'
                            ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        ছাপা প্যাড
                      </button>
                    </div>

                    {printMode === 'auto_pad' && onPadFillModeChange && (
                      <div className="grid grid-cols-2 gap-1 bg-emerald-50/70 dark:bg-emerald-950/35 p-0.5 rounded-xl border border-emerald-200/80 dark:border-emerald-800">
                        <button
                          type="button"
                          onClick={() => onPadFillModeChange('auto')}
                          className={`h-7.5 rounded-lg text-[10.5px] font-extrabold cursor-pointer ${
                            padFillMode === 'auto'
                              ? 'bg-[#0B5D3B] text-white shadow-2xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          সূত্র/তারিখ: অটো
                        </button>
                        <button
                          type="button"
                          onClick={() => onPadFillModeChange('manual_blank')}
                          className={`h-7.5 rounded-lg text-[10.5px] font-extrabold cursor-pointer ${
                            padFillMode === 'manual_blank'
                              ? 'bg-amber-600 text-white shadow-2xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          ফাঁকা বক্স (ম্যানুয়াল)
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => onPrintOrientationChange('portrait')}
                        className={`h-8 rounded-lg text-[11px] font-bold cursor-pointer ${
                          printOrientation === 'portrait'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Portrait (লম্বা)
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintOrientationChange('landscape')}
                        className={`h-8 rounded-lg text-[11px] font-bold cursor-pointer ${
                          printOrientation === 'landscape'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Landscape (আড়াআড়ি)
                      </button>
                    </div>
                  </div>

                  {activeMainTab === 'class_rank' && (
                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                      <button
                        type="button"
                        onClick={onToggleOfficeCopy}
                        className={`w-full h-8.5 px-3 rounded-xl border text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          officeCopyMode
                            ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                        }`}
                      >
                        {officeCopyMode ? (
                          <>
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>অফিস কপি (ফেল বিষয়সহ)</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5 shrink-0" />
                            <span>নোটিশ বোর্ড (সম্মানজনক ভিউ)</span>
                          </>
                        )}
                      </button>

                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 px-0.5">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={columns.showMarks}
                            onChange={() => onToggleColumn('showMarks')}
                            className="rounded border-slate-300 text-[#0B5D3B] focus:ring-[#0B5D3B]"
                          />
                          <span>প্রাপ্ত নম্বর কলাম</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={columns.showSecondaryMetric}
                            onChange={() => onToggleColumn('showSecondaryMetric')}
                            className="rounded border-slate-300 text-[#0B5D3B] focus:ring-[#0B5D3B]"
                          />
                          <span>{isClass9or10 ? '৪র্থ ছাড়া GPA' : 'শতকরা (%)'}</span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ─── TAB 3: পোর্টাল ও টুলস ─── */}
              {activeTab === 'tools' && (
                <div role="tabpanel" className="space-y-3">
                  {/* Consolidated Online Official Marksheet Switch */}
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/90 dark:border-slate-800 p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[11.5px] font-extrabold text-slate-800 dark:text-slate-100 block">
                        অনলাইন অফিশিয়াল মার্কশিট
                      </span>
                      <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 block mt-0.5">
                        {showOnlineMarksheet
                          ? 'চালু — শিক্ষার্থী সামারি + পূর্ণ A4 মার্কশিট দেখতে পারবে'
                          : 'বন্ধ — শুধু মোবাইল-বান্ধব সামারি ও মেধাক্রম দেখাবে'}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={showOnlineMarksheet}
                      onClick={() => onToggleOnlineMarksheet(!showOnlineMarksheet)}
                      className={`px-3 py-1.5 rounded-full text-[10.5px] font-extrabold border transition cursor-pointer shrink-0 inline-flex items-center gap-1.5 ${
                        showOnlineMarksheet
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-2xs'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          showOnlineMarksheet ? 'bg-white' : 'bg-slate-400'
                        }`}
                      />
                      <span>{showOnlineMarksheet ? 'ON' : 'OFF'}</span>
                    </button>
                  </div>

                  {/* Export & Print Helper Tools */}
                  <div className="space-y-2">
                    <span className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400 px-0.5">
                      এক্সপোর্ট ও সহায়ক টুলস
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onExportExcel();
                      }}
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-emerald-50/50 dark:hover:bg-slate-800/80 transition flex items-center justify-between gap-2 cursor-pointer text-left"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <span className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800 inline-flex items-center justify-center shrink-0">
                          <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        </span>
                        <span>
                          <span className="block text-xs font-extrabold text-slate-800 dark:text-slate-100">
                            Excel (.xlsx) ডাউনলোড
                          </span>
                          <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                            বর্তমান তালিকা স্প্রেডশিটে সংরক্ষণ করুন
                          </span>
                        </span>
                      </span>
                    </button>

                    {onExportWord && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          onExportWord();
                        }}
                        className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-blue-50/50 dark:hover:bg-slate-800/80 transition flex items-center justify-between gap-2 cursor-pointer text-left"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <span className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800 inline-flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          </span>
                          <span>
                            <span className="block text-xs font-extrabold text-slate-800 dark:text-slate-100">
                              Word (.doc) ডাউনলোড
                            </span>
                            <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              সম্পাদনাযোগ্য MS Word ডকুমেন্টে সংরক্ষণ করুন
                            </span>
                          </span>
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenBlankPad();
                      }}
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition flex items-center justify-between gap-2 cursor-pointer text-left"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                        </span>
                        <span>
                          <span className="block text-xs font-extrabold text-slate-800 dark:text-slate-100">
                            ফাঁকা স্কুল প্যাড প্রিন্ট
                          </span>
                          <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                            প্রতিষ্ঠানের লেটারহেডসহ খালি A4 প্যাড প্রিভিউ
                          </span>
                        </span>
                      </span>
                      <Printer className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  </div>

                  {hasMissingBlocker && (
                    <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-2.5 text-[11px] font-bold text-rose-800 dark:text-rose-200 flex items-start gap-2">
                      <Lock className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <span>
                        খাতার নম্বর মিসিং (M) থাকায় অনলাইন ফলাফল প্রকাশ সাময়িকভাবে লক করা আছে।
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

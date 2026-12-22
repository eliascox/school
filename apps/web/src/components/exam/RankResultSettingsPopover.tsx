'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  Settings2,
} from 'lucide-react';
import type {
  RankColumnConfig,
  RankDocLang,
  RankSortMode,
  RankTieBreakerMode,
  RankTopNLimit,
} from '@/lib/rankResultUtils';
import type {
  RankMainTab,
  RankPrintOrientation,
  RankPrintPaperMode,
} from './RankResultTopCommandDock';

const TOP_N_OPTIONS: Array<{ value: RankTopNLimit; labelBn: string }> = [
  { value: 'all', labelBn: 'সব' },
  { value: 3, labelBn: '৩' },
  { value: 5, labelBn: '৫' },
  { value: 10, labelBn: '১০' },
  { value: 20, labelBn: '২০' },
];

export interface RankResultSettingsPopoverProps {
  activeMainTab: RankMainTab;
  isClass9or10: boolean;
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
  printOrientation: RankPrintOrientation;
  onPrintOrientationChange: (o: RankPrintOrientation) => void;
  officeCopyMode: boolean;
  onToggleOfficeCopy: () => void;
  columns: RankColumnConfig;
  onToggleColumn: (key: keyof RankColumnConfig) => void;
  showOnlineMarksheet: boolean;
  onToggleOnlineMarksheet: (enabled: boolean) => void;
}

export function RankResultSettingsPopover({
  activeMainTab,
  isClass9or10,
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
  printOrientation,
  onPrintOrientationChange,
  officeCopyMode,
  onToggleOfficeCopy,
  columns,
  onToggleColumn,
  showOnlineMarksheet,
  onToggleOnlineMarksheet,
}: RankResultSettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="h-8.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <Settings2 className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
        <span className="hidden sm:inline">সেটিংস ও প্রিন্ট অপশন</span>
        <span className="sm:hidden">সেটিংস</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="সেটিংস ও প্রিন্ট অপশন"
          className="absolute right-0 mt-2 w-80 max-w-[92vw] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-3.5 space-y-3 z-50 text-xs"
        >
          {activeMainTab === 'class_rank' && (
            <>
              {/* Sort Mode & Tie-Breaker */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    সাজানোর ক্রম
                  </span>
                  <div className="grid grid-cols-2 gap-0.5 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => onSortModeChange('merit')}
                      className={`h-7 rounded-md text-[10.5px] font-bold cursor-pointer ${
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
                      className={`h-7 rounded-md text-[10.5px] font-bold cursor-pointer ${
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
                      className={`h-7 rounded-md text-[10.5px] font-bold cursor-pointer ${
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
                      className={`h-7 rounded-md text-[10.5px] font-bold cursor-pointer ${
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

              {/* Top-N Filter */}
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
                      className={`h-7 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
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

          {/* Language, Paper & Orientation */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                <Globe className="w-3.5 h-3.5 text-slate-400" />
                শিটের ভাষা
              </span>
              <div className="inline-flex bg-slate-100 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onDocLangChange('bn')}
                  className={`h-6.5 px-2.5 rounded-md text-[11px] font-bold cursor-pointer ${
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
                  className={`h-6.5 px-2.5 rounded-md text-[11px] font-bold cursor-pointer ${
                    docLang === 'en'
                      ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  English
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onPrintModeChange('standard')}
                className={`h-7 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                  printMode === 'standard'
                    ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                স্ট্যান্ডার্ড A4
              </button>
              <button
                type="button"
                onClick={() => onPrintModeChange('preprinted_pad')}
                className={`h-7 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                  printMode === 'preprinted_pad'
                    ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                প্রি-প্রিন্টেড প্যাড
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onPrintOrientationChange('portrait')}
                className={`h-7 rounded-lg text-[10.5px] font-bold cursor-pointer ${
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
                className={`h-7 rounded-lg text-[10.5px] font-bold cursor-pointer ${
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
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={onToggleOfficeCopy}
                className={`w-full h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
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
                  <span>প্রাপ্ত নম্বর</span>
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

          {/* Consolidated Online Official Marksheet Switch */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 block truncate">
                অনলাইন অফিশিয়াল মার্কশিট
              </span>
              <span className="text-[9.5px] font-semibold text-slate-500 dark:text-slate-400 block truncate">
                {showOnlineMarksheet
                  ? 'চালু (সামারি + A4 মার্কশিট)'
                  : 'বন্ধ (শুধু মোবাইল সামারি)'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={showOnlineMarksheet}
              onClick={() => onToggleOnlineMarksheet(!showOnlineMarksheet)}
              className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border transition cursor-pointer shrink-0 inline-flex items-center gap-1.5 ${
                showOnlineMarksheet
                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-2xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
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
        </div>
      )}
    </div>
  );
}

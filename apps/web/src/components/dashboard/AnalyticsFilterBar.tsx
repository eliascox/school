'use client';

import React, { useId } from 'react';
import { Filter, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { FormInput, FormSelect } from '@/components/ui/FormControls';
import { toBanglaDigits } from '@/lib/academicSessionUtils';
import type { ExamItem } from '@/services/examService';
import type { AppLanguage } from '@/services/languageService';
import type { AnalyticsGroupFilter } from '@/lib/dashboardAnalyticsUtils';

export type AnalyticsPassFilter = 'all' | 'strong' | 'moderate' | 'risk';

interface AnalyticsFilterBarProps {
  lang: AppLanguage;
  sessions: string[];
  selectedSession: string;
  onChangeSession: (value: string) => void;
  exams: ExamItem[];
  selectedExam: string;
  onChangeExam: (value: string) => void;
  selectedGrade: string;
  onChangeGrade: (value: string) => void;
  sections: string[];
  selectedSection: string;
  onChangeSection: (value: string) => void;
  selectedGroup: AnalyticsGroupFilter;
  onChangeGroup: (value: AnalyticsGroupFilter) => void;
  passFilter: AnalyticsPassFilter;
  onChangePassFilter: (value: AnalyticsPassFilter) => void;
  subjectQuery: string;
  onChangeSubjectQuery: (value: string) => void;
  includeTc: boolean;
  onChangeIncludeTc: (checked: boolean) => void;
  matchedCount: number;
  activeFilterCount: number;
  onReset: () => void;
  showPerformanceFilters?: boolean;
}

const GRADE_OPTIONS = [
  { value: 'all', bn: 'সকল শ্রেণি', en: 'All Classes' },
  { value: '6th', bn: '৬ষ্ঠ শ্রেণি', en: 'Class 6' },
  { value: '7th', bn: '৭ম শ্রেণি', en: 'Class 7' },
  { value: '8th', bn: '৮ম শ্রেণি', en: 'Class 8' },
  { value: '9th', bn: '৯ম শ্রেণি', en: 'Class 9' },
  { value: '10th', bn: '১০ম শ্রেণি', en: 'Class 10' },
];

export default function AnalyticsFilterBar({
  lang,
  sessions,
  selectedSession,
  onChangeSession,
  exams,
  selectedExam,
  onChangeExam,
  selectedGrade,
  onChangeGrade,
  sections,
  selectedSection,
  onChangeSection,
  selectedGroup,
  onChangeGroup,
  passFilter,
  onChangePassFilter,
  subjectQuery,
  onChangeSubjectQuery,
  includeTc,
  onChangeIncludeTc,
  matchedCount,
  activeFilterCount,
  onReset,
  showPerformanceFilters = true,
}: AnalyticsFilterBarProps) {
  const tcCheckboxId = useId();
  const isBn = lang === 'bn';

  const fmtCount = (n: number) => (isBn ? toBanglaDigits(n) : String(n));

  return (
    <section
      aria-label={isBn ? 'অ্যানালিটিক্স ফিল্টার ফরম' : 'Analytics Filter Form'}
      className="@container bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 shadow-2xs space-y-4 print:hidden"
    >
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
            <SlidersHorizontal size={15} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white leading-tight truncate">
              {isBn ? 'উন্নত বিশ্লেষণ ফিল্টার ফরম' : 'Advanced Analytics Filter Form'}
            </h2>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              {isBn
                ? `ফিল্টারকৃত শিক্ষার্থী: ${fmtCount(matchedCount)} জন`
                : `Matched students: ${fmtCount(matchedCount)}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <label
            htmlFor={tcCheckboxId}
            className="inline-flex items-center gap-2 min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer select-none hover:border-[#0B5D3B]/40 dark:hover:border-emerald-500/40 transition"
          >
            <input
              id={tcCheckboxId}
              type="checkbox"
              checked={includeTc}
              onChange={(e) => onChangeIncludeTc(e.target.checked)}
              className="w-4 h-4 rounded accent-[#0B5D3B] cursor-pointer"
            />
            <span>{isBn ? 'TC / নিষ্ক্রিয় অন্তর্ভুক্ত' : 'Include TC / Inactive'}</span>
          </label>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold transition cursor-pointer"
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>{isBn ? `রিসেট (${fmtCount(activeFilterCount)})` : `Reset (${fmtCount(activeFilterCount)})`}</span>
            </button>
          )}
        </div>
      </div>

      {/* Container-Query Responsive Form Grid */}
      <div className="grid grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-3 @5xl:grid-cols-5 gap-3.5 items-end">
        <FormSelect
          label={isBn ? 'শিক্ষাবর্ষ (Session)' : 'Academic Session'}
          value={selectedSession}
          onChange={(e) => onChangeSession(e.target.value)}
          compact
          options={[
            ...sessions.map((yr) => ({
              value: yr,
              label: isBn ? `শিক্ষাবর্ষ ${toBanglaDigits(yr)}` : `Session ${yr}`,
            })),
            { value: 'all', label: isBn ? 'সকল শিক্ষাবর্ষ' : 'All Sessions' },
          ]}
        />

        <FormSelect
          label={isBn ? 'পরীক্ষা (Exam)' : 'Examination'}
          value={selectedExam}
          onChange={(e) => onChangeExam(e.target.value)}
          compact
          options={
            exams.length > 0
              ? exams.map((ex) => ({ value: ex.title, label: ex.title }))
              : [{ value: selectedExam || 'none', label: isBn ? 'কোনো পরীক্ষা তৈরি নেই' : 'No exams created' }]
          }
        />

        <FormSelect
          label={isBn ? 'শ্রেণি (Class)' : 'Class / Grade'}
          value={selectedGrade}
          onChange={(e) => onChangeGrade(e.target.value)}
          compact
          options={GRADE_OPTIONS.map((g) => ({
            value: g.value,
            label: isBn ? g.bn : g.en,
          }))}
        />

        <FormSelect
          label={isBn ? 'শাখা (Section)' : 'Section'}
          value={selectedSection}
          onChange={(e) => onChangeSection(e.target.value)}
          compact
          options={[
            { value: 'all', label: isBn ? 'সকল শাখা' : 'All Sections' },
            ...sections.map((sec) => ({
              value: sec,
              label: isBn ? `শাখা ${sec}` : `Section ${sec}`,
            })),
          ]}
        />

        <FormSelect
          label={isBn ? 'বিভাগ (Group)' : 'Group / Stream'}
          value={selectedGroup}
          onChange={(e) => onChangeGroup(e.target.value as AnalyticsGroupFilter)}
          compact
          options={[
            { value: 'all', label: isBn ? 'সকল বিভাগ' : 'All Groups' },
            { value: 'science', label: isBn ? 'বিজ্ঞান' : 'Science' },
            { value: 'humanities', label: isBn ? 'মানবিক' : 'Humanities' },
            { value: 'commerce', label: isBn ? 'ব্যবসায় শিক্ষা' : 'Business Studies' },
            { value: 'general', label: isBn ? 'সাধারণ' : 'General' },
            { value: 'unassigned', label: isBn ? 'অনির্ধারিত' : 'Unassigned' },
          ]}
        />
      </div>

      {/* Optional Performance Search & Pass Threshold Strip */}
      {showPerformanceFilters && (
        <div className="grid grid-cols-1 @xl:grid-cols-12 gap-3.5 pt-2 border-t border-slate-100 dark:border-slate-800/70 items-end">
          <div className="@xl:col-span-6">
            <FormInput
              label={isBn ? 'বিষয় খুঁজুন (Subject Search)' : 'Search Subject'}
              icon={<Search size={13} />}
              value={subjectQuery}
              onChange={(e) => onChangeSubjectQuery(e.target.value)}
              placeholder={isBn ? 'যেমন: বাংলা, গণিত, ইংরেজি...' : 'e.g. Bangla, Math, English...'}
              compact
            />
          </div>
          <div className="@xl:col-span-6">
            <FormSelect
              label={isBn ? 'পাসের হার থ্রেশহোল্ড' : 'Pass Rate Threshold'}
              icon={<Filter size={13} />}
              value={passFilter}
              onChange={(e) => onChangePassFilter(e.target.value as AnalyticsPassFilter)}
              compact
              options={[
                { value: 'all', label: isBn ? 'সকল বিষয় (০%–১০০%)' : 'All Subjects (0%–100%)' },
                { value: 'strong', label: isBn ? 'উত্তম বিষয় (≥৮০% পাস)' : 'Strong (≥80% Pass)' },
                { value: 'moderate', label: isBn ? 'মধ্যম বিষয় (৬০%–৭৯% পাস)' : 'Moderate (60%–79% Pass)' },
                { value: 'risk', label: isBn ? 'দুর্বল বিষয় (<৬০% পাস)' : 'Needs Focus (<60% Pass)' },
              ]}
            />
          </div>
        </div>
      )}
    </section>
  );
}

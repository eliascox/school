'use client';

import React from 'react';
import { Users, BookOpen } from 'lucide-react';
import { toBanglaDigits } from '@/lib/academicSessionUtils';

interface Props {
  maleCount: number;
  femaleCount: number;
  muslimCount: number;
  hinduCount: number;
  buddhistCount?: number;
  christianCount?: number;
  otherReligionCount?: number;
  unspecifiedReligionCount?: number;
  unspecifiedGenderCount?: number;
  totalStudents: number;
  lang?: 'bn' | 'en';
}

interface DonutSlice {
  key: string;
  label: string;
  count: number;
  strokeClass: string;
  dotClass: string;
}

export default function DemographicsDonutChart({
  maleCount,
  femaleCount,
  muslimCount,
  hinduCount,
  buddhistCount = 0,
  christianCount = 0,
  otherReligionCount = 0,
  unspecifiedReligionCount = 0,
  unspecifiedGenderCount = 0,
  totalStudents,
  lang = 'bn',
}: Props) {
  const isBn = lang === 'bn';
  const fmt = (n: number) => (isBn ? toBanglaDigits(n) : String(n));

  const genderSlices: DonutSlice[] = [
    {
      key: 'male',
      label: isBn ? 'ছাত্র' : 'Boys',
      count: maleCount,
      strokeClass: 'stroke-[#0B5D3B] dark:stroke-emerald-500',
      dotClass: 'bg-[#0B5D3B] dark:bg-emerald-500',
    },
    {
      key: 'female',
      label: isBn ? 'ছাত্রী' : 'Girls',
      count: femaleCount,
      strokeClass: 'stroke-rose-500',
      dotClass: 'bg-rose-500',
    },
    ...(unspecifiedGenderCount > 0
      ? [
          {
            key: 'unspecifiedGender',
            label: isBn ? 'অনির্ধারিত' : 'Unspecified',
            count: unspecifiedGenderCount,
            strokeClass: 'stroke-slate-400',
            dotClass: 'bg-slate-400',
          },
        ]
      : []),
  ];

  const religionSlices: DonutSlice[] = [
    {
      key: 'muslim',
      label: isBn ? 'মুসলিম' : 'Muslim',
      count: muslimCount,
      strokeClass: 'stroke-emerald-600 dark:stroke-emerald-500',
      dotClass: 'bg-emerald-600 dark:bg-emerald-500',
    },
    {
      key: 'hindu',
      label: isBn ? 'হিন্দু' : 'Hindu',
      count: hinduCount,
      strokeClass: 'stroke-amber-500',
      dotClass: 'bg-amber-500',
    },
    ...(buddhistCount > 0
      ? [
          {
            key: 'buddhist',
            label: isBn ? 'বৌদ্ধ' : 'Buddhist',
            count: buddhistCount,
            strokeClass: 'stroke-teal-500',
            dotClass: 'bg-teal-500',
          },
        ]
      : []),
    ...(christianCount > 0
      ? [
          {
            key: 'christian',
            label: isBn ? 'খ্রিস্টান' : 'Christian',
            count: christianCount,
            strokeClass: 'stroke-sky-500',
            dotClass: 'bg-sky-500',
          },
        ]
      : []),
    ...(otherReligionCount > 0
      ? [
          {
            key: 'other',
            label: isBn ? 'অন্যান্য' : 'Other',
            count: otherReligionCount,
            strokeClass: 'stroke-orange-500',
            dotClass: 'bg-orange-500',
          },
        ]
      : []),
    ...(unspecifiedReligionCount > 0
      ? [
          {
            key: 'unspecified',
            label: isBn ? 'অনির্ধারিত' : 'Unspecified',
            count: unspecifiedReligionCount,
            strokeClass: 'stroke-slate-400',
            dotClass: 'bg-slate-400',
          },
        ]
      : []),
  ];

  const genderTotal = genderSlices.reduce((s, x) => s + x.count, 0);
  const malePercent = genderTotal > 0 ? Math.round((maleCount / genderTotal) * 100) : 0;

  const religionTotal = religionSlices.reduce((s, x) => s + x.count, 0);
  const muslimPercent = religionTotal > 0 ? Math.round((muslimCount / religionTotal) * 100) : 0;

  const radius = 38;
  const circumference = 2 * Math.PI * radius;

  const renderDonutArcs = (slices: DonutSlice[], denom: number) => {
    let offset = 0;
    return slices.map((slice) => {
      if (slice.count <= 0 || denom <= 0) return null;
      const strokeLen = (slice.count / denom) * circumference;
      const currentOffset = offset;
      offset += strokeLen;
      return (
        <circle
          key={slice.key}
          cx="50"
          cy="50"
          r={radius}
          className={`${slice.strokeClass} transition-all duration-700`}
          strokeWidth="10"
          strokeDasharray={`${strokeLen} ${circumference}`}
          strokeDashoffset={`-${currentOffset}`}
          fill="transparent"
        >
          <title>{`${slice.label}: ${fmt(slice.count)}`}</title>
        </circle>
      );
    });
  };

  return (
    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-5 h-full flex flex-col justify-between">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center shrink-0">
            <Users size={18} aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-black text-slate-900 dark:text-white text-sm tracking-tight">
              {isBn ? 'শিক্ষার্থী বৈচিত্র্য ও অনুপাত' : 'Student Demographics'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              {isBn ? 'ছাত্র-ছাত্রী ও সকল ধর্মীয় বিন্যাস' : 'Gender & full religion distribution'}
            </p>
          </div>
        </div>

        <span className="text-xs tabular-nums font-black text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
          {fmt(totalStudents)} {isBn ? 'জন' : 'Total'}
        </span>
      </div>

      {/* 2 Clean Donut Visuals */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
        {/* Donut 1: Gender */}
        <div className="p-4 bg-slate-50/70 dark:bg-slate-950/50 rounded-xl border border-slate-100 dark:border-slate-800 flex flex-col items-center justify-between">
          <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 mb-3 flex items-center gap-1.5">
            <Users size={12} className="text-[#0B5D3B] dark:text-emerald-400" aria-hidden="true" />
            {isBn ? 'ছাত্র বনাম ছাত্রী' : 'Gender Ratio'}
          </span>

          <div className="relative w-32 h-32 flex items-center justify-center">
            <svg
              className="w-full h-full -rotate-90"
              viewBox="0 0 100 100"
              role="img"
              aria-label={isBn ? 'ছাত্র-ছাত্রী অনুপাত চার্ট' : 'Gender ratio donut chart'}
            >
              <title>{isBn ? 'ছাত্র-ছাত্রী অনুপাত' : 'Gender ratio'}</title>
              <circle
                cx="50"
                cy="50"
                r={radius}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="10"
                fill="transparent"
              />
              {renderDonutArcs(genderSlices, genderTotal)}
            </svg>
            <div className="absolute flex flex-col items-center text-center select-none">
              <span className="text-lg font-black text-slate-900 dark:text-white tabular-nums leading-none">
                {fmt(malePercent)}%
              </span>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-1">
                {isBn ? 'ছাত্র' : 'Boys'}
              </span>
            </div>
          </div>

          <div className="w-full flex flex-wrap items-center justify-between gap-2 mt-3.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-bold">
            {genderSlices.map((slice) => (
              <div key={slice.key} className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <span className={`w-2 h-2 rounded-full ${slice.dotClass} shrink-0`} />
                <span className="truncate">
                  {slice.label}: <strong className="tabular-nums">{fmt(slice.count)}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Donut 2: Religion (ALL buckets) */}
        <div className="p-4 bg-slate-50/70 dark:bg-slate-950/50 rounded-xl border border-slate-100 dark:border-slate-800 flex flex-col items-center justify-between">
          <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 mb-3 flex items-center gap-1.5">
            <BookOpen size={12} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            {isBn ? 'ধর্মীয় বিন্যাস' : 'Religion Share'}
          </span>

          <div className="relative w-32 h-32 flex items-center justify-center">
            <svg
              className="w-full h-full -rotate-90"
              viewBox="0 0 100 100"
              role="img"
              aria-label={isBn ? 'ধর্মীয় বিন্যাস চার্ট' : 'Religion share donut chart'}
            >
              <title>{isBn ? 'ধর্মীয় বিন্যাস' : 'Religion distribution'}</title>
              <circle
                cx="50"
                cy="50"
                r={radius}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="10"
                fill="transparent"
              />
              {renderDonutArcs(religionSlices, religionTotal)}
            </svg>
            <div className="absolute flex flex-col items-center text-center select-none">
              <span className="text-lg font-black text-slate-900 dark:text-white tabular-nums leading-none">
                {fmt(muslimPercent)}%
              </span>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-1">
                {isBn ? 'মুসলিম' : 'Muslim'}
              </span>
            </div>
          </div>

          <div className="w-full grid grid-cols-2 gap-x-2 gap-y-1.5 mt-3.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-bold">
            {religionSlices.map((slice) => (
              <div key={slice.key} className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <span className={`w-2 h-2 rounded-full ${slice.dotClass} shrink-0`} />
                <span className="truncate">
                  {slice.label}: <strong className="tabular-nums">{fmt(slice.count)}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Screen-reader accessible summary table */}
      <table className="sr-only">
        <caption>{isBn ? 'শিক্ষার্থী ডেমোগ্রাফিক্স সারাংশ' : 'Student demographics summary'}</caption>
        <thead>
          <tr>
            <th>{isBn ? 'বিভাগ' : 'Category'}</th>
            <th>{isBn ? 'সংখ্যা' : 'Count'}</th>
          </tr>
        </thead>
        <tbody>
          {[...genderSlices, ...religionSlices].map((s) => (
            <tr key={s.key}>
              <td>{s.label}</td>
              <td>{s.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

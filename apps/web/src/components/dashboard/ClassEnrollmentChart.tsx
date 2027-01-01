'use client';

import React, { useState } from 'react';
import { School, Layers, BarChart3, AlignLeft } from 'lucide-react';
import { toBanglaDigits } from '@/lib/academicSessionUtils';

interface ClassEnrollmentItem {
  gradeKey: string;
  gradeLabel: string;
  male: number;
  female: number;
  total: number;
}

interface GroupItem {
  gradeLabel: string;
  scienceTotal: number;
  humanitiesTotal: number;
  commerceTotal: number;
  generalTotal?: number;
  unassignedTotal?: number;
  total: number;
}

interface Props {
  enrollments: ClassEnrollmentItem[];
  groupStats: GroupItem[];
  lang?: 'bn' | 'en';
}

export default function ClassEnrollmentChart({ enrollments, groupStats, lang = 'bn' }: Props) {
  const [chartType, setChartType] = useState<'columns' | 'bars'>('columns');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const isBn = lang === 'bn';
  const fmt = (n: number) => (isBn ? toBanglaDigits(n) : String(n));

  const maxEnrollment = Math.max(...enrollments.map((e) => e.total), 1);
  const maxGenderVal = Math.max(1, ...enrollments.map((e) => Math.max(e.male, e.female)));
  const yAxisMax = Math.max(4, Math.ceil(maxGenderVal / 4) * 4);

  const svgW = 440;
  const svgH = 210;
  const padL = 34;
  const padR = 12;
  const padT = 18;
  const padB = 34;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;
  const stepX = innerW / Math.max(1, enrollments.length);
  const colW = Math.min(18, stepX * 0.28);

  const yPos = (val: number) => padT + innerH - (val / yAxisMax) * innerH;
  const activeItem = hoveredIdx !== null ? enrollments[hoveredIdx] : null;

  return (
    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-5 h-full flex flex-col justify-between">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200/70 dark:border-amber-800/60 flex items-center justify-center shrink-0">
            <School size={18} aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-black text-slate-900 dark:text-white text-sm tracking-tight">
              {isBn ? 'শ্রেণিভিত্তিক শিক্ষার্থী ও বিভাগ বিন্যাস' : 'Class Strength & Streams'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              {isBn
                ? '৬ষ্ঠ–১০ম শ্রেণির ছাত্র-ছাত্রী অনুপাত ও ৯ম–১০ম বিভাগ'
                : 'Class 6–10 Boys vs Girls & 9th–10th streams'}
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label={isBn ? 'চার্টের ধরন' : 'Chart type'}
          className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold"
        >
          <button
            type="button"
            role="tab"
            aria-selected={chartType === 'columns'}
            onClick={() => setChartType('columns')}
            className={`min-h-[32px] px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition cursor-pointer ${
              chartType === 'columns'
                ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                : 'text-slate-600 dark:text-slate-300'
            }`}
            title={isBn ? 'কলাম চার্ট' : 'Grouped Column Chart'}
          >
            <BarChart3 size={12} aria-hidden="true" />
            <span>{isBn ? 'কলাম' : 'Columns'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={chartType === 'bars'}
            onClick={() => setChartType('bars')}
            className={`min-h-[32px] px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition cursor-pointer ${
              chartType === 'bars'
                ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                : 'text-slate-600 dark:text-slate-300'
            }`}
            title={isBn ? 'অনুপাত বার' : 'Stacked Ratio Bars'}
          >
            <AlignLeft size={12} aria-hidden="true" />
            <span>{isBn ? 'বার' : 'Ratio'}</span>
          </button>
        </div>
      </div>

      {/* Grid: Left Class Strength Chart | Right 9-10 Group Shares */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>
              {activeItem ? (
                <span className="text-slate-800 dark:text-slate-200 tabular-nums">
                  {activeItem.gradeLabel}:{' '}
                  <strong className="text-[#0B5D3B] dark:text-emerald-400">
                    {fmt(activeItem.male)}
                  </strong>{' '}
                  {isBn ? 'ছাত্র' : 'Boys'} •{' '}
                  <strong className="text-rose-500">{fmt(activeItem.female)}</strong>{' '}
                  {isBn ? 'ছাত্রী' : 'Girls'} ({isBn ? 'মোট' : 'Total'}{' '}
                  <strong>{fmt(activeItem.total)}</strong>)
                </span>
              ) : (
                <span>{isBn ? 'শ্রেণি তুলনা (ছাত্র বনাম ছাত্রী)' : 'Class Comparison (Boys vs Girls)'}</span>
              )}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <span className="w-2 h-2 rounded-full bg-[#0B5D3B] dark:bg-emerald-500" />
                {isBn ? 'ছাত্র' : 'Boys'}
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                {isBn ? 'ছাত্রী' : 'Girls'}
              </span>
            </div>
          </div>

          {chartType === 'columns' ? (
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-52 overflow-visible select-none"
              role="img"
              aria-label={isBn ? 'শ্রেণিভিত্তিক ছাত্র-ছাত্রী কলাম চার্ট' : 'Class enrollment grouped column chart'}
            >
              <title>{isBn ? 'শ্রেণিভিত্তিক ছাত্র-ছাত্রী সংখ্যা' : 'Class enrollment boys vs girls'}</title>
              <defs>
                <linearGradient id="boysGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0B5D3B" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.86" />
                </linearGradient>
                <linearGradient id="girlsGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f43f5e" />
                  <stop offset="100%" stopColor="#fb7185" stopOpacity="0.82" />
                </linearGradient>
              </defs>

              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const val = Math.round(yAxisMax * ratio);
                const y = yPos(val);
                return (
                  <g key={ratio}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={svgW - padR}
                      y2={y}
                      stroke="currentColor"
                      className={
                        ratio === 0
                          ? 'text-slate-200 dark:text-slate-700'
                          : 'text-slate-100 dark:text-slate-800'
                      }
                      strokeDasharray={ratio === 0 ? undefined : '4 4'}
                      strokeWidth={1}
                    />
                    <text
                      x={padL - 7}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 dark:fill-slate-500 text-[11px] font-bold"
                    >
                      {fmt(val)}
                    </text>
                  </g>
                );
              })}

              {enrollments.map((item, idx) => {
                const cx = padL + stepX * idx + stepX / 2;
                const maleH = item.male > 0 ? Math.max(4, padT + innerH - yPos(item.male)) : 2;
                const femaleH = item.female > 0 ? Math.max(4, padT + innerH - yPos(item.female)) : 2;
                const isHover = hoveredIdx === idx;
                const shortLabel = item.gradeLabel.replace(' শ্রেণি', '').replace('Class ', 'C');

                return (
                  <g
                    key={item.gradeKey}
                    tabIndex={0}
                    role="graphics-symbol"
                    aria-label={`${item.gradeLabel}: ${item.male} boys, ${item.female} girls, ${item.total} total`}
                    className="cursor-pointer outline-none"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx(null)}
                  >
                    <title>{`${item.gradeLabel}: ${fmt(item.total)} (${fmt(item.male)} / ${fmt(item.female)})`}</title>
                    <rect
                      x={cx - stepX * 0.42}
                      y={padT}
                      width={stepX * 0.84}
                      height={innerH}
                      rx={10}
                      className={`transition-opacity ${
                        isHover ? 'fill-slate-100/90 dark:fill-slate-800/60 opacity-100' : 'opacity-0'
                      }`}
                    />
                    <rect
                      x={cx - colW - 2}
                      y={padT + innerH - maleH}
                      width={colW}
                      height={maleH}
                      rx={5}
                      fill="url(#boysGrad)"
                      opacity={hoveredIdx === null || isHover ? 1 : 0.6}
                      className="transition-all duration-500"
                    />
                    <rect
                      x={cx + 2}
                      y={padT + innerH - femaleH}
                      width={colW}
                      height={femaleH}
                      rx={5}
                      fill="url(#girlsGrad)"
                      opacity={hoveredIdx === null || isHover ? 1 : 0.6}
                      className="transition-all duration-500"
                    />

                    <text
                      x={cx}
                      y={Math.min(padT + innerH - maleH, padT + innerH - femaleH) - 6}
                      textAnchor="middle"
                      className={`text-[11px] font-black ${
                        isHover
                          ? 'fill-[#0B5D3B] dark:fill-emerald-400'
                          : 'fill-slate-600 dark:fill-slate-300'
                      }`}
                    >
                      {fmt(item.total)}
                    </text>

                    <text
                      x={cx}
                      y={svgH - 10}
                      textAnchor="middle"
                      className={`text-[11px] font-extrabold ${
                        isHover
                          ? 'fill-slate-900 dark:fill-white'
                          : 'fill-slate-500 dark:fill-slate-400'
                      }`}
                    >
                      {shortLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <div className="space-y-3 py-1">
              {enrollments.map((item) => {
                const maleWidth = (item.male / maxEnrollment) * 100;
                const femaleWidth = (item.female / maxEnrollment) * 100;
                const unspecifiedWidth = Math.max(
                  0,
                  ((item.total - item.male - item.female) / maxEnrollment) * 100,
                );

                return (
                  <div key={item.gradeKey} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {item.gradeLabel}
                      </span>
                      <div className="flex items-center gap-2 tabular-nums text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400">
                          {fmt(item.male)} {isBn ? 'ছাত্র' : 'M'} / {fmt(item.female)}{' '}
                          {isBn ? 'ছাত্রী' : 'F'}
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {fmt(item.total)} {isBn ? 'জন' : ''}
                        </span>
                      </div>
                    </div>

                    <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                      {maleWidth > 0 && (
                        <div
                          style={{ width: `${maleWidth}%` }}
                          className="h-full bg-[#0B5D3B] dark:bg-emerald-500 transition-all duration-500"
                          title={isBn ? `ছাত্র: ${item.male} জন` : `Boys: ${item.male}`}
                        />
                      )}
                      {femaleWidth > 0 && (
                        <div
                          style={{ width: `${femaleWidth}%` }}
                          className="h-full bg-rose-500 transition-all duration-500"
                          title={isBn ? `ছাত্রী: ${item.female} জন` : `Girls: ${item.female}`}
                        />
                      )}
                      {unspecifiedWidth > 0 && (
                        <div
                          style={{ width: `${unspecifiedWidth}%` }}
                          className="h-full bg-slate-400 transition-all duration-500"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Screen-reader table */}
          <table className="sr-only">
            <caption>{isBn ? 'শ্রেণিভিত্তিক শিক্ষার্থী সংখ্যা' : 'Class enrollment summary'}</caption>
            <thead>
              <tr>
                <th>{isBn ? 'শ্রেণি' : 'Class'}</th>
                <th>{isBn ? 'ছাত্র' : 'Boys'}</th>
                <th>{isBn ? 'ছাত্রী' : 'Girls'}</th>
                <th>{isBn ? 'মোট' : 'Total'}</th>
              </tr>
            </thead>
            <tbody>
              {enrollments.map((item) => (
                <tr key={item.gradeKey}>
                  <td>{item.gradeLabel}</td>
                  <td>{item.male}</td>
                  <td>{item.female}</td>
                  <td>{item.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Right 5 Cols: 9th & 10th Group Streams */}
        <div className="lg:col-span-5 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800 space-y-3 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Layers size={14} className="text-[#0B5D3B] dark:text-emerald-400" aria-hidden="true" />
              {isBn ? '৯ম ও ১০ম বিভাগ বণ্টন' : '9th & 10th Streams'}
            </span>
          </div>

          <div className="space-y-3">
            {groupStats.map((grp, idx) => {
              const generalCount = grp.generalTotal || 0;
              const unassignedCount = grp.unassignedTotal || 0;
              const denom = grp.total || 1;
              const sciPct = grp.total > 0 ? Math.round((grp.scienceTotal / denom) * 100) : 0;
              const humPct = grp.total > 0 ? Math.round((grp.humanitiesTotal / denom) * 100) : 0;
              const comPct = grp.total > 0 ? Math.round((grp.commerceTotal / denom) * 100) : 0;
              const genPct = grp.total > 0 ? Math.round((generalCount / denom) * 100) : 0;
              const unaPct =
                grp.total > 0 ? Math.max(0, 100 - sciPct - humPct - comPct - genPct) : 0;

              return (
                <div
                  key={idx}
                  className="space-y-2 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200/80 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between text-xs font-extrabold text-slate-900 dark:text-white">
                    <span>{grp.gradeLabel}</span>
                    <span className="text-[11px] tabular-nums text-[#0B5D3B] dark:text-emerald-400 font-black">
                      {fmt(grp.total)} {isBn ? 'জন' : 'Students'}
                    </span>
                  </div>

                  <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                    {sciPct > 0 && (
                      <div
                        style={{ width: `${sciPct}%` }}
                        className="h-full bg-[#0B5D3B] dark:bg-emerald-500"
                        title={
                          isBn
                            ? `বিজ্ঞান: ${grp.scienceTotal} জন (${sciPct}%)`
                            : `Science: ${grp.scienceTotal} (${sciPct}%)`
                        }
                      />
                    )}
                    {humPct > 0 && (
                      <div
                        style={{ width: `${humPct}%` }}
                        className="h-full bg-teal-500"
                        title={
                          isBn
                            ? `মানবিক: ${grp.humanitiesTotal} জন (${humPct}%)`
                            : `Humanities: ${grp.humanitiesTotal} (${humPct}%)`
                        }
                      />
                    )}
                    {comPct > 0 && (
                      <div
                        style={{ width: `${comPct}%` }}
                        className="h-full bg-amber-500"
                        title={
                          isBn
                            ? `ব্যবসায় শিক্ষা: ${grp.commerceTotal} জন (${comPct}%)`
                            : `Business: ${grp.commerceTotal} (${comPct}%)`
                        }
                      />
                    )}
                    {genPct > 0 && (
                      <div
                        style={{ width: `${genPct}%` }}
                        className="h-full bg-sky-500"
                        title={
                          isBn
                            ? `সাধারণ: ${generalCount} জন (${genPct}%)`
                            : `General: ${generalCount} (${genPct}%)`
                        }
                      />
                    )}
                    {unaPct > 0 && (
                      <div
                        style={{ width: `${unaPct}%` }}
                        className="h-full bg-slate-400"
                        title={
                          isBn
                            ? `অনির্ধারিত: ${unassignedCount} জন (${unaPct}%)`
                            : `Unassigned: ${unassignedCount} (${unaPct}%)`
                        }
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] font-bold pt-0.5 tabular-nums">
                    <span className="text-[#0B5D3B] dark:text-emerald-400">
                      {isBn ? 'বিজ্ঞান' : 'Science'}: <strong>{fmt(grp.scienceTotal)}</strong>
                    </span>
                    <span className="text-teal-700 dark:text-teal-400">
                      {isBn ? 'মানবিক' : 'Humanities'}: <strong>{fmt(grp.humanitiesTotal)}</strong>
                    </span>
                    <span className="text-amber-700 dark:text-amber-400">
                      {isBn ? 'ব্যবসায়' : 'Business'}: <strong>{fmt(grp.commerceTotal)}</strong>
                    </span>
                    {generalCount > 0 && (
                      <span className="text-sky-700 dark:text-sky-400">
                        {isBn ? 'সাধারণ' : 'General'}: <strong>{fmt(generalCount)}</strong>
                      </span>
                    )}
                    {unassignedCount > 0 && (
                      <span className="text-slate-600 dark:text-slate-400">
                        {isBn ? 'অনির্ধারিত' : 'Unassigned'}:{' '}
                        <strong>{fmt(unassignedCount)}</strong>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

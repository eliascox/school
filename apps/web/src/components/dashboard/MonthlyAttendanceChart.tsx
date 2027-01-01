'use client';

import React, { useState } from 'react';
import { CalendarCheck2, TrendingUp } from 'lucide-react';
import { toBanglaDigits } from '@/lib/academicSessionUtils';

export interface MonthlyClassAttendanceItem {
  gradeKey: string;
  gradeLabel: string;
  total: number;
  boys: number;
  girls: number;
  stipend: number;
  attendanceRate: number;
  todayRate?: number;
}

interface Props {
  data: MonthlyClassAttendanceItem[];
  lang?: 'bn' | 'en';
}

export default function MonthlyAttendanceChart({ data, lang = 'bn' }: Props) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [mode, setMode] = useState<'monthly' | 'today'>('monthly');
  const isBn = lang === 'bn';
  const fmt = (n: number) => (isBn ? toBanglaDigits(n) : String(n));

  const values = data.map((d) =>
    mode === 'monthly' ? d.attendanceRate : (d.todayRate ?? d.attendanceRate),
  );
  const avgRate =
    values.length > 0 ? Math.round(values.reduce((sum, v) => sum + v, 0) / values.length) : 0;

  const chartW = 520;
  const chartH = 210;
  const padL = 38;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const colCount = Math.max(1, data.length);
  const stepX = innerW / colCount;
  const barW = Math.min(44, stepX * 0.46);

  const yForPct = (pct: number) => padT + innerH - (Math.min(100, Math.max(0, pct)) / 100) * innerH;

  const points = data.map((_, i) => {
    const cx = padL + stepX * i + stepX / 2;
    const cy = yForPct(values[i] || 0);
    return { x: cx, y: cy, pct: values[i] || 0 };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const activeItem = hoveredIdx !== null ? data[hoveredIdx] : null;
  const activePct = hoveredIdx !== null ? values[hoveredIdx] : null;

  return (
    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-4 h-full flex flex-col justify-between">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center shrink-0">
            <CalendarCheck2 size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="font-black text-slate-900 dark:text-white text-sm tracking-tight truncate">
              {isBn ? 'শ্রেণিভিত্তিক গড় উপস্থিতি চার্ট (%)' : 'Class Attendance Performance (%)'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
              {mode === 'monthly'
                ? isBn
                  ? 'চলতি মাসের সর্বশেষ রোল কল সেশনের গড় হার'
                  : 'Current month rolling attendance average'
                : isBn
                  ? 'আজকের লাইভ রোল কল উপস্থিতির শতকরা হার'
                  : "Today's live attendance percentage by class"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label={isBn ? 'উপস্থিতি সময়সীমা' : 'Attendance timeframe'}
            className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'monthly'}
              onClick={() => setMode('monthly')}
              className={`min-h-[32px] px-2.5 py-1 rounded-lg transition cursor-pointer ${
                mode === 'monthly'
                  ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 shadow-2xs font-black'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isBn ? 'মাসিক' : 'Monthly'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'today'}
              onClick={() => setMode('today')}
              className={`min-h-[32px] px-2.5 py-1 rounded-lg transition cursor-pointer ${
                mode === 'today'
                  ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-2xs font-black'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isBn ? 'আজকের' : 'Today'}
            </button>
          </div>

          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-300 text-xs tabular-nums font-black inline-flex items-center gap-1">
            <TrendingUp size={12} aria-hidden="true" /> {fmt(avgRate)}%
          </span>
        </div>
      </div>

      {/* Interactive & Keyboard-Accessible SVG Column + Trend Overlay */}
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="w-full h-52 sm:h-56 overflow-visible select-none"
          role="img"
          aria-label={isBn ? 'শ্রেণিভিত্তিক উপস্থিতির বার চার্ট' : 'Class attendance bar chart'}
        >
          <title>{isBn ? 'শ্রেণিভিত্তিক উপস্থিতি চার্ট' : 'Class attendance performance chart'}</title>
          <defs>
            <linearGradient id="attBarEmerald" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0B5D3B" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.88" />
            </linearGradient>
            <linearGradient id="attBarAmber" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#d97706" stopOpacity="0.82" />
            </linearGradient>
            <linearGradient id="attBarRose" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e11d48" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#fb7185" stopOpacity="0.55" />
            </linearGradient>
          </defs>

          {[0, 25, 50, 75, 100].map((tick) => {
            const y = yForPct(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={chartW - padR}
                  y2={y}
                  stroke="currentColor"
                  className={
                    tick === 0
                      ? 'text-slate-200 dark:text-slate-700'
                      : 'text-slate-100 dark:text-slate-800'
                  }
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[11px] font-bold"
                >
                  {fmt(tick)}%
                </text>
              </g>
            );
          })}

          {/* 80% Excellence Benchmark Line */}
          <line
            x1={padL}
            y1={yForPct(80)}
            x2={chartW - padR}
            y2={yForPct(80)}
            stroke="#0B5D3B"
            strokeOpacity={0.35}
            strokeDasharray="3 3"
            strokeWidth={1.2}
          />

          {data.map((item, idx) => {
            const pct = values[idx] || 0;
            const cx = padL + stepX * idx + stepX / 2;
            const barTop = yForPct(pct);
            const barH = Math.max(pct > 0 ? 6 : 3, padT + innerH - barTop);
            const isHover = hoveredIdx === idx;
            const fillUrl =
              pct >= 80
                ? 'url(#attBarEmerald)'
                : pct >= 50
                  ? 'url(#attBarAmber)'
                  : 'url(#attBarRose)';

            return (
              <g
                key={item.gradeKey}
                tabIndex={0}
                role="graphics-symbol"
                aria-label={`${item.gradeLabel}: ${pct}% (${item.total})`}
                className="cursor-pointer outline-none"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
              >
                <title>{`${item.gradeLabel}: ${fmt(pct)}%`}</title>
                <rect
                  x={cx - stepX * 0.42}
                  y={padT}
                  width={stepX * 0.84}
                  height={innerH}
                  rx={10}
                  className={`transition-opacity duration-150 ${
                    isHover
                      ? 'fill-slate-100/90 dark:fill-slate-800/60 opacity-100'
                      : 'opacity-0'
                  }`}
                />

                <rect
                  x={cx - barW / 2}
                  y={padT}
                  width={barW}
                  height={innerH}
                  rx={8}
                  className="fill-slate-100/80 dark:fill-slate-800/50"
                />

                <rect
                  x={cx - barW / 2}
                  y={padT + innerH - barH}
                  width={barW}
                  height={barH}
                  rx={8}
                  fill={fillUrl}
                  className="transition-all duration-500"
                  opacity={hoveredIdx === null || isHover ? 1 : 0.6}
                />

                <text
                  x={cx}
                  y={Math.max(padT - 4, padT + innerH - barH - 6)}
                  textAnchor="middle"
                  className={`text-[11px] font-black transition-colors ${
                    isHover
                      ? 'fill-[#0B5D3B] dark:fill-emerald-400'
                      : 'fill-slate-700 dark:fill-slate-200'
                  }`}
                >
                  {fmt(pct)}%
                </text>

                <text
                  x={cx}
                  y={chartH - 10}
                  textAnchor="middle"
                  className={`text-[11px] font-extrabold ${
                    isHover
                      ? 'fill-slate-900 dark:fill-white'
                      : 'fill-slate-500 dark:fill-slate-400'
                  }`}
                >
                  {item.gradeLabel}
                </text>
              </g>
            );
          })}

          {points.length > 1 && values.some((v) => v > 0) && (
            <g className="pointer-events-none">
              <path
                d={linePath}
                fill="none"
                stroke="#0f172a"
                strokeOpacity={0.18}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="dark:stroke-white/25"
              />
              {points.map((p, idx) => (
                <circle
                  key={idx}
                  cx={p.x}
                  cy={p.y}
                  r={hoveredIdx === idx ? 4.5 : 3}
                  className="fill-white dark:fill-slate-900 stroke-[#0B5D3B] dark:stroke-emerald-400 transition-all"
                  strokeWidth={2}
                />
              ))}
            </g>
          )}
        </svg>

        {/* Screen-reader accessible fallback table */}
        <table className="sr-only">
          <caption>{isBn ? 'শ্রেণিভিত্তিক উপস্থিতির সারাংশ' : 'Class attendance summary'}</caption>
          <thead>
            <tr>
              <th>{isBn ? 'শ্রেণি' : 'Class'}</th>
              <th>{isBn ? 'উপস্থিতির হার' : 'Rate'}</th>
              <th>{isBn ? 'শিক্ষার্থী' : 'Students'}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((item, idx) => (
              <tr key={item.gradeKey}>
                <td>{item.gradeLabel}</td>
                <td>{values[idx] || 0}%</td>
                <td>{item.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Footer Legend / Live Hover Insight */}
      <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
        {activeItem ? (
          <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200 tabular-nums">
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 font-black">
              {activeItem.gradeLabel}
            </span>
            <span>
              {isBn ? 'উপস্থিতি' : 'Rate'}: <strong>{fmt(activePct || 0)}%</strong>
            </span>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <span>
              {isBn ? 'শিক্ষার্থী' : 'Students'}: <strong>{fmt(activeItem.total)}</strong> (
              {fmt(activeItem.boys)} {isBn ? 'ছাত্র' : 'M'} / {fmt(activeItem.girls)}{' '}
              {isBn ? 'ছাত্রী' : 'F'})
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#0B5D3B] dark:bg-emerald-500" />
              {isBn ? '≥৮০% উত্তম' : '≥80% Optimal'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
              {isBn ? '৫০–৭৯% মধ্যম' : '50–79% Moderate'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
              {isBn ? '<৫০% মনোযোগ প্রয়োজন' : '<50% Needs Focus'}
            </span>
          </div>
        )}
        <span className="text-[11px] text-slate-400">
          {isBn ? 'লক্ষ্যমাত্রা: ৮০%+' : 'Target: 80%+'}
        </span>
      </div>
    </div>
  );
}

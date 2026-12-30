'use client';

import React, { useEffect } from 'react';
import { ArrowLeftRight, Building2, CheckCircle2, Users } from 'lucide-react';
import type { ExamHallRoom, SeatPlanEntry } from '@/services/examSeatPlanService';
import type { SchoolSettings } from '@/services/settingsService';
import {
  type ColumnGenderRule,
  type NormalizedGender,
  type RoomDoorSummary,
  getBenchesForColumn,
  getRoomColumnGenders,
  normalizeSeatGradeKey,
  toAsciiDigits,
} from '@/lib/seatPlanUtils';
import {
  type SeatPrintLang,
  formatSeatPrintDigits,
  formatSeatPrintExam,
  formatSeatPrintGender,
  formatSeatPrintGrade,
  formatSeatPrintGroup,
  getSeatPlanInstitutionHeader,
  getSeatPlanPrintLabels,
} from '@/lib/seatPlanPrintUtils';
import {
  type SeatPlanTemplateConfig,
  formatCustomFieldDisplay,
  getCustomFieldsForSurface,
} from '@/lib/seatPlanTemplateUtils';

const GRADE_CARD_STYLES: Record<string, string> = {
  '6th': 'bg-sky-50/90 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/70 text-sky-950 dark:text-sky-100',
  '7th': 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-950 dark:text-emerald-100',
  '8th': 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-950 dark:text-amber-100',
  '9th': 'bg-violet-50/90 dark:bg-violet-950/40 border-violet-200 dark:border-violet-800/70 text-violet-950 dark:text-violet-100',
  '10th': 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-950 dark:text-rose-100',
  other: 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100',
};

const GRADE_PILL_STYLES: Record<string, string> = {
  '6th': 'bg-sky-100 text-sky-800 dark:bg-sky-900/70 dark:text-sky-200',
  '7th': 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200',
  '8th': 'bg-amber-100 text-amber-800 dark:bg-amber-900/70 dark:text-amber-200',
  '9th': 'bg-violet-100 text-violet-800 dark:bg-violet-900/70 dark:text-violet-200',
  '10th': 'bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-200',
  other: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
};

const COL_HEADER_STYLES: Record<ColumnGenderRule, string> = {
  male: 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200',
  female: 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200',
  any: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200',
};

export interface SeatPlanRoomMapProps {
  summaries: RoomDoorSummary[];
  entriesByRoom: Map<string, SeatPlanEntry[]>;
  roomsById: Map<string, ExamHallRoom>;
  studentGenderById: Map<string, NormalizedGender>;
  studentUidById?: Map<string, string>;
  globalColumnGenders: ColumnGenderRule[];
  settings: SchoolSettings | null;
  examTitle: string;
  searchQuery: string;
  swapMode: boolean;
  selectedSwapSeatId: string | null;
  highlightedSeatId?: string | null;
  docLang?: SeatPrintLang;
  templateConfig?: SeatPlanTemplateConfig;
  onSeatClick: (seat: SeatPlanEntry) => void;
}

export function InstitutionalPrintBanner({
  settings,
  examTitle,
  docSubtitle,
  compact = false,
  docLang = 'bn',
  templateConfig,
}: {
  settings: SchoolSettings | null;
  examTitle: string;
  docSubtitle: string;
  compact?: boolean;
  docLang?: SeatPrintLang;
  templateConfig?: SeatPlanTemplateConfig;
}) {
  const header = getSeatPlanInstitutionHeader(settings, docLang);
  const formattedExam = formatSeatPrintExam(examTitle, docLang);
  const showLogo = templateConfig?.showSchoolLogo !== false;
  const extraMeta = [templateConfig?.venueOrCenterLabel, templateConfig?.examShiftOrTimeText]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' • ');
  return (
    <div
      className={`hidden print:flex items-center justify-between gap-3 border-b-2 border-slate-900 ${
        compact ? 'pb-1.5 mb-2' : 'pb-2 mb-3'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {showLogo && settings?.schoolLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={settings.schoolLogo}
            alt="Logo"
            className={`${compact ? 'w-9 h-9' : 'w-11 h-11'} object-contain shrink-0`}
          />
        ) : null}
        <div className="min-w-0">
          <div className={`${compact ? 'text-sm' : 'text-base'} font-black text-slate-950 leading-tight`}>
            {header.schoolName}
          </div>
          <div className="text-[10px] font-semibold text-slate-600 leading-snug">
            {[header.address, header.eiinText].filter(Boolean).join(' • ')}
          </div>
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="text-xs font-black text-slate-950">{formattedExam}</div>
        <div className="text-[10px] font-bold text-emerald-900">{docSubtitle}</div>
        {extraMeta && (
          <div className="text-[9.5px] font-bold text-slate-700 mt-0.5">{extraMeta}</div>
        )}
      </div>
    </div>
  );
}

export function SeatPlanRoomMap({
  summaries,
  entriesByRoom,
  roomsById,
  studentGenderById,
  studentUidById,
  globalColumnGenders,
  settings,
  examTitle,
  searchQuery,
  swapMode,
  selectedSwapSeatId,
  highlightedSeatId = null,
  docLang = 'bn',
  templateConfig,
  onSeatClick,
}: SeatPlanRoomMapProps) {
  const labels = getSeatPlanPrintLabels(docLang);
  const header = getSeatPlanInstitutionHeader(settings, docLang);
  const posLabel = (p: 'L' | 'M' | 'R') =>
    p === 'L' ? labels.posL : p === 'M' ? labels.posM : labels.posR;
  const hallCustomFields = getCustomFieldsForSurface(templateConfig, 'hall_map');
  const showBuilding = templateConfig?.showBuildingName !== false;
  const showName = templateConfig?.showStudentName !== false;
  const showUid = templateConfig?.showStudentUid === true;
  const showGroup = templateConfig?.showGroupOrSection !== false;
  const showGender = templateConfig?.showGenderBadge !== false;
  const showPosLabel = templateConfig?.showBenchPositionLabel !== false;

  useEffect(() => {
    if (!highlightedSeatId || typeof document === 'undefined') return;
    const el = document.getElementById(`seat-card-${highlightedSeatId}`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedSeatId]);

  const normalizedQuery = toAsciiDigits(searchQuery).toLowerCase().trim();

  const matchesSearch = (entry: SeatPlanEntry): boolean => {
    if (!normalizedQuery) return false;
    const rollAscii = toAsciiDigits(entry.roll).toLowerCase();
    const nameLower = (entry.studentName || '').toLowerCase();
    return rollAscii === normalizedQuery || rollAscii.includes(normalizedQuery) || nameLower.includes(normalizedQuery);
  };

  return (
    <div className="space-y-5 print:space-y-0">
      {summaries.map((summary, roomIdx) => {
        const roomEntries = entriesByRoom.get(summary.roomId) || [];
        const roomMeta = roomsById.get(summary.roomId);
        const cols = summary.cols;
        const seatsPerBench = summary.seatsPerBench;
        const positions: Array<'L' | 'M' | 'R'> =
          seatsPerBench === 1 ? ['L'] : seatsPerBench === 2 ? ['L', 'R'] : ['L', 'M', 'R'];
        const colRules = roomMeta
          ? getRoomColumnGenders(roomMeta, globalColumnGenders)
          : summary.columnSummary.map((c) => c.rule);

        // Index seats by colIndex -> rowIndex -> position
        const seatLookup = new Map<string, SeatPlanEntry>();
        const benchNoLookup = new Map<string, number>();
        roomEntries.forEach((e) => {
          seatLookup.set(`${e.colIndex}:${e.rowIndex}:${e.seatPosition}`, e);
          benchNoLookup.set(`${e.colIndex}:${e.rowIndex}`, e.benchNo);
        });

        const isLast = roomIdx === summaries.length - 1;

        return (
          <div
            key={summary.roomId}
            className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 sm:p-5 space-y-3.5 print:shadow-none print:border-0 print:rounded-none print:p-0 ${
              isLast ? 'seat-print-last' : 'seat-print-break'
            }`}
          >
            {/* Institutional Print Banner on EVERY printed room page (uses <div>, never <header>) */}
            <InstitutionalPrintBanner
              settings={settings}
              examTitle={examTitle}
              docSubtitle={`${labels.hallMapSubtitlePrefix} ${formatSeatPrintDigits(summary.roomNo, docLang)}`}
              compact
              docLang={docLang}
              templateConfig={templateConfig}
            />

            {/* Room Top Meta Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800 print:pb-2 print:border-black">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#0B5D3B]/10 dark:bg-emerald-500/15 text-[#0B5D3B] dark:text-emerald-300 font-black text-sm flex items-center justify-center shrink-0 border border-[#0B5D3B]/20 print:w-8 print:h-8 print:text-xs print:text-black print:border-black print:bg-white">
                  {formatSeatPrintDigits(summary.roomNo, docLang)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate print:text-black">
                      {docLang === 'en'
                        ? `${labels.roomNoPrefix} ${formatSeatPrintDigits(summary.roomNo, docLang)}`
                        : summary.roomName}
                    </h3>
                    {showBuilding && summary.building && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300 print:text-black print:border print:border-black print:bg-white">
                        <Building2 className="w-3 h-3 print:hidden" /> {summary.building}
                      </span>
                    )}
                    {seatsPerBench === 3 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-[10px] font-black text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 print:text-black print:border-black print:bg-white">
                        {docLang === 'en' ? '3/Bench' : 'বেঞ্চে ৩ জন'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {summary.classRanges.map((cr) => {
                      const grp = formatSeatPrintGroup(cr.groupLabel, docLang);
                      return (
                        <span
                          key={cr.classKey}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-200 print:border print:border-black print:text-black print:bg-white"
                        >
                          <span>
                            {formatSeatPrintGrade(cr.gradeLabel, true, docLang)}
                            {grp ? ` (${grp})` : ''}:
                          </span>
                          <span className="font-black text-slate-900 dark:text-white print:text-black">
                            {labels.rollLabel} {formatSeatPrintDigits(cr.rollRangeLabel, docLang)}
                          </span>
                          <span className="text-slate-500 print:text-black">
                            ({formatSeatPrintDigits(cr.count, docLang)})
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-black">
                <span className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 print:bg-white print:text-black print:border-black">
                  {labels.boys}: {formatSeatPrintDigits(summary.boys, docLang)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800 print:bg-white print:text-black print:border-black">
                  {labels.girls}: {formatSeatPrintDigits(summary.girls, docLang)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-[#0B5D3B]/10 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-200 border border-[#0B5D3B]/20 print:bg-white print:text-black print:border-black">
                  {labels.colTotal}: {formatSeatPrintDigits(summary.totalAssigned, docLang)} / {formatSeatPrintDigits(summary.capacity, docLang)}
                </span>
              </div>
            </div>

            {(hallCustomFields.length > 0 ||
              templateConfig?.venueOrCenterLabel ||
              templateConfig?.examShiftOrTimeText) && (
              <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 print:bg-white print:border-black print:text-black">
                {templateConfig?.venueOrCenterLabel && (
                  <span>{templateConfig.venueOrCenterLabel}</span>
                )}
                {templateConfig?.examShiftOrTimeText && (
                  <span>• {templateConfig.examShiftOrTimeText}</span>
                )}
                {hallCustomFields.map((cf) => (
                  <span
                    key={cf.id}
                    className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 print:border-black"
                  >
                    {formatCustomFieldDisplay(cf)}
                  </span>
                ))}
              </div>
            )}

            {/* Blackboard / Front Desk Direction Strip */}
            <div className="flex items-center justify-center">
              <div className="w-full max-w-md py-1.5 px-4 rounded-xl bg-slate-800 dark:bg-slate-800 text-white text-center text-[11px] font-black tracking-wide shadow-2xs print:bg-white print:text-black print:border-2 print:border-black">
                {labels.blackboardLabel}
              </div>
            </div>

            {swapMode && (
              <div className="print:hidden flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold">
                <span className="flex items-center gap-1.5">
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  {selectedSwapSeatId
                    ? '১ম আসন নির্বাচিত হয়েছে — এখন ২য় আসনে ক্লিক করে অদল-বদল করুন।'
                    : 'আসন অদল-বদল মোড চালু আছে — যেকোনো দুটি আসনে ক্লিক করুন।'}
                </span>
              </div>
            )}

            {/* Physical Classroom Column Grid */}
            <div
              className="grid gap-3 print:gap-2"
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: cols }, (_, cZero) => {
                const colNum = cZero + 1;
                const colMeta = summary.columnSummary[cZero];
                const configuredRule = colRules[cZero] || colMeta?.rule || 'any';
                const actualColRule: ColumnGenderRule =
                  colMeta && colMeta.total > 0
                    ? colMeta.boys > 0 && colMeta.girls === 0
                      ? 'male'
                      : colMeta.girls > 0 && colMeta.boys === 0
                        ? 'female'
                        : 'any'
                    : configuredRule;
                const isOverflowAdjusted =
                  colMeta && colMeta.total > 0 && configuredRule !== 'any' && actualColRule !== configuredRule;
                const benchesInCol = roomMeta
                  ? getBenchesForColumn(roomMeta, cZero)
                  : summary.rows;

                // Determine running bench number fallback if column empty
                let colBenchOffset = 0;
                for (let prev = 0; prev < cZero; prev++) {
                  colBenchOffset += roomMeta
                    ? getBenchesForColumn(roomMeta, prev)
                    : summary.rows;
                }

                return (
                  <div
                    key={colNum}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-2.5 space-y-2 print:p-1.5 print:space-y-1.5 print:border-slate-400"
                  >
                    {/* Column Header Pill */}
                    <div
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-black flex items-center justify-between gap-1 print:py-1 print:text-[10px] print:bg-white print:text-black print:border-black ${
                        COL_HEADER_STYLES[actualColRule]
                      }`}
                    >
                      <span className="flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 shrink-0 print:hidden" />
                        {labels.colWord} {formatSeatPrintDigits(colNum, docLang)} ·{' '}
                        {formatSeatPrintGender(actualColRule, docLang)}
                        {isOverflowAdjusted
                          ? docLang === 'en'
                            ? ' (Adjusted)'
                            : ' (সমন্বিত)'
                          : ''}
                      </span>
                      <span className="text-[10px] font-bold opacity-85 print:opacity-100">
                        {formatSeatPrintDigits(colMeta?.total || 0, docLang)}/{formatSeatPrintDigits(colMeta?.capacity || benchesInCol * seatsPerBench, docLang)}
                      </span>
                    </div>

                    {/* Benches from Front (1) to Back (N) */}
                    <div className="space-y-2 print:space-y-1.5">
                      {Array.from({ length: benchesInCol }, (_, rZero) => {
                        const rowNum = rZero + 1;
                        const benchNo =
                          benchNoLookup.get(`${colNum}:${rowNum}`) ||
                          colBenchOffset + rowNum;

                        return (
                          <div
                            key={rowNum}
                            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 space-y-1.5 seat-avoid-break print:p-1 print:space-y-1 print:border-black"
                          >
                            <div className="flex items-center justify-between text-[10px] font-black text-slate-400 dark:text-slate-500 px-0.5 print:text-black print:text-[9px]">
                              <span>{labels.benchWord} #{formatSeatPrintDigits(benchNo, docLang)}</span>
                              <span>{labels.stepWord} {formatSeatPrintDigits(rowNum, docLang)}</span>
                            </div>

                            <div
                              className="grid gap-1.5 print:gap-1"
                              style={{
                                gridTemplateColumns: `repeat(${positions.length}, minmax(0, 1fr))`,
                              }}
                            >
                              {positions.map((pos) => {
                                const seat = seatLookup.get(`${colNum}:${rowNum}:${pos}`);
                                if (!seat) {
                                  return (
                                    <div
                                      key={pos}
                                      className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-2 py-2.5 text-center text-[10px] font-bold text-slate-400 dark:text-slate-600 print:py-1.5 print:border-black print:text-black print:bg-white"
                                    >
                                      {posLabel(pos)} · {labels.emptySeatWord}
                                    </div>
                                  );
                                }

                                const gradeKey = normalizeSeatGradeKey(seat.grade);
                                const gender =
                                  seat.gender || studentGenderById.get(seat.studentId) || 'other';
                                const uid = studentUidById?.get(seat.studentId);
                                const isMatch = matchesSearch(seat);
                                const isHighlighted = highlightedSeatId === seat.id;
                                const isSwapSelected = selectedSwapSeatId === seat.id;
                                const isMiddleThreeSeat = seatsPerBench === 3 && pos === 'M';
                                const grpPrint =
                                  showGroup && (gradeKey === '9th' || gradeKey === '10th')
                                    ? formatSeatPrintGroup(seat.group, docLang)
                                    : '';

                                return (
                                  <button
                                    key={seat.id}
                                    id={`seat-card-${seat.id}`}
                                    type="button"
                                    onClick={() => onSeatClick(seat)}
                                    className={`text-left rounded-lg border p-1.5 transition-all print:p-1 print:bg-white print:text-black print:border-black ${
                                      GRADE_CARD_STYLES[gradeKey]
                                    } ${
                                      isMiddleThreeSeat
                                        ? 'ring-1 ring-inset ring-slate-900/10 dark:ring-white/15'
                                        : ''
                                    } ${
                                      swapMode
                                        ? 'cursor-pointer hover:ring-2 hover:ring-[#0B5D3B]'
                                        : 'cursor-default'
                                    } ${
                                      isSwapSelected
                                        ? 'ring-2 ring-amber-500 scale-[1.02] shadow-md'
                                        : isHighlighted
                                        ? 'ring-3 ring-[#F4B400] bg-amber-50 dark:bg-amber-950/60 shadow-md'
                                        : isMatch
                                        ? 'ring-2 ring-[#0B5D3B] shadow-sm'
                                        : ''
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[11px] font-black leading-none print:text-[10px] print:text-black">
                                        {labels.rollLabel} {formatSeatPrintDigits(seat.roll, docLang)}
                                      </span>
                                      <span className="flex items-center gap-0.5 text-[9px] font-bold opacity-80 print:opacity-100">
                                        {isSwapSelected && (
                                          <CheckCircle2 className="w-3 h-3 text-amber-600 print:hidden" />
                                        )}
                                        {showGender && (gender === 'male' || gender === 'female') ? (
                                          <span
                                            className={`px-1 rounded ${
                                              gender === 'male'
                                                ? 'bg-sky-200/70 text-sky-900 dark:bg-sky-900/70 dark:text-sky-100'
                                                : 'bg-rose-200/70 text-rose-900 dark:bg-rose-900/70 dark:text-rose-100'
                                            } print:border print:border-black print:bg-white print:text-black`}
                                          >
                                            {formatSeatPrintGender(gender, docLang)}
                                          </span>
                                        ) : showPosLabel ? (
                                          <span className="px-1 rounded bg-slate-200/70 text-slate-800 print:border print:border-black print:bg-white print:text-black">
                                            {posLabel(pos)}
                                          </span>
                                        ) : null}
                                      </span>
                                    </div>
                                    {showName && (
                                      <div className="text-[10.5px] font-bold truncate mt-1 print:text-[9.5px] print:whitespace-normal print:leading-tight print:text-black">
                                        {seat.studentName}
                                      </div>
                                    )}
                                    {showUid && uid && (
                                      <div className="text-[8.5px] font-mono font-bold opacity-75 truncate mt-0.5 print:text-black">
                                        {labels.uidPrefix}: {formatSeatPrintDigits(uid, docLang)}
                                      </div>
                                    )}
                                    <div className="flex items-center justify-between gap-1 mt-1">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-black leading-none truncate ${
                                          GRADE_PILL_STYLES[gradeKey]
                                        } print:border print:border-black print:bg-white print:text-black`}
                                      >
                                        {formatSeatPrintGrade(seat.grade, true, docLang)}
                                        {grpPrint ? ` · ${grpPrint}` : ''}
                                      </span>
                                      {showPosLabel && (
                                        <span className="text-[8.5px] font-bold opacity-70 print:opacity-100 print:text-black">
                                          {posLabel(pos)}
                                        </span>
                                      )}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {templateConfig?.specialInstructionFooter && (
              <div className="pt-2 border-t border-dashed border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 print:text-black print:border-black">
                {templateConfig.specialInstructionFooter}
              </div>
            )}

            {/* Print-only Institutional Signatures */}
            <div className="hidden print:grid grid-cols-2 gap-8 pt-6 text-[11px] font-bold text-black">
              <div>
                <div className="w-48 border-t border-black pt-1">
                  {templateConfig?.leftSignatureTitle?.trim() || labels.convenerSign}
                </div>
              </div>
              <div className="text-right">
                <div className="w-48 ml-auto border-t border-black pt-1 text-center">
                  {templateConfig?.rightSignatureTitle?.trim() || header.principalTitle}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

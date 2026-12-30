'use client';

import React from 'react';
import { ShieldCheck } from 'lucide-react';
import type {
  ExamHallRoom,
  InvigilatorDuty,
  SeatPlanEntry,
} from '@/services/examSeatPlanService';
import type { SchoolSettings } from '@/services/settingsService';
import {
  type NormalizedGender,
  type RoomDoorSummary,
  normalizeSeatGradeKey,
  toBanglaDigits,
} from '@/lib/seatPlanUtils';
import {
  STICKER_DENSITY_SPECS,
  type SeatPrintLang,
  type StickerDensityId,
  formatSeatPrintDigits,
  formatSeatPrintExam,
  formatSeatPrintGender,
  formatSeatPrintGrade,
  formatSeatPrintGroup,
  getSeatPlanInstitutionHeader,
  getSeatPlanPrintLabels,
  paginateBenchCardsForPrint,
} from '@/lib/seatPlanPrintUtils';
import {
  type SeatPlanTemplateConfig,
  formatCustomFieldDisplay,
  getCustomFieldsForSurface,
} from '@/lib/seatPlanTemplateUtils';
import {
  type ExamHallRoomRollCall,
  groupStickersByRoomPages,
  summarizeRoomRollCall,
} from '@/lib/seatPlanRollCallUtils';
import { InstitutionalPrintBanner } from './SeatPlanRoomMap';

// ───────────────────────────────────────────────────────────────────────────
// 0. MASTER NOTICE BOARD DISPLAY PRINT (সকল কক্ষ একনজরে — প্রধান ফটক/নোটিশ বোর্ড)
// ───────────────────────────────────────────────────────────────────────────

export function MasterDisplayBoardPrintView({
  summaries,
  duties,
  settings,
  examTitle,
  docLang = 'bn',
  templateConfig,
}: {
  summaries: RoomDoorSummary[];
  duties?: InvigilatorDuty[];
  settings: SchoolSettings | null;
  examTitle: string;
  docLang?: SeatPrintLang;
  templateConfig?: SeatPlanTemplateConfig;
}) {
  const header = getSeatPlanInstitutionHeader(settings, docLang);
  const labels = getSeatPlanPrintLabels(docLang);
  const formattedExam = formatSeatPrintExam(examTitle, docLang);
  const showLogo = templateConfig?.showSchoolLogo !== false;
  const displayFields = getCustomFieldsForSurface(templateConfig, 'display_board');
  const extraMeta = [templateConfig?.venueOrCenterLabel, templateConfig?.examShiftOrTimeText]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' • ');

  const dutyByRoom = new Map<string, string>();
  (duties || []).forEach((d) => {
    if (d.roomId && d.teacherNames.length > 0 && !dutyByRoom.has(d.roomId)) {
      dutyByRoom.set(d.roomId, d.teacherNames.join(', '));
    }
  });

  const grandTotal = summaries.reduce((acc, r) => acc + r.totalAssigned, 0);
  const grandBoys = summaries.reduce((acc, r) => acc + r.boys, 0);
  const grandGirls = summaries.reduce((acc, r) => acc + r.girls, 0);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border-2 border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 print:border-0 print:rounded-none print:p-0 print:text-black">
      {/* Institutional Banner (always visible on screen & print) */}
      <div className="flex items-center justify-between gap-4 border-b-2 border-slate-900 dark:border-slate-700 pb-3 print:border-black">
        <div className="flex items-center gap-3 min-w-0">
          {showLogo && settings?.schoolLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={settings.schoolLogo}
              alt="Logo"
              className="w-12 h-12 object-contain shrink-0"
            />
          ) : null}
          <div className="min-w-0">
            <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white leading-tight print:text-black">
              {header.schoolName}
            </div>
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 print:text-black">
              {[header.address, header.eiinText].filter(Boolean).join(' • ')}
            </div>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-sm font-black text-[#0B5D3B] dark:text-emerald-400 print:text-black">
            {formattedExam}
          </div>
          <div className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300 print:text-black">
            {labels.displayBoardSubtitle}
          </div>
          {extraMeta && (
            <div className="text-[10.5px] font-bold text-slate-600 dark:text-slate-400 print:text-black mt-0.5">
              {extraMeta}
            </div>
          )}
        </div>
      </div>

      {displayFields.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 print:bg-white print:border-black print:text-black">
          {displayFields.map((cf) => (
            <span
              key={cf.id}
              className="px-2.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 print:border-black"
            >
              {formatCustomFieldDisplay(cf)}
            </span>
          ))}
        </div>
      )}

      {/* Grand Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 print:bg-white print:border-black">
          <div className="text-[10.5px] font-bold text-slate-500 print:text-black">{labels.examHallLabel}</div>
          <div className="text-base font-black text-slate-900 dark:text-white print:text-black">
            {formatSeatPrintDigits(summaries.length, docLang)}
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 print:bg-white print:border-black">
          <div className="text-[10.5px] font-bold text-slate-500 print:text-black">{labels.totalExaminees}</div>
          <div className="text-base font-black text-slate-900 dark:text-white print:text-black">
            {formatSeatPrintDigits(grandTotal, docLang)}
          </div>
        </div>
        <div className="rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 p-2.5 print:bg-white print:border-black">
          <div className="text-[10.5px] font-bold text-sky-700 dark:text-sky-300 print:text-black">{labels.boys}</div>
          <div className="text-base font-black text-sky-950 dark:text-sky-100 print:text-black">
            {formatSeatPrintDigits(grandBoys, docLang)}
          </div>
        </div>
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-2.5 print:bg-white print:border-black">
          <div className="text-[10.5px] font-bold text-rose-700 dark:text-rose-300 print:text-black">{labels.girls}</div>
          <div className="text-base font-black text-rose-950 dark:text-rose-100 print:text-black">
            {formatSeatPrintDigits(grandGirls, docLang)}
          </div>
        </div>
      </div>

      {/* Master Display Board Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs sm:text-sm border-collapse print:text-black">
          <thead>
            <tr className="bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white print:bg-slate-100 print:text-black">
              <th className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center w-20 font-black">
                {labels.roomNoCol}
              </th>
              <th className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-left w-36 font-black">
                {labels.buildingCol}
              </th>
              <th className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-left font-black">
                {labels.classRollRangeCol}
              </th>
              <th className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center w-16 font-black">
                {labels.boys}
              </th>
              <th className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center w-16 font-black">
                {labels.girls}
              </th>
              <th className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center w-16 font-black">
                {labels.colTotal}
              </th>
              {dutyByRoom.size > 0 && (
                <th className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-left w-40 font-black">
                  {labels.invigilatorCol}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {summaries.map((rm) => (
              <tr key={rm.roomId} className="seat-avoid-break">
                <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-black text-base text-[#0B5D3B] dark:text-emerald-400 print:text-black">
                  {formatSeatPrintDigits(rm.roomNo, docLang)}
                </td>
                <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black font-bold">
                  <div>{rm.building || '—'}</div>
                  <div className="text-[10.5px] font-semibold text-slate-500 print:text-black">
                    {rm.roomName}
                  </div>
                </td>
                <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black">
                  <div className="space-y-1">
                    {rm.classRanges.map((cr) => {
                      const grpText = formatSeatPrintGroup(cr.groupLabel, docLang);
                      return (
                        <div key={cr.classKey} className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-black text-slate-900 dark:text-white print:text-black">
                            {formatSeatPrintGrade(cr.gradeLabel, false, docLang)}
                            {grpText ? ` (${grpText})` : ''}:
                          </span>
                          <span className="font-black text-[#0B5D3B] dark:text-emerald-400 print:text-black">
                            {labels.rollLabel} {formatSeatPrintDigits(cr.rollRangeLabel, docLang)}
                          </span>
                          <span className="text-[11px] font-bold text-slate-500 print:text-black">
                            ({formatSeatPrintDigits(cr.count, docLang)})
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </td>
                <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                  {formatSeatPrintDigits(rm.boys, docLang)}
                </td>
                <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                  {formatSeatPrintDigits(rm.girls, docLang)}
                </td>
                <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-black">
                  {formatSeatPrintDigits(rm.totalAssigned, docLang)}
                </td>
                {dutyByRoom.size > 0 && (
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-xs font-bold">
                    {dutyByRoom.get(rm.roomId) || '—'}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {templateConfig?.specialInstructionFooter && (
        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 print:bg-white print:border-black print:text-black">
          {templateConfig.specialInstructionFooter}
        </div>
      )}

      {/* Signatures */}
      <div className="grid grid-cols-2 gap-8 pt-8 text-xs font-bold text-slate-800 dark:text-slate-300 print:text-black seat-avoid-break">
        <div>
          <div className="w-48 border-t border-slate-700 print:border-black pt-1">
            {templateConfig?.leftSignatureTitle?.trim() || labels.controllerSign}
          </div>
        </div>
        <div className="text-right">
          <div className="w-48 ml-auto border-t border-slate-700 print:border-black pt-1 text-center">
            {templateConfig?.rightSignatureTitle?.trim() || header.principalTitle}
          </div>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────────
// 1. DOOR NOTICE SHEET (কক্ষের দরজার আসন নোটিশ)
// ───────────────────────────────────────────────────────────────────────────

export function DoorNoticePrintView({
  summaries,
  settings,
  examTitle,
  cardsPerPage,
  docLang = 'bn',
  templateConfig,
}: {
  summaries: RoomDoorSummary[];
  settings: SchoolSettings | null;
  examTitle: string;
  cardsPerPage: 1 | 2;
  docLang?: SeatPrintLang;
  templateConfig?: SeatPlanTemplateConfig;
}) {
  const header = getSeatPlanInstitutionHeader(settings, docLang);
  const labels = getSeatPlanPrintLabels(docLang);
  const formattedExam = formatSeatPrintExam(examTitle, docLang);
  const showLogo = templateConfig?.showSchoolLogo !== false;
  const showBuilding = templateConfig?.showBuildingName !== false;
  const doorFields = getCustomFieldsForSurface(templateConfig, 'door_notice');
  const extraMeta = [templateConfig?.venueOrCenterLabel, templateConfig?.examShiftOrTimeText]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' • ');

  return (
    <div
      className={
        cardsPerPage === 2
          ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 print:block print:space-y-4'
          : 'space-y-6 print:space-y-0'
      }
    >
      {summaries.map((rm, idx) => {
        const isLast = idx === summaries.length - 1;
        const shouldPageBreak = !isLast && (cardsPerPage === 1 || idx % 2 === 1);

        return (
          <div
            key={rm.roomId}
            className={`bg-white dark:bg-slate-900 rounded-2xl border-2 border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 seat-avoid-break print:border-2 print:border-slate-900 print:rounded-lg print:p-5 ${
              shouldPageBreak ? 'seat-print-break' : ''
            } ${cardsPerPage === 2 ? 'print:mb-4' : ''}`}
          >
            {/* Institutional Header (uses <div>, never <header>) */}
            <div className="flex items-center justify-between gap-3 border-b-2 border-slate-900 dark:border-slate-700 pb-3">
              <div className="flex items-center gap-3 min-w-0">
                {showLogo && settings?.schoolLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={settings.schoolLogo}
                    alt="Logo"
                    className="w-11 h-11 object-contain shrink-0"
                  />
                ) : null}
                <div className="min-w-0">
                  <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white leading-tight">
                    {header.schoolName}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {[header.address, header.eiinText].filter(Boolean).join(' • ')}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-black text-[#0B5D3B] dark:text-emerald-400">
                  {formattedExam}
                </div>
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {labels.doorSubtitle}
                </div>
                {extraMeta && (
                  <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                    {extraMeta}
                  </div>
                )}
              </div>
            </div>

            {doorFields.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200">
                {doorFields.map((cf) => (
                  <span
                    key={cf.id}
                    className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    {formatCustomFieldDisplay(cf)}
                  </span>
                ))}
              </div>
            )}

            {/* Big Room Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950 rounded-xl p-4 border border-slate-200 dark:border-slate-800 print:bg-slate-50 print:border-slate-400">
              <div>
                <div className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                  {labels.examHallLabel}
                </div>
                <div className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
                  {labels.roomNoPrefix} {formatSeatPrintDigits(rm.roomNo, docLang)}
                </div>
                <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  {rm.roomName}
                  {showBuilding && rm.building ? ` • ${rm.building}` : ''}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 print:border-slate-400">
                  <div className="text-[10px] font-bold text-slate-500">{labels.totalExaminees}</div>
                  <div className="text-lg font-black text-slate-900 dark:text-white">
                    {formatSeatPrintDigits(rm.totalAssigned, docLang)}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 print:border-slate-400">
                  <div className="text-[10px] font-bold text-sky-700 dark:text-sky-300">{labels.boys}</div>
                  <div className="text-lg font-black text-sky-900 dark:text-sky-100">
                    {formatSeatPrintDigits(rm.boys, docLang)}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 print:border-slate-400">
                  <div className="text-[10px] font-bold text-rose-700 dark:text-rose-300">{labels.girls}</div>
                  <div className="text-lg font-black text-rose-900 dark:text-rose-100">
                    {formatSeatPrintDigits(rm.girls, docLang)}
                  </div>
                </div>
              </div>
            </div>

            {/* Class & Roll Range Table */}
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 print:bg-slate-100">
                  <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-left font-black">
                    {labels.colClassGroup}
                  </th>
                  <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-left font-black">
                    {labels.colRollRange}
                  </th>
                  <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-center font-black w-16">
                    {labels.boys}
                  </th>
                  <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-center font-black w-16">
                    {labels.girls}
                  </th>
                  <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-center font-black w-16">
                    {labels.colTotal}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rm.classRanges.map((cr) => {
                  const grpText = formatSeatPrintGroup(cr.groupLabel, docLang);
                  return (
                    <tr key={cr.classKey}>
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 font-black text-slate-900 dark:text-white">
                        {formatSeatPrintGrade(cr.gradeLabel, false, docLang)}
                        {grpText ? ` (${grpText})` : ''}
                      </td>
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 font-black text-[#0B5D3B] dark:text-emerald-400">
                        {formatSeatPrintDigits(cr.rollRangeLabel, docLang)}
                      </td>
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 text-center font-bold">
                        {formatSeatPrintDigits(cr.boys, docLang)}
                      </td>
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 text-center font-bold">
                        {formatSeatPrintDigits(cr.girls, docLang)}
                      </td>
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 text-center font-black">
                        {formatSeatPrintDigits(cr.count, docLang)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Column Seating Guide Strip */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-black text-slate-600 dark:text-slate-300">
                {labels.rowLayoutPrefix} ({formatSeatPrintDigits(rm.cols, docLang)} × {formatSeatPrintDigits(rm.seatsPerBench, docLang)}):
              </div>
              <div
                className="grid gap-2"
                style={{ gridTemplateColumns: `repeat(${rm.columnSummary.length}, minmax(0, 1fr))` }}
              >
                {rm.columnSummary.map((col) => {
                  const effectiveRule =
                    col.total > 0
                      ? col.boys > 0 && col.girls === 0
                        ? 'male'
                        : col.girls > 0 && col.boys === 0
                          ? 'female'
                          : 'any'
                      : col.rule;
                  return (
                    <div
                      key={col.colIndex}
                      className={`rounded-xl border px-3 py-2 text-center ${
                        effectiveRule === 'male'
                          ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
                          : effectiveRule === 'female'
                            ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                      } print:border-slate-400`}
                    >
                      <div className="text-xs font-black">
                        {labels.colWord} {formatSeatPrintDigits(col.colIndex, docLang)} —{' '}
                        {formatSeatPrintGender(effectiveRule, docLang)}
                      </div>
                      <div className="text-[11px] font-bold opacity-80">
                        {formatSeatPrintDigits(col.benches, docLang)} {labels.benchWord} •{' '}
                        {formatSeatPrintDigits(col.total, docLang)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {templateConfig?.specialInstructionFooter && (
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200">
                {templateConfig.specialInstructionFooter}
              </div>
            )}

            {/* Signature Line */}
            <div className="grid grid-cols-2 gap-6 pt-5 text-xs font-bold text-slate-700 dark:text-slate-300">
              <div>
                <div className="w-40 border-t border-slate-400 dark:border-slate-600 pt-1">
                  {templateConfig?.leftSignatureTitle?.trim() || labels.controllerSign}
                </div>
              </div>
              <div className="text-right">
                <div className="w-44 ml-auto border-t border-slate-400 dark:border-slate-600 pt-1 text-center">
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

// ───────────────────────────────────────────────────────────────────────────
// 2. BENCH / DESK STICKERS (3-TIER A4 DENSITY: 12 LARGE | 18 MEDIUM | 21 SMALL)
// ───────────────────────────────────────────────────────────────────────────

export function BenchStickersPrintView({
  summaries,
  entriesByRoom,
  studentGenderById,
  studentUidById,
  settings,
  examTitle,
  stickerMode,
  columnsPerRow,
  stickerDensity = 'medium_18',
  separateRoomPages = true,
  highContrastPrint = true,
  docLang = 'bn',
  templateConfig,
}: {
  summaries: RoomDoorSummary[];
  entriesByRoom: Map<string, SeatPlanEntry[]>;
  studentGenderById: Map<string, NormalizedGender>;
  studentUidById?: Map<string, string>;
  settings: SchoolSettings | null;
  examTitle: string;
  stickerMode: 'per_bench' | 'per_seat';
  columnsPerRow: 2 | 3;
  stickerDensity?: StickerDensityId;
  separateRoomPages?: boolean;
  highContrastPrint?: boolean;
  docLang?: SeatPrintLang;
  templateConfig?: SeatPlanTemplateConfig;
}) {
  const header = getSeatPlanInstitutionHeader(settings, docLang);
  const labels = getSeatPlanPrintLabels(docLang);
  const formattedExam = formatSeatPrintExam(examTitle, docLang);
  const densitySpec = STICKER_DENSITY_SPECS[stickerDensity] || STICKER_DENSITY_SPECS.medium_18;
  const isCompactSmall = stickerDensity === 'small_21';
  const isLarge = stickerDensity === 'large_12';
  const monoClass = highContrastPrint ? 'print:text-black print:border-black' : '';
  const stickerFields = getCustomFieldsForSurface(templateConfig, 'sticker');
  const showName = templateConfig?.showStudentName !== false;
  const showUid = templateConfig?.showStudentUid !== false;
  const showGroup = templateConfig?.showGroupOrSection !== false;
  const showGender = templateConfig?.showGenderBadge !== false;
  const showPosLabel = templateConfig?.showBenchPositionLabel !== false;
  const posWord = (p: 'L' | 'M' | 'R') =>
    p === 'L' ? labels.posL : p === 'M' ? labels.posM : labels.posR;

  const gridColsClass =
    columnsPerRow === 2
      ? 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3';

  if (stickerMode === 'per_seat') {
    const pages = groupStickersByRoomPages(
      summaries,
      entriesByRoom,
      stickerDensity,
      separateRoomPages
    );

    return (
      <div className="space-y-6 print:space-y-0">
        {pages.map((page, pIdx) => {
          const isLast = pIdx === pages.length - 1;
          const roomLabel = page.roomNo
            ? ` • ${labels.roomNoPrefix} ${formatSeatPrintDigits(page.roomNo, docLang)}`
            : '';
          return (
            <div
              key={page.pageKey}
              className={`space-y-2.5 ${isLast ? 'seat-print-last' : 'seat-print-break'}`}
            >
              <InstitutionalPrintBanner
                settings={settings}
                examTitle={examTitle}
                docSubtitle={`${labels.seatStickerSubtitle}${roomLabel} (${docLang === 'en' ? densitySpec.labelEn : densitySpec.labelBn})`}
                compact
                docLang={docLang}
                templateConfig={templateConfig}
              />
              <div className={`grid ${gridColsClass} gap-2.5 print:gap-2`}>
                {page.items.map((s) => {
                  const g = s.gender || studentGenderById.get(s.studentId) || 'other';
                  const gradeKey = normalizeSeatGradeKey(s.grade);
                  const uid = studentUidById?.get(s.studentId);
                  const grpText =
                    showGroup && (gradeKey === '9th' || gradeKey === '10th')
                      ? formatSeatPrintGroup(s.group, docLang)
                      : '';
                  return (
                    <div
                      key={s.id}
                      style={{ minHeight: `${densitySpec.printMinHeightMm}mm` }}
                      className={`relative bg-white dark:bg-slate-900 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl flex flex-col justify-between seat-avoid-break ${monoClass} ${
                        isCompactSmall ? 'p-2' : isLarge ? 'p-3.5' : 'p-2.5'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="hidden print:inline absolute -top-2 right-2 bg-white px-0.5 text-[9px] text-black"
                      >
                        ✂
                      </span>
                      <div className="flex items-center justify-between gap-1.5 border-b border-slate-200 dark:border-slate-800 print:border-black pb-1">
                        <span className="text-[9.5px] font-black text-slate-700 dark:text-slate-300 print:text-black truncate">
                          {header.schoolName}
                        </span>
                        <span className="text-[9.5px] font-black text-[#0B5D3B] dark:text-emerald-400 print:text-black shrink-0">
                          {labels.roomNoPrefix} {formatSeatPrintDigits(s.roomNo, docLang)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 my-1">
                        <div>
                          <div className="text-[9px] font-bold text-slate-500 print:text-black">
                            {labels.colWord} {formatSeatPrintDigits(s.colIndex, docLang)} • {labels.benchWord} #{formatSeatPrintDigits(s.benchNo, docLang)}
                            {showPosLabel ? ` (${posWord(s.seatPosition)})` : ''}
                          </div>
                          <div
                            className={`${
                              isLarge ? 'text-xl' : isCompactSmall ? 'text-sm' : 'text-base'
                            } font-black text-slate-900 dark:text-white print:text-black leading-tight`}
                          >
                            {labels.rollLabel}: {formatSeatPrintDigits(s.roll, docLang)}
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[9.5px] font-black text-slate-800 dark:text-slate-200 print:bg-white print:text-black print:border print:border-black">
                            {formatSeatPrintGrade(s.grade, true, docLang)}
                            {grpText ? ` (${grpText})` : ''}
                          </span>
                          {(showGender || (showUid && uid)) && (
                            <div className="text-[9px] font-bold text-slate-500 print:text-black mt-0.5">
                              {[
                                showGender ? formatSeatPrintGender(g, docLang) : '',
                                showUid && uid
                                  ? `${labels.uidPrefix}: ${formatSeatPrintDigits(uid, docLang)}`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' • ')}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="space-y-0.5">
                        {showName && (
                          <div className={`${isCompactSmall ? 'text-[10.5px]' : 'text-xs'} font-black text-slate-900 dark:text-slate-100 print:text-black truncate`}>
                            {s.studentName}
                          </div>
                        )}
                        {stickerFields.length > 0 && (
                          <div className="text-[8.5px] font-bold text-slate-600 dark:text-slate-300 print:text-black truncate">
                            {stickerFields.map((cf) => formatCustomFieldDisplay(cf, '______')).join(' • ')}
                          </div>
                        )}
                        {!isCompactSmall && (
                          <div className="text-[8.5px] font-semibold text-slate-500 print:text-black truncate">
                            {formattedExam}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // Per-Bench Stickers (L + M + R or L + R combined on one cut-out card)
  const hasThreeSeatBenches = summaries.some((rm) => rm.seatsPerBench === 3);
  const benchGridColsClass =
    hasThreeSeatBenches || columnsPerRow === 2
      ? 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3';

  const benchPages: Array<{
    pageKey: string;
    roomNo?: string;
    items: Array<{ key: string; benchNo: number; seatsPerBench: 1 | 2 | 3; seats: SeatPlanEntry[] }>;
  }> = [];

  if (separateRoomPages) {
    summaries.forEach((rm) => {
      const roomEntries = entriesByRoom.get(rm.roomId) || [];
      const benchesMap = new Map<number, SeatPlanEntry[]>();
      roomEntries.forEach((e) => {
        if (!benchesMap.has(e.benchNo)) benchesMap.set(e.benchNo, []);
        benchesMap.get(e.benchNo)!.push(e);
      });
      const cards = Array.from(benchesMap.entries()).map(([benchNo, seats]) => ({
        key: `${rm.roomId}-${benchNo}`,
        benchNo,
        seatsPerBench: rm.seatsPerBench,
        seats,
      }));
      const paginated = paginateBenchCardsForPrint(
        cards,
        hasThreeSeatBenches ? 3 : rm.seatsPerBench
      );
      paginated.pages.forEach((chunk, idx) => {
        benchPages.push({
          pageKey: `${rm.roomId}-p${idx + 1}`,
          roomNo: rm.roomNo,
          items: chunk,
        });
      });
    });
  } else {
    const allCards: Array<{
      key: string;
      benchNo: number;
      seatsPerBench: 1 | 2 | 3;
      seats: SeatPlanEntry[];
    }> = [];
    summaries.forEach((rm) => {
      const roomEntries = entriesByRoom.get(rm.roomId) || [];
      const benchesMap = new Map<number, SeatPlanEntry[]>();
      roomEntries.forEach((e) => {
        if (!benchesMap.has(e.benchNo)) benchesMap.set(e.benchNo, []);
        benchesMap.get(e.benchNo)!.push(e);
      });
      benchesMap.forEach((seats, benchNo) => {
        allCards.push({
          key: `${rm.roomId}-${benchNo}`,
          benchNo,
          seatsPerBench: rm.seatsPerBench,
          seats,
        });
      });
    });
    const paginated = paginateBenchCardsForPrint(allCards, hasThreeSeatBenches ? 3 : 2);
    paginated.pages.forEach((chunk, idx) => {
      benchPages.push({
        pageKey: `combined-bench-p${idx + 1}`,
        items: chunk,
      });
    });
  }

  return (
    <div className="space-y-6 print:space-y-0">
      {benchPages.map((page, pIdx) => {
        const isLast = pIdx === benchPages.length - 1;
        const roomLabel = page.roomNo
          ? ` • ${labels.roomNoPrefix} ${formatSeatPrintDigits(page.roomNo, docLang)}`
          : '';
        return (
          <div
            key={page.pageKey}
            className={`space-y-2.5 ${isLast ? 'seat-print-last' : 'seat-print-break'}`}
          >
            <InstitutionalPrintBanner
              settings={settings}
              examTitle={examTitle}
              docSubtitle={`${labels.benchStickerSubtitle}${roomLabel}`}
              compact
              docLang={docLang}
              templateConfig={templateConfig}
            />
            <div className={`grid ${benchGridColsClass} gap-2.5 print:gap-2`}>
              {page.items.map(({ key, benchNo, seatsPerBench, seats }) => {
                const first = seats[0];
                const isThreeColStrip = seatsPerBench === 3 || seats.length === 3;
                const seatByPos = new Map(seats.map((s) => [s.seatPosition, s]));
                return (
                  <div
                    key={key}
                    style={{ minHeight: `${densitySpec.printMinHeightMm}mm` }}
                    className={`relative bg-white dark:bg-slate-900 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl flex flex-col justify-between gap-1.5 seat-avoid-break ${monoClass} ${
                      isCompactSmall ? 'p-2' : isLarge ? 'p-3.5' : 'p-2.5'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="hidden print:inline absolute -top-2 right-2 bg-white px-0.5 text-[9px] text-black"
                    >
                      ✂
                    </span>
                    <div className="flex items-center justify-between gap-1.5 border-b border-slate-200 dark:border-slate-800 print:border-black pb-1">
                      <span className="text-[10.5px] font-black text-[#0B5D3B] dark:text-emerald-400 print:text-black">
                        {labels.roomNoPrefix} {formatSeatPrintDigits(first?.roomNo, docLang)} •{' '}
                        {labels.colWord} {formatSeatPrintDigits(first?.colIndex, docLang)} •{' '}
                        {labels.benchWord} #{formatSeatPrintDigits(benchNo, docLang)}
                      </span>
                      <span className="text-[9px] font-bold text-slate-500 print:text-black truncate max-w-[120px]">
                        {formattedExam}
                      </span>
                    </div>

                    {isThreeColStrip ? (
                      <div className="grid grid-cols-3 gap-1.5 flex-1 items-stretch">
                        {(['L', 'M', 'R'] as const).map((pos) => {
                          const s = seatByPos.get(pos);
                          if (!s) {
                            return (
                              <div
                                key={pos}
                                className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-1.5 text-center flex flex-col justify-center text-[9.5px] font-bold text-slate-400 print:border-black print:text-black"
                              >
                                {posWord(pos)} • {labels.emptySeatWord}
                              </div>
                            );
                          }
                          const g = s.gender || studentGenderById.get(s.studentId) || 'other';
                          return (
                            <div
                              key={s.id}
                              className={`rounded-lg border p-1.5 text-center flex flex-col justify-between ${
                                pos === 'M'
                                  ? 'bg-indigo-50/50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800'
                                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200/80 dark:border-slate-800'
                              } print:bg-white print:border-black`}
                            >
                              {showPosLabel && (
                                <div className="text-[8.5px] font-black uppercase text-slate-500 print:text-black">
                                  {posWord(pos)}
                                </div>
                              )}
                              <div className="text-xs font-black text-slate-900 dark:text-white print:text-black">
                                {labels.rollLabel} {formatSeatPrintDigits(s.roll, docLang)}
                              </div>
                              <div className="text-[9.5px] font-extrabold text-[#0B5D3B] dark:text-emerald-300 print:text-black">
                                {formatSeatPrintGrade(s.grade, true, docLang)}
                                {showGender ? ` · ${formatSeatPrintGender(g, docLang)}` : ''}
                              </div>
                              {showName && (
                                <div className="text-[9.5px] font-bold text-slate-700 dark:text-slate-200 print:text-black truncate">
                                  {s.studentName}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-1 flex-1 flex flex-col justify-center">
                        {seats.map((s) => {
                          const g = s.gender || studentGenderById.get(s.studentId) || 'other';
                          return (
                            <div
                              key={s.id}
                              className={`flex items-center justify-between gap-1.5 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200/80 dark:border-slate-800 print:bg-white print:border-black ${
                                isCompactSmall ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-xs'
                              }`}
                            >
                              <div className="min-w-0">
                                <span className="font-black text-slate-900 dark:text-white print:text-black">
                                  {showPosLabel ? `[${posWord(s.seatPosition)}] ` : ''}
                                  {labels.rollLabel} {formatSeatPrintDigits(s.roll, docLang)}
                                </span>
                                <span className="ml-1 text-[9.5px] font-bold text-slate-600 dark:text-slate-300 print:text-black">
                                  ({formatSeatPrintGrade(s.grade, true, docLang)}
                                  {showGender ? ` · ${formatSeatPrintGender(g, docLang)}` : ''})
                                </span>
                              </div>
                              {showName && (
                                <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 print:text-black truncate max-w-[110px]">
                                  {s.studentName}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {stickerFields.length > 0 && (
                      <div className="pt-1 border-t border-dashed border-slate-200 dark:border-slate-800 print:border-black text-[8.5px] font-bold text-slate-600 dark:text-slate-300 print:text-black truncate">
                        {stickerFields.map((cf) => formatCustomFieldDisplay(cf, '______')).join(' • ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────────
// 3. ATTENDANCE TOP SHEET (কক্ষভিত্তিক হাজিরা ও উত্তরপত্র টপশিট)
// ───────────────────────────────────────────────────────────────────────────

export function AttendanceTopSheetPrintView({
  summaries,
  entriesByRoom,
  studentGenderById,
  rollCallByRoomId,
  printMode = 'blank',
  rollDate,
  rollShift,
  settings,
  examTitle,
  docLang = 'bn',
  templateConfig,
}: {
  summaries: RoomDoorSummary[];
  entriesByRoom: Map<string, SeatPlanEntry[]>;
  studentGenderById: Map<string, NormalizedGender>;
  rollCallByRoomId?: Map<string, ExamHallRoomRollCall>;
  printMode?: 'blank' | 'filled';
  rollDate?: string;
  rollShift?: 'Morning' | 'Afternoon';
  settings: SchoolSettings | null;
  examTitle: string;
  docLang?: SeatPrintLang;
  templateConfig?: SeatPlanTemplateConfig;
}) {
  const labels = getSeatPlanPrintLabels(docLang);
  const isFilled = printMode === 'filled';
  const topSheetFields = getCustomFieldsForSurface(templateConfig, 'top_sheet');

  return (
    <div className="space-y-6 print:space-y-0">
      {summaries.map((rm, idx) => {
        const roomEntries = entriesByRoom.get(rm.roomId) || [];
        const rollCall = rollCallByRoomId?.get(rm.roomId) || null;
        const rollStats = isFilled ? summarizeRoomRollCall(roomEntries, rollCall) : null;
        const isLast = idx === summaries.length - 1;
        const shiftLabel =
          (rollCall?.shift || rollShift) === 'Afternoon'
            ? labels.shiftAfternoon
            : labels.shiftMorning;

        return (
          <div
            key={rm.roomId}
            className={`bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3 print:border-0 print:rounded-none print:p-0 print:text-black ${
              isLast ? 'seat-print-last' : 'seat-print-break'
            }`}
          >
            <InstitutionalPrintBanner
              settings={settings}
              examTitle={examTitle}
              docSubtitle={`${labels.topSheetSubtitlePrefix} ${formatSeatPrintDigits(rm.roomNo, docLang)}`}
              compact
              docLang={docLang}
              templateConfig={templateConfig}
            />

            {topSheetFields.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 print:bg-white print:border-black print:text-black">
                {topSheetFields.map((cf) => (
                  <span key={cf.id} className="mr-3">
                    {formatCustomFieldDisplay(cf)}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800 print:border-black">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white print:text-black">
                  {rm.roomName} ({labels.roomNoPrefix} {formatSeatPrintDigits(rm.roomNo, docLang)})
                </h3>
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 print:text-black">
                  {isFilled && (rollCall?.date || rollDate)
                    ? `${formatSeatPrintDigits(rollCall?.date || rollDate, docLang)} • ${shiftLabel}${
                        rollCall?.subjectName ? ` • ${rollCall.subjectName}` : ''
                      }${rollCall?.invigilatorName ? ` • ${labels.invigilatorCol}: ${rollCall.invigilatorName}` : ''}`
                    : labels.dateSubjectShiftLine}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-black">
                <span className="px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200 print:bg-white print:text-black print:border print:border-black">
                  {labels.boys}: {formatSeatPrintDigits(rm.boys, docLang)}
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 print:bg-white print:text-black print:border print:border-black">
                  {labels.girls}: {formatSeatPrintDigits(rm.girls, docLang)}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 print:bg-white print:text-black print:border print:border-black">
                  {labels.colTotal}: {formatSeatPrintDigits(rm.totalAssigned, docLang)}
                </span>
              </div>
            </div>

            <table className="w-full text-xs border-collapse print:text-black">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 print:bg-slate-100 print:text-black">
                  <th className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black w-10 text-center">
                    {labels.colSl}
                  </th>
                  <th className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black w-24 text-center">
                    {labels.colColBench}
                  </th>
                  <th className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black w-16 text-center">
                    {labels.rollLabel}
                  </th>
                  <th className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black text-left">
                    {labels.colName}
                  </th>
                  <th className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black w-28 text-center">
                    {labels.colClassGroup}
                  </th>
                  <th className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black w-14 text-center">
                    {labels.colGender}
                  </th>
                  {isFilled && (
                    <th className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black w-20 text-center">
                      {labels.statusCol}
                    </th>
                  )}
                  <th className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black w-28 text-center">
                    {labels.colScriptSerial}
                  </th>
                  <th className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black w-28 text-center">
                    {labels.colSignature}
                  </th>
                </tr>
              </thead>
              <tbody>
                {roomEntries.map((s, rowIdx) => {
                  const g = s.gender || studentGenderById.get(s.studentId) || 'other';
                  const grpText = formatSeatPrintGroup(s.group, docLang);
                  const rec = isFilled ? rollCall?.entries?.[s.studentId] : undefined;
                  const statusLabel =
                    rec?.status === 'present'
                      ? `${labels.presentLabel} ✓`
                      : rec?.status === 'absent'
                        ? `${labels.absentLabel} (A)`
                        : rec?.status === 'expelled'
                          ? `${labels.expelledLabel} (E)`
                          : '—';
                  return (
                    <tr key={s.id} className="seat-avoid-break">
                      <td className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-semibold">
                        {formatSeatPrintDigits(rowIdx + 1, docLang)}
                      </td>
                      <td className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                        {labels.colWord}-{formatSeatPrintDigits(s.colIndex, docLang)} · {labels.benchWord}-{formatSeatPrintDigits(s.benchNo, docLang)} ({s.seatPosition})
                      </td>
                      <td className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-black">
                        {formatSeatPrintDigits(s.roll, docLang)}
                      </td>
                      <td className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black font-bold">
                        {s.studentName}
                      </td>
                      <td className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black text-center">
                        {formatSeatPrintGrade(s.grade, false, docLang)}
                        {grpText ? ` (${grpText})` : ''}
                      </td>
                      <td className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                        {formatSeatPrintGender(g, docLang)}
                      </td>
                      {isFilled && (
                        <td className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-black">
                          {statusLabel}
                        </td>
                      )}
                      <td className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-mono font-bold">
                        {isFilled ? rec?.scriptSerial || '' : ''}
                      </td>
                      <td className="p-1.5 border border-slate-300 dark:border-slate-700 print:border-black" />
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {isFilled && rollStats && rollStats.absentRolls.length > 0 && (
              <div className="p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 print:border-black text-xs font-bold print:text-black seat-avoid-break">
                {labels.absentRollListLabel} ({formatSeatPrintDigits(rollStats.absentRolls.length, docLang)}):{' '}
                <span className="font-mono font-black">
                  {rollStats.absentRolls.map((r) => formatSeatPrintDigits(r, docLang)).join(', ')}
                </span>
              </div>
            )}

            {templateConfig?.specialInstructionFooter && (
              <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 print:text-black seat-avoid-break">
                {templateConfig.specialInstructionFooter}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 text-xs font-bold text-slate-700 dark:text-slate-300 print:text-black seat-avoid-break">
              <div>
                {labels.totalExaminees}: {formatSeatPrintDigits(rm.totalAssigned, docLang)}
              </div>
              <div>
                {isFilled && rollStats
                  ? `${labels.presentLabel}: ${formatSeatPrintDigits(rollStats.present, docLang)}`
                  : labels.presentBlank}
              </div>
              <div>
                {isFilled && rollStats
                  ? `${labels.absentLabel}: ${formatSeatPrintDigits(rollStats.absent, docLang)}`
                  : labels.absentBlank}
              </div>
              <div className="text-right">{labels.invigilatorSign}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────────
// 4. INVIGILATOR DUTY ROSTER (ছুটি-সম্মত পরিদর্শক ডিউটি রোস্টার)
// ───────────────────────────────────────────────────────────────────────────

export function InvigilatorDutyPrintView({
  duties,
  rooms,
  summariesByRoomId,
  settings,
  examTitle,
  dutyDate,
  setDutyDate,
  dutyShift,
  setDutyShift,
  teachersPerRoom,
  setTeachersPerRoom,
  onAutoAssign,
  docLang = 'bn',
}: {
  duties: InvigilatorDuty[];
  rooms: ExamHallRoom[];
  summariesByRoomId: Map<string, RoomDoorSummary>;
  settings: SchoolSettings | null;
  examTitle: string;
  dutyDate: string;
  setDutyDate: (v: string) => void;
  dutyShift: 'Morning' | 'Afternoon';
  setDutyShift: (v: 'Morning' | 'Afternoon') => void;
  teachersPerRoom: number;
  setTeachersPerRoom: (v: number) => void;
  onAutoAssign: () => void;
  docLang?: SeatPrintLang;
}) {
  const header = getSeatPlanInstitutionHeader(settings, docLang);
  const labels = getSeatPlanPrintLabels(docLang);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4 print:border-0 print:rounded-none print:p-0">
      <InstitutionalPrintBanner
        settings={settings}
        examTitle={examTitle}
        docSubtitle={labels.dutySubtitle}
        docLang={docLang}
      />

      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800 print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-black text-slate-500 mb-1">পরীক্ষার তারিখ</label>
            <input
              type="date"
              value={dutyDate}
              onChange={(e) => setDutyDate(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-black text-slate-500 mb-1">শিফট</label>
            <select
              value={dutyShift}
              onChange={(e) => setDutyShift(e.target.value as 'Morning' | 'Afternoon')}
              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
            >
              <option value="Morning">সকাল</option>
              <option value="Afternoon">বিকাল</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-black text-slate-500 mb-1">প্রতি কক্ষে পরিদর্শক</label>
            <select
              value={teachersPerRoom}
              onChange={(e) => setTeachersPerRoom(Number(e.target.value))}
              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
            >
              <option value={1}>১ জন</option>
              <option value={2}>২ জন</option>
              <option value={3}>৩ জন</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={onAutoAssign}
          className="px-4 py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer transition"
        >
          <ShieldCheck className="w-4 h-4" /> ছুটি-সম্মত ডিউটি বণ্টন করুন ({toBanglaDigits(rooms.length)} কক্ষ)
        </button>
      </div>

      {duties.length === 0 ? (
        <div className="p-10 text-center text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
          এখনো কোনো পরিদর্শক ডিউটি রোস্টার তৈরি করা হয়নি। উপরের বাটনে ক্লিক করলে অনুমোদিত ছুটিতে থাকা শিক্ষকদের বাদ দিয়ে স্বয়ংক্রিয়ভাবে ডিউটি বণ্টন হবে।
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 print:bg-slate-100">
                <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-center w-10">
                  {labels.colSl}
                </th>
                <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-left">
                  {labels.colDateShift}
                </th>
                <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-left">
                  {labels.colExamRoom}
                </th>
                <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-center">
                  {labels.colExaminees}
                </th>
                <th className="p-2.5 border border-slate-300 dark:border-slate-700 text-left">
                  {labels.colInvigilators}
                </th>
                <th className="p-2.5 border border-slate-300 dark:border-slate-700 w-36 text-center">
                  {labels.colSignature}
                </th>
              </tr>
            </thead>
            <tbody>
              {duties.map((d, idx) => {
                const roomSum = summariesByRoomId.get(d.roomId);
                return (
                  <tr key={d.id} className="seat-avoid-break">
                    <td className="p-2.5 border border-slate-300 dark:border-slate-700 text-center font-bold">
                      {formatSeatPrintDigits(idx + 1, docLang)}
                    </td>
                    <td className="p-2.5 border border-slate-300 dark:border-slate-700 font-bold">
                      {formatSeatPrintDigits(d.date, docLang)} (
                      {d.shift === 'Morning' ? labels.shiftMorning : labels.shiftAfternoon})
                    </td>
                    <td className="p-2.5 border border-slate-300 dark:border-slate-700 font-black">
                      {d.roomName} ({labels.roomNoPrefix} {formatSeatPrintDigits(d.roomNo, docLang)})
                    </td>
                    <td className="p-2.5 border border-slate-300 dark:border-slate-700 text-center font-bold">
                      {roomSum
                        ? `${formatSeatPrintDigits(roomSum.totalAssigned, docLang)} (${labels.boys}: ${formatSeatPrintDigits(roomSum.boys, docLang)}, ${labels.girls}: ${formatSeatPrintDigits(roomSum.girls, docLang)})`
                        : '—'}
                    </td>
                    <td className="p-2.5 border border-slate-300 dark:border-slate-700 font-black text-[#0B5D3B] dark:text-emerald-300">
                      {d.teacherNames.join(', ')}
                    </td>
                    <td className="p-2.5 border border-slate-300 dark:border-slate-700" />
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="hidden print:grid grid-cols-2 gap-8 pt-10 text-xs font-bold text-slate-800 seat-avoid-break">
            <div>
              <div className="w-44 border-t border-slate-700 pt-1">{labels.controllerSign}</div>
            </div>
            <div className="text-right">
              <div className="w-48 ml-auto border-t border-slate-700 pt-1 text-center">
                {header.principalTitle}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

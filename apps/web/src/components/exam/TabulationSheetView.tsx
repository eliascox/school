'use client';

import React from 'react';
import Link from 'next/link';
import { Eye, Upload, UserCheck, UserX } from 'lucide-react';
import type { SchoolSettings } from '@/services/settingsService';
import { formatAdmitExamTitle } from '@/lib/admitCardStudioUtils';
import { RANK_GRADE_BN_MAP, RANK_GRADE_EN_MAP, getRankGroupEn } from '@/lib/rankResultUtils';
import {
  type TabulationColumnOptions,
  type TabulationDocLang,
  type TabulationGradeId,
  type TabulationGroupBn,
  type TabulationHeaderTone,
  type TabulationRow,
  type TabulationSubColKey,
  type TabulationSubjectSpec,
  type TabulationSummaryStats,
  filterVisibleTabulationSubjects,
  formatMeritCell,
  formatTabulationDigits,
  formatTabulationResultCell,
  formatTabulationSubColCell,
  formatTabulationSubjectName,
  getSubjectHeaderTone,
  getTabulationDocLabels,
  getTabulationInstitutionHeader,
  isOptionalSubjectSpec,
  resolveSubjectSubColumns,
} from '@/lib/tabulationStudioUtils';

export interface TabulationSheetViewProps {
  rows: TabulationRow[];
  subjects: TabulationSubjectSpec[];
  summary: TabulationSummaryStats;
  settings: SchoolSettings | null;
  selectedExam: string;
  selectedGrade: TabulationGradeId;
  selectedSection: string;
  selectedGroup: TabulationGroupBn;
  docLang: TabulationDocLang;
  columns: TabulationColumnOptions;
  zoomPercent: number;
  hideHeader?: boolean;
  onEnableSamplePreview: () => void;
}

function getHeaderToneClasses(tone: TabulationHeaderTone): string {
  switch (tone) {
    case 'bangla':
      return 'bg-purple-100/85 text-purple-950';
    case 'english':
      return 'bg-sky-100/85 text-sky-950';
    case 'optional':
      return 'bg-amber-100/80 text-amber-950';
    default:
      return 'bg-slate-100 text-slate-900';
  }
}

function getSubColLabel(sc: TabulationSubColKey, labels: ReturnType<typeof getTabulationDocLabels>): string {
  switch (sc) {
    case 'cq':
      return labels.colCq;
    case 'mcq':
      return labels.colMcq;
    case 'practical':
      return labels.colPractical;
    case 'ca':
      return labels.colCa;
    default:
      return labels.colSubTotal;
  }
}

export function TabulationSheetView({
  rows,
  subjects,
  summary,
  settings,
  selectedExam,
  selectedGrade,
  selectedSection,
  selectedGroup,
  docLang,
  columns,
  zoomPercent,
  hideHeader = false,
  onEnableSamplePreview,
}: TabulationSheetViewProps) {
  const header = getTabulationInstitutionHeader(settings, docLang);
  const labels = getTabulationDocLabels(docLang);
  const formattedExam = formatAdmitExamTitle(selectedExam, docLang);
  const visibleSubjects = filterVisibleTabulationSubjects(subjects, columns, rows);
  const subjectSpecsWithCols = visibleSubjects.map((sub) => ({
    sub,
    subCols: resolveSubjectSubColumns(sub, columns),
    tone: getSubjectHeaderTone(sub),
    isOpt: isOptionalSubjectSpec(sub),
  }));

  const isClass9or10 = selectedGrade === '9th' || selectedGrade === '10th';
  const gradeLabel = docLang === 'en' ? RANK_GRADE_EN_MAP[selectedGrade] : RANK_GRADE_BN_MAP[selectedGrade];
  const scopeLabel = isClass9or10
    ? docLang === 'en'
      ? getRankGroupEn(selectedGroup)
      : selectedGroup
    : selectedSection;

  const dateText =
    docLang === 'bn'
      ? new Date().toLocaleDateString('bn-BD')
      : new Date().toLocaleDateString('en-GB');

  const density = columns.textDensity || (columns.compactRows ? 'compact' : 'normal');
  const tableTextClass =
    density === 'large'
      ? 'text-[11.5px]'
      : density === 'normal'
        ? 'text-[10.5px]'
        : 'text-[9.5px]';
  const cellPadClass =
    density === 'large'
      ? 'px-1.5 py-1.5'
      : density === 'normal'
        ? 'px-1 py-1'
        : 'px-1 py-[3px]';
  const headPadClass =
    density === 'large'
      ? 'px-1.5 py-1.5'
      : density === 'normal'
        ? 'px-1 py-1'
        : 'px-0.5 py-1';

  const totalSubjectSubCols = subjectSpecsWithCols.reduce((acc, s) => acc + s.subCols.length, 0);
  const effectiveFontScale = columns.fitMode === 'fit-page' ? zoomPercent : columns.fitMode === '100' ? 100 : zoomPercent;

  return (
    <div className="bg-white text-slate-950 p-3 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs print:shadow-none print:p-0 print:border-0 print:rounded-none overflow-x-auto">
      <div
        className="tabulation-zoom-wrapper space-y-3 print:space-y-2"
        style={{
          fontSize: `${effectiveFontScale}%`,
        }}
      >
        {/* OFFICIAL BOARD-STYLE CENTERED HEADER (<div>, NEVER <header>) */}
        <div className="pb-1">
          {!hideHeader && (
            <div className="flex items-center justify-between gap-3">
              <div className="w-12 h-12 shrink-0 flex items-center justify-center">
                {settings?.schoolLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={settings.schoolLogo}
                    alt="School Logo"
                    className="w-11 h-11 object-contain"
                  />
                ) : null}
              </div>
              <div className="text-center flex-1 min-w-0">
                <div className="text-lg sm:text-xl font-black text-slate-950 tracking-tight leading-tight uppercase">
                  {header.schoolName}
                </div>
                {(header.address || header.metaLine) && (
                  <div className="text-[10.5px] font-semibold text-slate-600 mt-0.5">
                    {[header.address, header.metaLine].filter(Boolean).join(' • ')}
                  </div>
                )}
                <div className="mt-1.5 flex items-center justify-center">
                  <span className="inline-block px-4 py-0.5 border border-slate-700 bg-white text-slate-950 font-black text-[11px] rounded-md tracking-wider uppercase shadow-2xs">
                    {labels.sheetTitle}
                  </span>
                </div>
                <div className="text-[11px] font-extrabold text-slate-800 mt-1 tracking-wide">
                  {formattedExam}
                </div>
              </div>
              <div className="w-12 shrink-0" />
            </div>
          )}

          {/* COMPACT SUMMARY METADATA BAR (Matches reference board bar) */}
          <div className="mt-2.5 px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-md flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[10.5px] text-slate-800">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span>
                <span className="font-semibold text-slate-600">{labels.metaClass}:</span>{' '}
                <strong className="font-black text-slate-950">{gradeLabel}</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                <span className="font-semibold text-slate-600">
                  {isClass9or10 ? labels.metaGroup : labels.metaSection}:
                </span>{' '}
                <strong className="font-black text-slate-950">{scopeLabel}</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                <span className="font-semibold text-slate-600">{labels.metaStudents}:</span>{' '}
                <strong className="font-black font-mono text-slate-950">
                  {formatTabulationDigits(summary.total, docLang)}
                </strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                <span className="font-semibold text-slate-600">{labels.summaryPassed}:</span>{' '}
                <strong className="font-black font-mono text-emerald-700">
                  {formatTabulationDigits(summary.passed, docLang)}
                </strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                <span className="font-semibold text-slate-600">{labels.summaryFailed}:</span>{' '}
                <strong className="font-black font-mono text-rose-700">
                  {formatTabulationDigits(summary.failed, docLang)}
                </strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                <span className="font-semibold text-slate-600">{labels.summaryPassRate}:</span>{' '}
                <strong className="font-black font-mono text-slate-950">
                  {formatTabulationDigits(summary.passRate.toFixed(1), docLang)}%
                </strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                <span className="font-semibold text-slate-600">{labels.summaryAPlus}:</span>{' '}
                <strong className="font-black font-mono text-indigo-700">
                  {formatTabulationDigits(summary.aPlus, docLang)}
                </strong>
              </span>
            </div>

            <div className="font-semibold text-slate-700 shrink-0">
              <span>{labels.printDateLabel}: </span>
              <strong className="font-mono font-black text-slate-950">{dateText}</strong>
            </div>
          </div>
        </div>

        {/* MASTER 2-TIER TABULATION MATRIX TABLE */}
        {rows.length === 0 ? (
          <div className="p-10 text-center space-y-3 border border-dashed border-slate-300 rounded-2xl print:hidden">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center">
              <UserX size={24} />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-black text-slate-900">
                {docLang === 'en'
                  ? 'No students found in this class or group'
                  : 'এই শ্রেণি বা বিভাগে কোনো শিক্ষার্থী পাওয়া যায়নি'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                বাম পাশ থেকে অন্য শ্রেণি/বিভাগ নির্বাচন করুন অথবা নতুন CQ/MCQ ফেল-হাইলাইটসহ টেবুলেশন শিট দেখতে নমুনা প্রিভিউ চালু করুন।
              </p>
            </div>
            <div className="pt-1 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={onEnableSamplePreview}
                className="px-4 py-2 bg-[#0B5D3B] hover:bg-[#094a2f] text-white rounded-xl text-xs font-black transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eye size={14} /> নমুনা টেবুলেশন দেখুন
              </button>
              <Link
                href="/dashboard/students/bulk-import"
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5"
              >
                <Upload size={14} /> বাল্ক আপলোড
              </Link>
              <Link
                href="/dashboard/students"
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5"
              >
                <UserCheck size={14} /> শিক্ষার্থী তালিকা
              </Link>
            </div>
          </div>
        ) : (
          <>
            <table
              className={`tabulation-print-table w-full text-left ${tableTextClass} border-collapse border border-slate-600 forced-color-adjust-none`}
            >
              <thead className="sticky top-0 z-10 print:static">
                {/* TIER 1: Roll, Name, Paired/Tinted Subject Groups, Totals */}
                <tr className="border-b border-slate-500 font-black">
                  <th
                    rowSpan={2}
                    className={`${headPadClass} text-center bg-slate-100 text-slate-900 border-r border-slate-500 w-9 align-middle`}
                  >
                    {labels.colRoll}
                  </th>
                  <th
                    rowSpan={2}
                    className={`${headPadClass} pl-1.5 pr-2.5 text-left bg-slate-100 text-slate-900 border-r border-slate-500 w-px whitespace-nowrap align-middle`}
                  >
                    {labels.colName}
                  </th>

                  {subjectSpecsWithCols.map(({ sub, subCols, tone, isOpt }) => (
                    <th
                      key={sub.code}
                      colSpan={subCols.length}
                      className={`${headPadClass} text-center border-r border-slate-500 align-middle leading-tight ${getHeaderToneClasses(tone)}`}
                    >
                      <div className="font-extrabold">
                        {formatTabulationSubjectName(sub.name, docLang, sub.code)}
                      </div>
                      <div className="text-[8px] opacity-75 font-mono font-bold mt-0.5">
                        {formatTabulationDigits(sub.code, docLang)}
                        {isOpt ? ` (${labels.optionalTag})` : ''}
                      </div>
                    </th>
                  ))}

                  <th
                    rowSpan={2}
                    className={`${headPadClass} text-center bg-slate-100 text-slate-900 border-r border-slate-500 w-12 align-middle leading-tight`}
                  >
                    {labels.colTotal}
                  </th>
                  {columns.show4thSubject && (
                    <th
                      rowSpan={2}
                      className={`${headPadClass} text-center bg-slate-100 text-slate-800 border-r border-slate-500 w-12 align-middle leading-tight`}
                    >
                      {labels.colGpaNo4th}
                    </th>
                  )}
                  <th
                    rowSpan={2}
                    className={`${headPadClass} text-center bg-slate-100 text-slate-950 border-r border-slate-500 w-11 align-middle`}
                  >
                    {labels.colGpa}
                  </th>
                  <th
                    rowSpan={2}
                    className={`${headPadClass} text-center bg-slate-100 text-slate-950 border-r border-slate-500 w-11 align-middle`}
                  >
                    {labels.colGrade}
                  </th>
                  <th
                    rowSpan={2}
                    className={`${headPadClass} text-center bg-slate-100 text-slate-950 border-r border-slate-500 w-16 align-middle`}
                  >
                    {labels.colStatus}
                  </th>
                  {columns.showMerit && (
                    <th
                      rowSpan={2}
                      className={`${headPadClass} text-center bg-slate-100 text-slate-950 w-11 align-middle`}
                    >
                      {labels.colMerit}
                    </th>
                  )}
                </tr>

                {/* TIER 2: Subject Sub-Columns (CQ | MCQ | Pr | Tot) */}
                <tr className="border-b-2 border-slate-600 text-[8.5px]">
                  {subjectSpecsWithCols.map(({ sub, subCols, tone }) =>
                    subCols.map((sc, sIdx) => {
                      const isLastInSub = sIdx === subCols.length - 1;
                      return (
                        <th
                          key={`${sub.code}-${sc}`}
                          className={`px-0.5 py-0.5 text-center ${getHeaderToneClasses(tone)} ${
                            isLastInSub
                              ? 'border-r border-slate-500 font-black'
                              : 'border-r border-slate-300 font-semibold text-slate-700'
                          }`}
                        >
                          {getSubColLabel(sc, labels)}
                        </th>
                      );
                    }),
                  )}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-300 font-medium">
                {rows.map((st, rowIdx) => (
                  <tr
                    key={st.id}
                    className={`${
                      rowIdx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'
                    } hover:bg-blue-50/30 transition-colors`}
                  >
                    <td
                      className={`${cellPadClass} text-center font-bold font-mono text-slate-900 border-r border-slate-500`}
                    >
                      {formatTabulationDigits(st.roll, docLang)}
                    </td>
                    <td
                      className={`${cellPadClass} pl-1.5 pr-2.5 font-bold border-r border-slate-500 text-slate-950 w-px whitespace-nowrap`}
                    >
                      {docLang === 'en' ? st.nameEn || st.name : st.name}
                    </td>

                    {subjectSpecsWithCols.map(({ sub, subCols, isOpt: specOpt }) => {
                      const mark = st.subjectMarksMap[sub.code];
                      const isOpt = Boolean(mark?.isOptional || specOpt);

                      return subCols.map((sc, sIdx) => {
                        const isLastInSub = sIdx === subCols.length - 1;
                        const borderClass = isLastInSub
                          ? 'border-r border-slate-500'
                          : 'border-r border-slate-200';

                        if (!mark) {
                          return (
                            <td
                              key={`${st.id}-${sub.code}-${sc}`}
                              className={`${cellPadClass} text-center font-mono text-slate-400 ${borderClass}`}
                            >
                              —
                            </td>
                          );
                        }

                        const formattedCell = formatTabulationSubColCell(mark, sc, docLang);

                        const isFailCell =
                          sc === 'cq'
                            ? Boolean(mark.cqFailed || mark.cqStatus === 'M' || mark.cqStatus === 'A')
                            : sc === 'mcq'
                              ? Boolean(mark.mcqFailed || mark.mcqStatus === 'M' || mark.mcqStatus === 'A')
                              : sc === 'practical'
                                ? Boolean(mark.practicalFailed || mark.practicalStatus === 'M' || mark.practicalStatus === 'A')
                                : sc === 'ca'
                                  ? Boolean(mark.caFailed || mark.caStatus === 'M' || mark.caStatus === 'A')
                                  : Boolean(mark.totalFailed || mark.hasMissing);

                        // Component-level fail & special status ('A' / 'M') highlight:
                        const cellColorClass =
                          formattedCell.specialStatus === 'M'
                            ? 'bg-rose-200/95 text-rose-950 font-black ring-1 ring-inset ring-rose-500/60'
                            : formattedCell.specialStatus === 'A'
                              ? 'bg-amber-100/90 text-amber-900 font-black'
                              : isFailCell
                                ? isOpt
                                  ? 'bg-amber-100/90 text-amber-800 font-bold underline decoration-amber-500/60 decoration-dotted'
                                  : sc === 'tot'
                                    ? 'bg-rose-100 text-rose-800 font-black'
                                    : 'bg-rose-100/85 text-rose-700 font-bold'
                                : sc === 'tot'
                                  ? 'text-slate-950 font-extrabold'
                                  : 'text-slate-700';

                        return (
                          <td
                            key={`${st.id}-${sub.code}-${sc}`}
                            className={`${cellPadClass} text-center font-mono tabular-nums ${borderClass} ${cellColorClass}`}
                            title={
                              formattedCell.specialStatus === 'M'
                                ? `${formatTabulationSubjectName(sub.name, docLang, sub.code)}: খাতা মিসিং (M)`
                                : formattedCell.specialStatus === 'A'
                                  ? `${formatTabulationSubjectName(sub.name, docLang, sub.code)}: অনুপস্থিত (Absent - A)`
                                  : isFailCell && mark.failedComponents?.length
                                    ? `${formatTabulationSubjectName(sub.name, docLang, sub.code)}: ${mark.failedComponents.join(', ')}`
                                    : undefined
                            }
                          >
                            <div>{formattedCell.text}</div>
                            {sc === 'tot' && columns.showGradePoint && (
                              <div className="text-[7.5px] leading-none text-slate-500 font-semibold mt-0.5">
                                {mark.grade} ({formatTabulationDigits(mark.point.toFixed(1), docLang)})
                              </div>
                            )}
                          </td>
                        );
                      });
                    })}

                    <td
                      className={`${cellPadClass} text-center font-mono font-black text-slate-950 border-r border-slate-500 tabular-nums`}
                    >
                      {formatTabulationDigits(st.totalObtained, docLang)}
                    </td>

                    {columns.show4thSubject && (
                      <td
                        className={`${cellPadClass} text-center font-mono font-bold text-slate-700 bg-slate-50/70 border-r border-slate-500 tabular-nums`}
                      >
                        {formatTabulationDigits(
                          st.hasFailed ? '0.00' : st.gpaWithout4th.toFixed(2),
                          docLang,
                        )}
                      </td>
                    )}

                    <td
                      className={`${cellPadClass} text-center font-mono font-black text-slate-950 border-r border-slate-500 tabular-nums`}
                    >
                      {formatTabulationDigits(
                        st.hasFailed ? '0.00' : st.finalGPA.toFixed(2),
                        docLang,
                      )}
                    </td>

                    <td
                      className={`${cellPadClass} text-center font-black border-r border-slate-500 ${
                        st.hasFailed ? 'text-rose-700' : 'text-slate-950'
                      }`}
                    >
                      {st.overallGrade}
                    </td>

                    <td
                      className={`${cellPadClass} text-center font-black border-r border-slate-500 whitespace-nowrap ${
                        st.hasFailed ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatTabulationResultCell(st, docLang)}
                    </td>

                    {columns.showMerit && (
                      <td
                        className={`${cellPadClass} text-center font-black font-mono whitespace-nowrap ${
                          st.hasFailed && st.meritPosition !== null
                            ? 'text-amber-900 print:text-slate-950'
                            : 'text-slate-950'
                        }`}
                        title={
                          st.hasFailed && st.meritPosition !== null
                            ? docLang === 'en'
                              ? st.meritTier === 'special_approved'
                                ? 'Specially Approved Rank'
                                : `Consideration Rank (${st.failedCount} failed)`
                              : st.meritTier === 'special_approved'
                                ? 'বিশেষ অনুমোদিত মেধাক্রম'
                                : `বিবেচনাধীন মেধাক্রম (${formatTabulationDigits(st.failedCount, docLang)} বিষয় ফেল)`
                            : undefined
                        }
                      >
                        {formatMeritCell(st.meritPosition, docLang)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>

              <tfoot className="bg-slate-100 font-black text-[9.5px] text-slate-950 border-t-2 border-slate-600">
                <tr>
                  <td colSpan={2} className="px-2 py-1.5 border-r border-slate-500 text-center">
                    {labels.summaryTitle}
                  </td>
                  <td
                    colSpan={Math.max(1, totalSubjectSubCols)}
                    className="px-2 py-1.5 border-r border-slate-500 text-center font-bold"
                  >
                    <span className="inline-block mr-2 px-1.5 py-[1px] rounded bg-white border border-slate-400 text-[9px] font-black text-slate-950 whitespace-nowrap">
                      {labels.metaClass}: {gradeLabel} ({isClass9or10 ? scopeLabel : `${labels.metaSection}: ${scopeLabel}`})
                    </span>
                    <span className="text-slate-400 mr-2">|</span>
                    <span className="font-mono">
                      {labels.summaryExaminees}: {formatTabulationDigits(summary.total, docLang)}
                    </span>{' '}
                    |{' '}
                    <span className="text-emerald-800 font-mono">
                      {labels.summaryPassed}: {formatTabulationDigits(summary.passed, docLang)}
                    </span>{' '}
                    |{' '}
                    <span className="text-rose-700 font-mono">
                      {labels.summaryFailed}: {formatTabulationDigits(summary.failed, docLang)}
                    </span>{' '}
                    |{' '}
                    <span className="font-mono">
                      {labels.summaryAPlus}: {formatTabulationDigits(summary.aPlus, docLang)}
                    </span>
                  </td>
                  <td className="px-1.5 py-1.5 text-center border-r border-slate-500 font-mono">
                    {labels.summaryAvg}:{' '}
                    {formatTabulationDigits(summary.avgMarks.toFixed(0), docLang)}
                  </td>
                  {columns.show4thSubject && (
                    <td className="px-1.5 py-1.5 text-center border-r border-slate-500 font-mono">
                      —
                    </td>
                  )}
                  <td className="px-1.5 py-1.5 text-center border-r border-slate-500 font-mono">
                    {formatTabulationDigits(summary.avgGpa.toFixed(2), docLang)}
                  </td>
                  <td
                    colSpan={columns.showMerit ? 3 : 2}
                    className="px-2 py-1.5 text-center font-black text-emerald-800"
                  >
                    {labels.summaryPassRate}:{' '}
                    {formatTabulationDigits(summary.passRate.toFixed(1), docLang)}%
                  </td>
                </tr>
              </tfoot>
            </table>

            {/* COMPACT COLOR LEGEND FOOTNOTE (Clear for both Screen & Color Print) */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-slate-600 pt-0.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-3 h-3 rounded-xs bg-rose-100 border border-rose-300" />
                  <span>
                    {docLang === 'en'
                      ? 'Red cell = Failed component (CQ / MCQ / Practical) or Failed Subject'
                      : 'লাল ঘর = CQ / MCQ / ব্যবহারিক বা বিষয়ে অকৃতকার্য'}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-3 h-3 rounded-xs bg-amber-100 border border-amber-300" />
                  <span>
                    {docLang === 'en'
                      ? 'Amber cell = Optional (4th) subject fail / A = Absent'
                      : 'হলুদ/কমলা ঘর = ৪র্থ বিষয়ে ফেল বা A (অনুপস্থিত)'}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block px-1 rounded-xs bg-rose-200 border border-rose-400 text-[8px] font-black text-rose-950 leading-tight">
                    M
                  </span>
                  <span>
                    {docLang === 'en'
                      ? 'M = Missing Script (blocks online publication)'
                      : 'M = খাতার নম্বর মিসিং (সমাধান ছাড়া ফল প্রকাশ বন্ধ)'}
                  </span>
                </span>
              </div>
              <div className="text-[9.5px] font-bold text-slate-800">
                {labels.metaClass}: {gradeLabel} •{' '}
                {isClass9or10 ? `${labels.metaGroup}: ${scopeLabel}` : `${labels.metaSection}: ${scopeLabel}`}{' '}
                • {formattedExam}
              </div>
            </div>
          </>
        )}

        {/* ATOMIC OFFICIAL 3-COLUMN SIGNATURE FOOTER */}
        {rows.length > 0 && (
          <div className="tabulation-signature-block pt-10 flex justify-between items-end text-center text-xs font-bold text-slate-950">
            <div>
              <div className="w-40 border-b border-slate-950 mx-auto" />
              <p className="mt-1.5">{labels.sigPreparedBy}</p>
            </div>
            <div>
              <div className="w-40 border-b border-slate-950 mx-auto" />
              <p className="mt-1.5">{labels.sigController}</p>
            </div>
            <div>
              <div className="w-44 border-b border-slate-950 mx-auto" />
              <p className="mt-1.5 font-black">{header.principalTitle}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

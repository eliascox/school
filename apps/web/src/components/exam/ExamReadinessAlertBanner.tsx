'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  Edit3,
  FileSpreadsheet,
  X,
} from 'lucide-react';
import {
  type ExamReadinessAuditReport,
  buildBulkEntryDeepLink,
} from '@/lib/examReadinessAudit';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';

export interface ExamReadinessAlertBannerProps {
  report: ExamReadinessAuditReport;
  /** Optional whole-exam report so per-class views also surface if OTHER classes still have 'M' blocking exam-wide publish. */
  extraSchoolReport?: ExamReadinessAuditReport;
  onDismiss?: () => void;
}

export function ExamReadinessAlertBanner({
  report,
  extraSchoolReport,
  onDismiss,
}: ExamReadinessAlertBannerProps) {
  const otherClassMissingStudents = React.useMemo(() => {
    if (!extraSchoolReport?.hasMissing) return [];
    const currentIds = new Set(report.missingStudents.map((s) => `${s.grade}_${s.branch}_${s.roll}`));
    return extraSchoolReport.missingStudents.filter(
      (s) => !currentIds.has(`${s.grade}_${s.branch}_${s.roll}`),
    );
  }, [report.missingStudents, extraSchoolReport]);

  const otherClassMissingBySubject = React.useMemo(() => {
    if (!extraSchoolReport?.hasMissing) return [];
    const currentKeys = new Set(report.missingBySubject.map((g) => g.key));
    return extraSchoolReport.missingBySubject.filter((g) => !currentKeys.has(g.key));
  }, [report.missingBySubject, extraSchoolReport]);

  const hasAnyMissing = report.hasMissing || otherClassMissingStudents.length > 0;
  const hasAnyAbsent = report.hasAbsent;

  if (!hasAnyMissing && !hasAnyAbsent) {
    return null;
  }

  const primaryBulkHref =
    report.missingBySubject[0]?.bulkEntryHref ||
    otherClassMissingBySubject[0]?.bulkEntryHref ||
    report.absentBySubject[0]?.bulkEntryHref ||
    (report.absentStudents[0]
      ? buildBulkEntryDeepLink({
          examTitle: report.examTitle,
          grade: report.absentStudents[0].grade,
          branch: report.absentStudents[0].branch,
        })
      : '/dashboard/exam/bulk-entry');

  return (
    <div
      id="exam-readiness-alert-banner"
      role="alert"
      className="space-y-2.5 print:hidden"
    >
      {/* ─── 1. CRITICAL BLOCKER: MISSING SCRIPT ('M') ─── */}
      {hasAnyMissing && (
        <div className="rounded-2xl border-2 border-rose-300 dark:border-rose-800 bg-rose-50/95 dark:bg-rose-950/50 p-3.5 sm:p-4 shadow-2xs space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                <AlertOctagon className="w-4 h-4" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xs sm:text-[13px] font-black text-rose-950 dark:text-rose-100">
                    খাতার নম্বর মিসিং (M) সতর্কবার্তা — ফলাফল প্রকাশ বন্ধ রয়েছে
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold">
                    মিসিং: {toBanglaDigits(report.missingStudentCount + otherClassMissingStudents.length)} জন
                  </span>
                </div>

                {report.hasMissing && (
                  <p className="text-xs font-bold text-rose-900 dark:text-rose-200 leading-relaxed">
                    রোল{' '}
                    <strong className="underline decoration-rose-400">
                      {report.missingStudents.map((s) => (report.isScoped ? s.rollBn : `${s.scopeLabelBn} রোল ${s.rollBn}`)).join(', ')}
                    </strong>{' '}
                    — এর খাতার নম্বর মিসিং (<strong className="font-mono">M</strong>) দেখাচ্ছে।{' '}
                    <span className="font-black">
                      &ldquo;M&rdquo; থাকলে কোনো অবস্থাতেই ফলাফল প্রকাশ করা যাবে না — M-এর ঘরে ০ অথবা প্রাপ্ত অন্য কোনো ডিজিট বসাতে হবে।
                    </span>
                  </p>
                )}

                {!report.hasMissing && otherClassMissingStudents.length > 0 && (
                  <p className="text-xs font-bold text-rose-900 dark:text-rose-200 leading-relaxed">
                    বর্তমান শ্রেণিতে কোনো মিসিং নেই, তবে একই পরীক্ষার অন্য শ্রেণিতে ({otherClassMissingStudents
                      .slice(0, 5)
                      .map((s) => `${s.scopeLabelBn} রোল ${s.rollBn}`)
                      .join(', ')}) খাতার নম্বর মিসিং (<strong className="font-mono">M</strong>) থাকায় অনলাইন ফলাফল প্রকাশ লক করা আছে। M-এর ঘরে ০ বা প্রাপ্ত ডিজিট বসালেই প্রকাশ চালু হবে।
                  </p>
                )}
              </div>
            </div>

            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                className="p-1 rounded-lg text-rose-600 hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-900/50 cursor-pointer shrink-0"
                aria-label="সতর্কবার্তা বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Per-Roll Missing Breakdown Pills */}
          <div className="flex flex-wrap items-center gap-1.5 pl-0 sm:pl-10">
            {[...report.missingStudents, ...otherClassMissingStudents].slice(0, 12).map((st) => (
              <span
                key={`mis-${st.grade}-${st.branch}-${st.roll}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-[11px] font-bold text-rose-950 dark:text-rose-200"
              >
                <span className="font-black text-rose-700 dark:text-rose-300">
                  {report.isScoped && report.missingStudents.includes(st)
                    ? `রোল ${st.rollBn}`
                    : `${st.scopeLabelBn} · রোল ${st.rollBn}`}
                  :
                </span>
                <span>{st.subjects.map((sub) => sub.labelBn).join(', ')}</span>
              </span>
            ))}
          </div>

          {/* Direct 1-Click Jump Links to Replace 'M' with 0 or Digits */}
          <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-10 pt-0.5">
            {[...report.missingBySubject, ...otherClassMissingBySubject].slice(0, 4).map((grp) => (
              <Link
                key={`fix-${grp.key}`}
                href={grp.markEntryHref}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold shadow-2xs transition"
              >
                <Edit3 className="w-3 h-3" />
                <span>
                  {!report.isScoped || !report.missingBySubject.includes(grp)
                    ? `${grp.scopeLabelBn} · ${grp.subjectName}`
                    : grp.subjectName}{' '}
                  সংশোধন করুন (রোল {grp.rollsBn.slice(0, 4).join(', ')})
                </span>
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            ))}

            <Link
              href={primaryBulkHref}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-rose-100 dark:hover:bg-slate-800 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-700 text-[11px] font-extrabold transition"
            >
              <FileSpreadsheet className="w-3 h-3" />
              <span>বাল্ক শিট থেকে ০/নম্বর বসান</span>
            </Link>
          </div>
        </div>
      )}

      {/* ─── 2. INFORMATIONAL READINESS WARNING: ABSENT ('A') ─── */}
      {hasAnyAbsent && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 shadow-2xs space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-3.5 h-3.5" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xs font-black text-amber-950 dark:text-amber-100">
                    পরীক্ষায় অনুপস্থিত (Absent - A) সতর্কবার্তা
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-amber-200/80 dark:bg-amber-900/70 text-amber-950 dark:text-amber-200 text-[10px] font-extrabold">
                    অনুপস্থিত: {toBanglaDigits(report.absentStudentCount)} জন
                  </span>
                </div>
                <p className="text-[11.5px] font-bold text-amber-900 dark:text-amber-200 leading-relaxed">
                  রোল{' '}
                  <strong>
                    {report.absentStudents
                      .map((s) => (report.isScoped ? s.rollBn : `${s.scopeLabelBn} রোল ${s.rollBn}`))
                      .join(', ')}
                  </strong>{' '}
                  — এই বিষয়গুলোতে অনুপস্থিত (<strong className="font-mono">Absent - A</strong>) রয়েছে (যাচাই শেষে ফলাফল প্রকাশ করা যাবে):
                </p>
              </div>
            </div>

            {!hasAnyMissing && onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                className="p-1 rounded-lg text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/50 cursor-pointer shrink-0"
                aria-label="সতর্কবার্তা বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pl-0 sm:pl-9">
            {report.absentStudents.slice(0, 12).map((st) => (
              <span
                key={`abs-${st.grade}-${st.branch}-${st.roll}`}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300/90 dark:border-amber-800 text-[11px] font-semibold text-amber-950 dark:text-amber-200"
              >
                <span className="font-black text-amber-800 dark:text-amber-300">
                  {report.isScoped ? `রোল ${st.rollBn}` : `${st.scopeLabelBn} · রোল ${st.rollBn}`}:
                </span>
                <span>{st.subjects.map((sub) => sub.labelBn).join(', ')}</span>
              </span>
            ))}
            {report.absentStudents.length > 12 && (
              <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 px-1.5">
                + আরও {toBanglaDigits(report.absentStudents.length - 12)} জন
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

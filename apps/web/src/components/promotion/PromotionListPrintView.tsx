'use client';

import React, { useMemo, useState } from 'react';
import { Printer, X, Filter } from 'lucide-react';
import type { Student } from '@/services/studentService';
import {
  settingsService,
  getEnglishAddress,
  getEnglishPrincipalNameFromSettings,
  getEnglishPrincipalTitleFromSettings,
  getEnglishSchoolName,
} from '@/services/settingsService';
import { languageService } from '@/services/languageService';
import { toBanglaDigits, normalizeRollDigits } from '@/lib/resultPortalUtils';
import { formatAdmitExamTitle } from '@/lib/admitCardStudioUtils';
import {
  PROMOTION_TYPE_LABELS_BN,
  normalizeGroupForMatch,
  type PromotionType,
} from '@/lib/promotionUtils';

interface PromotionListPrintViewProps {
  isOpen: boolean;
  onClose: () => void;
  targetGradeKey: string;
  targetGradeLabelBn: string;
  fromGradeLabelBn: string;
  targetSession: string;
  sourceSession: string;
  examTitle: string;
  promotedStudents: Student[];
}

function parseRollNum(roll?: string): number {
  const digits = normalizeRollDigits(String(roll || '')).replace(/\D/g, '');
  const n = parseInt(digits, 10);
  return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
}

function formatPrevGradeShortBn(grade?: string): string {
  const raw = String(grade || '').toLowerCase();
  if (raw.includes('10') || raw.includes('১০')) return '১০ম';
  if (raw.includes('9') || raw.includes('৯')) return '৯ম';
  if (raw.includes('8') || raw.includes('৮')) return '৮ম';
  if (raw.includes('7') || raw.includes('৭')) return '৭ম';
  if (raw.includes('6') || raw.includes('৬')) return '৬ষ্ঠ';
  return grade || '—';
}

export function PromotionListPrintView({
  isOpen,
  onClose,
  targetGradeKey,
  targetGradeLabelBn,
  fromGradeLabelBn,
  targetSession,
  sourceSession,
  examTitle,
  promotedStudents,
}: PromotionListPrintViewProps) {
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [appLang, setAppLang] = useState<'bn' | 'en'>(() => languageService.getLanguage());
  React.useEffect(() => languageService.subscribe((next) => setAppLang(next)), []);
  const isEn = appLang === 'en';
  const fmt = (val: string | number) =>
    isEn ? normalizeRollDigits(String(val)) : toBanglaDigits(val);
  const isUpper = targetGradeKey === '9th' || targetGradeKey === '10th';

  const settings = useMemo(() => {
    if (!isOpen) return null;
    try {
      return settingsService.getSettings();
    } catch {
      return null;
    }
  }, [isOpen]);

  const availableScopes = useMemo(() => {
    const set = new Set<string>();
    for (const st of promotedStudents) {
      if (isUpper) {
        set.add(normalizeGroupForMatch(st.group));
      } else {
        set.add(String(st.section || st.branch || 'A').trim().toUpperCase());
      }
    }
    return Array.from(set).sort();
  }, [promotedStudents, isUpper]);

  const filteredRoster = useMemo(() => {
    const list = promotedStudents.filter((st) => {
      if (scopeFilter === 'all') return true;
      if (isUpper) {
        return normalizeGroupForMatch(st.group) === scopeFilter;
      }
      return String(st.section || st.branch || 'A').trim().toUpperCase() === scopeFilter;
    });

    return [...list].sort((a, b) => {
      if (isUpper) {
        const gA = normalizeGroupForMatch(a.group);
        const gB = normalizeGroupForMatch(b.group);
        if (gA !== gB) return gA.localeCompare(gB, 'bn');
      } else {
        const sA = String(a.section || a.branch || 'A').trim().toUpperCase();
        const sB = String(b.section || b.branch || 'A').trim().toUpperCase();
        if (sA !== sB) return sA.localeCompare(sB);
      }
      return parseRollNum(a.roll) - parseRollNum(b.roll);
    });
  }, [promotedStudents, scopeFilter, isUpper]);

  const summary = useMemo(() => {
    let regular = 0;
    let special = 0;
    let application = 0;
    for (const st of filteredRoster) {
      if (st.promotionType === 'special_consideration') special++;
      else if (st.promotionType === 'application') application++;
      else regular++;
    }
    return {
      total: filteredRoster.length,
      regular,
      special,
      application,
    };
  }, [filteredRoster]);

  if (!isOpen) return null;

  const schoolName = isEn
    ? getEnglishSchoolName(settings, 'Baraitali High School')
    : settings?.schoolName?.trim() || 'বরইতলী উচ্চ বিদ্যালয়';
  const schoolAddress = isEn
    ? getEnglishAddress(settings, "Baraitali, Chakaria, Cox's Bazar")
    : settings?.address?.trim() || '';
  const schoolEiin = settings?.eiin?.trim() || '';
  const schoolLogo = settings?.schoolLogo?.trim() || '';
  const principalName = isEn
    ? getEnglishPrincipalNameFromSettings(settings, '')
    : settings?.principalName?.trim() || '';
  const principalTitle = isEn
    ? getEnglishPrincipalTitleFromSettings(settings, 'Headmaster')
    : settings?.principalTitle?.trim() || 'প্রধান শিক্ষক';
  const classTeacherTitle = isEn ? 'Class Teacher' : settings?.classTeacherTitle?.trim() || 'শ্রেণি শিক্ষক';
  const todayBn = isEn
    ? new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : new Date().toLocaleDateString('bn-BD', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      });
  const displayExam = formatAdmitExamTitle(examTitle, appLang);
  const gradeShortEn: Record<string, string> = {
    '6th': 'Class Six',
    '7th': 'Class Seven',
    '8th': 'Class Eight',
    '9th': 'Class Nine',
    '10th': 'Class Ten',
  };
  const targetGradeDisplay = isEn ? gradeShortEn[targetGradeKey] || targetGradeKey : targetGradeLabelBn;

  const scopeSubtitle =
    scopeFilter === 'all'
      ? isUpper
        ? 'সকল বিভাগ'
        : 'সকল শাখা'
      : isUpper
        ? `বিভাগ: ${scopeFilter}`
        : `শাখা: ${scopeFilter}`;

  return (
    <div
      className="print-modal-active fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 flex flex-col items-center"
      role="dialog"
      aria-modal="true"
      aria-label="প্রমোশন ও নতুন রোল তালিকা প্রিন্ট প্রিভিউ"
      onClick={onClose}
    >
      {/* Screen-only Action Toolbar */}
      <div
        className="print:hidden w-full max-w-[210mm] mb-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-2.5 shadow-lg flex flex-wrap items-center justify-between gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
            অফিশিয়াল প্রমোশন তালিকা ({targetGradeLabelBn} · {targetSession})
          </span>

          {availableScopes.length > 1 && (
            <div className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
              <Filter size={12} className="text-slate-500" />
              <select
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value)}
                aria-label="শাখা বা বিভাগ ফিল্টার"
                className="bg-transparent font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
              >
                <option value="all">{isUpper ? 'সকল বিভাগ' : 'সকল শাখা'}</option>
                {availableScopes.map((sc) => (
                  <option key={sc} value={sc}>
                    {isUpper ? sc : `শাখা ${sc}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            disabled={filteredRoster.length === 0}
            className="h-8.5 px-4 rounded-xl bg-[#0B5D3B] hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Printer size={14} />
            <span>A4 প্রিন্ট / PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <X size={14} />
            <span>বন্ধ</span>
          </button>
        </div>
      </div>

      {/* A4 Printable Sheet */}
      <div
        className="w-full max-w-[210mm] bg-white text-black rounded-xl print:rounded-none shadow-2xl print:shadow-none p-6 sm:p-8 print:p-0 border border-slate-200 print:border-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Institutional Header */}
        <header className="border-b-2 border-black pb-3 mb-3 flex items-center justify-between gap-4">
          <div className="w-16 shrink-0 flex items-center justify-start">
            {schoolLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={schoolLogo}
                alt={schoolName}
                className="w-14 h-14 object-contain"
              />
            ) : null}
          </div>

          <div className="flex-1 text-center">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-black leading-snug">
              {schoolName}
            </h1>
            {(schoolAddress || schoolEiin) && (
              <p className="text-xs font-semibold text-black mt-0.5">
                {schoolAddress}
                {schoolAddress && schoolEiin ? ' · ' : ''}
                {schoolEiin ? `EIIN: ${fmt(schoolEiin)}` : ''}
              </p>
            )}
            <div className="mt-2 inline-block px-4 py-1 rounded-full border border-black text-xs sm:text-[13px] font-extrabold text-black">
              {isEn
                ? `Class Promotion & New Roll Roster — Session ${fmt(targetSession)}`
                : `${toBanglaDigits(targetSession)} শিক্ষাবর্ষের শ্রেণি উন্নয়ন (প্রমোশন) ও নতুন রোল তালিকা`}
            </div>
          </div>

          <div className="w-16 shrink-0 text-right text-[10.5px] font-bold text-black bn-numeral-crisp">
            <div>{isEn ? 'Date:' : 'তারিখ:'}</div>
            <div>{todayBn}</div>
          </div>
        </header>

        {/* Sub-header Metadata Strip */}
        <div className="mb-3 px-3 py-2 rounded-lg border border-slate-400 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-bold text-black bn-numeral-crisp">
          <div>
            {isEn ? 'Class:' : 'শ্রেণি:'} <strong>{targetGradeDisplay}</strong> ({scopeSubtitle}) ·{' '}
            {isEn ? `From: ${fmt(sourceSession)}` : `উৎস: ${fromGradeLabelBn} (${toBanglaDigits(sourceSession)})`}
          </div>
          <div>
            {isEn ? 'Exam:' : 'মূল্যায়ন পরীক্ষা:'} {displayExam}
          </div>
          <div>
            {isEn ? 'Total:' : 'মোট:'} <strong>{fmt(summary.total)}{isEn ? '' : ' জন'}</strong> (
            {isEn ? 'Regular:' : 'নিয়মিত:'} {fmt(summary.regular)}
            {summary.special > 0
              ? isEn
                ? ` · Special: ${fmt(summary.special)}`
                : ` · বিশেষ বিবেচনা: ${toBanglaDigits(summary.special)}`
              : ''}
            {summary.application > 0
              ? isEn
                ? ` · Application: ${fmt(summary.application)}`
                : ` · আবেদন: ${toBanglaDigits(summary.application)}`
              : ''}
            )
          </div>
        </div>

        {/* Promoted Students Roster Table */}
        {filteredRoster.length === 0 ? (
          <div className="py-12 text-center text-sm font-bold text-slate-500 border border-dashed border-slate-300 rounded-xl">
            {targetGradeLabelBn} (সেশন {toBanglaDigits(targetSession)})-এ এখনো কোনো প্রমোশনকৃত শিক্ষার্থী পাওয়া যায়নি।
          </div>
        ) : (
          <table className="w-full border-collapse text-[11.5px] text-black bn-numeral-crisp">
            <thead>
              <tr className="bg-slate-100 text-black font-extrabold">
                <th className="border border-slate-500 py-1.5 px-2 w-11 text-center">ক্রম</th>
                <th className="border border-slate-500 py-1.5 px-2 w-16 text-center">
                  নতুন রোল ({toBanglaDigits(targetSession)})
                </th>
                <th className="border border-slate-500 py-1.5 px-2.5 text-left">শিক্ষার্থীর নাম</th>
                <th className="border border-slate-500 py-1.5 px-2 w-24 text-center">
                  {isUpper ? 'বিভাগ' : 'শাখা'}
                </th>
                <th className="border border-slate-500 py-1.5 px-2 w-24 text-center">
                  পূর্বের শ্রেণি ও রোল
                </th>
                <th className="border border-slate-500 py-1.5 px-2.5 text-left">
                  প্রমোশনের ধরন ও মন্তব্য
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredRoster.map((st, idx) => {
                const pType: PromotionType = st.promotionType || 'regular';
                const typeLabel = PROMOTION_TYPE_LABELS_BN[pType] || PROMOTION_TYPE_LABELS_BN.regular;
                const cleanNewRoll = String(st.roll || '').padStart(2, '0');
                const cleanPrevRoll = st.prevRoll
                  ? String(st.prevRoll).padStart(2, '0')
                  : '—';
                const prevGradeShort = st.prevGrade
                  ? formatPrevGradeShortBn(st.prevGrade)
                  : fromGradeLabelBn.replace(' শ্রেণি', '');
                const noteParts: string[] = [];
                if (st.promotionRefNo) noteParts.push(`স্মারক/আবেদন: ${st.promotionRefNo}`);
                if (st.promotionReason) noteParts.push(st.promotionReason);

                return (
                  <tr key={st.id} className="leading-snug">
                    <td className="border border-slate-400 py-1.5 px-2 text-center font-bold">
                      {toBanglaDigits(idx + 1)}
                    </td>
                    <td className="border border-slate-400 py-1.5 px-2 text-center font-black text-[12.5px]">
                      {toBanglaDigits(cleanNewRoll)}
                    </td>
                    <td className="border border-slate-400 py-1.5 px-2.5 font-bold">
                      {st.name}
                    </td>
                    <td className="border border-slate-400 py-1.5 px-2 text-center font-semibold">
                      {isUpper
                        ? normalizeGroupForMatch(st.group)
                        : `শাখা ${String(st.section || st.branch || 'A').toUpperCase()}`}
                    </td>
                    <td className="border border-slate-400 py-1.5 px-2 text-center font-semibold">
                      {st.prevRoll
                        ? `${prevGradeShort} · রোল ${toBanglaDigits(cleanPrevRoll)}`
                        : '—'}
                    </td>
                    <td className="border border-slate-400 py-1.5 px-2.5">
                      <span className="font-bold">{typeLabel}</span>
                      {noteParts.length > 0 && (
                        <span className="text-[10.5px] font-medium block text-black">
                          {noteParts.join(' · ')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {/* Institutional Signature Footer */}
        <footer className="mt-14 pt-4 flex items-end justify-between gap-6 text-xs font-bold text-black">
          <div className="text-center min-w-[150px]">
            <div className="border-t border-black pt-1.5">{classTeacherTitle}</div>
            <div className="text-[10.5px] font-medium mt-0.5">{targetGradeLabelBn}</div>
          </div>

          <div className="text-center text-[10.5px] font-medium text-slate-600 print:text-black">
            {targetGradeLabelBn} · শিক্ষাবর্ষ {toBanglaDigits(targetSession)}
          </div>

          <div className="text-center min-w-[170px]">
            <div className="border-t border-black pt-1.5">{principalTitle}</div>
            {principalName && (
              <div className="text-[11px] font-semibold mt-0.5">{principalName}</div>
            )}
            <div className="text-[10.5px] font-medium">{schoolName}</div>
          </div>
        </footer>
      </div>
    </div>
  );
}

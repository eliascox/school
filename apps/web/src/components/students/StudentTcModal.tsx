'use client';

import React, { useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Award,
  BookOpen,
  Calendar,
  FileText,
  School,
  Wallet,
  X,
} from 'lucide-react';
import { useAccessibleModal } from '@/lib/useAccessibleModal';
import { StudentRecord, formatGradeLabel, formatSectionLabel, toBanglaNumeral } from './studentTypes';

export interface StudentTcSubmitPayload {
  tcDate: string;
  tcRefNo: string;
  tcReason: string;
  tcDestinationSchool: string;
  openCertificateStudio: boolean;
}

interface StudentTcModalProps {
  student: StudentRecord | null;
  onClose: () => void;
  onConfirm: (payload: StudentTcSubmitPayload) => void;
}

const TC_REASON_PRESETS = [
  'অভিভাবকের বদলি',
  'অন্য বিদ্যালয়ে ভর্তি',
  'পারিবারিক কারণ',
  'বাসস্থান পরিবর্তন',
  'অন্যান্য',
];

function countUnreturnedLibraryBooks(studentId: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem('sms_library_loans') || localStorage.getItem('sms_library_issues');
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return 0;
    return parsed.filter((loan) => {
      const sId = String(loan?.studentId || loan?.borrowerId || '');
      const status = String(loan?.status || '').toLowerCase();
      return sId === studentId && status !== 'returned';
    }).length;
  } catch {
    return 0;
  }
}

function getStudentDueAmount(studentId: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const rawLedgers = localStorage.getItem('sms_student_fee_ledgers');
    if (rawLedgers) {
      const parsed = JSON.parse(rawLedgers) as Record<string, { totalDue?: number }>;
      const ledgerDue = Number(parsed?.[studentId]?.totalDue || 0);
      if (Number.isFinite(ledgerDue) && ledgerDue > 0) return ledgerDue;
    }
    const rawInvoices = localStorage.getItem('sms_fee_invoices');
    if (rawInvoices) {
      const invoices = JSON.parse(rawInvoices) as Array<{
        studentId?: string;
        status?: string;
        totalDue?: number;
        dueAmount?: number;
      }>;
      if (Array.isArray(invoices)) {
        return invoices
          .filter((inv) => inv?.studentId === studentId && String(inv.status || '').toLowerCase() !== 'paid')
          .reduce((sum, inv) => sum + Math.max(0, Number(inv.totalDue ?? inv.dueAmount ?? 0)), 0);
      }
    }
    return 0;
  } catch {
    return 0;
  }
}

export function StudentTcModal({ student, onClose, onConfirm }: StudentTcModalProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [tcDate, setTcDate] = useState<string>(todayIso);
  const [tcRefNo, setTcRefNo] = useState<string>('');
  const [reasonPreset, setReasonPreset] = useState<string>(TC_REASON_PRESETS[0]);
  const [customReason, setCustomReason] = useState<string>('');
  const [tcDestinationSchool, setTcDestinationSchool] = useState<string>('');
  const [openCertificateStudio, setOpenCertificateStudio] = useState<boolean>(true);
  const titleId = useId();
  const dialogRef = useAccessibleModal<HTMLFormElement>(Boolean(student), onClose, {
    initialFocusSelector: 'input:not([disabled]), select:not([disabled])',
  });

  const clearance = useMemo(() => {
    if (!student) return { hasStipend: false, unreturnedBooks: 0, dueAmount: 0 };
    return {
      hasStipend: Boolean(student.isStipend || student.stipendStatus === 'Active'),
      unreturnedBooks: countUnreturnedLibraryBooks(student.id),
      dueAmount: getStudentDueAmount(student.id),
    };
  }, [student]);

  if (!student) return null;

  const hasWarnings =
    clearance.hasStipend || clearance.unreturnedBooks > 0 || clearance.dueAmount > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedReason =
      reasonPreset === 'অন্যান্য'
        ? customReason.trim() || 'অন্যান্য'
        : reasonPreset;
    onConfirm({
      tcDate: tcDate || todayIso,
      tcRefNo: tcRefNo.trim(),
      tcReason: resolvedReason,
      tcDestinationSchool: tcDestinationSchool.trim(),
      openCertificateStudio,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onSubmit={handleSubmit}
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 space-y-4 dashboard-forms-scope"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200/80 dark:border-rose-800 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Archive size={18} />
            </div>
            <div>
              <h3 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white">
                টিসি (TC) ইস্যু ও আর্কাইভে সংরক্ষণ
              </h3>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                সকল তথ্য স্থায়ীভাবে সংরক্ষিত থাকবে; রোল কল ও নম্বর এন্ট্রিতে নাম আসবে না।
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Student Summary Card */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-[#0B5D3B] dark:text-emerald-300 font-black text-base flex items-center justify-center shrink-0 overflow-hidden">
            {student.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={student.photo} alt={student.name} className="w-full h-full object-cover" />
            ) : (
              student.name.charAt(0)
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-black text-slate-900 dark:text-white truncate">
              {student.name}
            </p>
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
              <span>{formatGradeLabel(student.grade, 'bn')}</span>
              <span>•</span>
              <span>{formatSectionLabel(student.branch || student.section, 'bn')}</span>
              <span>•</span>
              <span className="font-mono">রোল: {toBanglaNumeral(student.roll)}</span>
              {student.studentUid && (
                <>
                  <span>•</span>
                  <span className="font-mono text-[#0B5D3B] dark:text-emerald-400">
                    UID: {student.studentUid}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Non-blocking Clearance Warnings */}
        {hasWarnings && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-800 dark:text-amber-300">
              <AlertTriangle size={14} className="shrink-0" />
              <span>টিসি প্রদানের আগে যাচাই করুন (সতর্কবার্তা):</span>
            </div>
            <ul className="text-[11px] font-bold text-amber-900 dark:text-amber-200 space-y-1 pl-5 list-disc">
              {clearance.hasStipend && (
                <li className="flex items-center gap-1.5">
                  <Award size={12} className="shrink-0" />
                  সক্রিয় উপবৃত্তি রয়েছে — টিসি করলে উপবৃত্তি স্থগিত (Suspended) হিসেবে সংরক্ষিত হবে।
                </li>
              )}
              {clearance.dueAmount > 0 && (
                <li className="flex items-center gap-1.5">
                  <Wallet size={12} className="shrink-0" />
                  বকেয়া ফি রয়েছে: ৳{toBanglaNumeral(Math.round(clearance.dueAmount))} (হিসাব অক্ষুণ্ণ থাকবে)।
                </li>
              )}
              {clearance.unreturnedBooks > 0 && (
                <li className="flex items-center gap-1.5">
                  <BookOpen size={12} className="shrink-0" />
                  লাইব্রেরি থেকে ইস্যুকৃত {toBanglaNumeral(clearance.unreturnedBooks)}টি বই এখনো ফেরত আসেনি।
                </li>
              )}
            </ul>
          </div>
        )}

        {/* Form Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="df-4075ed-1" className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1 mb-1">
              <Calendar size={12} /> টিসি কার্যকর তারিখ *
            </label>
            <input id="df-4075ed-1"
              type="date"
              required
              value={tcDate}
              onChange={(e) => setTcDate(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#0B5D3B]"
            />
          </div>

          <div>
            <label htmlFor="df-4075ed-2" className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1 mb-1">
              <FileText size={12} /> স্মারক / TC নম্বর (ঐচ্ছিক)
            </label>
            <input id="df-4075ed-2"
              type="text"
              value={tcRefNo}
              onChange={(e) => setTcRefNo(e.target.value)}
              placeholder="যেমন: TC-2026-014"
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#0B5D3B]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="df-4075ed-3" className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300 block mb-1">
            টিসি নেওয়ার কারণ *
          </label>
          <select id="df-4075ed-3"
            value={reasonPreset}
            onChange={(e) => setReasonPreset(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#0B5D3B]"
          >
            {TC_REASON_PRESETS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          {reasonPreset === 'অন্যান্য' && (
            <>
              <label htmlFor="tc-custom-reason" className="sr-only">
                কাস্টম টিসি কারণ
              </label>
              <input
                id="tc-custom-reason"
                type="text"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="কারণ সংক্ষেপে লিখুন..."
                className="mt-2 form-input form-input-compact"
              />
            </>
          )}
        </div>

        <div>
          <label htmlFor="df-4075ed-4" className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1 mb-1">
            <School size={12} /> গন্তব্য বিদ্যালয়ের নাম (ঐচ্ছিক)
          </label>
          <input id="df-4075ed-4"
            type="text"
            value={tcDestinationSchool}
            onChange={(e) => setTcDestinationSchool(e.target.value)}
            placeholder="যে বিদ্যালয়ে ভর্তি হবে (যদি জানা থাকে)"
            className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#0B5D3B]"
          />
        </div>

        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 cursor-pointer">
          <input
            type="checkbox"
            checked={openCertificateStudio}
            onChange={(e) => setOpenCertificateStudio(e.target.checked)}
            className="mt-0.5 rounded border-emerald-400 text-[#0B5D3B] focus:ring-[#0B5D3B]"
          />
          <span className="text-[11.5px] font-bold text-emerald-900 dark:text-emerald-200 leading-snug">
            সংরক্ষণের পরই ছাড়পত্র / টিসি (Transfer Certificate) সনদ প্রিন্ট স্টুডিওতে খুলুন
          </span>
        </label>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer transition"
          >
            বাতিল
          </button>
          <button
            type="submit"
            className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer transition inline-flex items-center gap-1.5 shadow-xs"
          >
            <Archive size={14} /> টিসি নিশ্চিত ও আর্কাইভ করুন
          </button>
        </div>
      </form>
    </div>
  );
}

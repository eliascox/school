'use client';

import React from 'react';
import { Award, CheckCircle2, Receipt, Wallet } from 'lucide-react';
import type { AppLanguage } from '@/services/languageService';
import type { PortalFeeSummary, PortalStudentProfile } from '@/lib/studentPortalUtils';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';

interface StudentFeesTabProps {
  student: PortalStudentProfile;
  fees: PortalFeeSummary;
  lang: AppLanguage;
}

export function StudentFeesTab({ student, fees, lang }: StudentFeesTabProps) {
  const isEn = lang === 'en';
  const fmtMoney = (n: number) =>
    isEn ? `৳${n.toLocaleString('en-US')}` : `৳${toBanglaDigits(n.toLocaleString('en-US'))}`;

  return (
    <div className="space-y-4">
      <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
        <Wallet className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
        <span>{isEn ? 'Fees & Stipend Summary' : 'ফি, বকেয়া ও উপবৃত্তির বিবরণ'}</span>
      </h3>

      {/* Stipend Banner */}
      <div
        className={`rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-2 text-xs ${
          student.isStipend
            ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <Award
            className={`w-5 h-5 ${
              student.isStipend ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'
            }`}
          />
          <div>
            <strong className="text-sm font-black block">
              {student.isStipend
                ? isEn
                  ? 'Stipend Beneficiary'
                  : 'উপবৃত্তি সুবিধাভোগী'
                : isEn
                  ? 'General Fee Category'
                  : 'সাধারণ শিক্ষার্থী ক্যাটাগরি'}
            </strong>
            <span className="text-slate-600 dark:text-slate-400">
              {student.isStipend
                ? `${student.stipendCategory || (isEn ? 'Active Stipend' : 'সক্রিয় উপবৃত্তি')}${
                    student.stipendStatus ? ` · ${student.stipendStatus}` : ''
                  }`
                : isEn
                  ? 'No active government or institutional stipend assigned.'
                  : 'বর্তমানে কোনো উপবৃত্তি বরাদ্দ নেই।'}
            </span>
          </div>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <span className="text-[11px] font-bold text-slate-500 block">
            {isEn ? 'Total Billed' : 'মোট ধার্যকৃত ফি'}
          </span>
          <strong className="text-2xl font-black mt-1 block">{fmtMoney(fees.totalBilled)}</strong>
        </div>
        <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 p-4">
          <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 block">
            {isEn ? 'Total Paid' : 'মোট পরিশোধিত'}
          </span>
          <strong className="text-2xl font-black text-[#0B5D3B] dark:text-emerald-300 mt-1 block">
            {fmtMoney(fees.totalPaid)}
          </strong>
        </div>
        <div
          className={`rounded-2xl border p-4 ${
            fees.totalDue > 0
              ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/70'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
            {isEn ? 'Total Due' : 'মোট বকেয়া'}
          </span>
          <strong
            className={`text-2xl font-black mt-1 block ${
              fees.totalDue > 0
                ? 'text-rose-700 dark:text-rose-300'
                : 'text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {fmtMoney(fees.totalDue)}
          </strong>
        </div>
      </div>

      {/* Invoices List */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <h4 className="text-xs sm:text-sm font-black">
          {isEn ? 'Fee Invoices' : 'মাসিক ও অন্যান্য ইনভয়েস'}
        </h4>
        {fees.invoices.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            {isEn
              ? 'No invoices have been generated for this student yet.'
              : 'এই শিক্ষার্থীর জন্য এখনো কোনো ইনভয়েস তৈরি করা হয়নি।'}
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {fees.invoices.map((inv) => (
              <div key={inv.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong className="font-black text-slate-900 dark:text-slate-100 block">
                    {inv.month} {isEn ? inv.year : toBanglaDigits(inv.year)}
                  </strong>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {inv.invoiceNo}
                    {inv.dueDate ? ` · ${isEn ? 'Due' : 'শেষ তারিখ'}: ${inv.dueDate}` : ''}
                  </span>
                </div>
                <div className="text-right">
                  <span className="font-black block">{fmtMoney(inv.totalPayable)}</span>
                  <span
                    className={`inline-flex px-2 py-0.5 rounded-full text-[10.5px] font-black border ${
                      inv.status === 'paid' || inv.dueAmount <= 0
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                        : inv.status === 'partial'
                          ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                    }`}
                  >
                    {inv.status === 'paid' || inv.dueAmount <= 0
                      ? isEn
                        ? 'Paid'
                        : 'পরিশোধিত'
                      : `${isEn ? 'Due' : 'বকেয়া'}: ${fmtMoney(inv.dueAmount)}`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Payments */}
      {fees.recentPayments.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <h4 className="text-xs sm:text-sm font-black flex items-center gap-1.5">
            <Receipt className="w-4 h-4 text-[#0B5D3B]" />
            <span>{isEn ? 'Recent Payment Receipts' : 'সাম্প্রতিক পেমেন্ট রসিদ'}</span>
          </h4>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {fees.recentPayments.map((p) => (
              <div key={`${p.receiptId}-${p.date}`} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <strong className="font-bold block">{p.itemsSummary}</strong>
                    <span className="text-[11px] text-slate-500 font-mono">
                      {p.receiptId} · {p.date} · {p.paymentMethod}
                    </span>
                  </div>
                </div>
                <strong className="font-black text-[#0B5D3B] dark:text-emerald-400">
                  {fmtMoney(p.paidAmount)}
                </strong>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import React from 'react';
import Link from 'next/link';
import {
  UserCheck,
  FileSpreadsheet,
  Award,
  CreditCard,
  Layers,
  Send,
  Zap,
} from 'lucide-react';

interface Props {
  lang?: 'bn' | 'en';
  pendingLeavesCount?: number;
}

export default function QuickActionHub({ lang = 'bn', pendingLeavesCount = 0 }: Props) {
  const actions = [
    {
      label: lang === 'en' ? 'Attendance' : 'দৈনিক হাজিরা',
      subLabel: lang === 'en' ? 'Roll call' : 'রোল কল',
      href: '/dashboard/academic/attendance',
      icon: UserCheck,
      iconTone: 'bg-emerald-50 text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-300',
    },
    {
      label: lang === 'en' ? 'Mark Entry' : 'নম্বর এন্ট্রি',
      subLabel: lang === 'en' ? 'Exam scores' : 'পরীক্ষার নম্বর',
      href: '/dashboard/exam/mark-entry',
      icon: FileSpreadsheet,
      iconTone: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    },
    {
      label: lang === 'en' ? 'Fee Collection' : 'ফি আদায়',
      subLabel: lang === 'en' ? 'Receipts' : 'রসিদ ও হিসাব',
      href: '/dashboard/finance',
      icon: CreditCard,
      iconTone: 'bg-emerald-50 text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-300',
    },
    {
      label: lang === 'en' ? 'Marksheets' : 'মার্কশিট প্রিন্ট',
      subLabel: lang === 'en' ? 'Results' : 'ফলাফল ও জিপিএ',
      href: '/dashboard/academic/marksheet',
      icon: Layers,
      iconTone: 'bg-emerald-50 text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-300',
    },
    {
      label: lang === 'en' ? 'Certificates' : 'সনদ ও প্রশংসা',
      subLabel: lang === 'en' ? 'Documents' : 'টেস্টিমোনিয়াল',
      href: '/dashboard/certificates',
      icon: Award,
      iconTone: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    },
    {
      label: lang === 'en' ? 'Leave Review' : 'ছুটির আবেদন',
      subLabel: lang === 'en' ? 'Approvals' : 'অনুমোদন',
      href: '/dashboard/leaves',
      icon: Send,
      iconTone:
        pendingLeavesCount > 0
          ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
      badge: pendingLeavesCount > 0 ? pendingLeavesCount : undefined,
    },
  ];

  return (
    <section
      aria-label={lang === 'en' ? 'Quick Actions' : 'দ্রুত কার্যক্রম'}
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/85 dark:border-slate-800 p-3 sm:p-4 shadow-2xs flex flex-col gap-2.5"
    >
      <div className="flex items-center gap-2 px-0.5">
        <div className="size-6 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center border border-emerald-200/60 dark:border-emerald-800/60">
          <Zap size={13} aria-hidden="true" />
        </div>
        <h2 className="text-xs font-black text-slate-900 dark:text-white tracking-tight leading-[1.5]">
          {lang === 'en' ? 'Quick Actions' : 'দ্রুত কার্যক্রম'}
        </h2>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {actions.map((act) => {
          const Icon = act.icon;
          return (
            <Link
              key={act.href}
              href={act.href}
              className="group relative flex items-center gap-2.5 min-h-[52px] px-2.5 py-2 rounded-xl bg-slate-50/75 dark:bg-slate-950/60 hover:bg-white dark:hover:bg-slate-800/80 border border-slate-200/80 dark:border-slate-800 hover:border-[#0B5D3B]/45 dark:hover:border-emerald-500/50 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] dark:focus-visible:ring-emerald-400 transition-all"
            >
              <div
                className={`size-8 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${act.iconTone}`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-extrabold text-slate-900 dark:text-white truncate leading-[1.45]">
                  {act.label}
                </span>
                <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 truncate leading-[1.4]">
                  {act.subLabel}
                </span>
              </div>
              {act.badge !== undefined && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-black tabular-nums leading-none shrink-0">
                  {act.badge}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

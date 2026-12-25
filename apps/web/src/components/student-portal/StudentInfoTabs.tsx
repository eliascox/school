'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  CalendarDays,
  ExternalLink,
  FileBadge2,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import type { AppLanguage } from '@/services/languageService';
import type {
  PortalCertificateItem,
  PortalClassRoutineSlot,
  PortalExamRoutineRow,
  PortalNoticeItem,
  PortalStudentProfile,
} from '@/lib/studentPortalUtils';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';

const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_LABELS: Record<string, { bn: string; en: string }> = {
  Saturday: { bn: 'শনিবার', en: 'Saturday' },
  Sunday: { bn: 'রবিবার', en: 'Sunday' },
  Monday: { bn: 'সোমবার', en: 'Monday' },
  Tuesday: { bn: 'মঙ্গলবার', en: 'Tuesday' },
  Wednesday: { bn: 'বুধবার', en: 'Wednesday' },
  Thursday: { bn: 'বৃহস্পতিবার', en: 'Thursday' },
  Friday: { bn: 'শুক্রবার', en: 'Friday' },
};

export function StudentRoutineTab({
  classRoutine,
  examRoutine,
  lang,
}: {
  classRoutine: PortalClassRoutineSlot[];
  examRoutine: PortalExamRoutineRow[];
  lang: AppLanguage;
}) {
  const isEn = lang === 'en';
  const todayKey = WEEKDAYS_EN[new Date().getDay()];

  const groupedByDay = useMemo(() => {
    const map = new Map<string, PortalClassRoutineSlot[]>();
    for (const s of classRoutine) {
      const list = map.get(s.day) || [];
      list.push(s);
      map.set(s.day, list);
    }
    return Array.from(map.entries());
  }, [classRoutine]);

  return (
    <div className="space-y-4">
      <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
        <CalendarDays className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
        <span>{isEn ? 'Class & Exam Routine' : 'সাপ্তাহিক ক্লাস ও পরীক্ষার রুটিন'}</span>
      </h3>

      {/* Weekly Class Routine */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <h4 className="text-xs sm:text-sm font-black">
          {isEn ? 'Weekly Class Routine' : 'সাপ্তাহিক ক্লাস রুটিন'}
        </h4>
        {groupedByDay.length === 0 ? (
          <p className="text-xs text-slate-500 py-5 text-center">
            {isEn
              ? 'Weekly class routine has not been published for this section yet.'
              : 'এই শ্রেণি/শাখার সাপ্তাহিক ক্লাস রুটিন এখনো যুক্ত করা হয়নি।'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {groupedByDay.map(([day, slots]) => {
              const isToday = day === todayKey;
              const dLabel = DAY_LABELS[day] ? (isEn ? DAY_LABELS[day].en : DAY_LABELS[day].bn) : day;
              return (
                <div
                  key={day}
                  className={`rounded-xl border p-3.5 space-y-2 ${
                    isToday
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-[#0B5D3B]/40'
                      : 'bg-slate-50/70 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <strong className="text-xs font-black">{dLabel}</strong>
                    {isToday && (
                      <span className="px-2 py-0.5 rounded-full bg-[#0B5D3B] text-white text-[10px] font-black">
                        {isEn ? 'Today' : 'আজ'}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {slots.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-lg px-2.5 py-2 border border-slate-100 dark:border-slate-800"
                      >
                        <div className="min-w-0">
                          <span className="font-black text-slate-800 dark:text-slate-100 block truncate">
                            {isEn ? `P${s.periodNo}` : `${toBanglaDigits(s.periodNo)}ম`} · {s.subject}
                          </span>
                          {s.teacherName && (
                            <span className="text-[10.5px] text-slate-500 block truncate">{s.teacherName}</span>
                          )}
                        </div>
                        {s.roomNo && (
                          <span className="text-[10.5px] font-mono font-bold text-slate-500 shrink-0">
                            {isEn ? `Rm ${s.roomNo}` : `কক্ষ ${toBanglaDigits(s.roomNo)}`}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Exam Routine */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <h4 className="text-xs sm:text-sm font-black">
          {isEn ? 'Published Exam Schedule' : 'পরীক্ষার সময়সূচি'}
        </h4>
        {examRoutine.length === 0 ? (
          <p className="text-xs text-slate-500 py-5 text-center">
            {isEn
              ? 'No published exam routine available for this class yet.'
              : 'এই শ্রেণির পরীক্ষার সময়সূচি এখনো প্রকাশিত হয়নি।'}
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {examRoutine.map((r) => (
              <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-slate-800 dark:text-slate-100">{r.subjectName}</span>
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  {r.examDate} ({r.dayLabelBn}) · {r.startTime}–{r.endTime}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function StudentNoticesTab({
  notices,
  lang,
}: {
  notices: PortalNoticeItem[];
  lang: AppLanguage;
}) {
  const [selected, setSelected] = useState<PortalNoticeItem | null>(null);
  const isEn = lang === 'en';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
          <span>{isEn ? 'Institutional Notices' : 'বিদ্যালয়ের সাম্প্রতিক নোটিশ'}</span>
        </h3>
        <Link
          href="/notices"
          className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
        >
          <span>{isEn ? 'All Notices' : 'সব নোটিশ'}</span>
          <ExternalLink className="w-3 h-3" />
        </Link>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
        {notices.length === 0 ? (
          <p className="text-xs text-slate-500 p-8 text-center">
            {isEn ? 'No notices published yet.' : 'কোনো নতুন নোটিশ নেই।'}
          </p>
        ) : (
          notices.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => setSelected(n)}
              className="w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition flex items-start justify-between gap-3 cursor-pointer"
            >
              <div className="min-w-0">
                <strong className="text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 block">
                  {n.title}
                </strong>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 inline-flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 font-bold">
                    {n.category}
                  </span>
                  <span>{n.date}</span>
                </span>
              </div>
              <span className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 shrink-0">
                {isEn ? 'Read' : 'পড়ুন'}
              </span>
            </button>
          ))
        )}
      </div>

      {/* Notice Reader Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 sm:p-6 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 text-[10.5px] font-black">
                  {selected.category}
                </span>
                <h4 className="text-base font-black mt-1.5">{selected.title}</h4>
                <p className="text-[11px] text-slate-500">{selected.date}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close notice"
                className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
              {selected.body ||
                (isEn
                  ? 'Please visit the institutional notice board for full details.'
                  : 'বিস্তারিত তথ্যের জন্য বিদ্যালয়ের নোটিশ বোর্ড পেজ দেখুন।')}
            </p>
            <div className="pt-2 flex justify-end">
              <Link
                href="/notices"
                className="h-9 px-3.5 rounded-xl bg-[#0B5D3B] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <span>{isEn ? 'Open Notice Board' : 'নোটিশ বোর্ডে যান'}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function StudentProfileCertsTab({
  student,
  certificates,
  lang,
}: {
  student: PortalStudentProfile;
  certificates: PortalCertificateItem[];
  lang: AppLanguage;
}) {
  const isEn = lang === 'en';
  const rows: Array<[string, string]> = [
    [isEn ? 'Student Name (BN)' : 'শিক্ষার্থীর নাম (বাংলা)', student.name || '—'],
    [isEn ? 'Student Name (EN)' : 'শিক্ষার্থীর নাম (ইংরেজি)', student.nameEn || '—'],
    [isEn ? "Father's Name" : 'পিতার নাম', student.fatherName || '—'],
    [isEn ? "Mother's Name" : 'মাতার নাম', student.motherName || '—'],
    [isEn ? 'Guardian Mobile (Masked)' : 'অভিভাবকের মোবাইল (নিরাপদ)', student.maskedMobile || '—'],
    [isEn ? 'Religion' : 'ধর্ম', student.religion || '—'],
    [isEn ? 'Blood Group' : 'রক্তের গ্রুপ', student.bloodGroup || '—'],
    [isEn ? 'Optional (4th) Subject' : 'ঐচ্ছিক বিষয় (৪র্থ)', student.optionalSubject || (isEn ? 'N/A' : 'প্রযোজ্য নয়')],
    [isEn ? 'Student ID' : 'শিক্ষার্থী আইডি', student.id || '—'],
    [isEn ? 'Academic Session' : 'শিক্ষাবর্ষ', student.session || '—'],
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <h3 className="text-sm sm:text-base font-black flex items-center gap-2">
          <User className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
          <span>{isEn ? 'Student Profile' : 'শিক্ষার্থীর প্রোফাইল তথ্য'}</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
          {rows.map(([label, val]) => (
            <div
              key={label}
              className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 px-3.5 py-2.5"
            >
              <span className="text-[10.5px] font-bold text-slate-500 block">{label}</span>
              <strong className="text-sm font-black text-slate-900 dark:text-slate-100 mt-0.5 block">
                {val}
              </strong>
            </div>
          ))}
        </div>
      </div>

      {/* Issued Certificates */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-black flex items-center gap-2">
            <FileBadge2 className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
            <span>{isEn ? 'Issued Certificates' : 'ইস্যুকৃত সনদপত্রসমূহ'}</span>
          </h4>
          <Link
            href="/verify-certificate"
            className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isEn ? 'Verify Online' : 'অনলাইন যাচাই'}</span>
          </Link>
        </div>

        {certificates.length === 0 ? (
          <p className="text-xs text-slate-500 py-5 text-center">
            {isEn
              ? 'No certificates issued to this student yet.'
              : 'এই শিক্ষার্থীর নামে এখনো কোনো সনদ ইস্যু করা হয়নি।'}
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {certificates.map((c) => (
              <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong className="font-black block">{c.title}</strong>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {c.refNo || c.id} · {c.issuedAt}
                  </span>
                </div>
                <Link
                  href="/verify-certificate"
                  className="h-8 px-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-extrabold inline-flex items-center gap-1"
                >
                  <span>{isEn ? 'Verify' : 'যাচাই করুন'}</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

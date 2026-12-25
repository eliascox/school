'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  GraduationCap,
  Home,
  Lock,
  LogOut,
  ShieldCheck,
  User,
} from 'lucide-react';
import { buildApiUrl } from '@/lib/apiOrigin';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import { studentService } from '@/services/studentService';
import { examService } from '@/services/examService';
import { noticeService } from '@/services/noticeService';
import { settingsService } from '@/services/settingsService';
import { getStoredExamRoutine } from '@/lib/examRoutineUtils';
import {
  type PortalStudentProfile,
  sanitizeStudentForPortal,
  toAsciiClean,
  verifyStudentPortalPasscode,
} from '@/lib/studentPortalUtils';

const GRADES = [
  { id: '6th', labelBn: '৬ষ্ঠ শ্রেণি' },
  { id: '7th', labelBn: '৭ম শ্রেণি' },
  { id: '8th', labelBn: '৮ম শ্রেণি' },
  { id: '9th', labelBn: '৯ম শ্রেণি' },
  { id: '10th', labelBn: '১০ম শ্রেণি' },
];

type PortalTab = 'profile' | 'exams' | 'routine' | 'notices';

export default function StudentGuardianPortalPage() {
  const [grade, setGrade] = useState('6th');
  const [group, setGroup] = useState('বিজ্ঞান');
  const [roll, setRoll] = useState('');
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [activeTab, setActiveTab] = useState<PortalTab>('profile');
  const [schoolInfo, setSchoolInfo] = useState({
    schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
    eiin: '106184',
    address: '',
  });
  const [student, setStudent] = useState<PortalStudentProfile | null>(null);
  const [publishedExams, setPublishedExams] = useState<
    Array<{ id: string; title: string; date: string }>
  >([]);
  const [notices, setNotices] = useState<
    Array<{ id: string; title: string; date: string; category: string }>
  >([]);

  const isUpper = grade === '9th' || grade === '10th';

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!roll.trim() || passcode.trim().length < 4) {
      setErrorMsg('রোল নম্বর এবং নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট (বা জন্মতারিখ) দিন।');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(buildApiUrl('/api/public/student-portal'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grade,
          roll: roll.trim(),
          group: isUpper ? group : 'সাধারণ',
          passcode: passcode.trim(),
        }),
      });

      if (res.status !== 503) {
        const data = (await res.json()) as {
          success?: boolean;
          error?: string;
          school?: { schoolName: string; eiin: string; address: string };
          student?: PortalStudentProfile;
          publishedExams?: Array<{ id: string; title: string; date: string }>;
          notices?: Array<{ id: string; title: string; date: string; category: string }>;
        };
        if (!res.ok || !data.success || !data.student) {
          setErrorMsg(data.error || 'তথ্য মেলেনি। আবার যাচাই করুন।');
          return;
        }
        if (data.school) setSchoolInfo(data.school);
        setStudent(data.student);
        setPublishedExams(data.publishedExams || []);
        setNotices(data.notices || []);
        setActiveTab('profile');
        return;
      }

      // Offline / Local dev fallback when server service role key is absent in .env.local
      const rollNorm = toAsciiClean(roll).replace(/\D/g, '').replace(/^0+/, '') || '0';
      const candidates = studentService.getStudentsByFilter(
        grade,
        undefined,
        isUpper ? group : undefined,
      );
      const localMatch = candidates.find(
        (s) => (toAsciiClean(s.roll).replace(/\D/g, '').replace(/^0+/, '') || '0') === rollNorm,
      );

      if (!localMatch) {
        setErrorMsg('তথ্য মেলেনি। শ্রেণি, রোল ও নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট যাচাই করুন।');
        return;
      }

      const check = verifyStudentPortalPasscode(
        localMatch as unknown as Record<string, unknown>,
        passcode,
      );
      if (!check.verified) {
        setErrorMsg(
          check.reason === 'no_verifier_on_record'
            ? 'এই শিক্ষার্থীর প্রোফাইলে মোবাইল বা জন্মতারিখ যুক্ত নেই।'
            : 'তথ্য মেলেনি। নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট যাচাই করুন।',
        );
        return;
      }

      const localSettings = settingsService.getSettings();
      setSchoolInfo({
        schoolName: localSettings.schoolName || 'বরইতলী উচ্চ বিদ্যালয়',
        eiin: localSettings.eiin || '106184',
        address: localSettings.address || '',
      });
      setStudent(sanitizeStudentForPortal(localMatch as unknown as Record<string, unknown>));
      setPublishedExams(
        examService
          .getExams()
          .filter((ex) => examService.isExamResultPublished(ex.id))
          .map((ex) => ({ id: ex.id, title: ex.title, date: ex.date })),
      );
      setNotices(
        noticeService
          .getNotices()
          .slice(0, 8)
          .map((n) => ({
            id: n.id,
            title: n.title,
            date: n.publishedAt,
            category: n.category || 'সাধারণ',
          })),
      );
      setActiveTab('profile');
    } catch {
      setErrorMsg('সংযোগ স্থাপন করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।');
    } finally {
      setLoading(false);
    }
  };

  const activeRoutine = student
    ? getStoredExamRoutine(publishedExams[0]?.title || 'বার্ষিক পরীক্ষা ২০২৬', student.grade)
    : [];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Institutional Header */}
      <header className="h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-black truncate">{schoolInfo.schoolName}</h1>
            <p className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              শিক্ষার্থী ও অভিভাবক পোর্টাল
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/"
            className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Home className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">হোমপেজ</span>
          </Link>
          {student && (
            <button
              type="button"
              onClick={() => {
                setStudent(null);
                setPasscode('');
              }}
              className="h-8 px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>লগআউট</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-4 sm:p-6">
        {!student ? (
          <div className="max-w-md mx-auto mt-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#0B5D3B] dark:text-emerald-300 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-black">নিরাপদ শিক্ষার্থী লগইন</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  রোল ও অভিভাবকের নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট দিয়ে প্রবেশ করুন
                </p>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-800 dark:text-rose-200">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-600 dark:text-slate-300">শ্রেণি</span>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold"
                  >
                    {GRADES.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.labelBn}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 block">
                  <span className="font-bold text-slate-600 dark:text-slate-300">রোল নম্বর</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={roll}
                    onChange={(e) => setRoll(e.target.value)}
                    placeholder="যেমন: 01"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold"
                  />
                </label>
              </div>

              {isUpper && (
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-600 dark:text-slate-300">বিভাগ</span>
                  <select
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold"
                  >
                    <option value="বিজ্ঞান">বিজ্ঞান</option>
                    <option value="মানবিক">মানবিক</option>
                    <option value="ব্যবসায় শিক্ষা">ব্যবসায় শিক্ষা</option>
                  </select>
                </label>
              )}

              <label className="space-y-1 block">
                <span className="font-bold text-slate-600 dark:text-slate-300">
                  মোবাইলের শেষ ৪ ডিজিট / জন্মসনদ শেষ ৪ ডিজিট / জন্মতারিখ
                </span>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="যেমন: 5678 অথবা 2012-05-14"
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-bold"
                  />
                </div>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] disabled:opacity-50 text-white font-extrabold text-xs transition cursor-pointer"
              >
                {loading ? 'যাচাই করা হচ্ছে...' : 'পোর্টালে প্রবেশ করুন'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Student Summary Card */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 text-[10.5px] font-extrabold border border-emerald-200 dark:border-emerald-800">
                  <CheckCircle2 className="w-3 h-3" /> যাচাইকৃত শিক্ষার্থী প্রোফাইল
                </span>
                <h2 className="text-lg font-black">{student.name}</h2>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  রোল: {toBanglaDigits(student.roll)} · শ্রেণি: {student.grade} · শাখা: {student.section} · বিভাগ: {student.group} · সেশন: {student.session}
                </p>
              </div>

              <Link
                href="/result"
                className="h-9 px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Award className="w-3.5 h-3.5" />
                <span>অনলাইন ফলাফল দেখুন</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>

            {/* Tabs */}
            <div className="grid grid-cols-4 gap-1 bg-slate-200/70 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold">
              {(
                [
                  { id: 'profile', label: 'প্রোফাইল', icon: User },
                  { id: 'exams', label: 'ফলাফল', icon: Award },
                  { id: 'routine', label: 'রুটিন', icon: CalendarDays },
                  { id: 'notices', label: 'নোটিশ', icon: Bell },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`h-9 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      activeTab === t.id
                        ? 'bg-white dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab Panels */}
            {activeTab === 'profile' && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <span className="text-slate-500 block">পিতার নাম</span>
                  <strong className="text-sm font-bold">{student.fatherName || '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">মাতার নাম</span>
                  <strong className="text-sm font-bold">{student.motherName || '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">নিবন্ধিত মোবাইল</span>
                  <strong className="text-sm font-mono">{student.maskedMobile || '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">ঐচ্ছিক বিষয়</span>
                  <strong className="text-sm font-bold">{student.optionalSubject || 'প্রযোজ্য নয়'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">উপবৃত্তি স্থিতি</span>
                  <strong className="text-sm font-bold">
                    {student.isStipend ? `সক্রিয় (${student.stipendCategory || 'উপবৃত্তি'})` : 'সাধারণ'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">উপস্থিতির হার</span>
                  <strong className="text-sm font-bold">
                    {student.attendancePct !== null ? `${toBanglaDigits(student.attendancePct)}%` : 'ডিজিটাল রেজিস্টারে সংরক্ষিত'}
                  </strong>
                </div>
              </div>
            )}

            {activeTab === 'exams' && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
                <h3 className="font-black text-sm flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-[#0B5D3B]" />
                  প্রকাশিত পরীক্ষাসমূহ
                </h3>
                {publishedExams.length === 0 ? (
                  <p className="text-slate-500 py-4">বর্তমানে কোনো প্রকাশিত পরীক্ষার ফলাফল নেই।</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {publishedExams.map((ex) => (
                      <div key={ex.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <strong className="font-bold block">{ex.title}</strong>
                          <span className="text-[11px] text-slate-500">{ex.date}</span>
                        </div>
                        <Link
                          href="/result"
                          className="h-8 px-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-extrabold inline-flex items-center gap-1"
                        >
                          <span>মার্কশিট / ফলাফল</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'routine' && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
                <h3 className="font-black text-sm">পরীক্ষার সময়সূচি</h3>
                {activeRoutine.length === 0 ? (
                  <p className="text-slate-500 py-4">এই শ্রেণির পরীক্ষার সময়সূচি এখনো প্রকাশিত হয়নি।</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {activeRoutine.map((r) => (
                      <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                        <span className="font-bold">{r.subjectName}</span>
                        <span className="font-mono text-slate-600 dark:text-slate-300">
                          {r.examDate} ({r.dayLabelBn}) · {r.startTime}–{r.endTime}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'notices' && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
                <h3 className="font-black text-sm">বিদ্যালয়ের সাম্প্রতিক নোটিশ</h3>
                {notices.length === 0 ? (
                  <p className="text-slate-500 py-4">কোনো নতুন নোটিশ নেই।</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {notices.map((n) => (
                      <div key={n.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <strong className="font-bold block">{n.title}</strong>
                          <span className="text-[11px] text-slate-500">
                            {n.category} · {n.date}
                          </span>
                        </div>
                        <Link
                          href="/notices"
                          className="text-[#0B5D3B] dark:text-emerald-300 font-bold hover:underline shrink-0"
                        >
                          বিস্তারিত
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

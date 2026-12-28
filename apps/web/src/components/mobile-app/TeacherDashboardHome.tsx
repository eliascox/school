'use client';

import React from 'react';
import Link from 'next/link';
import {
  Bell,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardEdit,
  Clock,
  Crown,
  ExternalLink,
  Lock,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  ClassTeacherAssignment,
  SubjectAssignment,
  TeacherRecord,
} from '@/services/teacherRBACService';
import { StudentAttendanceRecord } from '@/services/attendanceService';
import { LeaveApplication } from '@/services/leaveService';
import { Notice } from '@/services/noticeService';
import { RoutineSlot, ROUTINE_PERIODS, SubstitutionRecord } from '@/services/routineService';
import InitialsAvatar from '@/components/public/InitialsAvatar';
import {
  AbsenteeCallRecord,
  TeacherAssignedSubjectProgress,
  parseClassTeacherClassId,
  sanitizeDialPhone,
} from '@/lib/teacherMobileUtils';

const toBnDigit = (num: number | string) => {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/[0-9]/g, (d) => bn[parseInt(d, 10)]);
};

const gradeLabel = (g: string) => {
  const m: Record<string, string> = {
    '6th': '৬ষ্ঠ শ্রেণি',
    '7th': '৭ম শ্রেণি',
    '8th': '৮ম শ্রেণি',
    '9th': '৯ম শ্রেণি',
    '10th': '১০ম শ্রেণি',
  };
  return m[g] || g;
};

const branchLabel = (b: string) => {
  const m: Record<string, string> = {
    A: 'ক শাখা',
    B: 'খ শাখা',
    C: 'গ শাখা',
    Science: 'বিজ্ঞান বিভাগ',
    Humanities: 'মানবিক বিভাগ',
    Commerce: 'ব্যবসায় শিক্ষা',
  };
  return m[b] || b;
};

function MiniProgressRing({
  percent,
  colorClass,
  trackClass = 'text-slate-200 dark:text-slate-800',
  label,
}: {
  percent: number;
  colorClass: string;
  trackClass?: string;
  label: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = 17;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative w-11 h-11 flex items-center justify-center shrink-0">
      <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          strokeWidth="4"
          className={`stroke-current ${trackClass}`}
        />
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className={`stroke-current transition-all duration-500 ${colorClass}`}
        />
      </svg>
      <span className="absolute text-[9.5px] font-black font-mono text-slate-900 dark:text-white">
        {label}
      </span>
    </div>
  );
}

interface TeacherDashboardHomeProps {
  isAdmin: boolean;
  isClassTeacher: boolean;
  displayName: string;
  displayDesignation: string;
  greeting: string;
  todayBn: string;
  activeExamName: string;
  teacherProfile: TeacherRecord | null;
  myAssignedSubjects: SubjectAssignment[];
  subjectProgressList: TeacherAssignedSubjectProgress[];
  myClassTeachers: ClassTeacherAssignment[];
  attStats: { total: number; present: number; absent: number; leave: number; rate: number };
  todayAbsentStudents: StudentAttendanceRecord[];
  todayCallLogs: Record<string, AbsenteeCallRecord>;
  myLeaves: LeaveApplication[];
  myTodayRoutines: RoutineSlot[];
  myTodayProxyRoutines?: SubstitutionRecord[];
  totalWeeklyPeriods?: number;
  latestNotice: Notice | null;
  markDirty: boolean;
  onSelectAssignedSubject: (assignment: SubjectAssignment) => void;
  onOpenMarksTab: () => void;
  onOpenAttendanceTab: (focusCallDesk?: boolean) => void;
  onSelectClassTeacherClass: (grade: string, branch: string, focusCallDesk?: boolean) => void;
  onQuickCallAbsentee: (student: StudentAttendanceRecord) => void;
  onOpenLeaveTab: () => void;
  onOpenMoreTab: (sub: 'routine' | 'homework' | 'notices') => void;
}

export default function TeacherDashboardHome({
  isAdmin,
  isClassTeacher,
  displayName,
  displayDesignation,
  greeting,
  todayBn,
  activeExamName,
  teacherProfile,
  myAssignedSubjects,
  subjectProgressList,
  myClassTeachers,
  attStats,
  todayAbsentStudents,
  todayCallLogs,
  myLeaves,
  myTodayRoutines,
  myTodayProxyRoutines = [],
  totalWeeklyPeriods = 0,
  latestNotice,
  markDirty,
  onSelectAssignedSubject,
  onOpenMarksTab,
  onOpenAttendanceTab,
  onSelectClassTeacherClass,
  onQuickCallAbsentee,
  onOpenLeaveTab,
  onOpenMoreTab,
}: TeacherDashboardHomeProps) {
  // Overall marks completion percentage across ONLY authorized assigned subjects
  const overallMarksStats = React.useMemo(() => {
    const totalStudents = subjectProgressList.reduce((acc, s) => acc + s.totalStudents, 0);
    const totalEntered = subjectProgressList.reduce((acc, s) => acc + s.enteredCount, 0);
    const pct = totalStudents > 0 ? Math.round((totalEntered / totalStudents) * 100) : 0;
    return { totalStudents, totalEntered, pct };
  }, [subjectProgressList]);

  const uncalledAbsentStudents = React.useMemo(
    () => todayAbsentStudents.filter((st) => !todayCallLogs[st.id]),
    [todayAbsentStudents, todayCallLogs]
  );

  const calledAbsentCount = Math.max(0, todayAbsentStudents.length - uncalledAbsentStudents.length);
  const pendingLeavesCount = myLeaves.filter((l) => l.status === 'pending').length;
  const approvedLeavesCount = myLeaves.filter((l) => l.status === 'approved').length;

  const primaryClassLabel = React.useMemo(() => {
    if (isAdmin) return 'সকল শ্রেণি (অ্যাডমিন)';
    if (myClassTeachers.length === 0) return 'নির্ধারিত নয়';
    const parsed = parseClassTeacherClassId(myClassTeachers[0].classId);
    return `${gradeLabel(parsed.grade)} (${branchLabel(parsed.branch).split(' ')[0]})`;
  }, [isAdmin, myClassTeachers]);

  return (
    <div className="space-y-4">
      {/* 1. FIGMA EXECUTIVE IDENTITY HERO CARD */}
      <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#043927] via-[#0B5D3B] to-[#0D6E52] text-white p-4 shadow-[0_16px_36px_-14px_rgba(4,57,39,0.45)] border border-emerald-400/20">
        <div className="pointer-events-none absolute -top-14 -right-10 w-40 h-40 rounded-full border border-white/10 bg-white/[0.05]" />
        <div className="pointer-events-none absolute -bottom-16 -left-10 w-36 h-36 rounded-full border border-[#F4B400]/20 bg-[#F4B400]/[0.06]" />

        <div className="relative z-10 space-y-3.5">
          {/* Top Greeting & Web Portal Shortcut */}
          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span className="inline-flex items-center gap-1.5 text-emerald-100 font-bold">
              <Sparkles className="w-3.5 h-3.5 text-[#F4B400]" />
              <span>
                {greeting} • {todayBn}
              </span>
            </span>
            <Link
              href={isAdmin ? '/dashboard' : '/dashboard/teacher-portal'}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/12 hover:bg-white/22 border border-white/20 text-white text-[10px] font-extrabold transition shrink-0"
            >
              <span>ওয়েব ড্যাশবোর্ড</span>
              <ExternalLink className="w-2.5 h-2.5 text-[#F4B400]" />
            </Link>
          </div>

          {/* Teacher Identity Row */}
          <div className="flex items-center gap-3">
            <div className="relative shrink-0">
              <div className="w-13 h-13 rounded-2xl overflow-hidden ring-2 ring-[#F4B400]/80 bg-emerald-950 shadow-md">
                <InitialsAvatar
                  src={teacherProfile?.photoUrl}
                  name={displayName}
                  className="w-full h-full"
                  textClassName="text-sm"
                />
              </div>
              <span className="w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#064E3B] absolute -bottom-0.5 -right-0.5" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-white/15 border border-white/20 text-emerald-50 text-[9.5px] font-black">
                  {isAdmin ? 'প্রধান শিক্ষক / অ্যাডমিন' : 'বিষয় শিক্ষক'}
                </span>
                {isClassTeacher && !isAdmin && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4B400]/20 border border-[#F4B400]/50 text-[#F4B400] text-[9.5px] font-black">
                    <Crown className="w-2.5 h-2.5" />
                    <span>শ্রেণি শিক্ষক: {primaryClassLabel}</span>
                  </span>
                )}
              </div>
              <h2 className="text-base font-black tracking-tight mt-1 truncate text-white">
                {displayName}
              </h2>
              <p className="text-[11px] text-emerald-100/80 truncate font-medium">
                {displayDesignation}
                {teacherProfile?.phone ? ` • ${teacherProfile.phone}` : ''}
              </p>
            </div>
          </div>

          {/* Quick Bottom Mini-Bar inside Hero */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={onOpenMarksTab}
              className="rounded-2xl bg-black/20 hover:bg-black/30 border border-white/12 px-2.5 py-2 text-left transition cursor-pointer"
            >
              <span className="text-[9.5px] text-emerald-200 font-bold block">বরাদ্দ বিষয়</span>
              <span className="text-sm font-black text-white font-mono mt-0.5 block">
                {isAdmin ? 'সকল' : `${toBnDigit(myAssignedSubjects.length)}টি`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAttendanceTab(false)}
              className="rounded-2xl bg-black/20 hover:bg-black/30 border border-white/12 px-2.5 py-2 text-left transition cursor-pointer"
            >
              <span className="text-[9.5px] text-emerald-200 font-bold block">আজকের হাজিরা</span>
              <span className="text-sm font-black text-[#F4B400] font-mono mt-0.5 block">
                {isClassTeacher
                  ? attStats.total > 0
                    ? `${toBnDigit(attStats.rate)}%`
                    : 'শুরু করুন'
                  : 'সংরক্ষিত'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenMoreTab('routine')}
              className="rounded-2xl bg-black/20 hover:bg-black/30 border border-white/12 px-2.5 py-2 text-left transition cursor-pointer"
            >
              <span className="text-[9.5px] text-emerald-200 font-bold block">আজকের ক্লাস</span>
              <span className="text-sm font-black text-white font-mono mt-0.5 block">
                {toBnDigit(myTodayRoutines.length)}টি
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. FIGMA 2x2 EXECUTIVE ANALYTICS BENTO KPI GRID */}
      <div className="grid grid-cols-2 gap-2.5">
        {/* KPI 1: Assigned Subject Marks Progress */}
        <button
          type="button"
          onClick={onOpenMarksTab}
          className="group p-3.5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#0B5D3B] text-left shadow-[0_8px_24px_-14px_rgba(15,23,42,0.12)] transition cursor-pointer flex flex-col justify-between gap-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <MiniProgressRing
              percent={overallMarksStats.pct}
              colorClass="text-[#0B5D3B] dark:text-emerald-400"
              label={`${toBnDigit(overallMarksStats.pct)}%`}
            />
            {markDirty ? (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9px] font-black">
                সিঙ্কিং
              </span>
            ) : (
              <span className="w-7 h-7 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center group-hover:bg-[#0B5D3B] group-hover:text-white transition">
                <ClipboardEdit className="w-3.5 h-3.5" />
              </span>
            )}
          </div>
          <div>
            <h3 className="text-xs font-black text-slate-900 dark:text-white leading-tight">
              নম্বর এন্ট্রি
            </h3>
            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {overallMarksStats.totalStudents > 0
                ? `${toBnDigit(overallMarksStats.totalEntered)}/${toBnDigit(overallMarksStats.totalStudents)} সম্পন্ন`
                : isAdmin
                ? 'সকল শ্রেণি ও বিষয়'
                : `${toBnDigit(myAssignedSubjects.length)}টি বরাদ্দ বিষয়`}
            </p>
          </div>
        </button>

        {/* KPI 2: Class Teacher Attendance Rate */}
        <button
          type="button"
          onClick={() => onOpenAttendanceTab(false)}
          className={`group p-3.5 rounded-[22px] border text-left shadow-[0_8px_24px_-14px_rgba(15,23,42,0.12)] transition cursor-pointer flex flex-col justify-between gap-2.5 ${
            isClassTeacher
              ? 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-teal-500'
              : 'bg-slate-100/80 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            {isClassTeacher ? (
              <MiniProgressRing
                percent={attStats.rate}
                colorClass="text-teal-600 dark:text-teal-400"
                label={`${toBnDigit(attStats.rate)}%`}
              />
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-slate-200/80 dark:bg-slate-800 text-slate-500 flex items-center justify-center">
                <Lock className="w-5 h-5" />
              </div>
            )}
            <span
              className={`w-7 h-7 rounded-xl flex items-center justify-center transition ${
                isClassTeacher
                  ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 group-hover:bg-teal-600 group-hover:text-white'
                  : 'bg-slate-200/70 dark:bg-slate-800 text-slate-400'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
            </span>
          </div>
          <div>
            <h3 className="text-xs font-black text-slate-900 dark:text-white leading-tight">
              শ্রেণি হাজিরা
            </h3>
            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {isClassTeacher
                ? attStats.total > 0
                  ? `উপস্থিত ${toBnDigit(attStats.present)}/${toBnDigit(attStats.total)} জন`
                  : primaryClassLabel
                : 'শুধু শ্রেণি শিক্ষক'}
            </p>
          </div>
        </button>

        {/* KPI 3: Absentee Phone Follow-up Counter */}
        <button
          type="button"
          onClick={() => onOpenAttendanceTab(true)}
          className={`group p-3.5 rounded-[22px] border text-left shadow-[0_8px_24px_-14px_rgba(15,23,42,0.12)] transition cursor-pointer flex flex-col justify-between gap-2 ${
            isClassTeacher && uncalledAbsentStudents.length > 0
              ? 'bg-gradient-to-br from-rose-50 via-white to-white dark:from-rose-950/35 dark:via-slate-900 dark:to-slate-900 border-rose-200 dark:border-rose-800/70'
              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                isClassTeacher && uncalledAbsentStudents.length > 0
                  ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/30'
                  : 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
              }`}
            >
              <PhoneCall className="w-4 h-4" />
            </div>
            {isClassTeacher && todayAbsentStudents.length > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-black ${
                  uncalledAbsentStudents.length > 0
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                }`}
              >
                {uncalledAbsentStudents.length > 0
                  ? `${toBnDigit(uncalledAbsentStudents.length)} কল বাকি`
                  : 'কল সম্পন্ন ✓'}
              </span>
            )}
          </div>
          <div>
            <h3 className="text-xs font-black text-slate-900 dark:text-white leading-tight">
              অনুপস্থিত কল
            </h3>
            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {!isClassTeacher
                ? 'শ্রেণি শিক্ষকের জন্য'
                : todayAbsentStudents.length === 0
                ? 'আজ কেউ অনুপস্থিত নেই'
                : `অনুপস্থিত ${toBnDigit(todayAbsentStudents.length)} • কল ${toBnDigit(calledAbsentCount)}`}
            </p>
          </div>
        </button>

        {/* KPI 4: Leave Applications Status */}
        <button
          type="button"
          onClick={onOpenLeaveTab}
          className="group p-3.5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-amber-400 text-left shadow-[0_8px_24px_-14px_rgba(15,23,42,0.12)] transition cursor-pointer flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center group-hover:bg-amber-500 group-hover:text-slate-950 transition">
              <CalendarClock className="w-4 h-4" />
            </div>
            {pendingLeavesCount > 0 ? (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[9.5px] font-black">
                {toBnDigit(pendingLeavesCount)} অপেক্ষমাণ
              </span>
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-amber-500" />
            )}
          </div>
          <div>
            <h3 className="text-xs font-black text-slate-900 dark:text-white leading-tight">
              ছুটির আবেদন
            </h3>
            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              অনুমোদিত {toBnDigit(approvedLeavesCount)}টি • নতুন আবেদন →
            </p>
          </div>
        </button>
      </div>

      {/* 3. URGENT ABSENTEE GUARDIAN CALL SPOTLIGHT (CLASS TEACHER ONLY) */}
      {isClassTeacher && todayAbsentStudents.length > 0 && (
        <div className="rounded-[24px] bg-gradient-to-br from-rose-50 via-white to-amber-50/40 dark:from-rose-950/35 dark:via-slate-900 dark:to-slate-900 p-4 border border-rose-200/90 dark:border-rose-800/60 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <PhoneCall className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3 className="text-xs font-black text-rose-950 dark:text-rose-100 truncate">
                  আজ অনুপস্থিত ({toBnDigit(todayAbsentStudents.length)} জন) — কল করুন
                </h3>
                <p className="text-[10px] font-semibold text-rose-700/80 dark:text-rose-300/80">
                  কল সম্পন্ন: {toBnDigit(calledAbsentCount)}/{toBnDigit(todayAbsentStudents.length)} জন
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenAttendanceTab(true)}
              className="px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black shrink-0 cursor-pointer transition"
            >
              কল ডেস্ক →
            </button>
          </div>

          <div className="space-y-2">
            {todayAbsentStudents.slice(0, 3).map((st) => {
              const dial = sanitizeDialPhone(st.mobile);
              const callLog = todayCallLogs[st.id];
              return (
                <div
                  key={st.id}
                  className="p-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-rose-100 dark:border-slate-800 flex items-center justify-between gap-2.5 shadow-2xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-mono font-black text-xs flex items-center justify-center shrink-0">
                      {st.roll}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                        {st.name}
                      </p>
                      <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                        {st.guardian || 'অভিভাবক'}
                        {st.mobile ? ` • ${st.mobile}` : ' • নম্বর নেই'}
                      </p>
                    </div>
                  </div>

                  {dial ? (
                    <a
                      href={`tel:${dial}`}
                      onClick={() => onQuickCallAbsentee(st)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[10.5px] font-black shrink-0 transition shadow-2xs ${
                        callLog
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-[#0B5D3B] hover:bg-[#064E3B] text-white'
                      }`}
                    >
                      {callLog ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>আবার কল</span>
                        </>
                      ) : (
                        <>
                          <PhoneCall className="w-3.5 h-3.5 text-[#F4B400]" />
                          <span>কল করুন</span>
                        </>
                      )}
                    </a>
                  ) : (
                    <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 text-[9.5px] font-bold shrink-0">
                      নম্বর নেই
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. CLASS TEACHER QUICK ROLL-CALL SPOTLIGHT */}
      {!isAdmin && myClassTeachers.length > 0 && (
        <div className="rounded-[24px] bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/50 dark:from-emerald-950/35 dark:via-slate-900 dark:to-slate-900 p-4 border border-emerald-200/80 dark:border-emerald-800/60 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-[#064E3B] dark:text-emerald-200 flex items-center gap-1.5">
              <Crown className="w-4 h-4 text-[#F4B400]" />
              <span>আমার শ্রেণি (শ্রেণি শিক্ষক)</span>
            </span>
            {attStats.total > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-[#0B5D3B] text-white text-[10px] font-black font-mono">
                উপস্থিত {toBnDigit(attStats.present)}/{toBnDigit(attStats.total)}
              </span>
            )}
          </div>
          {myClassTeachers.map((ct) => {
            const parsed = parseClassTeacherClassId(ct.classId);
            return (
              <button
                key={ct.id}
                type="button"
                onClick={() => onSelectClassTeacherClass(parsed.grade, parsed.branch, false)}
                className="w-full p-3 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-800 hover:border-[#0B5D3B] flex items-center justify-between gap-2 cursor-pointer text-left transition shadow-2xs"
              >
                <div>
                  <span className="text-xs font-black text-slate-900 dark:text-white block">
                    {gradeLabel(parsed.grade)} — {branchLabel(parsed.branch)}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">
                    ১-ট্যাপ অটো-সেভ হাজিরা ও অনুপস্থিত কল
                  </span>
                </div>
                <span className="px-3 py-1.5 rounded-xl bg-[#0B5D3B] text-white text-[10.5px] font-black shrink-0">
                  হাজিরা নিন →
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* 5. MY ASSIGNED SUBJECTS DECK (STRICT RBAC — NO UNASSIGNED SUBJECTS) */}
      <div className="rounded-[24px] bg-white dark:bg-slate-900 p-4 border border-slate-200/90 dark:border-slate-800 shadow-[0_8px_24px_-14px_rgba(15,23,42,0.1)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
              <span>আমার বরাদ্দকৃত বিষয়সমূহ</span>
            </h3>
            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {activeExamName}
            </p>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 text-[9.5px] font-black shrink-0">
            <ShieldCheck className="w-3 h-3" />
            <span>{isAdmin ? 'অ্যাডমিন' : 'RBAC সুরক্ষিত'}</span>
          </span>
        </div>

        {myAssignedSubjects.length === 0 ? (
          <div className="p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/50 text-center space-y-1.5">
            <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 mx-auto" />
            <p className="text-xs font-black text-amber-950 dark:text-amber-200">
              এখনো কোনো বিষয় এসাইন করা হয়নি
            </p>
            <p className="text-[10.5px] text-amber-800/80 dark:text-amber-300/80 leading-relaxed">
              অ্যাডমিন প্যানেল থেকে আপনাকে বিষয় বরাদ্দ দিলে কেবল সেই বিষয়গুলোই এখানে দেখাবে এবং নম্বর এন্ট্রি করতে পারবেন।
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {myAssignedSubjects.map((sa) => {
              const prog = subjectProgressList.find((p) => p.assignmentId === sa.id);
              const pct = prog?.completionPct ?? 0;
              return (
                <button
                  key={sa.id}
                  type="button"
                  onClick={() => onSelectAssignedSubject(sa)}
                  className="w-full p-3 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30 border border-slate-200/80 dark:border-slate-800 hover:border-[#0B5D3B]/50 transition cursor-pointer text-left space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[9.5px] font-black text-[#0B5D3B] dark:text-emerald-300">
                          {gradeLabel(sa.classId)}
                        </span>
                        {prog && (
                          <span className="text-[9.5px] font-bold text-slate-500">
                            পূর্ণমান {toBnDigit(prog.limits.fullMarks)}
                          </span>
                        )}
                      </div>
                      <h4 className="text-xs font-black text-slate-900 dark:text-white truncate mt-1">
                        {sa.subjectId}
                      </h4>
                    </div>
                    <span className="px-3 py-1.5 rounded-xl bg-[#0B5D3B] text-white text-[10.5px] font-black shrink-0 shadow-2xs">
                      নম্বর দিন →
                    </span>
                  </div>

                  {prog && prog.totalStudents > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                        <span>
                          এন্ট্রি: {toBnDigit(prog.enteredCount)}/{toBnDigit(prog.totalStudents)} জন
                        </span>
                        <span className="text-[#0B5D3B] dark:text-emerald-400 font-black font-mono">
                          {toBnDigit(pct)}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#0B5D3B] to-emerald-400 transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 6. FULL TODAY'S CLASS SCHEDULE & PROXY PERIODS CARD (always accessible) */}
      <div className="rounded-[24px] bg-white dark:bg-slate-900 p-4 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
              <span>আজকের ক্লাস সিডিউল</span>
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 text-[10px] font-black">
                {toBnDigit(myTodayRoutines.length + myTodayProxyRoutines.length)} পিরিয়ড
              </span>
            </h3>
            {totalWeeklyPeriods > 0 && (
              <p className="text-[10px] font-semibold text-slate-500 mt-0.5">
                সাপ্তাহিক মোট ক্লাস: {toBnDigit(totalWeeklyPeriods)} পিরিয়ড
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onOpenMoreTab('routine')}
            className="px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 text-[10.5px] font-black text-[#0B5D3B] dark:text-emerald-300 cursor-pointer transition shrink-0"
          >
            সাপ্তাহিক সিডিউল →
          </button>
        </div>

        {myTodayRoutines.length === 0 && myTodayProxyRoutines.length === 0 ? (
          <div className="px-3 py-3 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-1">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
              আজ আপনার কোনো নির্ধারিত ক্লাস নেই
            </p>
            <p className="text-[10.5px] font-medium text-slate-500">
              অন্য দিনের ক্লাস দেখতে উপরের &ldquo;সাপ্তাহিক সিডিউল&rdquo; বাটনে ট্যাপ করুন।
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {myTodayRoutines.map((slot) => {
              const periodMeta = ROUTINE_PERIODS.find((p) => p.periodNo === slot.periodNo);
              const parsedClass = parseClassTeacherClassId(slot.classId);
              return (
                <div
                  key={slot.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                      {toBnDigit(slot.periodNo)}ম পিরিয়ড • {slot.subject}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-500 truncate">
                      {gradeLabel(parsedClass.grade)}
                      {parsedClass.branch ? ` (${branchLabel(parsedClass.branch)})` : ''}
                      {slot.roomNo ? ` • কক্ষ: ${slot.roomNo}` : ''}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 text-[10px] font-mono font-black shrink-0">
                    {periodMeta ? `${periodMeta.startTime}-${periodMeta.endTime}` : `পি-${toBnDigit(slot.periodNo)}`}
                  </span>
                </div>
              );
            })}

            {myTodayProxyRoutines.map((sub) => {
              const periodMeta = ROUTINE_PERIODS.find((p) => p.periodNo === sub.periodNo);
              const parsedClass = parseClassTeacherClassId(sub.classId);
              return (
                <div
                  key={sub.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-black text-amber-950 dark:text-amber-100 truncate">
                      বদলি ক্লাস • {toBnDigit(sub.periodNo)}ম পিরিয়ড ({sub.subject})
                    </p>
                    <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 truncate">
                      {gradeLabel(parsedClass.grade)}
                      {parsedClass.branch ? ` (${branchLabel(parsedClass.branch)})` : ''}
                      {sub.absentTeacherName ? ` • মূল শিক্ষক: ${sub.absentTeacherName}` : ''}
                    </p>
                  </div>
                  <span className="px-2 py-1 rounded-xl bg-amber-500 text-slate-950 text-[10px] font-mono font-black shrink-0">
                    {periodMeta ? periodMeta.startTime : `পি-${toBnDigit(sub.periodNo)}`}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 7. LATEST SCHOOL NOTICE CARD */}
      {latestNotice && (
        <button
          type="button"
          onClick={() => onOpenMoreTab('notices')}
          className="w-full p-4 rounded-[24px] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-amber-300 shadow-2xs text-left space-y-1.5 cursor-pointer transition"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-black text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-[#F4B400]" />
              <span>সর্বশেষ দাপ্তরিক নোটিশ</span>
            </span>
            <span className="text-[10px] text-slate-400 font-bold">
              {new Date(latestNotice.publishedAt).toLocaleDateString('bn-BD')}
            </span>
          </div>
          <p className="text-xs font-black text-slate-900 dark:text-white line-clamp-2 leading-snug">
            {latestNotice.title}
          </p>
        </button>
      )}
    </div>
  );
}

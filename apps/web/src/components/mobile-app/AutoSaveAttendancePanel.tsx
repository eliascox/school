'use client';

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  MessageSquare,
  PhoneCall,
  RotateCcw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { UserSession } from '@/services/teacherAuthService';
import { ClassTeacherAssignment, teacherRBACService } from '@/services/teacherRBACService';
import { attendanceService, StudentAttendanceRecord } from '@/services/attendanceService';
import { smsService } from '@/services/smsService';
import { localDateKey } from '@/lib/dateUtils';
import {
  ABSENTEE_CALL_OUTCOMES,
  AbsenteeCallOutcome,
  AbsenteeCallRecord,
  clearAbsenteeCall,
  getAbsenteeCallLogs,
  parseClassTeacherClassId,
  recordAbsenteeCall,
  sanitizeDialPhone,
  saveClassTeacherDailyAttendance,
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
    A: 'ক শাখা (A)',
    B: 'খ শাখা (B)',
    C: 'গ শাখা (C)',
    Science: 'বিজ্ঞান',
    Humanities: 'মানবিক',
    Commerce: 'ব্যবসায়',
  };
  return m[b] || b;
};

const QUICK_ABSENT_REASONS = ['অসুস্থতা', 'পারিবারিক কাজ', 'ছুটির আবেদন', 'বিনা নোটিশে'] as const;

interface FastAttRowProps {
  st: StudentAttendanceRecord;
  viewMode: 'compact' | 'detailed';
  callLog?: AbsenteeCallRecord;
  onStatus: (studentId: string, status: 'Present' | 'Absent' | 'Leave') => void;
  onReason: (studentId: string, reason: string) => void;
  onDialAbsentee: (student: StudentAttendanceRecord) => void;
}

const FastAttRow = memo(function FastAttRow({
  st,
  viewMode,
  callLog,
  onStatus,
  onReason,
  onDialAbsentee,
}: FastAttRowProps) {
  const dialNumber = sanitizeDialPhone(st.mobile);
  const rollBg =
    st.status === 'Present'
      ? 'bg-[#0B5D3B] text-white'
      : st.status === 'Absent'
      ? 'bg-rose-600 text-white'
      : 'bg-amber-500 text-slate-950';

  if (viewMode === 'compact') {
    return (
      <div
        className={`px-3 py-2.5 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 space-y-2 transition-colors ${
          st.status === 'Absent'
            ? 'bg-rose-50/55 dark:bg-rose-950/20'
            : st.status === 'Leave'
            ? 'bg-amber-50/45 dark:bg-amber-950/20'
            : 'bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span
              className={`w-7 h-7 rounded-lg font-mono font-black text-[11px] flex items-center justify-center shrink-0 ${rollBg}`}
            >
              {st.roll}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-black text-slate-900 dark:text-white truncate">{st.name}</p>
              {st.status === 'Absent' && (
                <p className="text-[9.5px] font-bold text-rose-700 dark:text-rose-300 truncate">
                  {callLog
                    ? `কল সম্পন্ন (${callLog.calledTimeBn}) • ${callLog.outcome}`
                    : st.mobile
                    ? `অভিভাবক: ${st.mobile}`
                    : st.reason || 'অভিভাবকের নম্বর নেই'}
                </p>
              )}
              {st.status === 'Leave' && st.reason && (
                <p className="text-[9.5px] font-bold text-amber-700 dark:text-amber-300 truncate">
                  {st.reason}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Inline 1-Tap Phone Call Button right on Absent student row */}
            {st.status === 'Absent' && dialNumber && (
              <a
                href={`tel:${dialNumber}`}
                onClick={() => onDialAbsentee(st)}
                title="অভিভাবককে কল করুন"
                aria-label={`${st.name}-এর অভিভাবককে কল করুন`}
                className={`h-8 px-2 rounded-lg text-[10px] font-black inline-flex items-center gap-1 transition shadow-2xs ${
                  callLog
                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-300/70'
                    : 'bg-[#0B5D3B] hover:bg-[#064E3B] text-white'
                }`}
              >
                <PhoneCall className="w-3 h-3 text-[#F4B400]" />
                <span>{callLog ? 'কল ✓' : 'কল'}</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => onStatus(st.id, 'Present')}
              aria-label={`${st.name} উপস্থিত`}
              className={`w-8 h-8 rounded-lg text-[11px] font-black transition cursor-pointer flex items-center justify-center ${
                st.status === 'Present'
                  ? 'bg-[#0B5D3B] text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              উ
            </button>
            <button
              type="button"
              onClick={() => onStatus(st.id, 'Absent')}
              aria-label={`${st.name} অনুপস্থিত`}
              className={`w-8 h-8 rounded-lg text-[11px] font-black transition cursor-pointer flex items-center justify-center ${
                st.status === 'Absent'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              অ
            </button>
            <button
              type="button"
              onClick={() => onStatus(st.id, 'Leave')}
              aria-label={`${st.name} ছুটি`}
              className={`w-8 h-8 rounded-lg text-[11px] font-black transition cursor-pointer flex items-center justify-center ${
                st.status === 'Leave'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              ছু
            </button>
          </div>
        </div>

        {(st.status === 'Absent' || st.status === 'Leave') && (
          <div className="flex items-center gap-1 flex-wrap pl-9">
            {QUICK_ABSENT_REASONS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onReason(st.id, preset)}
                className={`px-2 py-0.5 rounded-md text-[9.5px] font-bold transition cursor-pointer ${
                  st.reason === preset
                    ? 'bg-slate-900 dark:bg-[#0B5D3B] text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Detailed Card Mode
  const cardTone =
    st.status === 'Present'
      ? 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 border-l-[#0B5D3B]'
      : st.status === 'Absent'
      ? 'bg-rose-50/45 dark:bg-rose-950/20 border-rose-200/90 dark:border-rose-800/60 border-l-rose-500'
      : 'bg-amber-50/45 dark:bg-amber-950/20 border-amber-200/90 dark:border-amber-800/60 border-l-amber-500';

  return (
    <div className={`p-3.5 rounded-[22px] border border-l-4 transition shadow-2xs space-y-2.5 ${cardTone}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-8 h-8 rounded-xl font-mono font-black text-xs flex items-center justify-center shrink-0 ${rollBg}`}
          >
            {st.roll}
          </span>
          <div className="min-w-0">
            <h4 className="text-xs font-black text-slate-900 dark:text-white truncate">{st.name}</h4>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate font-medium">
              {st.guardian || 'অভিভাবক'}
              {st.mobile ? ` • ${st.mobile}` : ' • নম্বর নেই'}
            </p>
          </div>
        </div>
        {dialNumber && (
          <a
            href={`tel:${dialNumber}`}
            onClick={() => {
              if (st.status === 'Absent') onDialAbsentee(st);
            }}
            className={`px-2.5 h-8 rounded-xl inline-flex items-center gap-1 text-[10.5px] font-black shrink-0 transition ${
              st.status === 'Absent'
                ? callLog
                  ? 'bg-emerald-100 text-[#0B5D3B] border border-emerald-300'
                  : 'bg-[#0B5D3B] hover:bg-[#064E3B] text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100 text-slate-700 dark:text-slate-200'
            }`}
            title="অভিভাবককে কল করুন"
          >
            <PhoneCall className="w-3.5 h-3.5 text-[#F4B400]" />
            <span>{callLog ? 'কল ✓' : 'কল'}</span>
          </a>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => onStatus(st.id, 'Present')}
          className={`py-2 rounded-xl text-[11px] font-black transition cursor-pointer flex items-center justify-center gap-1 ${
            st.status === 'Present'
              ? 'bg-[#0B5D3B] text-white shadow-xs'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
          <span>উপস্থিত</span>
        </button>
        <button
          type="button"
          onClick={() => onStatus(st.id, 'Absent')}
          className={`py-2 rounded-xl text-[11px] font-black transition cursor-pointer flex items-center justify-center gap-1 ${
            st.status === 'Absent'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <X className="w-3.5 h-3.5" />
          <span>অনুপস্থিত</span>
        </button>
        <button
          type="button"
          onClick={() => onStatus(st.id, 'Leave')}
          className={`py-2 rounded-xl text-[11px] font-black transition cursor-pointer flex items-center justify-center gap-1 ${
            st.status === 'Leave'
              ? 'bg-amber-500 text-slate-950 shadow-xs'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>ছুটি</span>
        </button>
      </div>

      {(st.status === 'Absent' || st.status === 'Leave') && (
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center gap-1 flex-wrap">
            {QUICK_ABSENT_REASONS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onReason(st.id, preset)}
                className={`px-2 py-0.5 rounded-lg text-[9.5px] font-bold transition cursor-pointer ${
                  st.reason === preset
                    ? 'bg-slate-900 dark:bg-[#0B5D3B] text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={st.reason || ''}
            onChange={(e) => onReason(st.id, e.target.value)}
            placeholder="অন্য কোনো কারণ লিখুন..."
            className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-medium outline-none focus:border-[#0B5D3B]"
          />
        </div>
      )}
    </div>
  );
});

interface AutoSaveAttendancePanelProps {
  session: UserSession;
  isAdmin: boolean;
  teacherIdentifier: string;
  myClassTeachers: ClassTeacherAssignment[];
  attGrade: string;
  setAttGrade: (g: string) => void;
  attBranch: string;
  setAttBranch: (b: string) => void;
  initialFocusCallDesk?: boolean;
  onGoToMarks: () => void;
  onStatsChange?: (stats: { total: number; present: number; absent: number; leave: number; rate: number }) => void;
  onAbsentSnapshotChange?: (snapshot: {
    absentStudents: StudentAttendanceRecord[];
    callLogs: Record<string, AbsenteeCallRecord>;
  }) => void;
}

export default function AutoSaveAttendancePanel({
  session,
  isAdmin,
  teacherIdentifier,
  myClassTeachers,
  attGrade,
  setAttGrade,
  attBranch,
  setAttBranch,
  initialFocusCallDesk = false,
  onGoToMarks,
  onStatsChange,
  onAbsentSnapshotChange,
}: AutoSaveAttendancePanelProps) {
  const [attDate, setAttDate] = useState<string>(() => localDateKey());
  const [attRecords, setAttRecords] = useState<StudentAttendanceRecord[]>([]);
  const [callLogs, setCallLogs] = useState<Record<string, AbsenteeCallRecord>>({});
  const [subView, setSubView] = useState<'rollcall' | 'calls'>(
    initialFocusCallDesk ? 'calls' : 'rollcall'
  );
  const [attSearch, setAttSearch] = useState('');
  const [attStatusFilter, setAttStatusFilter] = useState<'all' | 'Present' | 'Absent' | 'Leave'>('all');
  const [viewMode, setViewMode] = useState<'compact' | 'detailed'>('compact');

  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'syncing' | 'saved' | 'error'>('idle');
  const [lastSavedTime, setLastSavedTime] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [smsBanner, setSmsBanner] = useState<string>('');

  const isClassTeacher = isAdmin || myClassTeachers.length > 0;
  const isAttClass9or10 = attGrade === '9th' || attGrade === '10th';
  const callerName = session.teacherName || (isAdmin ? 'অ্যাডমিন' : 'শ্রেণি শিক্ষক');

  useEffect(() => {
    if (initialFocusCallDesk) {
      setSubView('calls');
    }
  }, [initialFocusCallDesk]);

  const latestRecordsRef = useRef<StudentAttendanceRecord[]>([]);
  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCloudSyncRef = useRef<boolean>(false);
  const contextRef = useRef({ date: attDate, grade: attGrade, branch: attBranch });

  const flushCloudSync = useCallback(() => {
    if (cloudSyncTimerRef.current) {
      clearTimeout(cloudSyncTimerRef.current);
      cloudSyncTimerRef.current = null;
    }
    if (!pendingCloudSyncRef.current || latestRecordsRef.current.length === 0) return;

    const ctx = contextRef.current;
    const res = saveClassTeacherDailyAttendance({
      session,
      date: ctx.date,
      grade: ctx.grade,
      branch: ctx.branch,
      records: latestRecordsRef.current,
      mode: 'auto',
      skipCloudSync: false,
    });
    pendingCloudSyncRef.current = false;

    if (res.success) {
      setAutoSaveState('saved');
      setLastSavedTime(res.savedTimeBn || '');
      setErrorMsg('');
    } else {
      setAutoSaveState('error');
      setErrorMsg(res.message);
    }
  }, [session]);

  // Flush cloud sync on unmount or visibilitychange
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden' && pendingCloudSyncRef.current) {
        flushCloudSync();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (pendingCloudSyncRef.current) flushCloudSync();
    };
  }, [flushCloudSync]);

  // Load attendance & call logs for current class & date
  useEffect(() => {
    if (pendingCloudSyncRef.current) flushCloudSync();
    contextRef.current = { date: attDate, grade: attGrade, branch: attBranch };

    const classKey = `${attGrade}-${attBranch}`;
    if (!isAdmin && !teacherRBACService.canTakeClassAttendance(teacherIdentifier, classKey)) {
      setAttRecords([]);
      latestRecordsRef.current = [];
      setCallLogs({});
      return;
    }
    const records = attendanceService.getAttendance(attDate, attGrade, attBranch);
    setAttRecords(records);
    latestRecordsRef.current = records;
    setCallLogs(getAbsenteeCallLogs(attDate, attGrade, attBranch));
    setAutoSaveState('idle');
    setErrorMsg('');
    setSmsBanner('');
  }, [isAdmin, teacherIdentifier, attDate, attGrade, attBranch, flushCloudSync]);

  const attStats = useMemo(() => {
    const present = attRecords.filter((r) => r.status === 'Present').length;
    const absent = attRecords.filter((r) => r.status === 'Absent').length;
    const leave = attRecords.filter((r) => r.status === 'Leave').length;
    const total = attRecords.length;
    const rate = total > 0 ? Math.round((present / total) * 100) : 0;
    return { total, present, absent, leave, rate };
  }, [attRecords]);

  const absentStudents = useMemo(
    () => attRecords.filter((r) => r.status === 'Absent'),
    [attRecords]
  );

  const calledAbsentCount = useMemo(
    () => absentStudents.filter((st) => Boolean(callLogs[st.id])).length,
    [absentStudents, callLogs]
  );

  useEffect(() => {
    onStatsChange?.(attStats);
  }, [attStats, onStatsChange]);

  useEffect(() => {
    if (attDate === localDateKey()) {
      onAbsentSnapshotChange?.({ absentStudents, callLogs });
    }
  }, [attDate, absentStudents, callLogs, onAbsentSnapshotChange]);

  // Instant 0ms local auto-save + 800ms debounced cloud sync
  const persistInstantAutoSave = useCallback(
    (nextRecords: StudentAttendanceRecord[], delayMs = 800) => {
      latestRecordsRef.current = nextRecords;
      setAttRecords(nextRecords);

      const ctx = contextRef.current;
      const localRes = saveClassTeacherDailyAttendance({
        session,
        date: ctx.date,
        grade: ctx.grade,
        branch: ctx.branch,
        records: nextRecords,
        mode: 'auto',
        skipCloudSync: true,
      });

      if (!localRes.success) {
        setAutoSaveState('error');
        setErrorMsg(localRes.message);
        return;
      }

      setErrorMsg('');
      setAutoSaveState('syncing');
      setLastSavedTime(localRes.savedTimeBn || '');
      pendingCloudSyncRef.current = true;

      if (cloudSyncTimerRef.current) clearTimeout(cloudSyncTimerRef.current);
      cloudSyncTimerRef.current = setTimeout(() => {
        flushCloudSync();
      }, delayMs);
    },
    [session, flushCloudSync]
  );

  const handleAttStatus = useCallback(
    (studentId: string, status: 'Present' | 'Absent' | 'Leave') => {
      const next = latestRecordsRef.current.map((st) =>
        st.id === studentId ? { ...st, status, reason: status === 'Present' ? '' : st.reason } : st
      );
      persistInstantAutoSave(next, 800);
    },
    [persistInstantAutoSave]
  );

  const handleAttReason = useCallback(
    (studentId: string, reason: string) => {
      const next = latestRecordsRef.current.map((st) => (st.id === studentId ? { ...st, reason } : st));
      persistInstantAutoSave(next, 600);
    },
    [persistInstantAutoSave]
  );

  const handleMarkAll = useCallback(
    (status: 'Present' | 'Absent') => {
      const next = latestRecordsRef.current.map((st) => ({ ...st, status, reason: '' }));
      persistInstantAutoSave(next, 400);
    },
    [persistInstantAutoSave]
  );

  const handleDialAbsentee = useCallback(
    (student: StudentAttendanceRecord, outcome: AbsenteeCallOutcome = 'যোগাযোগ হয়েছে') => {
      const updated = recordAbsenteeCall({
        date: attDate,
        grade: attGrade,
        branch: attBranch,
        studentId: student.id,
        studentName: student.name,
        phone: student.mobile,
        calledBy: callerName,
        outcome,
      });
      setCallLogs(updated);
    },
    [attDate, attGrade, attBranch, callerName]
  );

  const handleSetCallOutcome = useCallback(
    (student: StudentAttendanceRecord, outcome: AbsenteeCallOutcome) => {
      const updated = recordAbsenteeCall({
        date: attDate,
        grade: attGrade,
        branch: attBranch,
        studentId: student.id,
        studentName: student.name,
        phone: student.mobile,
        calledBy: callerName,
        outcome,
      });
      setCallLogs(updated);
      if (outcome === 'অসুস্থতা' || outcome === 'পারিবারিক কাজ') {
        handleAttReason(student.id, outcome);
      } else if (outcome === 'ছুটি নিয়েছে') {
        handleAttReason(student.id, 'ছুটির আবেদন');
      }
    },
    [attDate, attGrade, attBranch, callerName, handleAttReason]
  );

  const handleClearCallLog = useCallback(
    (studentId: string) => {
      const updated = clearAbsenteeCall(attDate, attGrade, attBranch, studentId);
      setCallLogs(updated);
    },
    [attDate, attGrade, attBranch]
  );

  const handleSendAbsentSms = () => {
    const absentees = attRecords.filter((r) => r.status === 'Absent' && sanitizeDialPhone(r.mobile).length >= 10);
    if (absentees.length === 0) {
      setSmsBanner('অনুপস্থিত শিক্ষার্থীদের কোনো বৈধ অভিভাবক মোবাইল নম্বর পাওয়া যায়নি।');
      setTimeout(() => setSmsBanner(''), 3000);
      return;
    }
    let sent = 0;
    absentees.forEach((st) => {
      try {
        smsService.sendSMS({
          recipient: sanitizeDialPhone(st.mobile),
          message: `প্রিয় অভিভাবক, আপনার সন্তান ${st.name} (${gradeLabel(attGrade)}, রোল ${st.roll}) আজ (${attDate}) বিদ্যালয়ে অনুপস্থিত রয়েছে।`,
          type: 'attendance_alert',
          targetAudience: 'individual',
          recipientName: st.name,
          studentId: st.id,
          class: attGrade,
          roll: String(st.roll),
        });
        sent++;
      } catch {
        // Skip failed item
      }
    });
    setSmsBanner(`${toBnDigit(sent)} জন অনুপস্থিত শিক্ষার্থীর অভিভাবককে SMS অ্যালার্ট পাঠানো হয়েছে।`);
    setTimeout(() => setSmsBanner(''), 4000);
  };

  const filteredAttRecords = useMemo(() => {
    const q = attSearch.trim().toLowerCase();
    return attRecords.filter((r) => {
      if (attStatusFilter !== 'all' && r.status !== attStatusFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        String(r.roll).toLowerCase().includes(q) ||
        String(r.mobile || '').includes(q)
      );
    });
  }, [attRecords, attSearch, attStatusFilter]);

  if (!isClassTeacher) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-[26px] p-6 border border-amber-200/90 dark:border-amber-800/60 text-center space-y-3.5 shadow-2xs">
        <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-amber-100 to-orange-100 dark:from-amber-950/60 dark:to-orange-950/40 text-amber-600 dark:text-amber-300 flex items-center justify-center border border-amber-200/60 dark:border-amber-800/50">
          <Lock className="w-7 h-7" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-black text-slate-900 dark:text-white">
            শুধুমাত্র শ্রেণি শিক্ষকের জন্য অনুমোদিত
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            আপনাকে বর্তমানে কোনো শ্রেণির <strong>শ্রেণি শিক্ষক (Class Teacher)</strong> হিসেবে নিযুক্ত করা হয়নি। শুধুমাত্র নির্ধারিত শ্রেণি শিক্ষক নিজ শ্রেণির দৈনিক হাজিরা গ্রহণ ও অনুপস্থিত অভিভাবককে কল করতে পারবেন।
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToMarks}
          className="w-full py-3 rounded-2xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white text-xs font-black cursor-pointer shadow-sm transition"
        >
          বরাদ্দকৃত বিষয়ের নম্বর এন্ট্রিতে যান →
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Top 2-Mode Switcher: Roll-Call vs Dedicated Absentee Call Desk */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs">
        <button
          type="button"
          onClick={() => setSubView('rollcall')}
          className={`py-2 px-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
            subView === 'rollcall'
              ? 'bg-[#0B5D3B] text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          <span>রোল-কল ({toBnDigit(attStats.total)})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('calls')}
          className={`py-2 px-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
            subView === 'calls'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <PhoneCall className="w-3.5 h-3.5" />
          <span>অনুপস্থিত কল ({toBnDigit(absentStudents.length)})</span>
        </button>
      </div>

      {/* Sticky Instant Auto-Save Status Bar */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-800 shadow-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          {autoSaveState === 'syncing' ? (
            <>
              <Loader2 className="w-3.5 h-3.5 text-[#0B5D3B] animate-spin shrink-0" />
              <span className="text-[11px] font-black text-[#0B5D3B] dark:text-emerald-300 truncate">
                অটো-সেভ ও সিঙ্ক হচ্ছে...
              </span>
            </>
          ) : autoSaveState === 'saved' ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-300 truncate">
                {typeof navigator !== 'undefined' && navigator.onLine === false
                  ? `অফলাইনে জমা ✓ ${lastSavedTime ? `(${lastSavedTime})` : ''}`
                  : `ক্লাউডে সংরক্ষিত ✓ ${lastSavedTime ? `(${lastSavedTime})` : ''}`}
              </span>
            </>
          ) : autoSaveState === 'error' ? (
            <>
              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span className="text-[11px] font-black text-rose-600 truncate">অনুমতি/সেভ ত্রুটি</span>
            </>
          ) : (
            <>
              <Cloud className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
              <span className="text-[11px] font-black text-slate-700 dark:text-slate-300 truncate">
                ১-ট্যাপ অটো-সেভ চালু ✓
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {subView === 'rollcall' && (
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setViewMode('compact')}
                title="দ্রুত ১-সারি রোল-কল"
                className={`p-1 rounded-md transition cursor-pointer ${
                  viewMode === 'compact'
                    ? 'bg-[#0B5D3B] text-white shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('detailed')}
                title="বিস্তারিত কার্ড ভিউ"
                className={`p-1 rounded-md transition cursor-pointer ${
                  viewMode === 'detailed'
                    ? 'bg-[#0B5D3B] text-white shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 text-[10.5px] font-black font-mono">
            {toBnDigit(attStats.rate)}%
          </span>
        </div>
      </div>

      {/* Date & Assigned Class Picker */}
      <div className="bg-white dark:bg-slate-900 rounded-[22px] p-3.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-3">
        <div className="grid grid-cols-12 gap-2">
          <div className="col-span-5">
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-1">তারিখ</label>
            <input
              type="date"
              value={attDate}
              onChange={(e) => setAttDate(e.target.value)}
              aria-label="হাজিরার তারিখ"
              className="w-full px-2.5 py-2 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11.5px] font-bold text-slate-900 dark:text-white outline-none focus:border-[#0B5D3B]"
            />
          </div>

          {!isAdmin ? (
            <div className="col-span-7">
              <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
                আমার শ্রেণি ({toBnDigit(myClassTeachers.length)}টি)
              </label>
              <select
                value={`${attGrade}-${attBranch}`}
                onChange={(e) => {
                  const parsed = parseClassTeacherClassId(e.target.value);
                  setAttGrade(parsed.grade);
                  setAttBranch(parsed.branch);
                }}
                aria-label="দায়িত্বপ্রাপ্ত শ্রেণি"
                className="w-full px-2.5 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11.5px] font-black text-[#064E3B] dark:text-emerald-200 outline-none focus:border-[#0B5D3B]"
              >
                {myClassTeachers.map((ct) => {
                  const p = parseClassTeacherClassId(ct.classId);
                  return (
                    <option key={ct.id} value={`${p.grade}-${p.branch}`}>
                      {gradeLabel(p.grade)} — {branchLabel(p.branch)}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : (
            <div className="col-span-7 grid grid-cols-2 gap-1.5">
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-1">শ্রেণি</label>
                <select
                  value={attGrade}
                  onChange={(e) => {
                    const g = e.target.value;
                    setAttGrade(g);
                    setAttBranch(g === '9th' || g === '10th' ? 'Science' : 'A');
                  }}
                  aria-label="শ্রেণি"
                  className="w-full px-2 py-2 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11.5px] font-bold"
                >
                  <option value="6th">৬ষ্ঠ</option>
                  <option value="7th">৭ম</option>
                  <option value="8th">৮ম</option>
                  <option value="9th">৯ম</option>
                  <option value="10th">১০ম</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 block mb-1">শাখা/বিভাগ</label>
                <select
                  value={attBranch}
                  onChange={(e) => setAttBranch(e.target.value)}
                  aria-label="শাখা"
                  className="w-full px-2 py-2 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11.5px] font-bold"
                >
                  {isAttClass9or10 ? (
                    <>
                      <option value="Science">বিজ্ঞান</option>
                      <option value="Humanities">মানবিক</option>
                      <option value="Commerce">ব্যবসায়</option>
                    </>
                  ) : (
                    <>
                      <option value="A">ক শাখা</option>
                      <option value="B">খ শাখা</option>
                      <option value="C">গ শাখা</option>
                    </>
                  )}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Stacked Progress Bar */}
        {attStats.total > 0 && (
          <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
            <div className="h-full bg-[#0B5D3B] transition-all" style={{ width: `${(attStats.present / attStats.total) * 100}%` }} />
            <div className="h-full bg-amber-400 transition-all" style={{ width: `${(attStats.leave / attStats.total) * 100}%` }} />
            <div className="h-full bg-rose-500 transition-all" style={{ width: `${(attStats.absent / attStats.total) * 100}%` }} />
          </div>
        )}

        {/* Filterable KPI Tiles */}
        <div className="grid grid-cols-4 gap-1.5 text-center">
          {(
            [
              { key: 'all', label: 'মোট', val: attStats.total, base: 'bg-[#F4F7F6] dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white', active: 'ring-2 ring-slate-900 dark:ring-white' },
              { key: 'Present', label: 'উপস্থিত', val: attStats.present, base: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-300', active: 'ring-2 ring-[#0B5D3B]' },
              { key: 'Absent', label: 'অনুপস্থিত', val: attStats.absent, base: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300', active: 'ring-2 ring-rose-500' },
              { key: 'Leave', label: 'ছুটি', val: attStats.leave, base: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300', active: 'ring-2 ring-amber-500' },
            ] as const
          ).map((tile) => (
            <button
              key={tile.key}
              type="button"
              onClick={() => {
                setAttStatusFilter(tile.key);
                if (tile.key === 'Absent' && subView === 'rollcall' && absentStudents.length > 0) {
                  setAttStatusFilter('Absent');
                }
              }}
              className={`p-2 rounded-xl border transition cursor-pointer ${tile.base} ${
                attStatusFilter === tile.key ? tile.active : ''
              }`}
            >
              <span className="text-sm font-black block font-mono leading-tight">{toBnDigit(tile.val)}</span>
              <span className="text-[9.5px] font-bold opacity-80">{tile.label}</span>
            </button>
          ))}
        </div>

        {subView === 'rollcall' && (
          <>
            {/* 1-Tap Bulk Actions */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleMarkAll('Present')}
                className="flex-1 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white text-[11px] font-black cursor-pointer flex items-center justify-center gap-1 shadow-2xs transition"
              >
                <Check className="w-3.5 h-3.5" />
                <span>সবাই উপস্থিত</span>
              </button>
              <button
                type="button"
                onClick={() => handleMarkAll('Absent')}
                className="flex-1 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-black cursor-pointer flex items-center justify-center gap-1 transition"
              >
                <X className="w-3.5 h-3.5" />
                <span>সবাই অনুপস্থিত</span>
              </button>
            </div>

            {absentStudents.length > 0 && (
              <button
                type="button"
                onClick={() => setSubView('calls')}
                className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 text-white text-[11px] font-black flex items-center justify-between gap-2 cursor-pointer shadow-sm transition"
              >
                <span className="flex items-center gap-1.5">
                  <PhoneCall className="w-3.5 h-3.5 text-[#F4B400]" />
                  <span>অনুপস্থিত শিক্ষার্থীদের অভিভাবককে কল করুন ({toBnDigit(absentStudents.length)} জন)</span>
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-white/20 text-[10px]">
                  কল {toBnDigit(calledAbsentCount)}/{toBnDigit(absentStudents.length)}
                </span>
              </button>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={attSearch}
                onChange={(e) => setAttSearch(e.target.value)}
                placeholder="রোল, নাম বা মোবাইল নম্বর খুঁজুন..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold outline-none focus:border-[#0B5D3B]"
              />
            </div>
          </>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {smsBanner && (
        <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{smsBanner}</span>
        </div>
      )}

      {/* VIEW A: DEDICATED ABSENTEE GUARDIAN PHONE CALL DESK */}
      {subView === 'calls' ? (
        <div className="space-y-3">
          {/* Absentee Call Progress Card */}
          <div className="rounded-[22px] bg-gradient-to-br from-rose-50 via-white to-emerald-50/40 dark:from-rose-950/35 dark:via-slate-900 dark:to-slate-900 p-4 border border-rose-200/80 dark:border-rose-800/60 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <PhoneCall className="w-4 h-4 text-rose-600" />
                  <span>অনুপস্থিত শিক্ষার্থী কল ডেস্ক</span>
                </h3>
                <p className="text-[10.5px] font-semibold text-slate-500 mt-0.5">
                  অনুপস্থিত {toBnDigit(absentStudents.length)} জন • কল সম্পন্ন {toBnDigit(calledAbsentCount)} জন
                </p>
              </div>
              {absentStudents.length > 0 && (
                <button
                  type="button"
                  onClick={handleSendAbsentSms}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-[#F4B400] text-[10px] font-black flex items-center gap-1 cursor-pointer shrink-0 transition"
                >
                  <MessageSquare className="w-3 h-3" />
                  <span>সবাইকে SMS</span>
                </button>
              )}
            </div>

            {absentStudents.length > 0 && (
              <div className="w-full h-2 rounded-full bg-rose-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#0B5D3B] to-emerald-400 transition-all duration-500"
                  style={{
                    width: `${Math.round((calledAbsentCount / absentStudents.length) * 100)}%`,
                  }}
                />
              </div>
            )}
          </div>

          {absentStudents.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-[24px] p-7 border border-emerald-200/80 dark:border-emerald-800/60 text-center space-y-2 shadow-2xs">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h4 className="text-xs font-black text-slate-900 dark:text-white">
                এই তারিখে কোনো শিক্ষার্থী অনুপস্থিত নেই!
              </h4>
              <p className="text-[11px] text-slate-500">
                রোল-কল ট্যাবে কাউকে অনুপস্থিত (অ) মার্ক করলেই অভিভাবককে কল করার জন্য এখানে তালিকা তৈরি হবে।
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {absentStudents.map((st) => {
                const dialNumber = sanitizeDialPhone(st.mobile);
                const callLog = callLogs[st.id];
                return (
                  <div
                    key={st.id}
                    className={`rounded-[22px] p-3.5 border shadow-2xs space-y-2.5 transition ${
                      callLog
                        ? 'bg-emerald-50/45 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/70'
                        : 'bg-white dark:bg-slate-900 border-rose-200/90 dark:border-rose-800/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-xl font-mono font-black text-xs flex items-center justify-center shrink-0 ${
                            callLog
                              ? 'bg-[#0B5D3B] text-white'
                              : 'bg-rose-600 text-white'
                          }`}
                        >
                          {st.roll}
                        </span>
                        <div className="min-w-0">
                          <h4 className="text-xs font-black text-slate-900 dark:text-white truncate">
                            {st.name}
                          </h4>
                          <p className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                            অভিভাবক: {st.guardian || 'উল্লেখ নেই'}
                          </p>
                          <p className="text-[11px] font-mono font-black text-[#0B5D3B] dark:text-emerald-400">
                            {st.mobile || 'মোবাইল নম্বর সংযুক্ত নেই'}
                          </p>
                        </div>
                      </div>

                      {callLog ? (
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-[#0B5D3B] dark:text-emerald-300 text-[9.5px] font-black">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>কল হয়েছে ({callLog.calledTimeBn})</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleClearCallLog(st.id)}
                            className="inline-flex items-center gap-1 text-[9.5px] font-bold text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>রিসেট</span>
                          </button>
                        </div>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[9.5px] font-black shrink-0">
                          কল বাকি
                        </span>
                      )}
                    </div>

                    {/* Primary Big 1-Tap Dial Button */}
                    <div className="flex items-center gap-2">
                      {dialNumber ? (
                        <a
                          href={`tel:${dialNumber}`}
                          onClick={() => handleDialAbsentee(st, callLog?.outcome || 'যোগাযোগ হয়েছে')}
                          className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#064E3B] via-[#0B5D3B] to-[#0D6E52] hover:from-[#043927] hover:to-[#0B5D3B] text-white text-xs font-black flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.99]"
                        >
                          <PhoneCall className="w-4 h-4 text-[#F4B400]" />
                          <span>{callLog ? 'পুনরায় কল করুন' : 'অভিভাবককে কল করুন'}</span>
                        </a>
                      ) : (
                        <div className="flex-1 py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 text-[11px] font-bold text-center">
                          বৈধ ফোন নম্বর পাওয়া যায়নি
                        </div>
                      )}
                    </div>

                    {/* Quick Call Outcome / Follow-up Reason Chips */}
                    <div className="space-y-1">
                      <span className="text-[9.5px] font-bold text-slate-400 block">
                        কলের ফলাফল / কারণ নির্বাচন করুন:
                      </span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {ABSENTEE_CALL_OUTCOMES.map((outcome) => {
                          const active = callLog?.outcome === outcome;
                          return (
                            <button
                              key={outcome}
                              type="button"
                              onClick={() => handleSetCallOutcome(st, outcome)}
                              className={`px-2 py-1 rounded-lg text-[9.5px] font-black border transition cursor-pointer ${
                                active
                                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                                  : 'bg-[#F4F7F6] dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-400'
                              }`}
                            >
                              {outcome}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* VIEW B: ROLL-CALL LIST */
        filteredAttRecords.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-[22px] p-6 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 font-bold">
            {attRecords.length === 0 ? 'এই শ্রেণিতে কোনো শিক্ষার্থী নিবন্ধিত নেই।' : 'নির্বাচিত ফিল্টারে কোনো শিক্ষার্থী নেই।'}
          </div>
        ) : viewMode === 'compact' ? (
          <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2 bg-[#F4F7F6] dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 text-[10px] font-black text-slate-600 dark:text-slate-300">
              <span>রোল ও শিক্ষার্থী</span>
              <span>কল · উ · অ · ছু</span>
            </div>
            <div>
              {filteredAttRecords.map((st) => (
                <FastAttRow
                  key={st.id}
                  st={st}
                  viewMode="compact"
                  callLog={callLogs[st.id]}
                  onStatus={handleAttStatus}
                  onReason={handleAttReason}
                  onDialAbsentee={handleDialAbsentee}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredAttRecords.map((st) => (
              <FastAttRow
                key={st.id}
                st={st}
                viewMode="detailed"
                callLog={callLogs[st.id]}
                onStatus={handleAttStatus}
                onReason={handleAttReason}
                onDialAbsentee={handleDialAbsentee}
              />
            ))}
          </div>
        )
      )}
    </div>
  );
}

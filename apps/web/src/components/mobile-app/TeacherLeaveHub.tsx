'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { UserSession } from '@/services/teacherAuthService';
import { TeacherRecord } from '@/services/teacherRBACService';
import {
  LEAVE_TYPE_LABELS,
  LeaveApplication,
  LeaveType,
  leaveService,
} from '@/services/leaveService';
import { localDateKey } from '@/lib/dateUtils';

const toBnDigit = (num: number | string) => {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/[0-9]/g, (d) => bn[parseInt(d, 10)]);
};

const SHORT_LEAVE_LABELS: Record<LeaveType, string> = {
  casual: 'নৈমিত্তিক',
  medical: 'চিকিৎসা',
  emergency: 'জরুরি',
  earned: 'অর্জিত',
  maternity: 'মাতৃত্বকালীন',
};

function offsetDateKey(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return localDateKey(d);
}

interface TeacherLeaveHubProps {
  session: UserSession;
  isAdmin: boolean;
  teacherProfile: TeacherRecord | null;
  teacherIdentifier: string;
  onLeavesChanged?: (leaves: LeaveApplication[]) => void;
}

export default function TeacherLeaveHub({
  session,
  isAdmin,
  teacherProfile,
  teacherIdentifier,
  onLeavesChanged,
}: TeacherLeaveHubProps) {
  const displayName =
    teacherProfile?.name || session.teacherName || (isAdmin ? 'প্রধান শিক্ষক / অ্যাডমিন' : 'শিক্ষক');
  const displayDesignation =
    teacherProfile?.designation || (isAdmin ? 'প্রশাসনিক প্যানেল' : 'সহকারী শিক্ষক');

  const [myLeaves, setMyLeaves] = useState<LeaveApplication[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');

  const [leaveType, setLeaveType] = useState<LeaveType>('casual');
  const [leaveStart, setLeaveStart] = useState<string>(() => localDateKey());
  const [leaveEnd, setLeaveEnd] = useState<string>(() => localDateKey());
  const [leaveReason, setLeaveReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadLeaves = useCallback(() => {
    const list = isAdmin
      ? leaveService.getLeaves()
      : leaveService.getTeacherLeaves(teacherIdentifier || displayName);
    setMyLeaves(list);
    onLeavesChanged?.(list);
  }, [isAdmin, teacherIdentifier, displayName, onLeavesChanged]);

  useEffect(() => {
    loadLeaves();
    const unsub = leaveService.subscribe(loadLeaves);
    return () => unsub();
  }, [loadLeaves]);

  const computedDays = useMemo(() => {
    const s = new Date(leaveStart);
    const e = new Date(leaveEnd);
    if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return 1;
    return Math.floor((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  }, [leaveStart, leaveEnd]);

  const stats = useMemo(() => {
    const total = myLeaves.length;
    const approved = myLeaves.filter((l) => l.status === 'approved').length;
    const pending = myLeaves.filter((l) => l.status === 'pending').length;
    const rejected = myLeaves.filter((l) => l.status === 'rejected').length;
    return { total, approved, pending, rejected };
  }, [myLeaves]);

  const filteredLeaves = useMemo(() => {
    if (statusFilter === 'all') return myLeaves;
    return myLeaves.filter((l) => l.status === statusFilter);
  }, [myLeaves, statusFilter]);

  const applyQuickPreset = (startOffset: number, durationDays: number) => {
    const start = offsetDateKey(startOffset);
    const end = offsetDateKey(startOffset + durationDays - 1);
    setLeaveStart(start);
    setLeaveEnd(end);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (leaveEnd < leaveStart) {
      setFeedback({ type: 'error', text: 'শেষের তারিখ শুরুর তারিখের আগে হতে পারবে না।' });
      return;
    }

    const res = leaveService.submitLeave({
      teacherId: session.teacherId || teacherProfile?.id || 'TCH-SELF',
      teacherName: displayName,
      designation: displayDesignation,
      leaveType,
      startDate: leaveStart,
      endDate: leaveEnd,
      totalDays: computedDays,
      reason: leaveReason.trim(),
    });

    if (res.success) {
      setLeaveReason('');
      setFeedback({ type: 'success', text: res.message });
      loadLeaves();
      setTimeout(() => setFeedback(null), 4000);
    } else {
      setFeedback({ type: 'error', text: res.message });
    }
  };

  const handleCancelLeave = (leaveId: string) => {
    const res = leaveService.cancelLeave(leaveId, session.teacherId || teacherProfile?.id || displayName);
    setFeedback({ type: res.success ? 'success' : 'error', text: res.message });
    if (res.success) {
      loadLeaves();
      setTimeout(() => setFeedback(null), 3500);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top 3 KPI Summary Pills */}
      <div className="grid grid-cols-3 gap-2">
        <div className="p-3 rounded-[20px] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs text-center">
          <span className="text-lg font-black font-mono text-slate-900 dark:text-white block leading-tight">
            {toBnDigit(stats.total)}
          </span>
          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">মোট আবেদন</span>
        </div>
        <div className="p-3 rounded-[20px] bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 shadow-2xs text-center">
          <span className="text-lg font-black font-mono text-[#0B5D3B] dark:text-emerald-300 block leading-tight">
            {toBnDigit(stats.approved)}
          </span>
          <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">অনুমোদিত</span>
        </div>
        <div className="p-3 rounded-[20px] bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 shadow-2xs text-center">
          <span className="text-lg font-black font-mono text-amber-700 dark:text-amber-300 block leading-tight">
            {toBnDigit(stats.pending)}
          </span>
          <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">অপেক্ষমাণ</span>
        </div>
      </div>

      {/* Figma Leave Composer Card */}
      <form
        onSubmit={handleSubmit}
        className="rounded-[24px] bg-white dark:bg-slate-900 p-4 border border-slate-200/90 dark:border-slate-800 shadow-[0_8px_24px_-14px_rgba(15,23,42,0.1)] space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
            <CalendarClock className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
            <span>নতুন ছুটির আবেদন</span>
          </h3>
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black">
            মোট {toBnDigit(computedDays)} দিন
          </span>
        </div>

        {/* Visual Leave Type Selector Chips */}
        <div className="space-y-1.5">
          <label className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400 block">
            ছুটির ধরন নির্বাচন করুন
          </label>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(SHORT_LEAVE_LABELS) as LeaveType[]).map((typeKey) => {
              const active = leaveType === typeKey;
              return (
                <button
                  key={typeKey}
                  type="button"
                  onClick={() => setLeaveType(typeKey)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black border transition cursor-pointer ${
                    active
                      ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-2xs'
                      : 'bg-[#F4F7F6] dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-300'
                  }`}
                >
                  {SHORT_LEAVE_LABELS[typeKey]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Date Presets */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { label: 'আজ (১ দিন)', offset: 0, days: 1 },
              { label: 'আগামীকাল', offset: 1, days: 1 },
              { label: '২ দিন', offset: 0, days: 2 },
              { label: '৩ দিন', offset: 0, days: 3 },
            ] as const
          ).map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyQuickPreset(preset.offset, preset.days)}
              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-slate-700 dark:text-slate-300 hover:text-[#0B5D3B] text-[10px] font-extrabold shrink-0 cursor-pointer transition"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Start & End Date Inputs */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
              শুরুর তারিখ
            </label>
            <input
              type="date"
              required
              value={leaveStart}
              onChange={(e) => {
                setLeaveStart(e.target.value);
                if (e.target.value > leaveEnd) setLeaveEnd(e.target.value);
              }}
              aria-label="ছুটি শুরুর তারিখ"
              className="w-full px-3 py-2.5 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white outline-none focus:bg-white focus:border-[#0B5D3B]"
            />
          </div>
          <div>
            <label className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
              শেষ তারিখ
            </label>
            <input
              type="date"
              required
              min={leaveStart}
              value={leaveEnd}
              onChange={(e) => setLeaveEnd(e.target.value)}
              aria-label="ছুটি শেষের তারিখ"
              className="w-full px-3 py-2.5 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white outline-none focus:bg-white focus:border-[#0B5D3B]"
            />
          </div>
        </div>

        {/* Leave Reason */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
              ছুটির সুনির্দিষ্ট কারণ
            </label>
            <span className="text-[9.5px] font-semibold text-slate-400">
              কমপক্ষে ৫ অক্ষর
            </span>
          </div>
          <textarea
            rows={3}
            required
            value={leaveReason}
            onChange={(e) => setLeaveReason(e.target.value)}
            placeholder="যেমন: জ্বরের কারণে চিকিৎসকের পরামর্শে ২ দিন বিশ্রামে থাকা প্রয়োজন..."
            className="w-full px-3 py-2.5 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-900 dark:text-white outline-none focus:bg-white focus:border-[#0B5D3B]"
          />
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-2xl text-xs font-bold flex items-start gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <button
          type="submit"
          className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#064E3B] via-[#0B5D3B] to-[#0D6E52] hover:from-[#043927] hover:to-[#0B5D3B] text-white text-xs font-black flex items-center justify-center gap-2 shadow-md shadow-emerald-950/15 transition active:scale-[0.99] cursor-pointer"
        >
          <Send className="w-3.5 h-3.5 text-[#F4B400]" />
          <span>প্রধান শিক্ষক বরাবর আবেদন পাঠান ({toBnDigit(computedDays)} দিন)</span>
        </button>
      </form>

      {/* Applications History Card */}
      <div className="rounded-[24px] bg-white dark:bg-slate-900 p-4 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
            <span>আমার ছুটির ইতিহাস</span>
          </h4>
          <span className="text-[10px] font-black text-slate-400">{toBnDigit(myLeaves.length)}টি</span>
        </div>

        {/* Status Filter Pills */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#F4F7F6] dark:bg-slate-950">
          {(
            [
              { id: 'all', label: 'সব' },
              { id: 'pending', label: 'অপেক্ষমাণ' },
              { id: 'approved', label: 'অনুমোদিত' },
              { id: 'rejected', label: 'প্রত্যাখ্যাত' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`py-1.5 rounded-lg text-[10px] font-black transition cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-[#0B5D3B] text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {filteredLeaves.length === 0 ? (
          <div className="py-7 px-4 text-center rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-dashed border-slate-200 dark:border-slate-800">
            <p className="text-xs font-bold text-slate-500">কোনো ছুটির আবেদন পাওয়া যায়নি</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredLeaves.map((lv) => (
              <div
                key={lv.id}
                className="p-3.5 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                      {LEAVE_TYPE_LABELS[lv.leaveType] || lv.leaveType}
                    </p>
                    <p className="text-[10.5px] font-semibold text-slate-500 flex items-center gap-1 mt-0.5">
                      <Calendar className="w-3 h-3 text-[#0B5D3B] shrink-0" />
                      <span>
                        {lv.startDate} → {lv.endDate} ({toBnDigit(lv.totalDays)} দিন)
                      </span>
                    </p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black shrink-0 ${
                      lv.status === 'approved'
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                        : lv.status === 'rejected'
                        ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                        : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {lv.status === 'approved' ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : lv.status === 'rejected' ? (
                      <XCircle className="w-3 h-3" />
                    ) : (
                      <Clock className="w-3 h-3" />
                    )}
                    <span>
                      {lv.status === 'approved'
                        ? 'অনুমোদিত'
                        : lv.status === 'rejected'
                        ? 'প্রত্যাখ্যাত'
                        : 'অপেক্ষমাণ'}
                    </span>
                  </span>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {lv.reason}
                </p>

                {lv.remarks && (
                  <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[10.5px] text-slate-600 dark:text-slate-300">
                    <strong className="text-[#0B5D3B] dark:text-emerald-400">মন্তব্য:</strong> {lv.remarks}
                  </div>
                )}

                {lv.status === 'pending' && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleCancelLeave(lv.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800 text-[10px] font-black cursor-pointer transition"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>আবেদন প্রত্যাহার</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

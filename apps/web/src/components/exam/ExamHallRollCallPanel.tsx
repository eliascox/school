'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Printer,
  RotateCcw,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { SeatPlanEntry } from '@/services/examSeatPlanService';
import type { RoomDoorSummary } from '@/lib/seatPlanUtils';
import { formatSeatGradeShort, toBanglaDigits } from '@/lib/seatPlanUtils';
import {
  type ExamHallRollStatus,
  type ExamHallRoomRollCall,
  summarizeRoomRollCall,
} from '@/lib/seatPlanRollCallUtils';
import { examHallRollCallService } from '@/services/examHallRollCallService';
import { showToast } from '@/components/ui/ToastProvider';

interface ExamHallRollCallPanelProps {
  examId: string;
  examTitle: string;
  summaries: RoomDoorSummary[];
  entriesByRoom: Map<string, SeatPlanEntry[]>;
  activeRoomId: string;
  setActiveRoomId: (roomId: string) => void;
  rollDate: string;
  setRollDate: (v: string) => void;
  rollShift: 'Morning' | 'Afternoon';
  setRollShift: (v: 'Morning' | 'Afternoon') => void;
  rollCallByRoomId: Map<string, ExamHallRoomRollCall>;
  onRollCallUpdated: () => void;
  onPrintAttendance: (mode: 'filled' | 'blank') => void;
}

export function ExamHallRollCallPanel({
  examId,
  examTitle,
  summaries,
  entriesByRoom,
  activeRoomId,
  setActiveRoomId,
  rollDate,
  setRollDate,
  rollShift,
  setRollShift,
  rollCallByRoomId,
  onRollCallUpdated,
  onPrintAttendance,
}: ExamHallRollCallPanelProps) {
  const [copiedAbsent, setCopiedAbsent] = useState(false);

  const selectedRoom = useMemo(
    () => summaries.find((s) => s.roomId === activeRoomId) || summaries[0] || null,
    [summaries, activeRoomId]
  );

  const roomEntries = useMemo(
    () => (selectedRoom ? entriesByRoom.get(selectedRoom.roomId) || [] : []),
    [selectedRoom, entriesByRoom]
  );

  const currentRollCall = selectedRoom ? rollCallByRoomId.get(selectedRoom.roomId) || null : null;
  const stats = useMemo(
    () => summarizeRoomRollCall(roomEntries, currentRollCall),
    [roomEntries, currentRollCall]
  );

  if (!selectedRoom) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-10 text-center text-xs font-bold text-slate-500 border border-slate-200 dark:border-slate-800">
        হল রোল কল করার আগে প্রথমে &ldquo;সেটআপ ও হল ম্যাপ&rdquo; ট্যাব থেকে সিট প্ল্যান তৈরি করুন।
      </div>
    );
  }

  const handleMarkAllPresent = () => {
    examHallRollCallService.markAllRoomPresent({
      examId,
      examTitle,
      date: rollDate,
      shift: rollShift,
      roomId: selectedRoom.roomId,
      roomNo: selectedRoom.roomNo,
      roomName: selectedRoom.roomName,
      roomEntries,
      subjectName: currentRollCall?.subjectName,
      invigilatorName: currentRollCall?.invigilatorName,
    });
    onRollCallUpdated();
    showToast(`কক্ষ ${selectedRoom.roomNo}-এর সকল পরীক্ষার্থীকে উপস্থিত মার্ক করা হয়েছে।`, 'success');
  };

  const handleStatusChange = (seat: SeatPlanEntry, status: ExamHallRollStatus) => {
    examHallRollCallService.setStudentRollEntry({
      examId,
      examTitle,
      date: rollDate,
      shift: rollShift,
      roomId: selectedRoom.roomId,
      roomNo: selectedRoom.roomNo,
      roomName: selectedRoom.roomName,
      seat,
      status,
    });
    onRollCallUpdated();
  };

  const handleSerialChange = (seat: SeatPlanEntry, scriptSerial: string) => {
    examHallRollCallService.setStudentRollEntry({
      examId,
      examTitle,
      date: rollDate,
      shift: rollShift,
      roomId: selectedRoom.roomId,
      roomNo: selectedRoom.roomNo,
      roomName: selectedRoom.roomName,
      seat,
      scriptSerial,
    });
    onRollCallUpdated();
  };

  const handleMetaUpdate = (patch: { subjectName?: string; invigilatorName?: string }) => {
    examHallRollCallService.updateRoomMeta({
      examId,
      examTitle,
      date: rollDate,
      shift: rollShift,
      roomId: selectedRoom.roomId,
      roomNo: selectedRoom.roomNo,
      roomName: selectedRoom.roomName,
      subjectName: patch.subjectName !== undefined ? patch.subjectName : currentRollCall?.subjectName,
      invigilatorName:
        patch.invigilatorName !== undefined
          ? patch.invigilatorName
          : currentRollCall?.invigilatorName,
    });
    onRollCallUpdated();
  };

  const handleCopyAbsentRolls = async () => {
    if (stats.absentRolls.length === 0) return;
    const text = `কক্ষ নং ${selectedRoom.roomNo} (${rollDate}, ${rollShift === 'Morning' ? 'সকাল' : 'বিকাল'}) — অনুপস্থিত রোল: ${stats.absentRolls.join(', ')}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAbsent(true);
      setTimeout(() => setCopiedAbsent(false), 2000);
      showToast('অনুপস্থিত রোল নম্বর তালিকা কপি হয়েছে!', 'success');
    } catch {
      showToast('কপি করা যায়নি।', 'error');
    }
  };

  const handleResetRoom = () => {
    examHallRollCallService.clearRoomRollCall(examId, rollDate, rollShift, selectedRoom.roomId);
    onRollCallUpdated();
    showToast(`কক্ষ ${selectedRoom.roomNo}-এর আজকের রোল কল রিসেট হয়েছে।`, 'info');
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      {/* Room & Session Selector Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {summaries.map((rm) => {
              const active = rm.roomId === selectedRoom.roomId;
              const rmRoll = rollCallByRoomId.get(rm.roomId);
              const rmSummary = summarizeRoomRollCall(entriesByRoom.get(rm.roomId) || [], rmRoll);
              return (
                <button
                  key={rm.roomId}
                  type="button"
                  onClick={() => setActiveRoomId(rm.roomId)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#0B5D3B] text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <span>কক্ষ {rm.roomNo}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] ${
                      active ? 'bg-white/20 text-white' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {toBanglaDigits(rmSummary.present)}/{toBanglaDigits(rmSummary.total)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleMarkAllPresent}
              className="px-3 py-1.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition shadow-2xs"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>সবাইকে উপস্থিত করুন</span>
            </button>
            <button
              type="button"
              onClick={() => onPrintAttendance('filled')}
              className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>পূরণকৃত হাজিরা প্রিন্ট</span>
            </button>
            <button
              type="button"
              onClick={() => onPrintAttendance('blank')}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>ফাঁকা হাজিরা প্রিন্ট</span>
            </button>
            {currentRollCall && (
              <button
                type="button"
                onClick={handleResetRoom}
                title="এই কক্ষের রোল কল মুছুন"
                className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 hover:bg-rose-100 cursor-pointer transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Date, Shift, Subject & Invigilator Meta Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label htmlFor="df-b1e6bc-1" className="block text-[10.5px] font-black text-slate-500 mb-1">পরীক্ষার তারিখ</label>
            <input id="df-b1e6bc-1"
              type="date"
              value={rollDate}
              onChange={(e) => setRollDate(e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
            />
          </div>
          <div>
            <label htmlFor="df-b1e6bc-2" className="block text-[10.5px] font-black text-slate-500 mb-1">শিফট</label>
            <select id="df-b1e6bc-2"
              value={rollShift}
              onChange={(e) => setRollShift(e.target.value as 'Morning' | 'Afternoon')}
              className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
            >
              <option value="Morning">সকাল (Morning)</option>
              <option value="Afternoon">বিকাল (Afternoon)</option>
            </select>
          </div>
          <div>
            <label htmlFor="df-b1e6bc-3" className="block text-[10.5px] font-black text-slate-500 mb-1">বিষয়ের নাম (প্রিন্টে দেখাবে)</label>
            <input id="df-b1e6bc-3"
              type="text"
              value={currentRollCall?.subjectName || ''}
              onChange={(e) => handleMetaUpdate({ subjectName: e.target.value })}
              placeholder="যেমন: গণিত / বাংলা ১ম পত্র"
              className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
            />
          </div>
          <div>
            <label htmlFor="df-b1e6bc-4" className="block text-[10.5px] font-black text-slate-500 mb-1">পরিদর্শকের নাম</label>
            <input id="df-b1e6bc-4"
              type="text"
              value={currentRollCall?.invigilatorName || ''}
              onChange={(e) => handleMetaUpdate({ invigilatorName: e.target.value })}
              placeholder="দায়িত্বপ্রাপ্ত শিক্ষকের নাম"
              className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
            />
          </div>
        </div>

        {/* Live Roll Call KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 text-center">
            <div className="text-[10px] font-bold text-slate-500">মোট পরীক্ষার্থী</div>
            <div className="text-base font-black text-slate-900 dark:text-white">{toBanglaDigits(stats.total)}</div>
          </div>
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-2.5 text-center">
            <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">উপস্থিত ({toBanglaDigits(stats.presentPct)}%)</div>
            <div className="text-base font-black text-[#0B5D3B] dark:text-emerald-200">{toBanglaDigits(stats.present)}</div>
          </div>
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-2.5 text-center">
            <div className="text-[10px] font-bold text-rose-700 dark:text-rose-300">অনুপস্থিত</div>
            <div className="text-base font-black text-rose-700 dark:text-rose-200">{toBanglaDigits(stats.absent)}</div>
          </div>
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-2.5 text-center">
            <div className="text-[10px] font-bold text-amber-800 dark:text-amber-300">বহিষ্কৃত</div>
            <div className="text-base font-black text-amber-900 dark:text-amber-200">{toBanglaDigits(stats.expelled)}</div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 text-center col-span-2 sm:col-span-1">
            <div className="text-[10px] font-bold text-slate-500">বাকি আছে</div>
            <div className="text-base font-black text-slate-700 dark:text-slate-300">{toBanglaDigits(stats.unmarked)}</div>
          </div>
        </div>

        {/* Absent Roll Quick Copy Banner */}
        {stats.absentRolls.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-900 dark:text-rose-200">
            <div>
              অনুপস্থিত রোল ({toBanglaDigits(stats.absentRolls.length)} জন):{' '}
              <span className="font-mono font-black">
                {stats.absentRolls.map((r) => toBanglaDigits(r)).join(', ')}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyAbsentRolls}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-[11px] font-black text-rose-700 dark:text-rose-300 inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedAbsent ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedAbsent ? 'কপি হয়েছে' : 'অনুপস্থিত রোল কপি'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Interactive Room Examinee Roll Call Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              {selectedRoom.roomName} (কক্ষ নং {selectedRoom.roomNo}) — রোল কল তালিকা
            </h3>
          </div>
          <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            অটো-সেভ ও ক্লাউড সিঙ্ক চালু ✓
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 font-black border-b border-slate-200 dark:border-slate-800">
                <th className="px-3 py-2.5 text-center w-10">ক্র.</th>
                <th className="px-3 py-2.5 text-center w-28">সারি ও বেঞ্চ</th>
                <th className="px-3 py-2.5 text-center w-20">রোল</th>
                <th className="px-3 py-2.5 text-left">পরীক্ষার্থীর নাম ও শ্রেণি</th>
                <th className="px-3 py-2.5 text-center w-44">হাজিরা অবস্থা</th>
                <th className="px-3 py-2.5 text-left w-36">খাতার ক্রমিক (ঐচ্ছিক)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {roomEntries.map((seat, idx) => {
                const entry = currentRollCall?.entries?.[seat.studentId];
                const status = entry?.status;
                return (
                  <tr
                    key={seat.id}
                    className={
                      status === 'absent'
                        ? 'bg-rose-50/50 dark:bg-rose-950/20'
                        : status === 'expelled'
                          ? 'bg-amber-50/50 dark:bg-amber-950/20'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="px-3 py-2 text-center font-bold text-slate-500">
                      {toBanglaDigits(idx + 1)}
                    </td>
                    <td className="px-3 py-2 text-center font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      সারি {toBanglaDigits(seat.colIndex)} · বেঞ্চ #{toBanglaDigits(seat.benchNo)} ({seat.seatPosition})
                    </td>
                    <td className="px-3 py-2 text-center font-black text-slate-900 dark:text-white">
                      {toBanglaDigits(seat.roll)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-black text-slate-900 dark:text-white">{seat.studentName}</div>
                      <div className="text-[10.5px] font-bold text-slate-500">
                        {formatSeatGradeShort(seat.grade)}
                        {seat.group && seat.group !== 'সাধারণ' ? ` · ${seat.group}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleStatusChange(seat, 'present')}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer inline-flex items-center gap-1 ${
                            status === 'present'
                              ? 'bg-[#0B5D3B] text-white shadow-xs'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-50'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>উ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(seat, 'absent')}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer inline-flex items-center gap-1 ${
                            status === 'absent'
                              ? 'bg-rose-600 text-white shadow-xs'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-50'
                          }`}
                        >
                          <XCircle className="w-3 h-3" />
                          <span>অ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(seat, 'expelled')}
                          title="বহিষ্কৃত"
                          className={`px-2 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer inline-flex items-center gap-1 ${
                            status === 'expelled'
                              ? 'bg-amber-600 text-white shadow-xs'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-amber-50'
                          }`}
                        >
                          <ShieldAlert className="w-3 h-3" />
                          <span>ব</span>
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={entry?.scriptSerial || ''}
                        onChange={(e) => handleSerialChange(seat, e.target.value)}
                        disabled={status === 'absent'}
                        placeholder={status === 'absent' ? 'অনুপস্থিত' : 'খাতার নং'}
                        className="w-full px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white disabled:opacity-45 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

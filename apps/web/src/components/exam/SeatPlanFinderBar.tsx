'use client';

import React, { useMemo, useState } from 'react';
import { Building2, MapPin, Scissors, Search, UserCheck, X } from 'lucide-react';
import type { ExamHallRoom, SeatPlanEntry } from '@/services/examSeatPlanService';
import { formatSeatGradeShort, toBanglaDigits } from '@/lib/seatPlanUtils';
import { searchSeatPlanEntries } from '@/lib/seatPlanRollCallUtils';

const POS_LABEL_BN: Record<'L' | 'M' | 'R', string> = {
  L: 'বাম পাশ',
  M: 'মাঝখান',
  R: 'ডান পাশ',
};

interface SeatPlanFinderBarProps {
  examSeats: SeatPlanEntry[];
  roomsById: Map<string, ExamHallRoom>;
  studentUidById: Map<string, string>;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  onJumpToRoomMap: (seat: SeatPlanEntry) => void;
  onJumpToRoomStickers: (roomId: string) => void;
  onJumpToRoomRollCall: (roomId: string) => void;
}

export function SeatPlanFinderBar({
  examSeats,
  roomsById,
  studentUidById,
  searchQuery,
  setSearchQuery,
  onJumpToRoomMap,
  onJumpToRoomStickers,
  onJumpToRoomRollCall,
}: SeatPlanFinderBarProps) {
  const [gradeFilter, setGradeFilter] = useState<string>('all');

  const matches = useMemo(
    () =>
      searchSeatPlanEntries(examSeats, {
        query: searchQuery,
        gradeFilter,
        studentUidById,
      }),
    [examSeats, searchQuery, gradeFilter, studentUidById]
  );

  if (examSeats.length === 0) return null;

  const hasQuery = searchQuery.trim().length > 0;

  return (
    <div className="mb-4 bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 shadow-xs p-3 sm:p-3.5 space-y-2.5 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 text-xs font-black text-[#0B5D3B] dark:text-emerald-300 shrink-0 pr-1">
          <MapPin className="w-4 h-4 shrink-0" />
          <span>কোন কক্ষে সিট?</span>
        </div>

        <select
          aria-label="শ্রেণি ফিল্টার"
          value={gradeFilter}
          onChange={(e) => setGradeFilter(e.target.value)}
          className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
        >
          <option value="all">সব শ্রেণি</option>
          <option value="6th">৬ষ্ঠ শ্রেণি</option>
          <option value="7th">৭ম শ্রেণি</option>
          <option value="8th">৮ম শ্রেণি</option>
          <option value="9th">৯ম শ্রেণি</option>
          <option value="10th">১০ম শ্রেণি</option>
        </select>

        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="রোল নম্বর, শিক্ষার্থীর নাম বা ইউনিক আইডি (যেমন: ০৫, রহিম, 2606005)..."
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30 focus:border-[#0B5D3B]"
          />
          {hasQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="সার্চ মুছুন"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {hasQuery && (
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-black text-[#0B5D3B] dark:text-emerald-300 shrink-0">
            পাওয়া গেছে: {toBanglaDigits(matches.length)} জন
          </span>
        )}
      </div>

      {hasQuery && (
        <div>
          {matches.length === 0 ? (
            <div className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300">
              &ldquo;{searchQuery}&rdquo; দিয়ে এই পরীক্ষার সিট প্ল্যানে কোনো শিক্ষার্থী পাওয়া যায়নি। শ্রেণি ফিল্টার বা রোল নম্বর যাচাই করুন।
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {matches.slice(0, 6).map((seat) => {
                const roomMeta = roomsById.get(seat.roomId);
                const uid = studentUidById.get(seat.studentId);
                return (
                  <div
                    key={seat.id}
                    className="rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 p-2.5 flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                            {seat.studentName}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-black text-slate-800 dark:text-slate-200">
                            {formatSeatGradeShort(seat.grade)} · রোল {toBanglaDigits(seat.roll)}
                          </span>
                        </div>
                        <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Building2 className="w-3 h-3 text-slate-400" />
                            {roomMeta?.building || 'মূল ভবন'}
                          </span>
                          <span>
                            সারি {toBanglaDigits(seat.colIndex)} · বেঞ্চ #{toBanglaDigits(seat.benchNo)} ({POS_LABEL_BN[seat.seatPosition]})
                          </span>
                          {uid && <span className="font-mono text-[10px] text-slate-500">ID: {uid}</span>}
                        </div>
                      </div>

                      <div className="px-2.5 py-1.5 rounded-xl bg-[#0B5D3B] text-white text-center shrink-0 shadow-xs">
                        <div className="text-[9px] font-bold opacity-85 leading-none">কক্ষ নং</div>
                        <div className="text-sm font-black leading-tight mt-0.5">{seat.roomNo}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-emerald-200/70 dark:border-emerald-900/60">
                      <button
                        type="button"
                        onClick={() => onJumpToRoomMap(seat)}
                        className="flex-1 py-1 px-2 rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800 text-[10.5px] font-black text-[#0B5D3B] dark:text-emerald-300 cursor-pointer transition"
                      >
                        ম্যাপে দেখুন →
                      </button>
                      <button
                        type="button"
                        onClick={() => onJumpToRoomRollCall(seat.roomId)}
                        className="py-1 px-2 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10.5px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer transition"
                        title="এই কক্ষের হল রোল কল"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>রোল কল</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onJumpToRoomStickers(seat.roomId)}
                        className="py-1 px-2 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10.5px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer transition"
                        title="এই কক্ষের সিট স্টিকার"
                      >
                        <Scissors className="w-3 h-3" />
                        <span>স্টিকার</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

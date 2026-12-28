/**
 * Pure Utilities for Exam Seat Plan Search, Room-Separated Sticker Pagination,
 * and Exam-Hall Roll Call Aggregation.
 */

import type { SeatPlanEntry } from '@/services/examSeatPlanService';
import {
  type RoomDoorSummary,
  normalizeSeatGradeKey,
  toAsciiDigits,
} from '@/lib/seatPlanUtils';
import {
  type StickerDensityId,
  paginateStickersByDensity,
} from '@/lib/seatPlanPrintUtils';

export type ExamHallRollStatus = 'present' | 'absent' | 'expelled';

export interface ExamHallRollEntry {
  studentId: string;
  roll: string;
  studentName: string;
  grade: string;
  status: ExamHallRollStatus;
  scriptSerial?: string;
  remark?: string;
  updatedAt: string;
}

export interface ExamHallRoomRollCall {
  id: string;
  examId: string;
  examTitle: string;
  date: string;
  shift: 'Morning' | 'Afternoon';
  roomId: string;
  roomNo: string;
  roomName: string;
  subjectName?: string;
  invigilatorName?: string;
  entries: Record<string, ExamHallRollEntry>;
  updatedAt: string;
}

export interface RoomRollCallSummary {
  total: number;
  present: number;
  absent: number;
  expelled: number;
  unmarked: number;
  presentPct: number;
  absentRolls: string[];
  expelledRolls: string[];
}

function sanitizeKeySegment(raw: string): string {
  return toAsciiDigits(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 64) || 'default';
}

/**
 * Uses the `sms_attendance_examhall_` prefix so `firebaseSyncService.syncAttendanceKeysToCloud`
 * syncs exam-hall roll calls automatically into `attendance_records` (writable by both Admin
 * and Invigilator Teachers without exposing `exam_seat_plans` to teacher edits).
 * Stored value is a JSON object `{...}` (never an array `[...]`), so daily attendance parsers ignore it.
 */
export function buildExamHallRollCallStorageKey(
  examId: string,
  date: string,
  shift: 'Morning' | 'Afternoon',
  roomId: string
): string {
  return `sms_attendance_examhall_${sanitizeKeySegment(examId)}_${sanitizeKeySegment(date)}_${shift.toLowerCase()}_${sanitizeKeySegment(roomId)}`;
}

function stripLeadingZeros(raw: string): string {
  const digits = toAsciiDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/^0+/, '') || '0';
}

export function searchSeatPlanEntries(
  entries: SeatPlanEntry[],
  options: {
    query: string;
    gradeFilter?: string;
    studentUidById?: Map<string, string>;
  }
): SeatPlanEntry[] {
  const rawQuery = toAsciiDigits(options.query || '').trim();
  const gradeFilter = options.gradeFilter && options.gradeFilter !== 'all'
    ? normalizeSeatGradeKey(options.gradeFilter)
    : '';

  if (!rawQuery) return [];

  const qLower = rawQuery.toLowerCase();
  const qCompact = rawQuery.replace(/[\s-]+/g, '').toUpperCase();
  const qNumeric = stripLeadingZeros(rawQuery);
  const isPureNumeric = /^\d+$/.test(rawQuery.replace(/\s+/g, ''));

  const scored: Array<{ entry: SeatPlanEntry; score: number }> = [];

  for (const entry of entries) {
    if (gradeFilter && normalizeSeatGradeKey(entry.grade) !== gradeFilter) {
      continue;
    }

    const rollAscii = toAsciiDigits(entry.roll || '').trim().toLowerCase();
    const rollNumeric = stripLeadingZeros(entry.roll || '');
    const nameLower = String(entry.studentName || '').toLowerCase();
    const uid = toAsciiDigits(options.studentUidById?.get(entry.studentId) || '')
      .replace(/[\s-]+/g, '')
      .toUpperCase();
    const roomAscii = toAsciiDigits(entry.roomNo || '').trim().toLowerCase();

    let score = 0;
    if (uid && uid === qCompact) {
      score = 100;
    } else if (isPureNumeric && rollNumeric && qNumeric && rollNumeric === qNumeric) {
      score = 95;
    } else if (rollAscii && rollAscii === qLower) {
      score = 90;
    } else if (uid && uid.includes(qCompact) && qCompact.length >= 4) {
      score = 80;
    } else if (nameLower.startsWith(qLower)) {
      score = 75;
    } else if (nameLower.includes(qLower)) {
      score = 60;
    } else if (rollNumeric && qNumeric && rollNumeric.includes(qNumeric)) {
      score = 50;
    } else if (roomAscii && (roomAscii === qLower || `room ${roomAscii}` === qLower)) {
      score = 40;
    }

    if (score > 0) {
      scored.push({ entry, score });
    }
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ra = Number(stripLeadingZeros(a.entry.roll)) || 0;
      const rb = Number(stripLeadingZeros(b.entry.roll)) || 0;
      return ra - rb;
    })
    .map((s) => s.entry);
}

export interface RoomStickerPage<T> {
  pageKey: string;
  roomId?: string;
  roomNo?: string;
  roomName?: string;
  pageNumberInRoom: number;
  totalPagesInRoom: number;
  items: T[];
}

export function groupStickersByRoomPages<T>(
  summaries: RoomDoorSummary[],
  itemsByRoom: Map<string, T[]>,
  density: StickerDensityId,
  separateRoomPages: boolean
): Array<RoomStickerPage<T>> {
  if (!separateRoomPages) {
    const flat = summaries.flatMap((s) => itemsByRoom.get(s.roomId) || []);
    const pages = paginateStickersByDensity(flat, density);
    return pages.map((items, idx) => ({
      pageKey: `combined-page-${idx}`,
      pageNumberInRoom: idx + 1,
      totalPagesInRoom: pages.length,
      items,
    }));
  }

  const out: Array<RoomStickerPage<T>> = [];
  for (const rm of summaries) {
    const roomItems = itemsByRoom.get(rm.roomId) || [];
    if (roomItems.length === 0) continue;
    const roomPages = paginateStickersByDensity(roomItems, density);
    roomPages.forEach((items, idx) => {
      out.push({
        pageKey: `${rm.roomId}-page-${idx}`,
        roomId: rm.roomId,
        roomNo: rm.roomNo,
        roomName: rm.roomName,
        pageNumberInRoom: idx + 1,
        totalPagesInRoom: roomPages.length,
        items,
      });
    });
  }
  return out;
}

export function summarizeRoomRollCall(
  roomEntries: SeatPlanEntry[],
  rollCall: ExamHallRoomRollCall | null | undefined
): RoomRollCallSummary {
  const total = roomEntries.length;
  let present = 0;
  let absent = 0;
  let expelled = 0;
  let unmarked = 0;
  const absentRolls: string[] = [];
  const expelledRolls: string[] = [];

  for (const seat of roomEntries) {
    const rec = rollCall?.entries?.[seat.studentId];
    if (!rec) {
      unmarked += 1;
      continue;
    }
    if (rec.status === 'present') {
      present += 1;
    } else if (rec.status === 'absent') {
      absent += 1;
      absentRolls.push(String(seat.roll || ''));
    } else if (rec.status === 'expelled') {
      expelled += 1;
      expelledRolls.push(String(seat.roll || ''));
    } else {
      unmarked += 1;
    }
  }

  const presentPct = total > 0 ? Math.round((present / total) * 100) : 0;
  return {
    total,
    present,
    absent,
    expelled,
    unmarked,
    presentPct,
    absentRolls,
    expelledRolls,
  };
}

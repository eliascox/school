import { describe, it, expect, beforeEach } from 'vitest';
import type { SeatPlanEntry } from '../src/services/examSeatPlanService';
import type { RoomDoorSummary } from '../src/lib/seatPlanUtils';
import {
  buildExamHallRollCallStorageKey,
  groupStickersByRoomPages,
  searchSeatPlanEntries,
  summarizeRoomRollCall,
} from '../src/lib/seatPlanRollCallUtils';
import { examHallRollCallService } from '../src/services/examHallRollCallService';
import { getSeatPlanPrintLabels } from '../src/lib/seatPlanPrintUtils';

const SAMPLE_ENTRIES: SeatPlanEntry[] = [
  {
    id: 'seat-1',
    examId: 'ex-1',
    examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
    roomId: 'room-101',
    roomNo: '১০১',
    roomName: 'কক্ষ নং ১০১',
    benchNo: 1,
    rowIndex: 1,
    colIndex: 1,
    seatPosition: 'L',
    studentId: 'STD-1',
    studentName: 'মোঃ রহিম উদ্দিন',
    roll: '05',
    grade: '6th',
    section: 'A',
    group: 'সাধারণ',
    gender: 'male',
  },
  {
    id: 'seat-2',
    examId: 'ex-1',
    examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
    roomId: 'room-101',
    roomNo: '১০১',
    roomName: 'কক্ষ নং ১০১',
    benchNo: 1,
    rowIndex: 1,
    colIndex: 1,
    seatPosition: 'R',
    studentId: 'STD-2',
    studentName: 'ফাতেমা খাতুন',
    roll: '15',
    grade: '7th',
    section: 'A',
    group: 'সাধারণ',
    gender: 'female',
  },
  {
    id: 'seat-3',
    examId: 'ex-1',
    examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
    roomId: 'room-102',
    roomNo: '১০২',
    roomName: 'কক্ষ নং ১০২',
    benchNo: 1,
    rowIndex: 1,
    colIndex: 1,
    seatPosition: 'L',
    studentId: 'STD-3',
    studentName: 'করিম মিয়া',
    roll: '5',
    grade: '8th',
    section: 'A',
    group: 'সাধারণ',
    gender: 'male',
  },
];

describe('Professional Seat Plan Studio (Search, Stickers, Display, Roll Call)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        dispatchEvent: () => true,
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
      configurable: true,
    });
  });

  describe('searchSeatPlanEntries', () => {
    it('matches Bengali/English roll with leading-zero normalization and respects grade filter', () => {
      const uidMap = new Map<string, string>([
        ['STD-1', '2606005'],
        ['STD-2', '2607015'],
        ['STD-3', '2608005'],
      ]);

      const allRoll5 = searchSeatPlanEntries(SAMPLE_ENTRIES, {
        query: '০৫',
        gradeFilter: 'all',
        studentUidById: uidMap,
      });
      // Exact numeric roll 5 (STD-1, STD-3) ranked ahead of partial roll 15 (STD-2)
      expect(allRoll5[0].studentId).toBe('STD-1');
      expect(allRoll5[1].studentId).toBe('STD-3');

      const onlyClass8 = searchSeatPlanEntries(SAMPLE_ENTRIES, {
        query: '5',
        gradeFilter: '8th',
        studentUidById: uidMap,
      });
      expect(onlyClass8).toHaveLength(1);
      expect(onlyClass8[0].roomNo).toBe('১০২');

      const byUid = searchSeatPlanEntries(SAMPLE_ENTRIES, {
        query: '২৬০৭০১৫',
        gradeFilter: 'all',
        studentUidById: uidMap,
      });
      expect(byUid).toHaveLength(1);
      expect(byUid[0].studentId).toBe('STD-2');
    });
  });

  describe('groupStickersByRoomPages', () => {
    it('keeps rooms on separate pages when separateRoomPages is enabled', () => {
      const summaries = [
        { roomId: 'room-101', roomNo: '১০১', roomName: 'কক্ষ ১০১' },
        { roomId: 'room-102', roomNo: '১০২', roomName: 'কক্ষ ১০২' },
      ] as RoomDoorSummary[];
      const map = new Map<string, SeatPlanEntry[]>([
        ['room-101', [SAMPLE_ENTRIES[0], SAMPLE_ENTRIES[1]]],
        ['room-102', [SAMPLE_ENTRIES[2]]],
      ]);

      const separated = groupStickersByRoomPages(summaries, map, 'medium_18', true);
      expect(separated).toHaveLength(2);
      expect(separated[0].roomNo).toBe('১০১');
      expect(separated[0].items).toHaveLength(2);
      expect(separated[1].roomNo).toBe('১০২');
      expect(separated[1].items).toHaveLength(1);

      const combined = groupStickersByRoomPages(summaries, map, 'medium_18', false);
      expect(combined).toHaveLength(1);
      expect(combined[0].items).toHaveLength(3);
    });
  });

  describe('examHallRollCallService & summarizeRoomRollCall', () => {
    it('saves, loads, marks all present, updates status & script serial, and computes absent rolls', () => {
      const key = buildExamHallRollCallStorageKey('ex-1', '2026-12-28', 'Morning', 'room-101');
      expect(key.startsWith('sms_attendance_examhall_')).toBe(true);

      const room101 = [SAMPLE_ENTRIES[0], SAMPLE_ENTRIES[1]];
      examHallRollCallService.markAllRoomPresent({
        examId: 'ex-1',
        examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
        date: '2026-12-28',
        shift: 'Morning',
        roomId: 'room-101',
        roomNo: '১০১',
        roomName: 'কক্ষ নং ১০১',
        roomEntries: room101,
        subjectName: 'গণিত',
        invigilatorName: 'করিম স্যার',
      });

      examHallRollCallService.setStudentRollEntry({
        examId: 'ex-1',
        examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
        date: '2026-12-28',
        shift: 'Morning',
        roomId: 'room-101',
        roomNo: '১০১',
        roomName: 'কক্ষ নং ১০১',
        seat: SAMPLE_ENTRIES[1],
        status: 'absent',
      });

      examHallRollCallService.setStudentRollEntry({
        examId: 'ex-1',
        examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
        date: '2026-12-28',
        shift: 'Morning',
        roomId: 'room-101',
        roomNo: '১০১',
        roomName: 'কক্ষ নং ১০১',
        seat: SAMPLE_ENTRIES[0],
        status: 'present',
        scriptSerial: 'A-1042',
      });

      const saved = examHallRollCallService.getRollCall('ex-1', '2026-12-28', 'Morning', 'room-101');
      expect(saved).not.toBeNull();
      expect(saved?.entries['STD-1'].scriptSerial).toBe('A-1042');
      expect(saved?.entries['STD-2'].status).toBe('absent');

      const summary = summarizeRoomRollCall(room101, saved);
      expect(summary.total).toBe(2);
      expect(summary.present).toBe(1);
      expect(summary.absent).toBe(1);
      expect(summary.expelled).toBe(0);
      expect(summary.presentPct).toBe(50);
      expect(summary.absentRolls).toEqual(['15']);
    });
  });

  describe('bilingual print labels for display board & hall roll call', () => {
    it('provides complete English and Bengali labels', () => {
      const bn = getSeatPlanPrintLabels('bn');
      const en = getSeatPlanPrintLabels('en');
      expect(bn.displayBoardSubtitle).toBeTruthy();
      expect(en.displayBoardSubtitle).toBeTruthy();
      expect(en.blackboardLabel).toContain('BLACKBOARD');
      expect(bn.blackboardLabel).toContain('ব্ল্যাকবোর্ড');
    });
  });
});

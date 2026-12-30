import { beforeEach, describe, expect, it } from 'vitest';

const store: Record<string, string> = {};
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
    },
    get length() {
      return Object.keys(store).length;
    },
    key: (i: number) => Object.keys(store)[i] ?? null,
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'window', {
  value: { dispatchEvent: () => true },
  configurable: true,
});

import { examSeatPlanService } from '../src/services/examSeatPlanService';
import { calculateCapacityForecast } from '../src/lib/seatPlanUtils';
import {
  BUILT_IN_SEAT_PLAN_PRESETS,
  buildSamplePreviewBenchEntries,
  deleteSavedSeatPlanPreset,
  formatCustomFieldDisplay,
  getActiveSeatPlanTemplate,
  getCustomFieldsForSurface,
  getSavedSeatPlanPresets,
  saveActiveSeatPlanTemplate,
  saveNamedSeatPlanPreset,
} from '../src/lib/seatPlanTemplateUtils';
import { paginateBenchCardsForPrint } from '../src/lib/seatPlanPrintUtils';
import type { Student } from '../src/services/studentService';

const makeStudent = (
  id: string,
  roll: string,
  grade: string,
  gender: string = 'ছাত্র',
  group: string = 'সাধারণ'
): Student => ({
  id,
  name: `শিক্ষার্থী ${id}`,
  roll,
  grade,
  section: 'A',
  branch: 'A',
  group,
  gender,
  guardian: 'অভিভাবক',
  mobile: '01700000000',
});

describe('3-Seat Sandwich (A-B-A), Custom Slots & Smart Gender Overflow Engine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('enforces A-B-A sandwich seating (2 outer same class, 1 middle different class) for 2 classes on 3-seat benches', () => {
    examSeatPlanService.saveRooms([
      {
        id: 'RM-ABA-2',
        roomNo: '১০১',
        roomName: 'কক্ষ ১০১',
        cols: 1,
        rows: 3,
        seatsPerBench: 3,
        columnGenders: ['male'],
      },
    ]);

    // 6 Class-6 boys + 3 Class-8 boys = 9 students -> 3 benches of [6th, 8th, 6th]
    const students: Student[] = [
      makeStudent('C6-1', '1', '6th', 'ছাত্র'),
      makeStudent('C6-2', '2', '6th', 'ছাত্র'),
      makeStudent('C6-3', '3', '6th', 'ছাত্র'),
      makeStudent('C6-4', '4', '6th', 'ছাত্র'),
      makeStudent('C6-5', '5', '6th', 'ছাত্র'),
      makeStudent('C6-6', '6', '6th', 'ছাত্র'),
      makeStudent('C8-1', '1', '8th', 'ছাত্র'),
      makeStudent('C8-2', '2', '8th', 'ছাত্র'),
      makeStudent('C8-3', '3', '8th', 'ছাত্র'),
    ];

    const res = examSeatPlanService.generateAdvancedSeatPlan({
      examId: 'EX-ABA-2',
      examTitle: 'বার্ষিক পরীক্ষা',
      students,
      roomIds: ['RM-ABA-2'],
      genderMode: 'boys_only',
      classDistribution: 'anti_cheat_bench',
      benchPattern: 'sandwich_aba',
    });

    expect(res.success).toBe(true);
    expect(res.unassignedCount).toBe(0);
    expect(res.entries).toHaveLength(9);

    for (const benchNo of [1, 2, 3]) {
      const benchSeats = res.entries.filter((e) => e.benchNo === benchNo);
      const seatL = benchSeats.find((e) => e.seatPosition === 'L')!;
      const seatM = benchSeats.find((e) => e.seatPosition === 'M')!;
      const seatR = benchSeats.find((e) => e.seatPosition === 'R')!;

      expect(seatL).toBeDefined();
      expect(seatM).toBeDefined();
      expect(seatR).toBeDefined();
      // Outer two seats belong to the same class, middle seat belongs to a different class
      expect(seatL.grade).toBe(seatR.grade);
      expect(seatM.grade).not.toBe(seatL.grade);
      expect(seatM.grade).not.toBe(seatR.grade);
    }

    // Even when 3+ classes are selected, sandwich_aba keeps L === R (2 outer of same class, 1 middle of another)
    const threeClassStudents: Student[] = [
      makeStudent('T6-1', '1', '6th', 'ছাত্র'),
      makeStudent('T6-2', '2', '6th', 'ছাত্র'),
      makeStudent('T7-1', '1', '7th', 'ছাত্র'),
      makeStudent('T8-1', '1', '8th', 'ছাত্র'),
      makeStudent('T8-2', '2', '8th', 'ছাত্র'),
      makeStudent('T7-2', '2', '7th', 'ছাত্র'),
    ];
    const threeRes = examSeatPlanService.generateAdvancedSeatPlan({
      examId: 'EX-ABA-3',
      examTitle: 'বার্ষিক পরীক্ষা',
      students: threeClassStudents,
      roomIds: ['RM-ABA-2'],
      genderMode: 'boys_only',
      classDistribution: 'anti_cheat_bench',
      benchPattern: 'sandwich_aba',
    });
    const tb1 = threeRes.entries.filter((e) => e.benchNo === 1);
    expect(tb1.find((e) => e.seatPosition === 'L')?.grade).toBe(
      tb1.find((e) => e.seatPosition === 'R')?.grade
    );
    expect(tb1.find((e) => e.seatPosition === 'M')?.grade).not.toBe(
      tb1.find((e) => e.seatPosition === 'L')?.grade
    );
  });

  it('uses A-B-C when 3 distinct classes exist in distinct_abc mode and falls back to A-B-A (never A-B-B) when 2 classes remain', () => {
    examSeatPlanService.saveRooms([
      {
        id: 'RM-ABC',
        roomNo: '১০২',
        roomName: 'কক্ষ ১০২',
        cols: 1,
        rows: 2,
        seatsPerBench: 3,
        columnGenders: ['male'],
      },
    ]);

    // Bench 1 has 6th, 7th, 8th available -> A-B-C
    // Bench 2 has only 6th (2 left) & 8th (1 left) -> must fall back to 6th - 8th - 6th (never 6th - 8th - 8th or 8th - 6th - 6th!)
    const students: Student[] = [
      makeStudent('S6-1', '1', '6th', 'ছাত্র'),
      makeStudent('S6-2', '2', '6th', 'ছাত্র'),
      makeStudent('S6-3', '3', '6th', 'ছাত্র'),
      makeStudent('S7-1', '1', '7th', 'ছাত্র'),
      makeStudent('S8-1', '1', '8th', 'ছাত্র'),
      makeStudent('S8-2', '2', '8th', 'ছাত্র'),
    ];

    const res = examSeatPlanService.generateAdvancedSeatPlan({
      examId: 'EX-ABC',
      examTitle: 'বার্ষিক পরীক্ষা',
      students,
      roomIds: ['RM-ABC'],
      genderMode: 'boys_only',
      classDistribution: 'anti_cheat_bench',
      benchPattern: 'distinct_abc',
    });

    expect(res.unassignedCount).toBe(0);
    const b1 = res.entries.filter((e) => e.benchNo === 1);
    expect(new Set(b1.map((e) => e.grade)).size).toBe(3);

    const b2 = res.entries.filter((e) => e.benchNo === 2);
    const b2L = b2.find((e) => e.seatPosition === 'L')!;
    const b2M = b2.find((e) => e.seatPosition === 'M')!;
    const b2R = b2.find((e) => e.seatPosition === 'R')!;
    expect(b2L.grade).not.toBe(b2M.grade);
    expect(b2M.grade).not.toBe(b2R.grade);
  });

  it('leaves middle seat M empty (A - [Empty] - A) when only 1 class remains in strictAntiCheatSinglePerBench mode', () => {
    examSeatPlanService.saveRooms([
      {
        id: 'RM-SINGLE-STRICT',
        roomNo: '১০৩',
        roomName: 'কক্ষ ১০৩',
        cols: 1,
        rows: 2,
        seatsPerBench: 3,
        columnGenders: ['male'],
      },
    ]);

    const students: Student[] = [
      makeStudent('O1', '1', '6th', 'ছাত্র'),
      makeStudent('O2', '2', '6th', 'ছাত্র'),
      makeStudent('O3', '3', '6th', 'ছাত্র'),
      makeStudent('O4', '4', '6th', 'ছাত্র'),
    ];

    const res = examSeatPlanService.generateAdvancedSeatPlan({
      examId: 'EX-GAP',
      examTitle: 'মডেল টেস্ট',
      students,
      roomIds: ['RM-SINGLE-STRICT'],
      genderMode: 'boys_only',
      classDistribution: 'anti_cheat_bench',
      benchPattern: 'sandwich_aba',
      strictAntiCheatSinglePerBench: true,
    });

    expect(res.unassignedCount).toBe(0);
    expect(res.entries).toHaveLength(4);
    expect(res.entries.every((e) => e.seatPosition === 'L' || e.seatPosition === 'R')).toBe(true);
    expect(res.entries.some((e) => e.seatPosition === 'M')).toBe(false);
  });

  it('honors customBenchSlots sample setup (e.g. L=9th Science, M=6th, R=9th Science)', () => {
    examSeatPlanService.saveRooms([
      {
        id: 'RM-CUSTOM',
        roomNo: '১০৪',
        roomName: 'কক্ষ ১০৪',
        cols: 1,
        rows: 1,
        seatsPerBench: 3,
        columnGenders: ['male'],
      },
    ]);

    const students: Student[] = [
      makeStudent('N1', '1', '9th', 'ছাত্র', 'বিজ্ঞান'),
      makeStudent('N2', '2', '9th', 'ছাত্র', 'বিজ্ঞান'),
      makeStudent('X1', '1', '6th', 'ছাত্র'),
      makeStudent('Y1', '1', '7th', 'ছাত্র'),
    ];

    const res = examSeatPlanService.generateAdvancedSeatPlan({
      examId: 'EX-CUSTOM',
      examTitle: 'নির্বাচনী পরীক্ষা',
      students,
      roomIds: ['RM-CUSTOM'],
      genderMode: 'boys_only',
      classDistribution: 'anti_cheat_bench',
      benchPattern: 'custom_slots',
      customBenchSlots: {
        L: '9th::বিজ্ঞান',
        M: '6th',
        R: '9th::বিজ্ঞান',
      },
    });

    expect(res.entries).toHaveLength(3);
    expect(res.entries.find((e) => e.seatPosition === 'L')?.grade).toBe('9th');
    expect(res.entries.find((e) => e.seatPosition === 'M')?.grade).toBe('6th');
    expect(res.entries.find((e) => e.seatPosition === 'R')?.grade).toBe('9th');
  });

  it('smartly seats leftover boys into empty columns/benches of a room with fewer girls without ever mixing boys and girls on the same bench', () => {
    examSeatPlanService.saveRooms([
      {
        id: 'RM-OVERFLOW-COL',
        roomNo: '২০১',
        roomName: 'কক্ষ ২০১',
        cols: 3,
        rows: 2,
        seatsPerBench: 3,
        // Col 1 = Boys (6 seats), Col 2 & 3 = Girls (12 seats) -> Total 18 seats
        columnGenders: ['male', 'female', 'female'],
      },
    ]);

    // 12 boys (8 Class-6, 4 Class-8) + only 4 girls (3 Class-6, 1 Class-8)
    // Girls take Col 2 Bench 1 (3 girls) + Col 2 Bench 2 Seat L (1 girl -> partial girl bench!)
    // Remaining 6 boys MUST go into completely empty Col 3 (2 benches = 6 seats) with A-B-A sandwich,
    // and NEVER mix onto Col 2 Bench 2 next to the 4th girl!
    const students: Student[] = [
      ...Array.from({ length: 8 }, (_, i) => makeStudent(`B6-${i + 1}`, `${i + 1}`, '6th', 'ছাত্র')),
      ...Array.from({ length: 4 }, (_, i) => makeStudent(`B8-${i + 1}`, `${i + 1}`, '8th', 'ছাত্র')),
      makeStudent('G6-1', '10', '6th', 'ছাত্রী'),
      makeStudent('G6-2', '11', '6th', 'ছাত্রী'),
      makeStudent('G6-3', '12', '6th', 'ছাত্রী'),
      makeStudent('G8-1', '10', '8th', 'ছাত্রী'),
    ];

    const res = examSeatPlanService.generateAdvancedSeatPlan({
      examId: 'EX-SMART-OVERFLOW',
      examTitle: 'বার্ষিক পরীক্ষা',
      students,
      roomIds: ['RM-OVERFLOW-COL'],
      genderMode: 'column_split',
      globalColumnGenders: ['male', 'female', 'female'],
      classDistribution: 'anti_cheat_bench',
      benchPattern: 'sandwich_aba',
      genderOverflowPolicy: 'smart_separate_benches',
    });

    expect(res.success).toBe(true);
    expect(res.unassignedCount).toBe(0);
    expect(res.assignedBoys).toBe(12);
    expect(res.assignedGirls).toBe(4);

    // Verify ZERO benches mix boys and girls
    const gendersByBench = new Map<number, Set<string>>();
    for (const e of res.entries) {
      if (!gendersByBench.has(e.benchNo)) gendersByBench.set(e.benchNo, new Set());
      gendersByBench.get(e.benchNo)!.add(e.gender || 'other');
    }
    gendersByBench.forEach((genders) => {
      expect(genders.size).toBe(1);
    });

    // Verify empty Column 3 was cleanly allocated to the 6 leftover boys in A-B-A pattern
    const col3 = res.entries.filter((e) => e.colIndex === 3);
    expect(col3).toHaveLength(6);
    expect(col3.every((e) => e.gender === 'male')).toBe(true);

    // If a 13th boy is added (only empty seats left are M & R on the partial girl bench in Col 2),
    // smart_separate_benches refuses to mix the bench, whereas any_empty_seat fills it
    const with13thBoy = [...students, makeStudent('B6-EXTRA', '99', '6th', 'ছাত্র')];
    const smart13 = examSeatPlanService.generateAdvancedSeatPlan({
      examId: 'EX-SMART-13',
      examTitle: 'বার্ষিক পরীক্ষা',
      students: with13thBoy,
      roomIds: ['RM-OVERFLOW-COL'],
      genderMode: 'column_split',
      globalColumnGenders: ['male', 'female', 'female'],
      classDistribution: 'anti_cheat_bench',
      benchPattern: 'sandwich_aba',
      genderOverflowPolicy: 'smart_separate_benches',
    });
    expect(smart13.unassignedBoys).toBe(1);

    const anySeat13 = examSeatPlanService.generateAdvancedSeatPlan({
      examId: 'EX-ANY-13',
      examTitle: 'বার্ষিক পরীক্ষা',
      students: with13thBoy,
      roomIds: ['RM-OVERFLOW-COL'],
      genderMode: 'column_split',
      globalColumnGenders: ['male', 'female', 'female'],
      classDistribution: 'anti_cheat_bench',
      benchPattern: 'sandwich_aba',
      genderOverflowPolicy: 'any_empty_seat',
    });
    expect(anySeat13.unassignedBoys).toBe(0);
  });

  it('allows leftover boys into empty columns/benches of a spare-capacity girls room in separate_rooms mode when smart_separate_benches is enabled', () => {
    examSeatPlanService.saveRooms([
      {
        id: 'RM-SEP-1',
        roomNo: '৩০১',
        roomName: 'কক্ষ ৩০১',
        cols: 1,
        rows: 2,
        seatsPerBench: 3, // 6 seats
      },
      {
        id: 'RM-SEP-2',
        roomNo: '৩০২',
        roomName: 'কক্ষ ৩০২',
        cols: 2,
        rows: 2,
        seatsPerBench: 3, // 12 seats
      },
    ]);

    // 9 boys + 4 girls -> RM-SEP-1 seats 6 boys (3 boys left); RM-SEP-2 seats 4 girls in Col 1, leaving Col 2 (6 seats) completely empty!
    const students: Student[] = [
      ...Array.from({ length: 6 }, (_, i) => makeStudent(`SB6-${i + 1}`, `${i + 1}`, '6th', 'ছাত্র')),
      ...Array.from({ length: 3 }, (_, i) => makeStudent(`SB8-${i + 1}`, `${i + 1}`, '8th', 'ছাত্র')),
      makeStudent('SG6-1', '1', '6th', 'ছাত্রী'),
      makeStudent('SG6-2', '2', '6th', 'ছাত্রী'),
      makeStudent('SG8-1', '1', '8th', 'ছাত্রী'),
      makeStudent('SG8-2', '2', '8th', 'ছাত্রী'),
    ];

    const res = examSeatPlanService.generateAdvancedSeatPlan({
      examId: 'EX-SEP-SMART',
      examTitle: 'বার্ষিক পরীক্ষা',
      students,
      roomIds: ['RM-SEP-1', 'RM-SEP-2'],
      genderMode: 'separate_rooms',
      classDistribution: 'anti_cheat_bench',
      benchPattern: 'sandwich_aba',
      genderOverflowPolicy: 'smart_separate_benches',
    });

    expect(res.unassignedCount).toBe(0);
    expect(res.assignedBoys).toBe(9);
    expect(res.assignedGirls).toBe(4);

    // Every bench in RM-SEP-2 must still be single-gender
    const rm2 = res.entries.filter((e) => e.roomId === 'RM-SEP-2');
    const rm2Benches = new Map<number, Set<string>>();
    rm2.forEach((e) => {
      if (!rm2Benches.has(e.benchNo)) rm2Benches.set(e.benchNo, new Set());
      rm2Benches.get(e.benchNo)!.add(e.gender || 'other');
    });
    rm2Benches.forEach((set) => expect(set.size).toBe(1));
  });

  it('updates selected rooms seatsPerBench immediately via updateRoomsSeatsPerBench and computes smart bench forecast', () => {
    examSeatPlanService.saveRooms([
      { id: 'R1', roomNo: '১০১', roomName: 'কক্ষ ১০১', cols: 3, rows: 2, seatsPerBench: 2, columnGenders: ['male', 'female', 'female'] },
      { id: 'R2', roomNo: '১০২', roomName: 'কক্ষ ১০২', cols: 3, rows: 2, seatsPerBench: 2, columnGenders: ['male', 'female', 'female'] },
    ]);

    const updated = examSeatPlanService.updateRoomsSeatsPerBench(['R1'], 3);
    expect(updated.find((r) => r.id === 'R1')?.seatsPerBench).toBe(3);
    expect(updated.find((r) => r.id === 'R2')?.seatsPerBench).toBe(2);

    const students = [
      ...Array.from({ length: 12 }, (_, i) => makeStudent(`FB-${i}`, `${i + 1}`, '6th', 'ছাত্র')),
      ...Array.from({ length: 4 }, (_, i) => makeStudent(`FG-${i}`, `${i + 1}`, '6th', 'ছাত্রী')),
    ];
    const r1Only = [updated.find((r) => r.id === 'R1')!]; // 18 seats: 6 male, 12 female (6 benches of 3)

    const strictForecast = calculateCapacityForecast({
      students,
      rooms: r1Only,
      genderMode: 'column_split',
      globalColumnGenders: ['male', 'female', 'female'],
      genderOverflowPolicy: 'strict',
    });
    expect(strictForecast.shortfallBoys).toBe(6);

    const smartForecast = calculateCapacityForecast({
      students,
      rooms: r1Only,
      genderMode: 'column_split',
      globalColumnGenders: ['male', 'female', 'female'],
      genderOverflowPolicy: 'smart_separate_benches',
    });
    // 4 girls occupy ceil(4/3)=2 female benches (6 seats), leaving 2 whole female benches (6 seats) for the 6 leftover boys!
    expect(smartForecast.shortfallBoys).toBe(0);
    expect(smartForecast.shortfallTotal).toBe(0);
  });
});

describe('Custom Fields, Sample Setup Presets & 3-Seat Bench Pagination', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('formats fixed custom fields and blank fill-in custom fields cleanly and filters by print surface', () => {
    expect(
      formatCustomFieldDisplay({
        id: 'cf-1',
        label: 'কেন্দ্র কোড',
        value: '১০৬১৮৪',
        enabled: true,
        surfaces: ['sticker', 'hall_map'],
      })
    ).toBe('কেন্দ্র কোড: ১০৬১৮৪');

    expect(
      formatCustomFieldDisplay({
        id: 'cf-2',
        label: 'বিষয় কোড',
        value: '',
        enabled: true,
        surfaces: ['sticker'],
      })
    ).toBe('বিষয় কোড: ____________');

    const base = getActiveSeatPlanTemplate();
    const updated = saveActiveSeatPlanTemplate({
      ...base,
      venueOrCenterLabel: 'মূল ভবন কেন্দ্র',
      customFields: [
        { id: 'c1', label: 'কেন্দ্র কোড', value: '৩০২', enabled: true, surfaces: ['sticker', 'door_notice'] },
        { id: 'c2', label: 'খাতার ক্রমিক', value: '', enabled: true, surfaces: ['top_sheet'] },
        { id: 'c3', label: 'নিষ্ক্রিয়', value: 'X', enabled: false, surfaces: ['sticker'] },
      ],
    });

    expect(getCustomFieldsForSurface(updated, 'sticker')).toHaveLength(1);
    expect(getCustomFieldsForSurface(updated, 'sticker')[0].label).toBe('কেন্দ্র কোড');
    expect(getCustomFieldsForSurface(updated, 'top_sheet')).toHaveLength(1);
    expect(getCustomFieldsForSurface(updated, 'top_sheet')[0].label).toBe('খাতার ক্রমিক');
  });

  it('saves, lists, and deletes named custom sample presets and builds A-B-A sample preview benches', () => {
    expect(BUILT_IN_SEAT_PLAN_PRESETS.length).toBeGreaterThanOrEqual(4);

    const sandwichPreset = BUILT_IN_SEAT_PLAN_PRESETS.find((p) => p.benchPattern === 'sandwich_aba')!;
    expect(sandwichPreset).toBeDefined();
    expect(sandwichPreset.seatsPerBench).toBe(3);
    expect(sandwichPreset.genderOverflowPolicy).toBe('smart_separate_benches');

    const saved = saveNamedSeatPlanPreset('অর্ধ-বার্ষিক ৩-আসন নমুনা', sandwichPreset);
    expect(saved).toHaveLength(1);
    expect(getSavedSeatPlanPresets()[0].name).toBe('অর্ধ-বার্ষিক ৩-আসন নমুনা');

    const previewEntries = buildSamplePreviewBenchEntries(sandwichPreset, ['6th', '8th']);
    expect(previewEntries.length).toBeGreaterThanOrEqual(6);
    const bench1 = previewEntries.filter((e) => e.benchNo === 1);
    expect(bench1).toHaveLength(3);
    expect(bench1.find((e) => e.seatPosition === 'L')?.grade).toBe(
      bench1.find((e) => e.seatPosition === 'R')?.grade
    );
    expect(bench1.find((e) => e.seatPosition === 'M')?.grade).not.toBe(
      bench1.find((e) => e.seatPosition === 'L')?.grade
    );

    const afterDelete = deleteSavedSeatPlanPreset(saved[0].id);
    expect(afterDelete).toHaveLength(0);
  });

  it('paginates 3-seat bench sticker cards into 2-column wide pages (8 per A4) instead of cramped 3-column pages', () => {
    const tenBenches = Array.from({ length: 10 }, (_, i) => ({ benchNo: i + 1 }));
    const threeSeatPages = paginateBenchCardsForPrint(tenBenches, 3);
    expect(threeSeatPages.colsPerRow).toBe(2);
    expect(threeSeatPages.perPage).toBe(8);
    expect(threeSeatPages.pages).toHaveLength(2);
    expect(threeSeatPages.pages[0]).toHaveLength(8);
    expect(threeSeatPages.pages[1]).toHaveLength(2);

    const twoSeatPages = paginateBenchCardsForPrint(tenBenches, 2);
    expect(twoSeatPages.colsPerRow).toBe(3);
    expect(twoSeatPages.perPage).toBe(12);
    expect(twoSeatPages.pages).toHaveLength(1);
  });
});


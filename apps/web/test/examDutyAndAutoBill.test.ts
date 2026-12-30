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

import type { TeacherRecord } from '../src/services/teacherRBACService';
import type { ExamHallRoom } from '../src/services/examSeatPlanService';
import {
  amountToBanglaWords,
  computeExamDutySummaryAndBill,
  detectSessionDutyConflicts,
  extractExamSessionsFromRoutines,
  generateBalancedExamDutyRoster,
  isNightGuardStaff,
  splitTeachersAndStaffForDuty,
  type DutyHonorariumRates,
  type ExamDutySessionSlot,
} from '../src/lib/examDutyStudioUtils';
import { examDutyService } from '../src/services/examDutyService';
import { financeService } from '../src/services/financeService';

const makePerson = (
  id: string,
  name: string,
  designation: string,
  staffCategory: 'teacher' | 'staff' = 'teacher'
): TeacherRecord => ({
  id,
  name,
  phone: `01700000${id.replace(/\D/g, '').padStart(3, '0')}`,
  designation,
  dob: '1988-01-01',
  status: 'active',
  staffCategory,
  passwordHash: '',
  mustChangePassword: false,
  createdAt: '2026-01-01T00:00:00.000Z',
});

const FOUR_ROOMS: ExamHallRoom[] = [
  { id: 'room-101', roomNo: '১০১', roomName: 'কক্ষ ১০১', cols: 3, rows: 7, seatsPerBench: 2 },
  { id: 'room-102', roomNo: '১০২', roomName: 'কক্ষ ১০২', cols: 3, rows: 7, seatsPerBench: 2 },
  { id: 'room-103', roomNo: '১০৩', roomName: 'কক্ষ ১০৩', cols: 3, rows: 7, seatsPerBench: 2 },
  { id: 'room-104', roomNo: '১০৪', roomName: 'কক্ষ ১০৪', cols: 3, rows: 7, seatsPerBench: 2 },
];

const buildSamplePersonnel = (): TeacherRecord[] => [
  makePerson('T-HM', 'মোঃ আব্দুল করিম', 'প্রধান শিক্ষক', 'teacher'),
  makePerson('T-AHM', 'মোঃ রফিকুল ইসলাম', 'সহকারী প্রধান শিক্ষক', 'teacher'),
  ...Array.from({ length: 8 }, (_, idx) =>
    makePerson(`T-${idx + 1}`, `সহকারী শিক্ষক ${idx + 1}`, 'সহকারী শিক্ষক', 'teacher')
  ),
  makePerson('S-1', 'কামাল উদ্দিন', 'অফিস সহকারী', 'staff'),
  makePerson('S-2', 'রহিম মিয়া', 'দপ্তরি', 'staff'),
  makePerson('S-3', 'সালমা বেগম', 'আয়া', 'staff'),
  makePerson('S-4', 'জসিম উদ্দিন', 'নৈশপ্রহরী', 'staff'),
];

const EIGHT_SESSIONS_MORNING_AFTERNOON: ExamDutySessionSlot[] = [
  { id: '2026-11-15__Morning', date: '2026-11-15', shift: 'Morning', subjectSummary: 'বাংলা ১ম' },
  { id: '2026-11-15__Afternoon', date: '2026-11-15', shift: 'Afternoon', subjectSummary: 'বাংলা ২য়' },
  { id: '2026-11-16__Morning', date: '2026-11-16', shift: 'Morning', subjectSummary: 'ইংরেজি ১ম' },
  { id: '2026-11-16__Afternoon', date: '2026-11-16', shift: 'Afternoon', subjectSummary: 'ইংরেজি ২য়' },
  { id: '2026-11-17__Morning', date: '2026-11-17', shift: 'Morning', subjectSummary: 'গণিত' },
  { id: '2026-11-17__Afternoon', date: '2026-11-17', shift: 'Afternoon', subjectSummary: 'বিজ্ঞান' },
  { id: '2026-11-18__Morning', date: '2026-11-18', shift: 'Morning', subjectSummary: 'সমাজ' },
  { id: '2026-11-18__Afternoon', date: '2026-11-18', shift: 'Afternoon', subjectSummary: 'ধর্ম' },
];

describe('Exam Duty By-Rotation Distribution, Night Guard Rule, Signature Roster & Auto Bill', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('auto-detects Headmaster as Hall Secretary, suggests Hall Super, separates teachers from 4 staff, and flags Night Guard', () => {
    const personnel = buildSamplePersonnel();
    const split = splitTeachersAndStaffForDuty(personnel);

    expect(split.defaultHallSecretary?.id).toBe('T-HM');
    expect(split.suggestedHallSuper?.id).toBe('T-AHM');
    expect(split.teachers).toHaveLength(10);
    expect(split.staff).toHaveLength(4);

    const nightGuard = split.staff.find((s) => s.id === 'S-4')!;
    expect(isNightGuardStaff(nightGuard)).toBe(true);
    expect(isNightGuardStaff(split.staff.find((s) => s.id === 'S-1')!)).toBe(false);
  });

  it('assigns 4 room invigilators + 1 reliever per shift equally across remaining teachers with strict room & reliever by-rotation', () => {
    const personnel = buildSamplePersonnel();
    // 10 teachers total: T-HM = Hall Secretary, T-AHM = Hall Super -> 8 remaining teachers (T-1..T-8)
    // 8 sessions x (4 rooms * 1 teacher + 1 reliever = 5 duties/session) = 40 total teacher duties -> each of 8 teachers MUST get exactly 5 duties!
    // Reliever duties = 8 total across 8 teachers -> each of 8 teachers MUST get exactly 1 reliever duty (by-rotation)!
    // Room duties = 32 total across 8 teachers (4 each) -> NO teacher is placed in the same room in consecutive room assignments, and visits different rooms!

    const plan = generateBalancedExamDutyRoster({
      examId: 'EX-ANNUAL-2026',
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      personnel,
      rooms: FOUR_ROOMS,
      sessions: EIGHT_SESSIONS_MORNING_AFTERNOON,
      hallSecretaryId: 'T-HM',
      hallSuperId: 'T-AHM',
      teachersPerRoom: 1,
      relieversPerSession: 1,
      staffAllocationMode: 'per_session_count',
      staffPerSession: 2,
      staffTargetDutiesPerPerson: 4,
      approvedLeaves: [],
    });

    expect(plan.hallSecretaryId).toBe('T-HM');
    expect(plan.hallSuperId).toBe('T-AHM');
    expect(plan.sessions).toHaveLength(8);

    const totalByTeacher = new Map<string, number>();
    const relieverByTeacher = new Map<string, number>();
    const roomSeqByTeacher = new Map<string, string[]>();

    for (const sess of plan.sessions) {
      expect(sess.roomDuties).toHaveLength(4);
      expect(sess.relieverIds).toHaveLength(1);

      // Hall Secretary, Hall Super, and Staff must NEVER appear in room invigilators or relievers
      const sessionTeacherIds = [
        ...sess.roomDuties.flatMap((r) => r.teacherIds),
        ...sess.relieverIds,
      ];
      expect(sessionTeacherIds).toHaveLength(5);
      expect(new Set(sessionTeacherIds).size).toBe(5); // Zero double-booking in same session
      expect(sessionTeacherIds).not.toContain('T-HM');
      expect(sessionTeacherIds).not.toContain('T-AHM');
      expect(sessionTeacherIds.some((id) => id.startsWith('S-'))).toBe(false);

      for (const rd of sess.roomDuties) {
        for (const tid of rd.teacherIds) {
          totalByTeacher.set(tid, (totalByTeacher.get(tid) || 0) + 1);
          const seq = roomSeqByTeacher.get(tid) || [];
          seq.push(rd.roomId);
          roomSeqByTeacher.set(tid, seq);
        }
      }
      for (const rid of sess.relieverIds) {
        totalByTeacher.set(rid, (totalByTeacher.get(rid) || 0) + 1);
        relieverByTeacher.set(rid, (relieverByTeacher.get(rid) || 0) + 1);
      }
    }

    // 1. Exact equal total duty distribution (each of the 8 teachers gets 5 duties)
    for (let i = 1; i <= 8; i++) {
      const tid = `T-${i}`;
      expect(totalByTeacher.get(tid)).toBe(5);
      // 2. Reliever by-rotation: every teacher served as Reliever exactly 1 time!
      expect(relieverByTeacher.get(tid)).toBe(1);

      // 3. Room by-rotation: no consecutive identical room & at least 3 distinct rooms visited across their 4 room duties!
      const roomsVisited = roomSeqByTeacher.get(tid) || [];
      expect(roomsVisited).toHaveLength(4);
      for (let k = 1; k < roomsVisited.length; k++) {
        expect(roomsVisited[k]).not.toBe(roomsVisited[k - 1]);
      }
      expect(new Set(roomsVisited).size).toBeGreaterThanOrEqual(3);
    }
  });

  it('assigns Night Guard (নৈশপ্রহরী) ONLY to Afternoon shifts while balancing all 4 staff equally across all exams', () => {
    const personnel = buildSamplePersonnel();

    // 8 sessions (4 Morning, 4 Afternoon), 2 staff per session = 16 staff duties across 4 staff -> each staff gets 4 duties!
    // Night Guard (S-4, নৈশপ্রহরী) MUST have 0 Morning duties and 4 Afternoon duties!
    const plan = generateBalancedExamDutyRoster({
      examId: 'EX-STAFF-2026',
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      personnel,
      rooms: FOUR_ROOMS,
      sessions: EIGHT_SESSIONS_MORNING_AFTERNOON,
      hallSecretaryId: 'T-HM',
      hallSuperId: 'T-AHM',
      teachersPerRoom: 1,
      relieversPerSession: 1,
      staffAllocationMode: 'per_session_count',
      staffPerSession: 2,
      staffTargetDutiesPerPerson: 4,
      approvedLeaves: [],
    });

    const staffTotal = new Map<string, number>();
    const staffMorning = new Map<string, number>();
    const staffAfternoon = new Map<string, number>();

    for (const sess of plan.sessions) {
      expect(sess.staffDuties).toHaveLength(2);
      for (const sd of sess.staffDuties) {
        staffTotal.set(sd.staffId, (staffTotal.get(sd.staffId) || 0) + 1);
        if (sess.shift === 'Morning') {
          staffMorning.set(sd.staffId, (staffMorning.get(sd.staffId) || 0) + 1);
        } else {
          staffAfternoon.set(sd.staffId, (staffAfternoon.get(sd.staffId) || 0) + 1);
        }
      }
    }

    // Night Guard S-4 NEVER works in Morning, gets all 4 duties in Afternoon!
    expect(staffMorning.get('S-4') || 0).toBe(0);
    expect(staffAfternoon.get('S-4')).toBe(4);
    expect(staffTotal.get('S-4')).toBe(4);

    // All 4 staff members get equal 4 duties total!
    expect(staffTotal.get('S-1')).toBe(4);
    expect(staffTotal.get('S-2')).toBe(4);
    expect(staffTotal.get('S-3')).toBe(4);

    // Also test custom per-person target mode (e.g., each of 4 staff gets custom target = 3 duties -> 12 duties total)
    const customQuotaPlan = generateBalancedExamDutyRoster({
      examId: 'EX-STAFF-QUOTA',
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      personnel,
      rooms: FOUR_ROOMS,
      sessions: EIGHT_SESSIONS_MORNING_AFTERNOON,
      hallSecretaryId: 'T-HM',
      hallSuperId: 'T-AHM',
      teachersPerRoom: 1,
      relieversPerSession: 1,
      staffAllocationMode: 'per_person_target',
      staffPerSession: 2,
      staffTargetDutiesPerPerson: 3,
      approvedLeaves: [],
    });

    const quotaCounts = new Map<string, number>();
    for (const sess of customQuotaPlan.sessions) {
      for (const sd of sess.staffDuties) {
        quotaCounts.set(sd.staffId, (quotaCounts.get(sd.staffId) || 0) + 1);
        if (sd.staffId === 'S-4') {
          expect(sess.shift).toBe('Afternoon');
        }
      }
    }
    expect(quotaCounts.get('S-1')).toBe(3);
    expect(quotaCounts.get('S-2')).toBe(3);
    expect(quotaCounts.get('S-3')).toBe(3);
    expect(quotaCounts.get('S-4')).toBe(3);
  });

  it('respects approved teacher leaves, extracts sessions from saved exam routines, and detects manual double-booking conflicts', () => {
    localStorage.setItem(
      'sms_exam_routines_v1',
      JSON.stringify({
        'বার্ষিক পরীক্ষা ২০২৬__6th': [
          {
            id: 'r1',
            subjectName: 'বাংলা ১ম পত্র',
            examDate: '2026-11-20',
            dayLabelBn: 'শুক্রবার',
            startTime: '10:00',
            endTime: '13:00',
            shift: 'morning',
          },
          {
            id: 'r2',
            subjectName: 'ইংরেজি ১ম পত্র',
            examDate: '2026-11-20',
            dayLabelBn: 'শুক্রবার',
            startTime: '14:00',
            endTime: '17:00',
            shift: 'afternoon',
          },
        ],
      })
    );

    const extracted = extractExamSessionsFromRoutines('বার্ষিক পরীক্ষা ২০২৬');
    expect(extracted).toHaveLength(2);
    expect(extracted[0].shift).toBe('Morning');
    expect(extracted[1].shift).toBe('Afternoon');

    const personnel = buildSamplePersonnel();
    const plan = generateBalancedExamDutyRoster({
      examId: 'EX-LEAVE',
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      personnel,
      rooms: FOUR_ROOMS.slice(0, 2),
      sessions: extracted,
      hallSecretaryId: 'T-HM',
      hallSuperId: 'T-AHM',
      teachersPerRoom: 1,
      relieversPerSession: 1,
      staffAllocationMode: 'per_session_count',
      staffPerSession: 2,
      staffTargetDutiesPerPerson: 2,
      approvedLeaves: [
        {
          teacherId: 'T-1',
          teacherName: 'সহকারী শিক্ষক 1',
          startDate: '2026-11-20',
          endDate: '2026-11-20',
          status: 'approved',
        },
      ],
    });

    // T-1 is on leave on 2026-11-20, so must not be assigned
    const allAssigned = plan.sessions.flatMap((s) => [
      ...s.roomDuties.flatMap((r) => r.teacherIds),
      ...s.relieverIds,
    ]);
    expect(allAssigned).not.toContain('T-1');

    // Simulate an admin mistake: placing the same teacher in Room 101 AND as Reliever in session 0
    const brokenSession = {
      ...plan.sessions[0],
      relieverIds: [plan.sessions[0].roomDuties[0].teacherIds[0]],
    };
    const conflicts = detectSessionDutyConflicts(
      brokenSession,
      plan.hallSecretaryId,
      plan.hallSuperId
    );
    expect(conflicts.duplicatePersonIds).toContain(
      plan.sessions[0].roomDuties[0].teacherIds[0]
    );
  });

  it('calculates auto duty bill with manual (+/-) corrections, converts totals to Bangla words, and upserts Finance Expense without duplicating', () => {
    const personnel = buildSamplePersonnel();
    const plan = generateBalancedExamDutyRoster({
      examId: 'EX-BILL-2026',
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      personnel,
      rooms: FOUR_ROOMS,
      sessions: EIGHT_SESSIONS_MORNING_AFTERNOON,
      hallSecretaryId: 'T-HM',
      hallSuperId: 'T-AHM',
      teachersPerRoom: 1,
      relieversPerSession: 1,
      staffAllocationMode: 'per_session_count',
      staffPerSession: 2,
      staffTargetDutiesPerPerson: 4,
      approvedLeaves: [],
    });

    examDutyService.saveDutyPlan(plan);

    const rates: DutyHonorariumRates = {
      hallSecretaryMode: 'fixed_total',
      hallSecretaryRate: 2000,
      hallSuperMode: 'fixed_total',
      hallSuperRate: 1500,
      invigilatorRatePerDuty: 200,
      relieverRatePerDuty: 200,
      staffRatePerDuty: 150,
    };

    // Base calculation:
    // Hall Secretary = 2000
    // Hall Super = 1500
    // 8 Teachers x 5 duties x 200 = 8000
    // 4 Staff x 4 duties x 150 = 2400
    // Base total = 13,900
    // Apply manual correction on T-1: +1 extra substitute duty (+200) & +100 hospitality allowance = +300 -> 14,200
    const bill = computeExamDutySummaryAndBill({
      plan,
      personnel,
      rates,
      overrides: {
        'T-1': {
          personId: 'T-1',
          dutyAdjustment: 1,
          extraAllowance: 100,
          deduction: 0,
        },
      },
    });

    expect(bill.rows).toHaveLength(14); // 1 Sec + 1 Super + 8 Teachers + 4 Staff
    const t1Row = bill.rows.find((r) => r.personId === 'T-1')!;
    expect(t1Row.rosterDuties).toBe(5);
    expect(t1Row.effectiveDuties).toBe(6);
    expect(t1Row.netPayable).toBe(1300);
    expect(bill.grandTotal).toBe(14200);

    const words = amountToBanglaWords(14200);
    expect(words).toContain('চৌদ্দ হাজার দুইশত');
    expect(words).toContain('টাকা মাত্র');

    // Post to Finance Expense twice (e.g. after correcting a mistake) -> must update same voucher without creating duplicates!
    const v1 = examDutyService.postBillToFinanceExpense({
      examId: 'EX-BILL-2026',
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      bill,
      paymentMethod: 'Cash',
    });
    expect(v1.amount).toBe(14200);

    const billCorrected = computeExamDutySummaryAndBill({
      plan,
      personnel,
      rates,
      overrides: {},
    });
    const v2 = examDutyService.postBillToFinanceExpense({
      examId: 'EX-BILL-2026',
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      bill: billCorrected,
      paymentMethod: 'Cash',
    });
    expect(v2.id).toBe(v1.id);
    expect(v2.amount).toBe(13900);

    const allExpenses = financeService
      .getExpenses()
      .filter((e) => e.id === 'EXP-DUTY-EX-BILL-2026');
    expect(allExpenses).toHaveLength(1);
    expect(allExpenses[0].amount).toBe(13900);
  });
});

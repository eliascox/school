import type { TeacherRecord } from '@/services/teacherRBACService';
import type { ExamHallRoom } from '@/services/examSeatPlanService';
import {
  getEffectiveStaffCategory,
  isTeacherActiveStatus,
  sortTeachersExecutive,
} from '@/components/teacher/teacherUtils';
import {
  loadAllExamRoutines,
  resolveEntryShift,
} from '@/lib/examRoutineUtils';
import { toBanglaDigits } from '@/lib/seatPlanUtils';

export type DutyRoleType =
  | 'hall_secretary'
  | 'hall_super'
  | 'room_invigilator'
  | 'reliever'
  | 'staff_duty';

export type StaffAllocationMode = 'per_session_count' | 'per_person_target';
export type StaffShiftRestriction = 'any' | 'Morning' | 'Afternoon';

export interface ExamDutySessionSlot {
  id: string;
  date: string; // YYYY-MM-DD
  shift: 'Morning' | 'Afternoon';
  subjectSummary?: string;
}

export interface RoomInvigilatorSlot {
  roomId: string;
  roomNo: string;
  roomName: string;
  teacherIds: string[];
  teacherNames: string[];
}

export interface StaffDutySlot {
  staffId: string;
  staffName: string;
  designation: string;
  taskLabel: string;
}

export interface ExamSessionDutyAssignment {
  sessionId: string;
  date: string;
  shift: 'Morning' | 'Afternoon';
  subjectSummary?: string;
  roomDuties: RoomInvigilatorSlot[];
  relieverIds: string[];
  relieverNames: string[];
  staffDuties: StaffDutySlot[];
}

export interface ExamDutyRosterPlan {
  examId: string;
  examTitle: string;
  hallSecretaryId: string;
  hallSecretaryName: string;
  hallSecretaryDesignation: string;
  hallSuperId: string;
  hallSuperName: string;
  hallSuperDesignation: string;
  teachersPerRoom: number;
  relieversPerSession: number;
  staffAllocationMode: StaffAllocationMode;
  staffPerSession: number;
  staffTargetDutiesPerPerson: number;
  staffShiftRestrictions: Record<string, StaffShiftRestriction>;
  sessions: ExamSessionDutyAssignment[];
  updatedAt: string;
}

export interface DutyHonorariumRates {
  hallSecretaryMode: 'per_session' | 'fixed_total';
  hallSecretaryRate: number;
  hallSuperMode: 'per_session' | 'fixed_total';
  hallSuperRate: number;
  invigilatorRatePerDuty: number;
  relieverRatePerDuty: number;
  staffRatePerDuty: number;
}

export interface DutyBillLineOverride {
  personId: string;
  isManualExtra?: boolean;
  manualName?: string;
  manualDesignation?: string;
  manualRole?: DutyRoleType;
  manualBaseDuties?: number;
  dutyAdjustment: number;
  customRate?: number;
  extraAllowance: number;
  deduction: number;
  excluded?: boolean;
  remarks?: string;
}

export interface DutyBillComputedRow {
  personId: string;
  name: string;
  designation: string;
  role: DutyRoleType;
  roleLabelBn: string;
  roleLabelEn: string;
  roomDuties: number;
  relieverDuties: number;
  staffDuties: number;
  distinctRoomsCount: number;
  rosterDuties: number;
  dutyAdjustment: number;
  effectiveDuties: number;
  isFixedLumpSum: boolean;
  unitRate: number;
  grossDutyAmount: number;
  extraAllowance: number;
  deduction: number;
  netPayable: number;
  remarks: string;
  excluded: boolean;
}

export interface ComputedExamDutyBill {
  rows: DutyBillComputedRow[];
  activeRows: DutyBillComputedRow[];
  totalTeachersBilled: number;
  totalStaffBilled: number;
  totalDutyUnits: number;
  grossTotal: number;
  totalExtraAllowance: number;
  totalDeduction: number;
  grandTotal: number;
  grandTotalWordsBn: string;
}

export interface ApprovedLeaveLike {
  teacherId: string;
  teacherName?: string;
  startDate: string;
  endDate: string;
  status: string;
}

export const DEFAULT_DUTY_HONORARIUM_RATES: DutyHonorariumRates = {
  hallSecretaryMode: 'fixed_total',
  hallSecretaryRate: 2000,
  hallSuperMode: 'fixed_total',
  hallSuperRate: 1500,
  invigilatorRatePerDuty: 200,
  relieverRatePerDuty: 200,
  staffRatePerDuty: 150,
};

export const STAFF_TASK_ROTATION_LABELS: string[] = [
  'ঘণ্টা সংকেত ও সময় ব্যবস্থাপনা',
  'উত্তরপত্র, স্টেশনারি ও পানি সরবরাহ',
  'গেট নিয়ন্ত্রণ ও কেন্দ্র শৃঙ্খলা',
  'কক্ষ প্রস্তুত ও পরিচ্ছন্নতা সহায়তা',
];

const NIGHT_GUARD_KEYWORDS = [
  'নৈশপ্রহরী',
  'নৈশ প্রহরী',
  'রাতের প্রহরী',
  'নাইট গার্ড',
  'night guard',
  'night watchman',
  'watchman',
];

export function isNightGuardStaff(
  person: Pick<TeacherRecord, 'designation' | 'name'>
): boolean {
  const hay = `${person.designation || ''} ${person.name || ''}`.toLowerCase();
  return NIGHT_GUARD_KEYWORDS.some((kw) => hay.includes(kw));
}

export function resolveStaffShiftRestriction(
  person: Pick<TeacherRecord, 'id' | 'designation' | 'name'>,
  customMap?: Record<string, StaffShiftRestriction>
): StaffShiftRestriction {
  const explicit = customMap?.[person.id];
  if (explicit === 'Morning' || explicit === 'Afternoon' || explicit === 'any') {
    return explicit;
  }
  return isNightGuardStaff(person) ? 'Afternoon' : 'any';
}

export function isHeadmasterDesignation(designation?: string): boolean {
  const d = String(designation || '').trim().toLowerCase();
  if (!d) return false;
  if (
    d.includes('সহকারী') ||
    d.includes('assistant') ||
    d.includes('উপাধ্যক্ষ') ||
    d.includes('vice')
  ) {
    return false;
  }
  return (
    d.includes('প্রধান শিক্ষক') ||
    d.includes('অধ্যক্ষ') ||
    d.includes('headmaster') ||
    d.includes('head teacher') ||
    d.includes('principal')
  );
}

export function splitTeachersAndStaffForDuty(records: TeacherRecord[]): {
  teachers: TeacherRecord[];
  staff: TeacherRecord[];
  defaultHallSecretary: TeacherRecord | null;
  suggestedHallSuper: TeacherRecord | null;
} {
  const active = sortTeachersExecutive(
    (records || []).filter((r) => r && r.id && isTeacherActiveStatus(r.status))
  );

  const teachers = active.filter((r) => getEffectiveStaffCategory(r) === 'teacher');
  const staff = active.filter((r) => getEffectiveStaffCategory(r) === 'staff');

  const defaultHallSecretary =
    teachers.find((t) => isHeadmasterDesignation(t.designation)) || teachers[0] || null;

  const remainingForSuper = teachers.filter((t) => t.id !== defaultHallSecretary?.id);
  const suggestedHallSuper =
    remainingForSuper.find((t) => {
      const d = (t.designation || '').toLowerCase();
      return (
        d.includes('সহকারী প্রধান') ||
        d.includes('উপাধ্যক্ষ') ||
        d.includes('সিনিয়র') ||
        d.includes('সিনিয়র') ||
        d.includes('জ্যেষ্ঠ')
      );
    }) ||
    remainingForSuper[0] ||
    null;

  return {
    teachers,
    staff,
    defaultHallSecretary,
    suggestedHallSuper,
  };
}

/**
 * Extracts unique chronological (date, Morning/Afternoon) exam sessions
 * from saved exam routines (`sms_exam_routines_v1`) matching `examTitle`.
 */
export function extractExamSessionsFromRoutines(examTitle: string): ExamDutySessionSlot[] {
  const cleanTitle = String(examTitle || '').trim().toLowerCase();
  if (!cleanTitle) return [];
  const all = loadAllExamRoutines();

  const slotMap = new Map<
    string,
    { date: string; shift: 'Morning' | 'Afternoon'; subjects: Set<string> }
  >();

  for (const [scopeKey, entries] of Object.entries(all)) {
    const [routineExam] = scopeKey.split('__');
    if (routineExam !== cleanTitle || !Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry?.examDate) continue;
      const shift: 'Morning' | 'Afternoon' =
        resolveEntryShift(entry) === 'afternoon' ? 'Afternoon' : 'Morning';
      const id = `${entry.examDate}__${shift}`;
      if (!slotMap.has(id)) {
        slotMap.set(id, { date: entry.examDate, shift, subjects: new Set() });
      }
      if (entry.subjectName?.trim()) {
        slotMap.get(id)!.subjects.add(entry.subjectName.trim());
      }
    }
  }

  return Array.from(slotMap.entries())
    .sort(([, a], [, b]) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.shift === 'Morning' ? -1 : 1;
    })
    .map(([id, val]) => ({
      id,
      date: val.date,
      shift: val.shift,
      subjectSummary: Array.from(val.subjects).slice(0, 3).join(', '),
    }));
}

/**
 * Generates sequential exam dates skipping Friday (5) and Saturday (6) in Bangladesh.
 */
export function buildQuickExamSessions(params: {
  startDate: string;
  daysCount: number;
  shiftsMode: 'morning_only' | 'both_shifts' | 'afternoon_only';
  skipWeekdays?: number[];
}): ExamDutySessionSlot[] {
  const skip = params.skipWeekdays ?? [5, 6];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((params.startDate || '').trim());
  const base = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    : new Date();
  const safeDays = Math.min(30, Math.max(1, Math.round(params.daysCount || 5)));

  const sessions: ExamDutySessionSlot[] = [];
  const cursor = new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate())
  );

  for (let d = 0; d < safeDays; d++) {
    let guard = 0;
    while (skip.includes(cursor.getUTCDay()) && guard < 14) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard += 1;
    }
    const yyyy = cursor.getUTCFullYear();
    const mm = String(cursor.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(cursor.getUTCDate()).padStart(2, '0');
    const iso = `${yyyy}-${mm}-${dd}`;

    if (params.shiftsMode === 'morning_only' || params.shiftsMode === 'both_shifts') {
      sessions.push({
        id: `${iso}__Morning`,
        date: iso,
        shift: 'Morning',
        subjectSummary: `পরীক্ষা দিবস ${toBanglaDigits(d + 1)} (সকাল)`,
      });
    }
    if (params.shiftsMode === 'afternoon_only' || params.shiftsMode === 'both_shifts') {
      sessions.push({
        id: `${iso}__Afternoon`,
        date: iso,
        shift: 'Afternoon',
        subjectSummary: `পরীক্ষা দিবস ${toBanglaDigits(d + 1)} (বিকাল)`,
      });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return sessions;
}

/**
 * Exact Min-Cost Bipartite Matching (Hungarian / Potentials Shortest Augmenting Path)
 * Matches `n` teachers (`n <= m`) to `m` room slots minimizing total room-repetition cost.
 */
function solveMinCostAssignment(costMatrix: number[][]): number[] {
  const n = costMatrix.length;
  if (n === 0) return [];
  const m = costMatrix[0]?.length || 0;
  if (m === 0) return Array(n).fill(-1);

  // Hungarian algorithm (1-indexed) requires n <= m
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(m + 1).fill(0);
  const p = new Array<number>(m + 1).fill(0);
  const way = new Array<number>(m + 1).fill(0);

  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(m + 1).fill(Number.POSITIVE_INFINITY);
    const used = new Array<boolean>(m + 1).fill(false);

    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Number.POSITIVE_INFINITY;
      let j1 = 0;

      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = costMatrix[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }

      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const assignment = new Array<number>(n).fill(-1);
  for (let j = 1; j <= m; j++) {
    if (p[j] > 0 && p[j] <= n) {
      assignment[p[j] - 1] = j - 1;
    }
  }
  return assignment;
}

export function generateBalancedExamDutyRoster(params: {
  examId: string;
  examTitle: string;
  personnel: TeacherRecord[];
  rooms: ExamHallRoom[];
  sessions: ExamDutySessionSlot[];
  hallSecretaryId?: string;
  hallSuperId?: string;
  teachersPerRoom?: number;
  relieversPerSession?: number;
  staffAllocationMode?: StaffAllocationMode;
  staffPerSession?: number;
  staffTargetDutiesPerPerson?: number;
  staffShiftRestrictions?: Record<string, StaffShiftRestriction>;
  approvedLeaves?: ApprovedLeaveLike[];
}): ExamDutyRosterPlan {
  const split = splitTeachersAndStaffForDuty(params.personnel);
  const allById = new Map(params.personnel.map((p) => [p.id, p]));

  const secretaryRecord =
    (params.hallSecretaryId ? allById.get(params.hallSecretaryId) : null) ||
    split.defaultHallSecretary;
  const hallSecretaryId = secretaryRecord?.id || '';

  const superCandidate =
    params.hallSuperId && params.hallSuperId !== hallSecretaryId
      ? allById.get(params.hallSuperId)
      : split.teachers.find(
          (t) => t.id === split.suggestedHallSuper?.id && t.id !== hallSecretaryId
        ) || split.teachers.find((t) => t.id !== hallSecretaryId);
  const hallSuperId = superCandidate?.id || '';

  const teachersPerRoom = Math.max(1, Math.min(4, Math.round(params.teachersPerRoom ?? 1)));
  const relieversPerSession = Math.max(
    0,
    Math.min(6, Math.round(params.relieversPerSession ?? 1))
  );
  const staffAllocationMode: StaffAllocationMode =
    params.staffAllocationMode || 'per_session_count';
  const staffPerSession = Math.max(0, Math.round(params.staffPerSession ?? 2));
  const staffTargetDutiesPerPerson = Math.max(
    0,
    Math.round(params.staffTargetDutiesPerPerson ?? 4)
  );

  // Build effective staff shift restriction map (auto-restricting Night Guard to Afternoon)
  const effectiveStaffRestrictions: Record<string, StaffShiftRestriction> = {};
  for (const st of split.staff) {
    effectiveStaffRestrictions[st.id] = resolveStaffShiftRestriction(
      st,
      params.staffShiftRestrictions
    );
  }

  // Invigilator & Reliever Teacher Pool (excludes Hall Secretary, Hall Super, and all Staff)
  const teacherPool = split.teachers.filter(
    (t) => t.id !== hallSecretaryId && t.id !== hallSuperId
  );
  const teacherBaseIdx = new Map(teacherPool.map((t, idx) => [t.id, idx]));

  const isOnApprovedLeave = (person: TeacherRecord, dateIso: string): boolean => {
    const leaves = params.approvedLeaves || [];
    const pId = person.id.toLowerCase();
    const pName = (person.name || '').trim().toLowerCase();
    return leaves.some(
      (l) =>
        l.status === 'approved' &&
        l.startDate <= dateIso &&
        l.endDate >= dateIso &&
        (l.teacherId.toLowerCase() === pId ||
          (Boolean(pName) && (l.teacherName || '').trim().toLowerCase() === pName))
    );
  };

  // Teacher tracking state for equal total load + Reliever by-rotation + Room by-rotation
  const teacherTotalDuties = new Map<string, number>();
  const teacherRelieverDuties = new Map<string, number>();
  const teacherLastSessionIdx = new Map<string, number>();
  const teacherLastRelieverSessionIdx = new Map<string, number>();
  const teacherLastRoomId = new Map<string, string>();
  const teacherRoomVisits = new Map<string, Map<string, number>>();
  const teacherDatesWorked = new Map<string, Set<string>>();

  for (const t of teacherPool) {
    teacherTotalDuties.set(t.id, 0);
    teacherRelieverDuties.set(t.id, 0);
    teacherLastSessionIdx.set(t.id, -99);
    teacherLastRelieverSessionIdx.set(t.id, -99);
    teacherRoomVisits.set(t.id, new Map());
    teacherDatesWorked.set(t.id, new Set());
  }

  // Precompute staff eligible sessions & per-session slot counts
  const orderedSessions = [...params.sessions];
  const isStaffEligibleForSession = (
    st: TeacherRecord,
    sess: ExamDutySessionSlot
  ): boolean => {
    if (isOnApprovedLeave(st, sess.date)) return false;
    const rule = effectiveStaffRestrictions[st.id] || 'any';
    if (rule !== 'any' && rule !== sess.shift) return false;
    return true;
  };

  const staffSessionSlotCounts: number[] = new Array(orderedSessions.length).fill(0);
  const staffTargetByPerson = new Map<string, number>();

  if (split.staff.length > 0 && orderedSessions.length > 0) {
    if (staffAllocationMode === 'per_session_count') {
      let totalPlannedSlots = 0;
      for (let s = 0; s < orderedSessions.length; s++) {
        const eligCount = split.staff.filter((st) =>
          isStaffEligibleForSession(st, orderedSessions[s])
        ).length;
        const slots = Math.min(eligCount, staffPerSession);
        staffSessionSlotCounts[s] = slots;
        totalPlannedSlots += slots;
      }
      const perPersonAvg = totalPlannedSlots / split.staff.length;
      for (const st of split.staff) {
        const maxPossible = orderedSessions.filter((sess) =>
          isStaffEligibleForSession(st, sess)
        ).length;
        staffTargetByPerson.set(st.id, Math.min(maxPossible, perPersonAvg));
      }
    } else {
      // per_person_target mode: each staff member gets up to staffTargetDutiesPerPerson duties
      let afternoonOnlyQuota = 0;
      let morningOnlyQuota = 0;
      let totalQuota = 0;

      for (const st of split.staff) {
        const maxPossible = orderedSessions.filter((sess) =>
          isStaffEligibleForSession(st, sess)
        ).length;
        const q = Math.min(maxPossible, staffTargetDutiesPerPerson);
        staffTargetByPerson.set(st.id, q);
        totalQuota += q;
        const rule = effectiveStaffRestrictions[st.id] || 'any';
        if (rule === 'Afternoon') afternoonOnlyQuota += q;
        else if (rule === 'Morning') morningOnlyQuota += q;
      }

      const maxCapPerSession = orderedSessions.map(
        (sess) =>
          split.staff.filter((st) => isStaffEligibleForSession(st, sess)).length
      );

      // Step 1: Reserve required slots in Afternoon / Morning sessions for restricted staff first
      let remainingToAllocate = totalQuota;
      const afternoonIndices = orderedSessions
        .map((sess, i) => (sess.shift === 'Afternoon' ? i : -1))
        .filter((i) => i >= 0);
      const morningIndices = orderedSessions
        .map((sess, i) => (sess.shift === 'Morning' ? i : -1))
        .filter((i) => i >= 0);

      let cursorA = 0;
      while (afternoonOnlyQuota > 0 && afternoonIndices.length > 0) {
        const idx = afternoonIndices[cursorA % afternoonIndices.length];
        if (staffSessionSlotCounts[idx] < maxCapPerSession[idx]) {
          staffSessionSlotCounts[idx] += 1;
          afternoonOnlyQuota -= 1;
          remainingToAllocate -= 1;
        }
        cursorA += 1;
        if (cursorA > afternoonIndices.length * split.staff.length + 10) break;
      }

      let cursorM = 0;
      while (morningOnlyQuota > 0 && morningIndices.length > 0) {
        const idx = morningIndices[cursorM % morningIndices.length];
        if (staffSessionSlotCounts[idx] < maxCapPerSession[idx]) {
          staffSessionSlotCounts[idx] += 1;
          morningOnlyQuota -= 1;
          remainingToAllocate -= 1;
        }
        cursorM += 1;
        if (cursorM > morningIndices.length * split.staff.length + 10) break;
      }

      // Step 2: Spread remaining flexible quota evenly across sessions with lowest current slots
      let guard = 0;
      while (remainingToAllocate > 0 && guard < 1000) {
        guard += 1;
        let bestIdx = -1;
        for (let i = 0; i < orderedSessions.length; i++) {
          if (staffSessionSlotCounts[i] >= maxCapPerSession[i]) continue;
          if (
            bestIdx === -1 ||
            staffSessionSlotCounts[i] < staffSessionSlotCounts[bestIdx]
          ) {
            bestIdx = i;
          }
        }
        if (bestIdx === -1) break;
        staffSessionSlotCounts[bestIdx] += 1;
        remainingToAllocate -= 1;
      }
    }
  }

  const staffAssignedCount = new Map<string, number>();
  const staffDatesWorked = new Map<string, Set<string>>();
  const staffBaseIdx = new Map(split.staff.map((st, idx) => [st.id, idx]));
  for (const st of split.staff) {
    staffAssignedCount.set(st.id, 0);
    staffDatesWorked.set(st.id, new Set());
  }

  const generatedSessions: ExamSessionDutyAssignment[] = [];

  for (let sIdx = 0; sIdx < orderedSessions.length; sIdx++) {
    const sess = orderedSessions[sIdx];

    // ─── 1. TEACHERS: ROOM INVIGILATORS + RELIEVER BY-ROTATION ────────────
    const eligibleTeachers = teacherPool.filter(
      (t) => !isOnApprovedLeave(t, sess.date)
    );

    const expandedRoomSlots: Array<{
      roomId: string;
      roomNo: string;
      roomName: string;
      roomIdx: number;
    }> = [];
    params.rooms.forEach((rm, rIdx) => {
      for (let k = 0; k < teachersPerRoom; k++) {
        expandedRoomSlots.push({
          roomId: rm.id,
          roomNo: rm.roomNo,
          roomName: rm.roomName,
          roomIdx: rIdx,
        });
      }
    });

    const totalTeachersNeeded = expandedRoomSlots.length + relieversPerSession;

    // Phase 1A: Pick the exact working teachers for this session by lowest total duties
    const sortedCandidates = [...eligibleTeachers].sort((a, b) => {
      const totA = teacherTotalDuties.get(a.id) || 0;
      const totB = teacherTotalDuties.get(b.id) || 0;
      if (totA !== totB) return totA - totB;

      const sameDayA = teacherDatesWorked.get(a.id)?.has(sess.date) ? 1 : 0;
      const sameDayB = teacherDatesWorked.get(b.id)?.has(sess.date) ? 1 : 0;
      if (sameDayA !== sameDayB) return sameDayA - sameDayB;

      const lastA = teacherLastSessionIdx.get(a.id) ?? -99;
      const lastB = teacherLastSessionIdx.get(b.id) ?? -99;
      if (lastA !== lastB) return lastA - lastB;

      const rotA = ((teacherBaseIdx.get(a.id) || 0) + sIdx) % Math.max(1, teacherPool.length);
      const rotB = ((teacherBaseIdx.get(b.id) || 0) + sIdx) % Math.max(1, teacherPool.length);
      return rotA - rotB;
    });

    const workingTeachers = sortedCandidates.slice(0, totalTeachersNeeded);

    // Phase 1B: Choose Reliever(s) from workingTeachers by-rotation
    // (lowest reliever count first; tie-break by HIGHER totalDuties so nobody finishes quota with 0 reliever duties!)
    const actualRelieverCount =
      workingTeachers.length > expandedRoomSlots.length
        ? Math.min(relieversPerSession, workingTeachers.length - expandedRoomSlots.length)
        : workingTeachers.length > 0 && expandedRoomSlots.length === 0
          ? Math.min(relieversPerSession, workingTeachers.length)
          : 0;

    const relieverSorted = [...workingTeachers].sort((a, b) => {
      const relA = teacherRelieverDuties.get(a.id) || 0;
      const relB = teacherRelieverDuties.get(b.id) || 0;
      if (relA !== relB) return relA - relB;

      const totA = teacherTotalDuties.get(a.id) || 0;
      const totB = teacherTotalDuties.get(b.id) || 0;
      if (totA !== totB) return totB - totA;

      const lastRelA = teacherLastRelieverSessionIdx.get(a.id) ?? -99;
      const lastRelB = teacherLastRelieverSessionIdx.get(b.id) ?? -99;
      if (lastRelA !== lastRelB) return lastRelA - lastRelB;

      return (teacherBaseIdx.get(a.id) || 0) - (teacherBaseIdx.get(b.id) || 0);
    });

    const chosenRelievers = relieverSorted.slice(0, actualRelieverCount);
    const chosenRelieverIdSet = new Set(chosenRelievers.map((t) => t.id));
    const roomTeachers = workingTeachers.filter((t) => !chosenRelieverIdSet.has(t.id));

    // Phase 1C: Optimal Room By-Rotation Bipartite Matching (Hungarian Min-Cost)
    const roomDutiesMap = new Map<string, RoomInvigilatorSlot>();
    for (const rm of params.rooms) {
      roomDutiesMap.set(rm.id, {
        roomId: rm.id,
        roomNo: rm.roomNo,
        roomName: rm.roomName,
        teacherIds: [],
        teacherNames: [],
      });
    }

    if (roomTeachers.length > 0 && expandedRoomSlots.length > 0) {
      const numRooms = Math.max(1, params.rooms.length);
      const costMatrix: number[][] = roomTeachers.map((t) => {
        const prevRoomId = teacherLastRoomId.get(t.id);
        const visitsMap = teacherRoomVisits.get(t.id)!;
        const tOrder = teacherBaseIdx.get(t.id) || 0;
        const preferredRoomIdx = (tOrder + sIdx) % numRooms;

        return expandedRoomSlots.map((slot) => {
          let cost = 0;
          // Penalty 1: Never assign the exact same room twice in a row when >= 2 rooms exist
          if (numRooms > 1 && prevRoomId && prevRoomId === slot.roomId) {
            cost += 100_000;
          }
          // Penalty 2: Visit unvisited/least-visited rooms first across the whole exam
          const pastVisits = visitsMap.get(slot.roomId) || 0;
          cost += pastVisits * 1_000;
          // Penalty 3: Smooth cyclic Latin-square shift day-to-day
          const cyclicDist = (slot.roomIdx - preferredRoomIdx + numRooms) % numRooms;
          cost += cyclicDist * 10;
          return cost;
        });
      });

      const matchedSlots = solveMinCostAssignment(costMatrix);
      roomTeachers.forEach((t, tRowIdx) => {
        const slotIdx = matchedSlots[tRowIdx];
        if (slotIdx === undefined || slotIdx < 0) return;
        const slot = expandedRoomSlots[slotIdx];
        const bucket = roomDutiesMap.get(slot.roomId);
        if (!bucket) return;
        bucket.teacherIds.push(t.id);
        bucket.teacherNames.push(t.name);

        // Update teacher tracking state
        teacherTotalDuties.set(t.id, (teacherTotalDuties.get(t.id) || 0) + 1);
        teacherLastSessionIdx.set(t.id, sIdx);
        teacherLastRoomId.set(t.id, slot.roomId);
        teacherDatesWorked.get(t.id)!.add(sess.date);
        const visits = teacherRoomVisits.get(t.id)!;
        visits.set(slot.roomId, (visits.get(slot.roomId) || 0) + 1);
      });
    }

    for (const rel of chosenRelievers) {
      teacherTotalDuties.set(rel.id, (teacherTotalDuties.get(rel.id) || 0) + 1);
      teacherRelieverDuties.set(rel.id, (teacherRelieverDuties.get(rel.id) || 0) + 1);
      teacherLastSessionIdx.set(rel.id, sIdx);
      teacherLastRelieverSessionIdx.set(rel.id, sIdx);
      teacherDatesWorked.get(rel.id)!.add(sess.date);
    }

    // ─── 2. SUPPORT STAFF: EQUAL DISTRIBUTION + NIGHT GUARD AFTERNOON RULE ─
    const staffNeededThisSession = staffSessionSlotCounts[sIdx] || 0;
    const eligibleStaff = split.staff.filter((st) => {
      if (!isStaffEligibleForSession(st, sess)) return false;
      if (staffAllocationMode === 'per_person_target') {
        const target = staffTargetByPerson.get(st.id) || 0;
        if ((staffAssignedCount.get(st.id) || 0) >= target) return false;
      }
      return true;
    });

    // Count remaining compatible sessions (from sIdx..end) per eligible staff member
    const remCompatByStaff = new Map<string, number>();
    for (const st of eligibleStaff) {
      let rem = 0;
      for (let futureIdx = sIdx; futureIdx < orderedSessions.length; futureIdx++) {
        if (isStaffEligibleForSession(st, orderedSessions[futureIdx])) rem += 1;
      }
      remCompatByStaff.set(st.id, rem);
    }

    const sortedStaff = [...eligibleStaff].sort((a, b) => {
      const countA = staffAssignedCount.get(a.id) || 0;
      const countB = staffAssignedCount.get(b.id) || 0;
      const targetA = staffTargetByPerson.get(a.id) || 0;
      const targetB = staffTargetByPerson.get(b.id) || 0;
      const needA = targetA - countA;
      const needB = targetB - countB;
      const remA = remCompatByStaff.get(a.id) || 1;
      const remB = remCompatByStaff.get(b.id) || 1;

      // Urgency Tier 0: Restricted staff (e.g. Night Guard in Afternoon) whose remaining needed duties >= remaining Afternoon sessions!
      const mustPickA = needA > 0 && needA >= remA ? 0 : 1;
      const mustPickB = needB > 0 && needB >= remB ? 0 : 1;
      if (mustPickA !== mustPickB) return mustPickA - mustPickB;

      if (countA !== countB) return countA - countB;

      const pressureA = needA / Math.max(1, remA);
      const pressureB = needB / Math.max(1, remB);
      if (Math.abs(pressureA - pressureB) > 1e-6) return pressureB - pressureA;

      const sameDayA = staffDatesWorked.get(a.id)?.has(sess.date) ? 1 : 0;
      const sameDayB = staffDatesWorked.get(b.id)?.has(sess.date) ? 1 : 0;
      if (sameDayA !== sameDayB) return sameDayA - sameDayB;

      const rotA = ((staffBaseIdx.get(a.id) || 0) + sIdx) % Math.max(1, split.staff.length);
      const rotB = ((staffBaseIdx.get(b.id) || 0) + sIdx) % Math.max(1, split.staff.length);
      return rotA - rotB;
    });

    const chosenStaff = sortedStaff.slice(0, staffNeededThisSession);
    const staffDuties: StaffDutySlot[] = chosenStaff.map((st, slotIdx) => {
      const prevCount = staffAssignedCount.get(st.id) || 0;
      staffAssignedCount.set(st.id, prevCount + 1);
      staffDatesWorked.get(st.id)!.add(sess.date);

      const defaultTask = isNightGuardStaff(st)
        ? 'গেট নিরাপত্তা ও বিকাল হল সহায়তা'
        : STAFF_TASK_ROTATION_LABELS[
            ((staffBaseIdx.get(st.id) || slotIdx) + prevCount) %
              STAFF_TASK_ROTATION_LABELS.length
          ];

      return {
        staffId: st.id,
        staffName: st.name,
        designation: st.designation || 'কর্মচারী',
        taskLabel: defaultTask,
      };
    });

    generatedSessions.push({
      sessionId: sess.id,
      date: sess.date,
      shift: sess.shift,
      subjectSummary: sess.subjectSummary || '',
      roomDuties: Array.from(roomDutiesMap.values()),
      relieverIds: chosenRelievers.map((t) => t.id),
      relieverNames: chosenRelievers.map((t) => t.name),
      staffDuties,
    });
  }

  return {
    examId: params.examId,
    examTitle: params.examTitle,
    hallSecretaryId,
    hallSecretaryName: secretaryRecord?.name || 'প্রধান শিক্ষক',
    hallSecretaryDesignation: secretaryRecord?.designation || 'প্রধান শিক্ষক',
    hallSuperId,
    hallSuperName: superCandidate?.name || '',
    hallSuperDesignation: superCandidate?.designation || 'হল সুপার',
    teachersPerRoom,
    relieversPerSession,
    staffAllocationMode,
    staffPerSession,
    staffTargetDutiesPerPerson,
    staffShiftRestrictions: effectiveStaffRestrictions,
    sessions: generatedSessions,
    updatedAt: new Date().toISOString(),
  };
}

export function detectSessionDutyConflicts(
  session: ExamSessionDutyAssignment,
  hallSecretaryId?: string,
  hallSuperId?: string,
  staffShiftRestrictions?: Record<string, StaffShiftRestriction>
): {
  duplicatePersonIds: string[];
  committeeOverlapIds: string[];
  shiftRuleViolationStaffIds: string[];
} {
  const counts = new Map<string, number>();
  const bump = (id: string) => {
    if (!id) return;
    counts.set(id, (counts.get(id) || 0) + 1);
  };

  session.roomDuties.forEach((rd) => rd.teacherIds.forEach(bump));
  session.relieverIds.forEach(bump);
  session.staffDuties.forEach((sd) => bump(sd.staffId));

  const duplicatePersonIds: string[] = [];
  const committeeOverlapIds: string[] = [];
  counts.forEach((c, id) => {
    if (c > 1) duplicatePersonIds.push(id);
    if (id === hallSecretaryId || id === hallSuperId) {
      committeeOverlapIds.push(id);
    }
  });

  const shiftRuleViolationStaffIds: string[] = [];
  session.staffDuties.forEach((sd) => {
    const rule = staffShiftRestrictions?.[sd.staffId];
    if (rule && rule !== 'any' && rule !== session.shift) {
      shiftRuleViolationStaffIds.push(sd.staffId);
    }
  });

  return {
    duplicatePersonIds,
    committeeOverlapIds,
    shiftRuleViolationStaffIds,
  };
}

const BN_UNDER_100: string[] = [
  'শূন্য',
  'এক',
  'দুই',
  'তিন',
  'চার',
  'পাঁচ',
  'ছয়',
  'সাত',
  'আট',
  'নয়',
  'দশ',
  'এগারো',
  'বারো',
  'তেরো',
  'চৌদ্দ',
  'পনেরো',
  'ষোলো',
  'সতেরো',
  'আঠারো',
  'উনিশ',
  'বিশ',
  'একুশ',
  'বাইশ',
  'তেত্রিশ'.replace('তেত্রিশ', 'তেইশ'),
  'চব্বিশ',
  'পঁচিশ',
  'ছাব্বিশ',
  'সাতাশ',
  'আটাশ',
  'ঊনত্রিশ',
  'ত্রিশ',
  'একত্রিশ',
  'বত্রিশ',
  'তেত্রিশ',
  'চৌত্রিশ',
  'পঁয়ত্রিশ',
  'ছত্রিশ',
  'সাঁইত্রিশ',
  'আটত্রিশ',
  'ঊনচল্লিশ',
  'চল্লিশ',
  'একচল্লিশ',
  'বিয়াল্লিশ',
  'তেতাল্লিশ',
  'চুয়াল্লিশ',
  'পঁয়তাল্লিশ',
  'ছেচল্লিশ',
  'সাতচল্লিশ',
  'আটচল্লিশ',
  'ঊনপঞ্চাশ',
  'পঞ্চাশ',
  'একান্ন',
  'বায়ান্ন',
  'তিপ্পান্ন',
  'চুয়ান্ন',
  'পঞ্চান্ন',
  'ছাপ্পান্ন',
  'সাতান্ন',
  'আটান্ন',
  'ঊনষাট',
  'ষাট',
  'একষট্টি',
  'বাষট্টি',
  'তেষট্টি',
  'চৌষট্টি',
  'পঁয়ষট্টি',
  'ছেষট্টি',
  'সাতষট্টি',
  'আটষট্টি',
  'ঊনসত্তর',
  'সত্তর',
  'একাত্তর',
  'বাহাত্তর',
  'তিয়াত্তর',
  'চুয়াত্তর',
  'পঁচাত্তর',
  'ছিয়াত্তর',
  'সাতাত্তর',
  'আটাত্তর',
  'ঊনআশি',
  'আশি',
  'একাশি',
  'বিরাশি',
  'তিরাশি',
  'চুরাশি',
  'পঁচাশি',
  'ছিয়াশি',
  'সাতাশি',
  'আটাশি',
  'ঊননব্বই',
  'নব্বই',
  'একানব্বই',
  'বিরানব্বই',
  'তিরানব্বই',
  'চুরানব্বই',
  'পঁচানব্বই',
  'ছিয়ানব্বই',
  'সাতানব্বই',
  'আটানব্বই',
  'নিরানব্বই',
];

function convertIntegerToBanglaWords(num: number): string {
  const n = Math.floor(Math.abs(num));
  if (n === 0) return 'শূন্য';
  if (n < 100) return BN_UNDER_100[n] || '';

  const parts: string[] = [];
  let rem = n;

  const crore = Math.floor(rem / 10_000_000);
  if (crore > 0) {
    parts.push(`${convertIntegerToBanglaWords(crore)} কোটি`);
    rem %= 10_000_000;
  }

  const lakh = Math.floor(rem / 100_000);
  if (lakh > 0) {
    parts.push(`${BN_UNDER_100[lakh]} লক্ষ`);
    rem %= 100_000;
  }

  const thousand = Math.floor(rem / 1_000);
  if (thousand > 0) {
    parts.push(`${BN_UNDER_100[thousand]} হাজার`);
    rem %= 1_000;
  }

  const hundred = Math.floor(rem / 100);
  if (hundred > 0) {
    parts.push(`${BN_UNDER_100[hundred]}শত`);
    rem %= 100;
  }

  if (rem > 0) {
    parts.push(BN_UNDER_100[rem]);
  }

  return parts.join(' ').trim();
}

export function amountToBanglaWords(amount: number): string {
  const rounded = Math.max(0, Math.round(Number(amount) || 0));
  return `${convertIntegerToBanglaWords(rounded)} টাকা মাত্র`;
}

function getDutyRoleLabels(role: DutyRoleType): { bn: string; en: string } {
  switch (role) {
    case 'hall_secretary':
      return { bn: 'হল সচিব', en: 'Hall Secretary' };
    case 'hall_super':
      return { bn: 'হল সুপার', en: 'Hall Superintendent' };
    case 'room_invigilator':
      return { bn: 'কক্ষ পরিদর্শক ও রিলিভার', en: 'Invigilator & Reliever' };
    case 'reliever':
      return { bn: 'রিলিভার শিক্ষক', en: 'Reliever Teacher' };
    case 'staff_duty':
      return { bn: 'পরীক্ষা কর্মচারী ডিউটি', en: 'Exam Support Staff' };
  }
}

export function computeExamDutySummaryAndBill(params: {
  plan: ExamDutyRosterPlan;
  personnel: TeacherRecord[];
  rates?: DutyHonorariumRates;
  overrides?: Record<string, DutyBillLineOverride>;
}): ComputedExamDutyBill {
  const rates = params.rates || DEFAULT_DUTY_HONORARIUM_RATES;
  const overrides = params.overrides || {};
  const split = splitTeachersAndStaffForDuty(params.personnel);
  const byId = new Map(params.personnel.map((p) => [p.id, p]));

  const roomCountById = new Map<string, number>();
  const relieverCountById = new Map<string, number>();
  const staffCountById = new Map<string, number>();
  const distinctRoomsById = new Map<string, Set<string>>();

  for (const sess of params.plan.sessions) {
    for (const rd of sess.roomDuties) {
      for (const tid of rd.teacherIds) {
        if (!tid) continue;
        roomCountById.set(tid, (roomCountById.get(tid) || 0) + 1);
        if (!distinctRoomsById.has(tid)) distinctRoomsById.set(tid, new Set());
        distinctRoomsById.get(tid)!.add(rd.roomId);
      }
    }
    for (const rid of sess.relieverIds) {
      if (!rid) continue;
      relieverCountById.set(rid, (relieverCountById.get(rid) || 0) + 1);
    }
    for (const sd of sess.staffDuties) {
      if (!sd.staffId) continue;
      staffCountById.set(sd.staffId, (staffCountById.get(sd.staffId) || 0) + 1);
    }
  }

  const rows: DutyBillComputedRow[] = [];
  const totalSessionsCount = params.plan.sessions.length;

  const pushComputedRow = (
    personId: string,
    name: string,
    designation: string,
    role: DutyRoleType,
    roomDuties: number,
    relieverDuties: number,
    staffDuties: number,
    distinctRoomsCount: number
  ) => {
    const ov = overrides[personId];
    const isSec = role === 'hall_secretary';
    const isSup = role === 'hall_super';
    const isFixedLumpSum =
      (isSec && rates.hallSecretaryMode === 'fixed_total') ||
      (isSup && rates.hallSuperMode === 'fixed_total');

    const rosterDuties =
      isSec || isSup
        ? totalSessionsCount
        : ov?.isManualExtra
          ? Math.max(0, Number(ov.manualBaseDuties) || 0)
          : roomDuties + relieverDuties + staffDuties;

    const dutyAdjustment = Number(ov?.dutyAdjustment) || 0;
    const effectiveDuties = Math.max(0, rosterDuties + dutyAdjustment);

    const defaultRate = isSec
      ? rates.hallSecretaryRate
      : isSup
        ? rates.hallSuperRate
        : role === 'staff_duty'
          ? rates.staffRatePerDuty
          : rates.invigilatorRatePerDuty;

    const hasCustomRate =
      ov?.customRate !== undefined && ov?.customRate !== null && !Number.isNaN(Number(ov.customRate));
    const unitRate = hasCustomRate ? Math.max(0, Number(ov!.customRate)) : Math.max(0, defaultRate);

    let grossDutyAmount = 0;
    if (isFixedLumpSum) {
      grossDutyAmount =
        totalSessionsCount > 0 || effectiveDuties > 0
          ? unitRate + dutyAdjustment * rates.invigilatorRatePerDuty
          : 0;
    } else if (role === 'room_invigilator' && !hasCustomRate && !ov?.isManualExtra) {
      grossDutyAmount =
        roomDuties * rates.invigilatorRatePerDuty +
        relieverDuties * rates.relieverRatePerDuty +
        dutyAdjustment * rates.invigilatorRatePerDuty;
    } else {
      grossDutyAmount = effectiveDuties * unitRate;
    }
    grossDutyAmount = Math.max(0, Math.round(grossDutyAmount));

    const extraAllowance = Math.max(0, Math.round(Number(ov?.extraAllowance) || 0));
    const deduction = Math.max(0, Math.round(Number(ov?.deduction) || 0));
    const excluded = Boolean(ov?.excluded);
    const netPayable = excluded
      ? 0
      : Math.max(0, grossDutyAmount + extraAllowance - deduction);

    const labels = getDutyRoleLabels(role);

    rows.push({
      personId,
      name,
      designation,
      role,
      roleLabelBn: labels.bn,
      roleLabelEn: labels.en,
      roomDuties,
      relieverDuties,
      staffDuties,
      distinctRoomsCount,
      rosterDuties,
      dutyAdjustment,
      effectiveDuties,
      isFixedLumpSum,
      unitRate,
      grossDutyAmount,
      extraAllowance,
      deduction,
      netPayable,
      remarks: ov?.remarks || '',
      excluded,
    });
  };

  // 1. Hall Secretary (প্রধান শিক্ষক)
  if (params.plan.hallSecretaryId) {
    const sec = byId.get(params.plan.hallSecretaryId);
    pushComputedRow(
      params.plan.hallSecretaryId,
      sec?.name || params.plan.hallSecretaryName || 'প্রধান শিক্ষক',
      sec?.designation || params.plan.hallSecretaryDesignation || 'প্রধান শিক্ষক',
      'hall_secretary',
      0,
      0,
      0,
      0
    );
  }

  // 2. Hall Super (নির্বাচিত ১ জন শিক্ষক)
  if (params.plan.hallSuperId && params.plan.hallSuperId !== params.plan.hallSecretaryId) {
    const sup = byId.get(params.plan.hallSuperId);
    pushComputedRow(
      params.plan.hallSuperId,
      sup?.name || params.plan.hallSuperName || 'হল সুপার',
      sup?.designation || params.plan.hallSuperDesignation || 'হল সুপার',
      'hall_super',
      0,
      0,
      0,
      0
    );
  }

  // 3. Remaining Active Teachers (Room Invigilators + Relievers)
  const seenIds = new Set<string>(
    [params.plan.hallSecretaryId, params.plan.hallSuperId].filter(Boolean)
  );

  for (const t of split.teachers) {
    if (seenIds.has(t.id)) continue;
    seenIds.add(t.id);
    pushComputedRow(
      t.id,
      t.name,
      t.designation || 'সহকারী শিক্ষক',
      'room_invigilator',
      roomCountById.get(t.id) || 0,
      relieverCountById.get(t.id) || 0,
      0,
      distinctRoomsById.get(t.id)?.size || 0
    );
  }

  // 4. Support Staff (৪ জন বা সক্রিয় কর্মচারী)
  for (const st of split.staff) {
    if (seenIds.has(st.id)) continue;
    seenIds.add(st.id);
    pushComputedRow(
      st.id,
      st.name,
      st.designation || 'কর্মচারী',
      'staff_duty',
      0,
      0,
      staffCountById.get(st.id) || 0,
      0
    );
  }

  // 5. Any manually added extra / external person in overrides
  for (const [ovId, ov] of Object.entries(overrides)) {
    if (seenIds.has(ovId) || !ov?.isManualExtra) continue;
    seenIds.add(ovId);
    const role = ov.manualRole || 'room_invigilator';
    pushComputedRow(
      ovId,
      ov.manualName || 'অতিরিক্ত পরিদর্শক',
      ov.manualDesignation || 'শিক্ষক/কর্মচারী',
      role,
      role === 'room_invigilator' ? Number(ov.manualBaseDuties) || 0 : 0,
      role === 'reliever' ? Number(ov.manualBaseDuties) || 0 : 0,
      role === 'staff_duty' ? Number(ov.manualBaseDuties) || 0 : 0,
      0
    );
  }

  const activeRows = rows.filter((r) => !r.excluded);
  const totalTeachersBilled = activeRows.filter((r) => r.role !== 'staff_duty').length;
  const totalStaffBilled = activeRows.filter((r) => r.role === 'staff_duty').length;
  const totalDutyUnits = activeRows.reduce((s, r) => s + r.effectiveDuties, 0);
  const grossTotal = activeRows.reduce((s, r) => s + r.grossDutyAmount, 0);
  const totalExtraAllowance = activeRows.reduce((s, r) => s + r.extraAllowance, 0);
  const totalDeduction = activeRows.reduce((s, r) => s + r.deduction, 0);
  const grandTotal = activeRows.reduce((s, r) => s + r.netPayable, 0);

  return {
    rows,
    activeRows,
    totalTeachersBilled,
    totalStaffBilled,
    totalDutyUnits,
    grossTotal,
    totalExtraAllowance,
    totalDeduction,
    grandTotal,
    grandTotalWordsBn: amountToBanglaWords(grandTotal),
  };
}

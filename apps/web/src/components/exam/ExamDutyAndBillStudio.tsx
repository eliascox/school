'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Banknote,
  CalendarPlus,
  CheckCircle2,
  ClipboardSignature,
  FileSpreadsheet,
  FileText,
  Landmark,
  Moon,
  PencilLine,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type { ExamHallRoom } from '@/services/examSeatPlanService';
import type { TeacherRecord } from '@/services/teacherRBACService';
import type { SchoolSettings } from '@/services/settingsService';
import { leaveService } from '@/services/leaveService';
import { examDutyService } from '@/services/examDutyService';
import {
  DEFAULT_DUTY_HONORARIUM_RATES,
  STAFF_TASK_ROTATION_LABELS,
  buildQuickExamSessions,
  computeExamDutySummaryAndBill,
  detectSessionDutyConflicts,
  extractExamSessionsFromRoutines,
  generateBalancedExamDutyRoster,
  resolveStaffShiftRestriction,
  splitTeachersAndStaffForDuty,
  type DutyBillLineOverride,
  type DutyHonorariumRates,
  type ExamDutyRosterPlan,
  type ExamDutySessionSlot,
  type StaffAllocationMode,
  type StaffShiftRestriction,
} from '@/lib/examDutyStudioUtils';
import { formatExamDateBn } from '@/lib/examRoutineUtils';
import { type RoomDoorSummary, toBanglaDigits } from '@/lib/seatPlanUtils';
import type { SeatPrintLang } from '@/lib/seatPlanPrintUtils';
import { triggerProfessionalPrint } from '@/lib/printPdfUtils';
import { localDateKey } from '@/lib/dateUtils';
import { confirmDialog, showToast } from '@/components/ui/ToastProvider';
import {
  DailyDutySignatureSheetPrintView,
  ExamDutyHonorariumBillPrintView,
  MasterExamDutyRegisterPrintView,
} from './ExamDutySignatureAndBillPrintViews';

type DutyStudioSubTab = 'distribute_edit' | 'signature_print' | 'auto_bill';

const NEXT_STAFF_SHIFT_RULE: Record<StaffShiftRestriction, StaffShiftRestriction> = {
  any: 'Afternoon',
  Afternoon: 'Morning',
  Morning: 'any',
};

export interface ExamDutyAndBillStudioProps {
  examId: string;
  examTitle: string;
  isAdmin: boolean;
  rooms: ExamHallRoom[];
  personnel: TeacherRecord[];
  summariesByRoomId: Map<string, RoomDoorSummary>;
  settings: SchoolSettings | null;
  docLang: SeatPrintLang;
  onDutiesChanged?: () => void;
}

export function ExamDutyAndBillStudio({
  examId,
  examTitle,
  isAdmin,
  rooms,
  personnel,
  summariesByRoomId,
  settings,
  docLang,
  onDutiesChanged,
}: ExamDutyAndBillStudioProps) {
  const [subTab, setSubTab] = useState<DutyStudioSubTab>('distribute_edit');

  const split = useMemo(() => splitTeachersAndStaffForDuty(personnel), [personnel]);
  const personnelById = useMemo(
    () => new Map(personnel.map((p) => [p.id, p])),
    [personnel]
  );

  // Setup Controls
  const [hallSecretaryId, setHallSecretaryId] = useState<string>('');
  const [hallSuperId, setHallSuperId] = useState<string>('');
  const [teachersPerRoom, setTeachersPerRoom] = useState<number>(1);
  const [relieversPerSession, setRelieversPerSession] = useState<number>(1);
  const [staffAllocationMode, setStaffAllocationMode] =
    useState<StaffAllocationMode>('per_session_count');
  const [staffPerSession, setStaffPerSession] = useState<number>(2);
  const [staffTargetDutiesPerPerson, setStaffTargetDutiesPerPerson] =
    useState<number>(4);
  const [staffShiftRestrictions, setStaffShiftRestrictions] = useState<
    Record<string, StaffShiftRestriction>
  >({});

  // Quick Session Generator Controls
  const [quickStartDate, setQuickStartDate] = useState<string>(() => localDateKey());
  const [quickDaysCount, setQuickDaysCount] = useState<number>(4);
  const [quickShiftsMode, setQuickShiftsMode] = useState<
    'both_shifts' | 'morning_only' | 'afternoon_only'
  >('both_shifts');
  const [singleAddDate, setSingleAddDate] = useState<string>(() => localDateKey());
  const [singleAddShift, setSingleAddShift] = useState<'Morning' | 'Afternoon'>('Morning');

  // Saved Plan & Bill Config
  const [plan, setPlan] = useState<ExamDutyRosterPlan | null>(null);
  const [rates, setRates] = useState<DutyHonorariumRates>(DEFAULT_DUTY_HONORARIUM_RATES);
  const [overrides, setOverrides] = useState<Record<string, DutyBillLineOverride>>({});
  const [postedVoucherNo, setPostedVoucherNo] = useState<string | undefined>(undefined);
  const [showInlineBillEditor, setShowInlineBillEditor] = useState<boolean>(true);
  const [extraPersonName, setExtraPersonName] = useState('');
  const [extraPersonDesig, setExtraPersonDesig] = useState('অতিথি শিক্ষক / কর্মচারী');
  const [extraPersonDuties, setExtraPersonDuties] = useState<number>(1);

  // Print Filter Controls
  const [signaturePrintViewMode, setSignaturePrintViewMode] = useState<
    'daily_sheets' | 'master_register'
  >('daily_sheets');
  const [selectedPrintSessionId, setSelectedPrintSessionId] = useState<string>('all');

  // Load saved plan & bill config when examId or personnel updates
  const hydrateFromStorage = useCallback(() => {
    if (!examId) return;
    const savedPlan = examDutyService.getDutyPlan(examId);
    const savedBill = examDutyService.getBillConfig(examId);

    const defaultRestrictions: Record<string, StaffShiftRestriction> = {};
    split.staff.forEach((st) => {
      defaultRestrictions[st.id] = resolveStaffShiftRestriction(
        st,
        savedPlan?.staffShiftRestrictions
      );
    });

    if (savedPlan) {
      setPlan(savedPlan);
      setHallSecretaryId(
        savedPlan.hallSecretaryId || split.defaultHallSecretary?.id || ''
      );
      setHallSuperId(savedPlan.hallSuperId || split.suggestedHallSuper?.id || '');
      setTeachersPerRoom(savedPlan.teachersPerRoom || 1);
      setRelieversPerSession(savedPlan.relieversPerSession ?? 1);
      setStaffAllocationMode(savedPlan.staffAllocationMode || 'per_session_count');
      setStaffPerSession(savedPlan.staffPerSession ?? 2);
      setStaffTargetDutiesPerPerson(savedPlan.staffTargetDutiesPerPerson ?? 4);
      setStaffShiftRestrictions(defaultRestrictions);
    } else {
      setPlan(null);
      setHallSecretaryId(split.defaultHallSecretary?.id || '');
      setHallSuperId(split.suggestedHallSuper?.id || '');
      setStaffShiftRestrictions(defaultRestrictions);
    }

    setRates(savedBill.rates);
    setOverrides(savedBill.overrides);
    setPostedVoucherNo(savedBill.postedVoucherNo);
  }, [examId, split]);

  useEffect(() => {
    hydrateFromStorage();
  }, [hydrateFromStorage]);

  const approvedLeaves = useMemo(() => leaveService.getLeaves(), []);

  // Build effective plan fallback for bill calculation even before saving
  const effectivePlanForBill = useMemo<ExamDutyRosterPlan>(() => {
    if (plan) return plan;
    const sec = personnelById.get(hallSecretaryId) || split.defaultHallSecretary;
    const sup = personnelById.get(hallSuperId) || split.suggestedHallSuper;
    return {
      examId,
      examTitle,
      hallSecretaryId: sec?.id || '',
      hallSecretaryName: sec?.name || 'প্রধান শিক্ষক',
      hallSecretaryDesignation: sec?.designation || 'প্রধান শিক্ষক',
      hallSuperId: sup?.id || '',
      hallSuperName: sup?.name || '',
      hallSuperDesignation: sup?.designation || 'হল সুপার',
      teachersPerRoom,
      relieversPerSession,
      staffAllocationMode,
      staffPerSession,
      staffTargetDutiesPerPerson,
      staffShiftRestrictions,
      sessions: [],
      updatedAt: new Date().toISOString(),
    };
  }, [
    plan,
    personnelById,
    hallSecretaryId,
    hallSuperId,
    split,
    examId,
    examTitle,
    teachersPerRoom,
    relieversPerSession,
    staffAllocationMode,
    staffPerSession,
    staffTargetDutiesPerPerson,
    staffShiftRestrictions,
  ]);

  const billSummary = useMemo(
    () =>
      computeExamDutySummaryAndBill({
        plan: effectivePlanForBill,
        personnel,
        rates,
        overrides,
      }),
    [effectivePlanForBill, personnel, rates, overrides]
  );

  const dutyCountByPersonId = useMemo(() => {
    const map = new Map<string, number>();
    billSummary.rows.forEach((r) => map.set(r.personId, r.rosterDuties));
    return map;
  }, [billSummary]);

  const hasAfternoonSessions = useMemo(
    () => Boolean(plan?.sessions.some((s) => s.shift === 'Afternoon')),
    [plan]
  );

  const hasAfternoonOnlyStaff = useMemo(
    () =>
      split.staff.some(
        (st) => (staffShiftRestrictions[st.id] || resolveStaffShiftRestriction(st)) === 'Afternoon'
      ),
    [split.staff, staffShiftRestrictions]
  );

  // Persist helper for inline roster edits
  const commitPlanUpdate = (nextPlan: ExamDutyRosterPlan) => {
    const saved = examDutyService.saveDutyPlan(nextPlan);
    setPlan(saved);
    onDutiesChanged?.();
  };

  // Persist helper for bill rates & overrides
  const commitBillUpdate = (
    nextRates: DutyHonorariumRates,
    nextOverrides: Record<string, DutyBillLineOverride>
  ) => {
    setRates(nextRates);
    setOverrides(nextOverrides);
    examDutyService.saveBillConfig({
      examId,
      rates: nextRates,
      overrides: nextOverrides,
      postedVoucherNo,
      updatedAt: new Date().toISOString(),
    });
  };

  const runAutoDistributionWithSessions = async (
    targetSessions: ExamDutySessionSlot[],
    askIfOverwriting: boolean = true
  ) => {
    if (!isAdmin) return;
    if (rooms.length === 0) {
      showToast('ডিউটি বণ্টনের আগে অন্তত একটি পরীক্ষা কক্ষ নির্বাচন করুন।', 'warning');
      return;
    }
    if (targetSessions.length === 0) {
      showToast('অন্তত একটি পরীক্ষার তারিখ ও শিফট নির্বাচন করুন।', 'warning');
      return;
    }

    if (askIfOverwriting && plan && plan.sessions.length > 0) {
      const ok = await confirmDialog({
        title: 'নতুন করে সমহারে ডিউটি বণ্টন করবেন?',
        message:
          'বর্তমান রোস্টারে আপনার কোনো ম্যানুয়াল পরিবর্তন থাকলে তা নতুন বাই-রোটেশন বণ্টন দ্বারা প্রতিস্থাপিত হবে।',
        confirmLabel: 'হ্যাঁ, বণ্টন করুন',
      });
      if (!ok) return;
    }

    const generated = generateBalancedExamDutyRoster({
      examId,
      examTitle,
      personnel,
      rooms,
      sessions: targetSessions,
      hallSecretaryId,
      hallSuperId,
      teachersPerRoom,
      relieversPerSession,
      staffAllocationMode,
      staffPerSession,
      staffTargetDutiesPerPerson,
      staffShiftRestrictions,
      approvedLeaves: leaveService.getLeaves(),
    });

    commitPlanUpdate(generated);
    setSelectedPrintSessionId('all');
    showToast(
      `${toBanglaDigits(generated.sessions.length)}টি শিফটে কক্ষ বাই-রোটেশন, রিলিভার ও কর্মচারীদের সমহারে ডিউটি বণ্টন সম্পন্ন হয়েছে!`,
      'success'
    );
  };

  const handleLoadFromExamRoutineAndDistribute = async () => {
    const routineSessions = extractExamSessionsFromRoutines(examTitle);
    if (routineSessions.length === 0) {
      showToast(
        'এই পরীক্ষার সংরক্ষিত রুটিন পাওয়া যায়নি — কুইক তারিখ জেনারেটর দিয়ে শিফট তৈরি করা হচ্ছে।',
        'info'
      );
      const fallback = buildQuickExamSessions({
        startDate: quickStartDate,
        daysCount: quickDaysCount,
        shiftsMode: quickShiftsMode,
      });
      await runAutoDistributionWithSessions(fallback);
      return;
    }
    await runAutoDistributionWithSessions(routineSessions);
  };

  const handleQuickGenerateAndDistribute = async () => {
    const currentSessions: ExamDutySessionSlot[] =
      plan && plan.sessions.length > 0
        ? plan.sessions.map((s) => ({
            id: s.sessionId,
            date: s.date,
            shift: s.shift,
            subjectSummary: s.subjectSummary,
          }))
        : buildQuickExamSessions({
            startDate: quickStartDate,
            daysCount: quickDaysCount,
            shiftsMode: quickShiftsMode,
          });
    await runAutoDistributionWithSessions(currentSessions);
  };

  const handleRebuildQuickDates = async () => {
    const built = buildQuickExamSessions({
      startDate: quickStartDate,
      daysCount: quickDaysCount,
      shiftsMode: quickShiftsMode,
    });
    await runAutoDistributionWithSessions(built);
  };

  const handleAddSingleSession = () => {
    if (!isAdmin || !singleAddDate) return;
    const sessionId = `${singleAddDate}__${singleAddShift}`;
    const existingSessions: ExamDutySessionSlot[] = (plan?.sessions || []).map((s) => ({
      id: s.sessionId,
      date: s.date,
      shift: s.shift,
      subjectSummary: s.subjectSummary,
    }));
    if (existingSessions.some((s) => s.id === sessionId)) {
      showToast('এই তারিখ ও শিফট ইতিমধ্যেই রোস্টারে যুক্ত আছে।', 'warning');
      return;
    }
    const merged = [
      ...existingSessions,
      { id: sessionId, date: singleAddDate, shift: singleAddShift, subjectSummary: '' },
    ].sort((a, b) =>
      a.date !== b.date
        ? a.date.localeCompare(b.date)
        : a.shift === 'Morning'
          ? -1
          : 1
    );
    void runAutoDistributionWithSessions(merged, false);
  };

  const handleRemoveSession = (sessionId: string) => {
    if (!isAdmin || !plan) return;
    commitPlanUpdate({
      ...plan,
      sessions: plan.sessions.filter((s) => s.sessionId !== sessionId),
    });
  };

  // ─── INLINE MISTAKE CORRECTION HANDLERS ───────────────────────────────────

  const handleCommitteeChange = (nextSecId: string, nextSupId: string) => {
    setHallSecretaryId(nextSecId);
    const safeSupId = nextSupId === nextSecId ? '' : nextSupId;
    setHallSuperId(safeSupId);
    if (!plan) return;
    const sec = personnelById.get(nextSecId);
    const sup = personnelById.get(safeSupId);
    commitPlanUpdate({
      ...plan,
      hallSecretaryId: nextSecId,
      hallSecretaryName: sec?.name || 'প্রধান শিক্ষক',
      hallSecretaryDesignation: sec?.designation || 'প্রধান শিক্ষক',
      hallSuperId: safeSupId,
      hallSuperName: sup?.name || '',
      hallSuperDesignation: sup?.designation || 'হল সুপার',
    });
  };

  const handleChangeRoomTeacher = (
    sessionId: string,
    roomId: string,
    slotIndex: number,
    newTeacherId: string
  ) => {
    if (!isAdmin || !plan) return;
    const tch = personnelById.get(newTeacherId);
    const nextSessions = plan.sessions.map((sess) => {
      if (sess.sessionId !== sessionId) return sess;
      return {
        ...sess,
        roomDuties: sess.roomDuties.map((rd) => {
          if (rd.roomId !== roomId) return rd;
          const ids = [...rd.teacherIds];
          const names = [...rd.teacherNames];
          if (!newTeacherId) {
            ids.splice(slotIndex, 1);
            names.splice(slotIndex, 1);
          } else {
            ids[slotIndex] = newTeacherId;
            names[slotIndex] = tch?.name || '';
          }
          return { ...rd, teacherIds: ids, teacherNames: names };
        }),
      };
    });
    commitPlanUpdate({ ...plan, sessions: nextSessions });
  };

  const handleChangeReliever = (
    sessionId: string,
    slotIndex: number,
    newTeacherId: string
  ) => {
    if (!isAdmin || !plan) return;
    const tch = personnelById.get(newTeacherId);
    const nextSessions = plan.sessions.map((sess) => {
      if (sess.sessionId !== sessionId) return sess;
      const ids = [...sess.relieverIds];
      const names = [...sess.relieverNames];
      if (!newTeacherId) {
        ids.splice(slotIndex, 1);
        names.splice(slotIndex, 1);
      } else {
        ids[slotIndex] = newTeacherId;
        names[slotIndex] = tch?.name || '';
      }
      return { ...sess, relieverIds: ids, relieverNames: names };
    });
    commitPlanUpdate({ ...plan, sessions: nextSessions });
  };

  const handleAddRelieverSlot = (sessionId: string) => {
    if (!isAdmin || !plan) return;
    const candidate = split.teachers.find(
      (t) => t.id !== hallSecretaryId && t.id !== hallSuperId
    );
    if (!candidate) return;
    const nextSessions = plan.sessions.map((sess) =>
      sess.sessionId === sessionId
        ? {
            ...sess,
            relieverIds: [...sess.relieverIds, candidate.id],
            relieverNames: [...sess.relieverNames, candidate.name],
          }
        : sess
    );
    commitPlanUpdate({ ...plan, sessions: nextSessions });
  };

  const handleChangeStaffSlot = (
    sessionId: string,
    slotIndex: number,
    patch: { staffId?: string; taskLabel?: string }
  ) => {
    if (!isAdmin || !plan) return;
    const nextSessions = plan.sessions.map((sess) => {
      if (sess.sessionId !== sessionId) return sess;
      const nextStaff = [...sess.staffDuties];
      if (patch.staffId === '') {
        nextStaff.splice(slotIndex, 1);
        return { ...sess, staffDuties: nextStaff };
      }
      const cur = nextStaff[slotIndex];
      if (!cur) return sess;
      const rec = patch.staffId ? personnelById.get(patch.staffId) : undefined;
      nextStaff[slotIndex] = {
        staffId: rec ? rec.id : cur.staffId,
        staffName: rec ? rec.name : cur.staffName,
        designation: rec ? rec.designation : cur.designation,
        taskLabel: patch.taskLabel !== undefined ? patch.taskLabel : cur.taskLabel,
      };
      return { ...sess, staffDuties: nextStaff };
    });
    commitPlanUpdate({ ...plan, sessions: nextSessions });
  };

  const handleAddStaffSlot = (sessionId: string) => {
    if (!isAdmin || !plan || split.staff.length === 0) return;
    const first = split.staff[0];
    const nextSessions = plan.sessions.map((sess) =>
      sess.sessionId === sessionId
        ? {
            ...sess,
            staffDuties: [
              ...sess.staffDuties,
              {
                staffId: first.id,
                staffName: first.name,
                designation: first.designation,
                taskLabel: STAFF_TASK_ROTATION_LABELS[0],
              },
            ],
          }
        : sess
    );
    commitPlanUpdate({ ...plan, sessions: nextSessions });
  };

  const handleUpdateOverride = (
    personId: string,
    patch: Partial<DutyBillLineOverride>
  ) => {
    const cur = overrides[personId] || {
      personId,
      dutyAdjustment: 0,
      extraAllowance: 0,
      deduction: 0,
    };
    const nextOverrides = {
      ...overrides,
      [personId]: { ...cur, ...patch },
    };
    commitBillUpdate(rates, nextOverrides);
  };

  const handleAddExtraBillPerson = () => {
    if (!extraPersonName.trim()) {
      showToast('অতিরিক্ত ব্যক্তির নাম লিখুন।', 'warning');
      return;
    }
    const id = `EXTRA-${Date.now()}`;
    const nextOverrides: Record<string, DutyBillLineOverride> = {
      ...overrides,
      [id]: {
        personId: id,
        isManualExtra: true,
        manualName: extraPersonName.trim(),
        manualDesignation: extraPersonDesig.trim() || 'অতিথি পরিদর্শক',
        manualRole: 'room_invigilator',
        manualBaseDuties: Math.max(1, extraPersonDuties),
        dutyAdjustment: 0,
        extraAllowance: 0,
        deduction: 0,
      },
    };
    commitBillUpdate(rates, nextOverrides);
    setExtraPersonName('');
    showToast('ডিউটি বিলে অতিরিক্ত ব্যক্তি যুক্ত হয়েছেন।', 'success');
  };

  const handlePostBillToFinance = () => {
    if (!isAdmin) return;
    if (billSummary.grandTotal <= 0) {
      showToast('বিলের মোট পরিমাণ ০ টাকার বেশি হতে হবে।', 'warning');
      return;
    }
    const voucher = examDutyService.postBillToFinanceExpense({
      examId,
      examTitle,
      bill: billSummary,
      paymentMethod: 'Cash',
    });
    setPostedVoucherNo(voucher.voucherNo);
    showToast(
      `পরীক্ষা ডিউটি বিল (৳${toBanglaDigits(voucher.amount)}) হিসাব ও ব্যয় খাতায় ভাউচার (${voucher.voucherNo}) হিসেবে সংরক্ষিত হয়েছে!`,
      'success'
    );
  };

  const sessionsForSignaturePrint = useMemo(() => {
    if (!plan) return [];
    if (selectedPrintSessionId === 'all') return plan.sessions;
    return plan.sessions.filter((s) => s.sessionId === selectedPrintSessionId);
  }, [plan, selectedPrintSessionId]);

  const isPersonOnLeave = (personId: string, dateIso: string) =>
    approvedLeaves.some(
      (l) =>
        l.status === 'approved' &&
        l.teacherId === personId &&
        l.startDate <= dateIso &&
        l.endDate >= dateIso
    );

  return (
    <div className="space-y-4">
      {/* Sub-Navigation Bar (print:hidden) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="inline-flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('distribute_edit')}
            className={`px-3 py-2 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
              subTab === 'distribute_edit'
                ? 'bg-[#0B5D3B] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            ১. ডিউটি বণ্টন ও ভুল সংশোধন
          </button>
          <button
            type="button"
            onClick={() => setSubTab('signature_print')}
            className={`px-3 py-2 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
              subTab === 'signature_print'
                ? 'bg-[#0B5D3B] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ClipboardSignature className="w-3.5 h-3.5" />
            ২. ডিউটি স্বাক্ষর প্রিন্ট তালিকা
          </button>
          <button
            type="button"
            onClick={() => setSubTab('auto_bill')}
            className={`px-3 py-2 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
              subTab === 'auto_bill'
                ? 'bg-[#0B5D3B] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Banknote className="w-3.5 h-3.5" />
            ৩. অটো ডিউটি বিল (৳{toBanglaDigits(billSummary.grandTotal)})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
            শিক্ষক: {toBanglaDigits(split.teachers.length)} জন
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
            কর্মচারী: {toBanglaDigits(split.staff.length)} জন
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            শিফট: {toBanglaDigits(plan?.sessions.length || 0)} টি
          </span>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* SUB-TAB 1: BY-ROTATION SETUP & INLINE MISTAKE CORRECTION            */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === 'distribute_edit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start print:hidden">
          {/* Left 4 Cols: Committee, Rotation Rules & Session Builder */}
          {isAdmin && (
            <div className="lg:col-span-4 space-y-4">
              {/* Card 1: Hall Secretary & Hall Super */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
                  পরীক্ষা কমিটি (হল সচিব ও হল সুপার)
                </h3>

                <div>
                  <label htmlFor="df-36b030-1" className="block text-[11px] font-black text-slate-600 dark:text-slate-300 mb-1">
                    হল সচিব (ডিফল্ট: প্রধান শিক্ষক)
                  </label>
                  <select id="df-36b030-1"
                    value={hallSecretaryId}
                    onChange={(e) => handleCommitteeChange(e.target.value, hallSuperId)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  >
                    {split.teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.designation})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="df-36b030-2" className="block text-[11px] font-black text-slate-600 dark:text-slate-300 mb-1">
                    হল সুপার (শিক্ষকদের মধ্য থেকে ১ জন)
                  </label>
                  <select id="df-36b030-2"
                    value={hallSuperId}
                    onChange={(e) => handleCommitteeChange(hallSecretaryId, e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {split.teachers
                      .filter((t) => t.id !== hallSecretaryId)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.designation})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Card 2: Invigilator, Reliever & 4-Staff Equal Rules */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3.5">
                <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <RotateCcw className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
                  কক্ষ বাই-রোটেশন, রিলিভার ও কর্মচারী নিয়ম
                </h3>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="df-36b030-3" className="block text-[11px] font-bold text-slate-500 mb-1">
                      প্রতি কক্ষে পরিদর্শক
                    </label>
                    <select id="df-36b030-3"
                      value={teachersPerRoom}
                      onChange={(e) => setTeachersPerRoom(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-black text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                    >
                      <option value={1}>১ জন ({toBanglaDigits(rooms.length)} কক্ষে {toBanglaDigits(rooms.length)} জন)</option>
                      <option value={2}>২ জন ({toBanglaDigits(rooms.length * 2)} জন)</option>
                      <option value={3}>৩ জন ({toBanglaDigits(rooms.length * 3)} জন)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="df-36b030-4" className="block text-[11px] font-bold text-slate-500 mb-1">
                      প্রতি শিফটে রিলিভার
                    </label>
                    <select id="df-36b030-4"
                      value={relieversPerSession}
                      onChange={(e) => setRelieversPerSession(Number(e.target.value))}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-black text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                    >
                      <option value={1}>১ জন রিলিভার</option>
                      <option value={2}>২ জন রিলিভার</option>
                      <option value={3}>৩ জন রিলিভার</option>
                      <option value={0}>রিলিভার নেই</option>
                    </select>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-950 dark:text-emerald-200">
                  ✓ প্রতি শিফটে মোট{' '}
                  <strong>
                    {toBanglaDigits(rooms.length * teachersPerRoom)} জন কক্ষ পরিদর্শক +{' '}
                    {toBanglaDigits(relieversPerSession)} জন রিলিভার
                  </strong>{' '}
                  থাকবেন। একই শিক্ষক বারবার একই কক্ষে পড়বেন না; প্রতিদিন কক্ষ ও রিলিভার বাই-রোটেশনে বদলাবে।
                </div>

                {/* Staff Custom Count & Night Guard Afternoon Rule */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-800 dark:text-slate-200">
                      কর্মচারী সমহারে বণ্টন ({toBanglaDigits(split.staff.length)} জন)
                    </span>
                    {split.staff.length === 0 && (
                      <Link
                        href="/dashboard/teacher"
                        className="text-[11px] font-black text-[#0B5D3B] underline"
                      >
                        + কর্মচারী যুক্ত করুন
                      </Link>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setStaffAllocationMode('per_session_count')}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black border cursor-pointer ${
                        staffAllocationMode === 'per_session_count'
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      প্রতি শিফটে সংখ্যা
                    </button>
                    <button
                      type="button"
                      onClick={() => setStaffAllocationMode('per_person_target')}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black border cursor-pointer ${
                        staffAllocationMode === 'per_person_target'
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      মাথাপিছু মোট ডিউটি
                    </button>
                  </div>

                  {staffAllocationMode === 'per_session_count' ? (
                    <div>
                      <label htmlFor="df-36b030-5" className="block text-[11px] font-bold text-slate-500 mb-1">
                        প্রতি পরীক্ষা শিফটে কর্মচারী সংখ্যা
                      </label>
                      <input id="df-36b030-5"
                        type="number"
                        min={0}
                        max={15}
                        value={staffPerSession}
                        onChange={(e) =>
                          setStaffPerSession(Math.max(0, Number(e.target.value)))
                        }
                        className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-black text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                      />
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="df-36b030-6" className="block text-[11px] font-bold text-slate-500 mb-1">
                        সকল পরীক্ষা মিলে প্রত্যেক কর্মচারীর মোট ডিউটি সংখ্যা
                      </label>
                      <input id="df-36b030-6"
                        type="number"
                        min={0}
                        max={40}
                        value={staffTargetDutiesPerPerson}
                        onChange={(e) =>
                          setStaffTargetDutiesPerPerson(Math.max(0, Number(e.target.value)))
                        }
                        className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-black text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                      />
                    </div>
                  )}

                  {split.staff.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10.5px] font-bold text-slate-500">
                        শিফট সীমাবদ্ধতা (নৈশপ্রহরী স্বয়ংক্রিয় শুধু বিকাল — ক্লিকে বদলান):
                      </div>
                      <div className="space-y-1">
                        {split.staff.map((st) => {
                          const rule =
                            staffShiftRestrictions[st.id] ||
                            resolveStaffShiftRestriction(st);
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() =>
                                setStaffShiftRestrictions((prev) => ({
                                  ...prev,
                                  [st.id]: NEXT_STAFF_SHIFT_RULE[rule],
                                }))
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold cursor-pointer hover:border-emerald-400"
                            >
                              <span className="truncate text-slate-800 dark:text-slate-200">
                                {st.name}{' '}
                                <span className="text-[10.5px] text-slate-500">
                                  ({st.designation})
                                </span>
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10.5px] font-black shrink-0 flex items-center gap-1 ${
                                  rule === 'Afternoon'
                                    ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200'
                                    : rule === 'Morning'
                                      ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200'
                                      : 'bg-emerald-100 dark:bg-emerald-950 text-[#0B5D3B] dark:text-emerald-300'
                                }`}
                              >
                                {rule === 'Afternoon' && <Moon className="w-3 h-3" />}
                                {rule === 'Afternoon'
                                  ? 'শুধু বিকাল'
                                  : rule === 'Morning'
                                    ? 'শুধু সকাল'
                                    : 'সকাল ও বিকাল'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Card 3: Exam Dates & Shifts Loader + Primary Auto-Distribute CTA */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <CalendarPlus className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
                  পরীক্ষার তারিখ ও সকাল/বিকাল শিফট
                </h3>

                <button
                  type="button"
                  onClick={() => void handleLoadFromExamRoutineAndDistribute()}
                  className="w-full px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 border border-emerald-300 dark:border-emerald-800 text-[#0B5D3B] dark:text-emerald-300 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  পরীক্ষার রুটিন থেকে তারিখ ও শিফট এনে বণ্টন করুন
                </button>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label htmlFor="df-36b030-7" className="block text-[11px] font-bold text-slate-500 mb-1">
                      শুরুর তারিখ
                    </label>
                    <input id="df-36b030-7"
                      type="date"
                      value={quickStartDate}
                      onChange={(e) => setQuickStartDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                    />
                  </div>
                  <div>
                    <label htmlFor="df-36b030-8" className="block text-[11px] font-bold text-slate-500 mb-1">
                      মোট দিন
                    </label>
                    <input id="df-36b030-8"
                      type="number"
                      min={1}
                      max={25}
                      value={quickDaysCount}
                      onChange={(e) =>
                        setQuickDaysCount(Math.max(1, Number(e.target.value)))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-black focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={quickShiftsMode}
                    onChange={(e) =>
                      setQuickShiftsMode(
                        e.target.value as
                          | 'both_shifts'
                          | 'morning_only'
                          | 'afternoon_only'
                      )
                    }
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  >
                    <option value="both_shifts">প্রতিদিন সকাল ও বিকাল উভয় শিফট</option>
                    <option value="morning_only">শুধু সকাল শিফট</option>
                    <option value="afternoon_only">শুধু বিকাল শিফট</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleRebuildQuickDates()}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-xs font-black cursor-pointer shrink-0"
                  >
                    তারিখ গড়ুন
                  </button>
                </div>

                {/* Single Primary CTA */}
                <button
                  type="button"
                  onClick={() => void handleQuickGenerateAndDistribute()}
                  className="w-full px-4 py-3 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-black flex items-center justify-center gap-2 shadow-sm cursor-pointer transition"
                >
                  <Sparkles className="w-4 h-4" />
                  বাই-রোটেশনে সমহারে ডিউটি বণ্টন করুন
                </button>
              </div>
            </div>
          )}

          {/* Right 8 Cols: Fairness Audit Strip & Inline Session Mistake Editor */}
          <div className={`${isAdmin ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-4`}>
            {/* Afternoon Shift Notice for Night Guard */}
            {plan &&
              plan.sessions.length > 0 &&
              hasAfternoonOnlyStaff &&
              !hasAfternoonSessions && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>
                    তালিকায় <strong>নৈশপ্রহরী (শুধু বিকাল শিফট)</strong> আছেন, কিন্তু বর্তমান রোস্টারে কোনো <strong>বিকাল শিফট</strong> যুক্ত নেই। নৈশপ্রহরীকে ডিউটি দিতে বিকাল শিফট যুক্ত করুন।
                  </span>
                </div>
              )}

            {/* Fairness & By-Rotation Summary Card */}
            {plan && plan.sessions.length > 0 && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
                    সমহারে ডিউটি ও বাই-রোটেশন সারসংক্ষেপ
                  </h3>
                  {isAdmin && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={singleAddDate}
                        onChange={(e) => setSingleAddDate(e.target.value)}
                        className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                      />
                      <select
                        value={singleAddShift}
                        onChange={(e) =>
                          setSingleAddShift(e.target.value as 'Morning' | 'Afternoon')
                        }
                        className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                      >
                        <option value="Morning">সকাল</option>
                        <option value="Afternoon">বিকাল</option>
                      </select>
                      <button
                        type="button"
                        onClick={handleAddSingleSession}
                        className="px-2.5 py-1 rounded-lg bg-[#0B5D3B] text-white text-[11px] font-black flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> শিফট যোগ
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {billSummary.rows
                    .filter(
                      (r) =>
                        r.role === 'room_invigilator' || r.role === 'staff_duty'
                    )
                    .map((row) => (
                      <div
                        key={row.personId}
                        className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold ${
                          row.role === 'staff_duty'
                            ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-950 dark:text-indigo-200'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span className="font-black">{row.name}:</span>{' '}
                        <span className="text-[#0B5D3B] dark:text-emerald-400 font-black">
                          মোট {toBanglaDigits(row.rosterDuties)}টি
                        </span>
                        {row.role === 'room_invigilator' && (
                          <span className="text-[10px] text-slate-500 ml-1">
                            (কক্ষ {toBanglaDigits(row.roomDuties)} ·{' '}
                            {toBanglaDigits(row.distinctRoomsCount)} ভিন্ন রুম, রিলিভার{' '}
                            {toBanglaDigits(row.relieverDuties)})
                          </span>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Empty State or Session-wise Inline Mistake Correction Cards */}
            {!plan || plan.sessions.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-10 text-center space-y-2.5">
                <UserCheck className="w-10 h-10 text-[#0B5D3B] mx-auto opacity-80" />
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  এখনো এই পরীক্ষার ডিউটি রোস্টার তৈরি করা হয়নি
                </div>
                <p className="text-xs font-semibold text-slate-500 max-w-md mx-auto">
                  বাম পাশ থেকে হল সচিব, হল সুপার, প্রতি কক্ষে পরিদর্শক, রিলিভার ও ৪ জন কর্মচারীর নিয়ম দেখে{' '}
                  <strong>&ldquo;বাই-রোটেশনে সমহারে ডিউটি বণ্টন করুন&rdquo;</strong> বাটনে ক্লিক করুন।
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {plan.sessions.map((sess, idx) => {
                  const conflicts = detectSessionDutyConflicts(
                    sess,
                    plan.hallSecretaryId,
                    plan.hallSuperId,
                    plan.staffShiftRestrictions
                  );
                  const hasConflict =
                    conflicts.duplicatePersonIds.length > 0 ||
                    conflicts.committeeOverlapIds.length > 0 ||
                    conflicts.shiftRuleViolationStaffIds.length > 0;

                  return (
                    <div
                      key={sess.sessionId}
                      className={`bg-white dark:bg-slate-900 rounded-2xl border p-4 space-y-3 ${
                        hasConflict
                          ? 'border-amber-400 dark:border-amber-700'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {/* Session Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-[11px] font-black">
                            শিফট #{toBanglaDigits(idx + 1)}
                          </span>
                          <span className="text-sm font-black text-slate-900 dark:text-white">
                            {formatExamDateBn(sess.date)}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-black ${
                              sess.shift === 'Morning'
                                ? 'bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200'
                                : 'bg-indigo-100 dark:bg-indigo-950 text-indigo-900 dark:text-indigo-200'
                            }`}
                          >
                            {sess.shift === 'Morning' ? 'সকাল শিফট' : 'বিকাল শিফট'}
                          </span>
                          {isAdmin ? (
                            <input
                              type="text"
                              value={sess.subjectSummary || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                commitPlanUpdate({
                                  ...plan,
                                  sessions: plan.sessions.map((s) =>
                                    s.sessionId === sess.sessionId
                                      ? { ...s, subjectSummary: val }
                                      : s
                                  ),
                                });
                              }}
                              placeholder="বিষয়/নোট লিখুন..."
                              className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold w-44 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                            />
                          ) : (
                            sess.subjectSummary && (
                              <span className="text-xs font-semibold text-slate-500">
                                • {sess.subjectSummary}
                              </span>
                            )
                          )}
                        </div>

                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSession(sess.sessionId)}
                            title="এই শিফট মুছুন"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {hasConflict && (
                        <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>
                            {conflicts.duplicatePersonIds.length > 0 &&
                              'একই ব্যক্তিকে এই শিফটে একাধিক কক্ষে বা রিলিভারে দেওয়া হয়েছে। '}
                            {conflicts.shiftRuleViolationStaffIds.length > 0 &&
                              'নৈশপ্রহরী বা শিফট-সীমাবদ্ধ কর্মচারীকে ভুল শিফটে দেওয়া হয়েছে।'}
                          </span>
                        </div>
                      )}

                      {/* Room Invigilators Inline Correction Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {sess.roomDuties.map((rd) => {
                          const slotsCount = Math.max(
                            plan.teachersPerRoom,
                            rd.teacherIds.length,
                            1
                          );
                          return (
                            <div
                              key={rd.roomId}
                              className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5"
                            >
                              <div className="text-[11px] font-black text-[#0B5D3B] dark:text-emerald-400">
                                কক্ষ নং {rd.roomNo} ({rd.roomName})
                              </div>
                              {Array.from({ length: slotsCount }, (_, slotIdx) => {
                                const currentId = rd.teacherIds[slotIdx] || '';
                                return isAdmin ? (
                                  <select
                                    key={slotIdx}
                                    aria-label={`কক্ষ ${rd.roomNo} পরিদর্শক`}
                                    value={currentId}
                                    onChange={(e) =>
                                      handleChangeRoomTeacher(
                                        sess.sessionId,
                                        rd.roomId,
                                        slotIdx,
                                        e.target.value
                                      )
                                    }
                                    className={`w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border text-xs font-bold ${
                                      conflicts.duplicatePersonIds.includes(currentId)
                                        ? 'border-amber-500 text-amber-900 dark:text-amber-200'
                                        : 'border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white'
                                    }`}
                                  >
                                    <option value="">— পরিদর্শক নির্বাচন —</option>
                                    {split.teachers
                                      .filter(
                                        (t) =>
                                          t.id !== plan.hallSecretaryId &&
                                          t.id !== plan.hallSuperId
                                      )
                                      .map((t) => {
                                        const onLeave = isPersonOnLeave(
                                          t.id,
                                          sess.date
                                        );
                                        return (
                                          <option key={t.id} value={t.id}>
                                            {t.name} [মোট:{' '}
                                            {toBanglaDigits(
                                              dutyCountByPersonId.get(t.id) || 0
                                            )}
                                            ]{onLeave ? ' (ছুটিতে)' : ''}
                                          </option>
                                        );
                                      })}
                                  </select>
                                ) : (
                                  <div
                                    key={slotIdx}
                                    className="text-xs font-bold text-slate-800 dark:text-slate-200"
                                  >
                                    {rd.teacherNames[slotIdx] || '—'}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>

                      {/* Reliever Teachers Row */}
                      <div className="p-2.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/70 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-black text-amber-900 dark:text-amber-300">
                            রিলিভার শিক্ষক ({sess.shift === 'Morning' ? 'সকাল' : 'বিকাল'})
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleAddRelieverSlot(sess.sessionId)}
                              className="text-[11px] font-black text-[#0B5D3B] dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              + রিলিভার যোগ
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {sess.relieverIds.length === 0 ? (
                            <span className="text-xs font-semibold text-slate-500">
                              কোনো রিলিভার নির্ধারিত নেই
                            </span>
                          ) : (
                            sess.relieverIds.map((rid, rIdx) =>
                              isAdmin ? (
                                <div key={rIdx} className="flex items-center gap-1">
                                  <select
                                    aria-label="রিলিভার শিক্ষক নির্বাচন"
                                    value={rid}
                                    onChange={(e) =>
                                      handleChangeReliever(
                                        sess.sessionId,
                                        rIdx,
                                        e.target.value
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                                  >
                                    <option value="">— বাদ দিন —</option>
                                    {split.teachers
                                      .filter(
                                        (t) =>
                                          t.id !== plan.hallSecretaryId &&
                                          t.id !== plan.hallSuperId
                                      )
                                      .map((t) => (
                                        <option key={t.id} value={t.id}>
                                          {t.name} [মোট:{' '}
                                          {toBanglaDigits(
                                            dutyCountByPersonId.get(t.id) || 0
                                          )}
                                          ]
                                        </option>
                                      ))}
                                  </select>
                                </div>
                              ) : (
                                <span
                                  key={rIdx}
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 text-xs font-black"
                                >
                                  {sess.relieverNames[rIdx]}
                                </span>
                              )
                            )
                          )}
                        </div>
                      </div>

                      {/* Support Staff Duty Row */}
                      <div className="p-2.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-800/70 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-black text-indigo-900 dark:text-indigo-300">
                            কর্মচারী ডিউটি ({toBanglaDigits(sess.staffDuties.length)} জন)
                          </span>
                          {isAdmin && split.staff.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleAddStaffSlot(sess.sessionId)}
                              className="text-[11px] font-black text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                            >
                              + কর্মচারী যোগ
                            </button>
                          )}
                        </div>
                        {sess.staffDuties.length === 0 ? (
                          <div className="text-xs font-semibold text-slate-500">
                            এই শিফটে কর্মচারী ডিউটি নেই
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {sess.staffDuties.map((sd, stIdx) =>
                              isAdmin ? (
                                <div
                                  key={stIdx}
                                  className="flex flex-wrap sm:flex-nowrap items-center gap-1.5"
                                >
                                  <select
                                    aria-label="কর্মচারী নির্বাচন"
                                    value={sd.staffId}
                                    onChange={(e) =>
                                      handleChangeStaffSlot(sess.sessionId, stIdx, {
                                        staffId: e.target.value,
                                      })
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 text-xs font-bold w-full sm:w-56 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                                  >
                                    <option value="">— বাদ দিন —</option>
                                    {split.staff.map((st) => {
                                      const rule =
                                        plan.staffShiftRestrictions?.[st.id] ||
                                        resolveStaffShiftRestriction(st);
                                      return (
                                        <option key={st.id} value={st.id}>
                                          {st.name} ({st.designation}) [মোট:{' '}
                                          {toBanglaDigits(
                                            dutyCountByPersonId.get(st.id) || 0
                                          )}
                                          ]{rule === 'Afternoon' ? ' • শুধু বিকাল' : ''}
                                        </option>
                                      );
                                    })}
                                  </select>
                                  <input
                                    type="text"
                                    value={sd.taskLabel}
                                    onChange={(e) =>
                                      handleChangeStaffSlot(sess.sessionId, stIdx, {
                                        taskLabel: e.target.value,
                                      })
                                    }
                                    placeholder="দায়িত্বের বিবরণ"
                                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex-1 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                                  />
                                </div>
                              ) : (
                                <div key={stIdx} className="text-xs font-bold">
                                  {sd.staffName} ({sd.designation}) — {sd.taskLabel}
                                </div>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* SUB-TAB 2: PRINTABLE TEACHER & STAFF DUTY SIGNATURE SHEETS          */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === 'signature_print' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-black">
                <button
                  type="button"
                  onClick={() => setSignaturePrintViewMode('daily_sheets')}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                    signaturePrintViewMode === 'daily_sheets'
                      ? 'bg-[#0B5D3B] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  শিফটভিত্তিক স্বাক্ষর শিট (শিক্ষক ও কর্মচারী)
                </button>
                <button
                  type="button"
                  onClick={() => setSignaturePrintViewMode('master_register')}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                    signaturePrintViewMode === 'master_register'
                      ? 'bg-[#0B5D3B] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  মাস্টার বাই-রোটেশন রেজিস্টার
                </button>
              </div>

              {signaturePrintViewMode === 'daily_sheets' && plan && (
                <select
                  value={selectedPrintSessionId}
                  onChange={(e) => setSelectedPrintSessionId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-black focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                >
                  <option value="all">
                    সব শিফট একসাথে ({toBanglaDigits(plan.sessions.length)} পাতা)
                  </option>
                  {plan.sessions.map((s) => (
                    <option key={s.sessionId} value={s.sessionId}>
                      {formatExamDateBn(s.date)} —{' '}
                      {s.shift === 'Morning' ? 'সকাল' : 'বিকাল'}
                      {s.subjectSummary ? ` (${s.subjectSummary})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              {plan && plan.sessions.length > 0 && (
                <button
                  type="button"
                  onClick={() => void examDutyService.exportDutyRosterToExcel(plan)}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-black flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#0B5D3B]" />
                  Excel রোস্টার
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  triggerProfessionalPrint([
                    'পরীক্ষা ডিউটি স্বাক্ষর তালিকা',
                    examTitle,
                  ])
                }
                className="px-4 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> স্বাক্ষর তালিকা প্রিন্ট / PDF
              </button>
            </div>
          </div>

          {signaturePrintViewMode === 'daily_sheets' ? (
            <DailyDutySignatureSheetPrintView
              plan={effectivePlanForBill}
              sessionsToRender={sessionsForSignaturePrint}
              personnelById={personnelById}
              summariesByRoomId={summariesByRoomId}
              settings={settings}
              docLang={docLang}
            />
          ) : (
            <MasterExamDutyRegisterPrintView
              plan={effectivePlanForBill}
              billSummary={billSummary}
              settings={settings}
              docLang={docLang}
            />
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* SUB-TAB 3: AUTOMATED EXAM DUTY HONORARIUM BILL & CORRECTION         */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {subTab === 'auto_bill' && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Banknote className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
                    অটো ডিউটি বিল সম্মানী হার ও ভুল সংশোধন কনসোল
                  </h3>
                  <p className="text-xs font-semibold text-slate-500">
                    রোস্টার থেকে ডিউটি সংখ্যা অটো-গণনা হয়েছে। নিচে সম্মানী হার অথবা যেকোনো ব্যক্তির ডিউটি সংখ্যা (±) ও ভাতা সরাসরি সংশোধন করুন।
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowInlineBillEditor((p) => !p)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <PencilLine className="w-3.5 h-3.5" />
                    {showInlineBillEditor ? 'সংশোধন টেবিল লুকান' : 'সংশোধন টেবিল খুলুন'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void examDutyService.exportDutyBillToExcel(examTitle, billSummary)
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#0B5D3B]" /> Excel
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void examDutyService.exportDutyBillToWord(
                        examTitle,
                        billSummary,
                        docLang
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-blue-600" /> Word
                  </button>

                  <button
                    type="button"
                    onClick={handlePostBillToFinance}
                    className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Landmark className="w-3.5 h-3.5" />
                    {postedVoucherNo ? 'ভাউচার আপডেট করুন' : 'হিসাব খাতায় পোস্ট'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      triggerProfessionalPrint([
                        'পরীক্ষা ডিউটি সম্মানী বিল',
                        examTitle,
                      ])
                    }
                    className="px-4 py-1.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> বিল প্রিন্ট / PDF
                  </button>
                </div>
              </div>

              {postedVoucherNo && (
                <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-[#0B5D3B] dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  হিসাব ও ব্যয় খাতায় ভাউচার <strong>{postedVoucherNo}</strong> হিসেবে সংরক্ষিত আছে। বিলে কোনো সংশোধন করলে &ldquo;ভাউচার আপডেট করুন&rdquo; বাটনে চাপলে একই ভাউচার আপডেট হবে।
                </div>
              )}

              {/* Role Honorarium Rate Inputs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="df-36b030-9" className="text-[10.5px] font-black text-slate-600 dark:text-slate-300">
                      হল সচিব হার (৳)
                    </label>
                    <select id="df-36b030-9"
                      value={rates.hallSecretaryMode}
                      onChange={(e) =>
                        commitBillUpdate(
                          {
                            ...rates,
                            hallSecretaryMode: e.target.value as
                              | 'fixed_total'
                              | 'per_session',
                          },
                          overrides
                        )
                      }
                      className="text-[10px] font-bold bg-transparent"
                    >
                      <option value="fixed_total">এককালীন</option>
                      <option value="per_session">প্রতি শিফট</option>
                    </select>
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={rates.hallSecretaryRate}
                    onChange={(e) =>
                      commitBillUpdate(
                        {
                          ...rates,
                          hallSecretaryRate: Math.max(0, Number(e.target.value)),
                        },
                        overrides
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-black focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="df-36b030-10" className="text-[10.5px] font-black text-slate-600 dark:text-slate-300">
                      হল সুপার হার (৳)
                    </label>
                    <select id="df-36b030-10"
                      value={rates.hallSuperMode}
                      onChange={(e) =>
                        commitBillUpdate(
                          {
                            ...rates,
                            hallSuperMode: e.target.value as
                              | 'fixed_total'
                              | 'per_session',
                          },
                          overrides
                        )
                      }
                      className="text-[10px] font-bold bg-transparent"
                    >
                      <option value="fixed_total">এককালীন</option>
                      <option value="per_session">প্রতি শিফট</option>
                    </select>
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={rates.hallSuperRate}
                    onChange={(e) =>
                      commitBillUpdate(
                        {
                          ...rates,
                          hallSuperRate: Math.max(0, Number(e.target.value)),
                        },
                        overrides
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-black focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <label htmlFor="df-36b030-11" className="block text-[10.5px] font-black text-slate-600 dark:text-slate-300">
                    কক্ষ পরিদর্শক / ডিউটি (৳)
                  </label>
                  <input id="df-36b030-11"
                    type="number"
                    min={0}
                    value={rates.invigilatorRatePerDuty}
                    onChange={(e) =>
                      commitBillUpdate(
                        {
                          ...rates,
                          invigilatorRatePerDuty: Math.max(0, Number(e.target.value)),
                        },
                        overrides
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-black focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <label htmlFor="df-36b030-12" className="block text-[10.5px] font-black text-slate-600 dark:text-slate-300">
                    রিলিভার / ডিউটি (৳)
                  </label>
                  <input id="df-36b030-12"
                    type="number"
                    min={0}
                    value={rates.relieverRatePerDuty}
                    onChange={(e) =>
                      commitBillUpdate(
                        {
                          ...rates,
                          relieverRatePerDuty: Math.max(0, Number(e.target.value)),
                        },
                        overrides
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-black focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <label htmlFor="df-36b030-13" className="block text-[10.5px] font-black text-slate-600 dark:text-slate-300">
                    কর্মচারী / ডিউটি (৳)
                  </label>
                  <input id="df-36b030-13"
                    type="number"
                    min={0}
                    value={rates.staffRatePerDuty}
                    onChange={(e) =>
                      commitBillUpdate(
                        {
                          ...rates,
                          staffRatePerDuty: Math.max(0, Number(e.target.value)),
                        },
                        overrides
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-black focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>
              </div>

              {/* Inline Per-Person Bill Adjustment Table */}
              {showInlineBillEditor && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="overflow-x-auto max-h-80">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100">
                          <th className="p-2 border border-slate-200 dark:border-slate-700 text-center w-12">
                            সক্রিয়
                          </th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700 text-left">
                            নাম ও দায়িত্ব
                          </th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700 text-center w-24">
                            রোস্টার ডিউটি
                          </th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700 text-center w-24">
                            সংশোধন (±)
                          </th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700 text-center w-24">
                            ভাতা (+৳)
                          </th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700 text-center w-24">
                            কর্তন (-৳)
                          </th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700 text-right w-24">
                            নিট বিল
                          </th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700 text-left w-36">
                            মন্তব্য
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {billSummary.rows.map((row) => (
                          <tr
                            key={row.personId}
                            className={row.excluded ? 'opacity-45' : ''}
                          >
                            <td className="p-1.5 border border-slate-200 dark:border-slate-800 text-center">
                              <input
                                type="checkbox"
                                checked={!row.excluded}
                                onChange={(e) =>
                                  handleUpdateOverride(row.personId, {
                                    excluded: !e.target.checked,
                                  })
                                }
                                className="w-4 h-4 accent-[#0B5D3B]"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200 dark:border-slate-800">
                              <div className="font-black text-slate-900 dark:text-white">
                                {row.name}
                              </div>
                              <div className="text-[10.5px] font-semibold text-slate-500">
                                {row.roleLabelBn}
                              </div>
                            </td>
                            <td className="p-1.5 border border-slate-200 dark:border-slate-800 text-center font-bold">
                              {row.isFixedLumpSum
                                ? 'এককালীন'
                                : toBanglaDigits(row.rosterDuties)}
                            </td>
                            <td className="p-1.5 border border-slate-200 dark:border-slate-800 text-center">
                              <input
                                type="number"
                                value={row.dutyAdjustment}
                                onChange={(e) =>
                                  handleUpdateOverride(row.personId, {
                                    dutyAdjustment: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-16 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-center font-black focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200 dark:border-slate-800 text-center">
                              <input
                                type="number"
                                min={0}
                                value={row.extraAllowance}
                                onChange={(e) =>
                                  handleUpdateOverride(row.personId, {
                                    extraAllowance: Math.max(
                                      0,
                                      Number(e.target.value) || 0
                                    ),
                                  })
                                }
                                className="w-20 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-center font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200 dark:border-slate-800 text-center">
                              <input
                                type="number"
                                min={0}
                                value={row.deduction}
                                onChange={(e) =>
                                  handleUpdateOverride(row.personId, {
                                    deduction: Math.max(
                                      0,
                                      Number(e.target.value) || 0
                                    ),
                                  })
                                }
                                className="w-20 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-center font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200 dark:border-slate-800 text-right font-black text-[#0B5D3B] dark:text-emerald-400">
                              ৳{toBanglaDigits(row.netPayable)}
                            </td>
                            <td className="p-1.5 border border-slate-200 dark:border-slate-800">
                              <input
                                type="text"
                                value={row.remarks}
                                onChange={(e) =>
                                  handleUpdateOverride(row.personId, {
                                    remarks: e.target.value,
                                  })
                                }
                                placeholder="নোট..."
                                className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Quick Add Extra Person & Reset Overrides */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        value={extraPersonName}
                        onChange={(e) => setExtraPersonName(e.target.value)}
                        placeholder="অতিরিক্ত ব্যক্তির নাম..."
                        className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold w-44 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                      />
                      <input
                        type="text"
                        value={extraPersonDesig}
                        onChange={(e) => setExtraPersonDesig(e.target.value)}
                        placeholder="পদবী"
                        className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold w-36 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                      />
                      <input
                        type="number"
                        min={1}
                        value={extraPersonDuties}
                        onChange={(e) =>
                          setExtraPersonDuties(Math.max(1, Number(e.target.value)))
                        }
                        className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-black w-16 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                        title="ডিউটি সংখ্যা"
                      />
                      <button
                        type="button"
                        onClick={handleAddExtraBillPerson}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-xs font-black flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> বিলে যোগ করুন
                      </button>
                    </div>

                    {Object.keys(overrides).length > 0 && (
                      <button
                        type="button"
                        onClick={() => commitBillUpdate(rates, {})}
                        className="px-3 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-black cursor-pointer"
                      >
                        সব ম্যানুয়াল সংশোধন রিসেট করুন
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Official Printable Honorarium Bill Canvas */}
          <ExamDutyHonorariumBillPrintView
            examTitle={examTitle}
            bill={billSummary}
            postedVoucherNo={postedVoucherNo}
            settings={settings}
            docLang={docLang}
          />
        </div>
      )}
    </div>
  );
}

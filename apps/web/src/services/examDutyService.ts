'use client';

import type { InvigilatorDuty } from './examSeatPlanService';
import { financeService, type ExpenseRecord } from './financeService';
import { auditTrailService } from './auditTrailService';
import {
  DEFAULT_DUTY_HONORARIUM_RATES,
  type ComputedExamDutyBill,
  type DutyBillLineOverride,
  type DutyHonorariumRates,
  type ExamDutyRosterPlan,
} from '@/lib/examDutyStudioUtils';
import { formatExamDateBn } from '@/lib/examRoutineUtils';
import { toBanglaDigits } from '@/lib/seatPlanUtils';

export const DUTY_PLANS_V2_STORAGE_KEY = 'sms_exam_duty_plans_v2';
export const DUTY_BILLS_V1_STORAGE_KEY = 'sms_exam_duty_bills_v1';
const FLAT_DUTY_STORAGE_KEY = 'sms_exam_invigilator_duties';

export interface StoredExamDutyBillConfig {
  examId: string;
  rates: DutyHonorariumRates;
  overrides: Record<string, DutyBillLineOverride>;
  postedVoucherNo?: string;
  postedAt?: string;
  updatedAt: string;
}

function triggerExamDutyCloudSync(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('storage'));
  import('./firebaseSyncService')
    .then(({ firebaseSyncService }) =>
      firebaseSyncService.syncExamSeatPlansToCloud().catch(() => {})
    )
    .catch(() => {});
}

export const examDutyService = {
  getAllDutyPlans(): Record<string, ExamDutyRosterPlan> {
    if (typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(DUTY_PLANS_V2_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  },

  getDutyPlan(examId: string): ExamDutyRosterPlan | null {
    if (!examId) return null;
    const all = this.getAllDutyPlans();
    return all[examId] || null;
  },

  /**
   * Persists the multi-session ExamDutyRosterPlan AND keeps legacy flat `InvigilatorDuty[]`
   * (`sms_exam_invigilator_duties`) 100% synchronized so Master Display Board & Room Maps reflect room invigilators.
   */
  saveDutyPlan(plan: ExamDutyRosterPlan): ExamDutyRosterPlan {
    const stamped: ExamDutyRosterPlan = {
      ...plan,
      updatedAt: new Date().toISOString(),
    };

    if (typeof localStorage !== 'undefined') {
      const all = this.getAllDutyPlans();
      all[plan.examId] = stamped;
      localStorage.setItem(DUTY_PLANS_V2_STORAGE_KEY, JSON.stringify(all));

      // Sync flat InvigilatorDuty[] for MasterDisplayBoardPrintView & backward compatibility
      try {
        const rawFlat = localStorage.getItem(FLAT_DUTY_STORAGE_KEY);
        const parsedFlat: InvigilatorDuty[] = rawFlat ? JSON.parse(rawFlat) : [];
        const others = Array.isArray(parsedFlat)
          ? parsedFlat.filter((d) => d.examId !== plan.examId)
          : [];

        const flatDuties: InvigilatorDuty[] = [];
        for (const sess of stamped.sessions) {
          for (const rd of sess.roomDuties) {
            flatDuties.push({
              id: `INV-${plan.examId}-${sess.date}-${sess.shift}-${rd.roomId}`,
              examId: plan.examId,
              examTitle: plan.examTitle,
              date: sess.date,
              shift: sess.shift,
              roomId: rd.roomId,
              roomNo: rd.roomNo,
              roomName: rd.roomName,
              teacherIds: [...rd.teacherIds],
              teacherNames: [...rd.teacherNames],
            });
          }
        }
        localStorage.setItem(
          FLAT_DUTY_STORAGE_KEY,
          JSON.stringify([...others, ...flatDuties])
        );
      } catch {}

      triggerExamDutyCloudSync();
    }

    return stamped;
  },

  deleteDutyPlan(examId: string): void {
    if (typeof localStorage === 'undefined' || !examId) return;
    const all = this.getAllDutyPlans();
    delete all[examId];
    localStorage.setItem(DUTY_PLANS_V2_STORAGE_KEY, JSON.stringify(all));
    triggerExamDutyCloudSync();
  },

  getAllBillConfigs(): Record<string, StoredExamDutyBillConfig> {
    if (typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(DUTY_BILLS_V1_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  },

  getBillConfig(examId: string): StoredExamDutyBillConfig {
    const existing = examId ? this.getAllBillConfigs()[examId] : undefined;
    if (existing) {
      return {
        ...existing,
        rates: { ...DEFAULT_DUTY_HONORARIUM_RATES, ...(existing.rates || {}) },
        overrides: existing.overrides || {},
      };
    }
    return {
      examId,
      rates: { ...DEFAULT_DUTY_HONORARIUM_RATES },
      overrides: {},
      updatedAt: new Date().toISOString(),
    };
  },

  saveBillConfig(config: StoredExamDutyBillConfig): StoredExamDutyBillConfig {
    const stamped: StoredExamDutyBillConfig = {
      ...config,
      updatedAt: new Date().toISOString(),
    };
    if (typeof localStorage !== 'undefined' && config.examId) {
      const all = this.getAllBillConfigs();
      all[config.examId] = stamped;
      localStorage.setItem(DUTY_BILLS_V1_STORAGE_KEY, JSON.stringify(all));
      triggerExamDutyCloudSync();
    }
    return stamped;
  },

  /**
   * Upserts the Exam Duty Honorarium Bill into Finance Expenses & General Ledger
   * using deterministic ID `EXP-DUTY-${examId}` so subsequent mistake corrections
   * cleanly update the existing expense voucher without creating duplicates.
   */
  postBillToFinanceExpense(params: {
    examId: string;
    examTitle: string;
    bill: ComputedExamDutyBill;
    paymentMethod?: ExpenseRecord['paymentMethod'];
    bankAccountId?: string;
    recordedBy?: string;
  }): ExpenseRecord {
    const expId = `EXP-DUTY-${params.examId}`;
    const existing = financeService.getExpenses().find((e) => e.id === expId);
    const now = new Date();
    const todayIso = now.toISOString().split('T')[0];
    const voucherNo =
      existing?.voucherNo ||
      `VCH-DUTY-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${params.examId
        .replace(/[^a-zA-Z0-9]/g, '')
        .slice(-4)
        .toUpperCase()}`;

    const record: ExpenseRecord = {
      id: expId,
      voucherNo,
      category: 'পরীক্ষার প্রশ্নপত্র মুদ্রণ ও উত্তরপত্র',
      amount: Math.max(0, Math.round(params.bill.grandTotal)),
      date: existing?.date || todayIso,
      paidTo: `শিক্ষক (${toBanglaDigits(params.bill.totalTeachersBilled)} জন) ও কর্মচারী (${toBanglaDigits(params.bill.totalStaffBilled)} জন) পরীক্ষা ডিউটি বিল`,
      paymentMethod: params.paymentMethod || 'Cash',
      bankAccountId:
        params.paymentMethod === 'Bank Check' ? params.bankAccountId : undefined,
      note: `${params.examTitle} — হল সচিব, হল সুপার, কক্ষ পরিদর্শক, রিলিভার ও কর্মচারী সম্মানী বিল (${params.bill.grandTotalWordsBn})`,
      recordedBy: params.recordedBy || 'প্রধান শিক্ষক / হিসাবরক্ষক',
    };

    financeService.saveExpense(record);

    const cfg = this.getBillConfig(params.examId);
    this.saveBillConfig({
      ...cfg,
      postedVoucherNo: voucherNo,
      postedAt: new Date().toISOString(),
    });

    auditTrailService.addLog({
      action: 'EXAM_DUTY_BILL_POSTED',
      category: 'Finance',
      details: `${params.examTitle}-এর শিক্ষক ও কর্মচারী পরীক্ষা ডিউটি বিল (৳${params.bill.grandTotal}) হিসাব খাতায় ভাউচার (${voucherNo}) হিসেবে সংরক্ষিত হয়েছে।`,
      performedBy: params.recordedBy || 'অ্যাডমিন',
      status: 'Success',
    });

    return record;
  },

  async exportDutyRosterToExcel(plan: ExamDutyRosterPlan): Promise<void> {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();

    const rows = plan.sessions.map((sess, idx) => ({
      'ক্রমিক': idx + 1,
      'তারিখ': formatExamDateBn(sess.date),
      'শিফট': sess.shift === 'Morning' ? 'সকাল' : 'বিকাল',
      'বিষয় সংক্ষেপ': sess.subjectSummary || '—',
      'হল সচিব': plan.hallSecretaryName,
      'হল সুপার': plan.hallSuperName,
      'কক্ষ পরিদর্শকবৃন্দ': sess.roomDuties
        .map((r) => `কক্ষ ${r.roomNo}: ${r.teacherNames.join(', ') || 'খালি'}`)
        .join(' | '),
      'রিলিভার': sess.relieverNames.join(', ') || '—',
      'কর্মচারী ডিউটি': sess.staffDuties
        .map((s) => `${s.staffName} (${s.designation})`)
        .join(', ') || '—',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'ডিউটি রোস্টার');
    const safeFile = `Exam_Duty_Roster_${plan.examTitle.replace(/[^\w\u0980-\u09FF-]+/g, '_')}.xlsx`;
    XLSX.writeFile(wb, safeFile);
  },

  async exportDutyBillToExcel(
    examTitle: string,
    bill: ComputedExamDutyBill
  ): Promise<void> {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();

    const rows = bill.activeRows.map((r, idx) => ({
      'ক্রমিক': idx + 1,
      'নাম': r.name,
      'পদবী': r.designation,
      'দায়িত্ব': r.roleLabelBn,
      'কক্ষ ডিউটি': r.roomDuties,
      'রিলিভার ডিউটি': r.relieverDuties,
      'কর্মচারী ডিউটি': r.staffDuties,
      'সমন্বয় (±)': r.dutyAdjustment,
      'মোট কার্যকর ডিউটি': r.effectiveDuties,
      'সম্মানী হার (৳)': r.unitRate,
      'অতিরিক্ত ভাতা (৳)': r.extraAllowance,
      'কর্তন (৳)': r.deduction,
      'নিট প্রদেয় বিল (৳)': r.netPayable,
      'মন্তব্য': r.remarks || '',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'পরীক্ষা ডিউটি বিল');
    const safeFile = `Exam_Duty_Bill_${examTitle.replace(/[^\w\u0980-\u09FF-]+/g, '_')}.xlsx`;
    XLSX.writeFile(wb, safeFile);
  },

  async exportDutyBillToWord(
    examTitle: string,
    bill: ComputedExamDutyBill,
    lang: 'bn' | 'en' = 'bn'
  ): Promise<void> {
    const { downloadWordDocument } = await import('@/lib/wordExportUtils');
    const rows = bill.activeRows.map((r, idx) => ({
      'ক্র.': idx + 1,
      'নাম ও পদবী': `${r.name} (${r.designation})`,
      'দায়িত্ব': r.roleLabelBn,
      'মোট ডিউটি': r.isFixedLumpSum ? 'এককালীন' : r.effectiveDuties,
      'হার (৳)': r.unitRate,
      'ভাতা/কর্তন': r.extraAllowance - r.deduction,
      'নিট প্রদেয় (৳)': r.netPayable,
      'প্রাপকের স্বাক্ষর': '....................',
    }));

    const safeFile = `Exam_Duty_Bill_${examTitle.replace(/[^\w\u0980-\u09FF-]+/g, '_')}.doc`;
    downloadWordDocument({
      fileName: safeFile,
      title: `${examTitle} — শিক্ষক ও কর্মচারী পরীক্ষা ডিউটি সম্মানী বিল (${bill.grandTotalWordsBn})`,
      sections: [{ heading: 'পরীক্ষা ডিউটি সম্মানী বিল ও স্বাক্ষর তালিকা', rows }],
      lang,
      orientation: 'portrait',
    });
  },
};

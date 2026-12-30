'use client';

import React, { useMemo, useState } from 'react';
import { CheckCircle2, Fingerprint, ShieldCheck, X } from 'lucide-react';
import { studentService } from '@/services/studentService';
import { firebaseSyncService } from '@/services/firebaseSyncService';
import {
  buildStudentUidBackfillPlan,
  type StudentUidBackfillCandidate,
} from '@/lib/studentUidUtils';
import { showToast } from '@/components/ui/ToastProvider';

interface StudentUidBackfillModalProps {
  open: boolean;
  onClose: () => void;
  students: StudentUidBackfillCandidate[];
  onSaved: () => void;
}

export function StudentUidBackfillModal({
  open,
  onClose,
  students,
  onSaved,
}: StudentUidBackfillModalProps) {
  const [defaultSessionYear, setDefaultSessionYear] = useState('2026');
  const [saving, setSaving] = useState(false);

  const plan = useMemo(
    () => buildStudentUidBackfillPlan(students, { defaultSessionYear }),
    [students, defaultSessionYear],
  );

  if (!open) return null;

  const handleApply = async () => {
    const newOnly = plan.assignments.filter((a) => !a.keptExisting);
    if (newOnly.length === 0) {
      showToast('সকল শিক্ষার্থীর স্থায়ী ইউনিক আইডি ইতিমধ্যেই নির্ধারিত আছে।', 'info');
      onClose();
      return;
    }

    setSaving(true);
    try {
      const res = studentService.applyStudentUidBackfill(
        newOnly.map((a) => ({ id: a.id, studentUid: a.assignedUid })),
      );
      const cloudRes = await firebaseSyncService.syncStudentsBatchToCloudDetailed(
        res.updatedStudents,
      );
      if (cloudRes.ok) {
        showToast(
          `${res.updatedCount} জন শিক্ষার্থীর স্থায়ী ইউনিক আইডি (যেমন: ${newOnly[0].assignedUid}) সফলভাবে ক্লাউডে সংরক্ষিত হয়েছে!`,
          'success',
        );
      } else {
        showToast(
          `${res.updatedCount} জন শিক্ষার্থীর আইডি লোকালে সংরক্ষিত হয়েছে, কিন্তু ক্লাউড সিঙ্ক ব্যর্থ হয়েছে: ${cloudRes.error || 'পুনরায় সিঙ্ক করুন'}`,
          'warning',
        );
      }
      onSaved();
      onClose();
    } catch {
      showToast('ইউনিক আইডি সংরক্ষণ করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#0B5D3B] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Fingerprint className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100">
                স্থায়ী ইউনিক স্টুডেন্ট আইডি সেটআপ (ফরম্যাট: 2606001)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                বর্তমান রোল নম্বর অক্ষত থাকবে — প্রমোশন হলেও ইউনিক আইডি আজীবন একই থাকবে।
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="px-5 py-3.5 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <label htmlFor="df-87e82c-1" className="font-bold text-slate-600 dark:text-slate-300">
                ভর্তির শিক্ষাবর্ষ (সেশন না থাকলে):
              </label>
              <select id="df-87e82c-1"
                value={defaultSessionYear}
                onChange={(e) => setDefaultSessionYear(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              >
                <option value="2025">2025 (25)</option>
                <option value="2026">2026 (26)</option>
                <option value="2027">2027 (27)</option>
              </select>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-black text-[#0B5D3B] dark:text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5" />
              Dry-Run প্রিভিউ (সেভ করার আগে কোনো পরিবর্তন হবে না)
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5">
              <span className="text-[10.5px] font-bold text-slate-500 block">মোট শিক্ষার্থী</span>
              <strong className="text-lg font-black">{plan.totalStudents}</strong>
            </div>
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5">
              <span className="text-[10.5px] font-bold text-slate-500 block">আগে থেকেই আছে</span>
              <strong className="text-lg font-black text-slate-600 dark:text-slate-300">
                {plan.alreadyAssignedCount}
              </strong>
            </div>
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-2.5">
              <span className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 block">
                নতুন অ্যাসাইন হবে
              </span>
              <strong className="text-lg font-black text-[#0B5D3B] dark:text-emerald-300">
                {plan.newlyAssignedCount}
              </strong>
            </div>
            <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2.5">
              <span className="text-[10.5px] font-bold text-amber-800 dark:text-amber-300 block">
                শাখা-রোল অফসেট (০ ডুপ্লিকেট)
              </span>
              <strong className="text-lg font-black text-amber-800 dark:text-amber-300">
                {plan.collisionResolvedCount}
              </strong>
            </div>
          </div>
        </div>

        {/* Preview Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs text-left">
            <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black">
              <tr>
                <th className="px-4 py-2.5">শিক্ষার্থীর নাম</th>
                <th className="px-3 py-2.5">শ্রেণি / শাখা</th>
                <th className="px-3 py-2.5 text-center">বর্তমান রোল</th>
                <th className="px-3 py-2.5 text-center">স্থায়ী ইউনিক আইডি</th>
                <th className="px-3 py-2.5">অবস্থা</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {plan.assignments.slice(0, 150).map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2 font-bold text-slate-800 dark:text-slate-100">
                    {row.name}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                    {row.grade} · {row.group && row.group !== 'সাধারণ' ? row.group : row.section}
                  </td>
                  <td className="px-3 py-2 text-center font-mono font-bold">{row.roll}</td>
                  <td className="px-3 py-2 text-center">
                    <span className="inline-flex px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 font-mono font-black text-[#0B5D3B] dark:text-emerald-300">
                      {row.assignedUid}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-[11px]">
                    {row.keptExisting ? (
                      <span className="text-slate-500 font-bold">অপরিবর্তিত</span>
                    ) : row.collisionResolved ? (
                      <span className="text-amber-700 dark:text-amber-300 font-bold">
                        অফসেট (+100)
                      </span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400 font-bold">নতুন</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {plan.assignments.length > 150 && (
            <p className="text-center text-[11px] text-slate-500 py-2.5 bg-slate-50 dark:bg-slate-950">
              প্রিভিউতে প্রথম ১৫০ জন দেখানো হয়েছে (সেভ করলে বাকি {plan.assignments.length - 150} জনসহ মোট {plan.assignments.length} জনের আইডি সংরক্ষিত হবে)।
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            বাতিল
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={saving || plan.newlyAssignedCount === 0}
            className="h-10 px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] disabled:opacity-60 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {plan.newlyAssignedCount === 0
                ? 'সবার আইডি প্রস্তুত'
                : `${plan.newlyAssignedCount} জন শিক্ষার্থীর আইডি সংরক্ষণ করুন`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Layers,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { studentService, type Student } from '@/services/studentService';
import { promotionSyncService } from '@/services/promotionSyncService';
import { auditTrailService } from '@/services/auditTrailService';
import {
  computeNinthGradeGroupSplitPlan,
  findMaxRollInTargetScope,
  normalizeGroupForMatch,
  normalizePromotionSessionYear,
  type NinthGroupSplitAssignmentInput,
  type NinthGroupSplitRollStrategy,
} from '@/lib/promotionUtils';
import { toBanglaDigits } from '@/lib/resultPortalUtils';

interface NinthGradeGroupSplitModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetSession: string;
  allStudents: Student[];
  onCompleted: (summaryMessage: string) => void;
}

const DEPARTMENT_OPTIONS = ['বিজ্ঞান', 'মানবিক', 'ব্যবসায় শিক্ষা'] as const;

const DEFAULT_OPTIONAL_BY_DEPT: Record<string, string> = {
  বিজ্ঞান: 'উচ্চতর গণিত',
  মানবিক: 'কৃষি শিক্ষা',
  'ব্যবসায় শিক্ষা': 'কৃষি শিক্ষা',
};

const OPTIONAL_SUBJECT_CHOICES = [
  'উচ্চতর গণিত',
  'কৃষি শিক্ষা',
  'গার্হস্থ্য বিজ্ঞান',
  'জীববিজ্ঞান',
];

function isNinthGradeRecord(st: Student): boolean {
  const g = String(st.grade || st.gradeBn || '').toLowerCase();
  return g === '9th' || g.includes('9') || g.includes('nine') || g.includes('৯');
}

export function NinthGradeGroupSplitModal({
  isOpen,
  onClose,
  targetSession,
  allStudents,
  onCompleted,
}: NinthGradeGroupSplitModalProps) {
  const [rollStrategy, setRollStrategy] =
    useState<NinthGroupSplitRollStrategy>('group_sequential');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [assignments, setAssignments] = useState<
    Record<string, NinthGroupSplitAssignmentInput | undefined>
  >({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sessionYear = useMemo(
    () => normalizePromotionSessionYear(targetSession),
    [targetSession],
  );

  // All 9th grade students in targetSession currently sitting in temporary 'সাধারণ' group
  const ninthGeneralStudents = useMemo(() => {
    return allStudents
      .filter(
        (st) =>
          isNinthGradeRecord(st) &&
          normalizePromotionSessionYear(st.session) === sessionYear &&
          normalizeGroupForMatch(st.group) === 'সাধারণ',
      )
      .sort((a, b) => {
        const rA = parseInt(String(a.roll || '9999').replace(/\D/g, ''), 10) || 9999;
        const rB = parseInt(String(b.roll || '9999').replace(/\D/g, ''), 10) || 9999;
        return rA - rB;
      });
  }, [allStudents, sessionYear]);

  // Existing department counts & max rolls in 9th (targetSession)
  const existingDeptStats = useMemo(() => {
    return DEPARTMENT_OPTIONS.map((dept) => {
      const count = allStudents.filter(
        (st) =>
          isNinthGradeRecord(st) &&
          normalizePromotionSessionYear(st.session) === sessionYear &&
          normalizeGroupForMatch(st.group) === dept,
      ).length;
      const maxRoll = findMaxRollInTargetScope(allStudents, '9th', targetSession, {
        group: dept,
      });
      return { dept, count, maxRoll };
    });
  }, [allStudents, sessionYear, targetSession]);

  const handleClose = () => {
    setSearchQuery('');
    setSelectedIds([]);
    setAssignments({});
    setErrorMsg(null);
    onClose();
  };

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return ninthGeneralStudents;
    return ninthGeneralStudents.filter((st) => {
      const hay = `${st.name} ${st.roll} ${st.studentUid || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [ninthGeneralStudents, searchQuery]);

  const splitPlan = useMemo(
    () =>
      computeNinthGradeGroupSplitPlan(
        ninthGeneralStudents,
        assignments,
        allStudents,
        targetSession,
        rollStrategy,
      ),
    [ninthGeneralStudents, assignments, allStudents, targetSession, rollStrategy],
  );

  const planByStudentId = useMemo(
    () => new Map(splitPlan.map((entry) => [entry.studentId, entry])),
    [splitPlan],
  );

  const conflictEntries = useMemo(
    () => splitPlan.filter((p) => p.hasConflict),
    [splitPlan],
  );

  if (!isOpen) return null;

  const selectedSet = new Set(selectedIds);
  const allFilteredSelected =
    filteredStudents.length > 0 && filteredStudents.every((s) => selectedSet.has(s.id));

  const handleToggleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(Array.from(new Set([...selectedIds, ...filteredStudents.map((s) => s.id)])));
    } else {
      const removeSet = new Set(filteredStudents.map((s) => s.id));
      setSelectedIds(selectedIds.filter((id) => !removeSet.has(id)));
    }
  };

  const handleToggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSetStudentDept = (student: Student, dept: string) => {
    setErrorMsg(null);
    if (!dept || dept === 'সাধারণ') {
      setAssignments((prev) => {
        const next = { ...prev };
        delete next[student.id];
        return next;
      });
      return;
    }
    setAssignments((prev) => ({
      ...prev,
      [student.id]: {
        targetGroup: dept,
        optionalSubject:
          prev[student.id]?.optionalSubject ||
          student.optionalSubject ||
          DEFAULT_OPTIONAL_BY_DEPT[dept] ||
          'কৃষি শিক্ষা',
        section: student.section || student.branch || 'A',
      },
    }));
  };

  const handleSetStudentOptional = (student: Student, optionalSubject: string) => {
    setAssignments((prev) => {
      const current = prev[student.id];
      if (!current) return prev;
      return {
        ...prev,
        [student.id]: {
          ...current,
          optionalSubject,
        },
      };
    });
  };

  const handleBulkAssignSelected = (dept: string) => {
    if (selectedIds.length === 0) return;
    setErrorMsg(null);
    const idMap = new Map(ninthGeneralStudents.map((s) => [s.id, s]));
    setAssignments((prev) => {
      const next = { ...prev };
      for (const id of selectedIds) {
        if (dept === 'সাধারণ') {
          delete next[id];
        } else {
          const st = idMap.get(id);
          next[id] = {
            targetGroup: dept,
            optionalSubject:
              next[id]?.optionalSubject ||
              st?.optionalSubject ||
              DEFAULT_OPTIONAL_BY_DEPT[dept] ||
              'কৃষি শিক্ষা',
            section: st?.section || st?.branch || 'A',
          };
        }
      }
      return next;
    });
  };

  const handleConfirmSplit = () => {
    if (splitPlan.length === 0) {
      setErrorMsg('অন্তত একজন শিক্ষার্থীর জন্য বিজ্ঞান, মানবিক বা ব্যবসায় শিক্ষা বিভাগ নির্বাচন করুন।');
      return;
    }
    if (conflictEntries.length > 0) {
      const first = conflictEntries[0];
      setErrorMsg(
        `${first.newGroup} বিভাগে রোল ${toBanglaDigits(first.newRoll)} ইতিমধ্যে বিদ্যমান! রোল নীতি 'বিভাগভিত্তিক ক্রমিক রোল (০১, ০২...)' নির্বাচন করুন।`,
      );
      return;
    }

    const res = studentService.assignDepartmentSplitBatch(
      splitPlan.map((p) => ({
        studentId: p.studentId,
        newGroup: p.newGroup,
        newRoll: p.newRoll,
        newSection: p.newSection,
        optionalSubject: p.optionalSubject,
      })),
      targetSession,
      {
        promotionType: 'group_split',
        promotionReason: `৯ম শ্রেণি (${targetSession}) সাধারণ গ্রুপ থেকে বিভাগ বিভাজন`,
      },
    );

    if (!res.success) {
      setErrorMsg(res.message);
      return;
    }

    const deptCountsSummary = DEPARTMENT_OPTIONS.map((d) => {
      const c = splitPlan.filter((p) => p.newGroup === d).length;
      return c > 0 ? `${d}: ${toBanglaDigits(c)} জন` : null;
    })
      .filter(Boolean)
      .join(', ');

    promotionSyncService.appendHistoryLog({
      id: `LOG-SPLIT9-${Date.now()}`,
      timestamp: new Date().toLocaleString('bn-BD'),
      fromGrade: '৯ম (সাধারণ)',
      fromGradeKey: '9th',
      toGrade: '৯ম শ্রেণি (বিভাগ বিভাজন)',
      toGradeKey: '9th',
      count: res.count,
      sourceSession: targetSession,
      session: targetSession,
      group: deptCountsSummary,
      promotionType: 'group_split',
      promotionReason: `বিভাগ বিভাজন (${deptCountsSummary})`,
      promotedIds: splitPlan.map((p) => p.studentId),
      rollbackSnapshots: res.rollbackSnapshots,
    });

    auditTrailService.addLog({
      action: 'NINTH_GRADE_DEPARTMENT_SPLIT',
      category: 'Academic',
      details: `৯ম শ্রেণি (সেশন ${targetSession}) বিভাগ বিভাজন সম্পন্ন: মোট ${res.count} জন (${deptCountsSummary})। স্থায়ী Student UID অপরিবর্তিত রয়েছে।`,
      performedBy: 'অ্যাডমিন',
      status: 'Success',
    });

    onCompleted(
      `৯ম শ্রেণির ${toBanglaDigits(res.count)} জন শিক্ষার্থীর বিভাগ ও নতুন রোল সফলভাবে নির্ধারিত হয়েছে (${deptCountsSummary})!`,
    );
    handleClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ninth-group-split-title"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-emerald-50/50 dark:bg-emerald-950/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shrink-0">
              <Layers size={19} />
            </div>
            <div>
              <h2
                id="ninth-group-split-title"
                className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex flex-wrap items-center gap-2"
              >
                <span>৯ম শ্রেণি বিভাগ বিভাজন স্টুডিও (সেশন {targetSession})</span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/70 text-[#0B5D3B] dark:text-emerald-200 text-[11px] font-black">
                  অপেক্ষমাণ (সাধারণ): {toBanglaDigits(ninthGeneralStudents.length)} জন
                </span>
              </h2>
              <p className="text-[11.5px] font-medium text-slate-600 dark:text-slate-300 mt-0.5">
                ৮ম শ্রেণি থেকে সাময়িক &lsquo;সাধারণ&rsquo; গ্রুপে প্রমোশনপ্রাপ্ত শিক্ষার্থীদের বিজ্ঞান, মানবিক ও ব্যবসায় শিক্ষা বিভাগে ভাগ করুন। স্থায়ী ইউনিক আইডি অপরিবর্তিত থাকবে।
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X size={18} />
          </button>
        </div>

        {/* Existing Dept Status + Roll Policy Bar */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500">বর্তমান বিভাগ স্থিতি ({targetSession}):</span>
            {existingDeptStats.map((item) => (
              <span
                key={item.dept}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200"
              >
                {item.dept}: {toBanglaDigits(item.count)} জন
                {item.maxRoll > 0 ? ` (সর্বশেষ রোল ${toBanglaDigits(String(item.maxRoll).padStart(2, '0'))})` : ''}
              </span>
            ))}
          </div>

          <div className="inline-flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">রোল নীতি:</span>
            <button
              type="button"
              onClick={() => setRollStrategy('group_sequential')}
              className={`h-8 px-3 rounded-lg font-extrabold text-[11px] border cursor-pointer transition ${
                rollStrategy === 'group_sequential'
                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              বিভাগভিত্তিক ক্রমিক (০১, ০২...)
            </button>
            <button
              type="button"
              onClick={() => setRollStrategy('keep_current')}
              className={`h-8 px-3 rounded-lg font-extrabold text-[11px] border cursor-pointer transition ${
                rollStrategy === 'keep_current'
                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              বর্তমান রোল বহাল
            </button>
          </div>
        </div>

        {/* Bulk Assign & Search Strip */}
        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              নির্বাচিত ({toBanglaDigits(selectedIds.length)}) জনকে এক-ক্লিকে দিন:
            </span>
            {DEPARTMENT_OPTIONS.map((dept) => (
              <button
                key={dept}
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => handleBulkAssignSelected(dept)}
                className="h-7.5 px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 disabled:opacity-40 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-extrabold text-[11px] cursor-pointer transition"
              >
                + {dept}
              </button>
            ))}
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => handleBulkAssignSelected('সাধারণ')}
                className="h-7.5 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-[11px] cursor-pointer"
              >
                রিসেট
              </button>
            )}
          </div>

          <div className="relative w-52">
            <Search
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম, রোল বা UID..."
              className="w-full h-8 pl-8 pr-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold outline-none focus:border-[#0B5D3B]"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-bold">
            {errorMsg}
          </div>
        )}

        {/* Student List */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {ninthGeneralStudents.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Users size={28} className="mx-auto text-slate-300" />
              <p className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
                ৯ম শ্রেণিতে ({targetSession}) &lsquo;সাধারণ&rsquo; গ্রুপে অপেক্ষমাণ কোনো শিক্ষার্থী নেই
              </p>
              <p className="text-xs text-slate-500">
                ৮ম শ্রেণি থেকে ৯ম শ্রেণির &lsquo;সাধারণ&rsquo; গ্রুপে প্রমোশন দেওয়ার পর এখানে বিভাগ ভাগ করা যাবে।
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={(e) => handleToggleSelectAll(e.target.checked)}
                        aria-label="সকল শিক্ষার্থী নির্বাচন করুন"
                        className="w-4 h-4 rounded accent-[#0B5D3B] cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3 w-24 text-center">সম্মিলিত রোল</th>
                    <th className="py-2.5 px-3">শিক্ষার্থীর নাম ও স্থায়ী আইডি</th>
                    <th className="py-2.5 px-3 w-48">নির্ধারিত বিভাগ</th>
                    <th className="py-2.5 px-3 w-44">৪র্থ (ঐচ্ছিক) বিষয়</th>
                    <th className="py-2.5 px-3 w-44 text-center">নতুন বিভাগীয় রোল</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredStudents.map((st) => {
                    const isChecked = selectedSet.has(st.id);
                    const assign = assignments[st.id];
                    const planEntry = planByStudentId.get(st.id);
                    const cleanOldRoll = String(st.roll || '').padStart(2, '0');

                    return (
                      <tr
                        key={st.id}
                        className={
                          planEntry
                            ? 'bg-emerald-50/35 dark:bg-emerald-950/20'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleRow(st.id)}
                            aria-label={`${st.name} নির্বাচন`}
                            className="w-4 h-4 rounded accent-[#0B5D3B] cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-black text-slate-800 dark:text-slate-100">
                          {toBanglaDigits(cleanOldRoll)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 dark:text-white">{st.name}</div>
                          {st.studentUid && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-mono font-bold text-slate-500">
                              UID: {st.studentUid} (অপরিবর্তিত ✓)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            value={assign?.targetGroup || 'সাধারণ'}
                            onChange={(e) => handleSetStudentDept(st, e.target.value)}
                            aria-label={`${st.name}-এর বিভাগ নির্বাচন`}
                            className={`w-full h-8 px-2.5 rounded-lg border text-xs font-extrabold outline-none cursor-pointer ${
                              assign?.targetGroup
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-[#0B5D3B] dark:text-emerald-200'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <option value="সাধারণ">সাধারণ (অপেক্ষমাণ)</option>
                            {DEPARTMENT_OPTIONS.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            value={assign?.optionalSubject || st.optionalSubject || 'কৃষি শিক্ষা'}
                            disabled={!assign?.targetGroup}
                            onChange={(e) => handleSetStudentOptional(st, e.target.value)}
                            aria-label={`${st.name}-এর ৪র্থ বিষয়`}
                            className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-45 outline-none cursor-pointer focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                          >
                            {OPTIONAL_SUBJECT_CHOICES.map((subj) => (
                              <option key={subj} value={subj}>
                                {subj}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {planEntry ? (
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono font-extrabold border ${
                                planEntry.hasConflict
                                  ? 'bg-rose-50 text-rose-800 border-rose-300'
                                  : 'bg-emerald-50 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                              }`}
                            >
                              <span className="text-slate-400 font-semibold">
                                {toBanglaDigits(planEntry.oldRoll)}
                              </span>
                              <ArrowRight size={11} />
                              <span>
                                {planEntry.newGroup} {toBanglaDigits(planEntry.newRoll)}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-400">
                              সাধারণ গ্রুপে থাকবে
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex flex-wrap items-center gap-2">
            <ShieldCheck size={15} className="text-[#0B5D3B] dark:text-emerald-400" />
            <span>
              বিভাগ নির্ধারিত হয়েছে:{' '}
              <strong className="text-[#0B5D3B] dark:text-emerald-300 font-black">
                {toBanglaDigits(splitPlan.length)} জন
              </strong>{' '}
              (বাকি সাধারণ গ্রুপে থাকবে:{' '}
              {toBanglaDigits(Math.max(0, ninthGeneralStudents.length - splitPlan.length))} জন)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="h-9 px-4 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
            >
              বন্ধ করুন
            </button>
            <button
              type="button"
              disabled={splitPlan.length === 0 || conflictEntries.length > 0}
              onClick={handleConfirmSplit}
              className="h-9 px-5 rounded-xl bg-[#0B5D3B] hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-extrabold shadow-xs inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              <CheckCircle2 size={14} />
              <span>বিভাগ ও রোল সংরক্ষণ করুন ({toBanglaDigits(splitPlan.length)} জন)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

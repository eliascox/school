'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertOctagon,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Lock,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Star,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

import { buildApiUrl } from '@/lib/apiOrigin';
import { studentService } from '@/services/studentService';
import { examService, ExamItem } from '@/services/examService';
import { ExamReadinessAlertBanner } from '@/components/exam/ExamReadinessAlertBanner';
import { ExamRoutineAutoFillModal } from '@/components/exam/ExamRoutineAutoFillModal';
import type { ExamReadinessAuditReport } from '@/lib/examReadinessAudit';
import { confirmDialog } from '@/components/ui/ToastProvider';
import {
  ResultViewStatsSummary,
  normalizeResultViewStats,
  safeExamViewKey,
  toBanglaDigits,
} from '@/lib/resultPortalUtils';

export default function ExamPage() {
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [totalStudentsCount, setTotalStudentsCount] = useState<number>(0);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'error'>('success');
  const [activeReadinessBanner, setActiveReadinessBanner] = useState<ExamReadinessAuditReport | null>(null);
  const [marksAuditTick, setMarksAuditTick] = useState(0);
  const [resultViewStats, setResultViewStats] = useState<ResultViewStatsSummary | null>(null);
  const [isLoadingViewStats, setIsLoadingViewStats] = useState(false);

  // Edit Exam Modal State
  const [editExamModal, setEditExamModal] = useState<ExamItem | null>(null);
  const [editExamForm, setEditExamForm] = useState<{
    title: string;
    date: string;
    status: string;
    isActive: boolean;
    isPublished: boolean;
  }>({
    title: '',
    date: '',
    status: 'আসন্ন (Upcoming)',
    isActive: true,
    isPublished: false,
  });

  // New Exam Form State
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamDate, setNewExamDate] = useState('');
  const [newExamStudents, setNewExamStudents] = useState<number>(0);
  const [newExamPublish, setNewExamPublish] = useState(false);
  const [isRoutineModalOpen, setIsRoutineModalOpen] = useState(false);

  // Load real student count & saved exams from examService
  useEffect(() => {
    const realCount = studentService.getAllStudents().length;
    setTotalStudentsCount(realCount);
    setNewExamStudents(realCount);

    const loadExams = () => {
      const allExams = examService.getExams();
      const updatedWithLiveCount = allExams.map((ex) => ({
        ...ex,
        totalStudents:
          ex.totalStudents === 585 || ex.totalStudents === 132 || realCount === 0
            ? realCount
            : (ex.totalStudents ?? realCount),
      }));
      setExams(updatedWithLiveCount);
    };

    loadExams();
    const unsub = examService.subscribe(loadExams);
    const onStorageOrSync = (e?: Event) => {
      if (!e || !(e instanceof StorageEvent) || !e.key || e.key.startsWith('sms_marks_') || e.key.includes('students')) {
        setMarksAuditTick((t) => t + 1);
      }
    };
    window.addEventListener('storage', onStorageOrSync);
    window.addEventListener('sms_workspace_synced', onStorageOrSync);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorageOrSync);
      window.removeEventListener('sms_workspace_synced', onStorageOrSync);
    };
  }, []);

  const fetchResultViewStats = useCallback(async () => {
    setIsLoadingViewStats(true);
    try {
      const res = await fetch(buildApiUrl('/api/public/result'), { cache: 'no-store' });
      if (res.ok) {
        const payload = await res.json();
        if (payload?.success && payload.resultViews) {
          setResultViewStats(normalizeResultViewStats(payload.resultViews));
        }
      }
    } catch {
      // Non-fatal: keep existing view stats if offline
    } finally {
      setIsLoadingViewStats(false);
    }
  }, []);

  useEffect(() => {
    fetchResultViewStats();
  }, [fetchResultViewStats]);

  const showToast = (msg: string, tone: 'success' | 'error' = 'success') => {
    setToastTone(tone);
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 5000);
  };

  const readinessByExamId = useMemo(() => {
    void marksAuditTick;
    const map = new Map<string, ExamReadinessAuditReport>();
    exams.forEach((ex) => {
      map.set(ex.id, examService.auditExamPublicationReadiness(ex.title));
    });
    return map;
  }, [exams, marksAuditTick]);

  // Toggle Active / Inactive Status
  const handleToggleActive = (id: string) => {
    const target = exams.find((e) => e.id === id);
    if (!target) return;
    const nextState = examService.toggleExamActive(id);
    showToast(
      `"${target.title}" পরীক্ষাটি ${nextState ? 'সচল (Active)' : 'বন্ধ (Inactive)'} করা হয়েছে!`,
    );
  };

  // Set Primary Default Active Exam across all Mark Entry & Result pages
  const handleSetDefaultActive = (id: string) => {
    const target = exams.find((e) => e.id === id);
    if (!target) return;
    examService.setDefaultActiveExam(id);
    showToast(
      `"${target.title}" পরীক্ষাটি সকল নম্বর এন্ট্রি ও ফলাফল পাতার ডিফল্ট সচল পরীক্ষা হিসেবে সেট করা হয়েছে!`,
    );
  };

  // Toggle Result Publication Status (একক প্রাইমারি ফলাফল পাবলিশ / অপ্রকাশিত করুন CTA — 'M' থাকলে কঠোরভাবে ব্লক!)
  const handleTogglePublish = (id: string) => {
    const target = exams.find((e) => e.id === id);
    if (!target) return;

    if (!target.isPublished) {
      const readiness = examService.auditExamPublicationReadiness(target.title);
      if (readiness.hasMissing) {
        setActiveReadinessBanner(readiness);
        showToast(`⛔ ফলাফল প্রকাশ করা যাবে না! ${readiness.missingBlockerTextBn}`, 'error');
        return;
      }
      if (readiness.hasAbsent) {
        setActiveReadinessBanner(readiness);
      } else {
        setActiveReadinessBanner(null);
      }
      const nextState = examService.toggleResultPublished(id);
      showToast(
        nextState
          ? readiness.hasAbsent
            ? `"${target.title}" পরীক্ষার ফলাফল পাবলিশ হয়েছে। (সতর্কবার্তা: ${readiness.absentWarningTextBn})`
            : `"${target.title}" পরীক্ষার ফলাফল অনলাইনে পাবলিশ করা হয়েছে!`
          : `খাতার নম্বর মিসিং (M) থাকায় ফলাফল প্রকাশ করা যায়নি!`,
        nextState ? 'success' : 'error',
      );
      return;
    }

    const nextState = examService.toggleResultPublished(id);
    setActiveReadinessBanner(null);
    showToast(
      nextState
        ? `"${target.title}" পরীক্ষার ফলাফল অনলাইনে পাবলিশ করা হয়েছে!`
        : `"${target.title}" পরীক্ষার ফলাফল অপ্রকাশিত করা হয়েছে!`,
    );
  };

  // Handle Add New Exam Submit
  const handleAddExamSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExamTitle.trim()) return;

    const cleanNewTitle = newExamTitle.trim();
    const readiness = newExamPublish
      ? examService.auditExamPublicationReadiness(cleanNewTitle)
      : null;
    const blockedByMissing = Boolean(newExamPublish && readiness?.hasMissing);

    examService.addExam({
      title: cleanNewTitle,
      date: newExamDate.trim() || 'তারিখ নির্ধারিত নয়',
      status: 'নতুন (New)',
      totalStudents: Number(newExamStudents),
      isActive: true,
      isPublished: blockedByMissing ? false : newExamPublish,
    });

    setIsAddModalOpen(false);
    setNewExamTitle('');
    setNewExamDate('');
    setNewExamPublish(false);
    if (blockedByMissing && readiness) {
      setActiveReadinessBanner(readiness);
      showToast(
        `পরীক্ষা তৈরি হয়েছে, কিন্তু খাতার নম্বর মিসিং (M) থাকায় ফলাফল অপ্রকাশিত রাখা হয়েছে: ${readiness.missingBlockerTextBn}`,
        'error',
      );
      return;
    }
    showToast(
      newExamPublish
        ? 'নতুন পরীক্ষা তৈরি ও ফলাফল অবিলম্বে পাবলিশ করা হয়েছে!'
        : 'নতুন পরীক্ষা সফলভাবে তৈরি করা হয়েছে (ফলাফল ডিফল্টভাবে অপ্রকাশিত)!',
    );
  };

  // Open Edit Exam Modal
  const handleOpenEdit = (ex: ExamItem) => {
    setEditExamModal(ex);
    setEditExamForm({
      title: ex.title,
      date: ex.date,
      status: ex.status,
      isActive: ex.isActive,
      isPublished: Boolean(ex.isPublished),
    });
  };

  // Handle Edit Exam Submit (preserves existing publishMaxFailCount, scopePublishMaxFailMap & showOnlineMarksheet!)
  const handleEditExamSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editExamModal || !editExamForm.title.trim()) return;

    const cleanEditedTitle = editExamForm.title.trim();
    if (editExamForm.isPublished && !editExamModal.isPublished) {
      const readiness = examService.auditExamPublicationReadiness(cleanEditedTitle);
      if (readiness.hasMissing) {
        setEditExamModal(null);
        setActiveReadinessBanner(readiness);
        showToast(`⛔ ফলাফল পাবলিশ করা সম্ভব নয়! ${readiness.missingBlockerTextBn}`, 'error');
        return;
      }
    }

    examService.updateExam(editExamModal.id, {
      title: editExamForm.title.trim(),
      date: editExamForm.date.trim() || 'তারিখ নির্ধারিত নয়',
      status: editExamForm.status,
      isActive: editExamForm.isActive,
      isPublished: editExamForm.isPublished,
      publishedAt: editExamForm.isPublished
        ? editExamModal.publishedAt || new Date().toISOString()
        : undefined,
    });

    setEditExamModal(null);
    showToast('পরীক্ষার তথ্য সফলভাবে হালনাগাদ করা হয়েছে!');
  };

  // Delete Exam
  const handleDeleteExam = async (id: string, title: string) => {
    if (
      await confirmDialog({
        title: 'পরীক্ষা মুছে ফেলা',
        message: `আপনি কি নিশ্চিত যে "${title}" পরীক্ষাটি মুছে ফেলতে চান?`,
        confirmLabel: 'মুছে ফেলুন',
        danger: true,
      })
    ) {
      examService.deleteExam(id);
      showToast(`"${title}" পরীক্ষাটি মুছে ফেলা হয়েছে!`);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* TOP HEADER & ADD ACTION */}
      <div className="flex items-center justify-between gap-3 flex-wrap print:hidden">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">
            পরীক্ষা ব্যবস্থাপনা (Exam Management)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            পরীক্ষা তৈরি, ডিফল্ট সচল নির্বাচন এবং এক ক্লিকে অনলাইন ফলাফল পাবলিশ নিয়ন্ত্রণ
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Link
            href="/dashboard/exam/seat-plan?tab=invigilators"
            className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 border border-[#0B5D3B]/30 rounded-xl font-black text-xs shadow-xs transition flex items-center gap-1.5"
          >
            <UserCheck size={15} /> ডিউটি ও অটো বিল
          </Link>
          <button
            type="button"
            onClick={() => setIsRoutineModalOpen(true)}
            className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-slate-800 text-[#0B5D3B] dark:text-emerald-300 border border-[#0B5D3B]/30 rounded-xl font-black text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
          >
            <CalendarDays size={15} /> রুটিন অটো-ফিল
          </button>
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="px-4 py-2 bg-[#0B5D3B] hover:bg-[#094a2f] text-white rounded-xl font-black text-xs shadow-xs transition flex items-center gap-1.5 active:scale-95 cursor-pointer"
          >
            <Plus size={15} /> নতুন পরীক্ষা যোগ করুন
          </button>
        </div>
      </div>

      {/* Toast Notification */}
      {toastMsg && (
        <div
          className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 animate-in fade-in border ${
            toastTone === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-300'
          }`}
        >
          {toastTone === 'error' ? (
            <AlertOctagon size={18} className="text-rose-600 dark:text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Pre-Publication Readiness Alert Banner (Absent 'A' & Missing 'M' Blocker) */}
      {activeReadinessBanner && (
        <ExamReadinessAlertBanner
          report={activeReadinessBanner}
          onDismiss={() => setActiveReadinessBanner(null)}
        />
      )}

      {/* SUMMARY OVERVIEW STATS */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 print:hidden">
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <BookOpen size={18} />
          </div>
          <div>
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">মোট পরীক্ষা</div>
            <div className="text-lg font-black text-slate-900 dark:text-white">
              {toBanglaDigits(exams.length)} টি
            </div>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <CheckCircle2 size={18} />
          </div>
          <div>
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">সচল পরীক্ষা</div>
            <div className="text-lg font-black text-blue-600 dark:text-blue-400">
              {toBanglaDigits(exams.filter((e) => e.isActive).length)} টি
            </div>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Globe size={18} />
          </div>
          <div>
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              ফলাফল প্রকাশিত (Live)
            </div>
            <div className="text-lg font-black text-emerald-600 dark:text-emerald-400">
              {toBanglaDigits(exams.filter((e) => e.isPublished).length)} টি
            </div>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Lock size={18} />
          </div>
          <div>
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              ফলাফল অপ্রকাশিত
            </div>
            <div className="text-lg font-black text-amber-600 dark:text-amber-400">
              {toBanglaDigits(exams.filter((e) => !e.isPublished).length)} টি
            </div>
          </div>
        </div>

        <div className="col-span-2 sm:col-span-1 p-3.5 rounded-2xl bg-gradient-to-br from-emerald-50/90 to-teal-50/60 dark:from-emerald-950/50 dark:to-teal-950/30 border border-emerald-200 dark:border-emerald-800/80 shadow-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Eye size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 truncate">
                অনলাইনে ফলাফল দেখেছে
              </div>
              <div className="text-lg font-black text-emerald-900 dark:text-white leading-tight">
                {resultViewStats ? `${toBanglaDigits(resultViewStats.uniqueVisitors)} জন` : '০ জন'}
              </div>
              <div className="text-[10px] font-bold text-emerald-700/80 dark:text-emerald-400/90 truncate">
                {resultViewStats
                  ? `মোট ${toBanglaDigits(resultViewStats.totalViews)} বার অনুসন্ধান`
                  : isLoadingViewStats
                    ? 'লোড হচ্ছে...'
                    : 'সার্ভার সংযোগ প্রযোজ্য'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchResultViewStats}
            disabled={isLoadingViewStats}
            className="p-1.5 rounded-lg bg-white/80 hover:bg-white dark:bg-slate-900/70 dark:hover:bg-slate-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition cursor-pointer shrink-0 disabled:opacity-50"
            title="অনলাইন দর্শক সংখ্যা রিফ্রেশ করুন"
            aria-label="অনলাইন দর্শক সংখ্যা রিফ্রেশ করুন"
          >
            <RefreshCw size={13} className={isLoadingViewStats ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* CLEAN INSTITUTIONAL EXAM CARDS GRID (8px grid, single primary publish CTA) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {exams.map((ex) => {
          const views =
            resultViewStats?.perExam?.[safeExamViewKey(ex.id)] ??
            resultViewStats?.perExam?.[safeExamViewKey(ex.title)] ??
            0;
          const examineeCount =
            ex.totalStudents !== undefined ? ex.totalStudents : totalStudentsCount;
          const examReadiness = readinessByExamId.get(ex.id);
          const hasMissingInExam = Boolean(examReadiness?.hasMissing);

          return (
            <div
              key={ex.id}
              className={`bg-white dark:bg-slate-900 p-4 rounded-2xl border transition-all duration-200 flex flex-col justify-between gap-4 relative overflow-hidden ${
                ex.isActive
                  ? ex.isPublished
                    ? 'border-emerald-300/90 dark:border-emerald-800 shadow-2xs hover:shadow-sm border-t-4 border-t-[#0B5D3B]'
                    : 'border-slate-200 dark:border-slate-800 shadow-2xs hover:shadow-sm border-t-4 border-t-indigo-500'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 border-t-4 border-t-rose-400 opacity-80'
              }`}
            >
              <div className="space-y-4">
                {/* 1. Card Top Row: Status + Default Active Badge | Edit, Delete, Active Pill */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-2.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-extrabold text-[10px] rounded-full border border-slate-200 dark:border-slate-700">
                      {ex.status}
                    </span>
                    {ex.isActive && ex.isDefault ? (
                      <span className="px-2.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 font-black text-[10px] rounded-full border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1">
                        <Star
                          size={10}
                          className="fill-[#0B5D3B] text-[#0B5D3B] dark:fill-emerald-400 dark:text-emerald-400"
                        />
                        ডিফল্ট সচল
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSetDefaultActive(ex.id)}
                        className="px-2 py-0.5 bg-white hover:bg-emerald-50 dark:bg-slate-950 dark:hover:bg-emerald-950/40 text-slate-600 hover:text-[#0B5D3B] dark:text-slate-400 dark:hover:text-emerald-300 font-bold text-[10px] rounded-full border border-slate-200 hover:border-emerald-300 dark:border-slate-700 transition inline-flex items-center gap-1 cursor-pointer"
                        title="নম্বর এন্ট্রি ও ফলাফল পাতায় ডিফল্ট সচল পরীক্ষা হিসেবে সেট করুন"
                      >
                        <Star size={10} />
                        ডিফল্ট করুন
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(ex)}
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-900/40 text-slate-600 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 transition cursor-pointer"
                      title="পরীক্ষা তথ্য এডিট করুন"
                      aria-label="পরীক্ষা তথ্য এডিট করুন"
                    >
                      <Pencil size={13} />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteExam(ex.id, ex.title)}
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-900/40 text-slate-600 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition cursor-pointer"
                      title="পরীক্ষাটি মুছে ফেলুন"
                      aria-label="পরীক্ষাটি মুছে ফেলুন"
                    >
                      <Trash2 size={13} />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleActive(ex.id)}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-black transition-all flex items-center gap-1.5 border cursor-pointer ${
                        ex.isActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100'
                          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700 hover:bg-rose-100'
                      }`}
                      title={
                        ex.isActive
                          ? 'পরীক্ষাটি বন্ধ করতে ক্লিক করুন'
                          : 'পরীক্ষাটি সচল করতে ক্লিক করুন'
                      }
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          ex.isActive ? 'bg-emerald-600' : 'bg-rose-600'
                        }`}
                      />
                      <span>{ex.isActive ? 'সচল' : 'বন্ধ'}</span>
                    </button>
                  </div>
                </div>

                {/* 2. Exam Title & Schedule */}
                <div className="space-y-1">
                  <h3 className="font-black text-slate-900 dark:text-white text-[15px] leading-snug">
                    {ex.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 font-semibold">
                    <Calendar size={13} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
                    <span>{ex.date}</span>
                  </p>
                </div>

                {/* 3. Dedicated Online Result Box (Single Primary CTA — Zero Filter Clutter) */}
                <div
                  className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                    ex.isPublished
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/80'
                      : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        ex.isPublished
                          ? 'bg-[#0B5D3B] text-white shadow-2xs'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {ex.isPublished ? <Globe size={15} /> : <Lock size={15} />}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200">
                          অনলাইন ফলাফল:
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            ex.isPublished
                              ? 'bg-emerald-100 dark:bg-emerald-950/80 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-700'
                              : 'bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300/80 dark:border-amber-800'
                          }`}
                        >
                          {ex.isPublished ? '● প্রকাশিত (Live)' : 'অপ্রকাশিত'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap mt-0.5">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium truncate">
                          {ex.isPublished
                            ? 'অনলাইন পোর্টালে ফলাফল উন্মুক্ত'
                            : hasMissingInExam
                              ? `⛔ ${toBanglaDigits(examReadiness?.missingStudentCount || 0)} জনের খাতা মিসিং (M)`
                              : 'অনলাইনে ফলাফল প্রদর্শন বন্ধ'}
                        </span>
                        {views > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-extrabold">
                            <Eye size={9} />
                            <span>{toBanglaDigits(views)} বার দেখা হয়েছে</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTogglePublish(ex.id)}
                    className={`h-8.5 px-3 rounded-xl text-[11px] font-extrabold transition-all inline-flex items-center gap-1.5 shrink-0 cursor-pointer shadow-2xs active:scale-95 ${
                      ex.isPublished
                        ? 'bg-white hover:bg-rose-50 dark:bg-slate-900 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                        : hasMissingInExam
                          ? 'bg-rose-600 hover:bg-rose-700 text-white'
                          : 'bg-[#0B5D3B] hover:bg-[#094a2f] text-white'
                    }`}
                    title={
                      ex.isPublished
                        ? 'ক্লিক করে অনলাইন ফলাফল অপ্রকাশিত করুন'
                        : hasMissingInExam
                          ? 'খাতার নম্বর মিসিং (M) থাকায় ফলাফল প্রকাশ লক করা আছে — বিস্তারিত দেখতে ক্লিক করুন'
                          : 'ক্লিক করে ফলাফল অনলাইনে পাবলিশ করুন'
                    }
                  >
                    {ex.isPublished ? (
                      <>
                        <EyeOff size={13} />
                        <span>অপ্রকাশিত করুন</span>
                      </>
                    ) : hasMissingInExam ? (
                      <>
                        <Lock size={13} />
                        <span>পাবলিশ লকড (M)</span>
                      </>
                    ) : (
                      <>
                        <Radio size={13} />
                        <span>ফলাফল পাবলিশ</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* 4. Clean Institutional Footer (No Duplicate Sidebar Buttons) */}
              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-600 dark:text-slate-300 font-bold inline-flex items-center gap-1.5 shrink-0">
                  <Users size={13} className="text-[#0B5D3B] dark:text-emerald-400" />
                  <span>{toBanglaDigits(examineeCount)} জন পরীক্ষার্থী</span>
                </span>

                {ex.isActive ? (
                  <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 text-right truncate">
                    ফলাফল ও বিষয় সেটিংস: মেধাতালিকা ও ট্যাবুলেশন শীট
                  </span>
                ) : (
                  <span className="text-rose-600 dark:text-rose-400 font-bold text-[10.5px] bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 rounded-lg border border-rose-200 dark:border-rose-800">
                    পরীক্ষা বন্ধ রয়েছে
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* MODAL: ADD NEW EXAM */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center font-bold">
                  <Plus size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-white text-sm">
                    নতুন পরীক্ষা যোগ করুন
                  </h3>
                  <p className="text-[11px] text-slate-400 font-semibold">
                    পরীক্ষার নাম ও সময়সূচী সেটআপ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 cursor-pointer"
                aria-label="মোডাল বন্ধ করুন"
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleAddExamSubmit}
              className="space-y-4 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              <div>
                <label htmlFor="df-093193-1" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">
                  পরীক্ষার শিরোনাম (Exam Title) *
                </label>
                <input id="df-093193-1"
                  type="text"
                  required
                  placeholder="যেমন: বার্ষিক পরীক্ষা ২০২৬"
                  value={newExamTitle}
                  onChange={(e) => setNewExamTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:ring-2 focus:ring-[#0B5D3B] text-slate-900 dark:text-white font-bold"
                />
              </div>

              <div>
                <label htmlFor="df-093193-2" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">
                  পরীক্ষার তারিখ (Exam Schedule)
                </label>
                <input id="df-093193-2"
                  type="text"
                  placeholder="যেমন: ১০ নভেম্বর ২০২৬ - ২৫ নভেম্বর ২০২৬"
                  value={newExamDate}
                  onChange={(e) => setNewExamDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none text-slate-900 dark:text-white font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                />
              </div>

              <div>
                <label htmlFor="df-093193-3" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">
                  পরীক্ষার্থী সংখ্যা
                </label>
                <input id="df-093193-3"
                  type="number"
                  value={newExamStudents}
                  onChange={(e) => setNewExamStudents(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none font-mono text-slate-900 dark:text-white font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                />
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    id="newExamPublish"
                    checked={newExamPublish}
                    onChange={(e) => setNewExamPublish(e.target.checked)}
                    className="w-4 h-4 rounded text-[#0B5D3B] focus:ring-[#0B5D3B] cursor-pointer"
                  />
                  <label
                    htmlFor="newExamPublish"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    ফলাফল সাথে সাথে অনলাইনে পাবলিশ করুন
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl font-bold hover:bg-slate-200 transition cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-[#0B5D3B] hover:bg-[#094a2f] text-white rounded-xl font-black shadow-sm transition cursor-pointer"
                >
                  পরীক্ষা তৈরি করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT EXAM */}
      {editExamModal && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-400 flex items-center justify-center font-bold">
                  <Pencil size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-white text-sm">
                    পরীক্ষা তথ্য সম্পাদনা করুন
                  </h3>
                  <p className="text-[11px] text-slate-400 font-semibold">{editExamModal.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditExamModal(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 cursor-pointer"
                aria-label="মোডাল বন্ধ করুন"
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleEditExamSubmit}
              className="space-y-4 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              <div>
                <label htmlFor="df-093193-4" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">
                  পরীক্ষার শিরোনাম (Exam Title) *
                </label>
                <input id="df-093193-4"
                  type="text"
                  required
                  value={editExamForm.title}
                  onChange={(e) => setEditExamForm({ ...editExamForm, title: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25 text-slate-900 dark:text-white font-bold"
                />
              </div>

              <div>
                <label htmlFor="df-093193-5" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">
                  পরীক্ষার তারিখ (Exam Schedule)
                </label>
                <input id="df-093193-5"
                  type="text"
                  value={editExamForm.date}
                  onChange={(e) => setEditExamForm({ ...editExamForm, date: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none text-slate-900 dark:text-white font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                />
              </div>

              <div>
                <label htmlFor="df-093193-6" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">
                  স্ট্যাটাস
                </label>
                <select id="df-093193-6"
                  value={editExamForm.status}
                  onChange={(e) => setEditExamForm({ ...editExamForm, status: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none text-slate-900 dark:text-white font-bold cursor-pointer focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                >
                  <option value="সম্পন্ন (Completed)">সম্পন্ন (Completed)</option>
                  <option value="চলমান (Ongoing)">চলমান (Ongoing)</option>
                  <option value="আসন্ন (Upcoming)">আসন্ন (Upcoming)</option>
                  <option value="প্রস্তুতিাধীন (Draft)">প্রস্তুতিাধীন (Draft)</option>
                  <option value="নতুন (New)">নতুন (New)</option>
                </select>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="editIsActive"
                  checked={editExamForm.isActive}
                  onChange={(e) => setEditExamForm({ ...editExamForm, isActive: e.target.checked })}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <label
                  htmlFor="editIsActive"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  পরীক্ষাটি সচল (Active) রাখুন (মার্ক এন্ট্রিতে দৃশ্যমান)
                </label>
              </div>

              <div
                className={`p-3 rounded-xl border transition-all ${
                  editExamForm.isPublished
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    id="editIsPublished"
                    checked={editExamForm.isPublished}
                    onChange={(e) =>
                      setEditExamForm({ ...editExamForm, isPublished: e.target.checked })
                    }
                    className="w-4 h-4 rounded text-[#0B5D3B] focus:ring-[#0B5D3B] cursor-pointer"
                  />
                  <label
                    htmlFor="editIsPublished"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    অনলাইন ফলাফল প্রকাশিত (Live) রাখুন
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditExamModal(null)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl font-bold hover:bg-slate-200 transition cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-[#0B5D3B] hover:bg-[#094a2f] text-white rounded-xl font-black shadow-sm transition cursor-pointer"
                >
                  তথ্য সংরক্ষণ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ExamRoutineAutoFillModal
        open={isRoutineModalOpen}
        onClose={() => setIsRoutineModalOpen(false)}
        examOptions={exams.map((ex) => ex.title)}
        initialExam={exams.find((ex) => ex.isDefault)?.title || exams[0]?.title}
      />
    </div>
  );
}

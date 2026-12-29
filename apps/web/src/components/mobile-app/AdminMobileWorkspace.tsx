'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Award,
  Bell,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ClipboardEdit,
  Crown,
  ExternalLink,
  GraduationCap,
  Home,
  KeyRound,
  LayoutDashboard,
  Lock,
  Megaphone,
  PhoneCall,
  Pin,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { teacherAuthService, UserSession } from '@/services/teacherAuthService';
import {
  ClassTeacherAssignment,
  SubjectAssignment,
  TeacherRecord,
  teacherRBACService,
} from '@/services/teacherRBACService';
import { LeaveApplication, LEAVE_TYPE_LABELS, leaveService } from '@/services/leaveService';
import { Notice, noticeService } from '@/services/noticeService';
import { Student } from '@/services/studentService';
import { FeeCollectionStats, financeService } from '@/services/financeService';
import { localDateKey } from '@/lib/dateUtils';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import {
  AdminMobileTab,
  GroupKey,
  getAdminSchoolWideAttendanceSummary,
  sanitizeDialPhone,
} from '@/lib/teacherMobileUtils';
import AdminMobileDashboard, { AdminManageSubTab } from './AdminMobileDashboard';
import AutoSaveAttendancePanel from './AutoSaveAttendancePanel';
import RapidMarksEntryPanel from './RapidMarksEntryPanel';
import AppVersionUpdateCard from './AppVersionUpdateCard';

const toBnDigit = (num: number | string) => {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/[0-9]/g, (d) => bn[parseInt(d, 10)]);
};

const getGreetingBn = () => {
  const hr = new Date().getHours();
  if (hr < 12) return 'শুভ সকাল';
  if (hr < 16) return 'শুভ দুপুর';
  if (hr < 19) return 'শুভ বিকাল';
  return 'শুভ সন্ধ্যা';
};

const formatTodayBn = () => {
  try {
    return new Date().toLocaleDateString('bn-BD', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  } catch {
    return localDateKey();
  }
};

interface AdminMobileWorkspaceProps {
  session: UserSession;
  schoolName: string;
  activeTab: AdminMobileTab;
  onTabChange: (tab: AdminMobileTab) => void;
  students: Student[];
  notices: Notice[];
  syncing: boolean;
  onManualSync: () => void;
  onDataChanged: () => void;
  onOpenGuardianPreview: () => void;
  onPendingLeavesChange?: (count: number) => void;
  onDirtyMarksChange?: (dirty: boolean) => void;
}

export default function AdminMobileWorkspace({
  session,
  schoolName,
  activeTab,
  onTabChange,
  students,
  notices,
  syncing,
  onManualSync,
  onDataChanged,
  onOpenGuardianPreview,
  onPendingLeavesChange,
  onDirtyMarksChange,
}: AdminMobileWorkspaceProps) {
  const [manageSubTab, setManageSubTab] = useState<AdminManageSubTab>('leaves');
  const [leaves, setLeaves] = useState<LeaveApplication[]>([]);
  const [leaveFilter, setLeaveFilter] = useState<'pending' | 'all'>('pending');
  const [leaveRemarks, setLeaveRemarks] = useState<Record<string, string>>({});
  const [actionToast, setActionToast] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Teachers & RBAC metadata
  const [teachers, setTeachers] = useState<TeacherRecord[]>([]);
  const [allSubjectAssignments, setAllSubjectAssignments] = useState<SubjectAssignment[]>([]);
  const [allClassTeachers, setAllClassTeachers] = useState<ClassTeacherAssignment[]>([]);
  const [teacherSearch, setTeacherSearch] = useState('');

  // Quick Notice Publisher State
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeContent, setNoticeContent] = useState('');
  const [noticeCategory, setNoticeCategory] = useState<Notice['category']>('general');
  const [noticePriority, setNoticePriority] = useState<Notice['priority']>('important');
  const [noticeAudience, setNoticeAudience] = useState<Notice['targetAudience']>('all');
  const [noticePinned, setNoticePinned] = useState(false);

  // Admin Attendance & Marks Shared Selectors
  const [attGrade, setAttGrade] = useState('6th');
  const [attBranch, setAttBranch] = useState('A');
  const [markGrade, setMarkGrade] = useState('6th');
  const [markBranch, setMarkBranch] = useState('A');
  const [markGroup, setMarkGroup] = useState<GroupKey>('science');
  const [markSubject, setMarkSubject] = useState(
    () => getActiveCurriculumSubjects('6th', 'science')[0]?.name || 'বাংলা ১ম পত্র'
  );

  // Admin Password Change State
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passBusy, setPassBusy] = useState(false);
  const [passFeedback, setPassFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // School-wide stats refresh key
  const [statsTick, setStatsTick] = useState(0);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setActionToast({ type, text });
    setTimeout(() => setActionToast(null), 3500);
  }, []);

  const refreshAdminLists = useCallback(() => {
    const leaveList = leaveService.getLeaves();
    setLeaves(leaveList);
    onPendingLeavesChange?.(leaveList.filter((l) => l.status === 'pending').length);
    setTeachers(teacherRBACService.getTeachers());
    setAllSubjectAssignments(teacherRBACService.getSubjectAssignments());
    setAllClassTeachers(teacherRBACService.getClassTeachers());
    setStatsTick((t) => t + 1);
  }, [onPendingLeavesChange]);

  useEffect(() => {
    refreshAdminLists();
    const unsubLeave = leaveService.subscribe(refreshAdminLists);
    return () => unsubLeave();
  }, [refreshAdminLists]);

  const todayKey = useMemo(() => localDateKey(), []);
  const greeting = useMemo(() => getGreetingBn(), []);
  const todayBn = useMemo(() => formatTodayBn(), []);

  const attendanceSummary = useMemo(
    () => getAdminSchoolWideAttendanceSummary(todayKey),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todayKey, students.length, statsTick]
  );

  const financeStats = useMemo<FeeCollectionStats>(() => {
    try {
      const payments = financeService.getPaymentHistory();
      return financeService.getFeeCollectionStats(payments);
    } catch {
      return {
        totalStudents: students.length,
        totalDueAll: 0,
        totalCollectedAll: 0,
        totalDiscountAll: 0,
        todayCollected: 0,
        cashCollected: 0,
        bkashCollected: 0,
        nagadCollected: 0,
        bankCollected: 0,
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students.length, statsTick]);

  const pendingLeaves = useMemo(
    () => leaves.filter((l) => l.status === 'pending'),
    [leaves]
  );

  const displayedLeaves = useMemo(
    () => (leaveFilter === 'pending' ? pendingLeaves : leaves),
    [leaveFilter, pendingLeaves, leaves]
  );

  const filteredTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return teachers;
    return teachers.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.designation || '').toLowerCase().includes(q) ||
        (t.phone || '').toLowerCase().includes(q) ||
        (t.id || '').toLowerCase().includes(q)
    );
  }, [teachers, teacherSearch]);

  const sortedNotices = useMemo(
    () =>
      [...notices].sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
      }),
    [notices]
  );

  const handleReviewLeave = useCallback(
    (leaveId: string, decision: 'approved' | 'rejected') => {
      const remark = leaveRemarks[leaveId]?.trim();
      const res = leaveService.reviewLeave(
        leaveId,
        decision,
        session.teacherName || 'প্রধান শিক্ষক / অ্যাডমিন',
        remark || undefined
      );
      if (res.success) {
        showToast('success', res.message);
        refreshAdminLists();
        onDataChanged();
      } else {
        showToast('error', res.message);
      }
    },
    [leaveRemarks, session.teacherName, showToast, refreshAdminLists, onDataChanged]
  );

  const handlePublishNotice = (e: React.FormEvent) => {
    e.preventDefault();
    if (noticeTitle.trim().length < 3 || noticeContent.trim().length < 5) {
      showToast('error', 'নোটিশের শিরোনাম ও বিস্তারিত তথ্য সঠিকভাবে লিখুন।');
      return;
    }

    const res = noticeService.saveNotice({
      title: noticeTitle.trim(),
      content: noticeContent.trim(),
      category: noticeCategory,
      targetAudience: noticeAudience,
      priority: noticePriority,
      publisherName: session.teacherName || 'প্রধান শিক্ষক',
      publisherRole: 'প্রধান শিক্ষক / অ্যাডমিন',
      publishedAt: new Date().toISOString(),
      isPinned: noticePinned,
    });

    if (res.success) {
      setNoticeTitle('');
      setNoticeContent('');
      setNoticePinned(false);
      showToast('success', res.message);
      onDataChanged();
    } else {
      showToast('error', res.message);
    }
  };

  const handleToggleNoticePin = (noticeId: string) => {
    const res = noticeService.togglePin(noticeId);
    if (res.success) {
      showToast('success', res.message);
      onDataChanged();
    }
  };

  const handleDeleteNotice = (noticeId: string) => {
    const res = noticeService.deleteNotice(noticeId);
    if (res.success) {
      showToast('success', res.message);
      onDataChanged();
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassFeedback(null);
    if (newPassword.trim().length < 6) {
      setPassFeedback({ type: 'error', text: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (newPassword.trim() !== confirmPassword.trim()) {
      setPassFeedback({ type: 'error', text: 'পাসওয়ার্ড দুটি মেলেনি!' });
      return;
    }

    setPassBusy(true);
    try {
      await teacherAuthService.setAdminPassword(newPassword.trim());
      setNewPassword('');
      setConfirmPassword('');
      setPassFeedback({ type: 'success', text: 'অ্যাডমিন পাসওয়ার্ড সফলভাবে হালনাগাদ হয়েছে!' });
    } catch {
      setPassFeedback({ type: 'error', text: 'পাসওয়ার্ড পরিবর্তনে সমস্যা হয়েছে।' });
    } finally {
      setPassBusy(false);
    }
  };

  const openManageSubTab = (sub: AdminManageSubTab) => {
    setManageSubTab(sub);
    onTabChange('manage');
  };

  return (
    <div className="space-y-3.5">
      {/* Live Feedback Toast */}
      {actionToast && (
        <div
          className={`p-3 rounded-2xl text-xs font-black flex items-center gap-2 border shadow-xs ${
            actionToast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-[#0B5D3B]'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {actionToast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{actionToast.text}</span>
        </div>
      )}

      {/* Compact Context Sub-Header on Non-Home Tabs */}
      {activeTab !== 'home' && (
        <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-2xl px-3 py-2.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onTabChange('home')}
              className="w-8 h-8 rounded-xl bg-[#F4F7F6] dark:bg-slate-800 hover:bg-emerald-50 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 transition cursor-pointer"
              aria-label="অ্যাডমিন ড্যাশবোর্ডে ফিরুন"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="text-xs font-black text-slate-900 dark:text-white truncate">
                {activeTab === 'manage'
                  ? 'বিদ্যালয় পরিচালনা ও অনুমোদন'
                  : activeTab === 'attendance'
                  ? 'সকল শ্রেণির হাজিরা তদারকি'
                  : activeTab === 'marks'
                  ? 'সকল বিষয়ের নম্বর ব্যবস্থাপনা'
                  : 'পূর্ণ অ্যাডমিন মেনু ও সেটিংস'}
              </h2>
              <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                প্রধান শিক্ষক / অ্যাডমিন • পূর্ণ প্রশাসনিক অ্যাক্সেস
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800 text-[10px] font-black shrink-0">
            <Crown className="w-3 h-3 text-[#D97706]" />
            <span>অ্যাডমিন</span>
          </span>
        </div>
      )}

      {/* TAB 1: ADMIN EXECUTIVE HOME DASHBOARD */}
      {activeTab === 'home' && (
        <AdminMobileDashboard
          schoolName={schoolName}
          greeting={greeting}
          todayBn={todayBn}
          totalStudents={students.length}
          totalTeachers={teachers.length}
          totalNotices={notices.length}
          attendanceSummary={attendanceSummary}
          financeStats={financeStats}
          pendingLeaves={pendingLeaves}
          onQuickReviewLeave={handleReviewLeave}
          onOpenManage={openManageSubTab}
          onOpenTab={onTabChange}
          onOpenGuardianPreview={onOpenGuardianPreview}
        />
      )}

      {/* TAB 2: ADMIN MANAGEMENT CENTER (LEAVES, NOTICES, TEACHERS) */}
      {activeTab === 'manage' && (
        <div className="space-y-3.5">
          {/* 3-Pill Admin Action Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs">
            {(
              [
                {
                  id: 'leaves' as AdminManageSubTab,
                  label: 'ছুটি অনুমোদন',
                  icon: CalendarClock,
                  badge: pendingLeaves.length,
                },
                {
                  id: 'notices' as AdminManageSubTab,
                  label: 'নোটিশ প্রকাশ',
                  icon: Megaphone,
                  badge: 0,
                },
                {
                  id: 'teachers' as AdminManageSubTab,
                  label: 'শিক্ষকবৃন্দ',
                  icon: Users,
                  badge: teachers.length,
                },
              ]
            ).map((tab) => {
              const Icon = tab.icon;
              const active = manageSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setManageSubTab(tab.id)}
                  className={`relative py-2 px-1.5 rounded-xl text-[10.5px] font-black flex flex-col items-center gap-0.5 transition cursor-pointer ${
                    active
                      ? 'bg-[#0B5D3B] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {tab.id === 'leaves' && tab.badge > 0 && (
                    <span className="absolute top-1 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#F4B400] text-slate-950 text-[8.5px] font-black flex items-center justify-center">
                      {toBnDigit(tab.badge)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* SUB-TAB A: LEAVE APPROVAL DESK */}
          {manageSubTab === 'leaves' && (
            <div className="bg-white dark:bg-slate-900 rounded-[24px] p-4 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-black text-slate-900 dark:text-white">
                  শিক্ষকদের ছুটির আবেদন
                </h3>
                <div className="flex items-center gap-1 bg-[#F4F7F6] dark:bg-slate-800 p-0.5 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setLeaveFilter('pending')}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                      leaveFilter === 'pending'
                        ? 'bg-[#0B5D3B] text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    অপেক্ষমাণ ({toBnDigit(pendingLeaves.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeaveFilter('all')}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                      leaveFilter === 'all'
                        ? 'bg-[#0B5D3B] text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    সকল ({toBnDigit(leaves.length)})
                  </button>
                </div>
              </div>

              {displayedLeaves.length === 0 ? (
                <div className="py-7 text-center rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-dashed border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-500">
                    {leaveFilter === 'pending'
                      ? 'কোনো অপেক্ষমাণ ছুটির আবেদন নেই'
                      : 'এখনো কোনো ছুটির আবেদন পাওয়া যায়নি'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {displayedLeaves.map((leave) => (
                    <div
                      key={leave.id}
                      className="rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 p-3 border border-slate-200/80 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                            {leave.teacherName}
                          </p>
                          <p className="text-[10px] font-semibold text-slate-500 truncate">
                            {leave.designation} • {LEAVE_TYPE_LABELS[leave.leaveType]}
                          </p>
                          <p className="text-[10px] font-bold text-[#0B5D3B] dark:text-emerald-400 mt-0.5">
                            {leave.startDate} থেকে {leave.endDate} ({toBnDigit(leave.totalDays)} দিন)
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-black shrink-0 ${
                            leave.status === 'approved'
                              ? 'bg-emerald-100 text-[#0B5D3B]'
                              : leave.status === 'rejected'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {leave.status === 'approved'
                            ? 'মঞ্জুর'
                            : leave.status === 'rejected'
                            ? 'বাতিল'
                            : 'অপেক্ষমাণ'}
                        </span>
                      </div>

                      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 p-2 rounded-xl border border-slate-200/60 dark:border-slate-800">
                        {leave.reason}
                      </p>

                      {leave.status === 'pending' ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={leaveRemarks[leave.id] || ''}
                            onChange={(e) =>
                              setLeaveRemarks((prev) => ({ ...prev, [leave.id]: e.target.value }))
                            }
                            placeholder="মন্তব্য লিখুন (ঐচ্ছিক)"
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold outline-none focus:border-[#0B5D3B]"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleReviewLeave(leave.id, 'approved')}
                              className="py-2 px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>মঞ্জুর করুন</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewLeave(leave.id, 'rejected')}
                              className="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>বাতিল করুন</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        leave.remarks && (
                          <p className="text-[10px] font-semibold text-slate-500">
                            মন্তব্য: {leave.remarks}
                          </p>
                        )
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB B: QUICK MOBILE NOTICE PUBLISHER */}
          {manageSubTab === 'notices' && (
            <div className="space-y-3">
              <form
                onSubmit={handlePublishNotice}
                className="bg-white dark:bg-slate-900 rounded-[24px] p-4 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-3"
              >
                <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Megaphone className="w-4 h-4 text-[#0B5D3B]" />
                  <span>নতুন অফিশিয়াল নোটিশ প্রকাশ</span>
                </h3>

                <input
                  type="text"
                  required
                  value={noticeTitle}
                  onChange={(e) => setNoticeTitle(e.target.value)}
                  placeholder="নোটিশের শিরোনাম লিখুন..."
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:bg-white focus:border-[#0B5D3B]"
                />

                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={noticeCategory}
                    onChange={(e) => setNoticeCategory(e.target.value as Notice['category'])}
                    aria-label="নোটিশের ধরন"
                    className="px-2 py-2 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-bold outline-none"
                  >
                    <option value="general">সাধারণ</option>
                    <option value="exam">পরীক্ষা</option>
                    <option value="academic">একাডেমিক</option>
                    <option value="holiday">ছুটি</option>
                    <option value="emergency">জরুরি</option>
                    <option value="events">অনুষ্ঠান</option>
                  </select>
                  <select
                    value={noticePriority}
                    onChange={(e) => setNoticePriority(e.target.value as Notice['priority'])}
                    aria-label="গুরুত্ব"
                    className="px-2 py-2 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-bold outline-none"
                  >
                    <option value="normal">স্বাভাবিক</option>
                    <option value="important">গুরুত্বপূর্ণ</option>
                    <option value="urgent">অতি জরুরি</option>
                  </select>
                  <select
                    value={noticeAudience}
                    onChange={(e) => setNoticeAudience(e.target.value as Notice['targetAudience'])}
                    aria-label="লক্ষ্য গোষ্ঠী"
                    className="px-2 py-2 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-bold outline-none"
                  >
                    <option value="all">সকলের জন্য</option>
                    <option value="teachers">শিক্ষকবৃন্দ</option>
                    <option value="students">শিক্ষার্থী</option>
                    <option value="parents">অভিভাবক</option>
                  </select>
                </div>

                <textarea
                  rows={3}
                  required
                  value={noticeContent}
                  onChange={(e) => setNoticeContent(e.target.value)}
                  placeholder="নোটিশের বিস্তারিত বিবরণ..."
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold outline-none focus:bg-white focus:border-[#0B5D3B]"
                />

                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={noticePinned}
                      onChange={(e) => setNoticePinned(e.target.checked)}
                      className="w-4 h-4 accent-[#0B5D3B]"
                    />
                    <span>শীর্ষে পিন করে রাখুন</span>
                  </label>

                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white text-xs font-black shadow-sm cursor-pointer"
                  >
                    প্রকাশ করুন
                  </button>
                </div>
              </form>

              {/* Recent Notices List */}
              <div className="bg-white dark:bg-slate-900 rounded-[24px] p-4 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-slate-900 dark:text-white">
                    প্রকাশিত নোটিশ ({toBnDigit(sortedNotices.length)})
                  </h4>
                  <Link
                    href="/dashboard/notices"
                    className="text-[10.5px] font-extrabold text-[#0B5D3B]"
                  >
                    প্যাড ও প্রিন্ট
                  </Link>
                </div>

                {sortedNotices.length === 0 ? (
                  <p className="text-xs font-semibold text-slate-500 py-4 text-center">
                    এখনো কোনো নোটিশ প্রকাশ করা হয়নি।
                  </p>
                ) : (
                  <div className="space-y-2">
                    {sortedNotices.slice(0, 8).map((n) => (
                      <div
                        key={n.id}
                        className="p-3 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-black text-slate-900 dark:text-white leading-snug">
                            {n.isPinned && (
                              <span className="inline-block mr-1 text-[9.5px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-black">
                                পিন
                              </span>
                            )}
                            {n.title}
                          </p>
                          <p className="text-[10.5px] font-medium text-slate-500 mt-0.5 line-clamp-2">
                            {n.content}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleNoticePin(n.id)}
                            className={`p-1.5 rounded-lg transition cursor-pointer ${
                              n.isPinned
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-white dark:bg-slate-800 text-slate-400 hover:text-[#0B5D3B]'
                            }`}
                            title={n.isPinned ? 'আনপিন করুন' : 'পিন করুন'}
                            aria-label="পিন টগল"
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteNotice(n.id)}
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-800 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                            title="মুছে ফেলুন"
                            aria-label="নোটিশ মুছুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUB-TAB C: TEACHERS DIRECTORY WITH 1-TAP CALL */}
          {manageSubTab === 'teachers' && (
            <div className="bg-white dark:bg-slate-900 rounded-[24px] p-4 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={teacherSearch}
                  onChange={(e) => setTeacherSearch(e.target.value)}
                  placeholder="শিক্ষকের নাম, পদবি বা মোবাইল খুঁজুন..."
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:bg-white focus:border-[#0B5D3B]"
                />
              </div>

              {filteredTeachers.length === 0 ? (
                <div className="py-6 text-center rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-dashed border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-500">কোনো শিক্ষক পাওয়া যায়নি</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredTeachers.map((t) => {
                    const dial = sanitizeDialPhone(t.phone);
                    const assignedCount = allSubjectAssignments.filter(
                      (sa) => sa.teacherId === t.id || sa.teacherId === t.phone
                    ).length;
                    const ctEntry = allClassTeachers.find(
                      (ct) => ct.teacherId === t.id || ct.teacherId === t.phone
                    );
                    return (
                      <div
                        key={t.id}
                        className="p-3 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                              {t.name}
                            </p>
                            {ctEntry && (
                              <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[9px] font-black">
                                শ্রেণি শিক্ষক ({ctEntry.classId})
                              </span>
                            )}
                          </div>
                          <p className="text-[10.5px] font-semibold text-slate-500 truncate">
                            {t.designation || 'সহকারী শিক্ষক'} • {toBnDigit(assignedCount)}টি বরাদ্দ বিষয়
                          </p>
                          {t.phone && (
                            <p className="text-[10px] font-mono font-bold text-[#0B5D3B] dark:text-emerald-400 mt-0.5">
                              {t.phone}
                            </p>
                          )}
                        </div>

                        {dial ? (
                          <a
                            href={`tel:${dial}`}
                            className="w-10 h-10 rounded-2xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white flex items-center justify-center shrink-0 shadow-xs transition"
                            title={`${t.name}-কে কল করুন`}
                            aria-label={`${t.name}-কে কল করুন`}
                          >
                            <PhoneCall className="w-4 h-4" />
                          </a>
                        ) : (
                          <span className="text-[9.5px] font-bold text-slate-400 shrink-0">
                            নম্বর নেই
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SCHOOL-WIDE ATTENDANCE MONITORING */}
      {activeTab === 'attendance' && (
        <AutoSaveAttendancePanel
          session={session}
          isAdmin={true}
          teacherIdentifier={session.teacherId || 'admin'}
          myClassTeachers={allClassTeachers}
          attGrade={attGrade}
          setAttGrade={setAttGrade}
          attBranch={attBranch}
          setAttBranch={setAttBranch}
          onGoToMarks={() => onTabChange('marks')}
          onStatsChange={() => setStatsTick((t) => t + 1)}
        />
      )}

      {/* TAB 4: SCHOOL-WIDE MARKS MANAGEMENT */}
      {activeTab === 'marks' && (
        <RapidMarksEntryPanel
          session={session}
          isAdmin={true}
          teacherIdentifier={session.teacherId || 'admin'}
          myAssignedSubjects={allSubjectAssignments}
          isClassTeacher={true}
          markGrade={markGrade}
          setMarkGrade={setMarkGrade}
          markBranch={markBranch}
          setMarkBranch={setMarkBranch}
          markGroup={markGroup}
          setMarkGroup={setMarkGroup}
          markSubject={markSubject}
          setMarkSubject={setMarkSubject}
          onGoToAttendance={() => onTabChange('attendance')}
          onDirtyChange={onDirtyMarksChange}
          onMarksSaved={() => onDataChanged()}
        />
      )}

      {/* TAB 5: FULL ADMIN ERP MENU & SETTINGS */}
      {activeTab === 'menu' && (
        <div className="space-y-3.5">
          {/* Quick Utilities */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onOpenGuardianPreview}
              className="p-3 rounded-2xl bg-gradient-to-br from-[#043927] to-[#0B5D3B] text-white text-left space-y-1 shadow-sm cursor-pointer"
            >
              <GraduationCap className="w-4 h-4 text-[#F4B400]" />
              <p className="text-xs font-black">অভিভাবক প্রিভিউ</p>
              <p className="text-[10px] text-emerald-100/80">যেকোনো শিক্ষার্থীর পোর্টাল</p>
            </button>
            <button
              type="button"
              onClick={onManualSync}
              disabled={syncing}
              className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-left space-y-1 shadow-2xs cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-4 h-4 text-[#0B5D3B] ${syncing ? 'animate-spin' : ''}`}
              />
              <p className="text-xs font-black text-slate-900 dark:text-white">ক্লাউড সিঙ্ক</p>
              <p className="text-[10px] text-slate-500">
                {syncing ? 'সিঙ্ক হচ্ছে...' : 'তথ্য হালনাগাদ করুন'}
              </p>
            </button>
          </div>

          {/* Categorized Full ERP Modules */}
          <div className="bg-white dark:bg-slate-900 rounded-[24px] p-4 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-3">
            <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <LayoutDashboard className="w-4 h-4 text-[#0B5D3B]" />
              <span>পূর্ণ ওয়েব ERP মডিউলসমূহ</span>
            </h3>

            <div className="grid grid-cols-2 gap-2">
              {[
                { href: '/dashboard', label: 'মূল ড্যাশবোর্ড', icon: LayoutDashboard },
                { href: '/dashboard/students', label: 'শিক্ষার্থী ব্যবস্থাপনা', icon: GraduationCap },
                { href: '/dashboard/teacher', label: 'শিক্ষক ও RBAC', icon: Users },
                { href: '/dashboard/routine', label: 'ক্লাস রুটিন', icon: Calendar },
                { href: '/dashboard/academic/attendance', label: 'হাজিরা রিপোর্ট', icon: UserCheck },
                { href: '/dashboard/exam/mark-entry', label: 'পরীক্ষার নম্বর', icon: ClipboardEdit },
                { href: '/dashboard/exam/results', label: 'ফলাফল ও মার্কশিট', icon: Award },
                { href: '/dashboard/finance', label: 'অর্থ ও ফি আদায়', icon: Wallet },
                { href: '/dashboard/leaves', label: 'ছুটি ব্যবস্থাপনা', icon: CalendarClock },
                { href: '/dashboard/notices', label: 'নোটিশ ও প্যাড', icon: Bell },
                { href: '/dashboard/settings', label: 'বিদ্যালয় সেটিংস', icon: Settings },
                { href: '/', label: 'পাবলিক ওয়েবসাইট', icon: Home },
              ].map((mod) => {
                const Icon = mod.icon;
                return (
                  <Link
                    key={mod.href}
                    href={mod.href}
                    className="p-2.5 rounded-2xl bg-[#F4F7F6] dark:bg-slate-950 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 transition"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-xl bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0 shadow-2xs">
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <span className="text-[11px] font-black text-slate-800 dark:text-slate-100 truncate">
                        {mod.label}
                      </span>
                    </div>
                    <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Admin Password Change */}
          <form
            onSubmit={handleChangeAdminPassword}
            className="bg-white dark:bg-slate-900 rounded-[24px] p-4 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-2.5"
          >
            <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#0B5D3B]" />
              <span>অ্যাডমিন পাসওয়ার্ড পরিবর্তন</span>
            </h3>

            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="নতুন পাসওয়ার্ড পুনরায় লিখুন"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#F4F7F6] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-[#0B5D3B]"
              />
            </div>

            {passFeedback && (
              <p
                className={`text-[11px] font-bold ${
                  passFeedback.type === 'success' ? 'text-[#0B5D3B]' : 'text-rose-600'
                }`}
              >
                {passFeedback.text}
              </p>
            )}

            <button
              type="submit"
              disabled={passBusy}
              className="w-full py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white text-xs font-black cursor-pointer disabled:opacity-60"
            >
              {passBusy ? 'সংরক্ষণ হচ্ছে...' : 'পাসওয়ার্ড আপডেট করুন'}
            </button>
          </form>

          {/* App Version & Manual Auto-Update Check Card */}
          <AppVersionUpdateCard />

          {/* Android APK Native Server / Connection Settings Link */}
          <a
            href="bhsapp://settings"
            className="flex items-center justify-between p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-[#0B5D3B]/40 transition"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-emerald-50 text-[#0B5D3B] flex items-center justify-center">
                <SlidersHorizontal className="w-4 h-4" />
              </span>
              <div>
                <p className="text-xs font-black text-slate-900 dark:text-white">
                  অ্যাপ সার্ভার ও সংযোগ সেটিংস
                </p>
                <p className="text-[10px] font-semibold text-slate-500">
                  বিল্ট-ইন অফিশিয়াল অ্যাপ / কাস্টম সার্ভার কনফিগারেশন (Android APK)
                </p>
              </div>
            </div>
            <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </a>
        </div>
      )}
    </div>
  );
}

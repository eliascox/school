'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  CalendarCheck2,
  CalendarClock,
  ClipboardEdit,
  CreditCard,
  Crown,
  GraduationCap,
  Home,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  RefreshCw,
  SlidersHorizontal,
  UserCheck,
} from 'lucide-react';
import MobileAppLoginView from '@/components/mobile-app/MobileAppLoginView';
import AppAutoUpdateWatcher from '@/components/mobile-app/AppAutoUpdateWatcher';
import GuardianMobilePortal, { GuardianAppTab } from '@/components/mobile-app/GuardianMobilePortal';
import TeacherMobileWorkspace, { TeacherMobileTab } from '@/components/mobile-app/TeacherMobileWorkspace';
import AdminMobileWorkspace from '@/components/mobile-app/AdminMobileWorkspace';
import { firebaseSyncService } from '@/services/firebaseSyncService';
import { studentService, Student } from '@/services/studentService';
import { noticeService, Notice } from '@/services/noticeService';
import { routineService, RoutineSlot, SubstitutionRecord } from '@/services/routineService';
import { homeworkService, HomeworkAssignment } from '@/services/homeworkService';
import { settingsService } from '@/services/settingsService';
import { teacherAuthService, UserSession } from '@/services/teacherAuthService';
import { localDateKey } from '@/lib/dateUtils';
import { AdminMobileTab } from '@/lib/teacherMobileUtils';

const toBnDigit = (num: number | string) => {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/[0-9]/g, (d) => bn[parseInt(d, 10)]);
};

export default function PublicMobileAppPage() {
  const [hydrated, setHydrated] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [schoolName, setSchoolName] = useState('বরইতলী উচ্চ বিদ্যালয়');
  const [schoolLogo, setSchoolLogo] = useState('');
  const [schoolEiin, setSchoolEiin] = useState('');

  // Auth & Role Mode
  const [session, setSession] = useState<UserSession | null>(null);
  const [appMode, setAppMode] = useState<'workspace' | 'guardian'>('workspace');
  const [verifiedStudentId, setVerifiedStudentId] = useState<string>('');
  const [verifiedStudentData, setVerifiedStudentData] = useState<Student | null>(null);

  // Role-Separated Navigation Tabs & Live Badges
  const [adminTab, setAdminTab] = useState<AdminMobileTab>('home');
  const [adminPendingLeavesCount, setAdminPendingLeavesCount] = useState(0);
  const [adminHasUnsavedMarks, setAdminHasUnsavedMarks] = useState(false);

  const [teacherTab, setTeacherTab] = useState<TeacherMobileTab>('home');
  const [teacherHasUnsavedMarks, setTeacherHasUnsavedMarks] = useState(false);
  const [uncalledAbsentCount, setUncalledAbsentCount] = useState(0);
  const [pendingLeavesCount, setPendingLeavesCount] = useState(0);

  const [guardianTab, setGuardianTab] = useState<GuardianAppTab>('home');

  // Shared Live Data
  const [students, setStudents] = useState<Student[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [routines, setRoutines] = useState<RoutineSlot[]>([]);
  const [todaySubstitutions, setTodaySubstitutions] = useState<SubstitutionRecord[]>([]);
  const [homeworks, setHomeworks] = useState<HomeworkAssignment[]>([]);

  // Admin-only student preview selector (NEVER exposed to regular teachers!)
  const [previewGrade, setPreviewGrade] = useState<string>('6th');
  const [previewStudentId, setPreviewStudentId] = useState<string>('');

  const didInitialCloudPullRef = useRef(false);

  const loadLocalAppData = useCallback(() => {
    try {
      const s = teacherAuthService.getSession();
      setSession(s);
      // Enforce strict RBAC: a teacher session must never remain in guardian all-subject preview mode
      if (s && s.role === 'teacher') {
        setAppMode('workspace');
      }

      const settings = settingsService.getSettings();
      if (settings?.schoolName) setSchoolName(settings.schoolName);
      if (settings?.schoolLogo) setSchoolLogo(settings.schoolLogo);
      if (settings?.eiin) setSchoolEiin(toBnDigit(settings.eiin));

      const rawSettings = localStorage.getItem('sms_school_settings');
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings);
        if (parsed.schoolNameBn || parsed.schoolName) {
          setSchoolName(parsed.schoolNameBn || parsed.schoolName);
        }
        if (parsed.schoolLogo) setSchoolLogo(parsed.schoolLogo);
        if (parsed.eiin) setSchoolEiin(toBnDigit(parsed.eiin));
      }
    } catch {
      // Ignore malformed settings storage
    }

    try {
      const savedVerified = sessionStorage.getItem('mobile_app_verified_student_id') || '';
      if (savedVerified) setVerifiedStudentId(savedVerified);
      const savedStudentRaw = sessionStorage.getItem('mobile_app_verified_student_data');
      if (savedStudentRaw) {
        const parsed = JSON.parse(savedStudentRaw) as Student;
        if (parsed && parsed.id) setVerifiedStudentData(parsed);
      }
    } catch {
      // Ignore restricted sessionStorage
    }

    setStudents(studentService.getAllStudents());
    setNotices(noticeService.getNotices());
    setRoutines(routineService.getRoutines());
    setTodaySubstitutions(routineService.getSubstitutions(localDateKey()));
    setHomeworks(homeworkService.getHomeworks());
    setHydrated(true);
  }, []);

  // Fast initial paint from localStorage, auto-resume verified Firebase Admin session,
  // and attach real-time multi-device Firestore listeners so mobile <-> PC <-> website stay live!
  useEffect(() => {
    let active = true;
    let stopLiveSync: (() => void) | null = null;
    let unsubCloudAuth: (() => void) | null = null;

    loadLocalAppData();

    teacherAuthService
      .tryRestoreVerifiedCloudAdminSession()
      .then((restored) => {
        if (!active) return;
        if (restored) {
          teacherAuthService.touchSession();
          setSession(restored);
          loadLocalAppData();
        }
      })
      .catch(() => {});

    unsubCloudAuth = firebaseSyncService.subscribeCloudSession((cloudUser) => {
      if (!active) return;
      if (cloudUser) {
        if (!stopLiveSync) {
          stopLiveSync = firebaseSyncService.startLiveWorkspaceSync(() => {
            if (active) loadLocalAppData();
          });
        }
        if (!didInitialCloudPullRef.current) {
          didInitialCloudPullRef.current = true;
          firebaseSyncService
            .ensureWorkspaceHydratedFromCloud({ reason: 'mobile-app-mount' })
            .then((res) => {
              if (active && !res.skipped) loadLocalAppData();
            })
            .catch(() => {});
        }
      } else {
        if (stopLiveSync) {
          stopLiveSync();
          stopLiveSync = null;
        }
        // Public/unauthenticated visitor still receives live school branding & notices
        if (!didInitialCloudPullRef.current) {
          didInitialCloudPullRef.current = true;
          firebaseSyncService
            .fetchLandingPageCloudData()
            .then((pub) => {
              if (!active) return;
              if (pub.settings) {
                settingsService.updateSettings(pub.settings, { skipCloudSync: true });
              }
              if (Array.isArray(pub.notices)) {
                try {
                  localStorage.setItem('sms_notices', JSON.stringify(pub.notices));
                } catch {}
              }
              loadLocalAppData();
            })
            .catch(() => {});
        }
      }
    });

    const handleStorage = () => {
      if (active) loadLocalAppData();
    };
    const handleOnline = () => {
      if (active) setIsOnline(true);
    };
    const handleOffline = () => {
      if (active) setIsOnline(false);
    };
    setIsOnline(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (stopLiveSync) stopLiveSync();
      if (unsubCloudAuth) unsubCloudAuth();
    };
  }, [loadLocalAppData]);

  const handleManualSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await firebaseSyncService.pullAllFromCloud(undefined, { force: true, reason: 'mobile-manual-sync' });
      loadLocalAppData();
    } catch {
      // Offline fallback — local data remains intact
    } finally {
      setSyncing(false);
    }
  };

  const handleStaffLoginSuccess = (nextSession: UserSession) => {
    setSession(nextSession);
    setAppMode('workspace');
    if (nextSession.role === 'admin' || nextSession.role === 'super_admin') {
      setAdminTab('home');
    } else {
      setTeacherTab('home');
    }
    loadLocalAppData();
  };

  const handleGuardianVerifySuccess = (student: Student) => {
    setVerifiedStudentId(student.id);
    setVerifiedStudentData(student);
    setAppMode('guardian');
    setGuardianTab('home');
    loadLocalAppData();
  };

  const handleLogout = () => {
    if (session) {
      teacherAuthService.logout();
      setSession(null);
    }
    setVerifiedStudentId('');
    setVerifiedStudentData(null);
    setAdminTab('home');
    setAdminPendingLeavesCount(0);
    setAdminHasUnsavedMarks(false);
    setTeacherTab('home');
    setGuardianTab('home');
    setUncalledAbsentCount(0);
    setPendingLeavesCount(0);
    setAppMode('workspace');
    try {
      sessionStorage.removeItem('mobile_app_verified_student_id');
      sessionStorage.removeItem('mobile_app_verified_student_data');
    } catch {
      // Ignore sessionStorage error
    }
  };

  const isAdminSession = session?.role === 'admin' || session?.role === 'super_admin';
  const isTeacherSession = session?.role === 'teacher';

  // STRICT RBAC: Only Admin can preview all-student Guardian view
  const previewClassStudents = useMemo(() => {
    if (!isAdminSession || appMode !== 'guardian') return [];
    return students
      .filter((st) => !previewGrade || st.grade === previewGrade)
      .sort((a, b) => (parseInt(String(a.roll), 10) || 999) - (parseInt(String(b.roll), 10) || 999));
  }, [isAdminSession, appMode, students, previewGrade]);

  const activeGuardianStudent = useMemo(() => {
    if (isAdminSession && appMode === 'guardian') {
      if (previewStudentId) {
        const found = previewClassStudents.find((s) => s.id === previewStudentId);
        if (found) return found;
      }
      return previewClassStudents[0] || students[0] || null;
    }
    if (verifiedStudentId) {
      return (
        students.find((s) => s.id === verifiedStudentId) ||
        (verifiedStudentData && verifiedStudentData.id === verifiedStudentId
          ? verifiedStudentData
          : null)
      );
    }
    return null;
  }, [isAdminSession, appMode, previewStudentId, previewClassStudents, students, verifiedStudentId, verifiedStudentData]);

  const isAuthenticated = Boolean(session || verifiedStudentId);
  const isAdminWorkspaceActive = Boolean(isAdminSession && appMode === 'workspace');
  // Teachers are ALWAYS locked inside TeacherMobileWorkspace (never Admin workspace or Guardian preview)
  const isTeacherWorkspaceActive = Boolean(isTeacherSession);

  return (
    <div className="fixed inset-0 sm:static sm:inset-auto h-[100dvh] sm:h-auto sm:min-h-screen w-full flex flex-col items-center justify-start sm:justify-center sm:py-6 sm:px-4 font-sans bg-[#F4F7F6] sm:bg-[#EBF2EE] dark:bg-slate-950 overflow-hidden sm:overflow-visible">
      {/* Full-bleed viewport-locked native app on phones; sleek Figma frame only on desktop preview */}
      <div className="w-full sm:max-w-[430px] h-full sm:h-[840px] sm:max-h-[90dvh] sm:rounded-[40px] flex flex-col overflow-hidden relative bg-[#F4F7F6] dark:bg-slate-950 sm:border-[5px] sm:border-[#0B5D3B]/15 dark:sm:border-slate-800 sm:shadow-[0_30px_80px_-20px_rgba(4,57,39,0.28)]">
        <AppAutoUpdateWatcher
          hasUnsavedChanges={adminHasUnsavedMarks || teacherHasUnsavedMarks}
          onResumeSync={() => {
            firebaseSyncService
              .ensureWorkspaceHydratedFromCloud({ reason: 'mobile-app-resume' })
              .then((res) => {
                if (!res.skipped) loadLocalAppData();
              })
              .catch(() => {});
          }}
        />
        {!hydrated ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 bg-white dark:bg-slate-950">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center">
              <div className="w-5 h-5 rounded-full border-2 border-[#0B5D3B] border-t-transparent animate-spin" />
            </div>
            <p className="text-xs font-bold text-slate-500">BHS APP লোড হচ্ছে...</p>
          </div>
        ) : !isAuthenticated ? (
          /* FIGMA PEARL-EMERALD 3-ROLE LOGIN SCREEN */
          <MobileAppLoginView
            schoolName={schoolName}
            schoolLogo={schoolLogo}
            schoolEiin={schoolEiin}
            onStaffLoginSuccess={handleStaffLoginSuccess}
            onGuardianVerifySuccess={handleGuardianVerifySuccess}
          />
        ) : (
          /* AUTHENTICATED ROLE-BASED WORKSPACE */
          <>
            {/* Sleek Deep-Emerald Figma Top App Bar */}
            <header className="bg-gradient-to-r from-[#043927] via-[#0B5D3B] to-[#0D6E52] text-white px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 shadow-md shrink-0">
              {!isOnline && (
                <div className="mb-2 px-2.5 py-1 rounded-xl bg-amber-400/20 border border-amber-300/40 text-amber-100 text-[10.5px] font-bold text-center">
                  অফলাইন মোড — আপনার রোল কল ফোনে জমা হচ্ছে, নেট এলেই ক্লাউডে সিঙ্ক হবে।
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-white p-0.5 border border-[#F4B400]/60 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                    {schoolLogo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={schoolLogo}
                        alt={schoolName}
                        className="w-full h-full object-contain rounded-lg"
                      />
                    ) : (
                      <GraduationCap className="w-4 h-4 text-[#0B5D3B]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h1 className="text-sm font-black tracking-tight truncate">{schoolName}</h1>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-black bg-[#F4B400]/20 text-[#F4B400] border border-[#F4B400]/40 shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#F4B400]" />
                        {isAdminWorkspaceActive
                          ? 'ADMIN'
                          : isTeacherWorkspaceActive
                          ? 'TEACHER'
                          : 'STUDENT'}
                      </span>
                    </div>
                    <p className="text-[10px] text-emerald-100/85 truncate font-medium">
                      {isAdminWorkspaceActive
                        ? 'BHS APP • অ্যাডমিন মোবাইল প্যানেল'
                        : isTeacherWorkspaceActive
                        ? 'BHS APP • শিক্ষক মোবাইল অ্যাপ'
                        : 'BHS APP • অভিভাবক পোর্টাল'}
                      {schoolEiin ? ` • EIIN: ${schoolEiin}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleManualSync}
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
                    title="ক্লাউড সিঙ্ক করুন"
                    aria-label="ক্লাউড সিঙ্ক"
                  >
                    <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin text-[#F4B400]' : ''}`} />
                  </button>

                  {/* Admin-Only Guardian Preview Switch (strictly hidden from teachers!) */}
                  {isAdminSession && (
                    <button
                      type="button"
                      onClick={() =>
                        setAppMode((prev) => (prev === 'workspace' ? 'guardian' : 'workspace'))
                      }
                      className={`px-2.5 py-1.5 rounded-xl font-black text-[10.5px] flex items-center gap-1 transition cursor-pointer ${
                        isAdminWorkspaceActive
                          ? 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
                          : 'bg-[#F4B400] hover:bg-amber-300 text-slate-950'
                      }`}
                      title={
                        isAdminWorkspaceActive ? 'শিক্ষার্থী প্রিভিউ' : 'অ্যাডমিন প্যানেলে ফিরুন'
                      }
                    >
                      {isAdminWorkspaceActive ? (
                        <>
                          <GraduationCap className="w-3.5 h-3.5" />
                          <span>প্রিভিউ</span>
                        </>
                      ) : (
                        <>
                          <Crown className="w-3.5 h-3.5" />
                          <span>অ্যাডমিন</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="p-2 rounded-xl bg-white/10 hover:bg-rose-500/85 text-white transition cursor-pointer"
                    title="লগআউট করুন"
                    aria-label="লগআউট"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Admin-Only Student Picker (strictly invisible to teachers) */}
              {isAdminSession && !isAdminWorkspaceActive && (
                <div className="mt-2.5 grid grid-cols-12 gap-2">
                  <select
                    value={previewGrade}
                    onChange={(e) => {
                      setPreviewGrade(e.target.value);
                      setPreviewStudentId('');
                    }}
                    aria-label="শ্রেণি নির্বাচন"
                    className="col-span-4 bg-black/25 text-white text-xs font-bold rounded-xl px-2 py-1.5 border border-white/20 outline-none"
                  >
                    <option value="6th" className="text-slate-900">৬ষ্ঠ শ্রেণি</option>
                    <option value="7th" className="text-slate-900">৭ম শ্রেণি</option>
                    <option value="8th" className="text-slate-900">৮ম শ্রেণি</option>
                    <option value="9th" className="text-slate-900">৯ম শ্রেণি</option>
                    <option value="10th" className="text-slate-900">১০ম শ্রেণি</option>
                  </select>
                  <select
                    value={activeGuardianStudent?.id || ''}
                    onChange={(e) => setPreviewStudentId(e.target.value)}
                    aria-label="শিক্ষার্থী নির্বাচন"
                    className="col-span-8 bg-black/25 text-white text-xs font-bold rounded-xl px-2 py-1.5 border border-white/20 outline-none truncate"
                  >
                    {previewClassStudents.length > 0 ? (
                      previewClassStudents.map((st) => (
                        <option key={st.id} value={st.id} className="text-slate-900">
                          রোল {toBnDigit(st.roll)} — {st.name}
                        </option>
                      ))
                    ) : (
                      <option value="" className="text-slate-900">এই শ্রেণিতে শিক্ষার্থী নেই</option>
                    )}
                  </select>
                </div>
              )}
            </header>

            {/* Scrollable Role-Routed App Main Body */}
            <main className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-3.5 pb-6 space-y-4">
              {isAdminWorkspaceActive && session ? (
                <AdminMobileWorkspace
                  session={session}
                  schoolName={schoolName}
                  activeTab={adminTab}
                  onTabChange={setAdminTab}
                  students={students}
                  notices={notices}
                  syncing={syncing}
                  onManualSync={handleManualSync}
                  onDataChanged={loadLocalAppData}
                  onOpenGuardianPreview={() => setAppMode('guardian')}
                  onPendingLeavesChange={setAdminPendingLeavesCount}
                  onDirtyMarksChange={setAdminHasUnsavedMarks}
                />
              ) : isTeacherWorkspaceActive && session ? (
                <TeacherMobileWorkspace
                  session={session}
                  activeTab={teacherTab}
                  onTabChange={setTeacherTab}
                  routines={routines}
                  todaySubstitutions={todaySubstitutions}
                  notices={notices}
                  onDataChanged={loadLocalAppData}
                  onDirtyMarksChange={setTeacherHasUnsavedMarks}
                  onUncalledAbsentChange={setUncalledAbsentCount}
                  onPendingLeavesChange={setPendingLeavesCount}
                />
              ) : (
                <GuardianMobilePortal
                  schoolName={schoolName}
                  activeTab={guardianTab}
                  onTabChange={setGuardianTab}
                  activeStudent={activeGuardianStudent}
                  isStaffPreview={isAdminSession}
                  notices={notices}
                  routines={routines}
                  todaySubstitutions={todaySubstitutions}
                  homeworks={homeworks}
                  onSwitchToLogin={handleLogout}
                />
              )}
            </main>

            {/* ROLE-SEPARATED BOTTOM NAVIGATION BAR (Docked cleanly inside 100dvh flex flow with safe-area padding) */}
            {isAdminWorkspaceActive ? (
              <nav
                aria-label="অ্যাডমিন মোবাইল নেভিগেশন"
                className="shrink-0 w-full bg-white/98 dark:bg-slate-900/98 backdrop-blur-xl border-t border-slate-200/90 dark:border-slate-800 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-6px_22px_rgba(4,57,39,0.08)] grid grid-cols-5 gap-1 z-20 select-none"
              >
                {(
                  [
                    { id: 'home', label: 'ড্যাশবোর্ড', icon: LayoutDashboard },
                    {
                      id: 'manage',
                      label: 'পরিচালনা',
                      icon: SlidersHorizontal,
                      badgeCount: adminPendingLeavesCount,
                    },
                    { id: 'attendance', label: 'হাজিরা', icon: UserCheck },
                    { id: 'marks', label: 'নম্বর', icon: ClipboardEdit, dot: adminHasUnsavedMarks },
                    { id: 'menu', label: 'মেনু', icon: LayoutGrid },
                  ] as Array<{
                    id: AdminMobileTab;
                    label: string;
                    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
                    dot?: boolean;
                    badgeCount?: number;
                  }>
                ).map((item) => {
                  const Icon = item.icon;
                  const isActive = adminTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAdminTab(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-2xl transition-all cursor-pointer active:scale-95 ${
                        isActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/75 text-[#0B5D3B] dark:text-emerald-300 font-black'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 font-semibold'
                      }`}
                    >
                      {isActive && (
                        <span className="w-6 h-[2.5px] rounded-full bg-[#0B5D3B] dark:bg-emerald-400 absolute top-0.5 left-1/2 -translate-x-1/2" />
                      )}
                      <div className="relative">
                        <Icon className="w-[19px] h-[19px]" strokeWidth={isActive ? 2.4 : 1.9} />
                        {item.badgeCount && item.badgeCount > 0 ? (
                          <span className="min-w-[15px] h-[15px] px-1 rounded-full bg-amber-500 text-slate-950 text-[8.5px] font-black flex items-center justify-center ring-2 ring-white dark:ring-slate-900 absolute -top-1.5 -right-2">
                            {toBnDigit(item.badgeCount > 9 ? '9+' : item.badgeCount)}
                          </span>
                        ) : item.dot ? (
                          <span className="w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900 absolute -top-0.5 -right-1" />
                        ) : null}
                      </div>
                      <span className="text-[10px] leading-tight mt-0.5 truncate max-w-full">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </nav>
            ) : isTeacherWorkspaceActive ? (
              <nav
                aria-label="শিক্ষক মোবাইল নেভিগেশন"
                className="shrink-0 w-full bg-white/98 dark:bg-slate-900/98 backdrop-blur-xl border-t border-slate-200/90 dark:border-slate-800 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-6px_22px_rgba(4,57,39,0.08)] grid grid-cols-5 gap-1 z-20 select-none"
              >
                {(
                  [
                    { id: 'home', label: 'ড্যাশবোর্ড', icon: LayoutDashboard },
                    { id: 'marks', label: 'নম্বর', icon: ClipboardEdit, dot: teacherHasUnsavedMarks },
                    { id: 'attendance', label: 'হাজিরা', icon: UserCheck, badgeCount: uncalledAbsentCount },
                    { id: 'leave', label: 'ছুটি', icon: CalendarClock, dot: pendingLeavesCount > 0 },
                    { id: 'more', label: 'আরও', icon: LayoutGrid },
                  ] as Array<{
                    id: TeacherMobileTab;
                    label: string;
                    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
                    dot?: boolean;
                    badgeCount?: number;
                  }>
                ).map((item) => {
                  const Icon = item.icon;
                  const isActive = teacherTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTeacherTab(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-2xl transition-all cursor-pointer active:scale-95 ${
                        isActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/75 text-[#0B5D3B] dark:text-emerald-300 font-black'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 font-semibold'
                      }`}
                    >
                      {isActive && (
                        <span className="w-6 h-[2.5px] rounded-full bg-[#0B5D3B] dark:bg-emerald-400 absolute top-0.5 left-1/2 -translate-x-1/2" />
                      )}
                      <div className="relative">
                        <Icon className="w-[19px] h-[19px]" strokeWidth={isActive ? 2.4 : 1.9} />
                        {item.badgeCount && item.badgeCount > 0 ? (
                          <span className="min-w-[15px] h-[15px] px-1 rounded-full bg-rose-600 text-white text-[8.5px] font-black flex items-center justify-center ring-2 ring-white dark:ring-slate-900 absolute -top-1.5 -right-2">
                            {toBnDigit(item.badgeCount > 9 ? '9+' : item.badgeCount)}
                          </span>
                        ) : item.dot ? (
                          <span className="w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900 absolute -top-0.5 -right-1" />
                        ) : null}
                      </div>
                      <span className="text-[10px] leading-tight mt-0.5 truncate max-w-full">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </nav>
            ) : (
              <nav
                aria-label="শিক্ষার্থী মোবাইল নেভিগেশন"
                className="shrink-0 w-full bg-white/98 dark:bg-slate-900/98 backdrop-blur-xl border-t border-slate-200/90 dark:border-slate-800 px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-6px_22px_rgba(4,57,39,0.08)] grid grid-cols-6 gap-0.5 z-20 select-none"
              >
                {(
                  [
                    { id: 'home', label: 'হোম', icon: Home },
                    { id: 'attendance', label: 'হাজিরা', icon: CalendarCheck2 },
                    { id: 'homework', label: 'পাঠ', icon: BookOpen },
                    { id: 'results', label: 'ফলাফল', icon: Award },
                    { id: 'fees', label: 'বেতন', icon: CreditCard },
                    { id: 'notices', label: 'নোটিশ', icon: Bell },
                  ] as Array<{
                    id: GuardianAppTab;
                    label: string;
                    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
                  }>
                ).map((item) => {
                  const Icon = item.icon;
                  const active = guardianTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setGuardianTab(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 rounded-2xl transition-all cursor-pointer active:scale-95 ${
                        active
                          ? 'bg-emerald-50 dark:bg-emerald-950/75 text-[#0B5D3B] dark:text-emerald-300 font-black'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 font-semibold'
                      }`}
                    >
                      {active && (
                        <span className="w-5 h-[2.5px] rounded-full bg-[#0B5D3B] dark:bg-emerald-400 absolute top-0.5 left-1/2 -translate-x-1/2" />
                      )}
                      <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.4 : 1.9} />
                      <span className="text-[9.5px] leading-tight mt-0.5 truncate max-w-full">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </nav>
            )}
          </>
        )}
      </div>
    </div>
  );
}

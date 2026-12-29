'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, Crown, Lock, ShieldCheck } from 'lucide-react';
import { UserSession } from '@/services/teacherAuthService';
import {
  teacherRBACService,
  SubjectAssignment,
  ClassTeacherAssignment,
  TeacherRecord,
} from '@/services/teacherRBACService';
import { attendanceService, StudentAttendanceRecord } from '@/services/attendanceService';
import { LeaveApplication, leaveService } from '@/services/leaveService';
import { Notice } from '@/services/noticeService';
import {
  RoutineSlot,
  SubstitutionRecord,
  routineService,
} from '@/services/routineService';
import { localDateKey } from '@/lib/dateUtils';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import {
  AbsenteeCallRecord,
  GroupKey,
  TeacherAssignedSubjectProgress,
  getAbsenteeCallLogs,
  getAvailableExamNames,
  getTeacherAssignedSubjectsProgress,
  parseClassTeacherClassId,
  recordAbsenteeCall,
} from '@/lib/teacherMobileUtils';
import TeacherDashboardHome from './TeacherDashboardHome';
import RapidMarksEntryPanel from './RapidMarksEntryPanel';
import AutoSaveAttendancePanel from './AutoSaveAttendancePanel';
import TeacherLeaveHub from './TeacherLeaveHub';
import TeacherToolsPanel, { TeacherToolSubTab } from './TeacherToolsPanel';

export type TeacherMobileTab = 'home' | 'marks' | 'attendance' | 'leave' | 'more';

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

interface TeacherMobileWorkspaceProps {
  session: UserSession;
  activeTab: TeacherMobileTab;
  onTabChange: (tab: TeacherMobileTab) => void;
  routines: RoutineSlot[];
  todaySubstitutions: SubstitutionRecord[];
  notices: Notice[];
  onDataChanged?: () => void;
  onDirtyMarksChange?: (dirty: boolean) => void;
  onUncalledAbsentChange?: (count: number) => void;
  onPendingLeavesChange?: (count: number) => void;
}

export default function TeacherMobileWorkspace({
  session,
  activeTab,
  onTabChange,
  routines,
  todaySubstitutions,
  notices,
  onDataChanged,
  onDirtyMarksChange,
  onUncalledAbsentChange,
  onPendingLeavesChange,
}: TeacherMobileWorkspaceProps) {
  const isAdmin = session.role === 'admin' || session.role === 'super_admin';
  const teacherIdentifier = session.teacherId || session.teacherName || '';

  const [teacherProfile, setTeacherProfile] = useState<TeacherRecord | null>(null);
  const [myAssignedSubjects, setMyAssignedSubjects] = useState<SubjectAssignment[]>([]);
  const [myClassTeachers, setMyClassTeachers] = useState<ClassTeacherAssignment[]>([]);
  const [subjectProgressList, setSubjectProgressList] = useState<TeacherAssignedSubjectProgress[]>([]);
  const [myLeaves, setMyLeaves] = useState<LeaveApplication[]>([]);

  // Shared marks context (allows 1-tap jump from Dashboard's Assigned Subjects deck)
  const [markGrade, setMarkGrade] = useState<string>('6th');
  const [markBranch, setMarkBranch] = useState<string>('A');
  const [markGroup, setMarkGroup] = useState<GroupKey>('science');
  const [markSubject, setMarkSubject] = useState<string>('');
  const [markDirty, setMarkDirty] = useState<boolean>(false);

  // Shared attendance & absentee-call context
  const [attGrade, setAttGrade] = useState<string>('6th');
  const [attBranch, setAttBranch] = useState<string>('A');
  const [attFocusCallDesk, setAttFocusCallDesk] = useState<boolean>(false);
  const [attStats, setAttStats] = useState({ total: 0, present: 0, absent: 0, leave: 0, rate: 0 });
  const [todayAbsentStudents, setTodayAbsentStudents] = useState<StudentAttendanceRecord[]>([]);
  const [todayCallLogs, setTodayCallLogs] = useState<Record<string, AbsenteeCallRecord>>({});

  // More tools sub-tab deep jump from Dashboard
  const [toolSubTab, setToolSubTab] = useState<TeacherToolSubTab>('routine');

  const activeExamName = useMemo(
    () => getAvailableExamNames()[0] || 'অর্ধ-বার্ষিক পরীক্ষা ২০২৬',
    []
  );

  const displayName =
    teacherProfile?.name || session.teacherName || (isAdmin ? 'প্রধান শিক্ষক / অ্যাডমিন' : 'শিক্ষক');
  const displayDesignation =
    teacherProfile?.designation || (isAdmin ? 'প্রশাসনিক প্যানেল' : 'সহকারী শিক্ষক');

  const refreshSubjectProgress = useCallback(
    (assignments: SubjectAssignment[]) => {
      const progress = getTeacherAssignedSubjectsProgress({
        session,
        exam: activeExamName,
        assignments,
      });
      setSubjectProgressList(progress);
    },
    [session, activeExamName]
  );

  const refreshLeaves = useCallback(() => {
    const list = isAdmin
      ? leaveService.getLeaves()
      : leaveService.getTeacherLeaves(teacherIdentifier || displayName);
    setMyLeaves(list);
    onPendingLeavesChange?.(list.filter((l) => l.status === 'pending').length);
  }, [isAdmin, teacherIdentifier, displayName, onPendingLeavesChange]);

  // Load RBAC profile, strict assigned subjects, class teacher attendance & leaves
  useEffect(() => {
    const allTeachers = teacherRBACService.getTeachers();
    const me =
      allTeachers.find(
        (t) =>
          t.id === session.teacherId ||
          t.phone === session.teacherId ||
          (session.teacherName && t.name === session.teacherName)
      ) || null;
    setTeacherProfile(me);

    const assignedSubs = isAdmin
      ? teacherRBACService.getSubjectAssignments()
      : teacherRBACService.getTeacherAssignedSubjects(teacherIdentifier);
    setMyAssignedSubjects(assignedSubs);
    refreshSubjectProgress(assignedSubs);

    const ctList = isAdmin
      ? teacherRBACService.getClassTeachers()
      : teacherRBACService.getTeacherClassTeacherAssignments(teacherIdentifier);
    setMyClassTeachers(ctList);

    if (!isAdmin && assignedSubs.length > 0) {
      const first = assignedSubs[0];
      setMarkGrade(first.classId);
      setMarkSubject(first.subjectId);
      if (first.classId === '9th' || first.classId === '10th') {
        setMarkGroup('science');
        setMarkBranch('Science');
      } else {
        setMarkBranch('A');
      }
    } else if (isAdmin) {
      const defaultSubs = getActiveCurriculumSubjects('6th', 'science');
      setMarkGrade('6th');
      setMarkBranch('A');
      setMarkSubject(defaultSubs[0]?.name || 'বাংলা ১ম পত্র');
    }

    const todayKey = localDateKey();
    if (ctList.length > 0) {
      const parsed = parseClassTeacherClassId(ctList[0].classId);
      setAttGrade(parsed.grade);
      setAttBranch(parsed.branch);
      const recs = attendanceService.getAttendance(todayKey, parsed.grade, parsed.branch);
      const present = recs.filter((r) => r.status === 'Present').length;
      const absents = recs.filter((r) => r.status === 'Absent');
      const leave = recs.filter((r) => r.status === 'Leave').length;
      const total = recs.length;
      setAttStats({
        total,
        present,
        absent: absents.length,
        leave,
        rate: total > 0 ? Math.round((present / total) * 100) : 0,
      });
      setTodayAbsentStudents(absents);
      const calls = getAbsenteeCallLogs(todayKey, parsed.grade, parsed.branch);
      setTodayCallLogs(calls);
    } else if (isAdmin) {
      const recs = attendanceService.getAttendance(todayKey, '6th', 'A');
      const present = recs.filter((r) => r.status === 'Present').length;
      const absents = recs.filter((r) => r.status === 'Absent');
      const leave = recs.filter((r) => r.status === 'Leave').length;
      const total = recs.length;
      setAttStats({
        total,
        present,
        absent: absents.length,
        leave,
        rate: total > 0 ? Math.round((present / total) * 100) : 0,
      });
      setTodayAbsentStudents(absents);
      setTodayCallLogs(getAbsenteeCallLogs(todayKey, '6th', 'A'));
    } else {
      setTodayAbsentStudents([]);
      setTodayCallLogs({});
    }
  }, [isAdmin, session.teacherId, session.teacherName, teacherIdentifier, refreshSubjectProgress]);

  useEffect(() => {
    refreshLeaves();
    const unsub = leaveService.subscribe(refreshLeaves);
    return () => unsub();
  }, [refreshLeaves]);

  // Keep bottom nav uncalled-absent badge in sync
  useEffect(() => {
    const uncalled = todayAbsentStudents.filter((st) => !todayCallLogs[st.id]).length;
    onUncalledAbsentChange?.(uncalled);
  }, [todayAbsentStudents, todayCallLogs, onUncalledAbsentChange]);

  const handleDirtyChange = useCallback(
    (dirty: boolean) => {
      setMarkDirty(dirty);
      onDirtyMarksChange?.(dirty);
    },
    [onDirtyMarksChange]
  );

  const handleMarksSaved = useCallback(() => {
    refreshSubjectProgress(myAssignedSubjects);
  }, [refreshSubjectProgress, myAssignedSubjects]);

  const handleAbsentSnapshotChange = useCallback(
    (snapshot: { absentStudents: StudentAttendanceRecord[]; callLogs: Record<string, AbsenteeCallRecord> }) => {
      setTodayAbsentStudents(snapshot.absentStudents);
      setTodayCallLogs(snapshot.callLogs);
    },
    []
  );

  const handleQuickCallAbsentee = useCallback(
    (student: StudentAttendanceRecord) => {
      const updated = recordAbsenteeCall({
        date: localDateKey(),
        grade: attGrade,
        branch: attBranch,
        studentId: student.id,
        studentName: student.name,
        phone: student.mobile,
        calledBy: displayName,
        outcome: 'যোগাযোগ হয়েছে',
      });
      setTodayCallLogs(updated);
    },
    [attGrade, attBranch, displayName]
  );

  const isClassTeacher = isAdmin || myClassTeachers.length > 0;
  const todayRoutineDay = useMemo<RoutineSlot['day']>(() => {
    return routineService.getDayFromDate(localDateKey()) || 'Sunday';
  }, []);

  const myTeacherMatchIds = useMemo(() => {
    const raw = [
      ...teacherRBACService.resolveTeacherIdentifiers(teacherIdentifier),
      teacherProfile?.id || '',
      teacherProfile?.name || '',
      teacherProfile?.phone || '',
      session.teacherName || '',
    ];
    return Array.from(new Set(raw.map((s) => s.toLowerCase().trim()).filter(Boolean)));
  }, [teacherIdentifier, teacherProfile, session.teacherName]);

  const myAllWeeklyRoutines = useMemo(() => {
    return routines.filter((r) => {
      if (isAdmin) return true;
      const rName = (r.teacherName || '').toLowerCase().trim();
      const rId = (r.teacherId || '').toLowerCase().trim();
      return myTeacherMatchIds.some(
        (id) => (rId && rId === id) || (rName && (rName === id || rName.includes(id) || id.includes(rName)))
      );
    });
  }, [routines, isAdmin, myTeacherMatchIds]);

  const myTodayRoutines = useMemo(() => {
    return myAllWeeklyRoutines
      .filter((r) => r.day === todayRoutineDay)
      .sort((a, b) => a.periodNo - b.periodNo);
  }, [myAllWeeklyRoutines, todayRoutineDay]);

  const myTodayProxyRoutines = useMemo(() => {
    return todaySubstitutions
      .filter((sub) => {
        if (isAdmin) return true;
        const pName = (sub.substituteTeacherName || '').toLowerCase().trim();
        const pId = (sub.substituteTeacherId || '').toLowerCase().trim();
        return myTeacherMatchIds.some(
          (id) => (pId && pId === id) || (pName && (pName === id || pName.includes(id) || id.includes(pName)))
        );
      })
      .sort((a, b) => a.periodNo - b.periodNo);
  }, [todaySubstitutions, isAdmin, myTeacherMatchIds]);

  const latestNotice = useMemo(() => {
    if (notices.length === 0) return null;
    return [...notices].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
    })[0];
  }, [notices]);

  const greeting = useMemo(() => getGreetingBn(), []);
  const todayBn = useMemo(() => formatTodayBn(), []);

  const handleSelectAssignedPair = (assignment: SubjectAssignment) => {
    setMarkGrade(assignment.classId);
    setMarkSubject(assignment.subjectId);
    if (assignment.classId === '9th' || assignment.classId === '10th') {
      setMarkGroup('science');
      setMarkBranch('Science');
    } else {
      setMarkBranch('A');
    }
    onTabChange('marks');
  };

  return (
    <div className="space-y-3.5">
      {/* Must-Change Temporary Password Reminder Banner for Teachers */}
      {!isAdmin && session.mustChangePassword && (
        <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800 flex items-center justify-between gap-2.5 shadow-2xs">
          <div className="min-w-0">
            <p className="text-[11.5px] font-black text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
              <span>অস্থায়ী পাসওয়ার্ড পরিবর্তন করুন</span>
            </p>
            <p className="text-[10.5px] font-semibold text-amber-800 dark:text-amber-300/90 mt-0.5">
              নিরাপত্তার জন্য আপনার নিজস্ব গোপন পাসওয়ার্ড সেট করে নিন।
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setToolSubTab('notices');
              onTabChange('more');
            }}
            className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[10.5px] font-black shrink-0 cursor-pointer transition"
          >
            সেট করুন
          </button>
        </div>
      )}

      {/* Compact Context Sub-Header on Sub-Tabs */}
      {activeTab !== 'home' && (
        <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-2xl px-3 py-2.5 border border-slate-200/90 dark:border-slate-800 shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onTabChange('home')}
              className="w-8 h-8 rounded-xl bg-[#F4F7F6] dark:bg-slate-800 hover:bg-emerald-50 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 transition cursor-pointer"
              aria-label="ড্যাশবোর্ডে ফিরুন"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="text-xs font-black text-slate-900 dark:text-white truncate">
                {activeTab === 'marks'
                  ? 'বরাদ্দকৃত বিষয়ের নম্বর এন্ট্রি'
                  : activeTab === 'attendance'
                  ? 'দৈনিক হাজিরা ও অনুপস্থিত কল'
                  : activeTab === 'leave'
                  ? 'শিক্ষক ছুটির আবেদন'
                  : 'রুটিন, হোমওয়ার্ক ও নোটিশ'}
              </h2>
              <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                {displayName} • {displayDesignation}
              </p>
            </div>
          </div>

          {activeTab === 'marks' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 text-[10px] font-black shrink-0">
              <ShieldCheck className="w-3 h-3" />
              <span>{isAdmin ? 'অ্যাডমিন' : 'বরাদ্দ বিষয়'}</span>
            </span>
          )}
          {activeTab === 'attendance' && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[10px] font-black shrink-0 ${
                isClassTeacher
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800'
              }`}
            >
              {isClassTeacher ? <Crown className="w-3 h-3 text-[#F4B400]" /> : <Lock className="w-3 h-3" />}
              <span>{isAdmin ? 'অ্যাডমিন' : isClassTeacher ? 'শ্রেণি শিক্ষক' : 'সংরক্ষিত'}</span>
            </span>
          )}
        </div>
      )}

      {/* TAB 1: FIGMA TEACHER HOME DASHBOARD */}
      {activeTab === 'home' && (
        <TeacherDashboardHome
          isAdmin={isAdmin}
          isClassTeacher={isClassTeacher}
          displayName={displayName}
          displayDesignation={displayDesignation}
          greeting={greeting}
          todayBn={todayBn}
          activeExamName={activeExamName}
          teacherProfile={teacherProfile}
          myAssignedSubjects={myAssignedSubjects}
          subjectProgressList={subjectProgressList}
          myClassTeachers={myClassTeachers}
          attStats={attStats}
          todayAbsentStudents={todayAbsentStudents}
          todayCallLogs={todayCallLogs}
          myLeaves={myLeaves}
          myTodayRoutines={myTodayRoutines}
          myTodayProxyRoutines={myTodayProxyRoutines}
          totalWeeklyPeriods={myAllWeeklyRoutines.length}
          latestNotice={latestNotice}
          markDirty={markDirty}
          onSelectAssignedSubject={handleSelectAssignedPair}
          onOpenMarksTab={() => onTabChange('marks')}
          onOpenAttendanceTab={(focusCalls = false) => {
            setAttFocusCallDesk(focusCalls);
            onTabChange('attendance');
          }}
          onSelectClassTeacherClass={(grade, branch, focusCalls = false) => {
            setAttGrade(grade);
            setAttBranch(branch);
            setAttFocusCallDesk(focusCalls);
            onTabChange('attendance');
          }}
          onQuickCallAbsentee={handleQuickCallAbsentee}
          onOpenLeaveTab={() => onTabChange('leave')}
          onOpenMoreTab={(sub) => {
            setToolSubTab(sub);
            onTabChange('more');
          }}
        />
      )}

      {/* TAB 2: STRICT RBAC RAPID MARKS ENTRY */}
      {activeTab === 'marks' && (
        <RapidMarksEntryPanel
          session={session}
          isAdmin={isAdmin}
          teacherIdentifier={teacherIdentifier}
          myAssignedSubjects={myAssignedSubjects}
          isClassTeacher={isClassTeacher}
          markGrade={markGrade}
          setMarkGrade={setMarkGrade}
          markBranch={markBranch}
          setMarkBranch={setMarkBranch}
          markGroup={markGroup}
          setMarkGroup={setMarkGroup}
          markSubject={markSubject}
          setMarkSubject={setMarkSubject}
          onGoToAttendance={() => {
            setAttFocusCallDesk(false);
            onTabChange('attendance');
          }}
          onDirtyChange={handleDirtyChange}
          onMarksSaved={handleMarksSaved}
        />
      )}

      {/* TAB 3: CLASS TEACHER ATTENDANCE + ABSENTEE CALL DESK */}
      {activeTab === 'attendance' && (
        <AutoSaveAttendancePanel
          session={session}
          isAdmin={isAdmin}
          teacherIdentifier={teacherIdentifier}
          myClassTeachers={myClassTeachers}
          attGrade={attGrade}
          setAttGrade={setAttGrade}
          attBranch={attBranch}
          setAttBranch={setAttBranch}
          initialFocusCallDesk={attFocusCallDesk}
          onGoToMarks={() => onTabChange('marks')}
          onStatsChange={setAttStats}
          onAbsentSnapshotChange={handleAbsentSnapshotChange}
        />
      )}

      {/* TAB 4: DEDICATED FIRST-CLASS TEACHER LEAVE HUB */}
      {activeTab === 'leave' && (
        <TeacherLeaveHub
          session={session}
          isAdmin={isAdmin}
          teacherProfile={teacherProfile}
          teacherIdentifier={teacherIdentifier}
          onLeavesChanged={(list) => {
            setMyLeaves(list);
            onPendingLeavesChange?.(list.filter((l) => l.status === 'pending').length);
          }}
        />
      )}

      {/* TAB 5: MORE TOOLS (ROUTINE, HOMEWORK, NOTICES, PASSWORD) */}
      {activeTab === 'more' && (
        <TeacherToolsPanel
          session={session}
          isAdmin={isAdmin}
          teacherProfile={teacherProfile}
          teacherIdentifier={teacherIdentifier}
          myAssignedSubjects={myAssignedSubjects}
          routines={routines}
          todaySubstitutions={todaySubstitutions}
          notices={notices}
          initialSubTab={toolSubTab}
          onDataChanged={onDataChanged}
        />
      )}
    </div>
  );
}

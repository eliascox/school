'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  CheckCircle2,
  Search,
  BookOpen,
  Printer,
  Save,
  X,
  AlertCircle,
  UserX,
  ArrowRight,
  UserCheck
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { studentService } from '@/services/studentService';
import { examService } from '@/services/examService';
import { teacherAuthService, UserSession } from '@/services/teacherAuthService';
import { teacherRBACService, SubjectAssignment } from '@/services/teacherRBACService';
import { auditTrailService } from '@/services/auditTrailService';
import { syncQueueService } from '@/services/syncQueueService';
import { settingsService } from '@/services/settingsService';
import { showToast } from '@/components/ui/ToastProvider';
import {
  getStudentReligion,
  getSubjectReligion,
  getReligionSubjectCode,
  getReligionSubjectDisplayName,
  filterStudentsBySubjectReligion,
  isReligionSubject,
  MUSLIM_RELIGION_SUBJECT_NAME,
  HINDU_RELIGION_SUBJECT_NAME,
  ReligionType,
} from '@/lib/religionUtils';
import { getAllSubjectAliases } from '@/lib/markStorageUtils';
import {
  type MarkSpecialStatus,
  formatMarkInputDisplay,
  formatTotalWithSpecialStatus,
  normalizeMarkSpecialStatus,
  parseMarkCellInput,
  summarizeSubjectComponentStatuses,
} from '@/lib/markStatusUtils';
import {
  candidateMarkKeys,
  canonicalMarkKeysForSubject,
  enqueueGroupForGrade,
  isStaleGroupMarkKey,
  mergeMarkRows,
  resolveUnifiedExamOptions,
  STANDARD_BENGALI_EXAM_TITLES,
  stampMarkKeysSaved,
  writeCanonicalSubjectMarksToStorage,
} from '@/lib/markSyncUtils';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import {
  getSyncedExamSetup,
  useAcademicSetupSync,
} from '@/lib/academicSetupSync';

interface StudentMarkRow {
  id: string;
  roll: string;
  name: string;
  religion: ReligionType;
  written: number; // CQ
  mcq: number;     // MCQ
  practical: number; // Practical / CA
  total: number;
  writtenStatus?: MarkSpecialStatus;
  mcqStatus?: MarkSpecialStatus;
  practicalStatus?: MarkSpecialStatus;
  totalStatus?: MarkSpecialStatus;
}

// Helper to load dynamic subjects directly from Curriculum & Academic Control Panel
const getDynamicConfiguredSubjects = (grade: string, group: string) => {
  return getActiveCurriculumSubjects(grade, group);
};

// Dynamic Marks Config Helper reading directly from configured class subject properties
// ✅ ধর্ম সংক্রান্ত সকল লজিক এখন কেন্দ্রীয় religionUtils থেকে আসে
// checkIsHinduStudent → isHinduStudent (from @/lib/religionUtils)
// getStudentReligion, getSubjectReligion, filterStudentsBySubjectReligion
const getSubjectMarksConfig = (subjectName: string, classSubjectsList: any[] = []) => {
  const found =
    classSubjectsList.find(s => s.name === subjectName || s.code === subjectName) ||
    (isReligionSubject(subjectName)
      ? classSubjectsList.find(s => isReligionSubject(`${s.code} ${s.name}`))
      : undefined);
  if (found) {
    const mcqMax = Number(found.mcq) || 0;
    const practicalMax = (Number(found.practical) || 0) + (Number(found.ca) || 0);
    const hasMcq = mcqMax > 0;
    const hasPractical = practicalMax > 0;
    const rawWritten =
      found.cq !== undefined && found.cq !== null
        ? Number(found.cq) || 0
        : Math.max(0, (Number(found.fullMarks) || 100) - mcqMax - practicalMax);
    const hasWritten = rawWritten > 0 || (!hasMcq && !hasPractical);
    const writtenMax = hasWritten ? (rawWritten > 0 ? rawWritten : Number(found.fullMarks) || 100) : 0;
    return {
      hasWritten,
      writtenMax,
      hasMcq,
      mcqMax,
      hasPractical,
      practicalMax,
    };
  }

  // Fallback defaults if not found in list
  if (subjectName.includes('বাংলা ১ম')) return { hasWritten: true, hasMcq: true, mcqMax: 30, hasPractical: false, practicalMax: 0, writtenMax: 70 };
  if (subjectName.includes('বাংলা ২য়')) return { hasWritten: true, hasMcq: true, mcqMax: 30, hasPractical: false, practicalMax: 0, writtenMax: 70 };
  if (subjectName.includes('ইংরেজি ১ম')) return { hasWritten: true, hasMcq: false, mcqMax: 0, hasPractical: false, practicalMax: 0, writtenMax: 100 };
  if (subjectName.includes('ইংরেজি ২য়')) return { hasWritten: true, hasMcq: false, mcqMax: 0, hasPractical: false, practicalMax: 0, writtenMax: 50 };
  if (subjectName.includes('ডিজিটাল') || subjectName.includes('ICT')) return { hasWritten: true, hasMcq: false, mcqMax: 0, hasPractical: true, practicalMax: 25, writtenMax: 25 };
  
  if (subjectName.includes('পদার্থ') || subjectName.includes('রসায়ন') || subjectName.includes('জীববিজ্ঞান') || subjectName.includes('উচ্চতর')) {
    return { hasWritten: true, hasMcq: true, mcqMax: 25, hasPractical: true, practicalMax: 25, writtenMax: 50 };
  }

  return { hasWritten: true, hasMcq: true, mcqMax: 30, hasPractical: false, practicalMax: 0, writtenMax: 70 };
};

export default function ProfessionalMarkEntryPage() {
  const [mounted, setMounted] = useState(false);
  const [selectedGrade, setSelectedGrade] = useState('6th');
  const {
    examOptions,
    defaultActiveExam,
    sectionsForGrade,
    sectionValuesForGrade,
    groupsForGrade,
  } = useAcademicSetupSync(selectedGrade);
  const [selectedExam, setSelectedExam] = useState(() => getSyncedExamSetup().defaultActiveExam);
  const [selectedBranch, setSelectedBranch] = useState('A');
  const [selectedGroup, setSelectedGroup] = useState<'science' | 'humanities' | 'commerce'>('science');
  const [selectedSubject, setSelectedSubject] = useState('বাংলা ১ম পত্র');
  const userPickedExamRef = useRef(false);
  
  const [marks, setMarks] = useState<StudentMarkRow[]>([]);
  const [workspaceTick, setWorkspaceTick] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [printMarksheetModal, setPrintMarksheetModal] = useState(false);
  const [cloudSaveState, setCloudSaveState] = useState<'ok' | 'saving' | 'error'>('ok');
  const [needsCloudLogin, setNeedsCloudLogin] = useState(false);

  // Teacher RBAC Session State
  const [session, setSession] = useState<UserSession | null>(null);

  const router = useRouter();
  useEffect(() => {
    setMounted(true);
    const activeSession = teacherAuthService.getSession();
    if (!activeSession) {
      router.replace('/login');
      return;
    }
    setSession(activeSession);

    let urlExamParam: string | null = null;
    if (typeof window !== 'undefined') {
      try {
        const savedSel = JSON.parse(localStorage.getItem('sms_mark_entry_selection') || 'null');
        if (savedSel) {
          if (savedSel.grade) setSelectedGrade(savedSel.grade);
          if (savedSel.branch) setSelectedBranch(savedSel.branch);
          if (savedSel.group && ['science', 'humanities', 'commerce'].includes(savedSel.group)) {
            setSelectedGroup(savedSel.group);
          }
          if (savedSel.subject) setSelectedSubject(savedSel.subject);
        }
      } catch {}
      const urlParams = new URLSearchParams(window.location.search);
      const exParam = urlParams.get('exam');
      const g = urlParams.get('grade');
      const b = urlParams.get('branch');
      const s = urlParams.get('subject');
      if (exParam) {
        urlExamParam = decodeURIComponent(exParam).trim();
      }
      if (g) setSelectedGrade(g);
      if (b) setSelectedBranch(b);
      if (s) setSelectedSubject(decodeURIComponent(s));
    }

    const syncExamSelection = () => {
      const snap = getSyncedExamSetup();
      if (urlExamParam && snap.examOptions.includes(urlExamParam)) {
        userPickedExamRef.current = true;
        setSelectedExam(urlExamParam);
        return;
      }
      setSelectedExam((prev) => {
        if (userPickedExamRef.current && snap.examOptions.includes(prev)) {
          return prev;
        }
        return snap.defaultActiveExam;
      });
    };
    syncExamSelection();

    const onWorkspaceUpdate = () => {
      syncExamSelection();
      setWorkspaceTick((t) => t + 1);
    };
    window.addEventListener('sms_exam_setup_changed', syncExamSelection);
    window.addEventListener('sms_workspace_synced', onWorkspaceUpdate);
    window.addEventListener('storage', onWorkspaceUpdate);
    return () => {
      window.removeEventListener('sms_exam_setup_changed', syncExamSelection);
      window.removeEventListener('sms_workspace_synced', onWorkspaceUpdate);
      window.removeEventListener('storage', onWorkspaceUpdate);
    };
  }, [router]);

  // Dynamically compute subjects configured for this grade and group from Academic Control Panel (/dashboard/academic)
  const isClass9or10 = selectedGrade === '9th' || selectedGrade === '10th';

  const handleGroupBranchChange = (val: string) => {
    if (isClass9or10) {
      if (val === 'science' || val === 'Science' || val === 'বিজ্ঞান') {
        setSelectedGroup('science');
        setSelectedBranch('Science');
      } else if (val === 'humanities' || val === 'Humanities' || val === 'মানবিক') {
        setSelectedGroup('humanities');
        setSelectedBranch('Humanities');
      } else if (val === 'commerce' || val === 'Commerce' || val === 'ব্যবসায় শিক্ষা') {
        setSelectedGroup('commerce');
        setSelectedBranch('Commerce');
      }
    } else {
      setSelectedBranch(val);
    }
  };

  useEffect(() => {
    if (!examOptions.includes(selectedExam)) {
      setSelectedExam(defaultActiveExam);
    }
  }, [examOptions, selectedExam, defaultActiveExam]);

  useEffect(() => {
    if (selectedGrade === '9th' || selectedGrade === '10th') {
      const validGroupCodes = groupsForGrade.map((g) => g.code);
      if (!validGroupCodes.includes(selectedGroup)) {
        const firstGroup = groupsForGrade[0];
        if (firstGroup) {
          setSelectedGroup(firstGroup.code);
          setSelectedBranch(firstGroup.branch);
        }
      } else if (!['Science', 'Humanities', 'Commerce'].includes(selectedBranch)) {
        const matched = groupsForGrade.find((g) => g.code === selectedGroup) || groupsForGrade[0];
        if (matched) setSelectedBranch(matched.branch);
      }
    } else if (sectionValuesForGrade.length > 0 && !sectionValuesForGrade.includes(selectedBranch)) {
      setSelectedBranch(sectionValuesForGrade[0]);
    }
  }, [selectedGrade, selectedBranch, selectedGroup, sectionValuesForGrade, groupsForGrade]);

  useEffect(() => {
    if (!mounted) return;
    try {
      localStorage.setItem('sms_mark_entry_selection', JSON.stringify({
        exam: selectedExam, grade: selectedGrade, branch: selectedBranch,
        group: enqueueGroupForGrade(selectedGrade, selectedGroup), subject: selectedSubject,
      }));
    } catch {}
  }, [mounted, selectedExam, selectedGrade, selectedBranch, selectedGroup, selectedSubject]);

  const configuredSubjectsList = useMemo(
    () => getDynamicConfiguredSubjects(selectedGrade, selectedGroup),
    [selectedGrade, selectedGroup],
  );
  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCloudKeysRef = useRef<Set<string>>(new Set());

  // ─── RBAC: শিক্ষক লগইন হলে শুধু assigned বিষয় দেখাবে ───
  const isAdminRole = session?.role === 'admin' || session?.role === 'super_admin';
  const isTeacherRole = session?.role === 'teacher';
  const teacherIdentifier = session?.teacherId || session?.teacherName || '';

  // শিক্ষকের এই শ্রেণিতে assigned বিষয়গুলো
  const myAssignedSubjectsForGrade = useMemo(() => {
    if (!isTeacherRole || !teacherIdentifier) return [];
    return teacherRBACService.getTeacherAssignedSubjects(teacherIdentifier, selectedGrade);
  }, [isTeacherRole, teacherIdentifier, selectedGrade]);

  // শিক্ষকের পুরো স্কুলে যেকোনো শ্রেণিতে assigned বিষয়গুলো
  const myAllAssignedSubjects = useMemo(() => {
    if (!isTeacherRole || !teacherIdentifier) return [];
    return teacherRBACService.getTeacherAssignedSubjects(teacherIdentifier);
  }, [isTeacherRole, teacherIdentifier]);

  // শিক্ষকের শ্রেণি শিক্ষক অ্যাসাইনমেন্ট
  const myClassTeacherAssignments = useMemo(() => {
    if (!isTeacherRole || !teacherIdentifier) return [];
    return teacherRBACService.getTeacherClassTeacherAssignments(teacherIdentifier);
  }, [isTeacherRole, teacherIdentifier]);

  const isClassTeacherOnly = isTeacherRole && myAllAssignedSubjects.length === 0 && myClassTeacherAssignments.length > 0;

  // Admin → সব বিষয়; Teacher → শুধু এই শ্রেণিতে assigned বিষয়
  const availableSubjects = useMemo(() => {
    const subjectPool = new Set<string>();

    configuredSubjectsList.forEach(sub => {
      if (sub.name.includes('ধর্ম') || sub.code === 'REL-111' || sub.code.startsWith('REL-') || ['111', '112', '113', '114'].includes(String(sub.code))) {
        // Expand religion so teachers select the exact faith subject (Islam 111 / Hindu 112)
        subjectPool.add(MUSLIM_RELIGION_SUBJECT_NAME);
        subjectPool.add(HINDU_RELIGION_SUBJECT_NAME);
        if (sub.name !== 'ধর্ম ও নৈতিক শিক্ষা' && sub.name !== 'ইসলাম ও নৈতিক শিক্ষা' && sub.name !== 'হিন্দুধর্ম ও নৈতিক শিক্ষা') {
          subjectPool.add(sub.name);
        }
      } else {
        subjectPool.add(sub.name);
      }
    });

    if (isTeacherRole) {
      myAssignedSubjectsForGrade.forEach(a => {
        if (a.subjectId) subjectPool.add(a.subjectId);
      });
    }

    const allCandidateSubjects = Array.from(subjectPool);

    if (isAdminRole) return allCandidateSubjects;
    if (!isTeacherRole) return [];

    return allCandidateSubjects.filter(name =>
      teacherRBACService.validateSubjectOwnership(teacherIdentifier, selectedGrade, name)
    );
  }, [isAdminRole, isTeacherRole, teacherIdentifier, selectedGrade, configuredSubjectsList, myAssignedSubjectsForGrade]);

  // শিক্ষক যদি অন্য শ্রেণিতে assigned থাকেন, কিন্তু বর্তমান নির্বাচিত শ্রেণিতে কোনো বিষয় না থাকে
  const hasNoSubjectsInSelectedGrade = isTeacherRole && myAllAssignedSubjects.length > 0 && availableSubjects.length === 0;

  // শিক্ষকের প্রথম অ্যাসাইন করা শ্রেণিতে অটো-সুইচ
  useEffect(() => {
    if (isTeacherRole && myAllAssignedSubjects.length > 0 && myAssignedSubjectsForGrade.length === 0) {
      const firstValid = myAllAssignedSubjects[0];
      if (firstValid?.classId) {
        setSelectedGrade(firstValid.classId);
      }
    }
  }, [isTeacherRole, myAllAssignedSubjects, myAssignedSubjectsForGrade.length]);

  useEffect(() => {
    if (!mounted) return;

    // Reset subject if current selectedSubject is not present in current filtered list
    if (availableSubjects.length > 0 && !availableSubjects.includes(selectedSubject)) {
      setSelectedSubject(availableSubjects[0]);
    }

    const config = getSubjectMarksConfig(selectedSubject, configuredSubjectsList);

    // 1. Load students from Central studentService (no hardcoded/demo fallback)
    const isClass9or10Local = selectedGrade === '9th' || selectedGrade === '10th';
    const targetGroupBn = isClass9or10Local ? (selectedGroup === 'science' ? 'বিজ্ঞান' : selectedGroup === 'humanities' ? 'মানবিক' : 'ব্যবসায় শিক্ষা') : 'সাধারণ';

    let rawStudents = studentService.getStudentsByFilter(selectedGrade, selectedBranch, targetGroupBn);

    // ✅ ধর্মীয় বিষয় ফিল্টার: কেন্দ্রীয় religionUtils ব্যবহার করে
    // ইসলাম বিষয় → শুধু মুসলিম শিক্ষার্থী
    // হিন্দু বিষয় → শুধু হিন্দু শিক্ষার্থী
    // অন্যান্য বিষয় → সকল শিক্ষার্থী
    rawStudents = filterStudentsBySubjectReligion(rawStudents, selectedSubject);

    const directoryList: StudentMarkRow[] = rawStudents.map(s => ({
      id: s.id,
      roll: s.roll,
      name: s.name,
      religion: getStudentReligion(s),
      written: 0,
      mcq: 0,
      practical: 0,
      total: 0
    }));

    // 2. Load saved marks from LocalStorage and merge with directory student list
    const aliases = getAllSubjectAliases(selectedSubject);
    const subjectFaith = getSubjectReligion(selectedSubject);
    const matchingCfg = configuredSubjectsList.find(
      (s) => s.name === selectedSubject || s.code === selectedSubject,
    );
    const resolvedSubCode = subjectFaith
      ? getReligionSubjectCode(subjectFaith)
      : matchingCfg?.code || selectedSubject;
    const resolvedSubName = subjectFaith
      ? getReligionSubjectDisplayName(subjectFaith)
      : matchingCfg?.name || selectedSubject;
    const candidateIdents = Array.from(
      new Set([
        selectedSubject,
        resolvedSubCode,
        resolvedSubName,
        ...aliases.names,
        ...aliases.codes,
      ]),
    ).filter(Boolean);

    // Merge every candidate key (real সাধারণ/'' keys first); per student
    // the higher non-zero marks win, so a stale science-group snapshot
    // can never shadow real marks for classes 6-8.
    const allCandidateKeys = candidateMarkKeys(
      selectedExam, selectedGrade, selectedBranch, selectedGroup, candidateIdents,
    );
    const candidateLists: StudentMarkRow[][] = [];
    const staleKeysFound: string[] = [];
    for (const k of allCandidateKeys) {
      const saved = localStorage.getItem(k);
      if (!saved) continue;
      try {
        const parsedSaved: StudentMarkRow[] = JSON.parse(saved);
        if (Array.isArray(parsedSaved) && parsedSaved.length > 0) {
          candidateLists.push(parsedSaved);
          if (isStaleGroupMarkKey(k, selectedGrade)) staleKeysFound.push(k);
        }
      } catch (e) {
        console.error(e);
      }
    }
    const savedMap = mergeMarkRows(candidateLists);

    // One-time cleanup: merged marks now live under the canonical save keys;
    // remove stale science/humanities/commerce keys (local + cloud).
    if (staleKeysFound.length > 0 && savedMap.size > 0) {
      const mergedRows = Array.from(
        new Map(Array.from(savedMap.values()).map((r) => [String(r.id || r.roll), r])).values(),
      );
      const realKeys = canonicalMarkKeysForSubject({
        exam: selectedExam,
        grade: selectedGrade,
        branch: selectedBranch,
        selectedGroup,
        subjectCode: resolvedSubCode,
        subjectName: resolvedSubName,
      });
      const json = JSON.stringify(mergedRows);
      writeCanonicalSubjectMarksToStorage({
        canonicalKeys: realKeys,
        allCandidateKeysForSubject: allCandidateKeys,
        jsonValue: json,
      });
      staleKeysFound.forEach((k) => { try { localStorage.removeItem(k); } catch {} });
      import('@/services/firebaseSyncService').then(({ firebaseSyncService }) => {
        void firebaseSyncService.syncMarksKeysToCloud(realKeys);
        void firebaseSyncService.deleteMarkKeysFromCloud(staleKeysFound);
      }).catch(() => {});
    }

    // Recalculate marks and totals cleanly according to current subject's config (preserving 'A' and 'M')
    const normalized = directoryList.map(st => {
      const savedSt = (savedMap.get(st.roll) || savedMap.get(st.id)) as (StudentMarkRow & Record<string, unknown>) | undefined;
      const savedTotalStatus = normalizeMarkSpecialStatus(
        savedSt?.totalStatus ?? (typeof savedSt?.total === 'string' ? savedSt.total : null),
      );
      const rawWrittenStatus = config.hasWritten
        ? normalizeMarkSpecialStatus(
            savedSt?.writtenStatus ??
              savedSt?.cqStatus ??
              (typeof savedSt?.written === 'string' ? savedSt.written : null),
          )
        : null;
      const rawMcqStatus = config.hasMcq
        ? normalizeMarkSpecialStatus(
            savedSt?.mcqStatus ?? (typeof savedSt?.mcq === 'string' ? savedSt.mcq : null),
          )
        : null;
      const rawPracticalStatus = config.hasPractical
        ? normalizeMarkSpecialStatus(
            savedSt?.practicalStatus ??
              (typeof savedSt?.practical === 'string' ? savedSt.practical : null),
          )
        : null;

      const rawWritten = savedSt ? Number(savedSt.written) || 0 : st.written;
      const rawMcq = savedSt ? Number(savedSt.mcq) || 0 : st.mcq;
      const rawPractical = savedSt ? Number(savedSt.practical) || 0 : st.practical;
      const allNumericZero = rawWritten === 0 && rawMcq === 0 && rawPractical === 0;

      const writtenStatus =
        rawWrittenStatus || (config.hasWritten && allNumericZero ? savedTotalStatus : null);
      const mcqStatus =
        rawMcqStatus || (config.hasMcq && allNumericZero ? savedTotalStatus : null);
      const practicalStatus =
        rawPracticalStatus || (config.hasPractical && allNumericZero ? savedTotalStatus : null);

      const written =
        !config.hasWritten || writtenStatus
          ? 0
          : Math.min(config.writtenMax, Math.max(0, rawWritten));
      const mcq =
        !config.hasMcq || mcqStatus ? 0 : Math.min(config.mcqMax, Math.max(0, rawMcq));
      const practical =
        !config.hasPractical || practicalStatus
          ? 0
          : Math.min(config.practicalMax, Math.max(0, rawPractical));
      const total = written + mcq + practical;

      const summary = summarizeSubjectComponentStatuses(
        [
          { enabled: config.hasWritten, status: writtenStatus, numeric: written },
          { enabled: config.hasMcq, status: mcqStatus, numeric: mcq },
          { enabled: config.hasPractical, status: practicalStatus, numeric: practical },
        ],
        savedTotalStatus,
      );

      return {
        ...st,
        written,
        mcq,
        practical,
        total,
        ...(writtenStatus ? { writtenStatus } : {}),
        ...(mcqStatus ? { mcqStatus } : {}),
        ...(practicalStatus ? { practicalStatus } : {}),
        ...(summary.totalStatus ? { totalStatus: summary.totalStatus } : {}),
      };
    });

    setMarks(normalized);
  }, [mounted, selectedExam, selectedGrade, selectedBranch, selectedGroup, selectedSubject, availableSubjects, configuredSubjectsList, workspaceTick]);

  const flushPendingMarksToCloud = useCallback(
    async (extraKeys: string[] = [], showSuccessToast: boolean = false): Promise<boolean> => {
      if (cloudSyncTimerRef.current) {
        clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
      }
      extraKeys.forEach((k) => pendingCloudKeysRef.current.add(k));
      const batch = Array.from(pendingCloudKeysRef.current);
      pendingCloudKeysRef.current.clear();
      if (batch.length === 0) return true;

      stampMarkKeysSaved(batch);
      setCloudSaveState('saving');
      try {
        const { firebaseSyncService } = await import('@/services/firebaseSyncService');
        const res = await firebaseSyncService.syncMarksKeysToCloudDetailed(batch);
        setCloudSaveState(res.ok ? 'ok' : 'error');
        setNeedsCloudLogin(!res.ok && res.reason === 'login');
        if (res.ok) {
          if (showSuccessToast) {
            showToast('নম্বর সফলভাবে Firebase ক্লাউডে সংরক্ষিত হয়েছে!', 'success');
          }
          return true;
        }
        const reasonBn =
          res.reason === 'offline'
            ? 'ইন্টারনেট সংযোগ নেই (offline)'
            : res.reason === 'login'
              ? 'ক্লাউড সেশন বিচ্ছিন্ন — আবার লগইন করুন'
              : res.reason === 'permission'
                ? 'ক্লাউডে লেখার অনুমতি মেলেনি'
                : res.reason === 'timeout'
                  ? 'ক্লাউডে পাঠাতে সময় বেশি লেগেছে'
                  : `সংযোগ সমস্যা${res.code ? ` (${res.code})` : ''}`;
        showToast(
          `নম্বর এই ডিভাইসে সেভ হয়েছে, কিন্তু ক্লাউডে পাঠানো যায়নি। কারণ: ${reasonBn}।`,
          'error'
        );
        return false;
      } catch {
        setCloudSaveState('error');
        showToast('নম্বর এই ডিভাইসে সেভ হয়েছে, কিন্তু ক্লাউডে পাঠানো যায়নি।', 'error');
        return false;
      }
    },
    []
  );

  // Flush pending typing edits immediately on tab hide / navigation / unmount
  useEffect(() => {
    const flushIfPending = () => {
      if (pendingCloudKeysRef.current.size > 0) {
        void flushPendingMarksToCloud();
      }
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') flushIfPending();
    };
    window.addEventListener('pagehide', flushIfPending);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('pagehide', flushIfPending);
      document.removeEventListener('visibilitychange', onVisChange);
      flushIfPending();
    };
  }, [flushPendingMarksToCloud]);

  const handleManualCloudSave = async () => {
    if (!session) {
      showToast('অনুগ্রহ করে আগে লগইন করুন।', 'error');
      return;
    }
    if (
      isTeacherRole &&
      !teacherRBACService.validateSubjectOwnership(teacherIdentifier, selectedGrade, selectedSubject)
    ) {
      showToast('আপনার এই শ্রেণিতে এই বিষয়ের নম্বর পরিবর্তন করার অনুমতি নেই!', 'error');
      return;
    }
    const subjectFaith = getSubjectReligion(selectedSubject);
    const currSubObj = configuredSubjectsList.find(
      (s) => s.name === selectedSubject || s.code === selectedSubject
    );
    const subCode = subjectFaith
      ? getReligionSubjectCode(subjectFaith)
      : currSubObj?.code || selectedSubject;
    const subName = subjectFaith
      ? getReligionSubjectDisplayName(subjectFaith)
      : currSubObj?.name || selectedSubject;
    const canonicalKeys = canonicalMarkKeysForSubject({
      exam: selectedExam,
      grade: selectedGrade,
      branch: selectedBranch,
      selectedGroup,
      subjectCode: subCode,
      subjectName: subName,
      fallbackIdent: selectedSubject,
    });
    const aliases = getAllSubjectAliases(selectedSubject);
    const allCandidateKeys = candidateMarkKeys(
      selectedExam,
      selectedGrade,
      selectedBranch,
      selectedGroup,
      [selectedSubject, subCode, subName, ...aliases.names, ...aliases.codes]
    );
    const { writtenKeys } = writeCanonicalSubjectMarksToStorage({
      canonicalKeys,
      allCandidateKeysForSubject: allCandidateKeys,
      jsonValue: JSON.stringify(marks),
    });
    const markEntityId = `${selectedExam}-${selectedGrade}-${selectedBranch}-${selectedSubject}`;
    syncQueueService
      .enqueue('exam_mark', markEntityId, 'UPDATE', {
        examId: selectedExam,
        grade: selectedGrade,
        branch: selectedBranch,
        group: enqueueGroupForGrade(selectedGrade, selectedGroup),
        subject: selectedSubject,
        subjectCode: subCode,
        marksCount: marks.length,
        marks,
      })
      .catch(() => {});
    await flushPendingMarksToCloud(writtenKeys, true);
  };

  // Instant Change Handler & Auto Save (supports numeric 0..max, 'A' = Absent, 'M' = Missing Script)
  const handleMarkChange = (id: string, field: 'written' | 'mcq' | 'practical', rawInput: string) => {
    // RBAC: Require authenticated session and verify teacher owns this subject
    if (!session) {
      showToast('অনুগ্রহ করে আগে লগইন করুন।', 'error');
      return;
    }
    if (isTeacherRole && !teacherRBACService.validateSubjectOwnership(teacherIdentifier, selectedGrade, selectedSubject)) {
      showToast('আপনার এই শ্রেণিতে এই বিষয়ের নম্বর পরিবর্তন করার অনুমতি নেই!', 'error');
      return;
    }

    const config = getSubjectMarksConfig(selectedSubject, configuredSubjectsList);
    const maxForField =
      field === 'written'
        ? config.writtenMax
        : field === 'mcq'
          ? config.mcqMax
          : config.practicalMax;

    const updated = marks.map(st => {
      if (st.id === id) {
        const prevStatus =
          field === 'written'
            ? st.writtenStatus
            : field === 'mcq'
              ? st.mcqStatus
              : st.practicalStatus;
        const parsed = parseMarkCellInput(rawInput, maxForField, prevStatus);

        const nextWrittenStatus = config.hasWritten
          ? field === 'written'
            ? parsed.status
            : st.writtenStatus || null
          : null;
        const nextMcqStatus = config.hasMcq
          ? field === 'mcq'
            ? parsed.status
            : st.mcqStatus || null
          : null;
        const nextPracticalStatus = config.hasPractical
          ? field === 'practical'
            ? parsed.status
            : st.practicalStatus || null
          : null;

        const written =
          !config.hasWritten || nextWrittenStatus
            ? 0
            : field === 'written'
              ? parsed.numeric
              : Math.min(config.writtenMax, Math.max(0, st.written || 0));
        const mcq =
          !config.hasMcq || nextMcqStatus
            ? 0
            : field === 'mcq'
              ? parsed.numeric
              : Math.min(config.mcqMax, Math.max(0, st.mcq || 0));
        const practical =
          !config.hasPractical || nextPracticalStatus
            ? 0
            : field === 'practical'
              ? parsed.numeric
              : Math.min(config.practicalMax, Math.max(0, st.practical || 0));

        const total = written + mcq + practical;
        const summary = summarizeSubjectComponentStatuses([
          { enabled: config.hasWritten, status: nextWrittenStatus, numeric: written },
          { enabled: config.hasMcq, status: nextMcqStatus, numeric: mcq },
          { enabled: config.hasPractical, status: nextPracticalStatus, numeric: practical },
        ]);

        const nextRow: StudentMarkRow = {
          id: st.id,
          roll: st.roll,
          name: st.name,
          religion: st.religion,
          written,
          mcq,
          practical,
          total,
        };
        if (nextWrittenStatus) nextRow.writtenStatus = nextWrittenStatus;
        if (nextMcqStatus) nextRow.mcqStatus = nextMcqStatus;
        if (nextPracticalStatus) nextRow.practicalStatus = nextPracticalStatus;
        if (summary.totalStatus) nextRow.totalStatus = summary.totalStatus;
        return nextRow;
      }
      return st;
    });

    setMarks(updated);

    // Save to LocalStorage using canonical keys (2-4 keys instead of 57x alias copies)
    const subjectFaith = getSubjectReligion(selectedSubject);
    const currSubObj = configuredSubjectsList.find(s => s.name === selectedSubject || s.code === selectedSubject);
    const subCode = subjectFaith
      ? getReligionSubjectCode(subjectFaith)
      : currSubObj?.code || selectedSubject;
    const subName = subjectFaith
      ? getReligionSubjectDisplayName(subjectFaith)
      : currSubObj?.name || selectedSubject;

    const canonicalKeys = canonicalMarkKeysForSubject({
      exam: selectedExam,
      grade: selectedGrade,
      branch: selectedBranch,
      selectedGroup,
      subjectCode: subCode,
      subjectName: subName,
      fallbackIdent: selectedSubject,
    });
    const aliases = getAllSubjectAliases(selectedSubject);
    const allCandidateKeys = candidateMarkKeys(
      selectedExam,
      selectedGrade,
      selectedBranch,
      selectedGroup,
      [selectedSubject, subCode, subName, ...aliases.names, ...aliases.codes]
    );

    const jsonVal = JSON.stringify(updated);
    const { writtenKeys: savedKeys } = writeCanonicalSubjectMarksToStorage({
      canonicalKeys,
      allCandidateKeysForSubject: allCandidateKeys,
      jsonValue: jsonVal,
    });

    savedKeys.forEach((k) => pendingCloudKeysRef.current.add(k));

    // ☁️ Debounced Cloud Firestore & SyncQueue push (550ms) so fast mark typing never freezes UI
    if (cloudSyncTimerRef.current) clearTimeout(cloudSyncTimerRef.current);
    const markEntityId = `${selectedExam}-${selectedGrade}-${selectedBranch}-${selectedSubject}`;
    const snapUpdated = updated;
    const snapPerformer = session?.teacherName || (session?.role === 'admin' || session?.role === 'super_admin' ? 'অ্যাডমিন' : 'শিক্ষক');
    const snapDetails = `শ্রেণি ${selectedGrade} (${selectedBranch}) এর বিষয় '${selectedSubject}' এর নম্বর আপডেট করা হয়েছে`;
    setCloudSaveState('saving');
    cloudSyncTimerRef.current = setTimeout(() => {
      void flushPendingMarksToCloud();

      auditTrailService.addLog({
        action: 'UPDATE_EXAM_MARKS',
        category: 'MARKS',
        details: snapDetails,
        performedBy: snapPerformer,
        status: 'SUCCESS'
      });

      syncQueueService.enqueue('exam_mark', markEntityId, 'UPDATE', {
        examId: selectedExam,
        grade: selectedGrade,
        branch: selectedBranch,
        group: enqueueGroupForGrade(selectedGrade, selectedGroup),
        subject: selectedSubject,
        subjectCode: subCode,
        marksCount: snapUpdated.length,
        marks: snapUpdated
      }).catch(() => {
        setCloudSaveState('error');
        showToast('নম্বর সিঙ্ক কিউতে রাখা যায়নি। পেজটি আবার লোড করে চেষ্টা করুন।', 'error');
      });
    }, 550);

    // Track last save time for Teacher Portal display
    const _now = new Date();
    const _timeStr = `${_now.toLocaleDateString('bn-BD')} ${_now.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })}`;
    try { localStorage.setItem('sms_last_mark_save', _timeStr); } catch {}
  };

  // ✅ সার্চ ফিল্টার — religion filter ইতিমধ্যে student load-এ হয়ে গেছে
  const filteredMarks = marks.filter(st =>
    st.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    st.roll.includes(searchQuery)
  );

  const gradeNameBn = selectedGrade === '6th' ? '৬ষ্ঠ শ্রেণি' : selectedGrade === '7th' ? '৭ম শ্রেণি' : selectedGrade === '8th' ? '৮ম শ্রেণি' : selectedGrade === '9th' ? '৯ম শ্রেণি' : '১০ম শ্রেণি';

  const marksConfig = getSubjectMarksConfig(selectedSubject, configuredSubjectsList);
  const showMcqCol = isClass9or10 || marksConfig.hasMcq;
  const showPracticalCol = isClass9or10 || marksConfig.hasPractical;
  const entryTableColSpan = 4 + (showMcqCol ? 1 : 0) + (showPracticalCol ? 1 : 0);
  const absentRowCount = marks.filter(
    (st) => st.writtenStatus === 'A' || st.mcqStatus === 'A' || st.practicalStatus === 'A' || st.totalStatus === 'A',
  ).length;
  const missingRowCount = marks.filter(
    (st) => st.writtenStatus === 'M' || st.mcqStatus === 'M' || st.practicalStatus === 'M' || st.totalStatus === 'M',
  ).length;

  if (!mounted || !session) {
    return <div className="p-8 text-center text-slate-400 font-bold">মার্ক এন্ট্রি পেজ লোড হচ্ছে...</div>;
  }

  return (
    <div className="space-y-6 pb-12 print:p-0 print:space-y-0">
      
      {/* ⚠️ CLASS TEACHER ONLY BLOCK (যদি কোনো বিষয় বরাদ্দ না থাকে) */}
      {isClassTeacherOnly && (
        <div className="bg-gradient-to-br from-amber-50 dark:from-amber-950/50 to-orange-50 dark:to-orange-950/40 border-2 border-amber-200 dark:border-amber-800/60 rounded-3xl p-8 text-center space-y-4 print:hidden shadow-xs">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-amber-100 dark:bg-amber-900/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-700 dark:text-amber-300 shadow-inner">
            <UserCheck size={32} />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="font-black text-slate-900 dark:text-white text-lg">আপনি শুধুমাত্র শ্রেণি শিক্ষক (Class Teacher)</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 font-medium leading-relaxed">
              আপনার আইডিতে পরীক্ষার কোনো বিষয়ের দায়িত্ব প্রদান করা হয়নি। শ্রেণি শিক্ষক হিসেবে আপনি শিক্ষার্থীদের <strong>দৈনিক হাজিরা</strong> গ্রহণ করতে পারেন।
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Link
              href="/dashboard/academic/attendance"
              className="inline-flex items-center gap-2 px-6 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-black text-xs rounded-xl shadow-md transition transform active:scale-95"
            >
              <UserCheck size={16} /> শ্রেণি হাজিরা ডাকতে যান →
            </Link>
            <Link
              href="/dashboard/teacher"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              শিক্ষক প্রোফাইল
            </Link>
          </div>
        </div>
      )}

      {/* ⚠️ TEACHER HAS NO SUBJECTS IN THIS GRADE (অন্য শ্রেণিতে বরাদ্দ আছে) */}
      {hasNoSubjectsInSelectedGrade && (
        <div className="bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/60 rounded-3xl p-6 text-center space-y-3 print:hidden">
          <div className="flex items-center justify-center gap-2 text-blue-900 dark:text-blue-200 font-black text-sm">
            <AlertCircle size={18} className="text-blue-600 dark:text-blue-400" />
            <span>{gradeNameBn}-এ আপনার কোনো বিষয় বরাদ্দ নেই</span>
          </div>
          <p className="text-xs text-blue-700 dark:text-blue-300 font-medium max-w-lg mx-auto">
            আপনার বরাদ্দকৃত বিষয়সমূহে নম্বর এন্ট্রি করতে নিচের শ্রেণি নির্বাচন করুন:
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
            {myAllAssignedSubjects.map((sa: SubjectAssignment) => {
              const gLabel = sa.classId === '6th' ? '৬ষ্ঠ' : sa.classId === '7th' ? '৭ম' : sa.classId === '8th' ? '৮ম' : sa.classId === '9th' ? '৯ম' : '১০ম';
              return (
                <button
                  key={sa.id}
                  type="button"
                  onClick={() => {
                    setSelectedGrade(sa.classId);
                    setSelectedSubject(sa.subjectId);
                  }}
                  className="px-3.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-[#0B5D3B] hover:text-white text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60 rounded-xl font-bold text-xs shadow-xs transition cursor-pointer flex items-center gap-1.5"
                >
                  <span className="px-1.5 py-0.5 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 rounded font-black text-[11px]">{gLabel} শ্রেণি</span>
                  <span>{sa.subjectId}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* TOP ACTIONS (Clean & Compact) */}
      {!isClassTeacherOnly && !hasNoSubjectsInSelectedGrade && (
        <div className="flex flex-wrap justify-end gap-2 print:hidden">
          <button
            type="button"
            onClick={() => { void handleManualCloudSave(); }}
            disabled={cloudSaveState === 'saving'}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-black text-xs shadow-xs transition transform active:scale-95 cursor-pointer"
          >
            <Save size={15} />
            {cloudSaveState === 'saving' ? 'ক্লাউডে সেভ হচ্ছে...' : 'ক্লাউডে সেভ করুন'}
          </button>
          <button
            onClick={() => setPrintMarksheetModal(true)}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#0B5D3B] hover:bg-[#08492e] text-white rounded-xl font-black text-xs shadow-xs transition transform active:scale-95 cursor-pointer"
          >
            <Printer size={15} />
            বিষয়ভিত্তিক ফলাফল প্রিন্ট
          </button>
        </div>
      )}

      {/* ═══════════════════════════════════════════ */}
      {/* FILTER & CONTROL PANEL                      */}
      {/* ═══════════════════════════════════════════ */}
      {!isClassTeacherOnly && (
      <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm space-y-4 print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-bold">
          
          {/* Exam Selector */}
          <div>
            <label htmlFor="df-8cfd72-1" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">১. পরীক্ষা (Examination)</label>
            <select id="df-8cfd72-1"
              value={selectedExam}
              onChange={(e) => {
                userPickedExamRef.current = true;
                setSelectedExam(e.target.value);
              }}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25 text-slate-900 dark:text-white font-bold cursor-pointer"
            >
              {examOptions.map((examTitle) => (
                <option key={examTitle} value={examTitle}>
                  {examTitle}
                </option>
              ))}
            </select>
          </div>

          {/* Class Selector */}
          <div>
            <label htmlFor="df-8cfd72-2" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">২. শ্রেণি (Class)</label>
            <select id="df-8cfd72-2"
              value={selectedGrade}
              onChange={(e) => setSelectedGrade(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25 text-slate-900 dark:text-white font-bold cursor-pointer"
            >
              <option value="6th">৬ষ্ঠ শ্রেণি (Class 6)</option>
              <option value="7th">৭ম শ্রেণি (Class 7)</option>
              <option value="8th">৮ম শ্রেণি (Class 8)</option>
              <option value="9th">৯ম শ্রেণি (Class 9)</option>
              <option value="10th">১০ম শ্রেণি (Class 10)</option>
            </select>
          </div>

          {/* Single Section or Group Selector */}
          <div>
            <label htmlFor="df-8cfd72-3" className="block text-[11px] font-extrabold text-[#0B5D3B] dark:text-emerald-300 uppercase mb-1">
              {isClass9or10 ? '৩. বিভাগ / গ্রুপ (Department / Group)' : '৩. শাখা / সেকশন (Section)'}
            </label>
            <select id="df-8cfd72-3"
              value={isClass9or10 ? selectedGroup : selectedBranch}
              onChange={(e) => handleGroupBranchChange(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border border-emerald-200 dark:border-emerald-800/60 rounded-2xl outline-none focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25 text-slate-950 dark:text-white font-extrabold cursor-pointer shadow-xs"
            >
              {isClass9or10
                ? groupsForGrade.map((grp) => (
                    <option key={grp.code} value={grp.code}>
                      {grp.fullLabel}
                    </option>
                  ))
                : sectionsForGrade.map((sec) => (
                    <option key={sec.id} value={sec.value}>
                      {sec.label}
                    </option>
                  ))}
            </select>
          </div>

          {/* Subject Selector (Strict RBAC filtering for Teachers) */}
          <div>
            <label className="block text-[11px] font-extrabold uppercase mb-1 flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">৪. বিষয় নির্বাচন (Subject)</span>
              {isTeacherRole && (
                <span className="text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800/60 px-1.5 py-0.2 rounded text-[11px] font-black">
                  🔒 শুধু আপনার বিষয় ({availableSubjects.length}টি)
                </span>
              )}
            </label>
            {availableSubjects.length === 0 ? (
              <div className="w-full px-3 py-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 rounded-2xl text-rose-700 dark:text-rose-300 font-bold text-xs flex items-center gap-1.5">
                <AlertCircle size={14} className="shrink-0" />
                <span>কোনো বিষয় বরাদ্দ নেই</span>
              </div>
            ) : (
              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                className="w-full px-3 py-2.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 rounded-2xl outline-none focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25 text-emerald-950 dark:text-emerald-200 font-black cursor-pointer"
              >
                {availableSubjects.map((sub: string, idx: number) => (
                  <option key={idx} value={sub}>{sub}</option>
                ))}
              </select>
            )}
          </div>

        </div>
      </div>
      )}

      {/* ═══════════════════════════════════════════ */}
      {/* MARK ENTRY SHEET TABLE                      */}
      {/* ═══════════════════════════════════════════ */}
      {!isClassTeacherOnly && !hasNoSubjectsInSelectedGrade && availableSubjects.length > 0 && (
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm overflow-hidden space-y-4 p-5 print:hidden">
        
        {/* Table Top Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xl font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <BookOpen className="text-[#0B5D3B] dark:text-emerald-400" size={18} />
                {gradeNameBn} ({selectedBranch} {isClass9or10 ? 'বিভাগ' : 'শাখা'}) - <span className="text-[#0B5D3B] dark:text-emerald-400">{selectedSubject}</span>
              </h3>
              {isClass9or10 && (
                <span className="px-2.5 py-0.5 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 rounded-full text-[11px] font-black border border-emerald-200 dark:border-emerald-800/60">
                  গ্রুপ ভিত্তিক এন্ট্রি
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 font-medium mt-0.5">পরীক্ষা: {selectedExam}</p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <Search size={14} className="text-slate-400" />
              <input
                type="text"
                placeholder="রোল বা নাম খুঁজুন..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-transparent border-none outline-none text-xs text-slate-800 dark:text-slate-100 font-medium w-28 sm:w-36"
              />
            </div>
          </div>
        </div>

        {/* 9-10 Common Subject Information Notice */}
        {isClass9or10 && (
          <div className="p-3 bg-blue-50/70 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800/60 rounded-2xl text-[11px] font-medium text-blue-900 dark:text-blue-200 flex items-center justify-between gap-2">
            <span>
              ℹ️ <strong>গ্রুপ ভিত্তিক এন্ট্রি নির্দেশিকা:</strong> আপনি বর্তমানে <strong>{selectedBranch} বিভাগ</strong>-এর শিক্ষার্থীদের নম্বর এন্ট্রি করছেন। অন্য বিভাগের শিক্ষার্থীদের নম্বর এন্ট্রি করতে উপরের ৩নং অপশন থেকে বিভাগ পরিবর্তন করুন।
            </span>
            <span className="px-2.5 py-1 bg-blue-200/80 text-blue-950 dark:text-blue-200 rounded-xl font-bold text-[11px] shrink-0 font-mono">
              শিক্ষার্থী: {marks.length} জন
            </span>
          </div>
        )}

        {/* Subject Religion Filter Indicator Banner */}
        {(selectedSubject.toLowerCase().includes('হিন্দু') || selectedSubject.toLowerCase().includes('hindu')) && (
          <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 text-amber-950 dark:text-amber-200 rounded-2xl text-xs font-bold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <span className="text-base">🕉️</span>
              <span><strong>ধর্মীয় বিষয় ফিল্টার:</strong> &quot;{selectedSubject}&quot; বিষয় নির্বাচিত থাকায় কেবল হিন্দু শিক্ষার্থীদের নামের তালিকা প্রদর্শিত হচ্ছে।</span>
            </span>
            <span className="px-2.5 py-0.5 bg-amber-200 text-amber-900 dark:text-amber-200 rounded-full font-mono text-[11px] shrink-0 font-black">
              মোট: {marks.length} জন
            </span>
          </div>
        )}

        {(selectedSubject.toLowerCase().includes('ইসলাম') || selectedSubject.toLowerCase().includes('islam')) && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-200 rounded-2xl text-xs font-bold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <span className="text-base">☪️</span>
              <span><strong>ধর্মীয় বিষয় ফিল্টার:</strong> &quot;{selectedSubject}&quot; বিষয় নির্বাচিত থাকায় কেবল মুসলিম শিক্ষার্থীদের নামের তালিকা প্রদর্শিত হচ্ছে।</span>
            </span>
            <span className="px-2.5 py-0.5 bg-emerald-200 text-emerald-900 dark:text-emerald-200 rounded-full font-mono text-[11px] shrink-0 font-black">
              মোট: {marks.length} জন
            </span>
          </div>
        )}

        {/* Absent (A) & Missing Script (M) Entry Instruction & Live Summary Strip */}
        <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-300 font-semibold">
            <span>
              💡 অনুপস্থিত হলে ঘরের ভেতরে <strong className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 font-mono font-black">A</strong> এবং খাতা পাওয়া না গেলে{' '}
              <strong className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-200 font-mono font-black">M</strong> লিখুন।
            </span>
            <span className="text-slate-400 hidden sm:inline">•</span>
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-300 text-[11px] font-bold">
              ⌨ Enter / ↓ / ↑: পরের/আগের রোল
            </span>
            <span className="text-slate-400 hidden sm:inline">•</span>
            <span className="text-rose-700 dark:text-rose-300 font-bold">
              ফলাফল প্রকাশের আগে M-এর ঘরে ০ বা প্রাপ্ত নম্বর বসাতে হবে।
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`px-2.5 py-0.5 rounded-full font-extrabold text-[11px] border ${absentRowCount > 0 ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700' : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-800'}`}>
              অনুপস্থিত (A): {absentRowCount} জন
            </span>
            <span className={`px-2.5 py-0.5 rounded-full font-extrabold text-[11px] border ${missingRowCount > 0 ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-700' : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-800'}`}>
              খাতা মিসিং (M): {missingRowCount} জন
            </span>
          </div>
        </div>

        {/* Entry Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse font-sans">
            <thead>
              <tr className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-900 dark:text-white font-black uppercase text-[11px] border-b border-slate-200 dark:border-slate-800">
                <th className="p-3 text-center w-16">রোল</th>
                <th className="p-3">শিক্ষার্থীর নাম</th>
                <th className="p-3 w-36 text-center">
                  {marksConfig.hasWritten ? `সিকিউ / লিখিত (CQ max ${marksConfig.writtenMax})` : 'সিকিউ (বন্ধ)'}
                </th>
                {showMcqCol && (
                  <th className="p-3 w-36 text-center">
                    {marksConfig.hasMcq ? `এমসিকিউ (MCQ max ${marksConfig.mcqMax})` : 'এমসিকিউ (বন্ধ)'}
                  </th>
                )}
                {showPracticalCol && (
                  <th className="p-3 w-36 text-center">
                    {marksConfig.hasPractical ? `ব্যবহারিক (max ${marksConfig.practicalMax})` : 'ব্যবহারিক (বন্ধ)'}
                  </th>
                )}
                <th className="p-3 w-28 text-center">মোট নম্বর</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
              {filteredMarks.length === 0 ? (
                <tr>
                  <td colSpan={entryTableColSpan} className="py-14 text-center">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center">
                        <UserX className="w-8 h-8 text-emerald-300" />
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 font-bold text-sm">এই শ্রেণি ও শাখায় কোনো শিক্ষার্থী নেই</p>
                      <p className="text-slate-400 text-xs max-w-xs">শিক্ষার্থী এন্ট্রি করুন বা CSV আপলোড করুন। তারপর এখানে মার্ক এন্ট্রি করতে পারবেন।</p>
                      <Link
                        href="/dashboard/students"
                        className="mt-1 inline-flex items-center gap-2 px-4 py-2 bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-bold rounded-xl transition"
                      >
                        শিক্ষার্থী তালিকায় যান <ArrowRight size={14} />
                      </Link>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredMarks.map((st, rowIdx) => {
                  const handleCellKeyNav = (
                    e: React.KeyboardEvent<HTMLInputElement>,
                    col: 'written' | 'mcq' | 'practical',
                  ) => {
                    if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                    const delta = e.key === 'ArrowUp' ? -1 : 1;
                    const nextRow = rowIdx + delta;
                    const nextInput = document.querySelector<HTMLInputElement>(
                      `input[data-mark-row="${nextRow}"][data-mark-col="${col}"]:not(:disabled)`,
                    );
                    if (nextInput) {
                      e.preventDefault();
                      nextInput.focus();
                      nextInput.select();
                    }
                  };
                  return (
                  <tr key={st.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800 transition">
                    <td className="p-3 text-center font-black font-mono text-slate-900 dark:text-white">{st.roll}</td>
                    <td className="p-3 font-extrabold text-slate-900 dark:text-white">
                      {st.name}
                      <span className={`ml-2 text-[11px] font-bold px-1.5 py-0.5 rounded-full ${
                        st.religion === 'Hindu'
                          ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300'
                          : st.religion === 'Christian'
                          ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300'
                          : st.religion === 'Buddhist'
                          ? 'bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300'
                          : 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                      }`}>
                        {st.religion === 'Hindu' ? '🕉️ হিন্দু' : st.religion === 'Christian' ? '✝️ খ্রিস্টান' : st.religion === 'Buddhist' ? '☸️ বৌদ্ধ' : '☪️ মুসলিম'}
                      </span>
                    </td>
                    
                    {/* Written CQ */}
                    <td className="p-3 text-center">
                      <input
                        type="text"
                        inputMode="text"
                        maxLength={4}
                        data-mark-row={rowIdx}
                        data-mark-col="written"
                        disabled={!marksConfig.hasWritten}
                        value={marksConfig.hasWritten ? formatMarkInputDisplay(st.written, st.writtenStatus) : '0'}
                        placeholder="0 / A / M"
                        onFocus={(e) => e.currentTarget.select()}
                        onKeyDown={(e) => handleCellKeyNav(e, 'written')}
                        onChange={(e) => handleMarkChange(st.id, 'written', e.target.value)}
                        className={`w-24 px-2 py-1.5 border rounded-xl text-center font-black text-xs font-mono outline-none transition ${
                          !marksConfig.hasWritten
                            ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed opacity-60'
                            : st.writtenStatus === 'M'
                              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-400 dark:border-rose-700 text-rose-700 dark:text-rose-300 ring-1 ring-rose-300/70 focus:ring-2 focus:ring-rose-300'
                              : st.writtenStatus === 'A'
                                ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200 focus:ring-2 focus:ring-amber-300'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25 focus:bg-white dark:focus:bg-slate-900'
                        }`}
                        title="প্রাপ্ত নম্বর, অনুপস্থিত হলে A, অথবা খাতা মিসিং হলে M লিখুন"
                      />
                    </td>

                    {/* MCQ (Omitted in Class 6-8 when not present; disabled in 9-10 if subject has no MCQ) */}
                    {showMcqCol && (
                      <td className="p-3 text-center">
                        <input
                          type="text"
                          inputMode="text"
                          maxLength={4}
                          data-mark-row={rowIdx}
                          data-mark-col="mcq"
                          disabled={!marksConfig.hasMcq}
                          value={marksConfig.hasMcq ? formatMarkInputDisplay(st.mcq, st.mcqStatus) : '0'}
                          placeholder="0 / A / M"
                          onFocus={(e) => e.currentTarget.select()}
                          onKeyDown={(e) => handleCellKeyNav(e, 'mcq')}
                          onChange={(e) => handleMarkChange(st.id, 'mcq', e.target.value)}
                          className={`w-24 px-2 py-1.5 border rounded-xl text-center font-black text-xs font-mono outline-none transition ${
                            !marksConfig.hasMcq
                              ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed opacity-60'
                              : st.mcqStatus === 'M'
                                ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-400 dark:border-rose-700 text-rose-700 dark:text-rose-300 ring-1 ring-rose-300/70 focus:ring-2 focus:ring-rose-300'
                                : st.mcqStatus === 'A'
                                  ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200 focus:ring-2 focus:ring-amber-300'
                                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25 focus:bg-white dark:focus:bg-slate-900'
                          }`}
                          title="প্রাপ্ত নম্বর, অনুপস্থিত হলে A, অথবা খাতা মিসিং হলে M লিখুন"
                        />
                      </td>
                    )}

                    {/* Practical / CA (Omitted in Class 6-8 when not present; disabled in 9-10 if subject has no Practical) */}
                    {showPracticalCol && (
                      <td className="p-3 text-center">
                        <input
                          type="text"
                          inputMode="text"
                          maxLength={4}
                          data-mark-row={rowIdx}
                          data-mark-col="practical"
                          disabled={!marksConfig.hasPractical}
                          value={marksConfig.hasPractical ? formatMarkInputDisplay(st.practical, st.practicalStatus) : '0'}
                          placeholder="0 / A / M"
                          onFocus={(e) => e.currentTarget.select()}
                          onKeyDown={(e) => handleCellKeyNav(e, 'practical')}
                          onChange={(e) => handleMarkChange(st.id, 'practical', e.target.value)}
                          className={`w-24 px-2 py-1.5 border rounded-xl text-center font-black text-xs font-mono outline-none transition ${
                            !marksConfig.hasPractical
                              ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed opacity-60'
                              : st.practicalStatus === 'M'
                                ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-400 dark:border-rose-700 text-rose-700 dark:text-rose-300 ring-1 ring-rose-300/70 focus:ring-2 focus:ring-rose-300'
                                : st.practicalStatus === 'A'
                                  ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200 focus:ring-2 focus:ring-amber-300'
                                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25 focus:bg-white dark:focus:bg-slate-900'
                          }`}
                          title="প্রাপ্ত নম্বর, অনুপস্থিত হলে A, অথবা খাতা মিসিং হলে M লিখুন"
                        />
                      </td>
                    )}

                    {/* Total */}
                    <td className="p-3 text-center font-black font-mono text-sm">
                      {(() => {
                        const rowMeta = summarizeSubjectComponentStatuses(
                          [
                            { enabled: marksConfig.hasWritten, status: st.writtenStatus, numeric: st.written },
                            { enabled: marksConfig.hasMcq, status: st.mcqStatus, numeric: st.mcq },
                            { enabled: marksConfig.hasPractical, status: st.practicalStatus, numeric: st.practical },
                          ],
                          st.totalStatus,
                        );
                        const label = formatTotalWithSpecialStatus(st.total, rowMeta);
                        const cls = rowMeta.hasMissing
                          ? 'px-2 py-0.5 rounded-lg bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300'
                          : rowMeta.hasAbsent
                            ? 'px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200'
                            : 'text-[#0B5D3B] dark:text-emerald-300';
                        return <span className={cls}>{label}</span>;
                      })()}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Live Auto-save bar */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <p className="text-slate-500 dark:text-slate-400 font-medium">
            তালিকাভুক্ত মোট শিক্ষার্থী: <strong className="text-slate-900 dark:text-white font-bold">{filteredMarks.length} জন</strong>
          </p>

          <div className={`flex items-center gap-2 flex-wrap px-4 py-2 rounded-2xl border font-extrabold ${cloudSaveState === 'error'
            ? 'text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-800/60'
            : 'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/60'}`}>
            {cloudSaveState === 'error'
              ? <AlertCircle size={16} className="text-rose-600 dark:text-rose-400" />
              : <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 animate-pulse" />}
            <span>{cloudSaveState === 'error'
              ? 'ডিভাইসে সেভ হয়েছে, ক্লাউড সেভ ব্যর্থ'
              : cloudSaveState === 'saving'
                ? 'Firebase ক্লাউডে সেভ হচ্ছে...'
                : 'লাইভ অটো-সেভ সক্রিয় (ক্লাউডে সংরক্ষিত)'}</span>
            {cloudSaveState === 'error' && (
              <>
                {needsCloudLogin && (
                  <Link
                    href="/login"
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] transition"
                  >
                    লগইন করুন →
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => { void handleManualCloudSave(); }}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-black text-[11px] transition cursor-pointer"
                >
                  আবার চেষ্টা করুন
                </button>
              </>
            )}
          </div>
        </div>

      </div>
      )}

      {/* ═════════════════════════════════════════════════════════════════ */}
      {/* 🖨️ MODAL: PRINTABLE SUBJECT MARKSHEET REPORT                       */}
      {/* ═════════════════════════════════════════════════════════════════ */}
      {printMarksheetModal && (
        <div className="print-modal-active fixed inset-0 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 print:p-0 print:bg-white print:text-black print:static print:inset-auto">
          <div className="bg-white dark:bg-slate-900 print:bg-white print:text-black rounded-3xl shadow-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto print:overflow-visible print:max-h-none print:shadow-none print:max-w-none print:w-full print:rounded-none">
            
            {/* Top Bar */}
            <div className="bg-gradient-to-r from-emerald-700 via-emerald-800 to-slate-900 p-4 rounded-t-3xl text-white flex items-center justify-between print:hidden">
              <div className="flex items-center gap-3">
                <Printer className="text-amber-300" size={18} />
                <div>
                  <h3 className="font-extrabold text-sm">বিষয়ভিত্তিক ফলাফল শিট প্রিন্ট প্রিভিউ</h3>
                  <p className="text-[11px] text-emerald-200 font-medium">{gradeNameBn} ({selectedBranch} {selectedGrade === '9th' || selectedGrade === '10th' ? 'গ্রুপ' : 'শাখা'}) - {selectedSubject}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => window.print()}
                  className="px-5 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5"
                >
                  <Printer size={15} /> প্রিন্ট করুন
                </button>
                <button onClick={() => setPrintMarksheetModal(false)} className="p-1.5 text-white/70 hover:text-white">
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Paper Sheet */}
            <div className="p-8 sm:p-10 font-serif text-slate-950 dark:text-white print:bg-white print:text-black space-y-6 print:p-0 print:m-0">
              <div className="text-center border-b-2 border-slate-950 pb-4 space-y-1.5">
                <h1 className="text-2xl sm:text-3xl font-black uppercase text-slate-950 dark:text-white print:text-black">
                  {mounted ? (settingsService.getSettings().schoolName || 'শিক্ষা প্রতিষ্ঠান') : 'শিক্ষা প্রতিষ্ঠান'}
                </h1>
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100 print:text-slate-800">
                  {mounted
                    ? `${settingsService.getSettings().address || ''}${settingsService.getSettings().address && settingsService.getSettings().eiin ? ' | ' : ''}${settingsService.getSettings().eiin ? `EIIN: ${settingsService.getSettings().eiin}` : ''}`
                    : ''}
                </p>
                <div className="pt-1">
                  <span className="inline-block px-5 py-1 bg-slate-950 text-white font-black text-xs rounded-full uppercase">
                    বিষয়ভিত্তিক পরীক্ষা নম্বরপত্র - {selectedExam}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300 print:text-slate-900 pt-2">
                  <span>শ্রেণি: {gradeNameBn} ({selectedBranch} {selectedGrade === '9th' || selectedGrade === '10th' ? 'গ্রুপ' : 'শাখা'})</span>
                  <span>বিষয়: {selectedSubject}</span>
                  <span>মোট পরীক্ষার্থী: {marks.length} জন</span>
                </div>
              </div>

              <div className="overflow-hidden border border-slate-950 rounded-lg">
                <table className="w-full text-left text-xs border-collapse font-sans">
                  <thead>
                    <tr className="bg-slate-200 dark:bg-slate-800 print:bg-slate-100 text-slate-950 dark:text-white print:text-black font-black uppercase text-[11px] border-b border-slate-950">
                      <th className="p-2.5 text-center border-r border-slate-950 w-14">রোল</th>
                      <th className="p-2.5 border-r border-slate-950">শিক্ষার্থীর নাম</th>
                      {marksConfig.hasWritten && (
                        <th className="p-2.5 text-center border-r border-slate-950 w-24">সিকিউ ({marksConfig.writtenMax})</th>
                      )}
                      {marksConfig.hasMcq && (
                        <th className="p-2.5 text-center border-r border-slate-950 w-24">এমসিকিউ ({marksConfig.mcqMax})</th>
                      )}
                      {marksConfig.hasPractical && (
                        <th className="p-2.5 text-center border-r border-slate-950 w-24">ব্যবহারিক ({marksConfig.practicalMax})</th>
                      )}
                      <th className="p-2.5 text-center w-24">মোট নম্বর</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-950 font-medium">
                    {filteredMarks.map((st) => (
                      <tr key={st.id} className="border-b border-slate-950">
                        <td className="p-2.5 text-center font-black font-mono border-r border-slate-950">{st.roll}</td>
                        <td className="p-2.5 font-bold border-r border-slate-950">
                          {st.name} ({st.religion === 'Muslim' ? 'মুসলিম' : 'হিন্দু'})
                        </td>
                        {marksConfig.hasWritten && (
                          <td className="p-2.5 text-center font-mono border-r border-slate-950">{st.writtenStatus || st.written}</td>
                        )}
                        {marksConfig.hasMcq && (
                          <td className="p-2.5 text-center font-mono border-r border-slate-950">{st.mcqStatus || st.mcq}</td>
                        )}
                        {marksConfig.hasPractical && (
                          <td className="p-2.5 text-center font-mono border-r border-slate-950">{st.practicalStatus || st.practical}</td>
                        )}
                        <td className="p-2.5 text-center font-black font-mono">
                          {formatTotalWithSpecialStatus(
                            st.total,
                            summarizeSubjectComponentStatuses(
                              [
                                { enabled: marksConfig.hasWritten, status: st.writtenStatus, numeric: st.written },
                                { enabled: marksConfig.hasMcq, status: st.mcqStatus, numeric: st.mcq },
                                { enabled: marksConfig.hasPractical, status: st.practicalStatus, numeric: st.practical },
                              ],
                              st.totalStatus,
                            ),
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-14 flex justify-between items-end text-center text-xs font-bold">
                <div>
                  <div className="w-40 border-b border-slate-950 mx-auto"></div>
                  <p>বিষয় শিক্ষক (Subject Teacher)</p>
                </div>
                <div>
                  <div className="w-40 border-b border-slate-950 mx-auto"></div>
                  <p className="font-black">প্রধান শিক্ষক</p>
                </div>
              </div>
            </div>

          </div>
        </div>
      )}

      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
        }
      `}</style>
    </div>
  );
}
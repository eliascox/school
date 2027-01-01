'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Edit3,
  Save,
  Search,
  BookOpen,
  Award,
  Download,
  Upload,
  FileSpreadsheet,
  UserX,
  FileText,
  SlidersHorizontal,
  Layers
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { studentService } from '@/services/studentService';
import { examService } from '@/services/examService';
import { syncQueueService } from '@/services/syncQueueService';
import { teacherAuthService, UserSession } from '@/services/teacherAuthService';
import { teacherRBACService } from '@/services/teacherRBACService';
import {
  BUDDHIST_RELIGION_SUBJECT_NAME,
  CHRISTIAN_RELIGION_SUBJECT_NAME,
  HINDU_RELIGION_SUBJECT_NAME,
  MUSLIM_RELIGION_SUBJECT_NAME,
  getStudentReligion,
  getReligionSubjectKeys,
  getSubjectReligion,
  isReligionSubject,
  ReligionType
} from '@/lib/religionUtils';
import { getAllSubjectAliases, getUniversalStudentMark } from '@/lib/markStorageUtils';
import {
  type MarkSpecialStatus,
  formatMarkInputDisplay,
  formatTotalWithSpecialStatus,
  parseMarkCellInput,
  summarizeSubjectComponentStatuses,
} from '@/lib/markStatusUtils';
import { DynamicClassSubject, getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import {
  evaluateBulkStudentRow,
  matchBulkCsvHeaderToSubject,
  resolveSubjectComponentFlags,
} from '@/lib/bulkMarkEvaluator';
import {
  getSyncedExamSetup,
  useAcademicSetupSync,
} from '@/lib/academicSetupSync';
import {
  candidateMarkKeys,
  canonicalMarkKeysForSubject,
  enqueueGroupForGrade,
  normalizeRollNumber,
  parseCsvRows,
  resolveUnifiedExamOptions,
  STANDARD_BENGALI_EXAM_TITLES,
  stampMarkKeysSaved,
  writeCanonicalSubjectMarksToStorage,
} from '@/lib/markSyncUtils';

interface SubjectMarkBreakdown {
  cq: number;
  mcq: number;
  practical: number;
  total: number;
  cqStatus?: MarkSpecialStatus;
  mcqStatus?: MarkSpecialStatus;
  practicalStatus?: MarkSpecialStatus;
  totalStatus?: MarkSpecialStatus;
}

interface StudentBulkRow {
  id: string;
  roll: string;
  name: string;
  religion: ReligionType;
  group: string;
  optionalSubject?: string;
  // subjectCode -> total mark
  marks: Record<string, number>;
  // subjectCode -> CQ, MCQ, Practical breakdown
  subjectBreakdown: Record<string, SubjectMarkBreakdown>;
  totalObtained: number;
  totalFull: number;
  gpa: number;
  grade: string;
  hasFailed: boolean;
}

// Dynamic Subjects Helper linked to Curriculum
const getDynamicConfiguredSubjects = (grade: string, group: string): DynamicClassSubject[] => {
  return getActiveCurriculumSubjects(grade, group);
};

export default function BulkMarkEntryPage() {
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
  const [entryMode, setEntryMode] = useState<'breakdown' | 'total'>('breakdown');
  const userPickedExamRef = useRef(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [session, setSession] = useState<UserSession | null>(null);

  const [studentRows, setStudentRows] = useState<StudentBulkRow[]>([]);
  const [workspaceTick, setWorkspaceTick] = useState(0);
  const [isSavingCloud, setIsSavingCloud] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{
    ok: boolean;
    text: string;
    needsLogin?: boolean;
  } | null>(null);
  const pendingCloudKeysRef = useRef<Set<string>>(new Set());
  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const router = useRouter();
  useEffect(() => {
    setMounted(true);
    const s = teacherAuthService.getSession();
    if (!s) {
      router.replace('/login');
      return;
    }
    setSession(s);

    let urlExamParam: string | null = null;
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const exParam = urlParams.get('exam');
      const g = urlParams.get('grade');
      const b = urlParams.get('branch');
      if (exParam) urlExamParam = decodeURIComponent(exParam).trim();
      if (g) setSelectedGrade(g);
      if (b) setSelectedBranch(b);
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

  const isAdminRole = session?.role === 'admin' || session?.role === 'super_admin';
  const isTeacherRole = session?.role === 'teacher';
  const teacherIdentifier = session?.teacherId || session?.teacherName || '';

  const canEditSubject = useCallback((subName: string, studentReligion?: ReligionType): boolean => {
    if (isAdminRole) return true;
    if (!isTeacherRole || !teacherIdentifier) return false;
    if (studentReligion && isReligionSubject(subName)) {
      const targetRelSub =
        studentReligion === 'Hindu'
          ? HINDU_RELIGION_SUBJECT_NAME
          : studentReligion === 'Buddhist'
          ? BUDDHIST_RELIGION_SUBJECT_NAME
          : studentReligion === 'Christian'
          ? CHRISTIAN_RELIGION_SUBJECT_NAME
          : MUSLIM_RELIGION_SUBJECT_NAME;
      return teacherRBACService.validateSubjectOwnership(teacherIdentifier, selectedGrade, targetRelSub);
    }
    return teacherRBACService.validateSubjectOwnership(teacherIdentifier, selectedGrade, subName);
  }, [isAdminRole, isTeacherRole, teacherIdentifier, selectedGrade]);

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

  const subjects = useMemo(
    () => getDynamicConfiguredSubjects(selectedGrade, selectedGroup),
    [selectedGrade, selectedGroup]
  );

  const classHasAnyBreakdown = useMemo(
    () => subjects.some((s) => resolveSubjectComponentFlags(s).isMultiPart),
    [subjects]
  );
  const effectiveEntryMode: 'breakdown' | 'total' =
    !isClass9or10 && !classHasAnyBreakdown ? 'total' : entryMode;
  const activePassMode = effectiveEntryMode === 'total' ? 'total' : 'curriculum';

  // Load students & saved marks across all subjects
  useEffect(() => {
    if (!mounted) return;

    const targetGroupBn = isClass9or10
      ? selectedGroup === 'science'
        ? 'বিজ্ঞান'
        : selectedGroup === 'humanities'
        ? 'মানবিক'
        : 'ব্যবসায় শিক্ষা'
      : 'সাধারণ';

    const rawStudents = studentService.getStudentsByFilter(selectedGrade, selectedBranch, targetGroupBn);

    // Build rows with detailed breakdown & total marks per subject loaded from localStorage
    const rows: StudentBulkRow[] = rawStudents.map((st) => {
      const rel = getStudentReligion(st);
      const marksMap: Record<string, number> = {};
      const breakdownMap: Record<string, SubjectMarkBreakdown> = {};

      subjects.forEach((sub) => {
        const isRelSub =
          sub.code === 'REL-111' ||
          ['111', '112', '113', '114'].includes(String(sub.code)) ||
          sub.name.includes('ধর্ম') ||
          sub.name.toLowerCase().includes('islam') ||
          sub.name.toLowerCase().includes('hindu');

        const relTarget = isRelSub ? getReligionSubjectKeys(rel) : null;
        const subjectQuery = relTarget?.names?.[0] || sub.name || sub.code;

        // Uses cached markStorageUtils index (O(1) lookup instead of nested JSON.parse storm)
        const resolved = getUniversalStudentMark({
          exam: selectedExam,
          grade: selectedGrade,
          branch: selectedBranch,
          group: targetGroupBn,
          subjectCodeOrName: subjectQuery,
          studentRoll: st.roll,
          studentId: st.id,
          studentName: st.name,
          religion: rel,
        });

        const flags = resolveSubjectComponentFlags(sub);
        const cq = resolved.hasMarks ? (flags.hasCq ? Number(resolved.cq || 0) : 0) : 0;
        const mcq = resolved.hasMarks ? Number(resolved.mcq || 0) : 0;
        const practical = resolved.hasMarks ? Number(resolved.practical || resolved.ca || 0) : 0;
        const val = resolved.hasMarks ? Number(resolved.total || cq + mcq + practical) : 0;
        const cqStatus = resolved.hasMarks && flags.hasCq ? (resolved.cqStatus ?? undefined) : undefined;
        const mcqStatus = resolved.hasMarks && flags.hasMcq ? (resolved.mcqStatus ?? undefined) : undefined;
        const practicalStatus =
          resolved.hasMarks && flags.hasPr
            ? ((resolved.practicalStatus || resolved.caStatus) ?? undefined)
            : undefined;
        const summaryStatus = resolved.hasMarks
          ? summarizeSubjectComponentStatuses(
              [
                { enabled: flags.hasCq, status: cqStatus, numeric: cq },
                { enabled: flags.hasMcq, status: mcqStatus, numeric: mcq },
                { enabled: flags.hasPr, status: practicalStatus, numeric: practical },
              ],
              resolved.totalStatus,
            )
          : { totalStatus: null, hasAbsent: false, hasMissing: false };

        marksMap[sub.code] = val;
        breakdownMap[sub.code] = {
          cq,
          mcq,
          practical,
          total: val,
          ...(cqStatus ? { cqStatus } : {}),
          ...(mcqStatus ? { mcqStatus } : {}),
          ...(practicalStatus ? { practicalStatus } : {}),
          ...(summaryStatus.totalStatus ? { totalStatus: summaryStatus.totalStatus } : {}),
        };
      });

      const evaluated = evaluateBulkStudentRow({
        grade: selectedGrade,
        groupBn: targetGroupBn,
        optionalSubject: st.optionalSubject,
        subjects,
        marks: marksMap,
        subjectBreakdown: breakdownMap,
        passMode: activePassMode,
      });

      return {
        id: st.id,
        roll: st.roll,
        name: st.name,
        religion: rel,
        group: targetGroupBn,
        optionalSubject: st.optionalSubject,
        marks: marksMap,
        subjectBreakdown: breakdownMap,
        totalObtained: evaluated.totalObtained,
        totalFull: evaluated.totalFull,
        gpa: evaluated.gpa,
        grade: evaluated.grade,
        hasFailed: evaluated.hasFailed,
      };
    });

    setStudentRows(rows);
  }, [mounted, selectedExam, selectedGrade, selectedBranch, selectedGroup, subjects, isClass9or10, workspaceTick, activePassMode]);

  // Handle single cell total mark update (supports numeric 0..max, 'A' = Absent, 'M' = Missing Script)
  const handleCellMarkChange = (studentId: string, subCode: string, subFullMarks: number, rawInput: string) => {
    const subObj = subjects.find((s) => s.code === subCode);
    const flags = subObj ? resolveSubjectComponentFlags(subObj) : null;

    const updatedRows = studentRows.map((row) => {
      if (row.id !== studentId) return row;

      const currentBd = row.subjectBreakdown?.[subCode] || { cq: 0, mcq: 0, practical: 0, total: 0 };
      const prevStatus = currentBd.totalStatus || currentBd.cqStatus || currentBd.mcqStatus || currentBd.practicalStatus;
      const parsed = parseMarkCellInput(rawInput, subFullMarks, prevStatus);
      const clamped = parsed.status ? 0 : parsed.numeric;

      const newMarks = { ...row.marks, [subCode]: clamped };
      const nextSubBd: SubjectMarkBreakdown = parsed.status
        ? {
            cq: 0,
            mcq: 0,
            practical: 0,
            total: 0,
            ...(flags?.hasCq !== false ? { cqStatus: parsed.status } : {}),
            ...(flags?.hasMcq ? { mcqStatus: parsed.status } : {}),
            ...(flags?.hasPr ? { practicalStatus: parsed.status } : {}),
            totalStatus: parsed.status,
          }
        : {
            cq: flags && !flags.hasCq ? 0 : clamped,
            mcq: 0,
            practical: 0,
            total: clamped,
          };

      const newBreakdown = {
        ...row.subjectBreakdown,
        [subCode]: nextSubBd,
      };

      const evaluated = evaluateBulkStudentRow({
        grade: selectedGrade,
        groupBn: row.group,
        optionalSubject: row.optionalSubject,
        subjects,
        marks: newMarks,
        subjectBreakdown: newBreakdown,
        passMode: activePassMode,
      });

      return {
        ...row,
        marks: newMarks,
        subjectBreakdown: newBreakdown,
        totalObtained: evaluated.totalObtained,
        totalFull: evaluated.totalFull,
        gpa: evaluated.gpa,
        grade: evaluated.grade,
        hasFailed: evaluated.hasFailed,
      };
    });

    setStudentRows(updatedRows);
    saveSingleSubjectToStorage(subCode, updatedRows);
  };

  // Handle breakdown component mark change (CQ / MCQ / Practical — supports 0..max, 'A', 'M')
  const handleBreakdownCellMarkChange = (
    studentId: string,
    subCode: string,
    componentMax: number,
    type: 'cq' | 'mcq' | 'practical',
    rawInput: string
  ) => {
    const subObj = subjects.find((s) => s.code === subCode);
    const flags = subObj
      ? resolveSubjectComponentFlags(subObj)
      : { hasCq: true, hasMcq: true, hasPr: true, cqMax: 100, mcqMax: 30, prMax: 25, activeParts: 3, isMultiPart: true };
    const statusField = type === 'cq' ? 'cqStatus' : type === 'mcq' ? 'mcqStatus' : 'practicalStatus';

    const updatedRows = studentRows.map((row) => {
      if (row.id !== studentId) return row;

      const currentBd: SubjectMarkBreakdown = row.subjectBreakdown?.[subCode] || {
        cq: 0,
        mcq: 0,
        practical: 0,
        total: row.marks[subCode] || 0,
      };
      const parsed = parseMarkCellInput(rawInput, componentMax, currentBd[statusField]);
      const clamped = parsed.status ? 0 : parsed.numeric;

      const nextCqStatus = type === 'cq' ? parsed.status : currentBd.cqStatus || null;
      const nextMcqStatus = type === 'mcq' ? parsed.status : currentBd.mcqStatus || null;
      const nextPrStatus = type === 'practical' ? parsed.status : currentBd.practicalStatus || null;

      const nextCq = nextCqStatus ? 0 : type === 'cq' ? clamped : currentBd.cq || 0;
      const nextMcq = nextMcqStatus ? 0 : type === 'mcq' ? clamped : currentBd.mcq || 0;
      const nextPr = nextPrStatus ? 0 : type === 'practical' ? clamped : currentBd.practical || 0;
      const nextTotal = nextCq + nextMcq + nextPr;

      const summary = summarizeSubjectComponentStatuses([
        { enabled: flags.hasCq, status: nextCqStatus, numeric: nextCq },
        { enabled: flags.hasMcq, status: nextMcqStatus, numeric: nextMcq },
        { enabled: flags.hasPr, status: nextPrStatus, numeric: nextPr },
      ]);

      const newBd: SubjectMarkBreakdown = {
        cq: nextCq,
        mcq: nextMcq,
        practical: nextPr,
        total: nextTotal,
        ...(nextCqStatus ? { cqStatus: nextCqStatus } : {}),
        ...(nextMcqStatus ? { mcqStatus: nextMcqStatus } : {}),
        ...(nextPrStatus ? { practicalStatus: nextPrStatus } : {}),
        ...(summary.totalStatus ? { totalStatus: summary.totalStatus } : {}),
      };

      const newMarks = { ...row.marks, [subCode]: newBd.total };
      const newBreakdown = { ...row.subjectBreakdown, [subCode]: newBd };

      const evaluated = evaluateBulkStudentRow({
        grade: selectedGrade,
        groupBn: row.group,
        optionalSubject: row.optionalSubject,
        subjects,
        marks: newMarks,
        subjectBreakdown: newBreakdown,
        passMode: activePassMode,
      });

      return {
        ...row,
        marks: newMarks,
        subjectBreakdown: newBreakdown,
        totalObtained: evaluated.totalObtained,
        totalFull: evaluated.totalFull,
        gpa: evaluated.gpa,
        grade: evaluated.grade,
        hasFailed: evaluated.hasFailed,
      };
    });

    setStudentRows(updatedRows);
    saveSingleSubjectToStorage(subCode, updatedRows);
  };

  const flushPendingCloudSync = useCallback(async (extraKeys: string[] = []): Promise<boolean> => {
    if (cloudSyncTimerRef.current) {
      clearTimeout(cloudSyncTimerRef.current);
      cloudSyncTimerRef.current = null;
    }
    extraKeys.forEach((k) => pendingCloudKeysRef.current.add(k));
    const batch = Array.from(pendingCloudKeysRef.current);
    pendingCloudKeysRef.current.clear();
    if (batch.length === 0) return true;

    stampMarkKeysSaved(batch);
    setIsSavingCloud(true);
    try {
      const { firebaseSyncService } = await import('@/services/firebaseSyncService');
      const res = await firebaseSyncService.syncMarksKeysToCloudDetailed(batch);
      if (res.ok) {
        setSyncStatus({
          ok: true,
          text: `✅ ফলাফল সফলভাবে Firebase ক্লাউডে সেভ হয়েছে (${batch.length}টি শীট সিঙ্ক সম্পন্ন)`,
        });
        return true;
      }
      const why =
        res.reason === 'login'
          ? 'ক্লাউড সেশন বিচ্ছিন্ন হয়েছে — পাশে "পুনরায় লগইন করুন" বাটনে চাপ দিন'
          : res.reason === 'offline'
            ? 'ইন্টারনেট নেই — অনলাইন হলেই স্বয়ংক্রিয়ভাবে ক্লাউডে উঠবে'
            : res.reason === 'permission'
              ? 'ক্লাউড লেখার অনুমতি মেলেনি'
              : res.reason === 'timeout'
                ? 'নেটওয়ার্ক ধীরগতির কারণে সময় বেশি লেগেছে — আবার চেষ্টা করা হবে'
                : 'সাময়িক সংযোগ ত্রুটি — ব্যাকগ্রাউন্ডে আবার চেষ্টা করা হবে';
      setSyncStatus({
        ok: false,
        needsLogin: res.reason === 'login',
        text: `⚠️ নম্বর ডিভাইসে সেভ হয়েছে, ক্লাউডে পাঠানো যায়নি (${why})`,
      });
      return false;
    } catch {
      setSyncStatus({
        ok: false,
        text: '⚠️ নম্বর ডিভাইসে সেভ হয়েছে, ক্লাউডে পাঠানো যায়নি (স্বয়ংক্রিয়ভাবে আবার চেষ্টা করা হবে)',
      });
      return false;
    } finally {
      setIsSavingCloud(false);
    }
  }, []);

  // Flush any pending mark edits immediately if user navigates away (e.g. clicks "টেবুলেশন শীট ↗") or hides tab
  useEffect(() => {
    const flushIfPending = () => {
      if (pendingCloudKeysRef.current.size > 0) {
        void flushPendingCloudSync();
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
  }, [flushPendingCloudSync]);

  const queueCloudSync = (keys: string[]) => {
    if (keys.length === 0) return;
    stampMarkKeysSaved(keys);
    keys.forEach((k) => pendingCloudKeysRef.current.add(k));
    if (cloudSyncTimerRef.current) clearTimeout(cloudSyncTimerRef.current);
    cloudSyncTimerRef.current = setTimeout(() => {
      void flushPendingCloudSync();
    }, 650);
  };

  // Save changes to localStorage using canonical keys (2-4 keys per subject instead of 57x alias copies)
  const saveSingleSubjectToStorage = (
    subCode: string,
    currentRows: StudentBulkRow[],
    options?: { deferCloudFlush?: boolean }
  ): string[] => {
    const subObj = subjects.find((s) => s.code === subCode);
    if (!subObj) return [];

    const subName = subObj.name;
    const isRel =
      subCode === 'REL-111' ||
      ['111', '112', '113', '114'].includes(String(subCode)) ||
      subName.includes('ধর্ম') ||
      subName.toLowerCase().includes('islam') ||
      subName.toLowerCase().includes('hindu') ||
      subName.toLowerCase().includes('buddh') ||
      subName.toLowerCase().includes('christ');

    const buildMarkItem = (r: StudentBulkRow) => {
      const bd: SubjectMarkBreakdown = r.subjectBreakdown?.[subCode] || {
        cq: r.marks[subCode] || 0,
        mcq: 0,
        practical: 0,
        total: r.marks[subCode] || 0,
      };
      const tot = bd.total || r.marks[subCode] || 0;
      return {
        id: r.id,
        roll: r.roll,
        name: r.name,
        religion: r.religion,
        written: bd.cq || 0,
        mcq: bd.mcq || 0,
        practical: bd.practical || 0,
        total: tot,
        ...(bd.cqStatus ? { writtenStatus: bd.cqStatus } : {}),
        ...(bd.mcqStatus ? { mcqStatus: bd.mcqStatus } : {}),
        ...(bd.practicalStatus ? { practicalStatus: bd.practicalStatus } : {}),
        ...(bd.totalStatus ? { totalStatus: bd.totalStatus } : {}),
      };
    };

    const enqueueGroup = enqueueGroupForGrade(selectedGrade, selectedGroup);
    const writtenAll: string[] = [];

    if (isRel) {
      const relBuckets: Array<{
        rel: ReligionType;
        code: string;
        name: string;
        alwaysSave?: boolean;
      }> = [
        { rel: 'Muslim', code: '111', name: MUSLIM_RELIGION_SUBJECT_NAME, alwaysSave: true },
        { rel: 'Hindu', code: '112', name: HINDU_RELIGION_SUBJECT_NAME, alwaysSave: true },
        { rel: 'Buddhist', code: '113', name: BUDDHIST_RELIGION_SUBJECT_NAME },
        { rel: 'Christian', code: '114', name: CHRISTIAN_RELIGION_SUBJECT_NAME },
      ];

      for (const bucket of relBuckets) {
        const bucketRows = currentRows.filter((r) => r.religion === bucket.rel).map(buildMarkItem);
        if (!bucket.alwaysSave && bucketRows.length === 0) continue;

        const canonicalKeys = canonicalMarkKeysForSubject({
          exam: selectedExam,
          grade: selectedGrade,
          branch: selectedBranch,
          selectedGroup,
          subjectCode: bucket.code,
          subjectName: bucket.name,
        });
        const relAliases = getReligionSubjectKeys(bucket.rel);
        const allCandidateKeys = candidateMarkKeys(
          selectedExam,
          selectedGrade,
          selectedBranch,
          selectedGroup,
          [bucket.code, bucket.name, ...relAliases.names, ...relAliases.codes]
        );
        const { writtenKeys } = writeCanonicalSubjectMarksToStorage({
          canonicalKeys,
          allCandidateKeysForSubject: allCandidateKeys,
          jsonValue: JSON.stringify(bucketRows),
        });
        writtenAll.push(...writtenKeys);

        if (bucketRows.length > 0) {
          const entityId = `${selectedExam}-${selectedGrade}-${selectedBranch}-${bucket.name}`;
          syncQueueService
            .enqueue('exam_mark', entityId, 'UPDATE', {
              examId: selectedExam,
              grade: selectedGrade,
              branch: selectedBranch,
              group: enqueueGroup,
              subject: bucket.name,
              subjectCode: bucket.code,
              marksCount: bucketRows.length,
              marks: bucketRows,
            })
            .catch(() => {});
        }
      }
    } else {
      const markArray = currentRows.map(buildMarkItem);
      const jsonVal = JSON.stringify(markArray);

      const canonicalKeys = canonicalMarkKeysForSubject({
        exam: selectedExam,
        grade: selectedGrade,
        branch: selectedBranch,
        selectedGroup,
        subjectCode: subCode,
        subjectName: subName,
      });
      const aliases = getAllSubjectAliases(subName || subCode);
      const allCandidateKeys = candidateMarkKeys(
        selectedExam,
        selectedGrade,
        selectedBranch,
        selectedGroup,
        [subCode, subName, ...aliases.names, ...aliases.codes]
      );

      const { writtenKeys } = writeCanonicalSubjectMarksToStorage({
        canonicalKeys,
        allCandidateKeysForSubject: allCandidateKeys,
        jsonValue: jsonVal,
      });
      writtenAll.push(...writtenKeys);

      const entityId = `${selectedExam}-${selectedGrade}-${selectedBranch}-${subName || subCode}`;
      syncQueueService
        .enqueue('exam_mark', entityId, 'UPDATE', {
          examId: selectedExam,
          grade: selectedGrade,
          branch: selectedBranch,
          group: enqueueGroup,
          subject: subName,
          subjectCode: subCode,
          marksCount: markArray.length,
          marks: markArray,
        })
        .catch(() => {});
    }

    const now = new Date();
    try {
      localStorage.setItem(
        'sms_last_mark_save',
        `${now.toLocaleDateString('bn-BD')} ${now.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })}`
      );
    } catch {}

    if (!options?.deferCloudFlush && writtenAll.length > 0) {
      queueCloudSync(writtenAll);
    }
    return writtenAll;
  };

  // Bulk Save All Subjects — immediate awaited cloud commit (no 800ms timer drop on navigation)
  const handleSaveAll = async () => {
    const keysToSync: string[] = [];
    subjects.forEach((sub) => {
      if (canEditSubject(sub.name)) {
        const written = saveSingleSubjectToStorage(sub.code, studentRows, {
          deferCloudFlush: true,
        });
        keysToSync.push(...written);
      }
    });
    setSyncStatus({ ok: true, text: '⏳ নম্বর Firebase ক্লাউডে সেভ হচ্ছে...' });
    await flushPendingCloudSync(keysToSync);
  };

  // Download Sample CSV / Excel Template
  const handleDownloadCsvTemplate = (type: 'breakdown' | 'total' = 'breakdown') => {
    const headerCols: string[] = ['Roll', 'Name', 'Religion'];

    if (type === 'breakdown') {
      subjects.forEach((s) => {
        const flags = resolveSubjectComponentFlags(s);
        if (!flags.isMultiPart) {
          headerCols.push(`${s.name} (CQ)`);
        } else {
          if (flags.hasCq) headerCols.push(`${s.name} (CQ)`);
          if (flags.hasMcq) headerCols.push(`${s.name} (MCQ)`);
          if (flags.hasPr) headerCols.push(`${s.name} (Practical)`);
        }
      });
    } else {
      subjects.forEach((s) => headerCols.push(`${s.name} (Total)`));
    }

    const header = headerCols.map(c => `"${c}"`).join(',');

    const sampleGroupLabel = isClass9or10
      ? selectedGroup === 'science'
        ? 'বিজ্ঞান'
        : selectedGroup === 'humanities'
          ? 'মানবিক'
          : 'ব্যবসায় শিক্ষা'
      : 'সাধারণ';

    const sourceRows: StudentBulkRow[] =
      studentRows.length > 0
        ? studentRows
        : [
            {
              id: 'sample-1',
              roll: '01',
              name: 'নমুনা শিক্ষার্থী ১',
              religion: 'Islam' as ReligionType,
              group: sampleGroupLabel,
              marks: {},
              subjectBreakdown: {},
              totalObtained: 0,
              totalFull: 0,
              gpa: 0,
              grade: 'F',
              hasFailed: false,
            },
            {
              id: 'sample-2',
              roll: '02',
              name: 'নমুনা শিক্ষার্থী ২',
              religion: 'Islam' as ReligionType,
              group: sampleGroupLabel,
              marks: {},
              subjectBreakdown: {},
              totalObtained: 0,
              totalFull: 0,
              gpa: 0,
              grade: 'F',
              hasFailed: false,
            },
          ];

    const body = sourceRows.map(r => {
      const rowCols: string[] = [`"${r.roll}"`, `"${r.name}"`, `"${r.religion}"`];
      if (type === 'breakdown') {
        subjects.forEach((s) => {
          const bd: SubjectMarkBreakdown = r.subjectBreakdown?.[s.code] || { cq: 0, mcq: 0, practical: 0, total: r.marks[s.code] || 0 };
          const flags = resolveSubjectComponentFlags(s);
          if (!flags.isMultiPart) {
            rowCols.push(bd.totalStatus || bd.cqStatus || String(bd.total || bd.cq || r.marks[s.code] || 0));
          } else {
            if (flags.hasCq) rowCols.push(bd.cqStatus || String(bd.cq || 0));
            if (flags.hasMcq) rowCols.push(bd.mcqStatus || String(bd.mcq || 0));
            if (flags.hasPr) rowCols.push(bd.practicalStatus || String(bd.practical || 0));
          }
        });
      } else {
        subjects.forEach(s => {
          const bd = r.subjectBreakdown?.[s.code];
          rowCols.push(bd?.totalStatus || String(r.marks[s.code] || 0));
        });
      }
      return rowCols.join(',');
    }).join('\n');

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + encodeURIComponent(header + '\n' + body);
    const scopeSlug = isClass9or10
      ? `${selectedGrade}_${selectedGroup}`
      : `${selectedGrade}_Section_${selectedBranch}`;
    const link = document.createElement('a');
    link.setAttribute('href', csvContent);
    link.setAttribute('download', `Bulk_Marks_${scopeSlug}_${type}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Upload & Parse CSV / Excel File
  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;

      const csvRows = parseCsvRows(text);
      if (csvRows.length <= 1) {
        setSyncStatus({ ok: false, text: '⚠️ CSV ফাইলে নম্বরের সারি পাওয়া যায়নি' });
        return;
      }

      const headers = csvRows[0];
      // Roll column by header name when present, else first column.
      const rollCol = Math.max(0, headers.findIndex(h => /roll|রোল/i.test(h)));
      const nameCol = headers.findIndex(h => /name|নাম/i.test(h));
      const updatedRows = [...studentRows];
      let matchedCount = 0;
      const unmatchedRolls: string[] = [];

      for (let i = 1; i < csvRows.length; i++) {
        const parts = csvRows[i];
        const roll = parts[rollCol] ?? '';
        // Excel re-saving the template turns quoted "01" into 1 (and rolls
        // may be Bengali digits): match by normalized number, not exact
        // string, or rolls 1-9 silently never import.
        const normRoll = normalizeRollNumber(roll);
        if (!normRoll) continue; // blank / repeated header row
        let rowIdx = updatedRows.findIndex(r => normalizeRollNumber(r.roll) === normRoll);
        if (rowIdx === -1 && nameCol >= 0 && parts[nameCol]) {
          const nm = parts[nameCol].trim().toLowerCase();
          rowIdx = updatedRows.findIndex(r => r.name.trim().toLowerCase() === nm);
        }
        if (rowIdx === -1) unmatchedRolls.push(roll);

        if (rowIdx !== -1) {
          const row = updatedRows[rowIdx];
          const newMarks = { ...row.marks };
          const newBreakdown = { ...row.subjectBreakdown };

          let csvHadBreakdownComponent = false;
          subjects.forEach((sub) => {
            const flags = resolveSubjectComponentFlags(sub);
            let cqVal = 0;
            let mcqVal = 0;
            let prVal = 0;
            let totalVal = 0;
            let cqSt: MarkSpecialStatus | null = null;
            let mcqSt: MarkSpecialStatus | null = null;
            let prSt: MarkSpecialStatus | null = null;
            let totSt: MarkSpecialStatus | null = null;
            let foundPartHeader = false;
            let foundTotalHeader = false;

            headers.forEach((h, hIdx) => {
              const matchedKind = matchBulkCsvHeaderToSubject(h, sub);
              if (!matchedKind) return;
              const rawCell = parts[hIdx];
              if (matchedKind === 'mcq') {
                foundPartHeader = true;
                const parsed = parseMarkCellInput(rawCell, flags.mcqMax);
                mcqVal = parsed.numeric;
                mcqSt = parsed.status;
                csvHadBreakdownComponent = true;
              } else if (matchedKind === 'cq') {
                foundPartHeader = true;
                const parsed = parseMarkCellInput(rawCell, flags.cqMax);
                cqVal = parsed.numeric;
                cqSt = parsed.status;
                if (flags.isMultiPart) csvHadBreakdownComponent = true;
              } else if (matchedKind === 'practical') {
                foundPartHeader = true;
                const parsed = parseMarkCellInput(rawCell, flags.prMax);
                prVal = parsed.numeric;
                prSt = parsed.status;
                csvHadBreakdownComponent = true;
              } else {
                foundTotalHeader = true;
                const parsed = parseMarkCellInput(rawCell, sub.fullMarks || 100);
                totalVal = parsed.numeric;
                totSt = parsed.status;
              }
            });

            if (foundPartHeader || foundTotalHeader) {
              if (foundPartHeader) {
                const calculatedTotal = cqVal + mcqVal + prVal;
                const summary = summarizeSubjectComponentStatuses([
                  { enabled: flags.hasCq, status: cqSt, numeric: cqVal },
                  { enabled: flags.hasMcq, status: mcqSt, numeric: mcqVal },
                  { enabled: flags.hasPr, status: prSt, numeric: prVal },
                ]);
                newMarks[sub.code] = calculatedTotal;
                newBreakdown[sub.code] = {
                  cq: flags.hasCq ? cqVal : 0,
                  mcq: mcqVal,
                  practical: prVal,
                  total: calculatedTotal,
                  ...(flags.hasCq && cqSt ? { cqStatus: cqSt } : {}),
                  ...(flags.hasMcq && mcqSt ? { mcqStatus: mcqSt } : {}),
                  ...(flags.hasPr && prSt ? { practicalStatus: prSt } : {}),
                  ...(summary.totalStatus ? { totalStatus: summary.totalStatus } : {}),
                };
              } else {
                newMarks[sub.code] = totSt ? 0 : totalVal;
                newBreakdown[sub.code] = totSt
                  ? {
                      cq: 0,
                      mcq: 0,
                      practical: 0,
                      total: 0,
                      ...(flags.hasCq ? { cqStatus: totSt } : {}),
                      ...(flags.hasMcq ? { mcqStatus: totSt } : {}),
                      ...(flags.hasPr ? { practicalStatus: totSt } : {}),
                      totalStatus: totSt,
                    }
                  : {
                      cq: flags.hasCq ? totalVal : 0,
                      mcq: 0,
                      practical: 0,
                      total: totalVal,
                    };
              }
            }
          });

          const evaluated = evaluateBulkStudentRow({
            grade: selectedGrade,
            groupBn: row.group,
            optionalSubject: row.optionalSubject,
            subjects,
            marks: newMarks,
            subjectBreakdown: newBreakdown,
            passMode: csvHadBreakdownComponent ? 'curriculum' : 'total',
          });

          updatedRows[rowIdx] = {
            ...row,
            marks: newMarks,
            subjectBreakdown: newBreakdown,
            totalObtained: evaluated.totalObtained,
            totalFull: evaluated.totalFull,
            gpa: evaluated.gpa,
            grade: evaluated.grade,
            hasFailed: evaluated.hasFailed,
          };
          matchedCount++;
        }
      }

      setStudentRows(updatedRows);
      const csvKeys: string[] = [];
      subjects.forEach((sub) => {
        if (canEditSubject(sub.name)) {
          csvKeys.push(
            ...saveSingleSubjectToStorage(sub.code, updatedRows, { deferCloudFlush: true })
          );
        }
      });
      setSyncStatus({
        ok: unmatchedRolls.length === 0,
        text:
          unmatchedRolls.length === 0
            ? `⏳ CSV থেকে ${matchedCount} জন শিক্ষার্থীর নম্বর যোগ হয়েছে — Firebase ক্লাউডে সেভ হচ্ছে...`
            : `⚠️ ${matchedCount} জনের নম্বর যোগ হয়েছে (ক্লাউডে সেভ হচ্ছে); এই রোলগুলো মেলেনি: ${unmatchedRolls.slice(0, 15).join(', ')}`,
      });
      void flushPendingCloudSync(csvKeys).then((cloudOk) => {
        if (cloudOk && unmatchedRolls.length > 0) {
          setSyncStatus({
            ok: false,
            text: `✅ ${matchedCount} জনের নম্বর ক্লাউডে সেভ হয়েছে; তবে এই রোলগুলো তালিকায় মেলেনি: ${unmatchedRolls.slice(0, 15).join(', ')}`,
          });
        }
      });
    };

    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
  };

  const filteredRows = studentRows.filter(r =>
    r.name.toLowerCase().includes(searchQuery.toLowerCase()) || r.roll.includes(searchQuery)
  );

  const gradeNameBn = selectedGrade === '6th' ? '৬ষ্ঠ শ্রেণি' : selectedGrade === '7th' ? '৭ম শ্রেণি' : selectedGrade === '8th' ? '৮ম শ্রেণি' : selectedGrade === '9th' ? '৯ম শ্রেণি' : '১০ম শ্রেণি';

  if (!mounted || !session) {
    return <div className="p-8 text-center text-slate-400 font-bold">বাল্ক মার্ক এন্ট্রি লোড হচ্ছে...</div>;
  }

  return (
    <div className="space-y-6 pb-12 print:p-0 print:space-y-0">

      {/* 🔗 DIRECT MODULE NAVIGATION LINKS BAR */}
      <div className="flex items-center justify-between gap-2 p-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl text-xs font-black overflow-x-auto print:hidden">
        <div className="flex items-center gap-2">
          <Link
            href="/dashboard/exam/mark-entry"
            className="px-3.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-[#0B5D3B] dark:text-emerald-300 rounded-xl transition flex items-center gap-1.5 border border-slate-200 dark:border-slate-800"
          >
            <Edit3 size={14} /> বিষয়ভিত্তিক নম্বর এন্ট্রি (CQ/MCQ/Pr) ↗
          </Link>
          <span className="px-3.5 py-1.5 bg-[#0B5D3B] text-white rounded-xl flex items-center gap-1.5 shadow-sm">
            <FileSpreadsheet size={14} /> 📊 বাল্ক ফলাফল এন্ট্রি (Spreadsheet Matrix)
          </span>
          <Link
            href="/dashboard/exam/tabulation"
            className="px-3.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-[#0B5D3B] dark:text-emerald-300 rounded-xl transition flex items-center gap-1.5 border border-slate-200 dark:border-slate-800"
          >
            <FileText size={14} /> টেবুলেশন শীট ↗
          </Link>
          <Link
            href="/dashboard/exam/rank-result"
            className="px-3.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-[#0B5D3B] dark:text-emerald-300 rounded-xl transition flex items-center gap-1.5 border border-slate-200 dark:border-slate-800"
          >
            <Award size={14} /> মেধা তালিকা ↗
          </Link>
        </div>
      </div>

      {/* TOP ACTIONS (Clean & Compact) */}
      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
        {(isClass9or10 || classHasAnyBreakdown) && (
          <button
            onClick={() => handleDownloadCsvTemplate('breakdown')}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-xl font-bold text-xs border border-slate-200 dark:border-slate-800 transition cursor-pointer"
            title="CQ, MCQ & Pr সহ বিস্তারিত নমুনা ফাইল ডাউনলোড"
          >
            <Download size={14} /> CQ/MCQ/Pr CSV
          </button>
        )}

        <button
          onClick={() => handleDownloadCsvTemplate('total')}
          className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-xl font-bold text-xs border border-slate-200 dark:border-slate-800 transition cursor-pointer"
          title="সাধারণ মোট নম্বর নমুনা ফাইল ডাউনলোড"
        >
          <Download size={14} /> মোট নম্বর CSV
        </button>

        <label className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 rounded-xl font-bold text-xs cursor-pointer transition">
          <Upload size={14} /> CSV আপলোড
          <input type="file" accept=".csv" onChange={handleCsvFileUpload} className="hidden" />
        </label>

        <button
          onClick={() => { void handleSaveAll(); }}
          disabled={isSavingCloud}
          className="flex items-center gap-1.5 px-4 py-2 bg-[#0B5D3B] hover:bg-[#08492e] disabled:opacity-60 text-white rounded-xl font-black text-xs shadow-xs transition transform active:scale-95 cursor-pointer"
        >
          <Save size={14} /> {isSavingCloud ? 'ক্লাউডে সেভ হচ্ছে...' : 'সেভ করুন'}
        </button>
      </div>

      {syncStatus && (
        <div className={`px-4 py-3 rounded-2xl text-xs font-bold border flex items-center justify-between gap-3 flex-wrap print:hidden ${syncStatus.ok ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800/60' : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/60'}`}>
          <span>{syncStatus.text}</span>
          {!syncStatus.ok && (
            <div className="flex items-center gap-2">
              {syncStatus.needsLogin && (
                <Link
                  href="/login"
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] transition"
                >
                  পুনরায় লগইন করুন →
                </Link>
              )}
              <button
                type="button"
                onClick={() => { void handleSaveAll(); }}
                disabled={isSavingCloud}
                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-[11px] transition cursor-pointer"
              >
                আবার চেষ্টা করুন
              </button>
            </div>
          )}
        </div>
      )}

      {/* FILTER & SELECTOR CONTROLS */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-bold">

          <div>
            <label htmlFor="df-25198c-1" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">১. পরীক্ষা (Exam)</label>
            <select id="df-25198c-1"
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

          <div>
            <label htmlFor="df-25198c-2" className="block text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase mb-1">২. শ্রেণি (Class)</label>
            <select id="df-25198c-2"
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

          <div>
            <label htmlFor="df-25198c-3" className="block text-[11px] font-extrabold text-[#0B5D3B] dark:text-emerald-300 uppercase mb-1">
              {isClass9or10 ? '৩. বিভাগ / গ্রুপ (Department / Group)' : '৩. শাখা (Section)'}
            </label>
            <select id="df-25198c-3"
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

        </div>
      </div>

      {/* SPREADSHEET MATRIX TABLE */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden space-y-4 p-5 print:hidden">

        {/* Table Top Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h3 className="text-xl font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <BookOpen className="text-[#0B5D3B] dark:text-emerald-400" size={18} />
              {gradeNameBn} ({selectedBranch}) — <span className="text-[#0B5D3B] dark:text-emerald-400">বাল্ক এন্ট্রি ম্যাট্রিক্স</span>
            </h3>
            <p className="text-xs text-slate-400 font-medium">মোট বিষয়: {subjects.length}টি | পরীক্ষা: {selectedExam}</p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {/* Mode Switcher Toggle — hidden in Class 6-8 when no subject has MCQ or Practical */}
            {(isClass9or10 || classHasAnyBreakdown) && (
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl border border-slate-200 dark:border-slate-800">
                <button
                  onClick={() => setEntryMode('breakdown')}
                  className={`px-3 py-1.5 rounded-xl font-extrabold text-xs transition flex items-center gap-1.5 ${
                    effectiveEntryMode === 'breakdown'
                      ? 'bg-[#0B5D3B] text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Layers size={14} /> 📝 CQ, MCQ & Practical আলাদা ঘর
                </button>
                <button
                  onClick={() => setEntryMode('total')}
                  className={`px-3 py-1.5 rounded-xl font-extrabold text-xs transition flex items-center gap-1.5 ${
                    effectiveEntryMode === 'total'
                      ? 'bg-[#0B5D3B] text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <SlidersHorizontal size={14} /> 📊 মোট নম্বর এন্ট্রি
                </button>
              </div>
            )}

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

        {/* Absent (A) & Missing (M) Quick Instruction Strip */}
        {(() => {
          let absentCells = 0;
          let missingCells = 0;
          studentRows.forEach((r) => {
            Object.values(r.subjectBreakdown || {}).forEach((bd) => {
              if (bd.cqStatus === 'A' || bd.mcqStatus === 'A' || bd.practicalStatus === 'A' || bd.totalStatus === 'A') {
                absentCells += 1;
              }
              if (bd.cqStatus === 'M' || bd.mcqStatus === 'M' || bd.practicalStatus === 'M' || bd.totalStatus === 'M') {
                missingCells += 1;
              }
            });
          });
          return (
            <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-700 dark:text-slate-300 font-semibold">
                💡 অনুপস্থিত থাকলে <strong className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 font-mono font-black">A</strong> এবং খাতা মিসিং থাকলে{' '}
                <strong className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-200 font-mono font-black">M</strong> লিখুন (CSV আপলোডেও A ও M সমর্থিত)। ফলাফল প্রকাশের আগে M-এর ঘরে ০ বা প্রাপ্ত নম্বর বসাতে হবে।
              </span>
              <div className="flex items-center gap-2">
                <span className={`px-2.5 py-0.5 rounded-full font-extrabold text-[11px] border ${absentCells > 0 ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700' : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-800'}`}>
                  Absent (A): {absentCells}টি বিষয়
                </span>
                <span className={`px-2.5 py-0.5 rounded-full font-extrabold text-[11px] border ${missingCells > 0 ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-700' : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-800'}`}>
                  Missing (M): {missingCells}টি বিষয়
                </span>
              </div>
            </div>
          );
        })()}

        {/* Matrix Table */}
        <div className="overflow-x-auto scrollbar-thin scrollbar-thumb-slate-300">
          <table className="w-full text-left text-xs border-collapse font-sans min-w-[1000px]">
            <thead>
              <tr className="bg-slate-900 text-white font-black uppercase text-[11px]">
                <th className="p-3 text-center w-14 sticky left-0 bg-slate-900 z-20">রোল</th>
                <th className="p-3 w-48 sticky left-14 bg-slate-900 z-20">শিক্ষার্থীর নাম</th>
                {subjects.map((sub) => {
                  const isRel = isReligionSubject(`${sub.code} ${sub.name}`);
                  const subRel = getSubjectReligion(sub.name);
                  const flags = resolveSubjectComponentFlags(sub);
                  const showBreakdownCols = effectiveEntryMode === 'breakdown' && flags.isMultiPart;
                  const colSpan = showBreakdownCols ? flags.activeParts + 1 : 1;

                  const isAllowed = canEditSubject(sub.name);

                  return (
                    <th key={sub.code} colSpan={colSpan} className={`p-2 text-center border-l border-slate-800 ${isAllowed ? 'bg-slate-900' : 'bg-slate-950/90 opacity-70'}`}>
                      <div className="flex items-center justify-center gap-1">
                        <div className="truncate max-w-[160px] font-black text-white">{sub.name}</div>
                        {!isAllowed && <span className="text-[11px]" title="এই বিষয়টি আপনার বরাদ্দকৃত নয় (লকড)">🔒</span>}
                      </div>
                      <div className="text-[11px] font-mono text-emerald-300 font-normal">
                        {isRel
                          ? sub.name.trim() === 'ধর্ম ও নৈতিক শিক্ষা'
                            ? '☪️ ১১১ · 🕉️ ১১২'
                            : subRel === 'Hindu'
                            ? '🕉️ হিন্দু (১১২)'
                            : '☪️ ইসলাম (১১১)'
                          : `max ${sub.fullMarks || 100}`}
                      </div>

                      {showBreakdownCols && (
                        <div className="flex items-center justify-around gap-1 mt-1 text-[11px] font-mono uppercase bg-slate-800 py-1 px-1 rounded text-amber-300">
                          {flags.hasCq && <span className="w-10 text-center font-bold">CQ</span>}
                          {flags.hasMcq && <span className="w-10 text-center font-bold">MCQ</span>}
                          {flags.hasPr && <span className="w-10 text-center font-bold">Pr</span>}
                          <span className="w-10 text-center font-bold text-emerald-300">মোট</span>
                        </div>
                      )}
                    </th>
                  );
                })}
                <th className="p-3 text-center border-l border-slate-800 w-20 bg-slate-800">মোট নম্বর</th>
                <th className="p-3 text-center w-16 bg-slate-800">GPA</th>
                <th className="p-3 text-center w-16 bg-slate-800">গ্রেড</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={subjects.length * 4 + 5} className="py-14 text-center">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center">
                        <UserX className="w-8 h-8 text-emerald-300" />
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 font-bold text-sm">এই শ্রেণি ও শাখায় কোনো শিক্ষার্থী নেই</p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800 transition">
                    {/* Roll - Sticky */}
                    <td className="p-2.5 text-center font-black font-mono text-slate-900 dark:text-white bg-white dark:bg-slate-900 sticky left-0 z-10 border-r border-slate-100 dark:border-slate-800">
                      {row.roll}
                    </td>

                    {/* Student Name & Religion Badge - Sticky */}
                    <td className="p-2.5 font-extrabold text-slate-900 dark:text-white bg-white dark:bg-slate-900 sticky left-14 z-10 border-r border-slate-100 dark:border-slate-800">
                      <div className="truncate max-w-[180px]">{row.name}</div>
                      <span className={`inline-block mt-0.5 text-[11px] font-bold px-1.5 py-0.2 rounded-full ${
                        row.religion === 'Hindu'
                          ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                      }`}>
                        {row.religion === 'Hindu' ? '🕉️ হিন্দু' : '☪️ মুসলিম'}
                      </span>
                    </td>

                    {/* Subject Input Cells */}
                    {subjects.map((sub) => {
                      const bd = row.subjectBreakdown?.[sub.code] || { cq: row.marks[sub.code] || 0, mcq: 0, practical: 0, total: row.marks[sub.code] || 0 };
                      const flags = resolveSubjectComponentFlags(sub);
                      const showBreakdownCols = effectiveEntryMode === 'breakdown' && flags.isMultiPart;
                      const subFull = sub.fullMarks || 100;
                      const isAllowed = canEditSubject(sub.name, row.religion);

                      if (showBreakdownCols) {
                        let placedFirstColBorder = false;
                        const nextCellBorder = () => {
                          if (!placedFirstColBorder) {
                            placedFirstColBorder = true;
                            return 'border-l border-slate-200 dark:border-slate-800';
                          }
                          return '';
                        };
                        return (
                          <React.Fragment key={sub.code}>
                            {/* CQ Input — only rendered when subject actually has CQ (omitted for Class 9-10 ICT) */}
                            {flags.hasCq && (
                              <td className={`p-1 text-center ${nextCellBorder()} ${isAllowed ? 'bg-slate-50/40 dark:bg-slate-950/40' : 'bg-slate-100/80 dark:bg-slate-800/80 opacity-60'}`}>
                                <input
                                  type="text"
                                  inputMode="text"
                                  maxLength={4}
                                  disabled={!isAllowed}
                                  value={formatMarkInputDisplay(bd.cq, bd.cqStatus)}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) => handleBreakdownCellMarkChange(row.id, sub.code, flags.cqMax, 'cq', e.target.value)}
                                  className={`w-10 px-1 py-1 border rounded-lg text-center font-black text-xs font-mono outline-none ${
                                    !isAllowed
                                      ? 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                                      : bd.cqStatus === 'M'
                                        ? 'border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 ring-1 ring-rose-300'
                                        : bd.cqStatus === 'A'
                                          ? 'border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200'
                                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25'
                                  }`}
                                  title={isAllowed ? `CQ max ${flags.cqMax} (অনুপস্থিত হলে A, খাতা মিসিং হলে M)` : 'এই বিষয়টি আপনার বরাদ্দকৃত নয় (লকড)'}
                                />
                              </td>
                            )}

                            {/* MCQ Input */}
                            {flags.hasMcq && (
                              <td className={`p-1 text-center ${nextCellBorder()} ${isAllowed ? 'bg-slate-50/40 dark:bg-slate-950/40' : 'bg-slate-100/80 dark:bg-slate-800/80 opacity-60'}`}>
                                <input
                                  type="text"
                                  inputMode="text"
                                  maxLength={4}
                                  disabled={!isAllowed}
                                  value={formatMarkInputDisplay(bd.mcq, bd.mcqStatus)}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) => handleBreakdownCellMarkChange(row.id, sub.code, flags.mcqMax, 'mcq', e.target.value)}
                                  className={`w-10 px-1 py-1 border rounded-lg text-center font-black text-xs font-mono outline-none ${
                                    !isAllowed
                                      ? 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                                      : bd.mcqStatus === 'M'
                                        ? 'border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 ring-1 ring-rose-300'
                                        : bd.mcqStatus === 'A'
                                          ? 'border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200'
                                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 focus:ring-2 focus:ring-amber-300'
                                  }`}
                                  title={isAllowed ? `MCQ max ${flags.mcqMax} (অনুপস্থিত হলে A, খাতা মিসিং হলে M)` : 'এই বিষয়টি আপনার বরাদ্দকৃত নয় (লকড)'}
                                />
                              </td>
                            )}

                            {/* Practical Input */}
                            {flags.hasPr && (
                              <td className={`p-1 text-center ${nextCellBorder()} ${isAllowed ? 'bg-slate-50/40 dark:bg-slate-950/40' : 'bg-slate-100/80 dark:bg-slate-800/80 opacity-60'}`}>
                                <input
                                  type="text"
                                  inputMode="text"
                                  maxLength={4}
                                  disabled={!isAllowed}
                                  value={formatMarkInputDisplay(bd.practical, bd.practicalStatus)}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) => handleBreakdownCellMarkChange(row.id, sub.code, flags.prMax, 'practical', e.target.value)}
                                  className={`w-10 px-1 py-1 border rounded-lg text-center font-black text-xs font-mono outline-none ${
                                    !isAllowed
                                      ? 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                                      : bd.practicalStatus === 'M'
                                        ? 'border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 ring-1 ring-rose-300'
                                        : bd.practicalStatus === 'A'
                                          ? 'border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200'
                                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 focus:ring-2 focus:ring-emerald-300'
                                  }`}
                                  title={isAllowed ? `Practical max ${flags.prMax} (অনুপস্থিত হলে A, খাতা মিসিং হলে M)` : 'এই বিষয়টি আপনার বরাদ্দকৃত নয় (লকড)'}
                                />
                              </td>
                            )}

                            {/* Calculated Total Cell */}
                            <td className={`p-1 text-center font-black font-mono text-xs border-r border-slate-200 dark:border-slate-800 w-10 ${
                              bd.cqStatus === 'M' || bd.mcqStatus === 'M' || bd.practicalStatus === 'M' || bd.totalStatus === 'M'
                                ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                                : bd.cqStatus === 'A' || bd.mcqStatus === 'A' || bd.practicalStatus === 'A' || bd.totalStatus === 'A'
                                  ? 'bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200'
                                  : 'bg-emerald-50/60 dark:bg-emerald-950/50 text-[#0B5D3B] dark:text-emerald-300'
                            }`}>
                              {formatTotalWithSpecialStatus(
                                bd.total,
                                summarizeSubjectComponentStatuses(
                                  [
                                    { enabled: flags.hasCq, status: bd.cqStatus, numeric: bd.cq },
                                    { enabled: flags.hasMcq, status: bd.mcqStatus, numeric: bd.mcq },
                                    { enabled: flags.hasPr, status: bd.practicalStatus, numeric: bd.practical },
                                  ],
                                  bd.totalStatus,
                                ),
                              )}
                            </td>
                          </React.Fragment>
                        );
                      } else {
                        // Single-box Input (Total mode OR single-component subject without MCQ/Practical)
                        const singleStatus = bd.totalStatus || bd.cqStatus || bd.mcqStatus || bd.practicalStatus;
                        return (
                          <td key={sub.code} className={`p-2 text-center border-l border-slate-100 dark:border-slate-800 ${isAllowed ? '' : 'bg-slate-100/80 dark:bg-slate-800/80 opacity-60'}`}>
                            <input
                              type="text"
                              inputMode="text"
                              maxLength={4}
                              disabled={!isAllowed}
                              value={formatMarkInputDisplay(row.marks[sub.code] || 0, singleStatus)}
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) => handleCellMarkChange(row.id, sub.code, subFull, e.target.value)}
                              className={`w-20 px-1.5 py-1.5 border rounded-xl text-center font-black text-xs font-mono outline-none transition ${
                                !isAllowed
                                  ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed'
                                  : singleStatus === 'M'
                                    ? 'bg-rose-50 dark:bg-rose-950/70 border-rose-400 dark:border-rose-700 text-rose-700 dark:text-rose-300 ring-1 ring-rose-300'
                                    : singleStatus === 'A'
                                      ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                                      : (row.marks[sub.code] || 0) === 0
                                        ? 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400 focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25'
                                        : (row.marks[sub.code] || 0) < subFull * 0.33
                                          ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25'
                                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25'
                              }`}
                              title={isAllowed ? `পূর্ণমান ${subFull} (অনুপস্থিত হলে A, খাতা মিসিং হলে M)` : 'এই বিষয়টি আপনার বরাদ্দকৃত নয় (লকড)'}
                            />
                          </td>
                        );
                      }
                    })}

                    {/* Total Obtained */}
                    <td className="p-2.5 text-center font-black font-mono text-[#0B5D3B] dark:text-emerald-300 text-xs border-l border-slate-100 dark:border-slate-800 bg-emerald-50/40 dark:bg-emerald-950/50">
                      {row.totalObtained}
                    </td>

                    {/* GPA */}
                    <td className={`p-2.5 text-center font-black font-mono text-xs ${
                      row.hasFailed ? 'text-rose-600 dark:text-rose-400 bg-rose-50/50 dark:bg-rose-950/50' : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/50'
                    }`}>
                      {row.gpa.toFixed(2)}
                    </td>

                    {/* Grade */}
                    <td className="p-2.5 text-center font-black">
                      <span className={`px-2 py-0.5 rounded-lg text-xs ${
                        row.hasFailed ? 'bg-rose-100 dark:bg-rose-900/40 text-rose-800 dark:text-rose-200' : 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200'
                      }`}>
                        {row.grade}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Save Bar */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <p className="text-slate-500 dark:text-slate-400 font-medium">
            💡 টিপস: বিষয়ভিত্তিক বিস্তারিত CQ, MCQ ও Practical নম্বরের জন্য <Link href="/dashboard/exam/mark-entry" className="text-[#0B5D3B] dark:text-emerald-400 font-bold underline">বিষয়ভিত্তিক মার্ক এন্ট্রি পেজ ↗</Link> এ ব্যবহার করতে পারেন।
          </p>

          <button
            onClick={handleSaveAll}
            className="px-6 py-2.5 bg-[#0B5D3B] hover:bg-[#08492e] text-white font-black rounded-2xl shadow-lg transition flex items-center justify-center gap-2"
          >
            <Save size={16} /> সকল নম্বর সংরক্ষণ করুন (Save All)
          </button>
        </div>

      </div>

    </div>
  );
}

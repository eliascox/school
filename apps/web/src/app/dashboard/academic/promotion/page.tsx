'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  GraduationCap,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Users,
  CheckSquare,
  Square,
  History,
  ShieldCheck,
  Award,
  CheckCheck,
  Search,
  X,
  Lock,
  AlertTriangle,
  ListOrdered,
  SlidersHorizontal,
  BookmarkCheck,
  RotateCcw,
  Trash2,
  Sparkles,
  Play,
} from 'lucide-react';
import { studentService, type Student } from '@/services/studentService';
import { examService, type ExamScopeSelector } from '@/services/examService';
import { resultService } from '@/services/resultService';
import { alumniService } from '@/services/alumniService';
import { auditTrailService } from '@/services/auditTrailService';
import {
  promotionSyncService,
  type PromotionHistoryLog,
} from '@/services/promotionSyncService';
import { computeUnifiedMeritRanking } from '@/lib/meritRankingUtils';
import { toBanglaDigits } from '@/lib/resultPortalUtils';
import { getSyncedExamSetup, useAcademicSetupSync } from '@/lib/academicSetupSync';
import { getStudentReligion } from '@/lib/religionUtils';
import {
  TOP_DOWN_PROMOTION_ORDER,
  getPromotionStep,
  computePromotionCounts,
  computeMeritSyncedRollMap,
  detectTargetClassCollision,
  buildSafeStagedBatch,
  filterPromotionStudents,
  normalizeGroupForMatch,
  type PromotionGradeKey,
  type PromotionRollMode,
  type PromotionStatusFilter,
  type PromotionMeritTier,
  type StagedPromotionBatch,
  type StudentPromotionItem,
} from '@/lib/promotionUtils';

const GRADE_SHORT_BN: Record<PromotionGradeKey, string> = {
  '6th': '৬ষ্ঠ',
  '7th': '৭ম',
  '8th': '৮ম',
  '9th': '৯ম',
  '10th': '১০ম',
};

function getScopeKeyForStudent(grade: PromotionGradeKey, section: string, group: string): string {
  if (grade === '9th' || grade === '10th') {
    return `${grade}__${normalizeGroupForMatch(group)}`;
  }
  return `${grade}__${String(section || 'A').trim().toUpperCase()}`;
}

export default function StudentPromotionPage() {
  const [mounted, setMounted] = useState(false);
  const [fromGrade, setFromGrade] = useState<PromotionGradeKey>('6th');
  const [sourceSession, setSourceSession] = useState<string>('২০২৬');
  const [targetSession, setTargetSession] = useState<string>('২০২৭');
  const [targetGroup, setTargetGroup] = useState<string>('বিজ্ঞান');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const { examOptions, defaultActiveExam } = useAcademicSetupSync(fromGrade);
  const [selectedExam, setSelectedExam] = useState<string>(() => getSyncedExamSetup().defaultActiveExam);
  const userPickedExamRef = useRef(false);

  // Table filters & roll policy (default to merit-synced ordering!)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<PromotionStatusFilter>('all');
  const [rollMode, setRollMode] = useState<PromotionRollMode>('merit');

  // Data, live sync versions & modal state
  const [students, setStudents] = useState<StudentPromotionItem[]>([]);
  const [allStudentsSnapshot, setAllStudentsSnapshot] = useState<Student[]>([]);
  const [promotionLogs, setPromotionLogs] = useState<PromotionHistoryLog[]>([]);
  const [stagedBatches, setStagedBatches] = useState<StagedPromotionBatch[]>([]);
  const [meritSyncMeta, setMeritSyncMeta] = useState<{
    isPreparedAny: boolean;
    ruleSummaryBn: string;
    approvedTotal: number;
    specialCount: number;
  }>({
    isPreparedAny: false,
    ruleSummaryBn: 'ডিফল্ট (শুধু উত্তীর্ণ)',
    approvedTotal: 0,
    specialCount: 0,
  });
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
  const [alertMsg, setAlertMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const currentStep = getPromotionStep(fromGrade);
  const toGrade = currentStep.toLabelBn;
  const targetGradeKey = currentStep.toKey;
  const isSourceUpperSecondary = fromGrade === '9th' || fromGrade === '10th';

  const loadLogsAndStaged = useCallback(() => {
    setPromotionLogs(promotionSyncService.getHistory());
    setStagedBatches(promotionSyncService.getStagedBatches());
  }, []);

  const loadStudents = useCallback(
    (grade: PromotionGradeKey, examName: string, srcSession: string) => {
      const allStudents = studentService.getAllStudents();
      setAllStudentsSnapshot(allStudents);

      const rawStudents = studentService.getStudentsByFilter(
        grade,
        undefined,
        undefined,
        srcSession,
      );

      const promotionHistory = promotionSyncService.getHistory().filter((l) => !l.rolledBackAt);

      const gradeBnShort = GRADE_SHORT_BN[grade];
      const isUpper = grade === '9th' || grade === '10th';

      // Group raw students by exact Rank-Result scope (Section for 6–8, Group for 9–10)
      const scopedGroups = new Map<
        string,
        {
          section: string;
          group: string;
          items: Array<{
            st: Student;
            roll: string;
            section: string;
            group: string;
            alreadyPromoted: boolean;
            evaluated: ReturnType<typeof resultService.calculateStudentResult>;
            hasMarks: boolean;
            totalObtained: number;
            totalFull: number;
            obtainedPercentage: number;
            gpaWithout4th: number;
            finalGPA: number;
            overallGrade: string;
            hasFailed: boolean;
            failedCount: number;
            status: 'Pass' | 'Fail' | 'Pending';
          }>;
        }
      >();

      rawStudents.forEach((st, idx) => {
        const sec = st.section || st.branch || 'A';
        const grp = st.group || 'সাধারণ';
        const cleanRoll = String(st.roll || String(idx + 1).padStart(2, '0')).trim();
        const scopeKey = getScopeKeyForStudent(grade, sec, grp);

        const alreadyPromoted = promotionHistory.some(
          (log) =>
            log.promotedIds &&
            log.promotedIds.includes(st.id) &&
            log.fromGradeKey === grade,
        );

        const studentProfile = {
          id: st.id,
          roll: cleanRoll,
          name: st.name,
          grade: st.grade || grade,
          gradeBn: gradeBnShort,
          section: sec,
          group: grp,
          optionalSubject: st.optionalSubject || '',
          religion: getStudentReligion(st as { religion?: string; name?: string }),
        };

        const evaluated = resultService.calculateStudentResult({
          examId: examName,
          student: studentProfile,
          grade: st.grade || grade,
          branch: sec,
          group: grp,
        });

        let hasMarks = false;
        let totalObtained = 0;
        let totalFull = 0;
        let obtainedPercentage = 0;
        let gpaWithout4th = 0;
        let finalGPA = 0;
        let overallGrade = '-';
        let hasFailed = false;
        let failedCount = 0;
        let status: 'Pass' | 'Fail' | 'Pending' = 'Pending';

        if (evaluated && evaluated.totalFullMarks > 0) {
          hasMarks = true;
          totalObtained = evaluated.totalObtainedMarks;
          totalFull = evaluated.totalFullMarks;
          obtainedPercentage =
            evaluated.obtainedPercentage ??
            Number(((totalObtained / totalFull) * 100).toFixed(2));
          gpaWithout4th = evaluated.gpaWithout4th;
          finalGPA = evaluated.gpa;
          overallGrade = evaluated.letterGrade || '-';
          hasFailed = !evaluated.isPassed;
          failedCount = evaluated.failedCount;
          status = evaluated.isPassed ? 'Pass' : 'Fail';
        } else if (st.gpa && !Number.isNaN(parseFloat(st.gpa)) && parseFloat(st.gpa) > 0) {
          const pGpa = parseFloat(st.gpa);
          finalGPA = pGpa;
          gpaWithout4th = pGpa;
          status = pGpa >= 1.0 ? 'Pass' : 'Fail';
          hasFailed = status === 'Fail';
          overallGrade =
            pGpa >= 5.0
              ? 'A+'
              : pGpa >= 4.0
                ? 'A'
                : pGpa >= 3.5
                  ? 'A-'
                  : pGpa >= 3.0
                    ? 'B'
                    : pGpa >= 2.0
                      ? 'C'
                      : pGpa >= 1.0
                        ? 'D'
                        : 'F';
        }

        if (!scopedGroups.has(scopeKey)) {
          scopedGroups.set(scopeKey, { section: sec, group: grp, items: [] });
        }
        scopedGroups.get(scopeKey)!.items.push({
          st,
          roll: cleanRoll,
          section: sec,
          group: grp,
          alreadyPromoted,
          evaluated,
          hasMarks,
          totalObtained,
          totalFull,
          obtainedPercentage,
          gpaWithout4th,
          finalGPA,
          overallGrade,
          hasFailed,
          failedCount,
          status,
        });
      });

      const mappedAll: StudentPromotionItem[] = [];
      let isPreparedAny = false;
      let approvedTotal = 0;
      let specialCount = 0;
      const ruleLabels: string[] = [];

      for (const [, bucket] of scopedGroups) {
        const scopeSelector: ExamScopeSelector = {
          grade,
          branchOrSection: isUpper ? bucket.group : bucket.section,
          group: isUpper ? bucket.group : 'সাধারণ',
        };
        const isPrepared = examService.isScopeRankPrepared(examName, scopeSelector);
        const publishMaxFail = examService.getExamPublishMaxFailCount(examName, scopeSelector);
        const specialIds = examService.getSpecialConsideredIds(
          examName,
          grade,
          bucket.section,
          bucket.group,
        );
        const specialSet = new Set(specialIds);

        if (isPrepared) {
          isPreparedAny = true;
          const scopeLabel = isUpper ? bucket.group : `শাখা ${bucket.section}`;
          const ruleText =
            publishMaxFail === null
              ? 'সকল শিক্ষার্থী'
              : publishMaxFail === 0
                ? 'সকল পাশ'
                : `পাস + ${toBanglaDigits(publishMaxFail)} ফেল`;
          ruleLabels.push(`${scopeLabel}: ${ruleText}`);
        }

        const rankingInput = bucket.items.map((item) => ({
          id: item.st.id,
          roll: item.roll,
          hasFailed: item.hasFailed,
          failedCount: item.failedCount,
          finalGPA: item.finalGPA,
          gpaWithout4th: item.gpaWithout4th,
          totalObtained: item.totalObtained,
          totalFull: item.totalFull,
          obtainedPercentage: item.obtainedPercentage,
          isConsidered: specialSet.has(item.st.id),
        }));

        const { meritById, tierById } = computeUnifiedMeritRanking(rankingInput, {
          publishMaxFailCount: isPrepared ? publishMaxFail : 0,
          specialConsideredIds: specialIds,
          tieBreaker: 'gpa_first',
        });

        for (const item of bucket.items) {
          const meritPosition = isPrepared ? (meritById.get(item.st.id) ?? null) : null;
          const rawTier = tierById.get(item.st.id);
          let meritTier: PromotionMeritTier = 'pending';
          if (item.status === 'Pending' && !item.hasMarks) {
            meritTier = 'pending';
          } else if (rawTier === 'passed') {
            meritTier = 'passed';
          } else if (rawTier === 'failed_tier') {
            meritTier = 'failed_tier';
          } else if (rawTier === 'special_approved') {
            meritTier = 'special_approved';
          } else {
            meritTier = 'withheld';
          }

          const isSpeciallyApproved = meritTier === 'special_approved' || specialSet.has(item.st.id);
          const isApprovedByMeritList =
            isPrepared &&
            (meritTier === 'passed' ||
              meritTier === 'failed_tier' ||
              meritTier === 'special_approved');

          if (isApprovedByMeritList) approvedTotal++;
          if (isSpeciallyApproved) specialCount++;

          const autoSelected = item.alreadyPromoted
            ? false
            : isPrepared
              ? isApprovedByMeritList
              : item.status !== 'Fail';

          mappedAll.push({
            id: item.st.id,
            roll: item.roll,
            name: item.st.name,
            grade: item.st.grade || grade,
            section: item.section,
            group: item.group,
            session: item.st.session || srcSession,
            gpa:
              item.status === 'Pending' && !item.hasMarks && item.finalGPA === 0
                ? '--'
                : item.finalGPA.toFixed(2),
            letterGrade: item.overallGrade,
            status: item.status,
            hasMarks: item.hasMarks,
            failedCount: item.failedCount,
            totalObtained: item.totalObtained,
            gpaWithout4th: item.gpaWithout4th,
            meritPosition,
            meritTier,
            isApprovedByMeritList,
            isSpeciallyApproved,
            selected: autoSelected,
            alreadyPromoted: item.alreadyPromoted,
          });
        }
      }

      // Sort display table by merit position first when prepared, otherwise roll asc
      mappedAll.sort((a, b) => {
        if (isPreparedAny) {
          const hasA = typeof a.meritPosition === 'number' && a.meritPosition > 0;
          const hasB = typeof b.meritPosition === 'number' && b.meritPosition > 0;
          if (hasA && hasB && a.meritPosition! !== b.meritPosition!) {
            return a.meritPosition! - b.meritPosition!;
          }
          if (hasA !== hasB) return hasA ? -1 : 1;
        }
        return parseInt(a.roll.replace(/\D/g, '') || '0', 10) - parseInt(b.roll.replace(/\D/g, '') || '0', 10);
      });

      setStudents(mappedAll);
      setMeritSyncMeta({
        isPreparedAny,
        ruleSummaryBn:
          ruleLabels.length > 0 ? ruleLabels.join(' · ') : 'মেধাতালিকা অপ্রস্তুত (শুধু উত্তীর্ণ)',
        approvedTotal,
        specialCount,
      });
    },
    [],
  );

  // Initial mount & live cross-module subscriptions
  useEffect(() => {
    setMounted(true);
    const snap = getSyncedExamSetup();
    setSelectedExam(snap.defaultActiveExam);
    loadLogsAndStaged();
    loadStudents('6th', snap.defaultActiveExam, '২০২৬');
  }, [loadStudents, loadLogsAndStaged]);

  useEffect(() => {
    if (!examOptions.includes(selectedExam)) {
      setSelectedExam(defaultActiveExam);
      loadStudents(fromGrade, defaultActiveExam, sourceSession);
    } else if (!userPickedExamRef.current && selectedExam !== defaultActiveExam) {
      setSelectedExam(defaultActiveExam);
      loadStudents(fromGrade, defaultActiveExam, sourceSession);
    }
  }, [examOptions, selectedExam, defaultActiveExam, fromGrade, sourceSession, loadStudents]);

  useEffect(() => {
    if (!mounted || typeof window === 'undefined') return;
    const refreshAll = () => {
      loadLogsAndStaged();
      loadStudents(fromGrade, selectedExam, sourceSession);
    };
    const unsubExams = examService.subscribe(refreshAll);
    const unsubStudents = studentService.subscribe(refreshAll);
    const unsubPromo = promotionSyncService.subscribe(loadLogsAndStaged);
    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === 'sms_students' ||
        e.key === 'sms_exam_setup' ||
        e.key === 'sms_promotion_history' ||
        e.key === 'sms_staged_promotions' ||
        e.key.startsWith('sms_marks_') ||
        e.key.startsWith('sms_special_considered_')
      ) {
        refreshAll();
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('sms_workspace_synced', refreshAll);
    window.addEventListener('sms_promotion_state_changed', loadLogsAndStaged);
    return () => {
      unsubExams();
      unsubStudents();
      unsubPromo();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('sms_workspace_synced', refreshAll);
      window.removeEventListener('sms_promotion_state_changed', loadLogsAndStaged);
    };
  }, [mounted, fromGrade, selectedExam, sourceSession, loadStudents, loadLogsAndStaged]);

  // Close confirmation modal on Escape
  useEffect(() => {
    if (!showConfirmModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowConfirmModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showConfirmModal]);

  const showAlert = (type: 'success' | 'error' | 'info', text: string) => {
    setAlertMsg({ type, text });
    setTimeout(() => setAlertMsg(null), 7000);
  };

  const handleGradeChange = (grade: PromotionGradeKey) => {
    setFromGrade(grade);
    setGroupFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
    loadStudents(grade, selectedExam, sourceSession);
  };

  const handleExamChange = (newExam: string) => {
    userPickedExamRef.current = true;
    setSelectedExam(newExam);
    loadStudents(fromGrade, newExam, sourceSession);
  };

  const handleSourceSessionChange = (nextSrc: string) => {
    setSourceSession(nextSrc);
    loadStudents(fromGrade, selectedExam, nextSrc);
  };

  // Top-down collision overview for all 5 classes
  const pipelineOverview = useMemo(() => {
    return TOP_DOWN_PROMOTION_ORDER.map((gradeKey) => {
      const step = getPromotionStep(gradeKey);
      const sourceCount = studentService.getStudentsByFilter(
        gradeKey,
        undefined,
        undefined,
        sourceSession,
      ).length;
      const collision = detectTargetClassCollision(
        allStudentsSnapshot,
        gradeKey,
        step.toKey,
        sourceSession,
        targetSession,
      );
      const staged = stagedBatches.find((b) => b.fromGrade === gradeKey) || null;
      return { gradeKey, step, sourceCount, collision, staged };
    });
  }, [allStudentsSnapshot, sourceSession, targetSession, stagedBatches]);

  const activeCollision = useMemo(
    () =>
      detectTargetClassCollision(
        allStudentsSnapshot,
        fromGrade,
        targetGradeKey,
        sourceSession,
        targetSession,
      ),
    [allStudentsSnapshot, fromGrade, targetGradeKey, sourceSession, targetSession],
  );

  const activeStagedBatch = useMemo(
    () => stagedBatches.find((b) => b.fromGrade === fromGrade) || null,
    [stagedBatches, fromGrade],
  );

  const groupScopedStudents = useMemo(
    () =>
      filterPromotionStudents(students, {
        groupFilter: isSourceUpperSecondary ? groupFilter : 'all',
      }),
    [students, isSourceUpperSecondary, groupFilter],
  );

  const visibleStudents = useMemo(
    () =>
      filterPromotionStudents(groupScopedStudents, {
        statusFilter,
        query: searchQuery,
      }),
    [groupScopedStudents, statusFilter, searchQuery],
  );

  const counts = useMemo(() => computePromotionCounts(groupScopedStudents), [groupScopedStudents]);

  const newRollPreviewMap = useMemo(
    () =>
      computeMeritSyncedRollMap(groupScopedStudents, rollMode, targetGradeKey, {
        sourceGrade: fromGrade,
        targetGroup: targetGradeKey === '9th' ? targetGroup : undefined,
      }),
    [groupScopedStudents, rollMode, targetGradeKey, fromGrade, targetGroup],
  );

  const visibleIdsSet = useMemo(() => new Set(visibleStudents.map((s) => s.id)), [visibleStudents]);

  const handleToggleSelectAllVisible = (checked: boolean) => {
    setStudents((prev) =>
      prev.map((s) =>
        !s.alreadyPromoted && visibleIdsSet.has(s.id) ? { ...s, selected: checked } : s,
      ),
    );
  };

  const handleSelectApprovedFromMerit = () => {
    setStudents((prev) =>
      prev.map((s) => {
        if (s.alreadyPromoted || !visibleIdsSet.has(s.id)) return s;
        if (meritSyncMeta.isPreparedAny) {
          return { ...s, selected: Boolean(s.isApprovedByMeritList) };
        }
        return { ...s, selected: s.status === 'Pass' };
      }),
    );
  };

  const handleSelectPassedOnly = () => {
    setStudents((prev) =>
      prev.map((s) => {
        if (s.alreadyPromoted || !visibleIdsSet.has(s.id)) return s;
        return { ...s, selected: s.status === 'Pass' };
      }),
    );
  };

  const handleToggleStudent = (id: string) => {
    setStudents((prev) =>
      prev.map((s) => (s.id === id && !s.alreadyPromoted ? { ...s, selected: !s.selected } : s)),
    );
  };

  const selectedPromotableStudents = useMemo(
    () => groupScopedStudents.filter((s) => s.selected && !s.alreadyPromoted),
    [groupScopedStudents],
  );

  const selectedTierBreakdown = useMemo(() => {
    let passed = 0;
    let allowedFail = 0;
    let special = 0;
    let unapprovedFail = 0;
    let pending = 0;
    for (const s of selectedPromotableStudents) {
      if (s.meritTier === 'passed' || s.status === 'Pass') passed++;
      else if (s.meritTier === 'failed_tier') allowedFail++;
      else if (s.meritTier === 'special_approved' || s.isSpeciallyApproved) special++;
      else if (s.status === 'Fail') unapprovedFail++;
      else pending++;
    }
    return { passed, allowedFail, special, unapprovedFail, pending };
  }, [selectedPromotableStudents]);

  // Save collision-free staged batch (NEVER mixes into old target class!)
  const handleSaveStagedBatch = () => {
    if (selectedPromotableStudents.length === 0) {
      return showAlert('error', 'খসড়া সংরক্ষণের জন্য অন্তত একজন শিক্ষার্থী নির্বাচন করুন।');
    }
    const batch = buildSafeStagedBatch({
      examTitle: selectedExam,
      fromGrade,
      toGrade,
      sourceSession,
      targetSession,
      rollMode,
      targetGroup: targetGradeKey === '9th' ? targetGroup : undefined,
      selectedStudents: selectedPromotableStudents,
      rollPreviewMap: newRollPreviewMap,
    });
    promotionSyncService.saveStagedBatch(batch);
    loadLogsAndStaged();
    showAlert(
      'info',
      `${currentStep.fromLabelBn} ➔ ${currentStep.toShortBn} (${targetSession}) এর ${toBanglaDigits(batch.entries.length)} জন শিক্ষার্থীর খসড়া ব্যাচ নিরাপদে সংরক্ষিত হয়েছে। বর্তমান ${currentStep.toShortBn}-এর সাথে কোনো শিক্ষার্থী মেশেনি!`,
    );
  };

  const handleApplyStagedBatch = (batch: StagedPromotionBatch) => {
    const ids = batch.entries.map((e) => e.studentId);
    if (ids.length === 0) return;

    const targetKey = getPromotionStep(batch.fromGrade).toKey;
    const collisionCheck = detectTargetClassCollision(
      studentService.getAllStudents(),
      batch.fromGrade,
      targetKey,
      batch.sourceSession,
      batch.targetSession,
    );
    if (collisionCheck.hasCollision) {
      return showAlert(
        'error',
        `টার্গেট শ্রেণি (${collisionCheck.targetGradeLabelBn})-এ এখনো ${toBanglaDigits(collisionCheck.blockingCount)} জন পুরোনো শিক্ষার্থী আছে। আগে ${collisionCheck.recommendedPreviousLabelBn} প্রমোশন করুন।`,
      );
    }

    const rollOverrides: Record<string, string> = {};
    const extraOverrides: Record<string, { section?: string; group?: string }> = {};
    for (const entry of batch.entries) {
      rollOverrides[entry.studentId] = entry.newRoll;
      extraOverrides[entry.studentId] = {
        section: entry.newSection,
        group: entry.newGroup,
      };
    }

    const res = studentService.promoteStudents(
      ids,
      targetKey,
      batch.targetSession,
      batch.targetGroup,
      batch.rollMode === 'merit' ? rollOverrides : undefined,
      extraOverrides,
    );

    if (res.success) {
      promotionSyncService.removeStagedBatch(batch.id);
      promotionSyncService.appendHistoryLog({
        id: `LOG-${Date.now()}`,
        timestamp: new Date().toLocaleString('bn-BD'),
        fromGrade: getPromotionStep(batch.fromGrade).fromShortBn,
        fromGradeKey: batch.fromGrade,
        toGrade: batch.toGrade,
        toGradeKey: targetKey,
        count: res.count,
        sourceSession: batch.sourceSession,
        session: batch.targetSession,
        examTitle: batch.examTitle,
        group: batch.targetGroup,
        rollMode: batch.rollMode,
        promotedIds: ids,
        rollbackSnapshots: res.rollbackSnapshots,
      });

      auditTrailService.addLog({
        action: 'STAGED_PROMOTION_APPLIED',
        category: 'Academic',
        details: `সংরক্ষিত খসড়া ব্যাচ কার্যকর: ${getPromotionStep(batch.fromGrade).fromLabelBn} ➔ ${batch.toGrade} (${batch.targetSession}): ${res.count} জন।`,
        performedBy: 'অ্যাডমিন',
        status: 'Success',
      });

      loadLogsAndStaged();
      loadStudents(fromGrade, selectedExam, sourceSession);
      showAlert('success', res.message);
    }
  };

  const handleOpenConfirmation = () => {
    if (selectedPromotableStudents.length === 0) {
      showAlert('error', 'অনুগ্রহ করে অন্তত একজন শিক্ষার্থী নির্বাচন করুন!');
      return;
    }
    setShowConfirmModal(true);
  };

  const handleConfirmExecutePromotion = () => {
    const selectedIds = selectedPromotableStudents.map((s) => s.id);
    if (selectedIds.length === 0) {
      setShowConfirmModal(false);
      return showAlert('error', 'অনুগ্রহ করে অন্তত একজন শিক্ষার্থী নির্বাচন করুন!');
    }

    const graduatingStudents =
      targetGradeKey === 'Alumni'
        ? studentService.getAllStudents().filter((s) => selectedIds.includes(s.id))
        : [];

    const groupOverride = targetGradeKey === '9th' ? targetGroup : undefined;
    const rollOverrides =
      rollMode === 'merit' && targetGradeKey !== 'Alumni' ? newRollPreviewMap : undefined;

    const res = studentService.promoteStudents(
      selectedIds,
      targetGradeKey,
      targetSession,
      groupOverride,
      rollOverrides,
    );

    setShowConfirmModal(false);

    if (res.success) {
      let archivedCount = 0;
      if (targetGradeKey === 'Alumni' && graduatingStudents.length > 0) {
        archivedCount = alumniService.archiveGraduatingStudents(
          graduatingStudents,
          targetSession,
          `এসএসসি ব্যাচ ${targetSession}`,
        );
      }

      // Clean up any outdated staged batch for this grade once executed
      promotionSyncService.removeStagedBatch(fromGrade);

      promotionSyncService.appendHistoryLog({
        id: `LOG-${Date.now()}`,
        timestamp: new Date().toLocaleString('bn-BD'),
        fromGrade: currentStep.fromShortBn,
        fromGradeKey: fromGrade,
        toGrade,
        toGradeKey: targetGradeKey,
        count: res.count,
        sourceSession,
        session: targetSession,
        examTitle: selectedExam,
        group: groupOverride,
        rollMode,
        promotedIds: selectedIds,
        rollbackSnapshots: res.rollbackSnapshots,
      });

      auditTrailService.addLog({
        action: 'STUDENTS_PROMOTED',
        category: 'Academic',
        details: `${currentStep.fromLabelBn} ➔ ${toGrade} (সেশন ${targetSession}): ${res.count} জন শিক্ষার্থী প্রমোশন সম্পন্ন (${rollMode === 'merit' ? 'মেধাক্রম রোল সিঙ্কড' : 'পূর্বের রোল বহাল'})।`,
        performedBy: 'অ্যাডমিন',
        status: 'Success',
      });

      loadLogsAndStaged();
      loadStudents(fromGrade, selectedExam, sourceSession);
      showAlert(
        'success',
        archivedCount > 0
          ? `${res.message} (${toBanglaDigits(archivedCount)} জন অ্যালুমনাই পোর্টালে সংরক্ষিত হয়েছে)`
          : res.message,
      );
    } else {
      showAlert('error', res.message);
    }
  };

  const handleRollbackLog = (log: PromotionHistoryLog) => {
    if (!log.rollbackSnapshots || log.rollbackSnapshots.length === 0) {
      return showAlert('error', 'এই পুরোনো ব্যাচে রোলব্যাক স্ন্যাপশট সংরক্ষিত নেই।');
    }
    const confirmed = window.confirm(
      `${log.fromGrade} ➔ ${log.toGrade} (${toBanglaDigits(log.count)} জন) প্রমোশনটি কি পূর্বের শ্রেণি, রোল ও সেশনে ফিরিয়ে নিতে চান?`,
    );
    if (!confirmed) return;

    const res = studentService.rollbackPromotionBatch(log.rollbackSnapshots);
    if (res.success) {
      promotionSyncService.markHistoryLogRolledBack(log.id);
      auditTrailService.addLog({
        action: 'PROMOTION_ROLLED_BACK',
        category: 'Academic',
        details: `প্রমোশন রোলব্যাক: ${log.fromGrade} ➔ ${log.toGrade} (${res.count} জন পূর্বাবস্থায় ফিরানো হয়েছে)।`,
        performedBy: 'অ্যাডমিন',
        status: 'Success',
      });
      loadLogsAndStaged();
      loadStudents(fromGrade, selectedExam, sourceSession);
      showAlert('info', res.message);
    } else {
      showAlert('error', res.message);
    }
  };

  if (!mounted) {
    return (
      <div className="p-10 text-center text-sm font-bold text-slate-400">
        প্রমোশন মডিউল লোড হচ্ছে...
      </div>
    );
  }

  const promotableVisible = visibleStudents.filter((s) => !s.alreadyPromoted);
  const allVisibleSelected =
    promotableVisible.length > 0 && promotableVisible.every((s) => s.selected);

  return (
    <div className="w-full pb-12 font-sans text-slate-900 dark:text-slate-100">
      {/* ─── SINGLE SLIM STICKY COMMAND BAR (h-14, flush under header) ─── */}
      <nav
        aria-label="প্রমোশন কমান্ড বার"
        className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 flex items-center justify-between gap-2 print:hidden"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-x-auto no-scrollbar py-1">
          {/* Session Pair */}
          <div className="inline-flex items-center gap-1 h-8.5 px-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 text-xs">
            <input
              type="text"
              value={sourceSession}
              onChange={(e) => handleSourceSessionChange(e.target.value)}
              aria-label="বর্তমান উৎস সেশন"
              className="w-11 bg-transparent font-extrabold font-mono text-slate-800 dark:text-white text-center outline-none focus:text-[#0B5D3B]"
            />
            <ArrowRight size={12} className="text-slate-400 shrink-0" />
            <input
              type="text"
              value={targetSession}
              onChange={(e) => setTargetSession(e.target.value)}
              aria-label="পরবর্তী লক্ষ্য সেশন"
              className="w-11 bg-transparent font-extrabold font-mono text-[#0B5D3B] dark:text-emerald-300 text-center outline-none"
            />
          </div>

          {/* Exam Selector */}
          <div className="inline-flex items-center gap-1.5 h-8.5 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 max-w-[200px]">
            <Award size={13} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
            <select
              value={selectedExam}
              onChange={(e) => handleExamChange(e.target.value)}
              aria-label="মূল্যায়ন পরীক্ষা"
              className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer truncate w-full"
            >
              {examOptions.map((title) => (
                <option key={title} value={title} className="bg-white dark:bg-slate-900">
                  {title}
                </option>
              ))}
            </select>
          </div>

          {/* Contextual Group Selector */}
          {targetGradeKey === '9th' ? (
            <div className="inline-flex items-center gap-1 h-8.5 px-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 shrink-0">
              <span className="text-[11px] font-bold text-[#0B5D3B] dark:text-emerald-300">৯ম:</span>
              <select
                value={targetGroup}
                onChange={(e) => setTargetGroup(e.target.value)}
                aria-label="৯ম শ্রেণির টার্গেট বিভাগ"
                className="bg-transparent text-xs font-extrabold text-emerald-950 dark:text-emerald-200 outline-none cursor-pointer"
              >
                <option value="বিজ্ঞান">বিজ্ঞান</option>
                <option value="মানবিক">মানবিক</option>
                <option value="ব্যবসায় শিক্ষা">ব্যবসায় শিক্ষা</option>
              </select>
            </div>
          ) : isSourceUpperSecondary ? (
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              aria-label="বিভাগ ফিল্টার"
              className="h-8.5 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none cursor-pointer shrink-0"
            >
              <option value="all">সকল বিভাগ</option>
              <option value="বিজ্ঞান">বিজ্ঞান</option>
              <option value="মানবিক">মানবিক</option>
              <option value="ব্যবসায় শিক্ষা">ব্যবসায় শিক্ষা</option>
            </select>
          ) : null}

          {/* Instant Search */}
          <div className="relative w-36 sm:w-48 shrink-0">
            <Search
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম বা রোল..."
              className="w-full h-8.5 pl-8 pr-6 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#0B5D3B] outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="সার্চ মুছুন"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Right Quick Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Link
            href="/dashboard/exam/rank-result"
            className="hidden md:inline-flex h-8.5 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-extrabold items-center gap-1 whitespace-nowrap hover:bg-emerald-100/70 transition"
            title="মেধাতালিকা ও অনুমোদিত ফেল-সীমা দেখতে/বদলাতে যান"
          >
            <Sparkles size={12} />
            <span>মেধাতালিকা সিঙ্ক</span>
          </Link>

          {promotionLogs.length > 0 && (
            <button
              type="button"
              onClick={() =>
                document.getElementById('promotion-logs')?.scrollIntoView({ behavior: 'smooth' })
              }
              className="h-8.5 px-2.5 rounded-xl bg-white hover:bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <History size={13} className="text-slate-500" />
              <span className="hidden sm:inline">ইতিহাস</span>
              <span className="px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-700 text-[10px] font-black">
                {toBanglaDigits(promotionLogs.length)}
              </span>
            </button>
          )}
        </div>
      </nav>

      <div className="max-w-[1600px] mx-auto px-3 sm:px-6 pt-4 space-y-3.5">
        {/* Feedback Alert Banner */}
        {alertMsg && (
          <div
            role="status"
            className={`px-4 py-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-between gap-3 border ${
              alertMsg.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                : alertMsg.type === 'info'
                  ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-200 border-teal-200 dark:border-teal-800'
                  : 'bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200 border-rose-200 dark:border-rose-800'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {alertMsg.type === 'error' ? (
                <AlertCircle size={17} className="text-rose-600 shrink-0" />
              ) : (
                <CheckCircle2 size={17} className="text-emerald-600 shrink-0" />
              )}
              <span>{alertMsg.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setAlertMsg(null)}
              className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="বার্তা বন্ধ করুন"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* ─── SAFE TOP-DOWN PROMOTION PIPELINE STEPPER (১০ম → ৯ম → ৮ম → ৭ম → ৬ষ্ঠ) ─── */}
        <section
          aria-label="নিরাপদ টপ-ডাউন প্রমোশন ক্রম"
          className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-2.5 shadow-2xs"
        >
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <span className="text-[10.5px] font-extrabold text-slate-500 dark:text-slate-400 px-2 whitespace-nowrap shrink-0 hidden lg:inline">
              নিরাপদ ক্রম:
            </span>
            {pipelineOverview.map(({ gradeKey, step, sourceCount, collision, staged }) => {
              const isActive = gradeKey === fromGrade;
              return (
                <button
                  key={gradeKey}
                  type="button"
                  onClick={() => handleGradeChange(gradeKey)}
                  className={`flex-1 min-w-[148px] px-3 py-2 rounded-xl border text-left transition-all cursor-pointer shrink-0 ${
                    isActive
                      ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-2xs'
                      : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-extrabold whitespace-nowrap">
                      {step.fromShortBn} ➔ {step.toKey === 'Alumni' ? 'পাস আউট' : step.toShortBn.replace(' শ্রেণি', '')}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-black tabular-nums ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700'
                      }`}
                    >
                      {toBanglaDigits(sourceCount)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[10px] font-bold">
                    {staged ? (
                      <span
                        className={`inline-flex items-center gap-0.5 ${
                          isActive ? 'text-amber-200' : 'text-teal-700 dark:text-teal-300'
                        }`}
                      >
                        <BookmarkCheck size={10} />
                        খসড়া {toBanglaDigits(staged.entries.length)} জন
                      </span>
                    ) : collision.hasCollision ? (
                      <span
                        className={`inline-flex items-center gap-0.5 ${
                          isActive ? 'text-amber-200' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        <AlertTriangle size={10} />
                        টার্গেটে {toBanglaDigits(collision.blockingCount)} জন
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-0.5 ${
                          isActive ? 'text-emerald-200' : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        <CheckCircle2 size={10} />
                        {step.toKey === 'Alumni' ? 'আর্কাইভ প্রস্তুত' : 'টার্গেট খালি ✓'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* ─── COLLISION GUARD BANNER (Protects Class 6 → 7 from mixing!) ─── */}
        {activeCollision.hasCollision && (
          <div
            role="alert"
            className="rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/95 dark:bg-amber-950/45 p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle size={16} />
              </div>
              <div className="space-y-0.5">
                <h4 className="text-xs sm:text-[13px] font-black text-amber-950 dark:text-amber-100">
                  শ্রেণি মিশ্রণ প্রতিরোধ সতর্কতা: {currentStep.toShortBn}-এ এখনো {sourceSession} সেশনের{' '}
                  {toBanglaDigits(activeCollision.blockingCount)} জন শিক্ষার্থী রয়েছে!
                </h4>
                <p className="text-[11.5px] font-semibold text-amber-900 dark:text-amber-200 leading-relaxed">
                  এখন সরাসরি প্রমোশন দিলে {currentStep.fromShortBn} ও {currentStep.toShortBn}-এর রোল একই তালিকায় মিশে যাবে। নিরাপদ সমাধান: আগে{' '}
                  <strong>{activeCollision.recommendedPreviousLabelBn}</strong> সম্পন্ন করুন, অথবা নিচের বাটন থেকে{' '}
                  <strong>{targetSession} খসড়া ব্যাচ</strong> হিসেবে আলাদা করে সংরক্ষণ করুন।
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 pl-0 lg:pl-2">
              {activeCollision.recommendedPreviousGrade && (
                <button
                  type="button"
                  onClick={() => handleGradeChange(activeCollision.recommendedPreviousGrade!)}
                  className="h-9 px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
                >
                  <ArrowRight size={13} />
                  <span>আগে {activeCollision.recommendedPreviousLabelBn}-এ যান</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveStagedBatch}
                disabled={counts.selected === 0}
                className="h-9 px-3.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-slate-800 disabled:opacity-45 text-[#0B5D3B] dark:text-emerald-300 border border-[#0B5D3B]/40 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
              >
                <BookmarkCheck size={13} />
                <span>খসড়া ব্যাচ ({targetSession}) সেভ করুন</span>
              </button>
            </div>
          </div>
        )}

        {/* ─── SAVED STAGED BATCH READY BANNER ─── */}
        {activeStagedBatch && (
          <div className="rounded-2xl border border-teal-300 dark:border-teal-800 bg-teal-50/90 dark:bg-teal-950/45 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <BookmarkCheck size={18} className="text-teal-700 dark:text-teal-300 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-black text-teal-950 dark:text-teal-100">
                  সংরক্ষিত খসড়া ব্যাচ প্রস্তুত: {currentStep.fromShortBn} ➔ {currentStep.toShortBn} ({activeStagedBatch.targetSession}) —{' '}
                  {toBanglaDigits(activeStagedBatch.entries.length)} জন শিক্ষার্থী
                </p>
                <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                  পরীক্ষা: {activeStagedBatch.examTitle} · সংরক্ষণের সময়: {activeStagedBatch.createdAt} ·{' '}
                  {activeCollision.hasCollision
                    ? `${currentStep.toShortBn} খালি হলে এক-ক্লিকে কার্যকর করা যাবে।`
                    : `${currentStep.toShortBn} এখন খালি — এক-ক্লিকে নিরাপদে কার্যকর করুন!`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!activeCollision.hasCollision && (
                <button
                  type="button"
                  onClick={() => handleApplyStagedBatch(activeStagedBatch)}
                  className="h-8.5 px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Play size={12} />
                  <span>ব্যাচ কার্যকর করুন</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  promotionSyncService.removeStagedBatch(activeStagedBatch.id);
                  loadLogsAndStaged();
                  showAlert('info', 'সংরক্ষিত খসড়া ব্যাচটি মুছে ফেলা হয়েছে।');
                }}
                className="h-8.5 px-3 rounded-xl bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 size={12} />
                <span>মুছুন</span>
              </button>
            </div>
          </div>
        )}

        {/* ─── MAIN STUDENT SELECTION TABLE CARD ─── */}
        <div
          id="promotion-table-section"
          className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden"
        >
          {/* Merit Sync Strip + Counters + Roll Mode */}
          <div className="px-4 sm:px-5 py-3 bg-slate-50/75 dark:bg-slate-950/50 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-extrabold ${
                  meritSyncMeta.isPreparedAny
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border-emerald-300/80 dark:border-emerald-700'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
                title={meritSyncMeta.ruleSummaryBn}
              >
                <Sparkles size={11} />
                <span>
                  {meritSyncMeta.isPreparedAny
                    ? `মেধাতালিকা সিঙ্কড ✓ (${toBanglaDigits(meritSyncMeta.approvedTotal)} অনুমোদিত)`
                    : 'মেধাতালিকা অপ্রস্তুত'}
                </span>
              </span>

              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  statusFilter === 'all'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <span>মোট</span>
                <span className="font-mono font-black">{toBanglaDigits(counts.total)}</span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'Pass' ? 'all' : 'Pass')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  statusFilter === 'Pass'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                }`}
              >
                <span>উত্তীর্ণ</span>
                <span className="font-mono font-black">{toBanglaDigits(counts.passed)}</span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'Fail' ? 'all' : 'Fail')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  statusFilter === 'Fail'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white dark:bg-slate-900 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                }`}
              >
                <span>অকৃতকার্য</span>
                <span className="font-mono font-black">{toBanglaDigits(counts.failed)}</span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'selected' ? 'all' : 'selected')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  statusFilter === 'selected'
                    ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                    : 'bg-emerald-50/80 dark:bg-emerald-950/50 text-[#0B5D3B] dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                }`}
              >
                <CheckCircle2 size={12} />
                <span>নির্বাচিত</span>
                <span className="font-mono font-black">{toBanglaDigits(counts.selected)}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {targetGradeKey !== 'Alumni' && (
                <div
                  className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold"
                  role="group"
                  aria-label="নতুন রোল নির্ধারণ নীতি"
                >
                  <button
                    type="button"
                    onClick={() => setRollMode('merit')}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer inline-flex items-center gap-1 ${
                      rollMode === 'merit'
                        ? 'bg-[#0B5D3B] text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <ListOrdered size={11} />
                    <span>মেধাক্রম রোল</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRollMode('keep')}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer inline-flex items-center gap-1 ${
                      rollMode === 'keep'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <SlidersHorizontal size={11} />
                    <span>পূর্বের রোল</span>
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1">
                {meritSyncMeta.isPreparedAny && (
                  <button
                    type="button"
                    onClick={handleSelectApprovedFromMerit}
                    className="h-7 px-2.5 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles size={11} />
                    <span>মেধা অনুমোদিত</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSelectPassedOnly}
                  className="h-7 px-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckCheck size={12} />
                  <span>শুধু উত্তীর্ণ</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleSelectAllVisible(true)}
                  className="h-7 px-2 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckSquare size={11} />
                  <span>সব</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleSelectAllVisible(false)}
                  className="h-7 px-2 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Square size={11} />
                  <span>বাতিল</span>
                </button>
              </div>
            </div>
          </div>

          {meritSyncMeta.isPreparedAny && (
            <div className="px-4 sm:px-5 py-2 bg-emerald-50/45 dark:bg-emerald-950/20 border-b border-emerald-100 dark:border-emerald-900/50 text-[11px] font-semibold text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
              <span>
                সক্রিয় মেধাতালিকা নিয়ম: <strong>{meritSyncMeta.ruleSummaryBn}</strong>
                {meritSyncMeta.specialCount > 0
                  ? ` · বিশেষ বিবেচনা: ${toBanglaDigits(meritSyncMeta.specialCount)} জন`
                  : ''}
              </span>
              <span className="text-emerald-700 dark:text-emerald-300">
                প্রতিটি শাখা/বিভাগে নতুন রোল আলাদাভাবে ০১, ০২... থেকে শুরু হবে
              </span>
            </div>
          )}

          {/* TABLE OR EMPTY STATE */}
          {students.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                <Users size={24} />
              </div>
              <p className="text-sm font-extrabold text-slate-800 dark:text-white">
                {currentStep.fromLabelBn} (সেশন {sourceSession})-এ কোনো শিক্ষার্থী বাকি নেই
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                অন্য শ্রেণি নির্বাচন করুন অথবা সেশন পরিবর্তন করুন।
              </p>
            </div>
          ) : visibleStudents.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                সক্রিয় ফিল্টার বা সার্চের সাথে কোনো শিক্ষার্থী মেলেনি
              </p>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setGroupFilter('all');
                  setSearchQuery('');
                }}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                ফিল্টার রিসেট করুন
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-[13px] border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 font-bold text-xs border-b border-slate-200 dark:border-slate-800">
                    <th className="py-3 px-4 w-11 text-center">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        disabled={promotableVisible.length === 0}
                        onChange={(e) => handleToggleSelectAllVisible(e.target.checked)}
                        aria-label="সকল প্রদর্শিত শিক্ষার্থী নির্বাচন করুন"
                        className="w-4 h-4 rounded accent-[#0B5D3B] cursor-pointer disabled:opacity-40"
                      />
                    </th>
                    <th className="py-3 px-3 w-20 text-center">মেধাক্রম</th>
                    <th className="py-3 px-3 w-20 text-center">বর্তমান রোল</th>
                    <th className="py-3 px-4">শিক্ষার্থীর নাম ও আইডি</th>
                    <th className="py-3 px-4">শাখা ও বিভাগ</th>
                    <th className="py-3 px-4 text-center">ফলাফল / অনুমোদন স্তর</th>
                    <th className="py-3 px-4 text-center">নতুন রোল প্রিভিউ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {visibleStudents.map((st) => {
                    const previewRoll = newRollPreviewMap[st.id];
                    const cleanCurrentRoll = String(st.roll || '').padStart(2, '0');
                    const isRollChanged = Boolean(previewRoll && previewRoll !== cleanCurrentRoll);

                    return (
                      <tr
                        key={st.id}
                        className={`transition-colors ${
                          st.alreadyPromoted
                            ? 'bg-slate-50/70 dark:bg-slate-950/40 opacity-70'
                            : st.selected
                              ? 'bg-emerald-50/35 dark:bg-emerald-950/20 hover:bg-emerald-50/60'
                              : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-4 text-center">
                          <input
                            type="checkbox"
                            checked={st.selected && !st.alreadyPromoted}
                            disabled={st.alreadyPromoted}
                            onChange={() => handleToggleStudent(st.id)}
                            aria-label={`${st.name} নির্বাচন`}
                            className="w-4 h-4 rounded accent-[#0B5D3B] cursor-pointer disabled:opacity-40"
                          />
                        </td>

                        <td className="py-3 px-3 text-center font-mono font-black text-[#0B5D3B] dark:text-emerald-300">
                          {typeof st.meritPosition === 'number' && st.meritPosition > 0
                            ? `#${toBanglaDigits(st.meritPosition)}`
                            : '—'}
                        </td>

                        <td className="py-3 px-3 text-center font-mono font-extrabold text-slate-800 dark:text-slate-100">
                          {toBanglaDigits(cleanCurrentRoll)}
                        </td>

                        <td className="py-3 px-4">
                          <button
                            type="button"
                            disabled={st.alreadyPromoted}
                            onClick={() => handleToggleStudent(st.id)}
                            className="text-left group disabled:cursor-default cursor-pointer"
                          >
                            <p className="font-bold text-slate-900 dark:text-white group-hover:text-[#0B5D3B] transition-colors">
                              {st.name}
                            </p>
                            <p className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                              {st.id}
                              {st.alreadyPromoted ? ' · ইতোমধ্যে প্রমোশন সম্পন্ন' : ''}
                            </p>
                          </button>
                        </td>

                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            শাখা {st.section}
                          </span>
                          <span className="text-slate-400 mx-1.5">•</span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {targetGradeKey === '9th' && st.selected && !st.alreadyPromoted ? (
                              <>
                                {st.group} ➔{' '}
                                <strong className="text-[#0B5D3B] dark:text-emerald-400">
                                  {targetGroup}
                                </strong>
                              </>
                            ) : (
                              st.group
                            )}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-center">
                          {st.alreadyPromoted ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[11px] font-bold">
                              <Lock size={11} />
                              <span>সম্পন্ন</span>
                            </span>
                          ) : st.status === 'Pass' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold">
                              <CheckCircle2 size={12} className="text-emerald-600" />
                              <span className="font-mono">GPA {toBanglaDigits(st.gpa)}</span>
                              {st.letterGrade && <span>({st.letterGrade})</span>}
                            </span>
                          ) : st.meritTier === 'failed_tier' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-xs font-bold">
                              <span>
                                অনুমোদিত ({toBanglaDigits(st.failedCount || 1)} ফেল)
                              </span>
                            </span>
                          ) : st.meritTier === 'special_approved' || st.isSpeciallyApproved ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold">
                              <span>
                                বিশেষ বিবেচনা ({toBanglaDigits(st.failedCount || 0)} ফেল)
                              </span>
                            </span>
                          ) : st.status === 'Fail' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold">
                              <AlertCircle size={12} className="text-rose-600" />
                              <span>
                                অপেক্ষামান ({toBanglaDigits(st.failedCount || 1)} ফেল)
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700 text-xs font-semibold">
                              ফলাফল নেই
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4 text-center">
                          {st.alreadyPromoted ? (
                            <span className="text-xs font-semibold text-slate-400">—</span>
                          ) : !st.selected ? (
                            <span className="text-xs font-semibold text-slate-400">
                              বহাল ({toBanglaDigits(cleanCurrentRoll)})
                            </span>
                          ) : targetGradeKey === 'Alumni' ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[11px] font-bold">
                              অ্যালুমনাই
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono text-xs font-extrabold border ${
                                isRollChanged
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <span className="text-slate-400 font-semibold">
                                {toBanglaDigits(cleanCurrentRoll)}
                              </span>
                              <ArrowRight size={11} className="text-emerald-600" />
                              <span>{toBanglaDigits(previewRoll || cleanCurrentRoll)}</span>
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

          {/* BOTTOM EXECUTION BAR */}
          {students.length > 0 && (
            <div className="px-5 py-4 bg-slate-50/90 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100">
                  <span>
                    নির্বাচিত:{' '}
                    <strong className="text-[#0B5D3B] dark:text-emerald-400 font-black">
                      {toBanglaDigits(counts.selected)} জন
                    </strong>{' '}
                    / {toBanglaDigits(counts.total)} জন
                  </span>
                  <span className="text-slate-300">•</span>
                  <span className="text-slate-600 dark:text-slate-300">
                    {currentStep.fromShortBn} ({sourceSession}) ➔ {currentStep.toShortBn} ({targetSession})
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  উত্তীর্ণ {toBanglaDigits(selectedTierBreakdown.passed)}
                  {selectedTierBreakdown.allowedFail > 0
                    ? ` · অনুমোদিত ফেল ${toBanglaDigits(selectedTierBreakdown.allowedFail)}`
                    : ''}
                  {selectedTierBreakdown.special > 0
                    ? ` · বিশেষ বিবেচনা ${toBanglaDigits(selectedTierBreakdown.special)}`
                    : ''}
                  {selectedTierBreakdown.pending > 0
                    ? ` · ফলাফল নেই ${toBanglaDigits(selectedTierBreakdown.pending)}`
                    : ''}
                  {selectedTierBreakdown.unapprovedFail > 0
                    ? ` · অতিরিক্ত ফেল ${toBanglaDigits(selectedTierBreakdown.unapprovedFail)}`
                    : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {targetGradeKey !== 'Alumni' && (
                  <button
                    type="button"
                    onClick={handleSaveStagedBatch}
                    disabled={counts.selected === 0}
                    className={`h-10 px-4 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-45 ${
                      activeCollision.hasCollision
                        ? 'bg-[#0B5D3B] hover:bg-emerald-800 text-white shadow-sm'
                        : 'bg-white dark:bg-slate-900 hover:bg-slate-100 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    <BookmarkCheck size={15} />
                    <span>খসড়া সেভ ({targetSession})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleOpenConfirmation}
                  disabled={counts.selected === 0}
                  className={`h-10 px-5 rounded-xl font-extrabold text-xs sm:text-sm shadow-sm inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-45 ${
                    activeCollision.hasCollision
                      ? 'bg-amber-600 hover:bg-amber-700 text-white'
                      : 'bg-[#0B5D3B] hover:bg-emerald-800 text-white'
                  }`}
                >
                  <ShieldCheck size={16} />
                  <span>
                    {activeCollision.hasCollision
                      ? `সতর্কতাসহ প্রমোশন (${toBanglaDigits(counts.selected)})`
                      : `প্রমোশন নিশ্চিত করুন (${toBanglaDigits(counts.selected)} জন)`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ─── PROMOTION HISTORY LOGS WITH 1-CLICK UNDO/ROLLBACK ─── */}
        {promotionLogs.length > 0 && (
          <section
            id="promotion-logs"
            className="scroll-mt-24 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-white flex items-center gap-2">
                <History size={15} className="text-[#0B5D3B] dark:text-emerald-400" />
                <span>পূর্ববর্তী প্রমোশন ইতিহাস ও রোলব্যাক ({toBanglaDigits(promotionLogs.length)})</span>
              </h3>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {promotionLogs.slice(0, 12).map((log) => (
                <div
                  key={log.id}
                  className={`px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                    log.rolledBackAt ? 'opacity-60 bg-slate-50/70 dark:bg-slate-950/40' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-slate-900 dark:text-white">
                      {log.fromGrade} শ্রেণি ➔ {log.toGrade}
                    </span>
                    {log.group && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold text-[11px]">
                        বিভাগ: {log.group}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 font-bold text-[11px]">
                      {toBanglaDigits(log.count)} জন
                    </span>
                    {log.rolledBackAt && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold text-[10.5px]">
                        রোলব্যাক হয়েছে
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono">সেশন: {log.session}</span>
                    <span className="font-mono hidden sm:inline">• {log.timestamp}</span>
                    {!log.rolledBackAt &&
                      log.rollbackSnapshots &&
                      log.rollbackSnapshots.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleRollbackLog(log)}
                          className="h-7 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-bold inline-flex items-center gap-1 cursor-pointer transition"
                        >
                          <RotateCcw size={11} />
                          <span>Undo</span>
                        </button>
                      )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* ─── FINAL CONFIRMATION MODAL ─── */}
      {showConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowConfirmModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="promotion-confirm-title"
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <ShieldCheck size={18} />
                </div>
                <div>
                  <h3 id="promotion-confirm-title" className="text-sm font-extrabold text-slate-900 dark:text-white">
                    চূড়ান্ত প্রমোশন নিশ্চিতকরণ
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    সংরক্ষণের আগে শ্রেণি, সেশন ও রোল পরিবর্তন যাচাই করুন (Undo সুবিধা থাকবে)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              {activeCollision.hasCollision && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200 flex items-start gap-2.5">
                  <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <p className="font-semibold leading-relaxed">
                    <strong>সতর্কতা:</strong> {currentStep.toShortBn}-এ এখনো {sourceSession} সেশনের{' '}
                    {toBanglaDigits(activeCollision.blockingCount)} জন শিক্ষার্থী আছে। ভিন্ন সেশন (`{targetSession}`) হওয়ায় পুরোনো রেকর্ড ওভাররাইট হবে না, তবুও সবচেয়ে পরিষ্কার পদ্ধতির জন্য{' '}
                    <strong>&ldquo;খসড়া সেভ ({targetSession})&rdquo;</strong> ব্যবহার করা উত্তম।
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div>
                  <span className="text-[11px] text-slate-500 block">শ্রেণি রূপান্তর</span>
                  <span className="font-extrabold text-slate-900 dark:text-white mt-0.5 block">
                    {currentStep.fromLabelBn} ➔ {currentStep.toShortBn}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">সেশন পরিবর্তন</span>
                  <span className="font-mono font-extrabold text-slate-900 dark:text-white mt-0.5 block">
                    {sourceSession} ➔ {targetSession}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">নির্বাচিত শিক্ষার্থী</span>
                  <span className="font-extrabold text-[#0B5D3B] dark:text-emerald-400 mt-0.5 block">
                    {toBanglaDigits(selectedPromotableStudents.length)} জন
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">রোল ও বিভাগ নীতি</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">
                    {targetGradeKey === 'Alumni'
                      ? 'অ্যালুমনাই আর্কাইভ'
                      : rollMode === 'merit'
                        ? 'মেধাক্রম রোল (সিঙ্কড)'
                        : 'পূর্বের রোল বহাল'}
                    {targetGradeKey === '9th' ? ` • ${targetGroup}` : ''}
                  </span>
                </div>
              </div>

              {targetGradeKey !== 'Alumni' && selectedPromotableStudents.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {selectedPromotableStudents.slice(0, 5).map((st) => {
                    const prevR = String(st.roll || '').padStart(2, '0');
                    const nextR = newRollPreviewMap[st.id] || prevR;
                    return (
                      <div key={st.id} className="px-3.5 py-2 flex items-center justify-between bg-white dark:bg-slate-900">
                        <span className="font-bold text-slate-800 dark:text-slate-200 truncate pr-3">
                          {st.name}
                        </span>
                        <span className="font-mono font-bold text-slate-600 dark:text-slate-300 shrink-0 inline-flex items-center gap-1.5">
                          <span>{toBanglaDigits(prevR)}</span>
                          <ArrowRight size={11} className="text-emerald-600" />
                          <span className="text-[#0B5D3B] dark:text-emerald-400 font-black">
                            {toBanglaDigits(nextR)}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="h-9 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmExecutePromotion}
                className="h-9 px-5 rounded-xl bg-[#0B5D3B] hover:bg-emerald-800 text-white text-xs font-extrabold shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 size={14} />
                <span>হ্যাঁ, প্রমোশন নিশ্চিত করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

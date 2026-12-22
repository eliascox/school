'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crown,
  FileSpreadsheet,
  FileText,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { studentService } from '@/services/studentService';
import { examService, formatExamScopeLabelBn } from '@/services/examService';
import { settingsService, SchoolSettings } from '@/services/settingsService';
import { getStudentReligion } from '@/lib/religionUtils';
import { resultService } from '@/services/resultService';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import { getSyncedExamSetup, useAcademicSetupSync } from '@/lib/academicSetupSync';
import { formatPublishRuleLabelBn } from '@/lib/resultPortalUtils';
import {
  CombinedRankCriteria,
  EvaluatedRankStudent,
  PopulatedScopeSummary,
  RANK_GRADE_BN_MAP,
  RANK_GRADE_SHORT_BN,
  RANK_GRADE_SHORT_EN,
  RankColumnConfig,
  RankDocLang,
  RankPresetMode,
  RankSortMode,
  RankStudentBase,
  RankTieBreakerMode,
  RankTopNLimit,
  buildChampionsExcelRows,
  buildClassRankExcelRows,
  buildCriteriaForMaxFailCount,
  buildCriteriaForPreset,
  buildStudentRankDedupKey,
  computeCombinedPassSimulation,
  computeSchoolChampions,
  getRankGroupEn,
  normalizeRankGrade,
  normalizeRankGroupAndSection,
  rankAndFilterClassStudents,
  resolvePublishMaxFailFromCriteria,
  summarizeAvailableScopes,
} from '@/lib/rankResultUtils';
import {
  RankGradeId,
  RankGroupBn,
  RankMainTab,
  RankPrintOrientation,
  RankPrintPaperMode,
  RankResultControlRail,
} from '@/components/exam/RankResultControlRail';
import { RankResultDocumentSheet } from '@/components/exam/RankResultDocumentSheet';
import SchoolPadWrapper from '@/components/SchoolPadWrapper';
import { showToast } from '@/components/ui/ToastProvider';

const DEFAULT_FALLBACK_EXAMS = [
  'অর্ধ-বার্ষিক পরীক্ষা ২০২৬',
  'বার্ষিক পরীক্ষা ২০২৬',
  'এসএসসি প্রাক-নির্বাচনী পরীক্ষা ২০২৬',
  'এসএসসি নির্বাচনী (টেস্ট) পরীক্ষা ২০২৬',
];

export default function FreshRankBasedResultPage() {
  const [mounted, setMounted] = useState(false);
  const [activeMainTab, setActiveMainTab] = useState<RankMainTab>('class_rank');
  const [selectedGrade, setSelectedGrade] = useState<RankGradeId>('8th');
  const {
    examOptions,
    defaultActiveExam,
    sectionValuesForGrade,
  } = useAcademicSetupSync(selectedGrade);
  const [selectedExam, setSelectedExam] = useState<string>(() => getSyncedExamSetup().defaultActiveExam);
  const [selectedBranch, setSelectedBranch] = useState<string>('A');
  const [selectedGroup, setSelectedGroup] = useState<RankGroupBn>('সাধারণ');
  const [searchQuery, setSearchQuery] = useState('');
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [studentVersion, setStudentVersion] = useState(0);
  const userPickedExamRef = useRef(false);

  // Fast Studio Controls (Left Control Rail)
  const [showLeftRail, setShowLeftRail] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [draftCriteria, setDraftCriteria] = useState<CombinedRankCriteria>(() =>
    buildCriteriaForPreset('notice_default'),
  );
  const [appliedCriteria, setAppliedCriteria] = useState<CombinedRankCriteria>(() =>
    buildCriteriaForPreset('notice_default'),
  );
  const [appliedMaxFailCount, setAppliedMaxFailCount] = useState<number | null>(2);
  const [customFailInput, setCustomFailInput] = useState<string>('৩');
  const [applyToAllClasses, setApplyToAllClasses] = useState<boolean>(false);
  const [examPubState, setExamPubState] = useState<{
    isPublished: boolean;
    publishMaxFailCount: number | null;
    hasScopeOverride: boolean;
    isScopeRankPrepared: boolean;
    showOnlineMarksheet: boolean;
  }>({
    isPublished: false,
    publishMaxFailCount: null,
    hasScopeOverride: false,
    isScopeRankPrepared: false,
    showOnlineMarksheet: false,
  });
  const [topN, setTopN] = useState<RankTopNLimit>('all');
  const [sortMode, setSortMode] = useState<RankSortMode>('merit');
  const [tieBreaker, setTieBreaker] = useState<RankTieBreakerMode>('gpa_first');
  const [docLang, setDocLang] = useState<RankDocLang>('bn');
  const [columns, setColumns] = useState<RankColumnConfig>({
    showMarks: true,
    showSecondaryMetric: true,
  });

  // Logical Print Controls
  const [printMode, setPrintMode] = useState<RankPrintPaperMode>('standard');
  const [printOrientation, setPrintOrientation] = useState<RankPrintOrientation>('portrait');
  const [officeCopyMode, setOfficeCopyMode] = useState<boolean>(false);
  const [split910ByGroup, setSplit910ByGroup] = useState<boolean>(false);

  // Special Consideration & Blank Pad Modal
  const [specialConsideredIds, setSpecialConsideredIds] = useState<string[]>([]);
  const [showBlankPadModal, setShowBlankPadModal] = useState<boolean>(false);
  const autoPickedScopeRef = useRef(false);

  // Boot live settings, exams & students subscriptions
  useEffect(() => {
    setMounted(true);
    setSchoolSettings(settingsService.getSettings());
    const syncExam = () => {
      const snap = getSyncedExamSetup();
      setSelectedExam((prev) =>
        userPickedExamRef.current && snap.examOptions.includes(prev)
          ? prev
          : snap.defaultActiveExam,
      );
    };
    syncExam();

    const unsubExams = examService.subscribe(() => {
      syncExam();
    });
    const unsubSettings = settingsService.subscribe((updated) => {
      setSchoolSettings(updated);
    });
    const unsubStudents = studentService.subscribe(() => {
      setStudentVersion((v) => v + 1);
    });
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === 'sms_school_settings') {
        setSchoolSettings(settingsService.getSettings());
      }
      if (!e.key || e.key === 'sms_students' || e.key === 'sms_uploaded_students') {
        setStudentVersion((v) => v + 1);
      }
      if (!e.key || e.key === 'sms_exam_setup') {
        syncExam();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsubExams();
      unsubSettings();
      unsubStudents();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (!examOptions.includes(selectedExam)) {
      setSelectedExam(defaultActiveExam);
    }
  }, [examOptions, selectedExam, defaultActiveExam]);

  useEffect(() => {
    if (selectedGrade !== '9th' && selectedGrade !== '10th') {
      if (sectionValuesForGrade.length > 0 && !sectionValuesForGrade.includes(selectedBranch)) {
        setSelectedBranch(sectionValuesForGrade[0]);
      }
    }
  }, [selectedGrade, selectedBranch, sectionValuesForGrade]);

  const isClass9or10 = selectedGrade === '9th' || selectedGrade === '10th';
  const currentScopeSelector = useMemo(
    () => ({
      grade: selectedGrade,
      branchOrSection: isClass9or10 ? selectedGroup : selectedBranch,
      group: isClass9or10 ? selectedGroup : 'সাধারণ',
    }),
    [selectedGrade, selectedBranch, selectedGroup, isClass9or10],
  );
  const activeScopeLabelBn = useMemo(
    () => formatExamScopeLabelBn(currentScopeSelector),
    [currentScopeSelector],
  );

  useEffect(() => {
    if (!mounted) return;
    const loadApprovedAndPub = () => {
      setSpecialConsideredIds(
        examService.getSpecialConsideredIds(
          selectedExam,
          selectedGrade,
          selectedBranch,
          selectedGroup,
        ),
      );
      setExamPubState({
        isPublished: examService.isExamResultPublished(selectedExam),
        publishMaxFailCount: examService.getExamPublishMaxFailCount(
          selectedExam,
          currentScopeSelector,
        ),
        hasScopeOverride: examService.hasScopePublishOverride(
          selectedExam,
          currentScopeSelector,
        ),
        isScopeRankPrepared: examService.isScopeRankPrepared(
          selectedExam,
          currentScopeSelector,
        ),
        showOnlineMarksheet: examService.isOnlineMarksheetEnabled(selectedExam),
      });
    };
    loadApprovedAndPub();
    const unsub = examService.subscribe(loadApprovedAndPub);
    return () => unsub();
  }, [mounted, selectedExam, selectedGrade, selectedBranch, selectedGroup, currentScopeSelector]);

  // Sync draft/applied criteria cleanly whenever the user switches exam OR class/section/group!
  useEffect(() => {
    if (!mounted) return;
    const isPreparedOrPublished =
      examService.isScopeRankPrepared(selectedExam, currentScopeSelector) ||
      examService.isExamResultPublished(selectedExam);
    const savedMaxFail = examService.getExamPublishMaxFailCount(
      selectedExam,
      currentScopeSelector,
    );
    if (isPreparedOrPublished) {
      const nextCriteria = buildCriteriaForMaxFailCount(savedMaxFail);
      setDraftCriteria(nextCriteria);
      setAppliedCriteria(nextCriteria);
      setAppliedMaxFailCount(savedMaxFail);
      if (savedMaxFail !== null && savedMaxFail >= 0) {
        setCustomFailInput(toBanglaDigits(savedMaxFail));
      }
    } else {
      const fallbackCriteria = buildCriteriaForPreset('notice_default');
      setDraftCriteria(fallbackCriteria);
      setAppliedCriteria(fallbackCriteria);
      setAppliedMaxFailCount(2);
      setCustomFailInput('৩');
    }
  }, [mounted, selectedExam, currentScopeSelector]);

  const handleToggleSpecialConsideration = (studentId: string) => {
    const updated = examService.toggleSpecialConsideredStudent(
      selectedExam,
      selectedGrade,
      selectedBranch,
      selectedGroup,
      studentId,
    );
    setSpecialConsideredIds(updated);
  };

  // Load & cleanly deduplicate all students across classes, sections & 9–10 groups
  const allCentralStudents: RankStudentBase[] = useMemo(() => {
    if (!mounted) return [];
    const combinedRaw = studentService.getAllStudents() as unknown as Array<Record<string, unknown>>;
    const uniqueMap = new Map<string, RankStudentBase>();
    combinedRaw.forEach((st, idx) => {
      const normalizedGrade = normalizeRankGrade(st.grade ?? st.gradeBn ?? '6th');
      const { groupBn, sectionNorm } = normalizeRankGroupAndSection(
        normalizedGrade,
        st.section ?? st.branch,
        st.group,
      );
      const roll = String(st.roll ?? String(idx + 1).padStart(2, '0')).trim();
      const dedupKey = buildStudentRankDedupKey(normalizedGrade, sectionNorm, groupBn, roll);

      if (!uniqueMap.has(dedupKey)) {
        const is9or10 = normalizedGrade === '9th' || normalizedGrade === '10th';
        uniqueMap.set(dedupKey, {
          id: String(st.id || `st_${dedupKey}`),
          roll,
          name: String(st.name || 'অজানা শিক্ষার্থী'),
          grade: normalizedGrade,
          gradeBn: RANK_GRADE_BN_MAP[normalizedGrade],
          section: sectionNorm,
          group: groupBn,
          optionalSubject: String(
            st.optionalSubject ||
              (is9or10 ? (groupBn === 'বিজ্ঞান' ? 'উচ্চতর গণিত' : 'কৃষি শিক্ষা') : ''),
          ),
          religion: getStudentReligion(st as { religion?: string; name?: string }),
        });
      }
    });

    return Array.from(uniqueMap.values());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, studentVersion]);

  const scopeSummary = useMemo(
    () => summarizeAvailableScopes(allCentralStudents),
    [allCentralStudents],
  );

  // Smart First-Open Scope Auto-Select: if default 8th-A is empty but another class has students, jump directly to it
  useEffect(() => {
    if (!mounted || autoPickedScopeRef.current || scopeSummary.populatedScopes.length === 0) return;
    const hasCurrent = allCentralStudents.some((st) => {
      if (st.grade !== selectedGrade) return false;
      return isClass9or10
        ? st.group === selectedGroup
        : st.section.toLowerCase() === selectedBranch.toLowerCase();
    });
    autoPickedScopeRef.current = true;
    if (!hasCurrent) {
      const first = scopeSummary.populatedScopes[0];
      setSelectedGrade(first.grade);
      setSelectedBranch(first.section);
      setSelectedGroup(first.group);
    }
  }, [mounted, allCentralStudents, scopeSummary.populatedScopes, selectedGrade, selectedBranch, selectedGroup, isClass9or10]);

  const consideredIdSet = useMemo(
    () => new Set(specialConsideredIds),
    [specialConsideredIds],
  );

  const evaluateRankStudent = (student: RankStudentBase): EvaluatedRankStudent => {
    const evaluated = resultService.calculateStudentResult({
      examId: selectedExam,
      student,
      grade: student.grade,
      branch: student.section,
      group: student.group,
    });
    const isConsidered = consideredIdSet.has(student.id);

    if (!evaluated) {
      return {
        ...student,
        totalObtained: 0,
        totalFull: 0,
        obtainedPercentage: 0,
        gpaWithout4th: 0,
        bonusGP: 0,
        finalGPA: 0,
        overallGrade: 'F',
        hasFailed: true,
        failedCount: 0,
        failedSubjects: [],
        isConsidered,
        meritPosition: null,
        listOrder: 0,
        schoolPosition: null,
        classPosition: null,
        badge: 'বিশেষ বিবেচনা',
      };
    }

    const totalFull = evaluated.totalFullMarks;
    const totalObtained = evaluated.totalObtainedMarks;
    const obtainedPercentage =
      evaluated.obtainedPercentage ??
      (totalFull > 0 ? Number(((totalObtained / totalFull) * 100).toFixed(2)) : 0);

    return {
      ...student,
      totalObtained,
      totalFull,
      obtainedPercentage,
      gpaWithout4th: evaluated.gpaWithout4th,
      bonusGP: evaluated.bonusGP,
      finalGPA: evaluated.gpa,
      overallGrade: evaluated.letterGrade,
      hasFailed: !evaluated.isPassed,
      failedCount: evaluated.failedCount,
      failedSubjects: evaluated.failedSubjects,
      hasIncompleteMarks: evaluated.hasIncompleteMarks,
      isConsidered,
      meritPosition: null,
      listOrder: 0,
      schoolPosition: null,
      classPosition: null,
      badge: '',
    };
  };

  // Evaluate all-school students once so whole-school combined simulation & Champions tab share it
  const allEvaluatedStudents = useMemo(() => {
    if (!mounted || allCentralStudents.length === 0) return [];
    return allCentralStudents.map(evaluateRankStudent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, allCentralStudents, selectedExam, consideredIdSet]);

  // Tab 1: Filter evaluated students in the active Class + Section/Group
  const currentClassStudents = useMemo(() => {
    return allEvaluatedStudents.filter((st) => {
      if (st.grade !== selectedGrade) return false;
      if (isClass9or10) return st.group === selectedGroup;
      return st.section.toLowerCase() === selectedBranch.toLowerCase();
    });
  }, [allEvaluatedStudents, selectedGrade, selectedBranch, selectedGroup, isClass9or10]);

  // Live combined pass/fail simulation (instant feedback before pressing Generate / Publish)
  const classSimulation = useMemo(
    () => computeCombinedPassSimulation(currentClassStudents, draftCriteria),
    [currentClassStudents, draftCriteria],
  );
  const schoolSimulation = useMemo(
    () => computeCombinedPassSimulation(allEvaluatedStudents, draftCriteria),
    [allEvaluatedStudents, draftCriteria],
  );
  const hasPendingGenerate = useMemo(
    () => JSON.stringify(draftCriteria) !== JSON.stringify(appliedCriteria),
    [draftCriteria, appliedCriteria],
  );

  // Tab 2: Compute Champions lazily when Champions tab is active
  const championsData = useMemo(() => {
    if (activeMainTab !== 'school_champions') {
      return { schoolChampion: null, allSchoolPassed: [], buckets: [] };
    }
    return computeSchoolChampions(allEvaluatedStudents, split910ByGroup);
  }, [activeMainTab, allEvaluatedStudents, split910ByGroup]);

  const { displayedList, summary } = useMemo(
    () =>
      rankAndFilterClassStudents(currentClassStudents, appliedCriteria, searchQuery, {
        sortMode,
        tieBreaker,
        topN,
        publishMaxFailCount: appliedMaxFailCount,
        specialConsideredIds,
      }),
    [currentClassStudents, appliedCriteria, searchQuery, sortMode, tieBreaker, topN, appliedMaxFailCount, specialConsideredIds],
  );

  const handleSelectGrade = (nextGrade: RankGradeId) => {
    setSelectedGrade(nextGrade);
    if (nextGrade === '9th' || nextGrade === '10th') {
      setSelectedBranch('Science');
      setSelectedGroup('বিজ্ঞান');
    } else {
      setSelectedBranch('A');
      setSelectedGroup('সাধারণ');
    }
  };

  const handleSelectGroup = (grp: RankGroupBn) => {
    setSelectedGroup(grp);
    setSelectedBranch(
      grp === 'বিজ্ঞান' ? 'Science' : grp === 'মানবিক' ? 'Humanities' : grp === 'ব্যবসায় শিক্ষা' ? 'Commerce' : 'A',
    );
  };

  const handleSelectBranch = (branch: string) => {
    setSelectedBranch(branch);
    setSelectedGroup('সাধারণ');
  };

  const handleJumpToScope = (sc: PopulatedScopeSummary) => {
    setSelectedGrade(sc.grade);
    setSelectedBranch(sc.section);
    setSelectedGroup(sc.group);
  };

  const handleApplyPreset = (preset: Exclude<RankPresetMode, 'custom' | 'custom_threshold'>) => {
    const next = buildCriteriaForPreset(preset);
    setDraftCriteria(next);
    if (preset === 'pass_only') {
      setCustomFailInput('০');
    } else if (preset === 'pass_plus_1') {
      setCustomFailInput('১');
    } else if (preset === 'notice_default') {
      setCustomFailInput('২');
    }
  };

  const handleApplyCustomFailThreshold = (count: number) => {
    const safeCount = Math.max(0, Math.min(20, Math.floor(count)));
    const next = buildCriteriaForMaxFailCount(safeCount);
    setDraftCriteria(next);
    setCustomFailInput(toBanglaDigits(safeCount));
    showToast(
      safeCount === 0
        ? 'ফিল্টার প্রস্তুত: শুধুমাত্র সকল বিষয়ে পাস।'
        : `ফিল্টার প্রস্তুত: পাস + ১–${toBanglaDigits(safeCount)} বিষয় ফেল। তালিকা দেখতে "তালিকা জেনারেট করুন" অথবা "পাবলিশ" চাপুন।`,
      'info',
    );
  };

  const isBucketCurrentlySelected = (
    c: CombinedRankCriteria,
    bucket: number | '5plus' | 'pass' | 'considered',
  ): boolean => {
    if (bucket === 'pass') return Boolean(c.includePass);
    if (bucket === 'considered') return Boolean(c.includeConsidered);
    if (Array.isArray(c.selectedFailCounts)) {
      if (bucket === '5plus') return Boolean(c.includeFail4Plus);
      return c.selectedFailCounts.includes(bucket);
    }
    if (
      typeof c.customMaxFailCount === 'number' &&
      Number.isFinite(c.customMaxFailCount) &&
      c.customMaxFailCount >= 0
    ) {
      const limit = Math.floor(c.customMaxFailCount);
      if (bucket === '5plus') return limit >= 5;
      return bucket <= limit;
    }
    if (bucket === 1) return Boolean(c.includeFail1);
    if (bucket === 2) return Boolean(c.includeFail2);
    if (bucket === 3) return Boolean(c.includeFail3);
    if (bucket === 4 || bucket === '5plus') return Boolean(c.includeFail4Plus);
    return false;
  };

  const handleToggleSpecificFailBucket = (bucket: number | '5plus' | 'pass' | 'considered') => {
    setDraftCriteria((prev) => {
      if (bucket === 'pass') {
        return { ...prev, includePass: !prev.includePass };
      }
      if (bucket === 'considered') {
        return { ...prev, includeConsidered: !prev.includeConsidered };
      }

      const prevCounts: number[] = [];
      const maxCheck =
        typeof prev.customMaxFailCount === 'number' && prev.customMaxFailCount > 4
          ? Math.min(20, Math.floor(prev.customMaxFailCount))
          : 4;
      for (let i = 1; i <= maxCheck; i += 1) {
        if (isBucketCurrentlySelected(prev, i)) prevCounts.push(i);
      }
      const prevHas5Plus = isBucketCurrentlySelected(prev, '5plus');

      let nextCounts = [...prevCounts];
      let nextHas5Plus = prevHas5Plus;

      if (bucket === '5plus') {
        nextHas5Plus = !prevHas5Plus;
      } else {
        nextCounts = prevCounts.includes(bucket)
          ? prevCounts.filter((n) => n !== bucket)
          : [...prevCounts, bucket].sort((a, b) => a - b);
      }

      return {
        includePass: prev.includePass,
        includeConsidered: prev.includeConsidered,
        includeFail1: nextCounts.includes(1),
        includeFail2: nextCounts.includes(2),
        includeFail3: nextCounts.includes(3),
        includeFail4Plus: nextHas5Plus,
        customMaxFailCount: undefined,
        selectedFailCounts: nextCounts,
      };
    });
  };

  const handleToggleCriteria = (key: keyof CombinedRankCriteria) => {
    setDraftCriteria((prev) => ({
      ...prev,
      customMaxFailCount: undefined,
      selectedFailCounts: undefined,
      [key]: !prev[key],
    }));
  };

  const handleGeneratePreview = () => {
    const resolvedMaxFail = resolvePublishMaxFailFromCriteria(draftCriteria);
    setAppliedCriteria(draftCriteria);
    setAppliedMaxFailCount(resolvedMaxFail);
    examService.savePreparedScopeRankRule(
      selectedExam,
      currentScopeSelector,
      resolvedMaxFail,
      { applyToAllClasses },
    );
    setExamPubState({
      isPublished: examService.isExamResultPublished(selectedExam),
      publishMaxFailCount: resolvedMaxFail,
      hasScopeOverride: examService.hasScopePublishOverride(selectedExam, currentScopeSelector),
      isScopeRankPrepared: true,
      showOnlineMarksheet: examService.isOnlineMarksheetEnabled(selectedExam),
    });
    showToast(
      applyToAllClasses
        ? `সকল শ্রেণির র‍্যাংক প্রস্তুত হয়েছে (${formatPublishRuleLabelBn(resolvedMaxFail)}) এবং টেবুলেশন শিটে সিঙ্ক হয়েছে।`
        : `${activeScopeLabelBn}-এর র‍্যাংক প্রস্তুত হয়েছে (${formatPublishRuleLabelBn(resolvedMaxFail)}) এবং মাস্টার টেবুলেশন শিটে অটো বসে গেছে।`,
      'success',
    );
  };

  const handleGenerateAndPublish = () => {
    const resolvedMaxFail = resolvePublishMaxFailFromCriteria(draftCriteria);
    setAppliedCriteria(draftCriteria);
    setAppliedMaxFailCount(resolvedMaxFail);
    const updated = examService.publishExamResultByTitleOrId(
      selectedExam,
      true,
      resolvedMaxFail,
      {
        scope: currentScopeSelector,
        applyToAllClasses,
      },
    );
    if (updated) {
      setExamPubState({
        isPublished: true,
        publishMaxFailCount: resolvedMaxFail,
        hasScopeOverride: examService.hasScopePublishOverride(selectedExam, currentScopeSelector),
        isScopeRankPrepared: true,
        showOnlineMarksheet: examService.isOnlineMarksheetEnabled(selectedExam),
      });
      showToast(
        applyToAllClasses
          ? `সকল শ্রেণির ফলাফল জেনারেট ও অনলাইনে প্রকাশিত হয়েছে (${formatPublishRuleLabelBn(resolvedMaxFail)})।`
          : `${activeScopeLabelBn}-এর ফলাফল জেনারেট, টেবুলেশন শিটে সিঙ্ক ও অনলাইনে প্রকাশিত হয়েছে (${formatPublishRuleLabelBn(resolvedMaxFail)})।`,
        'success',
      );
    } else {
      showToast('ফলাফল পাবলিশ করতে সমস্যা হয়েছে। অনুগ্রহ করে পরীক্ষা নির্বাচন করুন।', 'error');
    }
  };

  const handleResetScopeOverride = () => {
    examService.setScopePublishMaxFailCount(selectedExam, currentScopeSelector, 'inherit');
    const inheritedRule = examService.getExamPublishMaxFailCount(
      selectedExam,
      currentScopeSelector,
    );
    const nextCriteria = buildCriteriaForMaxFailCount(inheritedRule);
    setDraftCriteria(nextCriteria);
    setAppliedCriteria(nextCriteria);
    setAppliedMaxFailCount(inheritedRule);
    setExamPubState({
      isPublished: examService.isExamResultPublished(selectedExam),
      publishMaxFailCount: inheritedRule,
      hasScopeOverride: false,
      isScopeRankPrepared: examService.isScopeRankPrepared(selectedExam, currentScopeSelector),
      showOnlineMarksheet: examService.isOnlineMarksheetEnabled(selectedExam),
    });
    showToast(
      `${activeScopeLabelBn}-এর আলাদা ফেল-সীমা সরিয়ে সাধারণ নিয়মে (${formatPublishRuleLabelBn(inheritedRule)}) ফেরানো হয়েছে।`,
      'info',
    );
  };

  const handleToggleOnlineMarksheet = (nextEnabled: boolean) => {
    examService.setOnlineMarksheetEnabledByTitleOrId(selectedExam, nextEnabled);
    setExamPubState((prev) => ({ ...prev, showOnlineMarksheet: nextEnabled }));
    showToast(
      nextEnabled
        ? 'অনলাইন অফিশিয়াল মার্কশিট চালু (ON) করা হয়েছে।'
        : 'অনলাইন অফিশিয়াল মার্কশিট বন্ধ (OFF — শুধু মোবাইল সামারি) করা হয়েছে।',
      'info',
    );
  };

  const handleUnpublishExam = () => {
    const updated = examService.publishExamResultByTitleOrId(selectedExam, false);
    if (updated) {
      setExamPubState((prev) => ({ ...prev, isPublished: false }));
      showToast(`"${selectedExam}" পরীক্ষার অনলাইন ফলাফল অপ্রকাশিত করা হয়েছে।`, 'info');
    }
  };

  const handleResetFilters = () => {
    const allPreset = buildCriteriaForPreset('all');
    setDraftCriteria(allPreset);
    setAppliedCriteria(allPreset);
    setAppliedMaxFailCount(null);
    setTopN('all');
    setSearchQuery('');
  };

  const printableListTitle = useMemo(() => {
    const isEn = docLang === 'en';
    const gradeShort = isEn
      ? RANK_GRADE_SHORT_EN[selectedGrade] || selectedGrade
      : RANK_GRADE_SHORT_BN[selectedGrade] || selectedGrade;
    const scopeLabel = isEn
      ? isClass9or10
        ? getRankGroupEn(selectedGroup)
        : `Section ${selectedBranch}`
      : isClass9or10
        ? `${selectedGroup} বিভাগ`
        : `শাখা: ${selectedBranch}`;

    if (activeMainTab === 'school_champions') {
      if (isEn) {
        return split910ByGroup
          ? 'School Champion & Class/Group-Wise Top 3 Merit List'
          : 'Overall School Champion & Class-Wise Top 3 Merit List';
      }
      return split910ByGroup
        ? 'সর্ব-বিদ্যালয় সেরা মেধা ও শ্রেণি/বিভাগভিত্তিক শীর্ষ ৩ মেধা তালিকা'
        : 'সর্ব-বিদ্যালয় সেরা মেধা (স্কুল ফার্স্ট) ও শ্রেণিভিত্তিক শীর্ষ ৩ মেধা তালিকা';
    }

    const onlyPass =
      appliedCriteria.includePass &&
      !appliedCriteria.includeFail1 &&
      !appliedCriteria.includeFail2 &&
      !appliedCriteria.includeFail3 &&
      !appliedCriteria.includeFail4Plus &&
      !appliedCriteria.includeConsidered;
    const onlyFail =
      !appliedCriteria.includePass &&
      (appliedCriteria.includeFail1 ||
        appliedCriteria.includeFail2 ||
        appliedCriteria.includeFail3 ||
        appliedCriteria.includeFail4Plus ||
        (Array.isArray(appliedCriteria.selectedFailCounts) &&
          appliedCriteria.selectedFailCounts.length > 0));
    const customLimit =
      typeof appliedCriteria.customMaxFailCount === 'number' &&
      appliedCriteria.customMaxFailCount >= 1 &&
      appliedCriteria.includePass
        ? appliedCriteria.customMaxFailCount
        : null;
    const customSuffix =
      customLimit !== null
        ? isEn
          ? ` · Pass + 1–${customLimit} Fail`
          : ` · পাস + ১–${toBanglaDigits(customLimit)} ফেল`
        : '';
    const topSuffix =
      topN !== 'all' ? (isEn ? ` · Top ${topN}` : ` · শীর্ষ ${toBanglaDigits(topN)}`) : '';

    const baseTitle = isEn
      ? onlyPass
        ? `Class Merit List (${gradeShort} — ${scopeLabel}${topSuffix})`
        : onlyFail
          ? `Unsuccessful Students List (${gradeShort} — ${scopeLabel})`
          : `Combined Result & Merit List (${gradeShort} — ${scopeLabel}${customSuffix}${topSuffix})`
      : onlyPass
        ? `শ্রেণিভিত্তিক মেধা তালিকা (${gradeShort} শ্রেণি — ${scopeLabel}${topSuffix})`
        : onlyFail
          ? `অকৃতকার্য শিক্ষার্থীর তালিকা (${gradeShort} শ্রেণি — ${scopeLabel})`
          : `সম্মিলিত ফলাফল ও মেধা তালিকা (${gradeShort} শ্রেণি — ${scopeLabel}${customSuffix}${topSuffix})`;

    return officeCopyMode ? `${baseTitle} ${isEn ? '[Office Copy]' : '[অফিস কপি]'}` : baseTitle;
  }, [activeMainTab, docLang, split910ByGroup, selectedGrade, selectedGroup, selectedBranch, isClass9or10, appliedCriteria, topN, officeCopyMode]);

  const handleExportExcel = async () => {
    try {
      const XLSX = await import('xlsx');
      if (activeMainTab === 'school_champions') {
        const rows = buildChampionsExcelRows(championsData.buckets, docLang);
        if (rows.length === 0) {
          showToast('এক্সপোর্ট করার মতো কোনো উত্তীর্ণ মেধাবী শিক্ষার্থী পাওয়া যায়নি।', 'info');
          return;
        }
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'School_Top3');
        XLSX.writeFile(wb, `School_Champions_${new Date().toISOString().slice(0, 10)}.xlsx`);
        showToast('স্কুল ফার্স্ট ও শীর্ষ ৩ মেধা তালিকা Excel ফাইলে ডাউনলোড হয়েছে।', 'success');
      } else {
        const rows = buildClassRankExcelRows(displayedList, {
          isClass9or10,
          officeCopyMode,
          lang: docLang,
        });
        if (rows.length === 0) {
          showToast('বর্তমান ফিল্টারে এক্সপোর্ট করার মতো কোনো শিক্ষার্থী নেই।', 'info');
          return;
        }
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'MeritList');
        XLSX.writeFile(
          wb,
          `Merit_List_${selectedGrade}_${selectedBranch}_${new Date().toISOString().slice(0, 10)}.xlsx`,
        );
        showToast(`${toBanglaDigits(rows.length)} জন শিক্ষার্থীর মেধা তালিকা Excel-এ ডাউনলোড হয়েছে।`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Excel এক্সপোর্ট ব্যর্থ হয়েছে।', 'error');
    }
  };

  const dynamicPrintCss = useMemo(() => {
    const sharedPrintRules = `
      .rank-print-avoid-break {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      .rank-print-table thead {
        display: table-header-group !important;
      }
      .rank-print-table tr {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
    `;
    if (showBlankPadModal) {
      return `
        @media print {
          @page { size: A4 portrait; margin: 0; }
        }
      `;
    }
    if (printMode === 'preprinted_pad') {
      const m = schoolSettings?.padMargins;
      const top = Number(m?.top ?? 1.5);
      const right = Number(m?.right ?? 0.5);
      const bottom = Number(m?.bottom ?? 0.65);
      const left = Number(m?.left ?? 0.5);
      return `
        @media print {
          @page {
            size: A4 ${printOrientation};
            margin: ${top}in ${right}in ${bottom}in ${left}in;
          }
          ${sharedPrintRules}
        }
      `;
    }
    return `
      @media print {
        @page {
          size: A4 ${printOrientation};
          margin: 10mm 11mm 12mm 11mm;
        }
        ${sharedPrintRules}
      }
    `;
  }, [showBlankPadModal, printMode, printOrientation, schoolSettings?.padMargins]);

  if (!mounted) {
    return (
      <div className="p-10 text-center text-sm font-semibold text-slate-400">
        মেধা ও ফলাফল তালিকা লোড হচ্ছে...
      </div>
    );
  }

  return (
    <div className="min-h-full bg-slate-50/70 dark:bg-slate-950 print:bg-white">
      <style>{dynamicPrintCss}</style>

      {/* ─── SLIM STICKY WORKSPACE ACTION BAR (h-12, print:hidden) ─── */}
      <div className="sticky top-0 z-30 h-13 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 flex items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {/* Desktop Rail Toggle */}
          <button
            type="button"
            onClick={() => setShowLeftRail((v) => !v)}
            className="hidden lg:inline-flex h-8.5 w-8.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 items-center justify-center transition cursor-pointer shrink-0"
            title={showLeftRail ? 'বাম কন্ট্রোল প্যানেল লুকান' : 'বাম কন্ট্রোল প্যানেল দেখান'}
            aria-label={showLeftRail ? 'বাম কন্ট্রোল প্যানেল লুকান' : 'বাম কন্ট্রোল প্যানেল দেখান'}
          >
            {showLeftRail ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>

          {/* Mobile Filter Drawer Trigger */}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="inline-flex lg:hidden h-8.5 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 text-xs font-bold items-center gap-1.5 cursor-pointer shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#0B5D3B]" />
            <span>ফিল্টার</span>
          </button>

          {/* Segmented Main Tabs */}
          <button
            type="button"
            onClick={() => setActiveMainTab('class_rank')}
            className={`h-8.5 px-3 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeMainTab === 'class_rank'
                ? 'bg-[#0B5D3B] text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>শ্রেণিভিত্তিক মেধা তালিকা</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveMainTab('school_champions')}
            className={`h-8.5 px-3 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeMainTab === 'school_champions'
                ? 'bg-[#0B5D3B] text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Crown className="w-3.5 h-3.5 shrink-0" />
            <span>স্কুল ফার্স্ট ও শীর্ষ ৩</span>
          </button>
        </div>

        {/* Right Quick Export & Print Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            className="hidden sm:inline-flex h-8.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={() => setShowBlankPadModal(true)}
            className="hidden md:inline-flex h-8.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-slate-500" />
            <span>ফাঁকা প্যাড</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="h-8.5 px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>প্রিন্ট / PDF</span>
          </button>
        </div>
      </div>

      {/* ─── SPLIT-PANE STUDIO WORKSPACE (LEFT RAIL + RIGHT A4 SHEET) ─── */}
      <div className="p-3 sm:p-4 max-w-[1440px] mx-auto w-full overflow-x-clip print:p-0 print:max-w-none print:overflow-visible print-hide-when-modal">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-start gap-4 print:block">
          {/* Left Sticky Control Rail (Desktop) */}
          {showLeftRail && (
            <div className="hidden lg:block lg:sticky lg:top-[64px] max-h-[calc(100vh-80px)] overflow-y-auto no-scrollbar print:hidden">
              <RankResultControlRail
                activeMainTab={activeMainTab}
                examOptions={examOptions}
                selectedExam={selectedExam}
                onSelectExam={setSelectedExam}
                selectedGrade={selectedGrade}
                onSelectGrade={handleSelectGrade}
                selectedBranch={selectedBranch}
                onSelectBranch={handleSelectBranch}
                selectedGroup={selectedGroup}
                onSelectGroup={handleSelectGroup}
                gradeStudentCounts={scopeSummary.byGrade}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                criteria={draftCriteria}
                onToggleCriteria={handleToggleCriteria}
                onApplyPreset={handleApplyPreset}
                customFailInput={customFailInput}
                onCustomFailInputChange={setCustomFailInput}
                onApplyCustomFailThreshold={handleApplyCustomFailThreshold}
                onToggleSpecificFailBucket={handleToggleSpecificFailBucket}
                classSimulation={classSimulation}
                schoolSimulation={schoolSimulation}
                hasPendingGenerate={hasPendingGenerate}
                isExamPublished={examPubState.isPublished}
                publishedMaxFailCount={examPubState.publishMaxFailCount}
                activeScopeLabelBn={activeScopeLabelBn}
                hasScopeOverride={examPubState.hasScopeOverride}
                isScopeRankPrepared={examPubState.isScopeRankPrepared}
                applyToAllClasses={applyToAllClasses}
                onApplyToAllClassesChange={setApplyToAllClasses}
                onResetScopeOverride={handleResetScopeOverride}
                showOnlineMarksheet={examPubState.showOnlineMarksheet}
                onToggleOnlineMarksheet={handleToggleOnlineMarksheet}
                onGeneratePreview={handleGeneratePreview}
                onGenerateAndPublish={handleGenerateAndPublish}
                onUnpublishExam={handleUnpublishExam}
                topN={topN}
                onTopNChange={setTopN}
                sortMode={sortMode}
                onSortModeChange={setSortMode}
                tieBreaker={tieBreaker}
                onTieBreakerChange={setTieBreaker}
                docLang={docLang}
                onDocLangChange={setDocLang}
                printMode={printMode}
                onPrintModeChange={setPrintMode}
                printOrientation={printOrientation}
                onPrintOrientationChange={setPrintOrientation}
                officeCopyMode={officeCopyMode}
                onToggleOfficeCopy={() => setOfficeCopyMode((v) => !v)}
                columns={columns}
                onToggleColumn={(k) => setColumns((prev) => ({ ...prev, [k]: !prev[k] }))}
                split910ByGroup={split910ByGroup}
                onSplit910Change={setSplit910ByGroup}
                summary={summary}
                schoolChampion={championsData.schoolChampion}
              />
            </div>
          )}

          {/* Right Live Printable A4 Merit Document Canvas */}
          <RankResultDocumentSheet
            activeMainTab={activeMainTab}
            docLang={docLang}
            printMode={printMode}
            schoolSettings={schoolSettings}
            selectedExam={selectedExam}
            selectedGrade={selectedGrade}
            selectedBranch={selectedBranch}
            selectedGroup={selectedGroup}
            isClass9or10={isClass9or10}
            officeCopyMode={officeCopyMode}
            columns={columns}
            printableListTitle={printableListTitle}
            displayedList={displayedList}
            totalClassStudents={currentClassStudents.length}
            summary={summary}
            championsData={championsData}
            populatedScopes={scopeSummary.populatedScopes}
            onJumpToScope={handleJumpToScope}
            onResetFilters={handleResetFilters}
            onToggleSpecialConsideration={handleToggleSpecialConsideration}
          />
        </div>
      </div>

      {/* ─── MOBILE SLIDE-OVER FILTER DRAWER ─── */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-950/60 backdrop-blur-xs flex print:hidden">
          <div className="w-[310px] max-w-[88vw] bg-slate-50 dark:bg-slate-950 h-full overflow-y-auto p-3.5 shadow-2xl border-r border-slate-200 dark:border-slate-800">
            <RankResultControlRail
              activeMainTab={activeMainTab}
              examOptions={examOptions}
              selectedExam={selectedExam}
              onSelectExam={setSelectedExam}
              selectedGrade={selectedGrade}
              onSelectGrade={handleSelectGrade}
              selectedBranch={selectedBranch}
              onSelectBranch={handleSelectBranch}
              selectedGroup={selectedGroup}
              onSelectGroup={handleSelectGroup}
              gradeStudentCounts={scopeSummary.byGrade}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              criteria={draftCriteria}
              onToggleCriteria={handleToggleCriteria}
              onApplyPreset={handleApplyPreset}
              customFailInput={customFailInput}
              onCustomFailInputChange={setCustomFailInput}
              onApplyCustomFailThreshold={handleApplyCustomFailThreshold}
              onToggleSpecificFailBucket={handleToggleSpecificFailBucket}
              classSimulation={classSimulation}
              schoolSimulation={schoolSimulation}
              hasPendingGenerate={hasPendingGenerate}
              isExamPublished={examPubState.isPublished}
              publishedMaxFailCount={examPubState.publishMaxFailCount}
              activeScopeLabelBn={activeScopeLabelBn}
              hasScopeOverride={examPubState.hasScopeOverride}
              isScopeRankPrepared={examPubState.isScopeRankPrepared}
              applyToAllClasses={applyToAllClasses}
              onApplyToAllClassesChange={setApplyToAllClasses}
              onResetScopeOverride={handleResetScopeOverride}
              showOnlineMarksheet={examPubState.showOnlineMarksheet}
              onToggleOnlineMarksheet={handleToggleOnlineMarksheet}
              onGeneratePreview={handleGeneratePreview}
              onGenerateAndPublish={handleGenerateAndPublish}
              onUnpublishExam={handleUnpublishExam}
              topN={topN}
              onTopNChange={setTopN}
              sortMode={sortMode}
              onSortModeChange={setSortMode}
              tieBreaker={tieBreaker}
              onTieBreakerChange={setTieBreaker}
              docLang={docLang}
              onDocLangChange={setDocLang}
              printMode={printMode}
              onPrintModeChange={setPrintMode}
              printOrientation={printOrientation}
              onPrintOrientationChange={setPrintOrientation}
              officeCopyMode={officeCopyMode}
              onToggleOfficeCopy={() => setOfficeCopyMode((v) => !v)}
              columns={columns}
              onToggleColumn={(k) => setColumns((prev) => ({ ...prev, [k]: !prev[k] }))}
              split910ByGroup={split910ByGroup}
              onSplit910Change={setSplit910ByGroup}
              summary={summary}
              schoolChampion={championsData.schoolChampion}
              onCloseMobileDrawer={() => setMobileDrawerOpen(false)}
            />
          </div>
          <button
            type="button"
            className="flex-1"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="ওভারলে বন্ধ করুন"
          />
        </div>
      )}

      {/* ─── BLANK SCHOOL PAD MODAL (ISOLATED VIA .print-modal-active!) ─── */}
      {showBlankPadModal && (
        <div className="print-modal-active fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full p-5 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800 print:shadow-none print:border-none print:p-0 print:rounded-none max-h-[95vh] overflow-y-auto print:max-h-none print:overflow-visible">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 print:hidden">
              <h3 className="font-extrabold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                <Printer className="text-[#0B5D3B] dark:text-emerald-400 w-4 h-4" />
                ফাঁকা স্কুল প্যাড প্রিন্ট প্রিভিউ
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-9 px-4 bg-[#0B5D3B] hover:bg-[#094a2f] text-white font-bold text-xs rounded-xl shadow-2xs transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> প্রিন্ট করুন (A4)
                </button>
                <button
                  type="button"
                  onClick={() => setShowBlankPadModal(false)}
                  className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-xl cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="py-1 print:py-0">
              <SchoolPadWrapper
                settings={schoolSettings || undefined}
                mode="blank_pad"
                title=""
                hideHeaderActions={true}
                signatures={[
                  {
                    title: schoolSettings?.principalName || 'প্রধান শিক্ষক',
                    designation: schoolSettings?.principalTitle || 'প্রধান শিক্ষক',
                    institution: schoolSettings?.schoolName || 'শিক্ষা প্রতিষ্ঠান',
                    address: schoolSettings?.address || '',
                    rightAligned: true,
                  },
                ]}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

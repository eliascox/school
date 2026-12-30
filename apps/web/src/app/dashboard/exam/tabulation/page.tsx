'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  FileText,
  Languages,
  ListOrdered,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { studentService, type Student } from '@/services/studentService';
import { settingsService, type SchoolSettings } from '@/services/settingsService';
import { examService } from '@/services/examService';
import { AppLanguage, languageService } from '@/services/languageService';
import { getSyncedExamSetup, useAcademicSetupSync } from '@/lib/academicSetupSync';
import { PassEvaluationMode, resultService } from '@/services/resultService';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import {
  DEFAULT_TIE_BREAKER_RULES,
  TieBreakerRule,
  applySubjectOrder,
  loadSubjectOrder,
  loadTieBreakerRules,
  saveSubjectOrder,
  saveTieBreakerRules,
} from '@/lib/resultAnalyticsEngine';
import { triggerProfessionalPrint } from '@/lib/printPdfUtils';
import { RANK_GRADE_BN_MAP, RANK_GRADE_EN_MAP, getRankGroupEn } from '@/lib/rankResultUtils';
import {
  formatAdmitExamTitle,
  summarizeAdmitScopes,
} from '@/lib/admitCardStudioUtils';
import {
  DEFAULT_TABULATION_COLUMNS,
  TABULATION_PAPER_SPECS,
  type TabulationColumnOptions,
  type TabulationDocLang,
  type TabulationFitMode,
  type TabulationGradeId,
  type TabulationGroupBn,
  type TabulationPaperSize,
  type TabulationStatusFilter,
  type TabulationSubjectSpec,
  type TabulationTextDensity,
  assignTabulationMeritPositions,
  buildSampleTabulationRows,
  buildTabulationExcelRows,
  buildTabulationRow,
  buildTabulationWordHtml,
  computeTabulationSummary,
  filterTabulationStudents,
} from '@/lib/tabulationStudioUtils';
import { TabulationControlRail } from '@/components/exam/TabulationControlRail';
import { TabulationSheetView } from '@/components/exam/TabulationSheetView';
import { ExamReadinessAlertBanner } from '@/components/exam/ExamReadinessAlertBanner';
import { auditExamAbsentAndMissing } from '@/lib/examReadinessAudit';
import { SubjectOrderModal, TieBreakerOrderModal } from '@/components/results/ResultConfigModals';
import { showToast } from '@/components/ui/ToastProvider';

type ToggleableColumnKey =
  | 'showCq'
  | 'showMcq'
  | 'showPractical'
  | 'showOptionalSubject'
  | 'show4thSubject'
  | 'showMerit'
  | 'showGradePoint';

const TEXT_DENSITY_OPTIONS: Array<{ id: TabulationTextDensity; label: string }> = [
  { id: 'compact', label: 'Compact' },
  { id: 'normal', label: 'Normal' },
  { id: 'large', label: 'Large' },
];

export default function DynamicTabulationSheetPage() {
  const [mounted, setMounted] = useState(false);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [selectedGrade, setSelectedGrade] = useState<TabulationGradeId>('6th');
  const {
    examOptions,
    defaultActiveExam,
    sectionValuesForGrade,
  } = useAcademicSetupSync(selectedGrade);
  const [selectedExam, setSelectedExam] = useState(() => getSyncedExamSetup().defaultActiveExam);
  const [selectedSection, setSelectedSection] = useState<string>('A');
  const [selectedGroup, setSelectedGroup] = useState<TabulationGroupBn>('বিজ্ঞান');
  const [statusFilter, setStatusFilter] = useState<TabulationStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const userPickedExamRef = useRef(false);

  // Print & Display Controls
  const [paperSize, setPaperSize] = useState<TabulationPaperSize>('a4');
  const [docLang, setDocLang] = useState<TabulationDocLang>(() => languageService.getLanguage());
  const [uiLang, setUiLang] = useState<AppLanguage>(() => languageService.getLanguage());
  const [passMode, setPassMode] = useState<PassEvaluationMode>('curriculum');
  const [hideHeader, setHideHeader] = useState(false);
  const [tieBreakers, setTieBreakers] = useState<TieBreakerRule[]>(DEFAULT_TIE_BREAKER_RULES);
  const [subjectOrderCodes, setSubjectOrderCodes] = useState<string[]>([]);
  const [showTieModal, setShowTieModal] = useState(false);
  const [showSubjectOrderModal, setShowSubjectOrderModal] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const settingsMenuRef = useRef<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState<TabulationColumnOptions>(DEFAULT_TABULATION_COLUMNS);
  const [zoomPercent, setZoomPercent] = useState<number>(92);
  const [samplePreview, setSamplePreview] = useState(false);

  // Split-Pane Visibility & Live Exam Rule Sync
  const [railVisible, setRailVisible] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [examSetupVersion, setExamSetupVersion] = useState(0);

  useEffect(() => {
    setMounted(true);
    const initialLang = languageService.getLanguage();
    setUiLang(initialLang);
    setDocLang(initialLang);
    setTieBreakers(loadTieBreakerRules());

    const initialStudents = studentService.getAllStudents();
    setAllStudents(initialStudents);
    setSchoolSettings(settingsService.getSettings());

    // Smart auto-select first populated class/section/group
    const { populatedScopes } = summarizeAdmitScopes(initialStudents);
    if (populatedScopes.length > 0) {
      const first = populatedScopes[0];
      setSelectedGrade(first.grade);
      if (first.grade === '9th' || first.grade === '10th') {
        setSelectedGroup(first.group === 'সাধারণ' ? 'বিজ্ঞান' : first.group);
      } else {
        setSelectedSection(first.section || 'A');
      }
    }

    const syncExams = () => {
      const snap = getSyncedExamSetup();
      setSelectedExam((prev) => {
        if (userPickedExamRef.current && snap.examOptions.includes(prev)) {
          return prev;
        }
        return snap.defaultActiveExam;
      });
    };
    syncExams();

    const unsubStudents = studentService.subscribe(() => {
      setAllStudents(studentService.getAllStudents());
    });
    const unsubSettings = settingsService.subscribe((next) => {
      if (next) setSchoolSettings(next);
    });
    const unsubExams = examService.subscribe(() => {
      syncExams();
      setExamSetupVersion((v) => v + 1);
    });
    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === 'sms_exam_setup' ||
        e.key.startsWith('sms_special_considered_') ||
        e.key.startsWith('sms_marks_')
      ) {
        syncExams();
        setExamSetupVersion((v) => v + 1);
      }
    };
    const onWorkspaceSynced = () => setExamSetupVersion((v) => v + 1);
    window.addEventListener('storage', onStorage);
    window.addEventListener('sms_workspace_synced', onWorkspaceSynced);
    const unsubLang = languageService.subscribe((next) => {
      setUiLang(next);
      setDocLang(next);
    });

    return () => {
      unsubStudents();
      unsubSettings();
      unsubExams();
      unsubLang();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('sms_workspace_synced', onWorkspaceSynced);
    };
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (settingsMenuRef.current && !settingsMenuRef.current.contains(e.target as Node)) {
        setSettingsMenuOpen(false);
      }
    };
    if (settingsMenuOpen) document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [settingsMenuOpen]);

  useEffect(() => {
    if (!examOptions.includes(selectedExam)) {
      setSelectedExam(defaultActiveExam);
    }
  }, [examOptions, selectedExam, defaultActiveExam]);

  useEffect(() => {
    if (selectedGrade !== '9th' && selectedGrade !== '10th') {
      if (sectionValuesForGrade.length > 0 && !sectionValuesForGrade.includes(selectedSection)) {
        setSelectedSection(sectionValuesForGrade[0]);
      }
    }
  }, [selectedGrade, selectedSection, sectionValuesForGrade]);

  const isClass9or10 = selectedGrade === '9th' || selectedGrade === '10th';
  const effectiveGroup = isClass9or10 ? selectedGroup : 'সাধারণ';
  const scopeSummary = useMemo(() => summarizeAdmitScopes(allStudents), [allStudents]);

  useEffect(() => {
    if (!mounted) return;
    setSubjectOrderCodes(loadSubjectOrder(selectedGrade, effectiveGroup));
  }, [mounted, selectedGrade, effectiveGroup]);

  const rawCurriculumSubjects = useMemo(() => {
    if (!mounted) return [];
    return getActiveCurriculumSubjects(selectedGrade, effectiveGroup);
  }, [mounted, selectedGrade, effectiveGroup]);

  const orderedCurriculumSubjects = useMemo(
    () => applySubjectOrder(rawCurriculumSubjects, subjectOrderCodes),
    [rawCurriculumSubjects, subjectOrderCodes],
  );

  const configuredSubjects: TabulationSubjectSpec[] = useMemo(() => {
    if (!mounted) return [];
    return orderedCurriculumSubjects.map(
      (s: {
        code: string;
        name: string;
        fullMarks?: number;
        cq?: number;
        mcq?: number;
        practical?: number;
        ca?: number;
        isJointPass?: boolean;
        jointPairCode?: string;
        category?: string;
      }) => ({
        code: s.code,
        name: s.name,
        fullMarks: s.fullMarks || 100,
        cqFull: s.cq ?? 0,
        mcqFull: s.mcq ?? 0,
        practicalFull: s.practical ?? 0,
        caFull: s.ca ?? 0,
        isJointPass: Boolean(s.isJointPass),
        jointPairCode: s.jointPairCode,
        category: s.category,
        isOptional: Boolean(
          s.category &&
            (s.category.includes('৪র্থ') ||
              s.category.includes('ঐচ্ছিক') ||
              s.category.toLowerCase().includes('optional')),
        ),
      }),
    );
  }, [mounted, orderedCurriculumSubjects]);

  const scopedStudents = useMemo(
    () =>
      filterTabulationStudents({
        allStudents,
        grade: selectedGrade,
        section: selectedSection,
        groupBn: selectedGroup,
      }),
    [allStudents, selectedGrade, selectedSection, selectedGroup],
  );

  // Evaluate all students in scope & compute official class merit (auto-synced with prepared/published Rank Studio rule!)
  const evaluatedRows = useMemo(() => {
    if (!mounted) return [];
    void examSetupVersion;
    const rawRows = scopedStudents.map((st) => {
      const branchArg = isClass9or10
        ? st.groupBn === 'বিজ্ঞান'
          ? 'Science'
          : st.groupBn === 'মানবিক'
            ? 'Humanities'
            : 'Commerce'
        : st.sectionNorm;
      const evaluated = resultService.calculateStudentResult({
        examId: selectedExam,
        student: {
          id: st.id,
          roll: st.roll,
          name: st.name,
          optionalSubject: st.optionalSubject,
          religion: st.religion,
        },
        grade: selectedGrade,
        branch: branchArg,
        group: isClass9or10 ? st.groupBn : 'সাধারণ',
        passMode,
      });
      return buildTabulationRow(st, evaluated, configuredSubjects);
    });

    const scopeSelector = {
      grade: selectedGrade,
      branchOrSection: isClass9or10 ? selectedGroup : selectedSection,
      group: isClass9or10 ? selectedGroup : 'সাধারণ',
    };
    const isRankPrepared = examService.isScopeRankPrepared(selectedExam, scopeSelector);
    const scopedMaxFailCount = examService.getExamPublishMaxFailCount(selectedExam, scopeSelector);
    const specialConsideredIds = examService.getSpecialConsideredIds(
      selectedExam,
      selectedGrade,
      isClass9or10 ? selectedGroup : selectedSection,
      isClass9or10 ? selectedGroup : 'সাধারণ',
    );

    return assignTabulationMeritPositions(
      rawRows,
      tieBreakers,
      isRankPrepared
        ? {
            useUnifiedMerit: true,
            publishMaxFailCount: scopedMaxFailCount,
            specialConsideredIds,
          }
        : undefined,
    );
  }, [
    mounted,
    scopedStudents,
    selectedExam,
    selectedGrade,
    selectedSection,
    selectedGroup,
    isClass9or10,
    configuredSubjects,
    passMode,
    tieBreakers,
    examSetupVersion,
  ]);

  // Apply Sample Preview when real class is empty
  const baseRows = useMemo(() => {
    if (samplePreview && evaluatedRows.length === 0) {
      return buildSampleTabulationRows(
        selectedGrade,
        selectedSection,
        selectedGroup,
        configuredSubjects,
      );
    }
    return evaluatedRows;
  }, [
    samplePreview,
    evaluatedRows,
    selectedGrade,
    selectedSection,
    selectedGroup,
    configuredSubjects,
  ]);

  // Filter by pass/fail status & search query
  const displayedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseRows.filter((r) => {
      if (statusFilter === 'pass' && r.hasFailed) return false;
      if (statusFilter === 'fail' && !r.hasFailed) return false;
      if (
        q &&
        !r.name.toLowerCase().includes(q) &&
        !(r.nameEn || '').toLowerCase().includes(q) &&
        !r.roll.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [baseRows, statusFilter, searchQuery]);

  const summary = useMemo(() => computeTabulationSummary(displayedRows), [displayedRows]);

  const isOnlineMarksheetOn = useMemo(() => {
    if (!mounted) return false;
    void examSetupVersion;
    return examService.isOnlineMarksheetEnabled(selectedExam);
  }, [mounted, selectedExam, examSetupVersion]);

  const tabulationReadinessReport = useMemo(() => {
    void examSetupVersion;
    return auditExamAbsentAndMissing({
      examTitle: selectedExam,
      students: mounted ? (allStudents as unknown as Array<Record<string, unknown>>) : [],
      scope: {
        grade: selectedGrade,
        branchOrSection: isClass9or10 ? selectedGroup : selectedSection,
        group: isClass9or10 ? selectedGroup : 'সাধারণ',
      },
    });
  }, [mounted, selectedExam, allStudents, selectedGrade, selectedSection, selectedGroup, isClass9or10, examSetupVersion]);

  const handleToggleOnlineMarksheet = () => {
    const next = !isOnlineMarksheetOn;
    examService.setOnlineMarksheetEnabledByTitleOrId(selectedExam, next);
    setExamSetupVersion((v) => v + 1);
    showToast(
      next
        ? uiLang === 'bn'
          ? 'অনলাইন অফিশিয়াল মার্কশিট চালু (ON) করা হয়েছে।'
          : 'Online official marksheet enabled (ON).'
        : uiLang === 'bn'
          ? 'অনলাইন অফিশিয়াল মার্কশিট বন্ধ (OFF — শুধু সামারি) করা হয়েছে।'
          : 'Online official marksheet disabled (OFF — summary only).',
      'info',
    );
  };

  const handleToggleColumn = (key: ToggleableColumnKey) => {
    setColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleTextDensityChange = (density: TabulationTextDensity) => {
    setColumns((prev) => ({
      ...prev,
      textDensity: density,
      compactRows: density === 'compact',
    }));
  };

  const handleFitModeChange = (mode: TabulationFitMode) => {
    setColumns((prev) => ({ ...prev, fitMode: mode }));
    if (mode === 'fit-page') setZoomPercent(92);
    else if (mode === '100') setZoomPercent(100);
    else setZoomPercent(85);
  };

  const handleExportExcel = async () => {
    if (displayedRows.length === 0) return;
    const XLSX = await import('xlsx');
    const excelRows = buildTabulationExcelRows({
      rows: displayedRows,
      subjects: configuredSubjects,
      lang: docLang,
      columns,
    });
    const ws = XLSX.utils.json_to_sheet(excelRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tabulation');
    const examSlug = formatAdmitExamTitle(selectedExam, 'en').replace(/[^A-Za-z0-9]+/g, '_');
    const scopeSlug = isClass9or10 ? selectedGroup : `Sec_${selectedSection}`;
    XLSX.writeFile(wb, `Tabulation_${selectedGrade}_${scopeSlug}_${examSlug}.xlsx`);
  };

  const handleExportWord = () => {
    if (displayedRows.length === 0) return;
    const html = buildTabulationWordHtml({
      rows: displayedRows,
      subjects: configuredSubjects,
      summary,
      settings: schoolSettings,
      examTitle: selectedExam,
      grade: selectedGrade,
      section: selectedSection,
      groupBn: selectedGroup,
      lang: docLang,
      columns,
      paperSize,
    });
    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const examSlug = formatAdmitExamTitle(selectedExam, 'en').replace(/[^A-Za-z0-9]+/g, '_');
    const scopeSlug = isClass9or10 ? selectedGroup : `Sec_${selectedSection}`;
    a.href = url;
    a.download = `Tabulation_${selectedGrade}_${scopeSlug}_${examSlug}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    const examLabel = formatAdmitExamTitle(selectedExam, docLang);
    triggerProfessionalPrint([
      docLang === 'en' ? 'Tabulation Sheet' : 'টেবুলেশন শিট',
      examLabel,
      RANK_GRADE_BN_MAP[selectedGrade],
      isClass9or10 ? selectedGroup : `Section ${selectedSection}`,
    ]);
  };

  const paperSpec = TABULATION_PAPER_SPECS[paperSize];
  const escapeCssStr = (val: string) =>
    String(val || '')
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r?\n/g, ' ');
  const printFooterGradeLabel =
    docLang === 'en' ? RANK_GRADE_EN_MAP[selectedGrade] : RANK_GRADE_BN_MAP[selectedGrade];
  const printFooterScopeLabel = isClass9or10
    ? docLang === 'en'
      ? `Group: ${getRankGroupEn(selectedGroup)}`
      : `বিভাগ: ${selectedGroup}`
    : docLang === 'en'
      ? `Section: ${selectedSection}`
      : `শাখা: ${selectedSection}`;
  const printFooterClassText = escapeCssStr(
    docLang === 'en'
      ? `Class: ${printFooterGradeLabel} • ${printFooterScopeLabel}`
      : `শ্রেণি: ${printFooterGradeLabel} • ${printFooterScopeLabel}`,
  );
  const printFooterExamText = escapeCssStr(formatAdmitExamTitle(selectedExam, docLang));

  if (!mounted) {
    return (
      <div className="max-w-[98%] mx-auto py-16" suppressHydrationWarning>
        <div className="animate-pulse space-y-6">
          <div className="h-24 bg-slate-200 dark:bg-slate-800 rounded-3xl" />
          <div className="h-96 bg-slate-100 dark:bg-slate-800 rounded-3xl" />
        </div>
      </div>
    );
  }

  return (
    <div
      className="w-full max-w-full pb-16 print:p-0 print:m-0 font-sans text-slate-900 dark:text-white relative"
      suppressHydrationWarning
    >
      {/* DYNAMIC LANDSCAPE PRINT PAGE STYLES (A4 / Legal / A3 + per-page class footer) */}
      <style>{`
        @media print {
          @page {
            size: ${paperSpec.cssPageSize} !important;
            margin: 5mm 5mm 9mm 5mm !important;
            @bottom-left {
              content: "${printFooterClassText}";
              font-family: 'BanglaNumerals', 'Noto Sans Bengali', 'Hind Siliguri', sans-serif;
              font-size: 8.5pt;
              font-weight: 700;
              color: #0f172a;
              border-top: 0.6pt solid #94a3b8;
              padding-top: 1.5mm;
            }
            @bottom-center {
              content: "${printFooterExamText}";
              font-family: 'BanglaNumerals', 'Noto Sans Bengali', 'Hind Siliguri', sans-serif;
              font-size: 8pt;
              font-weight: 600;
              color: #334155;
              border-top: 0.6pt solid #94a3b8;
              padding-top: 1.5mm;
            }
            @bottom-right {
              content: "${docLang === 'en' ? 'Page ' : 'পৃষ্ঠা '}" counter(page) " / " counter(pages);
              font-family: 'BanglaNumerals', 'Noto Sans Bengali', 'Hind Siliguri', sans-serif;
              font-size: 8pt;
              font-weight: 700;
              color: #0f172a;
              border-top: 0.6pt solid #94a3b8;
              padding-top: 1.5mm;
            }
          }
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            forced-color-adjust: none !important;
          }
          .tabulation-zoom-wrapper {
            font-size: ${columns.fitMode === 'fit-page' ? '88%' : '100%'} !important;
          }
          .tabulation-print-table thead {
            display: table-header-group !important;
          }
          .tabulation-print-table tfoot {
            display: table-footer-group !important;
          }
          .tabulation-print-table .font-mono {
            font-family: 'BanglaNumerals', 'Noto Sans Bengali', ui-monospace, 'Plus Jakarta Sans', system-ui, sans-serif !important;
            font-variant-numeric: tabular-nums !important;
          }
          .tabulation-print-table tr,
          .tabulation-signature-block {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>

      {/* Mobile Slide-Over Control Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex print:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 w-[320px] max-w-[90vw] p-3 bg-slate-100 dark:bg-slate-950 h-full overflow-y-auto shadow-2xl">
            <TabulationControlRail
              examOptions={examOptions}
              selectedExam={selectedExam}
              onSelectExam={setSelectedExam}
              selectedGrade={selectedGrade}
              onSelectGrade={setSelectedGrade}
              selectedSection={selectedSection}
              onSelectSection={setSelectedSection}
              selectedGroup={selectedGroup}
              onSelectGroup={setSelectedGroup}
              gradeCounts={scopeSummary.byGrade}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              paperSize={paperSize}
              onPaperSizeChange={setPaperSize}
              docLang={docLang}
              onDocLangChange={setDocLang}
              columns={columns}
              onToggleColumn={handleToggleColumn}
              summary={summary}
              onCloseMobileDrawer={() => setMobileDrawerOpen(false)}
            />
          </div>
        </div>
      )}

      {/* SPLIT-PANE MASTER TABULATION STUDIO */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-start gap-4 print:block">
        {/* Desktop Collapsible Left Rail */}
        {railVisible && (
          <div className="hidden lg:block sticky top-4 print:hidden">
            <TabulationControlRail
              examOptions={examOptions}
              selectedExam={selectedExam}
              onSelectExam={setSelectedExam}
              selectedGrade={selectedGrade}
              onSelectGrade={setSelectedGrade}
              selectedSection={selectedSection}
              onSelectSection={setSelectedSection}
              selectedGroup={selectedGroup}
              onSelectGroup={setSelectedGroup}
              gradeCounts={scopeSummary.byGrade}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              paperSize={paperSize}
              onPaperSizeChange={setPaperSize}
              docLang={docLang}
              onDocLangChange={setDocLang}
              columns={columns}
              onToggleColumn={handleToggleColumn}
              summary={summary}
            />
          </div>
        )}

        {/* Right Wide Tabulation Canvas */}
        <div className="w-full flex-1 min-w-0 max-w-full space-y-3 print:space-y-0">
          {/* COMPACT REFERENCE-STYLE SINGLE-STRIP TOP TOOLBAR */}
          <div className="bg-white dark:bg-slate-900 px-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-2 print:hidden">
            {/* Left Cluster: Mobile Filter + Search + Show Checkboxes */}
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white text-xs font-black cursor-pointer"
              >
                <SlidersHorizontal size={13} /> ফিল্টার
              </button>

              {/* Quick Roll / Name Search */}
              <div className="relative w-36 sm:w-44">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Roll or name..."
                  className="w-full pl-7 pr-2.5 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-[11.5px] font-semibold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              {/* Show Checkboxes */}
              <div className="flex items-center gap-2 flex-wrap text-[11px] font-bold text-slate-700 dark:text-slate-200 pl-1">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">Show:</span>
                {(
                  [
                    { key: 'showCq', label: 'CQ' },
                    { key: 'showMcq', label: 'MCQ' },
                    { key: 'showPractical', label: 'Practical' },
                    { key: 'show4thSubject', label: 'Ex.4th GPA' },
                    { key: 'showOptionalSubject', label: 'Optional' },
                    { key: 'showMerit', label: 'Merit' },
                  ] as Array<{ key: ToggleableColumnKey; label: string }>
                ).map((chk) => (
                  <label
                    key={chk.key}
                    className="inline-flex items-center gap-1 cursor-pointer select-none hover:text-slate-950 dark:hover:text-white"
                  >
                    <input
                      type="checkbox"
                      checked={columns[chk.key]}
                      onChange={() => handleToggleColumn(chk.key)}
                      className="w-3.5 h-3.5 rounded accent-blue-600 cursor-pointer"
                    />
                    <span>{chk.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Right Cluster: Text Density + Paper + Fit + Sample + Excel/Word/Print */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Text Density Segmented Control */}
              <div className="flex items-center gap-1 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 font-semibold hidden xl:inline">
                  Text:
                </span>
                <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                  {TEXT_DENSITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleTextDensityChange(opt.id)}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold cursor-pointer transition ${
                        columns.textDensity === opt.id
                          ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-2xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Paper Selector */}
              <div className="flex items-center gap-1 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 font-semibold hidden xl:inline">
                  Paper:
                </span>
                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as TabulationPaperSize)}
                  aria-label="Paper size"
                  className="px-2 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-bold text-slate-800 dark:text-white cursor-pointer outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                >
                  <option value="a4">A4 Landscape</option>
                  <option value="legal">Legal Landscape</option>
                  <option value="a3">A3 Wide</option>
                </select>
              </div>

              {/* Fit Selector */}
              <div className="hidden sm:flex items-center gap-1 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 font-semibold hidden xl:inline">
                  Fit:
                </span>
                <select
                  value={columns.fitMode}
                  onChange={(e) => handleFitModeChange(e.target.value as TabulationFitMode)}
                  aria-label="Fit to page"
                  className="px-2 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-bold text-slate-800 dark:text-white cursor-pointer outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                >
                  <option value="fit-page">Fit to page</option>
                  <option value="100">100%</option>
                  <option value="auto">85%</option>
                </select>
              </div>

              {evaluatedRows.length === 0 && (
                <button
                  type="button"
                  onClick={() => setSamplePreview((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-black border transition cursor-pointer ${
                    samplePreview
                      ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400'
                  }`}
                >
                  <Eye size={13} /> {samplePreview ? 'নমুনা চালু' : 'নমুনা'}
                </button>
              )}

              {/* Settings & Options Dropdown (moved from Result Analytics Studio) */}
              <div className="relative" ref={settingsMenuRef}>
                <button
                  type="button"
                  onClick={() => setSettingsMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold hover:bg-slate-50 dark:hover:bg-slate-800 shadow-2xs cursor-pointer whitespace-nowrap"
                >
                  <Settings2 size={13} className="text-indigo-600 dark:text-indigo-400" />
                  <span>{uiLang === 'bn' ? 'সেটিংস ও অপশন' : 'Preferences'}</span>
                  <ChevronDown
                    size={12}
                    className={`transition-transform ${settingsMenuOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {settingsMenuOpen && (
                  <div className="absolute right-0 mt-2 w-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-3.5 space-y-3 z-50">
                    <div>
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                        {uiLang === 'bn' ? 'পাস মূল্যায়ন নিয়ম' : 'Pass Evaluation Rule'}
                      </div>
                      <select
                        value={passMode}
                        onChange={(e) => setPassMode(e.target.value as PassEvaluationMode)}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white cursor-pointer focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                      >
                        <option value="curriculum">
                          {uiLang === 'bn' ? 'পাঠ্যক্রম অনুযায়ী (স্মার্ট)' : 'Curriculum Default'}
                        </option>
                        <option value="total">
                          {uiLang === 'bn' ? 'সর্বমোট ৩৩% পাস (সম্মিলিত)' : 'Total 33% Cumulative'}
                        </option>
                        <option value="part_by_part">
                          {uiLang === 'bn' ? 'CQ/MCQ/PR আলাদা ৩৩% পাস' : 'Part-by-Part 33% Strict'}
                        </option>
                      </select>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next: AppLanguage = uiLang === 'bn' ? 'en' : 'bn';
                          languageService.setLanguage(next);
                          settingsService.updateSettings({ language: next });
                          setDocLang(next);
                          setSettingsMenuOpen(false);
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Languages size={14} className="text-emerald-600" />
                          {uiLang === 'bn' ? 'ইন্টারফেস ভাষা' : 'UI Language'}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px]">
                          {uiLang === 'bn' ? 'বাংলা → EN' : 'EN → বাংলা'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setHideHeader((v) => !v)}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          {hideHeader ? (
                            <Eye size={14} className="text-indigo-500" />
                          ) : (
                            <EyeOff size={14} className="text-slate-500" />
                          )}
                          {uiLang === 'bn' ? 'প্রিন্ট প্যাড হেডার' : 'Print Header'}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px]">
                          {hideHeader
                            ? uiLang === 'bn'
                              ? 'লুকানো'
                              : 'Hidden'
                            : uiLang === 'bn'
                              ? 'দৃশ্যমান'
                              : 'Visible'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSettingsMenuOpen(false);
                          setShowSubjectOrderModal(true);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <ListOrdered size={14} className="text-violet-500" />
                        {uiLang === 'bn' ? 'বিষয়ের কলাম ক্রম সাজান' : 'Customize Subject Order'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleColumn('showGradePoint')}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <span>
                          {uiLang === 'bn'
                            ? 'গ্রেড ও পয়েন্ট সাব-লেবেল'
                            : 'Subject Grade & Point'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                            columns.showGradePoint
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          {columns.showGradePoint ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleColumn('show4thSubject')}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <span>
                          {uiLang === 'bn'
                            ? '৪র্থ বিষয় ছাড়া GPA কলাম'
                            : 'GPA Excl. 4th Subject'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                            columns.show4thSubject
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          {columns.show4thSubject ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSettingsMenuOpen(false);
                          setShowTieModal(true);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <SlidersHorizontal size={14} className="text-amber-500" />
                        {uiLang === 'bn' ? 'মেধাক্রম টাই-ব্রেকার নিয়ম' : 'Tie-Breaker Ranking Rules'}
                      </button>

                      <div className="pt-1.5 mt-1 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isOnlineMarksheetOn}
                          onClick={handleToggleOnlineMarksheet}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          <span className="text-left">
                            <span className="block">
                              {uiLang === 'bn'
                                ? 'অনলাইন অফিশিয়াল মার্কশিট'
                                : 'Online Official Marksheet'}
                            </span>
                            <span className="block text-[10px] font-semibold text-slate-400">
                              {isOnlineMarksheetOn
                                ? uiLang === 'bn'
                                  ? 'সামারি + A4 মার্কশিট'
                                  : 'Summary + A4 Marksheet'
                                : uiLang === 'bn'
                                  ? 'শুধু মোবাইল সামারি'
                                  : 'Mobile Summary Only'}
                            </span>
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                              isOnlineMarksheetOn
                                ? 'bg-[#0B5D3B] text-white'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {isOnlineMarksheetOn ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Export & Print Buttons (Green Excel, Blue Word, Dark-Blue Print) */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={displayedRows.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
                >
                  <Download size={12} /> Excel
                </button>

                <button
                  type="button"
                  onClick={handleExportWord}
                  disabled={displayedRows.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-[11px] font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
                >
                  <FileText size={12} /> Word
                </button>

                <button
                  type="button"
                  onClick={handlePrint}
                  disabled={displayedRows.length === 0}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-950 dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-40 text-white text-[11px] font-bold shadow-2xs transition active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  <Printer size={12} /> Print
                </button>
              </div>
            </div>
          </div>

          {samplePreview && evaluatedRows.length === 0 && (
            <div className="px-4 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 text-xs font-bold flex flex-wrap items-center justify-between gap-2 print:hidden">
              <span className="flex items-center gap-1.5">
                <Sparkles size={14} className="text-amber-600" />
                বর্তমান শ্রেণিতে শিক্ষার্থী না থাকায় CQ/MCQ লাল ফেল-হাইলাইটসহ ৪ জন শিক্ষার্থীর নমুনা টেবুলেশন শিট দেখানো হচ্ছে।
              </span>
              <button
                type="button"
                onClick={() => setSamplePreview(false)}
                className="underline font-black cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          )}

          {/* Pre-Result Readiness Warning Banner (Absent 'A' Rolls & Missing 'M' Blocker) */}
          <ExamReadinessAlertBanner report={tabulationReadinessReport} />

          {/* LIVE BOARD-STYLE MATRIX TABULATION SHEET */}
          <TabulationSheetView
            rows={displayedRows}
            subjects={configuredSubjects}
            summary={summary}
            settings={schoolSettings}
            selectedExam={selectedExam}
            selectedGrade={selectedGrade}
            selectedSection={selectedSection}
            selectedGroup={selectedGroup}
            docLang={docLang}
            columns={columns}
            zoomPercent={zoomPercent}
            hideHeader={hideHeader}
            onEnableSamplePreview={() => setSamplePreview(true)}
          />
        </div>
      </div>

      {/* Configuration Modals (Subject Order & Merit Tie-Breaker Priority) */}
      <TieBreakerOrderModal
        key={`tab_tie_${showTieModal}`}
        isOpen={showTieModal}
        initialRules={tieBreakers}
        lang={uiLang}
        onSave={(next) => {
          setTieBreakers(next);
          saveTieBreakerRules(next);
          showToast(
            uiLang === 'bn'
              ? 'মেধাক্রম ও টাই-ব্রেকার নিয়ম সংরক্ষিত হয়েছে।'
              : 'Tie-breaker priority updated.',
            'success',
          );
        }}
        onClose={() => setShowTieModal(false)}
      />

      <SubjectOrderModal
        key={`tab_sub_${selectedGrade}_${effectiveGroup}_${showSubjectOrderModal}`}
        isOpen={showSubjectOrderModal}
        subjects={orderedCurriculumSubjects}
        defaultSubjects={rawCurriculumSubjects}
        lang={uiLang}
        onSave={(codes) => {
          setSubjectOrderCodes(codes);
          saveSubjectOrder(selectedGrade, effectiveGroup, codes);
          showToast(
            uiLang === 'bn' ? 'বিষয়ের কলাম ক্রম সংরক্ষিত হয়েছে।' : 'Subject order updated.',
            'success',
          );
        }}
        onClose={() => setShowSubjectOrderModal(false)}
      />

      {/* FLOATING BOTTOM-LEFT HIDE/SHOW PANEL PILL (Matches reference UX) */}
      <button
        type="button"
        onClick={() => setRailVisible((v) => !v)}
        className="hidden lg:inline-flex fixed bottom-5 left-5 z-30 items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-black shadow-lg border border-emerald-400/30 transition active:scale-95 cursor-pointer print:hidden"
      >
        {railVisible ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
        <span>{railVisible ? 'Hide Panel' : 'Show Panel'}</span>
      </button>
    </div>
  );
}

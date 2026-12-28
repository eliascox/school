'use client';

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { buildApiUrl } from '@/lib/apiOrigin';
import {
  Search,
  Printer,
  Download,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Calendar,
  BookOpen,
  User,
  GraduationCap,
  ShieldCheck,
  Award,
  Hash,
  TrendingUp,
  FileText,
  Lock,
  Sparkles,
  Home,
  Copy,
  Check,
  Cloud,
  RefreshCw,
  Phone,
  Mail,
  Table2,
  FileBadge2,
  UserPlus,
  Layers,
  Clock,
  Eye,
} from 'lucide-react';
import {
  settingsService,
  getEnglishSchoolName as resolveEnglishSchoolName,
  getEnglishAddress as resolveEnglishAddress,
} from '@/services/settingsService';
import { studentService } from '@/services/studentService';
import { examService, ExamItem } from '@/services/examService';
import { firebaseSyncService } from '@/services/firebaseSyncService';
import {
  MarksheetSheetCard,
  MARKSHEET_A4_PRINT_STYLES,
  generateStudentMarksheetData,
  getStudentsForClassSectionGroup,
  StudentProfile,
  SubjectMark,
} from '@/components/OfficialMarksheetSheet';
import { triggerProfessionalPrint } from '@/lib/printPdfUtils';
import {
  PortalLang,
  PORTAL_CLASS_OPTIONS,
  PORTAL_GROUP_OPTIONS,
  NCTB_GRADING_SCALE,
  normalizeRollDigits,
  formatPortalNumber,
  formatPortalClassName,
  formatPortalGroupName,
  pickDefaultExamTitle,
  buildResultShareUrl,
  evaluatePublicResultVisibility,
  ResultViewStatsSummary,
  normalizeResultViewStats,
  resolveOnlineRankBadgeMeta,
} from '@/lib/resultPortalUtils';
import {
  evaluateClassMarksheetsWithMerit,
  formatMeritPositionBn,
  formatMeritPositionEn,
} from '@/lib/marksheetStudioUtils';
import {
  buildClientResultCacheKey,
  buildPublicResultQueryUrl,
  computeExamPublishVersionToken,
  readCachedPublicResult,
  writeCachedPublicResult,
} from '@/lib/resultSnapshotUtils';
import { PublicPortalHeader, PublicPortalFooter } from '@/components/public/PublicPortalShell';

type MarksheetComputedData = ReturnType<typeof generateStudentMarksheetData>;
type ResultViewMode = 'marksheet' | 'breakdown';

function getGradeBadgeStyle(grade: string | undefined): string {
  switch (grade) {
    case 'A+':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    case 'A':
      return 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 border-teal-200 dark:border-teal-800';
    case 'A-':
      return 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300 border-sky-200 dark:border-sky-800';
    case 'B':
      return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
    case 'C':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    case 'D':
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    default:
      return 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }
}

function getGradeAccentBorder(grade: string | undefined): string {
  switch (grade) {
    case 'A+':
    case 'A':
      return 'border-l-[#0B5D3B] dark:border-l-emerald-500';
    case 'A-':
    case 'B':
      return 'border-l-indigo-500 dark:border-l-indigo-400';
    case 'C':
    case 'D':
      return 'border-l-amber-500 dark:border-l-amber-400';
    default:
      return 'border-l-rose-500 dark:border-l-rose-500';
  }
}

function ResultSearchContent() {
  const searchParams = useSearchParams();
  const initialUrlExam = searchParams.get('exam');
  const initialUrlGrade = searchParams.get('grade');
  const initialUrlGroup = searchParams.get('group');
  const initialUrlRoll = searchParams.get('roll');

  const [mounted, setMounted] = useState(false);
  const [lang, setLang] = useState<PortalLang>('bn');
  const [settings, setSettings] = useState(settingsService.getSettings());
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [cloudSyncedOnce, setCloudSyncedOnce] = useState(false);

  // Dynamic Examination state
  const [activeExams, setActiveExams] = useState<ExamItem[]>([]);

  // Form States
  const [selectedExam, setSelectedExam] = useState<string>(
    initialUrlExam || 'Annual Examination 2026'
  );
  const [selectedGrade, setSelectedGrade] = useState<string>(
    initialUrlGrade || '6th'
  );
  const [selectedGroup, setSelectedGroup] = useState<string>(
    initialUrlGroup || 'Science'
  );
  const [rollInput, setRollInput] = useState<string>(initialUrlRoll || '');

  // Border State
  const [borderImageUrl, setBorderImageUrl] = useState<string>('');

  // Result Search States
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [foundStudent, setFoundStudent] = useState<StudentProfile | null>(null);
  const [foundMarksheetData, setFoundMarksheetData] = useState<MarksheetComputedData | null>(null);
  const [isWithheldResult, setIsWithheldResult] = useState(false);
  const [resolvedMeritPosition, setResolvedMeritPosition] = useState<number | null>(null);
  const [resolvedTotalClassStudents, setResolvedTotalClassStudents] = useState<number>(0);
  const [isSpeciallyApprovedResult, setIsSpeciallyApprovedResult] = useState(false);
  const [serverShowMarksheet, setServerShowMarksheet] = useState<boolean | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [searchSuccess, setSearchSuccess] = useState<boolean>(false);
  const [pdfHelpToast, setPdfHelpToast] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [resultViewMode, setResultViewMode] = useState<ResultViewMode>('marksheet');
  const [portalViewStats, setPortalViewStats] = useState<ResultViewStatsSummary | null>(null);
  const [isCloudQuotaExceeded, setIsCloudQuotaExceeded] = useState(false);

  const autoSearchedRef = useRef(false);
  const examVersionsRef = useRef<Record<string, string>>({});

  const isBn = lang === 'bn';

  // Helper to resolve border URL from SchoolSettings
  const syncBorderFromSettings = useCallback((s: ReturnType<typeof settingsService.getSettings>) => {
    if (s.selectedBorderId && s.customBorders && s.customBorders.length > 0) {
      const found = s.customBorders.find((b) => b.id === s.selectedBorderId);
      if (found) {
        setBorderImageUrl(found.url);
        return;
      }
    }
    if (s.customBorderPng) {
      setBorderImageUrl(s.customBorderPng);
    }
  }, []);

  // 1. Dynamic Examination & Cloud Synchronization
  useEffect(() => {
    const loadExams = (preferUrl = false) => {
      const list = examService.getActiveExams();
      setActiveExams(list);
      if (list.length > 0) {
        setSelectedExam((prev) =>
          pickDefaultExamTitle(
            list,
            preferUrl ? initialUrlExam : prev,
            (title) => examService.formatExamNameForDisplay(title)
          )
        );
      }
    };

    loadExams(true);
    setIsSyncingCloud(true);
    (async () => {
      try {
        const res = await fetch(
          buildApiUrl('/api/public/result/', {
            settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
          })
        );
        const payload = await res.json().catch(() => null);
        if (res.ok && payload?.success) {
          setIsCloudQuotaExceeded(false);
          if (Array.isArray(payload.exams) && payload.exams.length > 0) {
            try {
              localStorage.setItem('sms_exam_setup', JSON.stringify(payload.exams));
              window.dispatchEvent(new CustomEvent('sms_exam_setup_changed', { detail: payload.exams }));
            } catch {}
          }
          if (payload.resultViews) {
            setPortalViewStats(normalizeResultViewStats(payload.resultViews));
          }
          if (payload.examVersions && typeof payload.examVersions === 'object') {
            examVersionsRef.current = payload.examVersions as Record<string, string>;
          }
          return;
        }
        if (payload?.quotaExceeded === true || res.status === 429) {
          setIsCloudQuotaExceeded(true);
        }
        // Only fall back to direct client Firestore reads when server Admin API is unavailable/unconfigured
        // and NOT when Firestore daily quota (429/quotaExceeded) is already exhausted.
        if (payload?.quotaExceeded !== true && res.status !== 429 && (res.status === 404 || payload?.serviceAccountConfigured === false)) {
          await firebaseSyncService.fetchPublicResultDataFromCloud();
        }
      } catch {
        try {
          await firebaseSyncService.fetchPublicResultDataFromCloud();
        } catch {}
      }
    })()
      .then(() => {
        loadExams(Boolean(initialUrlExam));
        const freshSettings = settingsService.getSettings();
        setSettings(freshSettings);
        syncBorderFromSettings(freshSettings);
        setCloudSyncedOnce(true);
      })
      .catch(() => {
        setCloudSyncedOnce(true);
      })
      .finally(() => {
        setIsSyncingCloud(false);
      });

    const unsubExams = examService.subscribe(() => loadExams(false));
    const handleExamEvent = () => loadExams(false);
    window.addEventListener('sms_exam_setup_changed', handleExamEvent);
    window.addEventListener('storage', handleExamEvent);

    return () => {
      unsubExams();
      window.removeEventListener('sms_exam_setup_changed', handleExamEvent);
      window.removeEventListener('storage', handleExamEvent);
    };
  }, [initialUrlExam, syncBorderFromSettings]);

  // 2. School Settings & Border Synchronization
  useEffect(() => {
    setMounted(true);
    const s = settingsService.getSettings();
    setSettings(s);
    syncBorderFromSettings(s);

    const unsub = settingsService.subscribe((next) => {
      setSettings(next);
      syncBorderFromSettings(next);
    });

    return () => unsub();
  }, [syncBorderFromSettings]);

  // Logic: Only Class 9 and 10 have group selection; Class 6-8 have neither group nor section
  const isClass9or10 = selectedGrade === '9th' || selectedGrade === '10th';

  const runSearch = useCallback(
    async (params: { exam: string; grade: string; group: string; roll: string; skipCloud?: boolean }) => {
      setErrorMsg('');
      setSearchSuccess(false);
      setIsWithheldResult(false);
      setResolvedMeritPosition(null);
      setResolvedTotalClassStudents(0);
      setIsSpeciallyApprovedResult(false);
      setServerShowMarksheet(null);
      setHasSearched(true);
      setIsSearching(true);

      let serverMeritPos: number | null | undefined = undefined;
      let serverTotalClassStudents = 0;
      let serverSpecApproved = false;
      let serverMarksheetFlag: boolean | null = null;
      let cloudQuotaExceeded = false;
      let cloudErrorBanner = '';

      const cleanRoll = normalizeRollDigits(params.roll);
      if (!cleanRoll) {
        setErrorMsg(
          isBn
            ? 'অনুগ্রহ করে শিক্ষার্থীর সঠিক রোল নম্বর লিখুন।'
            : 'Please enter a valid student roll number.'
        );
        setFoundStudent(null);
        setFoundMarksheetData(null);
        setIsWithheldResult(false);
        setIsSearching(false);
        return;
      }

      if (!params.skipCloud) {
        try {
          const visitorFlagKey = 'sms_result_visitor_counted_v1';
          const isUniqueVisitor =
            typeof window !== 'undefined' && !localStorage.getItem(visitorFlagKey);
          const matchedLocalExam = activeExams.find(
            (ex) => ex.title === params.exam || ex.id === params.exam,
          );
          const resolvedVersion =
            examVersionsRef.current[params.exam] ||
            (matchedLocalExam?.id ? examVersionsRef.current[matchedLocalExam.id] : '') ||
            computeExamPublishVersionToken(
              matchedLocalExam as unknown as Record<string, unknown> | undefined,
            );
          const clientCacheKey = buildClientResultCacheKey({
            exam: params.exam,
            grade: params.grade,
            group: params.group,
            roll: cleanRoll,
            version: resolvedVersion,
          });

          const applyServerResultPayload = (payload: Record<string, unknown>): boolean => {
            if (!payload?.success || !payload.student) return false;
            if (isUniqueVisitor) {
              try {
                localStorage.setItem(visitorFlagKey, '1');
              } catch {}
            }
            setPortalViewStats((prev) => ({
              totalViews: (prev?.totalViews ?? 0) + 1,
              uniqueVisitors: (prev?.uniqueVisitors ?? 0) + (isUniqueVisitor ? 1 : 0),
              eligibleViews: (prev?.eligibleViews ?? 0) + (payload.withheld ? 0 : 1),
              withheldViews: (prev?.withheldViews ?? 0) + (payload.withheld ? 1 : 0),
              perExam: prev?.perExam ?? {},
              lastViewedAt: new Date().toISOString(),
            }));
            if (Array.isArray(payload.exams) && payload.exams.length > 0) {
              localStorage.setItem('sms_exam_setup', JSON.stringify(payload.exams));
              window.dispatchEvent(
                new CustomEvent('sms_exam_setup_changed', { detail: payload.exams }),
              );
            }
            if (
              Array.isArray(payload.curriculumSubjects) &&
              payload.curriculumSubjects.length > 0
            ) {
              try {
                localStorage.setItem(
                  'sms_curriculum_subjects',
                  JSON.stringify(payload.curriculumSubjects),
                );
              } catch {}
            }
            if (typeof payload.showOnlineMarksheet === 'boolean') {
              serverMarksheetFlag = payload.showOnlineMarksheet;
              setServerShowMarksheet(payload.showOnlineMarksheet);
            }
            if (payload.withheld === true) {
              setFoundStudent(payload.student as StudentProfile);
              setFoundMarksheetData(null);
              setIsWithheldResult(true);
              setSearchSuccess(false);
              setIsSearching(false);
              setTimeout(() => {
                document
                  .getElementById('result-withheld-section')
                  ?.scrollIntoView({ behavior: 'smooth' });
              }, 150);
              return true;
            }
            if (payload.meritPosition !== undefined) {
              serverMeritPos =
                typeof payload.meritPosition === 'number' ? payload.meritPosition : null;
            }
            if (typeof payload.totalClassStudents === 'number') {
              serverTotalClassStudents = payload.totalClassStudents;
            }
            if (typeof payload.isSpeciallyApproved === 'boolean') {
              serverSpecApproved = payload.isSpeciallyApproved;
            }
            const existingRaw = localStorage.getItem('sms_students');
            const existingList: Array<{ id?: string }> = existingRaw ? JSON.parse(existingRaw) : [];
            const studentObj = payload.student as { id?: string };
            const mergedStudents = [
              studentObj,
              ...(Array.isArray(existingList)
                ? existingList.filter((s) => s?.id !== studentObj.id)
                : []),
            ];
            localStorage.setItem('sms_students', JSON.stringify(mergedStudents));
            studentService.notifyExternalUpdate?.();
            if (payload.markEntries && typeof payload.markEntries === 'object') {
              for (const [k, v] of Object.entries(
                payload.markEntries as Record<string, unknown>,
              )) {
                if (k.startsWith('sms_marks_') && typeof v === 'string') {
                  localStorage.setItem(k, v);
                }
              }
            }
            return false;
          };

          // Layer 1 (Browser sessionStorage Cache): 0 network calls on reload/print/re-search
          const cachedPayload = readCachedPublicResult<Record<string, unknown>>(clientCacheKey);
          if (cachedPayload && cachedPayload.success && cachedPayload.student) {
            const stoppedEarly = applyServerResultPayload(cachedPayload);
            if (stoppedEarly) return;
          } else {
            const baseApiUrl = buildApiUrl('/api/public/result/', {
              settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
            });
            const cdnGetUrl = buildPublicResultQueryUrl(baseApiUrl, {
              exam: params.exam,
              grade: params.grade,
              group: params.group,
              roll: cleanRoll,
              version: resolvedVersion,
            });

            // Layer 2 (Vercel Edge CDN GET) with clean fallback to legacy POST
            let res = await fetch(cdnGetUrl, { method: 'GET' });
            if (res.status === 405) {
              res = await fetch(baseApiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  exam: params.exam,
                  grade: params.grade,
                  group: params.group,
                  roll: cleanRoll,
                  isUniqueVisitor,
                }),
              });
            }

            if (res.ok) {
              const payload = (await res.json()) as Record<string, unknown>;
              if (payload?.success && payload.student) {
                if (typeof payload.snapshotVersion === 'string' && payload.snapshotVersion) {
                  examVersionsRef.current[params.exam] = payload.snapshotVersion;
                }
                writeCachedPublicResult(clientCacheKey, payload);
                const stoppedEarly = applyServerResultPayload(payload);
                if (stoppedEarly) return;
              }
            } else {
              const errPayload = await res.json().catch(() => null);
              if (res.status === 429 || errPayload?.quotaExceeded === true) {
                cloudQuotaExceeded = true;
                setIsCloudQuotaExceeded(true);
                if (typeof errPayload?.error === 'string') {
                  cloudErrorBanner = errPayload.error;
                }
              } else if (res.status !== 403 && res.status !== 404) {
                await firebaseSyncService.fetchPublicResultDataFromCloud();
              }
            }
          }
        } catch {
          try {
            await firebaseSyncService.fetchPublicResultDataFromCloud();
          } catch {
            // Offline / cached fallback is allowed
          }
        }
      }

      // 0. Strict Publication Gate
      const quotaBlocked = cloudQuotaExceeded || isCloudQuotaExceeded;
      const isExamPublished = examService.isExamResultPublished(params.exam);
      if (!isExamPublished) {
        setFoundStudent(null);
        setFoundMarksheetData(null);
        setIsSearching(false);
        setErrorMsg(
          quotaBlocked
            ? isBn
              ? cloudErrorBanner ||
                'সার্ভারের দৈনিক Firebase ডাটাবেস কোটা (Firestore Quota) শেষ হয়ে যাওয়ায় পরীক্ষার তথ্য ও ফলাফল ক্লাউড থেকে লোড করা যাচ্ছে না। অ্যাডমিন Firebase Blaze প্ল্যান চালু করলে বা কোটা রিসেট হওয়ার পর পুনরায় ফলাফল দেখা যাবে।'
              : 'Daily Firebase Firestore read quota has been exceeded, so published exam results cannot be loaded from cloud right now.'
            : isBn
              ? 'নির্বাচিত পরীক্ষার ফলাফল এখনো অনলাইনে প্রকাশিত হয়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন অথবা বিদ্যালয় কর্তৃপক্ষের সাথে যোগাযোগ করুন।'
              : 'The results for this examination have not been published yet. Please check back later or contact school authorities.'
        );
        return;
      }

      const class9or10 = params.grade === '9th' || params.grade === '10th';

      // 1. Load students for current selection (section 'all' so search works without section dropdown)
      const classStudents = getStudentsForClassSectionGroup(
        params.grade,
        'all',
        class9or10 ? params.group : 'General'
      );

      const targetRollNum = parseInt(cleanRoll.replace(/\D/g, ''), 10);

      // 2. Match student by roll number (normalized Bangla/English digits)
      let matched = classStudents.find((s) => {
        const sClean = normalizeRollDigits(s.roll || '');
        const sRollNum = parseInt(sClean.replace(/\D/g, ''), 10);
        return (!Number.isNaN(targetRollNum) && sRollNum === targetRollNum) || sClean === cleanRoll;
      });

      // 3. Fallback: Search across all stored students
      if (!matched) {
        const all = studentService.getAllStudents();
        const globalMatch = all.find((s) => {
          const sGrade = (s.grade || s.gradeBn || '').trim();
          const sClean = normalizeRollDigits(s.roll || '');
          const sRollNum = parseInt(sClean.replace(/\D/g, ''), 10);
          const isGradeMatch =
            sGrade === params.grade ||
            sGrade.includes(params.grade) ||
            (params.grade === '6th' && (sGrade.includes('6') || sGrade.includes('Six') || sGrade.includes('৬'))) ||
            (params.grade === '7th' && (sGrade.includes('7') || sGrade.includes('Seven') || sGrade.includes('৭'))) ||
            (params.grade === '8th' && (sGrade.includes('8') || sGrade.includes('Eight') || sGrade.includes('৮'))) ||
            (params.grade === '9th' && (sGrade.includes('9') || sGrade.includes('Nine') || sGrade.includes('৯'))) ||
            (params.grade === '10th' && (sGrade.includes('10') || sGrade.includes('Ten') || sGrade.includes('১০')));

          let isGroupMatch = true;
          if (class9or10) {
            const g = (s.group || '').toLowerCase();
            const selG = params.group.toLowerCase();
            isGroupMatch =
              g === selG ||
              g.includes(selG) ||
              (selG.includes('science') && (g.includes('science') || g.includes('বিজ্ঞান'))) ||
              (selG.includes('humanities') && (g.includes('humanities') || g.includes('মানবিক') || g.includes('arts'))) ||
              (selG.includes('business') && (g.includes('business') || g.includes('commerce') || g.includes('ব্যবসায়') || g.includes('ব্যবসায়')));
          }

          const isRollMatch =
            (!Number.isNaN(targetRollNum) && sRollNum === targetRollNum) || sClean === cleanRoll;
          return isGradeMatch && isGroupMatch && isRollMatch;
        });

        if (globalMatch) {
          const fallbackGuardian = (globalMatch as { guardian?: string }).guardian || '';
          matched = {
            id: globalMatch.id,
            roll: globalMatch.roll || cleanRoll,
            name: globalMatch.name,
            grade: params.grade,
            gradeBn: `Class ${params.grade.replace(/\D/g, '')}`,
            section: globalMatch.section || globalMatch.branch || 'A',
            group: class9or10 ? globalMatch.group || params.group : 'General',
            fatherName: globalMatch.fatherName || fallbackGuardian,
            motherName: globalMatch.motherName || '',
            session: globalMatch.session || String(new Date().getFullYear()),
            optionalSubject:
              globalMatch.optionalSubject ||
              (class9or10
                ? (globalMatch.group || params.group).includes('বিজ্ঞান') ||
                  (globalMatch.group || params.group).toLowerCase().includes('science')
                  ? 'Higher Mathematics'
                  : 'Agricultural Studies'
                : ''),
          };
        }
      }

      if (!matched) {
        setFoundStudent(null);
        setFoundMarksheetData(null);
        setErrorMsg(
          cloudQuotaExceeded
            ? isBn
              ? cloudErrorBanner ||
                'সার্ভারের দৈনিক Firebase ডাটাবেস কোটা শেষ হয়ে যাওয়ায় ক্লাউড থেকে ফলাফল লোড করা যাচ্ছে না। অনুগ্রহ করে অ্যাডমিন প্যানেল থেকে Firebase Blaze প্ল্যানে আপগ্রেড করুন অথবা কোটা রিসেট হওয়ার পর পুনরায় চেষ্টা করুন।'
              : 'Daily Firebase Firestore read quota has been exceeded. Please ask the school administrator to upgrade the Firebase plan or try again after quota reset.'
            : isBn
              ? 'নির্বাচিত পরীক্ষা, শ্রেণি ও রোল নম্বরের সাথে কোনো শিক্ষার্থীর তথ্য পাওয়া যায়নি। অনুগ্রহ করে তথ্যগুলো যাচাই করুন।'
              : 'No student record found for the selected examination, class, and roll number. Please verify your details.'
        );
        setIsSearching(false);
        return;
      }

      // 4. Calculate exact marksheet data using shared NCTB engine
      const marksData = generateStudentMarksheetData(matched, {
        selectedExam: params.exam,
        selectedGrade: params.grade,
        selectedBranch: matched.section || 'A',
      });

      // 5. Enforce per-class/per-exam fail-count publication threshold & special approval + compute unified Merit Position
      const maxAllowedFail = examService.getExamPublishMaxFailCount(params.exam, {
        grade: params.grade,
        branchOrSection: matched.section || 'A',
        group: class9or10 ? matched.group : 'সাধারণ',
      });
      const specialConsideredIds = examService.getSpecialConsideredIds(
        params.exam,
        params.grade,
        matched.section || 'A',
        class9or10 ? matched.group : 'সাধারণ',
      );
      const isApprovedLocally = specialConsideredIds.includes(matched.id) || serverSpecApproved;
      const visibility = evaluatePublicResultVisibility(marksData.failedCount ?? 0, maxAllowedFail);

      if (visibility.isWithheld && !isApprovedLocally) {
        // Keep marks & GPA completely private: render only dignified Pending/Withheld status notice
        setFoundStudent(matched);
        setFoundMarksheetData(null);
        setIsWithheldResult(true);
        setSearchSuccess(false);
        setIsSearching(false);
        setTimeout(() => {
          document.getElementById('result-withheld-section')?.scrollIntoView({ behavior: 'smooth' });
        }, 150);
        return;
      }

      // Compute class cohort unified Merit Position when local cohort is available, or use server merit
      let finalMeritPos: number | null = serverMeritPos ?? null;
      let finalTotalStudents = serverTotalClassStudents || classStudents.length || 1;
      let finalApproved = isApprovedLocally;

      const cohortPeers = classStudents.filter((st) =>
        class9or10
          ? true
          : String(st.section || 'A').trim().toUpperCase() ===
            String(matched.section || 'A').trim().toUpperCase(),
      );
      if (finalMeritPos === null && cohortPeers.length > 0 && serverMeritPos === undefined) {
        const evaluatedCohort = evaluateClassMarksheetsWithMerit(
          cohortPeers,
          (st) =>
            generateStudentMarksheetData(st, {
              selectedExam: params.exam,
              selectedGrade: params.grade,
              selectedBranch: st.section || matched.section || 'A',
            }),
          {
            selectedExam: params.exam,
            selectedGrade: params.grade,
            selectedBranch: matched.section || 'A',
            publishMaxFailCount: maxAllowedFail,
            specialConsideredIds,
          },
        );
        const selfRanked = evaluatedCohort.find((it) => it.student.id === matched.id);
        if (selfRanked) {
          finalMeritPos = selfRanked.meritPosition;
          finalTotalStudents = selfRanked.totalClassStudents;
          if (selfRanked.meritTier === 'special_approved') {
            finalApproved = true;
          }
        }
      }

      const resolvedMarksheetAllowed =
        serverMarksheetFlag !== null
          ? serverMarksheetFlag
          : examService.isOnlineMarksheetEnabled(params.exam);

      setIsWithheldResult(false);
      setResolvedMeritPosition(finalMeritPos);
      setResolvedTotalClassStudents(finalTotalStudents);
      setIsSpeciallyApprovedResult(finalApproved);
      setResultViewMode(resolvedMarksheetAllowed ? 'marksheet' : 'breakdown');
      setFoundStudent(matched);
      setFoundMarksheetData(marksData);
      setSearchSuccess(true);
      setIsSearching(false);

      setTimeout(() => {
        document.getElementById('result-dashboard-section')?.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    },
    [isBn, activeExams]
  );

  // Auto-run search if deep-linked with ?roll=...
  useEffect(() => {
    if (!mounted || !cloudSyncedOnce || autoSearchedRef.current) return;
    if (initialUrlRoll && initialUrlRoll.trim()) {
      autoSearchedRef.current = true;
      void runSearch({
        exam: selectedExam,
        grade: selectedGrade,
        group: selectedGroup,
        roll: initialUrlRoll,
      });
    }
  }, [mounted, cloudSyncedOnce, initialUrlRoll, selectedExam, selectedGrade, selectedGroup, runSearch]);

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    void runSearch({
      exam: selectedExam,
      grade: selectedGrade,
      group: selectedGroup,
      roll: rollInput,
    });
  };

  const handlePrintResult = () => {
    triggerProfessionalPrint([
      settings?.schoolName || 'SchoolPro',
      'Academic_Transcript',
      foundStudent?.grade || selectedGrade,
      foundStudent?.roll ? `Roll_${normalizeRollDigits(foundStudent.roll)}` : undefined,
      foundStudent?.name,
    ]);
  };

  const handleDownloadReportCard = () => {
    setPdfHelpToast(true);
    setTimeout(() => {
      handlePrintResult();
    }, 280);
    setTimeout(() => {
      setPdfHelpToast(false);
    }, 6500);
  };

  const handleCopyShareLink = async () => {
    if (typeof window === 'undefined' || !foundStudent) return;
    const shareUrl = buildResultShareUrl(window.location.origin, {
      exam: selectedExam,
      grade: selectedGrade,
      group: selectedGroup,
      roll: foundStudent.roll,
    });
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Fallback copy
      const input = document.createElement('input');
      input.value = shareUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const handleResetSearch = () => {
    setRollInput('');
    setFoundStudent(null);
    setFoundMarksheetData(null);
    setIsWithheldResult(false);
    setResolvedMeritPosition(null);
    setResolvedTotalClassStudents(0);
    setIsSpeciallyApprovedResult(false);
    setServerShowMarksheet(null);
    setHasSearched(false);
    setErrorMsg('');
    setSearchSuccess(false);
    setResultViewMode('breakdown');
  };

  if (!mounted) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-slate-800 dark:text-slate-200">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-[#0B5D3B] border-t-transparent rounded-full animate-spin" />
          <p className="text-slate-500 dark:text-slate-400 font-semibold text-sm">
            ফলাফল পোর্টাল লোড হচ্ছে...
          </p>
        </div>
      </div>
    );
  }

  // School branding resolved for selected UI language
  const schoolDisplayName = isBn
    ? settings?.schoolName || resolveEnglishSchoolName(settings)
    : resolveEnglishSchoolName(settings);
  const schoolDisplayAddress = isBn
    ? settings?.address || resolveEnglishAddress(settings)
    : resolveEnglishAddress(settings);

  // Selected examination metadata
  const currentExamMeta = activeExams.find(
    (ex) => ex.title === selectedExam || examService.formatExamNameForDisplay(ex.title) === selectedExam
  );
  const isCurrentExamPublished = examService.isExamResultPublished(selectedExam);
  const showOnlineMarksheet =
    serverShowMarksheet !== null
      ? serverShowMarksheet
      : examService.isOnlineMarksheetEnabled(selectedExam);
  const publishedExamCount = activeExams.filter((e) => Boolean(e.isPublished)).length;

  // Performance summary metrics
  const totalObtainedMarks = foundMarksheetData?.totalObtained ?? 0;
  const totalMaxMarks = foundMarksheetData?.totalFull ?? 0;
  const rawPercentage = totalMaxMarks > 0 ? (totalObtainedMarks / totalMaxMarks) * 100 : 0;
  const averagePercentage = rawPercentage.toFixed(1);
  const gpaScore = foundMarksheetData?.hasFailed
    ? '0.00'
    : foundMarksheetData?.finalGPA !== undefined
    ? foundMarksheetData.finalGPA.toFixed(2)
    : '0.00';
  const bonusGp = foundMarksheetData?.bonusGP ?? 0;
  const isPassed = !foundMarksheetData?.hasFailed;
  const overallGrade = foundMarksheetData?.overallGrade || 'N/A';
  const resultStatusLabel = isPassed
    ? isBn
      ? 'উত্তীর্ণ'
      : 'PASSED'
    : isBn
    ? 'অকৃতকার্য'
    : 'FAILED';
  const failedSubjectCount = foundMarksheetData?.failedCount ?? 0;
  const onlineRankMeta = resolveOnlineRankBadgeMeta({
    isPassed,
    failedCount: failedSubjectCount,
    isSpeciallyApproved: isSpeciallyApprovedResult,
    lang,
  });

  const subjectsList: SubjectMark[] = foundMarksheetData?.subjects || [];
  const optionalSubMark: SubjectMark | null = foundMarksheetData?.optionalSubject || null;
  const isPortalClass9or10 = Boolean(
    foundStudent && /9|10|৯|১০|nine|ten/i.test(`${foundStudent.grade || ''} ${foundStudent.gradeBn || ''}`),
  );
  const showPortalMcqCol =
    isPortalClass9or10 ||
    subjectsList.some((s) => Number(s.mcq || 0) > 0) ||
    Boolean(optionalSubMark && Number(optionalSubMark.mcq || 0) > 0);
  const showPortalPracCol =
    isPortalClass9or10 ||
    subjectsList.some((s) => Number(s.practical || s.ca || 0) > 0) ||
    Boolean(optionalSubMark && Number(optionalSubMark.practical || optionalSubMark.ca || 0) > 0);
  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans relative overflow-x-hidden selection:bg-[#0B5D3B] selection:text-white print:bg-white print:text-black print:min-h-0 print:h-auto print:block print:p-0 print:m-0">
      {/* Unified Public Portal Header */}
      <PublicPortalHeader
        activePortal="result"
        settings={settings}
        lang={lang}
        onLangChange={setLang}
        maxWidthClass="max-w-6xl"
      />

      {/* ═════════════════════════════════════════════════════════════ */}
      {/* 🎓 CRISP PEARL-EMERALD ARCHITECTURAL RESULT HEADER            */}
      {/* ═════════════════════════════════════════════════════════════ */}
      <section className="relative bg-gradient-to-b from-emerald-50/90 via-white to-[#F8FAFC] dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 border-b border-slate-200/80 dark:border-slate-800 pt-7 pb-16 sm:pt-9 sm:pb-20 overflow-hidden print:hidden">
        <div className="absolute -top-24 right-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 left-0 w-80 h-80 bg-amber-400/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-emerald-100/90 dark:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-800 text-[#0B5D3B] dark:text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
              <span>
                {isBn ? 'অফিশিয়াল অনলাইন ফলাফল পোর্টাল (NCTB)' : 'OFFICIAL NCTB RESULT PORTAL'}
              </span>
            </span>

            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-2xs">
              {isSyncingCloud ? (
                <>
                  <RefreshCw className="w-3 h-3 animate-spin text-[#0B5D3B]" />
                  <span>{isBn ? 'ক্লাউড ডাটা হালনাগাদ হচ্ছে...' : 'Syncing Live Data...'}</span>
                </>
              ) : isCloudQuotaExceeded && publishedExamCount === 0 ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <Cloud className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  <span>
                    {isBn
                      ? 'Firebase দৈনিক কোটা পূর্ণ • ক্লাউড সিঙ্ক অপেক্ষমান'
                      : 'Firebase Daily Quota Exceeded • Sync Paused'}
                  </span>
                </>
              ) : (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <Cloud className="w-3 h-3 text-[#0B5D3B] dark:text-emerald-400" />
                  <span>
                    {isBn
                      ? `লাইভ ডাটা সংযুক্ত • ${formatPortalNumber(publishedExamCount, lang)}টি প্রকাশিত পরীক্ষা`
                      : `Live Sync Active • ${publishedExamCount} Published Exam${publishedExamCount === 1 ? '' : 's'}`}
                  </span>
                </>
              )}
            </span>

            {portalViewStats && (portalViewStats.uniqueVisitors > 0 || portalViewStats.totalViews > 0) && (
              <span
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 shadow-2xs"
                title={
                  isBn
                    ? `মোট ${formatPortalNumber(portalViewStats.totalViews, lang)} বার ফলাফল দেখা হয়েছে`
                    : `${portalViewStats.totalViews} total result lookups`
                }
              >
                <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>
                  {isBn
                    ? `${formatPortalNumber(portalViewStats.uniqueVisitors || portalViewStats.totalViews, lang)} জন ফলাফল দেখেছেন`
                    : `${portalViewStats.uniqueVisitors || portalViewStats.totalViews} People Viewed`}
                </span>
              </span>
            )}
          </div>

          <div className="space-y-1.5 max-w-3xl mx-auto">
            <h1 className="text-[clamp(1.6rem,3.5vw,2.5rem)] font-black tracking-tight text-slate-900 dark:text-white leading-tight">
              {isBn ? (
                <>
                  অনলাইন পরীক্ষার <span className="vibrant-gradient-text">ফলাফল ও মার্কশিট</span>
                </>
              ) : (
                'Online Examination Results & Academic Transcript'
              )}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium leading-relaxed max-w-2xl mx-auto">
              {isBn
                ? 'পরীক্ষা, শ্রেণি এবং শিক্ষার্থীর রোল নম্বর দিয়ে তাৎক্ষণিক ফলাফল দেখুন এবং অফিশিয়াল A4 মার্কশিট প্রিন্ট অথবা PDF ডাউনলোড করুন।'
                : 'Instantly look up verified examination results by roll number and print or save your official A4 academic transcript as PDF.'}
            </p>
          </div>

          {activeExams.length > 0 && (
            <div role="group" aria-label="পরীক্ষা নির্বাচন" className="pt-1 flex flex-wrap items-center justify-center gap-2 max-w-4xl mx-auto">
              {activeExams.slice(0, 5).map((exam) => {
                const displayLabel = examService.formatExamNameForDisplay(exam.title);
                const isSelected =
                  selectedExam === exam.title ||
                  examService.formatExamNameForDisplay(selectedExam) === displayLabel;
                const isPub = Boolean(exam.isPublished);
                return (
                  <button
                    key={exam.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedExam(exam.title)}
                    className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold transition cursor-pointer border ${
                      isSelected
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-md shadow-emerald-900/15'
                        : 'bg-white dark:bg-slate-800 hover:border-emerald-300 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 shadow-2xs'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isPub ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                    <span className="truncate max-w-[200px]">{displayLabel}</span>
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded-full font-extrabold ${
                        isSelected
                          ? 'bg-white/20 text-white'
                          : isPub
                          ? 'bg-emerald-50 text-[#0B5D3B] dark:bg-emerald-950/80 dark:text-emerald-300'
                          : 'bg-amber-50 text-amber-900 dark:bg-amber-950/80 dark:text-amber-300'
                      }`}
                    >
                      {isPub
                        ? isBn
                          ? 'প্রকাশিত'
                          : 'Live'
                        : isCloudQuotaExceeded && publishedExamCount === 0
                          ? isBn
                            ? 'ক্লাউড অপেক্ষায়'
                            : 'Cloud Pending'
                          : isBn
                            ? 'অপ্রকাশিত'
                            : 'Pending'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ═════════════════════════════════════════════════════════════ */}
      {/* 🔍 MAIN CONTENT CONTAINER                                     */}
      {/* ═════════════════════════════════════════════════════════════ */}
      <main id="main-content" tabIndex={-1} className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 -mt-10 sm:-mt-12 pb-12 space-y-8 relative z-20 print:p-0 print:m-0 print:mt-0 print:pb-0 print:space-y-0 print:max-w-none print:w-full print:block">
        {/* ─── ELEVATED SEARCH CONSOLE CARD (print:hidden) ─── */}
        <div id="search-section" className="space-y-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-xl shadow-slate-900/8 dark:shadow-black/50 overflow-hidden">
            {/* Publication Status Strip */}
            {!isCurrentExamPublished ? (
              <div className="px-5 py-3 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200 text-xs sm:text-sm font-semibold">
                  <span className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-900/80 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                    <Lock className="w-3.5 h-3.5" />
                  </span>
                  <span>
                    {isCloudQuotaExceeded && publishedExamCount === 0
                      ? isBn
                        ? 'সার্ভারের দৈনিক Firebase ডাটাবেস কোটা শেষ হয়ে যাওয়ায় পরীক্ষার প্রকাশনা তালিকা ও ফলাফল লোড করা যাচ্ছে না — Blaze প্ল্যান চালু হলে বা কোটা রিসেট হলে স্বয়ংক্রিয়ভাবে প্রকাশিত ফলাফল দেখা যাবে।'
                        : 'Daily Firebase Firestore quota is exceeded, so published exam results cannot be loaded from cloud right now.'
                      : isBn
                        ? 'এই পরীক্ষার ফলাফল এখনো প্রকাশিত হয়নি — বিদ্যালয় কর্তৃপক্ষ প্রকাশ করলে এখান থেকে দেখতে পারবেন।'
                        : 'Results for this examination are not published yet. Please select a published exam or check back later.'}
                  </span>
                </div>
                {currentExamMeta?.date && (
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/50 px-2.5 py-1 rounded-md">
                    {currentExamMeta.date}
                  </span>
                )}
              </div>
            ) : (
              <div className="px-5 py-3 bg-emerald-50/90 dark:bg-emerald-950/40 border-b border-emerald-200/80 dark:border-emerald-800/60 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm font-semibold">
                  <span className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/80 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                  </span>
                  <span>
                    {isBn
                      ? 'ফলাফল প্রকাশিত হয়েছে — শ্রেণি ও রোল নম্বর লিখে আপনার পূর্ণাঙ্গ মার্কশিট দেখুন।'
                      : 'Examination results are published and live. Select class and enter your roll number below.'}
                  </span>
                </div>
                {currentExamMeta?.date && (
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-900/50 px-2.5 py-1 rounded-md">
                    {currentExamMeta.date}
                  </span>
                )}
              </div>
            )}

            {/* Search Form Controls */}
            <form onSubmit={handleSearch} className="p-5 sm:p-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end">
                {/* 1. Examination */}
                <div className={`${isClass9or10 ? 'lg:col-span-4' : 'lg:col-span-5'} space-y-1.5`}>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                    <span>{isBn ? 'পরীক্ষার নাম' : 'Examination'}</span>
                  </label>
                  <select
                    value={selectedExam}
                    onChange={(e) => setSelectedExam(e.target.value)}
                    className="w-full h-11 bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 text-sm font-semibold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-[#0B5D3B] cursor-pointer transition outline-none"
                  >
                    {activeExams.length > 0 ? (
                      activeExams.map((exam) => {
                        const displayLabel = examService.formatExamNameForDisplay(exam.title);
                        const isPub = Boolean(exam.isPublished);
                        return (
                          <option
                            key={exam.id}
                            value={exam.title}
                            className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                          >
                            {displayLabel} — {isPub ? (isBn ? 'প্রকাশিত ✓' : 'Published ✓') : isBn ? 'অপ্রকাশিত' : 'Unpublished'}
                          </option>
                        );
                      })
                    ) : (
                      <option value="Annual Examination 2026">
                        Annual Examination 2026
                      </option>
                    )}
                  </select>
                </div>

                {/* 2. Class */}
                <div className="lg:col-span-2 space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <GraduationCap className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                    <span>{isBn ? 'শ্রেণি' : 'Class'}</span>
                  </label>
                  <select
                    value={selectedGrade}
                    onChange={(e) => setSelectedGrade(e.target.value)}
                    className="w-full h-11 bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 text-sm font-semibold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-[#0B5D3B] cursor-pointer transition outline-none"
                  >
                    {PORTAL_CLASS_OPTIONS.map((cls) => (
                      <option
                        key={cls.value}
                        value={cls.value}
                        className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      >
                        {isBn ? cls.labelBn : cls.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 3. Group (Conditional ONLY for Class 9 & 10) */}
                {isClass9or10 && (
                  <div className="lg:col-span-2 space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                      <span>{isBn ? 'বিভাগ' : 'Group'}</span>
                    </label>
                    <select
                      value={selectedGroup}
                      onChange={(e) => setSelectedGroup(e.target.value)}
                      className="w-full h-11 bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 text-sm font-semibold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-[#0B5D3B] cursor-pointer transition outline-none"
                    >
                      {PORTAL_GROUP_OPTIONS.map((grp) => (
                        <option
                          key={grp.value}
                          value={grp.value}
                          className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        >
                          {isBn ? grp.labelBn : grp.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* 4. Roll Number (supports Bangla & English digits) */}
                <div className={`${isClass9or10 ? 'lg:col-span-2' : 'lg:col-span-2'} space-y-1.5`}>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Hash className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                    <span>{isBn ? 'রোল নম্বর' : 'Roll Number'}</span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={rollInput}
                      onChange={(e) => setRollInput(e.target.value)}
                      placeholder={isBn ? 'যেমন: ০১ বা 01' : 'e.g. 01'}
                      className="w-full h-11 bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 pr-8 text-sm font-bold text-slate-900 dark:text-white placeholder-slate-400 font-mono focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-[#0B5D3B] transition outline-none"
                    />
                    {rollInput && (
                      <button
                        type="button"
                        onClick={() => setRollInput('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs p-1 rounded cursor-pointer"
                        title={isBn ? 'মুছুন' : 'Clear'}
                        aria-label={isBn ? 'রোল নম্বর মুছুন' : 'Clear roll number'}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>

                {/* 5. Submit & Reset Actions */}
                <div
                  className={`${
                    isClass9or10 ? 'sm:col-span-2 lg:col-span-2' : 'sm:col-span-2 lg:col-span-3'
                  } flex items-center gap-2`}
                >
                  <button
                    type="submit"
                    disabled={isSearching}
                    className="flex-1 h-11 px-4 rounded-xl bg-[#0B5D3B] hover:bg-emerald-800 text-white font-bold text-sm shadow-md shadow-emerald-900/20 transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {isSearching ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>{isBn ? 'খোঁজা হচ্ছে...' : 'Searching...'}</span>
                      </>
                    ) : (
                      <>
                        <Search className="w-4 h-4" />
                        <span>{isBn ? 'ফলাফল দেখুন' : 'View Result'}</span>
                      </>
                    )}
                  </button>

                  {hasSearched && (
                    <button
                      type="button"
                      onClick={handleResetSearch}
                      className="h-11 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs border border-slate-200 dark:border-slate-700 transition flex items-center justify-center gap-1 cursor-pointer shrink-0"
                      title={isBn ? 'নতুন অনুসন্ধান' : 'Reset search'}
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span className="hidden xl:inline">{isBn ? 'রিসেট' : 'Reset'}</span>
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>

          {/* Inline Error Alert */}
          {errorMsg && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-rose-900 dark:text-rose-200 text-sm flex items-start gap-3 shadow-xs">
              <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">{errorMsg}</p>
                <p className="text-xs text-rose-700/85 dark:text-rose-300/80">
                  {isBn
                    ? 'সঠিক পরীক্ষা, শ্রেণি (নবম-দশম হলে বিভাগ) এবং রোল নম্বর যাচাই করে পুনরায় চেষ্টা করুন।'
                    : 'Please double-check the selected examination, class, group (for Class 9–10), and roll number.'}
                </p>
              </div>
            </div>
          )}

          {/* Subtle Success Confirmation */}
          {searchSuccess && foundStudent && isCurrentExamPublished && (
            <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  {isBn ? (
                    <>
                      <strong>{foundStudent.name}</strong> (রোল:{' '}
                      <span className="font-mono font-bold">
                        {formatPortalNumber(foundStudent.roll, lang)}
                      </span>
                      )-এর ফলাফল সফলভাবে পাওয়া গেছে।
                    </>
                  ) : (
                    <>
                      Verified result loaded for <strong>{foundStudent.name}</strong> (Roll:{' '}
                      <span className="font-mono font-bold">{foundStudent.roll}</span>).
                    </>
                  )}
                </span>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" />
                {isBn ? 'যাচাইকৃত রেকর্ড' : 'Verified'}
              </span>
            </div>
          )}
        </div>

        {/* ═════════════════════════════════════════════════════════════ */}
        {/* 🔒 UNPUBLISHED EXAM NOTICE (When searched on unpublished exam) */}
        {/* ═════════════════════════════════════════════════════════════ */}
        {hasSearched && !isCurrentExamPublished && (
          <div className="max-w-2xl mx-auto p-8 rounded-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 text-center space-y-4 shadow-md print:hidden">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center mx-auto text-amber-600 dark:text-amber-400">
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'ফলাফল এখনো প্রকাশিত হয়নি' : 'Results Not Published Yet'}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {isBn ? (
                  <>
                    <strong>&ldquo;{examService.formatExamNameForDisplay(selectedExam)}&rdquo;</strong>-এর
                    ফলাফল এখনো অনলাইনে উন্মুক্ত করা হয়নি।
                  </>
                ) : (
                  <>
                    Official results for{' '}
                    <strong>&ldquo;{examService.formatExamNameForDisplay(selectedExam)}&rdquo;</strong> have
                    not been released online yet.
                  </>
                )}
              </p>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={handleResetSearch}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-slate-700 transition cursor-pointer"
              >
                {isBn ? 'অন্য পরীক্ষা নির্বাচন করুন' : 'Select Another Exam'}
              </button>
            </div>
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════════ */}
        {/* 📘 PRE-SEARCH INSTITUTIONAL GUIDE & NCTB GRADING SCALE        */}
        {/* ═════════════════════════════════════════════════════════════ */}
        {!foundStudent && (!hasSearched || isCurrentExamPublished) && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 print:hidden">
            {/* Left: Step-by-step Guide + Helpdesk */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 shadow-xs flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center border border-emerald-200/70 dark:border-emerald-800">
                      <BookOpen className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {isBn ? 'অনলাইনে ফলাফল দেখার নিয়মাবলি' : 'How to Check Your Result'}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isBn
                          ? 'সহজ ৩টি ধাপে আপনার অফিশিয়াল মার্কশিট সংগ্রহ করুন'
                          : 'Retrieve your verified A4 marksheet in 3 quick steps'}
                      </p>
                    </div>
                  </div>
                </div>

                <ol className="space-y-3.5">
                  {[
                    {
                      step: isBn ? '০১' : '01',
                      title: isBn ? 'পরীক্ষা ও শ্রেণি নির্বাচন করুন' : 'Select Examination & Class',
                      desc: isBn
                        ? 'উপরের তালিকা থেকে প্রকাশিত পরীক্ষা এবং আপনার শ্রেণি (৬ষ্ঠ থেকে ১০ম) নির্বাচন করুন। নবম-দশম শ্রেণির ক্ষেত্রে বিভাগ (বিজ্ঞান/মানবিক/ব্যবসায় শিক্ষা) বেছে নিন।'
                        : 'Pick a published examination and your class (Class 6 to 10). For Class 9 and 10, also choose your academic group.',
                    },
                    {
                      step: isBn ? '০২' : '02',
                      title: isBn ? 'সঠিক রোল নম্বর লিখুন' : 'Enter Student Roll Number',
                      desc: isBn
                        ? 'বাংলা (০১) অথবা ইংরেজি (01)—যেকোনো সংখ্যায় শিক্ষার্থীর রোল নম্বর লিখে "ফলাফল দেখুন" বাটনে ক্লিক করুন।'
                        : 'Enter your roll number in either Bangla or English digits and click "View Result".',
                    },
                    {
                      step: isBn ? '০৩' : '03',
                      title: isBn ? 'A4 মার্কশিট প্রিন্ট বা PDF ডাউনলোড করুন' : 'Print or Save Official A4 PDF',
                      desc: isBn
                        ? 'ফলাফল যাচাই করে সরাসরি প্রিন্ট করুন অথবা "PDF ডাউনলোড" বাটন থেকে "Save as PDF" নির্বাচন করে সংরক্ষণ করুন।'
                        : 'Review your subject-wise GPA summary and click "Download PDF" or "Print A4" for an official clean copy.',
                    },
                  ].map((item) => (
                    <li key={item.step} className="flex items-start gap-3.5">
                      <span className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B5D3B] dark:text-emerald-400 font-mono text-xs font-black flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-700 mt-0.5">
                        {item.step}
                      </span>
                      <div className="space-y-0.5">
                        <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                          {item.title}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {item.desc}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Helpdesk & Quick Links Strip */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                  {settings?.phone && (
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Phone className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                      {formatPortalNumber(settings.phone, lang)}
                    </span>
                  )}
                  {settings?.email && (
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Mail className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                      {settings.email}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href="/admission"
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                    <span>{isBn ? 'অনলাইন ভর্তি' : 'Admission'}</span>
                  </Link>
                  <Link
                    href="/verify-certificate"
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
                  >
                    <FileBadge2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    <span>{isBn ? 'সনদ যাচাই' : 'Verify Certificate'}</span>
                  </Link>
                </div>
              </div>
            </div>

            {/* Right: Official NCTB Grading Scale Reference */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center border border-emerald-200/70 dark:border-emerald-800">
                    <Award className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {isBn ? 'সরকারি NCTB গ্রেডিং স্কেল' : 'Official NCTB Grading Scale'}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isBn ? 'সর্বোচ্চ জিপিএ ৫.০০ ভিত্তিক মূল্যায়ন' : '5.00 GPA Secondary Evaluation Standard'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-b border-slate-200/80 dark:border-slate-700">
                      <th className="py-2 px-3 text-left font-bold">
                        {isBn ? 'নম্বর (%)' : 'Marks (%)'}
                      </th>
                      <th className="py-2 px-3 text-center font-bold">
                        {isBn ? 'গ্রেড' : 'Grade'}
                      </th>
                      <th className="py-2 px-3 text-center font-bold">
                        {isBn ? 'পয়েন্ট' : 'GP'}
                      </th>
                      <th className="py-2 px-3 text-right font-bold">
                        {isBn ? 'মন্তব্য' : 'Remarks'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {NCTB_GRADING_SCALE.map((row) => (
                      <tr
                        key={row.grade}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2 px-3 font-mono font-semibold text-slate-700 dark:text-slate-200">
                          {isBn ? row.intervalBn : row.interval}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <span
                            className={`inline-flex items-center justify-center min-w-[34px] px-2 py-0.5 rounded-md font-extrabold border text-[11px] ${row.badgeClass}`}
                          >
                            {row.grade}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-100">
                          {isBn ? row.pointBn : row.point}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400 font-medium">
                          {isBn ? row.remarkBn : row.remarkEn}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* ═════════════════════════════════════════════════════════════ */}
        {/* ⏳ WITHHELD / PENDING RESULT NOTICE (Beyond Publish Threshold) */}
        {/* ═════════════════════════════════════════════════════════════ */}
        {foundStudent && isWithheldResult && isCurrentExamPublished && (
          <div
            id="result-withheld-section"
            className="max-w-2xl mx-auto p-6 sm:p-8 rounded-2xl bg-white dark:bg-slate-900 border border-amber-300/90 dark:border-amber-800/70 text-center space-y-5 shadow-md"
          >
            <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center mx-auto text-amber-600 dark:text-amber-400">
              <Clock className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                <Clock className="w-3.5 h-3.5" />
                <span>{isBn ? 'ফলাফল অপেক্ষামান' : 'RESULT PENDING'}</span>
              </div>

              <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                {foundStudent.name}
              </h3>

              <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>
                  {isBn ? 'রোল:' : 'Roll:'}{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {formatPortalNumber(foundStudent.roll, lang)}
                  </strong>
                </span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span>{formatPortalClassName(foundStudent.grade, lang)}</span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span>
                  {isBn ? `শাখা: ${foundStudent.section || 'A'}` : `Section ${foundStudent.section || 'A'}`}
                </span>
                {isClass9or10 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span>{formatPortalGroupName(foundStudent.group, lang)}</span>
                  </>
                )}
              </div>

              <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {examService.formatExamNameForDisplay(selectedExam)}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 text-xs sm:text-sm font-semibold text-amber-950 dark:text-amber-200 leading-relaxed">
              {isBn
                ? 'আপনার ফলাফল বর্তমানে অপেক্ষামান (Pending) রয়েছে। বিস্তারিত তথ্যের জন্য অনুগ্রহ করে শ্রেণিশিক্ষক বা বিদ্যালয় অফিসে যোগাযোগ করুন।'
                : 'Your result is currently marked as Pending. Please contact your class teacher or the school office for further details.'}
            </div>

            {settings?.phone && (
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                <span>
                  {isBn ? 'বিদ্যালয় অফিস:' : 'School Office:'} {formatPortalNumber(settings.phone, lang)}
                </span>
              </p>
            )}

            <div>
              <button
                type="button"
                onClick={handleResetSearch}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-slate-700 transition cursor-pointer"
              >
                {isBn ? 'অন্য রোল খুঁজুন' : 'Search Another Roll'}
              </button>
            </div>
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════════ */}
        {/* 📊 EXECUTIVE RESULT SHOWCASE & OFFICIAL A4 TRANSCRIPT         */}
        {/* ═════════════════════════════════════════════════════════════ */}
        {foundStudent && foundMarksheetData && isCurrentExamPublished && (
          <div
            id="result-dashboard-section"
            className="space-y-6 pt-1 print:space-y-0 print:pt-0 print:p-0 print:m-0 print:block print:w-full"
          >
            {/* 1. Executive Result Command Card — Balanced Split with Dedicated Merit/Consideration Rank Box (Hidden on Print) */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-md shadow-slate-900/5 print:hidden">
              <div
                className={`h-1.5 w-full ${
                  onlineRankMeta.isConsideration
                    ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500'
                    : 'bg-gradient-to-r from-[#0B5D3B] via-emerald-500 to-[#F4B400]'
                }`}
              />
              <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
                {/* Left Side: Student Identity & Actions */}
                <div className="md:col-span-7 p-4 sm:p-6 flex flex-col justify-center space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black tracking-wide border ${
                        isPassed
                          ? 'bg-emerald-50 text-[#0B5D3B] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                      }`}
                    >
                      {isPassed ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5" />
                      )}
                      {resultStatusLabel}
                    </span>
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      {examService.formatExamNameForDisplay(selectedExam)}
                    </span>
                    {isSpeciallyApprovedResult && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800">
                        {isBn ? 'বিশেষ অনুমতি প্রাপ্ত' : 'Specially Approved'}
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight break-words">
                    {foundStudent.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] sm:text-xs text-slate-600 dark:text-slate-400 font-semibold">
                    <span>
                      {isBn ? 'রোল:' : 'Roll:'}{' '}
                      <strong className="tabular-nums text-slate-900 dark:text-white font-extrabold">
                        {formatPortalNumber(foundStudent.roll, lang)}
                      </strong>
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span className="text-slate-800 dark:text-slate-200">{formatPortalClassName(foundStudent.grade, lang)}</span>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span>
                      {isBn ? `শাখা: ${foundStudent.section || 'A'}` : `Section ${foundStudent.section || 'A'}`}
                    </span>
                    {isClass9or10 && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">•</span>
                        <span>{formatPortalGroupName(foundStudent.group, lang)}</span>
                      </>
                    )}
                    {foundStudent.fatherName && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">•</span>
                        <span>
                          {isBn ? 'পিতা:' : 'Father:'} {foundStudent.fatherName}
                        </span>
                      </>
                    )}
                  </div>

                  {showOnlineMarksheet && (
                    <div className="pt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadReportCard}
                        className="px-4 py-2 rounded-xl bg-[#0B5D3B] hover:bg-emerald-800 text-white text-xs font-bold shadow-sm transition flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{isBn ? 'PDF ডাউনলোড' : 'Download PDF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintResult}
                        className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-white text-xs font-bold border border-slate-200 dark:border-slate-700 transition flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                        <span>{isBn ? 'প্রিন্ট (A4)' : 'Print A4'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Right Side: Dedicated Executive Merit / Consideration Rank Box */}
                <div
                  className={`md:col-span-5 border-t md:border-t-0 md:border-l p-4 sm:p-6 flex items-center justify-between gap-3 ${
                    onlineRankMeta.isConsideration
                      ? 'border-amber-200/90 dark:border-amber-800/60 bg-gradient-to-br from-amber-50 via-white to-rose-50/80 dark:from-amber-950/40 dark:via-slate-900 dark:to-rose-950/25'
                      : 'border-emerald-100 dark:border-indigo-900/60 bg-gradient-to-br from-emerald-50/80 via-white to-amber-50/75 dark:from-indigo-950/50 dark:via-slate-900 dark:to-amber-950/25'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 sm:w-13 sm:h-13 rounded-2xl bg-gradient-to-br text-white flex items-center justify-center shadow-sm shrink-0 ${
                        onlineRankMeta.isConsideration
                          ? 'from-amber-500 to-rose-500'
                          : 'from-[#F4B400] to-amber-600'
                      }`}
                    >
                      <Award className="w-6 h-6 sm:w-7 sm:h-7" />
                    </div>
                    <div className="min-w-0">
                      <span
                        className={`text-sm font-black tracking-wide block ${
                          onlineRankMeta.isConsideration
                            ? 'text-amber-800 dark:text-amber-200'
                            : 'text-[#0B5D3B] dark:text-emerald-300'
                        }`}
                      >
                        {onlineRankMeta.title}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mt-0.5 leading-snug">
                        {onlineRankMeta.subtitle}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`text-3xl sm:text-4xl lg:text-[42px] font-black tracking-tight leading-none tabular-nums ${
                        onlineRankMeta.isConsideration
                          ? 'text-amber-900 dark:text-amber-100'
                          : 'text-[#0B5D3B] dark:text-white'
                      }`}
                    >
                      {resolvedMeritPosition !== null
                        ? isBn
                          ? formatMeritPositionBn(resolvedMeritPosition)
                          : formatMeritPositionEn(resolvedMeritPosition)
                        : '—'}
                    </div>
                    {resolvedMeritPosition !== null && resolvedTotalClassStudents > 0 && (
                      <div
                        className={`mt-1.5 inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-extrabold tabular-nums ${
                          onlineRankMeta.isConsideration
                            ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200'
                            : 'bg-emerald-100 dark:bg-emerald-900/60 text-[#0B5D3B] dark:text-emerald-200'
                        }`}
                      >
                        {isBn
                          ? `মোট ${formatPortalNumber(resolvedTotalClassStudents, 'bn')} জনে`
                          : `of ${resolvedTotalClassStudents}`}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* PDF Tip Banner */}
              {pdfHelpToast && (
                <div className="mt-4 p-3 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-700/60 rounded-xl text-emerald-900 dark:text-emerald-200 text-xs flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {isBn ? (
                      <>
                        টিপস: প্রিন্ট ডায়ালগে Destination হিসেবে <strong>&ldquo;Save as PDF&rdquo;</strong> নির্বাচন
                        করলে সম্পূর্ণ A4 মার্কশিট নিখুঁত PDF হিসেবে ডাউনলোড হবে।
                      </>
                    ) : (
                      <>
                        Tip: Choose <strong>&ldquo;Save as PDF&rdquo;</strong> as the Destination in the print dialog
                        to save your crisp A4 academic transcript.
                      </>
                    )}
                  </span>
                </div>
              )}
            </div>

            {/* 2. Four Crisp Executive KPI Metric Cards (Hidden on Print) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 print:hidden">
              {/* KPI 1: Total Marks */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-t-2 border-t-[#0B5D3B] rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-bold text-slate-600 dark:text-slate-400">
                  <span>{isBn ? 'মোট প্রাপ্ত নম্বর' : 'Total Marks'}</span>
                  <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 flex items-center justify-center shrink-0">
                    <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#0B5D3B] dark:text-emerald-400" />
                  </span>
                </div>
                <div className="text-xl sm:text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight leading-none">
                  {formatPortalNumber(totalObtainedMarks, lang)}{' '}
                  <span className="text-xs sm:text-sm font-semibold text-slate-400">
                    / {formatPortalNumber(totalMaxMarks, lang)}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isPassed ? 'bg-[#0B5D3B] dark:bg-emerald-500' : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, rawPercentage))}%` }}
                  />
                </div>
              </div>

              {/* KPI 2: Overall Percentage */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-t-2 border-t-teal-600 rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-bold text-slate-600 dark:text-slate-400">
                  <span>{isBn ? 'শতকরা হার' : 'Overall Percentage'}</span>
                  <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-teal-50 dark:bg-teal-950/70 flex items-center justify-center shrink-0">
                    <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-teal-600 dark:text-teal-400" />
                  </span>
                </div>
                <div className="text-xl sm:text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight leading-none">
                  {formatPortalNumber(averagePercentage, lang)}%
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium pt-0.5">
                  {isBn
                    ? `মোট ${formatPortalNumber(subjectsList.length + (optionalSubMark ? 1 : 0), lang)}টি বিষয়ে মূল্যায়িত`
                    : `Across ${subjectsList.length + (optionalSubMark ? 1 : 0)} evaluated subjects`}
                </p>
              </div>

              {/* KPI 3: Final GPA */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-t-2 border-t-indigo-600 rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-bold text-slate-600 dark:text-slate-400">
                  <span>{isBn ? 'চূড়ান্ত জিপিএ' : 'Final GPA'}</span>
                  <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-600 dark:text-indigo-400" />
                  </span>
                </div>
                <div className="text-xl sm:text-3xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight leading-none">
                  {formatPortalNumber(gpaScore, lang)}{' '}
                  <span className="text-xs sm:text-sm font-semibold text-slate-400">
                    / {formatPortalNumber('5.00', lang)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium pt-0.5">
                  {bonusGp > 0 && isPassed
                    ? isBn
                      ? `৪র্থ বিষয় বোনাস: +${formatPortalNumber(bonusGp.toFixed(2), lang)} পয়েন্ট`
                      : `Includes +${bonusGp.toFixed(2)} 4th-subject bonus`
                    : isBn
                    ? 'NCTB ৫.০০ স্কেল অনুযায়ী'
                    : 'NCTB 5.00 GPA Scale'}
                </p>
              </div>

              {/* KPI 4: Grade & Status */}
              <div
                className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-t-2 rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-2 ${
                  isPassed ? 'border-t-emerald-600' : 'border-t-rose-500'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-bold text-slate-600 dark:text-slate-400">
                  <span>{isBn ? 'লেটার গ্রেড ও ফলাফল' : 'Grade & Status'}</span>
                  <span
                    className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      isPassed
                        ? 'bg-emerald-50 dark:bg-emerald-950/70'
                        : 'bg-rose-50 dark:bg-rose-950/70'
                    }`}
                  >
                    {isPassed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-500" />
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center justify-center min-w-[38px] sm:min-w-[44px] px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-xl text-lg sm:text-xl font-black border ${getGradeBadgeStyle(
                      overallGrade
                    )}`}
                  >
                    {overallGrade}
                  </span>
                  <span
                    className={`text-xs sm:text-sm font-extrabold tracking-wide ${
                      isPassed
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {resultStatusLabel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium tabular-nums">
                  {resolvedMeritPosition !== null
                    ? isBn
                      ? `${onlineRankMeta.title}: ${formatMeritPositionBn(resolvedMeritPosition)}${resolvedTotalClassStudents > 0 ? ` (${formatPortalNumber(resolvedTotalClassStudents, 'bn')} জনে)` : ''}`
                      : `${onlineRankMeta.title}: ${formatMeritPositionEn(resolvedMeritPosition)}${resolvedTotalClassStudents > 0 ? ` (of ${resolvedTotalClassStudents})` : ''}`
                    : isBn
                    ? `শিক্ষাবর্ষ: ${formatPortalNumber(foundStudent.session || currentYear, lang)}`
                    : `Session: ${foundStudent.session || currentYear}`}
                </p>
              </div>
            </div>

            {/* 3. Document View Switcher (Shown ONLY when Admin turns Online Official Marksheet ON) */}
            {showOnlineMarksheet && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 print:hidden">
                <div className="inline-flex items-center rounded-xl bg-white dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800 shadow-2xs self-start">
                  <button
                    type="button"
                    onClick={() => setResultViewMode('marksheet')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                      resultViewMode === 'marksheet'
                        ? 'bg-[#0B5D3B] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isBn ? 'অফিশিয়াল A4 মার্কশিট' : 'Official A4 Marksheet'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setResultViewMode('breakdown')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                      resultViewMode === 'breakdown'
                        ? 'bg-[#0B5D3B] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span>{isBn ? 'বিষয়ভিত্তিক সংক্ষিপ্ত তালিকা' : 'Subject-wise Summary'}</span>
                  </button>
                </div>

                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                  {resultViewMode === 'marksheet'
                    ? isBn
                      ? 'A4 পোর্ট্রেট প্রিন্ট প্রিভিউ (অফিশিয়াল ইংরেজি ফরম্যাট)'
                      : 'Official A4 Portrait Institutional Transcript'
                    : isBn
                    ? 'মোবাইল-বান্ধব বিষয়ভিত্তিক নম্বর ও গ্রেড বিশ্লেষণ'
                    : 'Responsive Subject-wise Marks & Grade Breakdown'}
                </span>
              </div>
            )}

            {/* 4A. Mobile-Friendly Summary View (Default when Official Marksheet is OFF, or Breakdown tab) */}
            {(!showOnlineMarksheet || resultViewMode === 'breakdown') && (
              <div className="space-y-3 print:hidden">
                {/* Mobile Stacked Subject Cards (< 640px — zero horizontal scroll, crisp institutional light design) */}
                <div className="sm:hidden space-y-2.5">
                  <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#0B5D3B] text-white shadow-sm">
                    <span className="text-xs font-black tracking-wide">
                      {isBn ? 'বিষয়ভিত্তিক ফলাফল বিবরণী' : 'Subject-wise Result Breakdown'}
                    </span>
                    <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-white/20 text-white tabular-nums">
                      {isBn
                        ? `${formatPortalNumber(subjectsList.length + (optionalSubMark ? 1 : 0), lang)}টি বিষয়`
                        : `${subjectsList.length + (optionalSubMark ? 1 : 0)} Subjects`}
                    </span>
                  </div>

                  {subjectsList.map((sub, idx) => {
                    const hasJointPartnerNext = Boolean(
                      sub.isJointMaster && subjectsList[idx + 1]?.isJointSlave
                    );
                    const isMergedSlave = Boolean(
                      sub.isJointSlave && idx > 0 && subjectsList[idx - 1]?.isJointMaster
                    );
                    const isRowFailed = sub.letterGrade === 'F';
                    return (
                      <div
                        key={`mob-${sub.code}-${sub.name}`}
                        className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-l-4 ${getGradeAccentBorder(
                          isMergedSlave ? subjectsList[idx - 1]?.letterGrade : sub.letterGrade
                        )} ${isRowFailed ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''} rounded-xl p-3.5 shadow-sm flex items-center justify-between gap-3`}
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-start gap-2">
                            <span className="text-[10px] font-extrabold tabular-nums px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0 mt-0.5">
                              {formatPortalNumber(sub.code, lang)}
                            </span>
                            <h4 className="text-[13.5px] font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                              {sub.name}
                            </h4>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-extrabold">
                              {isBn ? 'মোট:' : 'Total:'}{' '}
                              {sub.totalStatus === 'A'
                                ? 'A'
                                : sub.totalStatus === 'M'
                                  ? 'M'
                                  : formatPortalNumber(sub.totalMarks, lang)}/{formatPortalNumber(sub.fullMarks, lang)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                              CQ: {sub.cqStatus || formatPortalNumber(sub.cq, lang)}
                            </span>
                            {showPortalMcqCol && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                                MCQ: {sub.mcqStatus || formatPortalNumber(sub.mcq, lang)}
                              </span>
                            )}
                            {showPortalPracCol && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                                {isBn ? 'ব্যব.' : 'Prac'}: {sub.practicalStatus || sub.caStatus || formatPortalNumber(sub.practical, lang)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          {isMergedSlave ? (
                            <span className="inline-block px-2 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                              {isBn ? '১ম+২য় যৌথ' : 'Joint (1st+2nd)'}
                            </span>
                          ) : (
                            <>
                              <span
                                className={`inline-flex items-center justify-center min-w-[38px] px-2 py-0.5 rounded-lg text-xs font-black border ${getGradeBadgeStyle(
                                  sub.letterGrade
                                )}`}
                              >
                                {sub.letterGrade || '—'}
                              </span>
                              <div className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                                GP {formatPortalNumber(sub.gradePoint !== undefined ? sub.gradePoint.toFixed(2) : '0.00', lang)}
                              </div>
                              {hasJointPartnerNext && (
                                <div className="text-[9.5px] font-bold text-indigo-700 dark:text-indigo-300">
                                  {isBn ? '১ম+২য় যৌথ' : 'Combined'}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {optionalSubMark && (
                    <div className="bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 border-l-4 border-l-[#0B5D3B] rounded-xl p-3.5 shadow-sm flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-start gap-1.5 flex-wrap">
                          <span className="text-[10px] font-extrabold tabular-nums px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/70 text-[#0B5D3B] dark:text-emerald-300 shrink-0">
                            {formatPortalNumber(optionalSubMark.code, lang)}
                          </span>
                          <h4 className="text-[13.5px] font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                            {optionalSubMark.name}
                          </h4>
                          <span className="text-[9.5px] font-black px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/80 text-[#0B5D3B] dark:text-emerald-200">
                            {isBn ? '৪র্থ বিষয়' : 'Optional'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                          <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-emerald-200 text-slate-900 dark:text-white font-extrabold">
                            {isBn ? 'মোট:' : 'Total:'}{' '}
                            {formatPortalNumber(optionalSubMark.totalMarks, lang)}/{formatPortalNumber(optionalSubMark.fullMarks, lang)}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <span
                          className={`inline-flex items-center justify-center min-w-[38px] px-2 py-0.5 rounded-lg text-xs font-black border ${getGradeBadgeStyle(
                            optionalSubMark.letterGrade
                          )}`}
                        >
                          {optionalSubMark.letterGrade || '—'}
                        </span>
                        <div className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                          GP {formatPortalNumber(optionalSubMark.gradePoint !== undefined ? optionalSubMark.gradePoint.toFixed(2) : '0.00', lang)}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Mobile Summary Footer Strip */}
                  <div className="rounded-xl bg-gradient-to-r from-[#0B5D3B] to-emerald-800 text-white p-3.5 shadow-sm flex items-center justify-between gap-2 tabular-nums">
                    <div>
                      <span className="text-[10px] font-bold text-emerald-100 block">
                        {isBn ? 'সর্বমোট নম্বর' : 'Total Marks'}
                      </span>
                      <span className="text-sm font-black">
                        {formatPortalNumber(totalObtainedMarks, lang)} / {formatPortalNumber(totalMaxMarks, lang)}
                      </span>
                    </div>
                    <div className="text-center">
                      <span className="text-[10px] font-bold text-emerald-100 block">
                        {isBn ? 'শতকরা' : 'Percent'}
                      </span>
                      <span className="text-sm font-black">
                        {formatPortalNumber(averagePercentage, lang)}%
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-bold text-emerald-100 block">
                        {isBn ? 'চূড়ান্ত জিপিএ' : 'Final GPA'}
                      </span>
                      <span className="text-sm font-black text-amber-300">
                        {formatPortalNumber(gpaScore, lang)} ({overallGrade})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tablet & Desktop Summary Table */}
                <div className="hidden sm:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-md shadow-slate-900/5">
                  <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-[#0B5D3B] text-white">
                        <th className="py-3.5 px-4 text-left font-bold">
                          {isBn ? 'কোড' : 'Code'}
                        </th>
                        <th className="py-3.5 px-4 text-left font-bold">
                          {isBn ? 'বিষয়ের নাম' : 'Subject'}
                        </th>
                        <th className="py-3.5 px-3 text-center font-bold">
                          {isBn ? 'পূর্ণমান' : 'Full'}
                        </th>
                        <th className="py-3.5 px-3 text-center font-bold">CQ</th>
                        {showPortalMcqCol && (
                          <th className="py-3.5 px-3 text-center font-bold">MCQ</th>
                        )}
                        {showPortalPracCol && (
                          <th className="py-3.5 px-3 text-center font-bold">
                            {isBn ? 'ব্যব.' : 'Prac'}
                          </th>
                        )}
                        <th className="py-3.5 px-3 text-center font-bold">
                          {isBn ? 'মোট' : 'Total'}
                        </th>
                        <th className="py-3.5 px-3 text-center font-bold border-l border-emerald-700/70">
                          {isBn ? 'গ্রেড' : 'Grade'}
                        </th>
                        <th className="py-3.5 px-4 text-center font-bold">
                          {isBn ? 'পয়েন্ট' : 'GP'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {subjectsList.map((sub, idx) => {
                        const hasJointPartnerNext = Boolean(
                          sub.isJointMaster && subjectsList[idx + 1]?.isJointSlave
                        );
                        const isMergedSlave = Boolean(
                          sub.isJointSlave && idx > 0 && subjectsList[idx - 1]?.isJointMaster
                        );
                        const isRowFailed = sub.letterGrade === 'F';
                        return (
                          <tr
                            key={`${sub.code}-${sub.name}`}
                            className={`transition-colors ${
                              isRowFailed
                                ? 'bg-rose-50/55 dark:bg-rose-950/20'
                                : idx % 2 === 1
                                ? 'bg-slate-50/55 dark:bg-slate-800/30'
                                : 'bg-white dark:bg-slate-900'
                            } hover:bg-emerald-50/40 dark:hover:bg-slate-800/50`}
                          >
                            <td className="py-3 px-4 tabular-nums text-xs font-bold text-slate-500 dark:text-slate-400">
                              {formatPortalNumber(sub.code, lang)}
                            </td>
                            <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                              {sub.name}
                            </td>
                            <td className="py-3 px-3 text-center tabular-nums font-medium text-slate-500 dark:text-slate-400">
                              {formatPortalNumber(sub.fullMarks, lang)}
                            </td>
                            <td className={`py-3 px-3 text-center tabular-nums font-semibold ${sub.cqStatus === 'M' ? 'text-rose-600 font-black' : sub.cqStatus === 'A' ? 'text-amber-700 font-black' : 'text-slate-700 dark:text-slate-200'}`}>
                              {sub.cqStatus || formatPortalNumber(sub.cq, lang)}
                            </td>
                            {showPortalMcqCol && (
                              <td className={`py-3 px-3 text-center tabular-nums font-semibold ${sub.mcqStatus === 'M' ? 'text-rose-600 font-black' : sub.mcqStatus === 'A' ? 'text-amber-700 font-black' : 'text-slate-700 dark:text-slate-200'}`}>
                                {sub.mcqStatus || formatPortalNumber(sub.mcq, lang)}
                              </td>
                            )}
                            {showPortalPracCol && (
                              <td className={`py-3 px-3 text-center tabular-nums font-semibold ${(sub.practicalStatus || sub.caStatus) === 'M' ? 'text-rose-600 font-black' : (sub.practicalStatus || sub.caStatus) === 'A' ? 'text-amber-700 font-black' : 'text-slate-700 dark:text-slate-200'}`}>
                                {sub.practicalStatus || sub.caStatus || formatPortalNumber(sub.practical, lang)}
                              </td>
                            )}
                            <td className={`py-3 px-3 text-center tabular-nums font-black ${sub.hasMissing ? 'text-rose-600' : sub.totalStatus === 'A' ? 'text-amber-700' : 'text-slate-900 dark:text-white'}`}>
                              {sub.totalStatus === 'A'
                                ? 'A'
                                : sub.totalStatus === 'M'
                                  ? 'M'
                                  : formatPortalNumber(sub.totalMarks, lang)}
                            </td>
                            {!isMergedSlave && (
                              <>
                                <td
                                  rowSpan={hasJointPartnerNext ? 2 : 1}
                                  className={`py-3 px-3 text-center align-middle border-l border-slate-200/80 dark:border-slate-800 ${
                                    hasJointPartnerNext ? 'bg-indigo-50/35 dark:bg-indigo-950/20' : ''
                                  }`}
                                >
                                  <span
                                    className={`inline-flex items-center justify-center min-w-[38px] px-2.5 py-0.5 rounded-lg text-xs font-black border ${getGradeBadgeStyle(
                                      sub.letterGrade
                                    )}`}
                                  >
                                    {sub.letterGrade || '—'}
                                  </span>
                                </td>
                                <td
                                  rowSpan={hasJointPartnerNext ? 2 : 1}
                                  className={`py-3 px-4 text-center align-middle tabular-nums font-extrabold text-slate-900 dark:text-slate-100 ${
                                    hasJointPartnerNext ? 'bg-indigo-50/35 dark:bg-indigo-950/20' : ''
                                  }`}
                                >
                                  <div>
                                    {formatPortalNumber(
                                      sub.gradePoint !== undefined ? sub.gradePoint.toFixed(2) : '0.00',
                                      lang
                                    )}
                                  </div>
                                  {hasJointPartnerNext && (
                                    <span className="inline-block px-2 py-0.5 rounded-full bg-indigo-100/80 dark:bg-indigo-900/60 text-[9.5px] font-bold text-indigo-700 dark:text-indigo-300 mt-1">
                                      {isBn ? '১ম+২য় যৌথ' : 'Combined'}
                                    </span>
                                  )}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}

                      {optionalSubMark && (
                        <tr className="bg-emerald-50/60 dark:bg-emerald-950/25">
                          <td className="py-3 px-4 tabular-nums text-xs font-bold text-[#0B5D3B] dark:text-emerald-400">
                            {formatPortalNumber(optionalSubMark.code, lang)}
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                            <div className="flex flex-wrap items-center gap-2">
                              <span>{optionalSubMark.name}</span>
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/70 text-[#0B5D3B] dark:text-emerald-300">
                                {isBn ? '৪র্থ / ঐচ্ছিক বিষয়' : '4th / Optional'}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center tabular-nums font-medium text-slate-600 dark:text-slate-400">
                            {formatPortalNumber(optionalSubMark.fullMarks, lang)}
                          </td>
                          <td className="py-3 px-3 text-center tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                            {formatPortalNumber(optionalSubMark.cq, lang)}
                          </td>
                          {showPortalMcqCol && (
                            <td className="py-3 px-3 text-center tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                              {formatPortalNumber(optionalSubMark.mcq, lang)}
                            </td>
                          )}
                          {showPortalPracCol && (
                            <td className="py-3 px-3 text-center tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                              {formatPortalNumber(optionalSubMark.practical, lang)}
                            </td>
                          )}
                          <td className="py-3 px-3 text-center tabular-nums font-black text-slate-900 dark:text-white">
                            {formatPortalNumber(optionalSubMark.totalMarks, lang)}
                          </td>
                          <td className="py-3 px-3 text-center border-l border-slate-200/80 dark:border-slate-800">
                            <span
                              className={`inline-flex items-center justify-center min-w-[38px] px-2.5 py-0.5 rounded-lg text-xs font-black border ${getGradeBadgeStyle(
                                optionalSubMark.letterGrade
                              )}`}
                            >
                              {optionalSubMark.letterGrade || '—'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center tabular-nums font-extrabold text-slate-900 dark:text-slate-100">
                            {formatPortalNumber(
                              optionalSubMark.gradePoint !== undefined
                                ? optionalSubMark.gradePoint.toFixed(2)
                                : '0.00',
                              lang
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="bg-emerald-50/90 dark:bg-emerald-950/40 border-t-2 border-[#0B5D3B]/30 text-slate-900 dark:text-white font-black">
                        <td
                          colSpan={2}
                          className="py-3.5 px-4 text-left text-xs sm:text-sm text-[#0B5D3B] dark:text-emerald-300"
                        >
                          {isBn
                            ? `সর্বমোট ফলাফল (মোট ${formatPortalNumber(subjectsList.length + (optionalSubMark ? 1 : 0), lang)}টি বিষয় • ${formatPortalNumber(averagePercentage, lang)}%)`
                            : `Grand Total (${subjectsList.length + (optionalSubMark ? 1 : 0)} Subjects • ${averagePercentage}%)`}
                        </td>
                        <td className="py-3.5 px-3 text-center tabular-nums">
                          {formatPortalNumber(totalMaxMarks, lang)}
                        </td>
                        <td
                          colSpan={1 + (showPortalMcqCol ? 1 : 0) + (showPortalPracCol ? 1 : 0)}
                          className="py-3.5 px-3 text-center text-[11px] font-bold text-slate-500 dark:text-slate-400"
                        >
                          —
                        </td>
                        <td className="py-3.5 px-3 text-center tabular-nums text-[#0B5D3B] dark:text-emerald-300 text-base">
                          {formatPortalNumber(totalObtainedMarks, lang)}
                        </td>
                        <td className="py-3.5 px-3 text-center border-l border-emerald-200/80 dark:border-emerald-800/70">
                          <span
                            className={`inline-flex items-center justify-center min-w-[38px] px-2.5 py-0.5 rounded-lg text-xs font-black border ${getGradeBadgeStyle(
                              overallGrade
                            )}`}
                          >
                            {overallGrade}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center tabular-nums text-base text-[#0B5D3B] dark:text-emerald-300">
                          {formatPortalNumber(gpaScore, lang)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                  </div>
                </div>
              </div>
            )}

            {/* 4B. Official A4 Academic Transcript Sheet (Mounted ONLY when Online Marksheet switch is ON) */}
            {showOnlineMarksheet && (
              <div
                className={`${
                  resultViewMode === 'marksheet' ? 'block' : 'hidden print:block'
                } print:p-0 print:m-0 print:w-full`}
              >
                {/* Mobile horizontal scroll hint */}
                <div className="md:hidden mb-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 text-center print:hidden">
                  {isBn
                    ? 'পুরো A4 মার্কশিট দেখতে বামে/ডানে স্ক্রল করুন অথবা উপরের "বিষয়ভিত্তিক সংক্ষিপ্ত তালিকা" ট্যাব দেখুন।'
                    : 'Swipe horizontally to view the full A4 transcript, or switch to "Subject-wise Summary" above.'}
                </div>

                <div className="overflow-x-auto w-full flex justify-start lg:justify-center bg-slate-200/70 dark:bg-slate-900/70 rounded-2xl p-3 sm:p-6 lg:p-8 border border-slate-300/70 dark:border-slate-800 print:bg-transparent print:p-0 print:m-0 print:border-none print:overflow-visible print:w-full print:rounded-none print:block">
                  <div className="min-w-[780px] sm:min-w-[840px] w-full max-w-[850px] bg-white shadow-2xl shadow-slate-900/15 ring-1 ring-slate-900/10 rounded-[2px] print:min-w-0 print:w-full print:max-w-none print:p-0 print:m-0 print:shadow-none print:ring-0 print:rounded-none print:border-none print:block">
                    <MarksheetSheetCard
                      student={foundStudent}
                      settings={settings}
                      examName={selectedExam}
                      data={foundMarksheetData}
                      meritPosition={resolvedMeritPosition}
                      totalClassStudents={resolvedTotalClassStudents}
                      borderImageUrl={borderImageUrl}
                      lang="en"
                      headerLang={isBn ? 'bn' : 'en'}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Unified Institutional Footer */}
      <PublicPortalFooter settings={settings} lang={lang} maxWidthClass="max-w-6xl" />

      {/* Canonical A4 Portrait 0mm Full-Bleed Marksheet Print & PDF Rules */}
      <style>{MARKSHEET_A4_PRINT_STYLES}</style>
    </div>
  );
}

export default function ResultPublicPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-slate-800 dark:text-slate-200">
          <div className="flex flex-col items-center gap-3">
            <div className="w-10 h-10 border-4 border-[#0B5D3B] border-t-transparent rounded-full animate-spin" />
            <p className="text-slate-500 dark:text-slate-400 font-semibold text-sm">
              ফলাফল পোর্টাল লোড হচ্ছে...
            </p>
          </div>
        </div>
      }
    >
      <ResultSearchContent />
    </Suspense>
  );
}

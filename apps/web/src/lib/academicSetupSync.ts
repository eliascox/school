import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExamItem, examService } from '@/services/examService';
import { ClassItem, classSectionService } from '@/services/classSectionService';
import { extractSectionToken, getSectionBadgeLabel } from '@/lib/classesSectionUtils';

export const FALLBACK_ACTIVE_EXAM_TITLE = 'অর্ধ-বার্ষিক পরীক্ষা ২০২৬';

export interface SyncedExamSetupSnapshot {
  /** Ordered configured exams from Exam Setup (default active first, then active, then inactive). */
  exams: ExamItem[];
  /** Deduplicated exam titles strictly from Exam Setup (no ghost or hardcoded extras). */
  examOptions: string[];
  /** Deduplicated active exam titles (isActive !== false). */
  activeExamOptions: string[];
  /** Primary default active exam title selected automatically across pages. */
  defaultActiveExam: string;
}

export interface ConfiguredSectionOption {
  id: string;
  /** Canonical storage/filter branch token, e.g. 'A', 'B', 'C' or custom section token. */
  value: string;
  /** Full configured section name from Class & Section Setup, e.g. 'Section A (ক শাখা)'. */
  label: string;
  /** Compact Bengali pill label, e.g. 'শাখা A' or custom section name. */
  pillLabel: string;
  /** Compact English label, e.g. 'Section A'. */
  labelEn: string;
  /** Single-character badge, e.g. 'ক', 'খ', 'গ'. */
  badgeBn: string;
}

export interface ConfiguredGroupOption {
  code: 'science' | 'humanities' | 'commerce';
  groupBn: 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা';
  branch: 'Science' | 'Humanities' | 'Commerce';
  shortBn: string;
  labelBn: string;
  labelEn: string;
  fullLabel: string;
}

const CANONICAL_GROUPS_9_10: readonly ConfiguredGroupOption[] = [
  {
    code: 'science',
    groupBn: 'বিজ্ঞান',
    branch: 'Science',
    shortBn: 'বিজ্ঞান',
    labelBn: 'বিজ্ঞান বিভাগ',
    labelEn: 'Science',
    fullLabel: '🧪 বিজ্ঞান বিভাগ (Science Group)',
  },
  {
    code: 'humanities',
    groupBn: 'মানবিক',
    branch: 'Humanities',
    shortBn: 'মানবিক',
    labelBn: 'মানবিক বিভাগ',
    labelEn: 'Humanities',
    fullLabel: '📚 মানবিক বিভাগ (Humanities Group)',
  },
  {
    code: 'commerce',
    groupBn: 'ব্যবসায় শিক্ষা',
    branch: 'Commerce',
    shortBn: 'ব্যবসায়',
    labelBn: 'ব্যবসায় শিক্ষা',
    labelEn: 'Business Studies',
    fullLabel: '💼 ব্যবসায় শিক্ষা বিভাগ (Commerce Group)',
  },
] as const;

export function getSyncedExamSetup(): SyncedExamSetupSnapshot {
  const ordered = examService.getOrderedExams();
  const examOptions: string[] = [];
  const activeExamOptions: string[] = [];
  const seenAll = new Set<string>();
  const seenActive = new Set<string>();

  for (const ex of ordered) {
    const title = String(ex.title || '').trim();
    if (!title) continue;
    if (!seenAll.has(title)) {
      seenAll.add(title);
      examOptions.push(title);
    }
    if (ex.isActive !== false && !seenActive.has(title)) {
      seenActive.add(title);
      activeExamOptions.push(title);
    }
  }

  if (examOptions.length === 0) {
    examOptions.push(FALLBACK_ACTIVE_EXAM_TITLE);
  }

  const defaultActiveExam =
    activeExamOptions[0] || examOptions[0] || FALLBACK_ACTIVE_EXAM_TITLE;

  return {
    exams: ordered,
    examOptions,
    activeExamOptions: activeExamOptions.length > 0 ? activeExamOptions : [defaultActiveExam],
    defaultActiveExam,
  };
}

/**
 * Resolves the selected exam title against Exam Setup:
 * - Keeps `preferredExam` ONLY if it explicitly exists in the configured Exam Setup list.
 * - Otherwise selects `defaultActiveExam` from Exam Setup.
 */
export function resolveSyncedExamSelection(preferredExam?: string | null): string {
  const { examOptions, defaultActiveExam } = getSyncedExamSetup();
  const clean = String(preferredExam || '').trim();
  if (clean && examOptions.includes(clean)) {
    return clean;
  }
  return defaultActiveExam;
}

/**
 * Extracts a clean canonical branch value ('A', 'B', 'C', or custom section name)
 * from a configured `SectionBranch.name` in Class & Section Setup.
 */
export function extractCanonicalSectionValue(
  rawSectionName: string | undefined | null,
  fallbackIndex = 0,
): string {
  const raw = String(rawSectionName || '').trim();
  const token = extractSectionToken(raw);
  if (/^[A-Z]$/.test(token)) {
    return token;
  }

  const customCleaned = raw
    .replace(/\b(section|branch|sec)\b/gi, ' ')
    .replace(/শাখা/g, ' ')
    .replace(/[()[\],.:;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (customCleaned) {
    return customCleaned;
  }

  return String.fromCharCode(65 + Math.max(0, fallbackIndex));
}

function buildSectionPillLabel(value: string, rawName: string): string {
  if (/^[A-Z]$/.test(value)) {
    return `শাখা ${value}`;
  }
  return rawName.includes('শাখা') ? rawName : `শাখা ${value}`;
}

/**
 * Returns configured sections for a grade directly from Class & Section Setup (`sms_academic_classes`).
 * For Classes 6–8, defaults to only the sections configured in `/dashboard/academic/classes`
 * (e.g. `['A']` by default, or `['A', 'B', ...]` when added in setup).
 */
export function getConfiguredSectionsForGrade(
  grade: string | number,
  classesList?: ClassItem[],
): ConfiguredSectionOption[] {
  const gradeNum =
    typeof grade === 'number' ? grade : parseInt(String(grade).replace(/\D/g, ''), 10) || 6;
  const sourceClasses = classesList || classSectionService.getClasses();
  const foundClass = sourceClasses.find(
    (c) => c.gradeNumber === gradeNum || c.id === `cls-${gradeNum}`,
  );

  const rawSections = foundClass?.sections || [];
  const options: ConfiguredSectionOption[] = [];
  const seenValues = new Set<string>();

  rawSections.forEach((sec, idx) => {
    const rawName = String(sec.name || '').trim() || `Section ${String.fromCharCode(65 + idx)}`;
    const value = extractCanonicalSectionValue(rawName, idx);
    if (!value || seenValues.has(value)) return;
    seenValues.add(value);

    options.push({
      id: sec.id || `sec-${gradeNum}-${value}`,
      value,
      label: rawName,
      pillLabel: buildSectionPillLabel(value, rawName),
      labelEn: /^[A-Z]$/.test(value) ? `Section ${value}` : rawName,
      badgeBn: getSectionBadgeLabel(rawName),
    });
  });

  if (options.length === 0) {
    options.push({
      id: `sec-${gradeNum}-a`,
      value: 'A',
      label: 'Section A (ক শাখা)',
      pillLabel: 'শাখা A',
      labelEn: 'Section A',
      badgeBn: 'ক',
    });
  }

  return options;
}

/**
 * Returns configured groups for Classes 9–10 synced with Class & Section Setup (`sms_academic_classes`).
 */
export function getConfiguredGroupsForGrade(
  grade: string | number,
  classesList?: ClassItem[],
): ConfiguredGroupOption[] {
  const gradeNum =
    typeof grade === 'number' ? grade : parseInt(String(grade).replace(/\D/g, ''), 10) || 9;
  if (gradeNum < 9) return [];

  const sourceClasses = classesList || classSectionService.getClasses();
  const foundClass = sourceClasses.find(
    (c) => c.gradeNumber === gradeNum || c.id === `cls-${gradeNum}`,
  );
  if (!foundClass) return [...CANONICAL_GROUPS_9_10];

  const combinedText = [
    ...(Array.isArray(foundClass.groups) ? foundClass.groups : []),
    ...(Array.isArray(foundClass.sections) ? foundClass.sections.map((s) => s.name) : []),
  ]
    .join(' | ')
    .toLowerCase();

  const matched: ConfiguredGroupOption[] = [];
  if (combinedText.includes('বিজ্ঞান') || combinedText.includes('science')) {
    matched.push(CANONICAL_GROUPS_9_10[0]);
  }
  if (
    combinedText.includes('মানবিক') ||
    combinedText.includes('humanities') ||
    combinedText.includes('arts')
  ) {
    matched.push(CANONICAL_GROUPS_9_10[1]);
  }
  if (
    combinedText.includes('ব্যবসায়') ||
    combinedText.includes('ব্যবসায়') ||
    combinedText.includes('commerce') ||
    combinedText.includes('business')
  ) {
    matched.push(CANONICAL_GROUPS_9_10[2]);
  }

  return matched.length > 0 ? matched : [...CANONICAL_GROUPS_9_10];
}

/**
 * Live-synced React hook connecting any exam/academic page to Exam Setup (`/dashboard/exam`)
 * and Class & Section Setup (`/dashboard/academic/classes`).
 */
export function useAcademicSetupSync(selectedGrade: string | number = '6th') {
  const [examSnap, setExamSnap] = useState<SyncedExamSetupSnapshot>(() => getSyncedExamSetup());
  const [classesList, setClassesList] = useState<ClassItem[]>(() =>
    classSectionService.getClasses(),
  );

  const refreshAll = useCallback(() => {
    setExamSnap(getSyncedExamSetup());
    setClassesList(classSectionService.getClasses());
  }, []);

  useEffect(() => {
    refreshAll();
    const unsubExams = examService.subscribe(() => {
      setExamSnap(getSyncedExamSetup());
    });
    const unsubClasses = classSectionService.subscribe((updated) => {
      setClassesList(updated);
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('sms_exam_setup_changed', refreshAll);
      window.addEventListener('sms_academic_classes_changed', refreshAll);
      window.addEventListener('sms_workspace_synced', refreshAll);
      window.addEventListener('storage', refreshAll);
    }

    return () => {
      unsubExams();
      unsubClasses();
      if (typeof window !== 'undefined') {
        window.removeEventListener('sms_exam_setup_changed', refreshAll);
        window.removeEventListener('sms_academic_classes_changed', refreshAll);
        window.removeEventListener('sms_workspace_synced', refreshAll);
        window.removeEventListener('storage', refreshAll);
      }
    };
  }, [refreshAll]);

  const sectionsForGrade = useMemo(
    () => getConfiguredSectionsForGrade(selectedGrade, classesList),
    [selectedGrade, classesList],
  );

  const sectionValuesForGrade = useMemo(
    () => sectionsForGrade.map((s) => s.value),
    [sectionsForGrade],
  );

  const groupsForGrade = useMemo(
    () => getConfiguredGroupsForGrade(selectedGrade, classesList),
    [selectedGrade, classesList],
  );

  return {
    exams: examSnap.exams,
    examOptions: examSnap.examOptions,
    activeExamOptions: examSnap.activeExamOptions,
    defaultActiveExam: examSnap.defaultActiveExam,
    classesList,
    sectionsForGrade,
    sectionValuesForGrade,
    groupsForGrade,
    refreshSetup: refreshAll,
  };
}

import { auditTrailService } from './auditTrailService';
import { studentService } from './studentService';
import {
  type ExamReadinessAuditReport,
  auditExamAbsentAndMissing,
} from '@/lib/examReadinessAudit';
import {
  formatPublishRuleLabelBn,
  normalizePublishMaxFailCount,
  toBanglaDigits,
} from '@/lib/resultPortalUtils';
import {
  type PopulatedScopeSummary,
  RANK_GRADE_BN_MAP,
  RANK_GRADE_SHORT_BN,
  normalizeRankGrade,
  normalizeRankGroupAndSection,
} from '@/lib/rankResultUtils';

export interface ExamItem {
  id: string;
  title: string;
  date: string;
  status: string;
  totalStudents?: number;
  isActive: boolean;
  /** Marks the primary active exam selected by default across all exam & result modules. */
  isDefault?: boolean;
  isPublished?: boolean; // Controls whether public online result lookup is enabled
  /** Max allowed failed compulsory subjects shown publicly (exam-wide default); null/undefined = unlimited (all students). */
  publishMaxFailCount?: number | null;
  /**
   * Optional per-class/scope allowed failed-subject counts (keyed by `${grade}__${sectionOrGroup}` or `${grade}`).
   * Allows each class/group to approve a different fail-subject threshold (e.g. 6th__A -> 5, 8th__A -> 2, 10th__Science -> 0).
   */
  scopePublishMaxFailMap?: Record<string, number | null>;
  /**
   * Tracks which class/scope has had its rank prepared/generated in Rank Studio so Master Tabulation Sheet & Marksheets sync automatically.
   */
  scopeRankPreparedMap?: Record<string, boolean>;
  /** Whether /result renders the Official A4 Marksheet & Print/PDF (default false = summary only). */
  showOnlineMarksheet?: boolean;
  /** Ordered studentIds granted Special Approval per scope (keyed by `${grade}__${sectionOrGroup}`), in chronological approval order. */
  specialConsideredMap?: Record<string, string[]>;
  publishedAt?: string;
  /** Optional ISO datetime string for automatic scheduled online result publication. */
  publishScheduledAt?: string | null;
}

/**
 * Pure helper shared by client services and server API routes:
 * Returns true when an exam is explicitly published OR its scheduled publish timestamp has arrived.
 */
export function isExamEffectivelyPublished(
  exam:
    | {
        isPublished?: boolean;
        resultPublished?: boolean;
        publishScheduledAt?: string | null;
      }
    | null
    | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!exam) return false;
  if (exam.isPublished === true || exam.resultPublished === true) return true;
  const rawSched = typeof exam.publishScheduledAt === 'string' ? exam.publishScheduledAt.trim() : '';
  if (!rawSched) return false;
  const ts = Date.parse(rawSched);
  return Number.isFinite(ts) && ts <= nowMs;
}

export interface ExamScopeSelector {
  grade?: string;
  branchOrSection?: string;
  group?: string;
}

export function buildExamScopeKey(
  grade: string,
  branchOrSection?: string,
  group?: string,
): string {
  const g = normalizeRankGrade(grade);
  const { sectionNorm } = normalizeRankGroupAndSection(g, branchOrSection, group);
  return `${g}__${sectionNorm}`;
}

export function formatExamScopeLabelBn(scopeKeyOrSelector: string | ExamScopeSelector): string {
  const rawKey =
    typeof scopeKeyOrSelector === 'string'
      ? scopeKeyOrSelector.trim()
      : buildExamScopeKey(
          scopeKeyOrSelector.grade || '6th',
          scopeKeyOrSelector.branchOrSection,
          scopeKeyOrSelector.group,
        );
  const [rawGrade, rawSec] = rawKey.split('__');
  const g = normalizeRankGrade(rawGrade || '6th');
  const gradeBn = RANK_GRADE_BN_MAP[g] || g;
  if (!rawSec) return gradeBn;
  if (g === '9th' || g === '10th') {
    const secLower = rawSec.toLowerCase();
    const grpBn = secLower.includes('hum')
      ? 'মানবিক'
      : secLower.includes('com') || secLower.includes('bus')
        ? 'ব্যবসায় শিক্ষা'
        : 'বিজ্ঞান';
    return `${gradeBn} (${grpBn})`;
  }
  return `${gradeBn} (শাখা ${rawSec})`;
}

export function normalizeScopePublishMaxFailMap(
  raw: unknown,
): Record<string, number | null> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number | null> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = String(k || '').trim();
    if (!cleanKey || v === undefined) continue;
    if (v === null) {
      result[cleanKey] = null;
      continue;
    }
    const norm = normalizePublishMaxFailCount(v);
    if (norm !== null) {
      result[cleanKey] = norm;
    }
  }
  return result;
}

export function normalizeScopeRankPreparedMap(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = String(k || '').trim();
    if (!cleanKey) continue;
    if (v === true) {
      result[cleanKey] = true;
    }
  }
  return result;
}

/**
 * Resolves the effective max allowed failed-subject count for a specific class/section/group scope,
 * falling back to a grade-level override (`6th`..`10th`) and finally the exam-wide `publishMaxFailCount`.
 */
export function resolveScopedPublishMaxFailCount(
  examRecord:
    | {
        publishMaxFailCount?: unknown;
        scopePublishMaxFailMap?: unknown;
      }
    | null
    | undefined,
  scope?: ExamScopeSelector,
): number | null {
  if (!examRecord) return null;
  const scopeMap = normalizeScopePublishMaxFailMap(examRecord.scopePublishMaxFailMap);
  if (scope?.grade) {
    const exactKey = buildExamScopeKey(scope.grade, scope.branchOrSection, scope.group);
    if (Object.prototype.hasOwnProperty.call(scopeMap, exactKey)) {
      return scopeMap[exactKey];
    }
    const gradeKey = normalizeRankGrade(scope.grade);
    if (Object.prototype.hasOwnProperty.call(scopeMap, gradeKey)) {
      return scopeMap[gradeKey];
    }
  }
  return normalizePublishMaxFailCount(examRecord.publishMaxFailCount);
}

export type ScopePublicationVisualState =
  | 'published_custom'
  | 'published_default'
  | 'prepared_draft'
  | 'unpublished';

export interface ClassPublicationOverviewItem {
  scopeKey: string;
  grade: '6th' | '7th' | '8th' | '9th' | '10th';
  section: string;
  group: 'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা';
  studentCount: number;
  shortScopeBn: string;
  visualState: ScopePublicationVisualState;
  effectiveMaxFail: number | null;
  hasCustomOverride: boolean;
  ruleBadgeBn: string;
  tooltipBn: string;
}

export function formatShortFailRuleBadgeBn(maxFail: number | null): string {
  if (maxFail === null) return 'সবাই';
  if (maxFail === 0) return 'সকল পাস';
  return `+${toBanglaDigits(maxFail)} ফেল`;
}

/**
 * Computes a complete class/section/group publication & allowed fail-count overview
 * so admins can see at a glance which classes are published or prepared and with how many failed subjects.
 */
export function buildClassPublicationOverview(
  examRecord:
    | {
        isPublished?: boolean;
        resultPublished?: boolean;
        publishMaxFailCount?: unknown;
        scopePublishMaxFailMap?: unknown;
        scopeRankPreparedMap?: unknown;
      }
    | null
    | undefined,
  scopes: PopulatedScopeSummary[],
): ClassPublicationOverviewItem[] {
  const isExamPublished = Boolean(examRecord?.isPublished || examRecord?.resultPublished);
  const scopeFailMap = normalizeScopePublishMaxFailMap(examRecord?.scopePublishMaxFailMap);
  const preparedMap = normalizeScopeRankPreparedMap(examRecord?.scopeRankPreparedMap);

  const defaultScopes: PopulatedScopeSummary[] =
    scopes.length > 0
      ? scopes
      : [
          { grade: '6th', section: 'A', group: 'সাধারণ', count: 0, labelBn: '৬ষ্ঠ · শাখা A' },
          { grade: '7th', section: 'A', group: 'সাধারণ', count: 0, labelBn: '৭ম · শাখা A' },
          { grade: '8th', section: 'A', group: 'সাধারণ', count: 0, labelBn: '৮ম · শাখা A' },
          { grade: '9th', section: 'Science', group: 'বিজ্ঞান', count: 0, labelBn: '৯ম · বিজ্ঞান' },
          { grade: '10th', section: 'Science', group: 'বিজ্ঞান', count: 0, labelBn: '১০ম · বিজ্ঞান' },
        ];

  return defaultScopes.map((sc) => {
    const is9or10 = sc.grade === '9th' || sc.grade === '10th';
    const scopeSelector: ExamScopeSelector = {
      grade: sc.grade,
      branchOrSection: is9or10 ? sc.group : sc.section,
      group: is9or10 ? sc.group : 'সাধারণ',
    };
    const scopeKey = buildExamScopeKey(
      scopeSelector.grade || sc.grade,
      scopeSelector.branchOrSection,
      scopeSelector.group,
    );
    const hasCustomOverride =
      Object.prototype.hasOwnProperty.call(scopeFailMap, scopeKey) ||
      Object.prototype.hasOwnProperty.call(scopeFailMap, sc.grade);
    const isPrepared = Boolean(preparedMap[scopeKey] || hasCustomOverride);
    const effectiveMaxFail = resolveScopedPublishMaxFailCount(examRecord, scopeSelector);

    const gradeShort = RANK_GRADE_SHORT_BN[sc.grade] || sc.grade;
    const grpShort =
      sc.group === 'ব্যবসায় শিক্ষা' ? 'ব্যবসায়' : sc.group;
    const shortScopeBn = is9or10
      ? `${gradeShort} ${grpShort}`
      : `${gradeShort} (${sc.section})`;

    const shortRule = formatShortFailRuleBadgeBn(effectiveMaxFail);
    let visualState: ScopePublicationVisualState = 'unpublished';
    let ruleBadgeBn = 'অপ্রকাশিত';
    let tooltipBn = `${formatExamScopeLabelBn(scopeSelector)} — এখনো অনলাইনে প্রকাশিত হয়নি`;

    if (isExamPublished) {
      visualState = hasCustomOverride ? 'published_custom' : 'published_default';
      ruleBadgeBn = shortRule;
      tooltipBn = `${formatExamScopeLabelBn(scopeSelector)} — অনলাইনে প্রকাশিত: ${formatPublishRuleLabelBn(effectiveMaxFail)}${
        hasCustomOverride ? ' (এই শ্রেণির আলাদা নিয়ম)' : ' (সাধারণ নিয়ম)'
      }`;
    } else if (isPrepared) {
      visualState = 'prepared_draft';
      ruleBadgeBn = `প্রস্তুত (${shortRule})`;
      tooltipBn = `${formatExamScopeLabelBn(scopeSelector)} — র‍্যাংক প্রস্তুত ও টেবুলেশনে সিঙ্কড (${formatPublishRuleLabelBn(effectiveMaxFail)}), এখনো অনলাইনে অপ্রকাশিত`;
    }

    return {
      scopeKey,
      grade: sc.grade,
      section: sc.section,
      group: sc.group,
      studentCount: sc.count,
      shortScopeBn,
      visualState,
      effectiveMaxFail,
      hasCustomOverride,
      ruleBadgeBn,
      tooltipBn,
    };
  });
}

function normalizeSpecialConsideredMap(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = String(k || '').trim();
    if (!cleanKey || !Array.isArray(v)) continue;
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const item of v) {
      const id = String(item || '').trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
    if (ids.length > 0) result[cleanKey] = ids;
  }
  return result;
}

const STORAGE_KEY = 'sms_exam_setup';

export const DEFAULT_EXAMS: ExamItem[] = [
  {
    id: 'ex-half-yearly-2026',
    title: 'অর্ধ-বার্ষিক পরীক্ষা ২০২৬',
    date: '১৫ মে ২০২৬ - ২৫ মে ২০২৬',
    status: 'চলমান (Ongoing)',
    isActive: true,
    isDefault: true,
    isPublished: false,
  },
];

function normalizeRawExamList(parsed: unknown): ExamItem[] {
  if (!parsed) return [];

  let rawList: unknown[] = [];
  let explicitActiveTitle = '';

  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (typeof parsed === 'object') {
    const obj = parsed as { activeExam?: unknown; exams?: unknown };
    if (typeof obj.activeExam === 'string' && obj.activeExam.trim()) {
      explicitActiveTitle = obj.activeExam.trim();
    }
    if (Array.isArray(obj.exams)) {
      rawList = obj.exams;
    }
  }

  const normalized: ExamItem[] = [];
  const seenTitles = new Set<string>();

  rawList.forEach((raw, idx) => {
    if (typeof raw === 'string') {
      const title = raw.trim();
      if (!title || seenTitles.has(title)) return;
      seenTitles.add(title);
      normalized.push({
        id: `ex-custom-${idx + 1}`,
        title,
        date: 'তারিখ নির্ধারিত নয়',
        status: 'সচল (Active)',
        isActive: true,
        isDefault: Boolean(explicitActiveTitle && title === explicitActiveTitle),
        isPublished: false,
      });
      return;
    }

    if (!raw || typeof raw !== 'object') return;
    const item = raw as Partial<ExamItem> & { name?: string };
    const title = String(item.title ?? item.name ?? '').trim();
    if (!title || seenTitles.has(title)) return;
    seenTitles.add(title);

    const isActive = item.isActive !== false;
    const isDefault =
      isActive &&
      (Boolean(item.isDefault) || (Boolean(explicitActiveTitle) && title === explicitActiveTitle));

    const maxFailCount = normalizePublishMaxFailCount(item.publishMaxFailCount);
    const scopeFailMap = normalizeScopePublishMaxFailMap(item.scopePublishMaxFailMap);
    const scopePreparedMap = normalizeScopeRankPreparedMap(item.scopeRankPreparedMap);
    const specialMap = normalizeSpecialConsideredMap(item.specialConsideredMap);

    normalized.push({
      id: String(item.id || `ex-${idx + 1}`),
      title,
      date: String(item.date || 'তারিখ নির্ধারিত নয়'),
      status: String(item.status || (isActive ? 'চলমান (Ongoing)' : 'সম্পন্ন (Completed)')),
      ...(typeof item.totalStudents === 'number' ? { totalStudents: item.totalStudents } : {}),
      isActive,
      ...(isDefault ? { isDefault: true } : {}),
      isPublished: Boolean(item.isPublished),
      ...(maxFailCount !== null ? { publishMaxFailCount: maxFailCount } : {}),
      ...(Object.keys(scopeFailMap).length > 0 ? { scopePublishMaxFailMap: scopeFailMap } : {}),
      ...(Object.keys(scopePreparedMap).length > 0 ? { scopeRankPreparedMap: scopePreparedMap } : {}),
      ...(item.showOnlineMarksheet === true ? { showOnlineMarksheet: true } : {}),
      ...(Object.keys(specialMap).length > 0 ? { specialConsideredMap: specialMap } : {}),
      ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
      ...(item.publishScheduledAt ? { publishScheduledAt: item.publishScheduledAt } : {}),
    });
  });

  if (explicitActiveTitle && !seenTitles.has(explicitActiveTitle)) {
    normalized.unshift({
      id: 'ex-active-primary',
      title: explicitActiveTitle,
      date: 'তারিখ নির্ধারিত নয়',
      status: 'চলমান (Ongoing)',
      isActive: true,
      isDefault: true,
      isPublished: false,
    });
  }

  // Ensure at most one active exam carries isDefault=true; if none set, first active exam is primary
  let foundDefault = false;
  for (const ex of normalized) {
    if (ex.isActive && ex.isDefault && !foundDefault) {
      foundDefault = true;
    } else if (ex.isDefault) {
      ex.isDefault = false;
    }
  }
  if (!foundDefault) {
    const firstActive = normalized.find((ex) => ex.isActive);
    if (firstActive) {
      firstActive.isDefault = true;
    }
  }

  return normalized;
}

class ExamService {
  private listeners: Array<(exams: ExamItem[]) => void> = [];
  private isSavingInternal = false;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (!e.key || e.key === STORAGE_KEY) {
          this.notifyListeners();
        }
      });
      window.addEventListener('sms_exam_setup_changed', () => {
        if (!this.isSavingInternal) {
          this.notifyListeners();
        }
      });
      window.addEventListener('sms_workspace_synced', () => {
        this.notifyListeners();
      });
    }
  }

  public getExams(): ExamItem[] {
    if (typeof window === 'undefined') return DEFAULT_EXAMS;
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (!data) {
        return DEFAULT_EXAMS;
      }
      const parsed = JSON.parse(data);
      const normalized = normalizeRawExamList(parsed);
      return normalized.length > 0 ? normalized : DEFAULT_EXAMS;
    } catch (err) {
      console.error('Failed to load exams from localStorage', err);
      return DEFAULT_EXAMS;
    }
  }

  /**
   * Returns configured exams ordered with the default Active exam first,
   * followed by other Active exams, then Inactive configured exams.
   */
  public getOrderedExams(): ExamItem[] {
    const exams = this.getExams();
    const defaultActive = exams.filter((ex) => ex.isActive !== false && ex.isDefault);
    const otherActive = exams.filter((ex) => ex.isActive !== false && !ex.isDefault);
    const inactive = exams.filter((ex) => ex.isActive === false);
    return [...defaultActive, ...otherActive, ...inactive];
  }

  public getActiveExams(): ExamItem[] {
    return this.getOrderedExams().filter((ex) => ex.isActive !== false);
  }

  public getDefaultActiveExam(): ExamItem | undefined {
    const ordered = this.getOrderedExams();
    return ordered.find((ex) => ex.isActive !== false) || ordered[0];
  }

  public getExamById(id: string): ExamItem | undefined {
    return this.getExams().find((e) => e.id === id);
  }

  public addExam(examData: {
    title: string;
    date?: string;
    status?: string;
    totalStudents?: number;
    isActive?: boolean;
    isDefault?: boolean;
    isPublished?: boolean;
    publishMaxFailCount?: number | null;
    scopePublishMaxFailMap?: Record<string, number | null>;
    scopeRankPreparedMap?: Record<string, boolean>;
    showOnlineMarksheet?: boolean;
  }): ExamItem {
    const existingRaw = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    const exams = existingRaw ? this.getExams() : [];
    const isActive = examData.isActive !== undefined ? examData.isActive : true;
    const shouldBeDefault =
      isActive &&
      (examData.isDefault === true || !exams.some((ex) => ex.isActive && ex.isDefault));
    const maxFailCount = normalizePublishMaxFailCount(examData.publishMaxFailCount);
    const scopeFailMap = normalizeScopePublishMaxFailMap(examData.scopePublishMaxFailMap);
    const scopePreparedMap = normalizeScopeRankPreparedMap(examData.scopeRankPreparedMap);

    const canPublishInitially =
      Boolean(examData.isPublished) &&
      !this.auditExamPublicationReadiness(examData.title.trim()).hasMissing;

    const newExam: ExamItem = {
      id: `ex-${Date.now()}`,
      title: examData.title.trim(),
      date: examData.date?.trim() || 'তারিখ নির্ধারিত নয়',
      status: examData.status?.trim() || (isActive ? 'চলমান (Ongoing)' : 'প্রস্তুতিাধীন (Draft)'),
      totalStudents: examData.totalStudents ?? 0,
      isActive,
      ...(shouldBeDefault ? { isDefault: true } : {}),
      isPublished: canPublishInitially,
      ...(maxFailCount !== null ? { publishMaxFailCount: maxFailCount } : {}),
      ...(Object.keys(scopeFailMap).length > 0 ? { scopePublishMaxFailMap: scopeFailMap } : {}),
      ...(Object.keys(scopePreparedMap).length > 0 ? { scopeRankPreparedMap: scopePreparedMap } : {}),
      ...(examData.showOnlineMarksheet === true ? { showOnlineMarksheet: true } : {}),
    };

    const nextBase = shouldBeDefault
      ? exams.map((ex) => ({ ...ex, isDefault: false }))
      : exams;
    const updated = [newExam, ...nextBase];
    this.saveExams(updated);
    return newExam;
  }

  public updateExam(id: string, updates: Partial<ExamItem>): ExamItem | null {
    const exams = this.getExams();
    let updatedExam: ExamItem | null = null;
    const makeDefault = Boolean(updates.isDefault && (updates.isActive ?? true));

    const updated = exams.map((ex) => {
      if (ex.id === id) {
        const nextTitle = updates.title !== undefined ? updates.title.trim() : ex.title;
        const wantsPublish =
          updates.isPublished !== undefined ? Boolean(updates.isPublished) : Boolean(ex.isPublished);
        const safePublish =
          wantsPublish && !ex.isPublished
            ? !this.auditExamPublicationReadiness(nextTitle).hasMissing
            : wantsPublish;
        const nextActive = updates.isActive !== undefined ? updates.isActive : ex.isActive;
        updatedExam = {
          ...ex,
          ...updates,
          title: nextTitle,
          isPublished: safePublish,
          publishedAt: safePublish ? updates.publishedAt || ex.publishedAt || new Date().toISOString() : undefined,
          isActive: nextActive,
          isDefault: nextActive ? (updates.isDefault ?? ex.isDefault) : false,
        };
        return updatedExam;
      }
      if (makeDefault && ex.isDefault) {
        return { ...ex, isDefault: false };
      }
      return ex;
    });

    if (updatedExam) {
      this.saveExams(normalizeRawExamList(updated));
    }
    return updatedExam;
  }

  public setDefaultActiveExam(id: string): ExamItem | null {
    const exams = this.getExams();
    let targetExam: ExamItem | null = null;
    const updated = exams.map((ex) => {
      if (ex.id === id) {
        targetExam = { ...ex, isActive: true, isDefault: true };
        return targetExam;
      }
      return { ...ex, isDefault: false };
    });

    if (targetExam) {
      this.saveExams(updated);
    }
    return targetExam;
  }

  public toggleExamActive(id: string): boolean {
    const exams = this.getExams();
    let newState = false;
    const updated = exams.map((ex) => {
      if (ex.id === id) {
        newState = !ex.isActive;
        return {
          ...ex,
          isActive: newState,
          isDefault: newState ? ex.isDefault : false,
        };
      }
      return ex;
    });

    this.saveExams(normalizeRawExamList(updated));
    return newState;
  }

  private findExamByTitleOrId(examTitleOrId: string): ExamItem | undefined {
    if (!examTitleOrId) return undefined;
    const clean = examTitleOrId.trim().toLowerCase();
    const formatted = this.formatExamNameForDisplay(examTitleOrId).trim().toLowerCase();
    const exams = this.getExams();
    return exams.find(
      (e) =>
        e.id.toLowerCase() === clean ||
        e.title.toLowerCase() === clean ||
        this.formatExamNameForDisplay(e.title).toLowerCase() === clean ||
        this.formatExamNameForDisplay(e.title).toLowerCase() === formatted ||
        e.title.toLowerCase() === formatted,
    );
  }

  public getExamByTitleOrId(examTitleOrId: string): ExamItem | undefined {
    return this.findExamByTitleOrId(examTitleOrId);
  }

  /**
   * Publishes or unpublishes an exam by its ID or bilingual title, creating the exam record
   * first if it only existed as a default fallback title, and sets either a per-class/scope
   * rule (`options.scope` with `applyToAllClasses = false`) or the exam-wide `publishMaxFailCount`.
   */
  public publishExamResultByTitleOrId(
    examTitleOrId: string,
    isPublished: boolean,
    publishMaxFailCount?: number | null,
    options?: {
      scope?: ExamScopeSelector;
      applyToAllClasses?: boolean;
    },
  ): ExamItem | null {
    const cleanTitle = String(examTitleOrId || '').trim();
    if (!cleanTitle) return null;
    const hasScopeOnly = Boolean(options?.scope?.grade && !options?.applyToAllClasses);
    const normalizedMaxFail =
      publishMaxFailCount !== undefined
        ? normalizePublishMaxFailCount(publishMaxFailCount)
        : undefined;

    let target = this.findExamByTitleOrId(cleanTitle);
    if (!target) {
      target = this.addExam({
        title: cleanTitle,
        isActive: true,
        isPublished: false,
        publishMaxFailCount: hasScopeOnly ? 0 : (normalizedMaxFail ?? null),
      });
    }

    if (!isPublished) {
      this.setResultPublished(target.id, false);
      return this.findExamByTitleOrId(target.id) || target;
    }

    // HARD GUARD: Never allow result publication while ANY 'M' (Missing Script) exists in the exam!
    const readiness = this.auditExamPublicationReadiness(target.title);
    if (readiness.hasMissing) {
      return null;
    }

    if (hasScopeOnly && options?.scope?.grade) {
      const scopeKey = buildExamScopeKey(
        options.scope.grade,
        options.scope.branchOrSection,
        options.scope.group,
      );
      const scopeLabel = formatExamScopeLabelBn(options.scope);
      const effectiveRule = normalizedMaxFail !== undefined ? normalizedMaxFail : null;
      const exams = this.getExams();
      const updated = exams.map((ex) => {
        if (ex.id !== target!.id) return ex;
        const nextScopeMap: Record<string, number | null> = {
          ...normalizeScopePublishMaxFailMap(ex.scopePublishMaxFailMap),
          [scopeKey]: effectiveRule,
        };
        const nextPreparedMap: Record<string, boolean> = {
          ...normalizeScopeRankPreparedMap(ex.scopeRankPreparedMap),
          [scopeKey]: true,
        };
        // If exam was previously unpublished with no exam-wide default set, keep other classes safe at 0 (pass-only)
        const shouldInitDefaultZero = !ex.isPublished && ex.publishMaxFailCount === undefined;
        return {
          ...ex,
          isPublished: true,
          ...(shouldInitDefaultZero ? { publishMaxFailCount: 0 } : {}),
          scopePublishMaxFailMap: nextScopeMap,
          scopeRankPreparedMap: nextPreparedMap,
          publishedAt: ex.publishedAt || new Date().toISOString(),
        };
      });
      this.saveExams(normalizeRawExamList(updated));

      try {
        auditTrailService.addLog({
          action: 'EXAM_SCOPE_RESULT_PUBLISHED',
          category: 'EXAMINATION',
          details: `"${target.title}" পরীক্ষার ${scopeLabel}-এর ফলাফল অনলাইনে পাবলিশ করা হয়েছে (${formatPublishRuleLabelBn(effectiveRule)})।`,
          performedBy: 'প্রধান শিক্ষক / অ্যাডমিন',
          status: 'SUCCESS',
        });
      } catch (e) {
        console.warn('Audit log failed', e);
      }
      return this.findExamByTitleOrId(target.id) || target;
    }

    // Apply to all classes (exam-wide default), clearing conflicting override on active scope if any
    this.setResultPublished(target.id, true, publishMaxFailCount);
    if (options?.scope?.grade && options?.applyToAllClasses) {
      const scopeKey = buildExamScopeKey(
        options.scope.grade,
        options.scope.branchOrSection,
        options.scope.group,
      );
      const gradeKey = normalizeRankGrade(options.scope.grade);
      const examsAfter = this.getExams().map((ex) => {
        if (ex.id !== target!.id) return ex;
        const nextScopeMap = { ...normalizeScopePublishMaxFailMap(ex.scopePublishMaxFailMap) };
        delete nextScopeMap[scopeKey];
        delete nextScopeMap[gradeKey];
        const nextPreparedMap: Record<string, boolean> = {
          ...normalizeScopeRankPreparedMap(ex.scopeRankPreparedMap),
          [scopeKey]: true,
        };
        const nextItem: ExamItem = {
          ...ex,
          scopeRankPreparedMap: nextPreparedMap,
        };
        if (Object.keys(nextScopeMap).length > 0) {
          nextItem.scopePublishMaxFailMap = nextScopeMap;
        } else {
          delete nextItem.scopePublishMaxFailMap;
        }
        return nextItem;
      });
      this.saveExams(normalizeRawExamList(examsAfter));
    }
    return this.findExamByTitleOrId(target.id) || target;
  }

  /**
   * Saves a prepared/generated rank rule for a specific class/scope (or all classes)
   * WITHOUT forcing online publication, so Master Tabulation Sheet & Marksheet Studio
   * automatically display the prepared ranks immediately.
   */
  public savePreparedScopeRankRule(
    examTitleOrId: string,
    scope: ExamScopeSelector,
    maxFailCount: number | null,
    options?: { applyToAllClasses?: boolean },
  ): ExamItem | null {
    const cleanTitle = String(examTitleOrId || '').trim();
    if (!cleanTitle || !scope.grade) return null;
    const normalizedMaxFail = normalizePublishMaxFailCount(maxFailCount);
    const scopeKey = buildExamScopeKey(scope.grade, scope.branchOrSection, scope.group);
    const gradeKey = normalizeRankGrade(scope.grade);

    let target = this.findExamByTitleOrId(cleanTitle);
    if (!target) {
      target = this.addExam({
        title: cleanTitle,
        isActive: true,
        isPublished: false,
        publishMaxFailCount: options?.applyToAllClasses ? normalizedMaxFail : 0,
      });
    }

    const exams = this.getExams();
    const updated = exams.map((ex) => {
      if (ex.id !== target!.id) return ex;
      const nextScopeMap = { ...normalizeScopePublishMaxFailMap(ex.scopePublishMaxFailMap) };
      const nextPreparedMap: Record<string, boolean> = {
        ...normalizeScopeRankPreparedMap(ex.scopeRankPreparedMap),
        [scopeKey]: true,
      };
      const nextItem: ExamItem = {
        ...ex,
        scopeRankPreparedMap: nextPreparedMap,
      };

      if (options?.applyToAllClasses) {
        delete nextScopeMap[scopeKey];
        delete nextScopeMap[gradeKey];
        if (normalizedMaxFail === null) {
          delete nextItem.publishMaxFailCount;
        } else {
          nextItem.publishMaxFailCount = normalizedMaxFail;
        }
      } else {
        nextScopeMap[scopeKey] = normalizedMaxFail;
      }

      if (Object.keys(nextScopeMap).length > 0) {
        nextItem.scopePublishMaxFailMap = nextScopeMap;
      } else {
        delete nextItem.scopePublishMaxFailMap;
      }
      return nextItem;
    });

    this.saveExams(normalizeRawExamList(updated));
    return this.findExamByTitleOrId(target.id) || target;
  }

  /**
   * Sets or resets (`'inherit'`) a per-class/scope allowed fail-subject override on an exam.
   */
  public setScopePublishMaxFailCount(
    examTitleOrId: string,
    scope: ExamScopeSelector,
    maxFailCount: number | null | 'inherit',
  ): ExamItem | null {
    const cleanTitle = String(examTitleOrId || '').trim();
    if (!cleanTitle || !scope.grade) return null;
    const scopeKey = buildExamScopeKey(scope.grade, scope.branchOrSection, scope.group);
    const gradeKey = normalizeRankGrade(scope.grade);
    const scopeLabel = formatExamScopeLabelBn(scope);

    let target = this.findExamByTitleOrId(cleanTitle);
    if (!target) {
      target = this.addExam({
        title: cleanTitle,
        isActive: true,
        isPublished: false,
      });
    }

    const normalizedMaxFail =
      maxFailCount === 'inherit' ? 'inherit' : normalizePublishMaxFailCount(maxFailCount);

    const exams = this.getExams();
    const updated = exams.map((ex) => {
      if (ex.id !== target!.id) return ex;
      const nextScopeMap = { ...normalizeScopePublishMaxFailMap(ex.scopePublishMaxFailMap) };
      const nextPreparedMap = { ...normalizeScopeRankPreparedMap(ex.scopeRankPreparedMap) };
      if (normalizedMaxFail === 'inherit') {
        delete nextScopeMap[scopeKey];
        delete nextScopeMap[gradeKey];
        delete nextPreparedMap[scopeKey];
      } else {
        nextScopeMap[scopeKey] = normalizedMaxFail;
        nextPreparedMap[scopeKey] = true;
      }
      const nextItem: ExamItem = { ...ex };
      if (Object.keys(nextScopeMap).length > 0) {
        nextItem.scopePublishMaxFailMap = nextScopeMap;
      } else {
        delete nextItem.scopePublishMaxFailMap;
      }
      if (Object.keys(nextPreparedMap).length > 0) {
        nextItem.scopeRankPreparedMap = nextPreparedMap;
      } else {
        delete nextItem.scopeRankPreparedMap;
      }
      return nextItem;
    });

    this.saveExams(normalizeRawExamList(updated));

    try {
      auditTrailService.addLog({
        action: 'EXAM_SCOPE_PUBLISH_RULE_UPDATED',
        category: 'EXAMINATION',
        details:
          normalizedMaxFail === 'inherit'
            ? `"${target.title}" পরীক্ষার ${scopeLabel}-এর আলাদা নিয়ম বাদ দিয়ে সাধারণ নিয়মে ফেরানো হয়েছে।`
            : `"${target.title}" পরীক্ষার ${scopeLabel}-এর অনুমোদিত ফেল সীমা নির্ধারণ: ${formatPublishRuleLabelBn(normalizedMaxFail)}।`,
        performedBy: 'প্রধান শিক্ষক / অ্যাডমিন',
        status: 'SUCCESS',
      });
    } catch (e) {
      console.warn('Audit log failed', e);
    }

    return this.findExamByTitleOrId(target.id) || target;
  }

  /**
   * Check if results for a given exam are published.
   * Exam can be identified by ID or title (Bengali/English).
   */
  public isExamResultPublished(examTitleOrId: string): boolean {
    return isExamEffectivelyPublished(this.findExamByTitleOrId(examTitleOrId));
  }

  /**
   * Returns the ISO scheduled publish timestamp (`publishScheduledAt`) if set on the exam.
   */
  public getExamPublishSchedule(examTitleOrId: string): string | null {
    const raw = this.findExamByTitleOrId(examTitleOrId)?.publishScheduledAt;
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const ts = Date.parse(raw);
    return Number.isFinite(ts) ? new Date(ts).toISOString() : null;
  }

  /**
   * Schedules (or clears with `null`) automatic online result publishing for an exam.
   * Respects strict Missing-Script ('M') publish protection.
   */
  public setExamPublishSchedule(
    examTitleOrId: string,
    isoTimestamp: string | null,
  ): ExamItem | null {
    const cleanTitle = String(examTitleOrId || '').trim();
    if (!cleanTitle) return null;

    if (isoTimestamp) {
      const readiness = this.auditExamPublicationReadiness(cleanTitle);
      if (readiness.hasMissing) {
        console.warn(`[examService] Scheduled publish blocked for "${cleanTitle}":`, readiness.missingBlockerTextBn);
        return null;
      }
    }

    const normalizedIso = (() => {
      if (!isoTimestamp) return null;
      const ts = Date.parse(isoTimestamp);
      return Number.isFinite(ts) ? new Date(ts).toISOString() : null;
    })();

    const target = this.findExamByTitleOrId(cleanTitle);
    if (!target) return null;

    const exams = this.getExams();
    const updated = exams.map((ex) => {
      if (ex.id !== target.id) return ex;
      const nextItem: ExamItem = { ...ex };
      if (normalizedIso) {
        nextItem.publishScheduledAt = normalizedIso;
      } else {
        delete nextItem.publishScheduledAt;
      }
      return nextItem;
    });

    this.saveExams(normalizeRawExamList(updated));

    try {
      auditTrailService.addLog({
        action: normalizedIso ? 'EXAM_PUBLISH_SCHEDULED' : 'EXAM_PUBLISH_SCHEDULE_CLEARED',
        category: 'EXAMINATION',
        details: normalizedIso
          ? `"${target.title}" পরীক্ষার ফলাফল স্বয়ংক্রিয় প্রকাশের সময় নির্ধারণ: ${normalizedIso}`
          : `"${target.title}" পরীক্ষার নির্ধারিত ফলাফল প্রকাশের সময় বাতিল করা হয়েছে।`,
        performedBy: 'প্রধান শিক্ষক / অ্যাডমিন',
        status: 'SUCCESS',
      });
    } catch (e) {
      console.warn('Audit log failed', e);
    }

    return this.findExamByTitleOrId(target.id) || target;
  }

  /**
   * Returns whether a specific class/scope has an explicit per-class fail-count override.
   */
  public hasScopePublishOverride(examTitleOrId: string, scope: ExamScopeSelector): boolean {
    if (!scope.grade) return false;
    const target = this.findExamByTitleOrId(examTitleOrId);
    const scopeMap = normalizeScopePublishMaxFailMap(target?.scopePublishMaxFailMap);
    const exactKey = buildExamScopeKey(scope.grade, scope.branchOrSection, scope.group);
    const gradeKey = normalizeRankGrade(scope.grade);
    return (
      Object.prototype.hasOwnProperty.call(scopeMap, exactKey) ||
      Object.prototype.hasOwnProperty.call(scopeMap, gradeKey)
    );
  }

  /**
   * Returns whether unified rank has been prepared/generated (or published) for this class/scope
   * so Master Tabulation Sheet automatically displays unified merit positions.
   */
  public isScopeRankPrepared(examTitleOrId: string, scope: ExamScopeSelector): boolean {
    if (!scope.grade) return false;
    const target = this.findExamByTitleOrId(examTitleOrId);
    if (!target) {
      return (
        this.getSpecialConsideredIds(
          examTitleOrId,
          scope.grade,
          scope.branchOrSection,
          scope.group,
        ).length > 0
      );
    }
    const exactKey = buildExamScopeKey(scope.grade, scope.branchOrSection, scope.group);
    const preparedMap = normalizeScopeRankPreparedMap(target.scopeRankPreparedMap);
    if (preparedMap[exactKey] === true) return true;
    if (this.hasScopePublishOverride(examTitleOrId, scope)) return true;
    if (target.isPublished) return true;
    if (
      this.getSpecialConsideredIds(
        examTitleOrId,
        scope.grade,
        scope.branchOrSection,
        scope.group,
      ).length > 0
    ) {
      return true;
    }
    return false;
  }

  /**
   * Returns the maximum allowed failed subjects for public result viewing & unified ranking
   * (supports optional per-class `scope`, falling back to exam-wide default; null = unlimited).
   */
  public getExamPublishMaxFailCount(
    examTitleOrId: string,
    scope?: ExamScopeSelector,
  ): number | null {
    const target = this.findExamByTitleOrId(examTitleOrId);
    return resolveScopedPublishMaxFailCount(target, scope);
  }

  /**
   * Returns whether Official A4 Marksheet preview/download is enabled on public /result (default: false).
   */
  public isOnlineMarksheetEnabled(examTitleOrId: string): boolean {
    const target = this.findExamByTitleOrId(examTitleOrId);
    return Boolean(target?.showOnlineMarksheet);
  }

  /**
   * Toggle whether public /result renders the Official A4 Marksheet or only the mobile summary.
   */
  public setOnlineMarksheetEnabled(id: string, enabled: boolean): void {
    const exams = this.getExams();
    let targetTitle = '';
    const updated = exams.map((ex) => {
      if (ex.id === id) {
        targetTitle = ex.title;
        const nextItem: ExamItem = { ...ex };
        if (enabled) {
          nextItem.showOnlineMarksheet = true;
        } else {
          delete nextItem.showOnlineMarksheet;
        }
        return nextItem;
      }
      return ex;
    });

    this.saveExams(normalizeRawExamList(updated));

    try {
      auditTrailService.addLog({
        action: 'EXAM_ONLINE_MARKSHEET_TOGGLED',
        category: 'EXAMINATION',
        details: `"${targetTitle}" পরীক্ষার অনলাইন অফিশিয়াল মার্কশিট ${enabled ? 'চালু (ON)' : 'বন্ধ (OFF — শুধু সামারি)'} করা হয়েছে।`,
        performedBy: 'প্রধান শিক্ষক / অ্যাডমিন',
        status: 'SUCCESS',
      });
    } catch (e) {
      console.warn('Audit log failed', e);
    }
  }

  /**
   * Toggle whether public /result renders the Official A4 Marksheet or only the mobile summary,
   * resolving by either exam ID or bilingual title (auto-creating if only a fallback title existed).
   */
  public setOnlineMarksheetEnabledByTitleOrId(
    examTitleOrId: string,
    enabled: boolean,
  ): ExamItem | null {
    const cleanTitle = String(examTitleOrId || '').trim();
    if (!cleanTitle) return null;
    let target = this.findExamByTitleOrId(cleanTitle);
    if (!target) {
      target = this.addExam({
        title: cleanTitle,
        isActive: true,
        isPublished: false,
        showOnlineMarksheet: enabled,
      });
      return target;
    }
    this.setOnlineMarksheetEnabled(target.id, enabled);
    return this.findExamByTitleOrId(target.id) || target;
  }

  public getClassPublicationOverview(
    examTitleOrId: string,
    scopes: PopulatedScopeSummary[],
  ): ClassPublicationOverviewItem[] {
    const target = this.findExamByTitleOrId(examTitleOrId);
    return buildClassPublicationOverview(target, scopes);
  }

  /**
   * Audits Absent ('A') and Missing ('M') marks for a given exam (optionally scoped to one class/group).
   * Used by Rank Studio, Master Tabulation Sheet, and Exam Management to display pre-result warnings
   * and enforce the strict 'M' publication block.
   */
  public auditExamPublicationReadiness(
    examTitleOrId: string,
    scope?: ExamScopeSelector | null,
  ): ExamReadinessAuditReport {
    const target = this.findExamByTitleOrId(examTitleOrId);
    const resolvedTitle = target?.title || String(examTitleOrId || '').trim();
    const students =
      typeof window !== 'undefined'
        ? (studentService.getAllStudents() as unknown as Array<Record<string, unknown>>)
        : [];
    return auditExamAbsentAndMissing({
      examTitle: resolvedTitle,
      students,
      scope: scope || null,
    });
  }

  /**
   * Returns ordered student IDs granted Special Approval for a given exam & class scope.
   * Reads synced `ExamItem.specialConsideredMap` first, falling back to legacy localStorage keys.
   */
  public getSpecialConsideredIds(
    examTitleOrId: string,
    grade: string,
    branchOrSection?: string,
    group?: string,
  ): string[] {
    const target = this.findExamByTitleOrId(examTitleOrId);
    const scopeKey = buildExamScopeKey(grade, branchOrSection, group);
    const fromCloudExam = target?.specialConsideredMap?.[scopeKey];
    if (Array.isArray(fromCloudExam) && fromCloudExam.length > 0) {
      return [...fromCloudExam];
    }

    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
    const { sectionNorm, groupBn } = normalizeRankGroupAndSection(
      normalizeRankGrade(grade),
      branchOrSection,
      group,
    );
    const normG = normalizeRankGrade(grade);
    const examTitles = Array.from(
      new Set(
        [
          examTitleOrId,
          target?.title,
          target ? this.formatExamNameForDisplay(target.title) : '',
        ].filter(Boolean),
      ),
    );
    for (const exTitle of examTitles) {
      const legacyKeys = [
        `sms_special_considered_${exTitle}_${normG}_${sectionNorm}_${groupBn}`,
        `sms_special_considered_${exTitle}_${normG}_${branchOrSection || sectionNorm}_${group || groupBn}`,
      ];
      for (const k of legacyKeys) {
        try {
          const raw = localStorage.getItem(k);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed.map((x) => String(x || '').trim()).filter(Boolean);
          }
        } catch {
          // Ignore malformed legacy entry
        }
      }
    }
    return [];
  }

  /**
   * Toggles a student's Special Approval status while strictly preserving chronological approval order.
   * Persists to `ExamItem.specialConsideredMap` (auto-syncing to Firestore) and mirrors localStorage.
   */
  public toggleSpecialConsideredStudent(
    examTitleOrId: string,
    grade: string,
    branchOrSection: string,
    group: string,
    studentId: string,
  ): string[] {
    const cleanId = String(studentId || '').trim();
    if (!cleanId) return [];

    const scopeKey = buildExamScopeKey(grade, branchOrSection, group);
    const current = this.getSpecialConsideredIds(examTitleOrId, grade, branchOrSection, group);
    const nextList = current.includes(cleanId)
      ? current.filter((id) => id !== cleanId)
      : [...current, cleanId];

    const exams = this.getExams();
    const target = this.findExamByTitleOrId(examTitleOrId);
    if (target) {
      const updated = exams.map((ex) => {
        if (ex.id !== target.id) return ex;
        const nextMap = { ...(ex.specialConsideredMap || {}) };
        if (nextList.length > 0) {
          nextMap[scopeKey] = nextList;
        } else {
          delete nextMap[scopeKey];
        }
        const nextExam: ExamItem = { ...ex };
        if (Object.keys(nextMap).length > 0) {
          nextExam.specialConsideredMap = nextMap;
        } else {
          delete nextExam.specialConsideredMap;
        }
        return nextExam;
      });
      this.saveExams(normalizeRawExamList(updated));
    }

    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      const { sectionNorm, groupBn } = normalizeRankGroupAndSection(
        normalizeRankGrade(grade),
        branchOrSection,
        group,
      );
      const normG = normalizeRankGrade(grade);
      const key = `sms_special_considered_${examTitleOrId}_${normG}_${sectionNorm}_${groupBn}`;
      try {
        localStorage.setItem(key, JSON.stringify(nextList));
      } catch {}
    }

    return nextList;
  }

  /**
   * Toggle publication status for an exam
   */
  public toggleResultPublished(id: string): boolean {
    const exams = this.getExams();
    const currentExam = exams.find((e) => e.id === id);
    if (!currentExam) return false;

    // HARD GUARD: If turning unpublished -> published, strictly refuse when any 'M' (Missing Script) exists
    if (!currentExam.isPublished) {
      const readiness = this.auditExamPublicationReadiness(currentExam.title);
      if (readiness.hasMissing) {
        return false;
      }
    }

    let newState = false;
    let targetTitle = '';
    const updated = exams.map((ex) => {
      if (ex.id === id) {
        newState = !Boolean(ex.isPublished);
        targetTitle = ex.title;
        return {
          ...ex,
          isPublished: newState,
          publishedAt: newState ? new Date().toISOString() : undefined,
        };
      }
      return ex;
    });

    this.saveExams(updated);

    try {
      auditTrailService.addLog({
        action: newState ? 'EXAM_RESULT_PUBLISHED' : 'EXAM_RESULT_UNPUBLISHED',
        category: 'EXAMINATION',
        details: `"${targetTitle}" পরীক্ষার ফলাফল ${newState ? 'অনলাইনে পাবলিশ (উন্মুক্ত)' : 'অপ্রকাশিত (বন্ধ)'} করা হয়েছে।`,
        performedBy: 'প্রধান শিক্ষক / অ্যাডমিন',
        status: 'SUCCESS',
      });
    } catch (e) {
      console.warn('Audit log failed', e);
    }

    return newState;
  }

  /**
   * Explicitly set publication status and optional fail-subject threshold for an exam
   */
  public setResultPublished(
    id: string,
    isPublished: boolean,
    publishMaxFailCount?: number | null
  ): void {
    const exams = this.getExams();
    const currentExam = exams.find((e) => e.id === id);
    if (isPublished && currentExam) {
      const readiness = this.auditExamPublicationReadiness(currentExam.title);
      if (readiness.hasMissing) {
        return;
      }
    }
    let targetTitle = '';
    const hasMaxFailArg = publishMaxFailCount !== undefined;
    const normalizedMaxFail = hasMaxFailArg
      ? normalizePublishMaxFailCount(publishMaxFailCount)
      : undefined;

    const updated = exams.map((ex) => {
      if (ex.id === id) {
        targetTitle = ex.title;
        return {
          ...ex,
          isPublished,
          ...(hasMaxFailArg ? { publishMaxFailCount: normalizedMaxFail } : {}),
          publishedAt: isPublished ? ex.publishedAt || new Date().toISOString() : undefined,
        };
      }
      return ex;
    });

    this.saveExams(normalizeRawExamList(updated));

    try {
      auditTrailService.addLog({
        action: isPublished ? 'EXAM_RESULT_PUBLISHED' : 'EXAM_RESULT_UNPUBLISHED',
        category: 'EXAMINATION',
        details: `"${targetTitle}" পরীক্ষার ফলাফল ${isPublished ? 'অনলাইনে পাবলিশ' : 'অপ্রকাশিত'} সেট করা হয়েছে${hasMaxFailArg ? ` (${formatPublishRuleLabelBn(normalizedMaxFail)})` : ''}।`,
        performedBy: 'প্রধান শিক্ষক / অ্যাডমিন',
        status: 'SUCCESS',
      });
    } catch (e) {
      console.warn('Audit log failed', e);
    }
  }

  /**
   * Update only the max allowed fail-count threshold for an exam's online result visibility.
   */
  public setResultPublishMaxFailCount(id: string, publishMaxFailCount: number | null): void {
    const exams = this.getExams();
    let targetTitle = '';
    const normalizedMaxFail = normalizePublishMaxFailCount(publishMaxFailCount);
    const updated = exams.map((ex) => {
      if (ex.id === id) {
        targetTitle = ex.title;
        const nextItem: ExamItem = { ...ex };
        if (normalizedMaxFail === null) {
          delete nextItem.publishMaxFailCount;
        } else {
          nextItem.publishMaxFailCount = normalizedMaxFail;
        }
        return nextItem;
      }
      return ex;
    });

    this.saveExams(normalizeRawExamList(updated));

    try {
      auditTrailService.addLog({
        action: 'EXAM_RESULT_PUBLISH_RULE_UPDATED',
        category: 'EXAMINATION',
        details: `"${targetTitle}" পরীক্ষার অনলাইন প্রকাশের শর্ত পরিবর্তন করা হয়েছে: ${formatPublishRuleLabelBn(normalizedMaxFail)}।`,
        performedBy: 'প্রধান শিক্ষক / অ্যাডমিন',
        status: 'SUCCESS',
      });
    } catch (e) {
      console.warn('Audit log failed', e);
    }
  }

  public deleteExam(id: string): boolean {
    const exams = this.getExams();
    const filtered = exams.filter((ex) => ex.id !== id);
    if (filtered.length !== exams.length) {
      this.saveExams(normalizeRawExamList(filtered));
      return true;
    }
    return false;
  }

  public subscribe(listener: (exams: ExamItem[]) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private saveExams(exams: ExamItem[]): void {
    if (typeof window === 'undefined') return;
    try {
      this.isSavingInternal = true;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(exams));
      this.notifyListeners();
      window.dispatchEvent(new CustomEvent('sms_exam_setup_changed', { detail: exams }));
      import('./firebaseSyncService')
        .then(({ firebaseSyncService }) => {
          firebaseSyncService.syncExamsToCloud(exams).catch(() => {});
        })
        .catch(() => {});
    } catch (err) {
      console.error('Failed to save exams', err);
    } finally {
      this.isSavingInternal = false;
    }
  }

  private notifyListeners(): void {
    const exams = this.getExams();
    this.listeners.forEach((l) => l(exams));
  }

  /**
   * Helper to normalize exam titles for English UI
   */
  public formatExamNameForDisplay(rawTitle: string): string {
    if (!rawTitle) return 'Annual Examination 2026';
    const t = rawTitle.trim();
    const engMatch = t.match(/\(([^)]+)\)/);
    if (engMatch && engMatch[1]) {
      const inside = engMatch[1].trim();
      if (/^[a-zA-Z0-9\s-]+$/.test(inside)) {
        return inside.includes('2026') ? inside : `${inside} 2026`;
      }
    }

    if (t.includes('অর্ধ-বার্ষিক') || t.includes('অর্ধবার্ষিক') || t.toLowerCase().includes('half'))
      return 'Half-Yearly Examination 2026';
    if (t.includes('বার্ষিক') || t.toLowerCase().includes('annual')) return 'Annual Examination 2026';
    if (t.includes('১ম সাময়িক') || t.includes('১ম সাময়িক') || t.toLowerCase().includes('1st terminal'))
      return '1st Terminal Examination 2026';
    if (t.includes('২য় সাময়িক') || t.includes('২য় সাময়িক') || t.toLowerCase().includes('2nd terminal'))
      return '2nd Terminal Examination 2026';
    if (t.includes('মডেল টেস্ট') || t.toLowerCase().includes('model test'))
      return 'Model Test Examination 2026';
    if (t.includes('নির্বাচনী') || t.toLowerCase().includes('test exam'))
      return 'Test Examination 2026';
    if (t.includes('প্রাক-নির্বাচনী') || t.toLowerCase().includes('pre-selection'))
      return 'SSC Pre-Selection Examination 2026';

    return t;
  }
}

export const examService = new ExamService();

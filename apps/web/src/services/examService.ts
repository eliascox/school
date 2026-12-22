import { auditTrailService } from './auditTrailService';
import {
  formatPublishRuleLabelBn,
  normalizePublishMaxFailCount,
} from '@/lib/resultPortalUtils';
import {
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
  /** Max allowed failed compulsory subjects shown publicly; null/undefined = unlimited (all students). */
  publishMaxFailCount?: number | null;
  /** Whether /result renders the Official A4 Marksheet & Print/PDF (default false = summary only). */
  showOnlineMarksheet?: boolean;
  /** Ordered studentIds granted Special Approval per scope (keyed by `${grade}__${sectionOrGroup}`), in chronological approval order. */
  specialConsideredMap?: Record<string, string[]>;
  publishedAt?: string;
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
      ...(item.showOnlineMarksheet === true ? { showOnlineMarksheet: true } : {}),
      ...(Object.keys(specialMap).length > 0 ? { specialConsideredMap: specialMap } : {}),
      ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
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
    showOnlineMarksheet?: boolean;
  }): ExamItem {
    const existingRaw = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    const exams = existingRaw ? this.getExams() : [];
    const isActive = examData.isActive !== undefined ? examData.isActive : true;
    const shouldBeDefault =
      isActive &&
      (examData.isDefault === true || !exams.some((ex) => ex.isActive && ex.isDefault));
    const maxFailCount = normalizePublishMaxFailCount(examData.publishMaxFailCount);

    const newExam: ExamItem = {
      id: `ex-${Date.now()}`,
      title: examData.title.trim(),
      date: examData.date?.trim() || 'তারিখ নির্ধারিত নয়',
      status: examData.status?.trim() || (isActive ? 'চলমান (Ongoing)' : 'প্রস্তুতিাধীন (Draft)'),
      totalStudents: examData.totalStudents ?? 0,
      isActive,
      ...(shouldBeDefault ? { isDefault: true } : {}),
      isPublished: Boolean(examData.isPublished),
      ...(maxFailCount !== null ? { publishMaxFailCount: maxFailCount } : {}),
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
        const nextActive = updates.isActive !== undefined ? updates.isActive : ex.isActive;
        updatedExam = {
          ...ex,
          ...updates,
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
   * first if it only existed as a default fallback title, and sets `publishMaxFailCount`.
   */
  public publishExamResultByTitleOrId(
    examTitleOrId: string,
    isPublished: boolean,
    publishMaxFailCount?: number | null,
  ): ExamItem | null {
    const cleanTitle = String(examTitleOrId || '').trim();
    if (!cleanTitle) return null;
    const existing = this.findExamByTitleOrId(cleanTitle);
    if (existing) {
      this.setResultPublished(existing.id, isPublished, publishMaxFailCount);
      return this.findExamByTitleOrId(existing.id) || existing;
    }
    return this.addExam({
      title: cleanTitle,
      isActive: true,
      isPublished,
      publishMaxFailCount: publishMaxFailCount ?? null,
    });
  }

  /**
   * Check if results for a given exam are published.
   * Exam can be identified by ID or title (Bengali/English).
   */
  public isExamResultPublished(examTitleOrId: string): boolean {
    return Boolean(this.findExamByTitleOrId(examTitleOrId)?.isPublished);
  }

  /**
   * Returns the maximum allowed failed subjects for public result viewing (null = unlimited).
   */
  public getExamPublishMaxFailCount(examTitleOrId: string): number | null {
    const target = this.findExamByTitleOrId(examTitleOrId);
    return normalizePublishMaxFailCount(target?.publishMaxFailCount);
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

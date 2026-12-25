import type { PromotionRollbackSnapshot } from '@/services/studentService';
import type {
  PromotionGradeKey,
  PromotionRollMode,
  PromotionType,
  StagedPromotionBatch,
} from '@/lib/promotionUtils';

export interface PromotionHistoryLog {
  id: string;
  timestamp: string;
  fromGrade: string;
  fromGradeKey?: string;
  toGrade: string;
  toGradeKey?: string;
  count: number;
  sourceSession?: string;
  session: string;
  examTitle?: string;
  group?: string;
  rollMode?: PromotionRollMode;
  promotionType?: PromotionType;
  promotionReason?: string;
  promotionRefNo?: string;
  promotionApprovedBy?: string;
  promotedIds?: string[];
  rollbackSnapshots?: PromotionRollbackSnapshot[];
  rolledBackAt?: string;
}

const HISTORY_KEY = 'sms_promotion_history';
const STAGED_KEY = 'sms_staged_promotions';

const listeners: Array<() => void> = [];

function notify() {
  listeners.forEach((fn) => fn());
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new Event('sms_promotion_state_changed'));
    } catch {
      // Ignore event errors in non-DOM contexts
    }
  }
}

function readJsonArray<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonArray<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function syncToCloud(): void {
  if (typeof window === 'undefined') return;
  const history = readJsonArray<PromotionHistoryLog>(HISTORY_KEY);
  const staged = readJsonArray<StagedPromotionBatch>(STAGED_KEY);
  import('./firebaseSyncService')
    .then(({ firebaseSyncService }) => {
      firebaseSyncService.syncPromotionStateToCloud?.(history, staged).catch(() => {});
    })
    .catch(() => {});
}

export const promotionSyncService = {
  getHistory: (): PromotionHistoryLog[] => readJsonArray<PromotionHistoryLog>(HISTORY_KEY),

  appendHistoryLog: (log: PromotionHistoryLog): PromotionHistoryLog[] => {
    const prev = readJsonArray<PromotionHistoryLog>(HISTORY_KEY);
    const next = [log, ...prev].slice(0, 100);
    writeJsonArray(HISTORY_KEY, next);
    notify();
    syncToCloud();
    return next;
  },

  markHistoryLogRolledBack: (logId: string): PromotionHistoryLog[] => {
    const prev = readJsonArray<PromotionHistoryLog>(HISTORY_KEY);
    const nowLabel = new Date().toLocaleString('bn-BD');
    const next = prev.map((item) =>
      item.id === logId ? { ...item, rolledBackAt: nowLabel } : item,
    );
    writeJsonArray(HISTORY_KEY, next);
    notify();
    syncToCloud();
    return next;
  },

  getStagedBatches: (): StagedPromotionBatch[] => readJsonArray<StagedPromotionBatch>(STAGED_KEY),

  getStagedBatchForGrade: (fromGrade: PromotionGradeKey): StagedPromotionBatch | null => {
    const all = readJsonArray<StagedPromotionBatch>(STAGED_KEY);
    return all.find((b) => b.fromGrade === fromGrade) || null;
  },

  saveStagedBatch: (batch: StagedPromotionBatch): StagedPromotionBatch[] => {
    const prev = readJsonArray<StagedPromotionBatch>(STAGED_KEY);
    const filtered = prev.filter((b) => b.fromGrade !== batch.fromGrade);
    const next = [batch, ...filtered];
    writeJsonArray(STAGED_KEY, next);
    notify();
    syncToCloud();
    return next;
  },

  removeStagedBatch: (batchIdOrGrade: string): StagedPromotionBatch[] => {
    const prev = readJsonArray<StagedPromotionBatch>(STAGED_KEY);
    const next = prev.filter((b) => b.id !== batchIdOrGrade && b.fromGrade !== batchIdOrGrade);
    writeJsonArray(STAGED_KEY, next);
    notify();
    syncToCloud();
    return next;
  },

  subscribe: (fn: () => void): (() => void) => {
    listeners.push(fn);
    return () => {
      const idx = listeners.indexOf(fn);
      if (idx > -1) listeners.splice(idx, 1);
    };
  },
};

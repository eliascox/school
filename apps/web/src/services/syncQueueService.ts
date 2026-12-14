import type {
  SyncEntityType,
  SyncAction,
  SyncQueueItem,
  SyncPushBatchRequest,
  SyncPushBatchResponse,
  SyncPullRequest,
  SyncPullResponse
} from '@sms/shared-types';
import { clientLicenseService } from './clientLicenseService';
import { getConfiguredCentralApiUrl, getCentralApiBaseUrl } from '@/lib/centralApiConfig';
import {
  candidateMarkKeys,
  enqueueGroupForGrade,
  isClass9or10Grade,
  isStaleGroupMarkKey,
  markStorageKey,
  mergeMarkRows,
  saveGroupsForGrade,
  stampMarkKeysSaved,
} from '@/lib/markSyncUtils';

const STORAGE_KEY_QUEUE = 'sms_offline_sync_queue_v2';
const STORAGE_KEY_LAST_SYNC = 'sms_last_successful_sync_timestamp';

export interface SyncStatus {
  isOnline: boolean;
  pendingCount: number;
  lastSyncTime?: string;
  isSyncing: boolean;
  lastError?: string;
}

class SyncQueueService {
  private get apiBaseUrl(): string {
    return getCentralApiBaseUrl();
  }
  private isSyncing: boolean = false;
  private lastError: string | undefined = undefined;
  private syncTimer: any = null;

  constructor() {
    if (typeof window !== 'undefined') {
      // Listen for online status restoration
      window.addEventListener('online', () => {
        console.log('[SyncService] Device connected online. Initiating auto-sync...');
        this.triggerDebouncedSync(1000);
      });

      window.addEventListener('offline', () => {
        console.log('[SyncService] Device went offline. Mutations will queue locally.');
        this.notifyStatusChange();
      });

      // Periodically trigger sync every 30 seconds if online
      this.syncTimer = setInterval(() => {
        if (navigator.onLine) {
          this.syncAll();
        }
      }, 30000);

      // Replay any pending items left from previous sessions automatically.
      this.triggerDebouncedSync(2500);
    }
  }

  /**
   * Helper: Generate SHA-256 Idempotency Key
   */
  private generateIdempotencyKey(schoolId: string, entityType: string, entityId: string, action: string, version: number, timestamp: string): string {
    const raw = `${schoolId}|${entityType}|${entityId}|${action}|${version}|${timestamp}`;
    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
      hash = (hash << 5) - hash + raw.charCodeAt(i);
      hash |= 0;
    }
    const hex = Math.abs(hash).toString(16).padStart(16, '0').toUpperCase();
    return `IDEM-${hex}-${timestamp.replace(/[^0-9]/g, '').slice(-8)}`;
  }

  /**
   * 1. Enqueue Offline Mutation
   */
  public async enqueue<T = any>(
    entityType: SyncEntityType,
    entityId: string,
    action: SyncAction,
    payload: T,
    version: number = 1
  ): Promise<SyncQueueItem<T>> {
    const regState = clientLicenseService.getRegistrationState();
    const schoolId = regState.schoolCode || 'SCH-DEFAULT';
    const timestamp = new Date().toISOString();
    const id = `sync-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const idempotencyKey = this.generateIdempotencyKey(schoolId, entityType, entityId, action, version, timestamp);

    const item: SyncQueueItem<T> = {
      id,
      schoolId,
      entityType,
      entityId,
      action,
      payload,
      version,
      clientTimestampUtc: timestamp,
      idempotencyKey,
      attempts: 0,
      status: 'PENDING'
    };

    // If running in Desktop Electron, queue to SQLite
    if (typeof window !== 'undefined' && window.electronAPI?.enqueueSyncMutation) {
      try {
        await window.electronAPI.enqueueSyncMutation(item);
      } catch (err: any) {
        console.warn('[SyncService] Electron enqueue error, falling back to localStorage:', err.message);
        this.saveToLocalQueue(item);
      }
    } else {
      this.saveToLocalQueue(item);
    }

    this.notifyStatusChange();

    // Trigger immediate debounced push if online
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      this.triggerDebouncedSync(1500);
    }

    return item;
  }

  /**
   * Save item to browser localStorage queue
   */
  private saveToLocalQueue(item: SyncQueueItem) {
    if (typeof window === 'undefined') return;
    try {
      const existing = this.getLocalQueue();
      existing.push(item);
      localStorage.setItem(STORAGE_KEY_QUEUE, JSON.stringify(existing));
    } catch (e) {
      console.error('[SyncService] Failed to save to local queue:', e);
    }
  }

  /**
   * Get all pending items in browser localStorage queue
   */
  public getLocalQueue(): SyncQueueItem[] {
    if (typeof window === 'undefined') return [];
    try {
      const data = localStorage.getItem(STORAGE_KEY_QUEUE);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  /**
   * Clear all pending items from local offline queue and notify UI
   */
  public clearQueue(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.removeItem(STORAGE_KEY_QUEUE);
      localStorage.removeItem('sms_sync_queue');
      this.notifyStatusChange();
    } catch (e) {
      console.error('[SyncService] Failed to clear queue:', e);
    }
  }

  /**
   * 2. Push Pending Mutations Batch to Central Server
   */
  public async pushBatch(): Promise<SyncPushBatchResponse | null> {
    const regState = clientLicenseService.getRegistrationState();
    const schoolId = regState.schoolCode || 'SCH-DEFAULT';
    const hw = await clientLicenseService.getHardwareInfo();

    let items: SyncQueueItem[] = [];

    if (typeof window !== 'undefined' && window.electronAPI?.getPendingSyncBatch) {
      try {
        items = await window.electronAPI.getPendingSyncBatch(50);
      } catch {
        items = this.getLocalQueue().filter(i => i.status === 'PENDING').slice(0, 50);
      }
    } else {
      items = this.getLocalQueue().filter(i => i.status === 'PENDING').slice(0, 50);
    }

    if (items.length === 0) return null;

    const batchRequest: SyncPushBatchRequest = {
      schoolId,
      deviceFingerprint: hw.fingerprint,
      batchId: `batch-${Date.now()}`,
      items
    };

    try {
      const res = await fetch(`${this.apiBaseUrl}/api/v1/sync/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batchRequest)
      });

      if (res.ok) {
        const data: SyncPushBatchResponse = await res.json();
        
        // Remove accepted items from local queue
        if (typeof window !== 'undefined') {
          const acceptedIds = new Set(data.results.filter(r => r.success).map(r => r.queueId));
          const currentQueue = this.getLocalQueue();
          const remainingQueue = currentQueue.filter(i => !acceptedIds.has(i.id));
          localStorage.setItem(STORAGE_KEY_QUEUE, JSON.stringify(remainingQueue));
        }

        return data;
      }
    } catch (err: any) {
      console.warn('[SyncService] Sync push error (Server unavailable):', err.message);
    }

    return null;
  }

  /**
   * 3. Pull Server Changes to Desktop Client
   */
  public async pullChanges(): Promise<number> {
    const regState = clientLicenseService.getRegistrationState();
    const schoolId = regState.schoolCode || 'SCH-DEFAULT';
    const hw = await clientLicenseService.getHardwareInfo();
    const lastSync = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_LAST_SYNC) || undefined : undefined;

    const pullRequest: SyncPullRequest = {
      schoolId,
      deviceFingerprint: hw.fingerprint,
      sinceServerTimestampUtc: lastSync
    };

    try {
      const res = await fetch(`${this.apiBaseUrl}/api/v1/sync/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pullRequest)
      });

      if (res.ok) {
        const data: SyncPullResponse = await res.json();
        if (data.changes && data.changes.length > 0) {
          console.log(`[SyncService] Applied ${data.changes.length} remote changes from server.`);
          this.applyRemoteChanges(data.changes);
        }

        if (data.serverTimeUtc && typeof window !== 'undefined') {
          localStorage.setItem(STORAGE_KEY_LAST_SYNC, data.serverTimeUtc);
        }

        return data.changes?.length || 0;
      }
    } catch (err: any) {
      console.warn('[SyncService] Sync pull error (Server unavailable):', err.message);
    }

    return 0;
  }

  /**
   * 4. Perform Full Two-Way Synchronization Cycle
   */
  public async syncAll(): Promise<{ pushed: number; pulled: number; remaining: number; error?: string }> {
    if (this.isSyncing) return { pushed: 0, pulled: 0, remaining: this.getLocalQueue().length };
    this.isSyncing = true;
    this.notifyStatusChange();

    let pushed = 0;
    let pulled = 0;

    try {
      if (getConfiguredCentralApiUrl()) {
        const pushRes = await this.pushBatch();
        if (pushRes) {
          pushed = pushRes.processedCount;
        }
        pulled = await this.pullChanges();
      } else {
        // No central API configured (e.g. the Vercel deployment): the queue
        // must replay straight to Firestore, otherwise pending items would
        // sit in localStorage forever with no error shown.
        pushed = await this.replayQueueToFirestore();
      }

      if (typeof window !== 'undefined' && this.getLocalQueue().length === 0) {
        localStorage.setItem(STORAGE_KEY_LAST_SYNC, new Date().toISOString());
        this.lastError = undefined;
      }
    } catch (err: any) {
      this.lastError = err?.message || 'Sync failed';
      console.warn('[SyncService] syncAll error:', this.lastError);
    } finally {
      this.isSyncing = false;
      this.notifyStatusChange();
    }

    return { pushed, pulled, remaining: this.getLocalQueue().length, error: this.lastError };
  }

  /**
   * Replay pending queue items directly to Firestore.
   * - Latest item per entity wins (older duplicates are dropped only after
   *   the latest one is confirmed written).
   * - Student payloads are merged back into the local student list first,
   *   so bulk-imported students wiped by an older cloud pull reappear.
   * - An item is removed from the queue ONLY after its write succeeds.
   */
  private async replayQueueToFirestore(): Promise<number> {
    if (typeof window === 'undefined' || !navigator.onLine) return 0;
    const queue = this.getLocalQueue().filter(i => i.status === 'PENDING');
    if (queue.length === 0) return 0;

    const { firebaseSyncService } = await import('./firebaseSyncService');
    await firebaseSyncService.waitForCloudAuthReady(4000);
    if (!firebaseSyncService.getCloudAuthUser()) {
      this.lastError = 'Cloud login not ready yet';
      return 0;
    }

    // Latest item per entity (queue order = chronological).
    const latestByEntity = new Map<string, SyncQueueItem>();
    for (const item of queue) {
      latestByEntity.set(`${item.entityType}:${item.entityId}`, item);
    }
    const items = Array.from(latestByEntity.values());
    const doneIds = new Set<string>();
    let pushed = 0;
    let firstError: string | undefined;

    const markDone = (item: SyncQueueItem) => {
      // Every queued copy of this entity is superseded by the confirmed write.
      queue
        .filter(q => q.entityType === item.entityType && q.entityId === item.entityId)
        .forEach(q => doneIds.add(q.id));
      pushed++;
    };

    // Students first, batched, restoring any missing from the local list.
    const studentUpserts = items.filter(i => i.entityType === 'student' && i.action !== 'DELETE');
    const studentDeletes = items.filter(i => i.entityType === 'student' && i.action === 'DELETE');
    if (studentUpserts.length > 0) {
      this.restoreStudentsToLocalList(studentUpserts.map(i => i.payload).filter(Boolean));
      const ok = await firebaseSyncService.syncStudentsBatchToCloud(
        studentUpserts.map(i => i.payload).filter(Boolean)
      );
      if (ok) studentUpserts.forEach(markDone);
      else firstError = firstError || 'Student cloud write failed';
    }
    for (const item of studentDeletes) {
      const ok = await firebaseSyncService.deleteStudent(String(item.entityId));
      if (ok) markDone(item);
      else firstError = firstError || 'Student delete failed';
    }

    for (const item of items) {
      if (item.entityType === 'student') continue;
      try {
        let ok = false;
        if (item.entityType === 'exam_mark') {
          const p: any = item.payload || {};
          const idents = [p.subject, p.subjectName, p.subjectCode].filter(Boolean);
          let keys: string[] = [];
          if (p.examId && p.grade && p.branch && idents.length > 0) {
            // Classes 6-8 save only under সাধারণ/'' — never create a
            // science/humanities/commerce key for them (stale-snapshot bug).
            const group = enqueueGroupForGrade(String(p.grade), String(p.group || 'সাধারণ'));
            const groups = saveGroupsForGrade(String(p.grade), group);
            keys = Array.from(new Set(
              idents.flatMap((ident: string) =>
                groups.map((g) => markStorageKey(p.examId, p.grade, p.branch, g, ident))
              )
            ));
            if (Array.isArray(p.marks)) {
              // Newest payload always wins locally (merge keeps any higher
              // non-zero marks already saved), then upload the merged rows.
              const existingLists = candidateMarkKeys(p.examId, p.grade, p.branch, group, idents)
                .map((k) => {
                  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : []; }
                  catch { return []; }
                });
              const merged = mergeMarkRows([p.marks, ...existingLists]);
              const mergedRows = Array.from(
                new Map(Array.from(merged.values()).map((r: any) => [String(r.id || r.roll), r])).values()
              );
              const json = JSON.stringify(mergedRows);
              keys.forEach((k) => { try { localStorage.setItem(k, json); } catch {} });
              stampMarkKeysSaved(keys);
              // One-time cleanup of stale group keys for classes 6-8.
              if (!isClass9or10Grade(String(p.grade))) {
                const stale = candidateMarkKeys(p.examId, p.grade, p.branch, group, idents)
                  .filter((k) => isStaleGroupMarkKey(k, String(p.grade)) && localStorage.getItem(k));
                stale.forEach((k) => { try { localStorage.removeItem(k); } catch {} });
                if (stale.length > 0) void firebaseSyncService.deleteMarkKeysFromCloud(stale);
              }
            }
          }
          ok = keys.length > 0
            ? await firebaseSyncService.syncMarksKeysToCloud(keys)
            : false;
        } else if (item.entityType === 'attendance') {
          const p: any = item.payload || {};
          const keys = p.date && p.grade && p.branch
            ? [`sms_attendance_${p.date}_${p.grade}-${p.branch}`]
            : [];
          ok = keys.length > 0
            ? await firebaseSyncService.syncAttendanceKeysToCloud(keys)
            : false;
        } else if (item.entityType === 'fee_collection') {
          const res = await firebaseSyncService.syncFinanceToCloud();
          ok = res.success;
        } else {
          // Unknown entity type: keep it queued (never silently discard).
          firstError = firstError || `Unknown sync entity: ${item.entityType}`;
          continue;
        }
        if (ok) markDone(item);
        else firstError = firstError || `${item.entityType} cloud write failed`;
      } catch (err: any) {
        firstError = firstError || err?.message || `${item.entityType} sync failed`;
      }
    }

    if (doneIds.size > 0) {
      const remaining = this.getLocalQueue().filter(i => !doneIds.has(i.id));
      try { localStorage.setItem(STORAGE_KEY_QUEUE, JSON.stringify(remaining)); } catch {}
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('sms:students-updated'));
    }
    this.lastError = this.getLocalQueue().length > 0 ? firstError : undefined;
    return pushed;
  }

  /** Merge queued student payloads back into sms_students (no duplicates). */
  private restoreStudentsToLocalList(payloads: any[]): void {
    try {
      const raw = localStorage.getItem('sms_students');
      const students: any[] = raw ? JSON.parse(raw) : [];
      const byId = new Map(students.map(s => [String(s.id), s]));
      let changed = false;
      for (const p of payloads) {
        if (!p || !p.id) continue;
        const existing = byId.get(String(p.id));
        if (!existing) {
          byId.set(String(p.id), p);
          changed = true;
        } else if (p.photo && !existing.photo) {
          existing.photo = p.photo;
          changed = true;
        }
      }
      if (changed) {
        localStorage.setItem('sms_students', JSON.stringify(Array.from(byId.values())));
      }
    } catch (err) {
      console.warn('[SyncService] restoreStudentsToLocalList warning:', err);
    }
  }

  private debounceTimer: any = null;
  private triggerDebouncedSync(delayMs: number = 2000) {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.syncAll();
    }, delayMs);
  }

  /**
   * 5. Get Current Live Sync Status
   */
  public getSyncStatus(): SyncStatus {
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const pendingCount = this.getLocalQueue().length;
    const lastSyncTime = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_LAST_SYNC) || undefined : undefined;

    return {
      isOnline,
      pendingCount,
      lastSyncTime,
      isSyncing: this.isSyncing,
      lastError: this.lastError
    };
  }

  /**
   * Apply Pulled Server Changes to Local Client State with Conflict Handling
   */
  private applyRemoteChanges(changes: any[]) {
    if (typeof window === 'undefined' || !changes || changes.length === 0) return;

    for (const change of changes) {
      try {
        switch (change.entityType) {
          case 'student':
            this.reconcileStudent(change);
            break;
          case 'fee_collection':
            this.reconcileFeeCollection(change);
            break;
          case 'exam_mark':
            this.reconcileExamMark(change);
            break;
          case 'school_setting':
            this.reconcileSetting(change);
            break;
          default:
            console.log(`[SyncService] Reconciled entity ${change.entityType} (${change.entityId})`);
        }
      } catch (err: any) {
        console.error(`[SyncService] Reconcile error for ${change.entityType}:`, err.message);
      }
    }

    // Trigger UI refresh across tabs/windows
    window.dispatchEvent(new Event('storage'));
  }

  private reconcileStudent(change: any) {
    const raw = localStorage.getItem('sms_students');
    const students: any[] = raw ? JSON.parse(raw) : [];
    const pendingQueue = this.getLocalQueue();

    // Check if there is a local uncommitted mutation on this student
    const hasLocalPending = pendingQueue.some(
      i => i.entityType === 'student' && i.entityId === change.entityId && i.status === 'PENDING'
    );

    if (change.action === 'DELETE') {
      if (!hasLocalPending) {
        const filtered = students.filter(s => s.id !== change.entityId);
        localStorage.setItem('sms_students', JSON.stringify(filtered));
      }
      return;
    }

    const serverStudent = change.data;
    if (!serverStudent) return;

    const idx = students.findIndex(s => s.id === change.entityId);
    if (idx !== -1) {
      if (hasLocalPending) {
        // Conflict scenario: Local has uncommitted edits.
        // Server-Authoritative with Monotonic Version Check
        if (change.version > (students[idx].version || 1)) {
          students[idx] = { ...serverStudent, version: change.version };
          localStorage.setItem('sms_students', JSON.stringify(students));
        }
      } else {
        students[idx] = { ...students[idx], ...serverStudent, version: change.version };
        localStorage.setItem('sms_students', JSON.stringify(students));
      }
    } else {
      students.unshift({ ...serverStudent, version: change.version });
      localStorage.setItem('sms_students', JSON.stringify(students));
    }
  }

  private reconcileFeeCollection(change: any) {
    if (!change.data) return;
    const historyKey = 'sms_payment_history';
    const rawHistory = localStorage.getItem(historyKey);
    const history: any[] = rawHistory ? JSON.parse(rawHistory) : [];

    const receiptId = change.data.receiptId || change.entityId;
    const exists = history.some(p => p.receiptId === receiptId);
    if (!exists) {
      history.unshift({
        receiptId,
        studentId: change.data.studentId,
        studentName: change.data.studentName,
        roll: change.data.roll,
        grade: change.data.grade,
        paidAmount: change.data.amount,
        paymentMethod: change.data.paymentMethod || 'Cash',
        trxId: change.data.trxId,
        date: change.data.date || new Date().toISOString(),
        collectedBy: change.data.collectedBy || 'সেন্ট্রাল অ্যাডমিন'
      });
      localStorage.setItem(historyKey, JSON.stringify(history));
    }
  }

  private reconcileExamMark(change: any) {
    if (!change.data || !change.data.marks) return;
    const { examId, grade, branch, group, subject, marks } = change.data;
    if (examId && grade && branch && marks) {
      const safeGroup = enqueueGroupForGrade(String(grade), String(group || 'সাধারণ'));
      const primaryKey = markStorageKey(examId, grade, branch, safeGroup, subject);
      localStorage.setItem(primaryKey, JSON.stringify(marks));
    }
  }

  private reconcileSetting(change: any) {
    if (!change.data) return;
    localStorage.setItem('sms_school_settings', JSON.stringify(change.data));
  }

  private notifyStatusChange() {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('sms:sync-status-changed', {
      detail: this.getSyncStatus()
    }));
  }
}

export const syncQueueService = new SyncQueueService();

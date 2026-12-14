import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  candidateMarkKeys,
  canonicalMarkKeysForSubject,
  pruneRedundantLocalMarkAliases,
  resolveUnifiedExamOptions,
  safeFirestoreStorageDocId,
  writeCanonicalSubjectMarksToStorage,
} from '../src/lib/markSyncUtils';
import { getUniversalStudentMark } from '../src/lib/markStorageUtils';
import { isSafeDocId } from '../src/lib/apiHandlers/workspaceMutateHandler';

function createMemoryStorage(quotaMaxEntries = Infinity): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      if (!store.has(key) && store.size >= quotaMaxEntries) {
        const err = new Error('The quota has been exceeded.');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, String(value));
    },
  };
}

describe('Marks Firestore Audit Fixes (Server-First Batch, Long Bengali DocId, Canonical Keys & Quota Guard)', () => {
  const origLocalStorage = globalThis.localStorage;
  const origWindow = (globalThis as any).window;

  beforeEach(() => {
    const mem = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: mem,
      configurable: true,
      writable: true,
    });
    if (typeof (globalThis as any).window === 'undefined') {
      Object.defineProperty(globalThis, 'window', {
        value: { localStorage: mem, dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() },
        configurable: true,
        writable: true,
      });
    }
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: origLocalStorage,
      configurable: true,
      writable: true,
    });
    if (origWindow === undefined) {
      delete (globalThis as any).window;
    }
    vi.restoreAllMocks();
  });

  it('accepts 550+ byte Bengali URL-encoded mark docIds in isSafeDocId while blocking traversal & >1400-byte IDs', () => {
    const bengaliKey =
      'sms_marks_অর্ধ-বার্ষিক পরীক্ষা ২০২৬_9th_Humanities_মানবিক_বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা';
    const encodedId = safeFirestoreStorageDocId(bengaliKey);

    expect(encodedId.length).toBeGreaterThan(450);
    expect(encodedId.length).toBeLessThanOrEqual(1200);
    expect(isSafeDocId(encodedId)).toBe(true);

    // Extreme 300-char Bengali key is deterministically hashed under 300 bytes and accepted
    const extremeKey = `sms_marks_${'বার্ষিক নির্বাচনী পরীক্ষা '.repeat(12)}_10th_Science_বিজ্ঞান_উচ্চতর গণিত`;
    const boundedId = safeFirestoreStorageDocId(extremeKey);
    expect(boundedId.length).toBeLessThan(300);
    expect(boundedId).toContain('__h_');
    expect(isSafeDocId(boundedId)).toBe(true);

    // Malicious / invalid IDs remain blocked
    expect(isSafeDocId('../settings/general')).toBe(false);
    expect(isSafeDocId('exam_marks/nested')).toBe(false);
    expect(isSafeDocId('a'.repeat(1450))).toBe(false);
  });

  it('prunes 57x alias explosion down to 2-4 canonical keys while keeping 100% getUniversalStudentMark compatibility & no stale shadowing', () => {
    const exam = 'অর্ধ-বার্ষিক পরীক্ষা ২০২৬';
    const staleKey = `sms_marks_${exam}_9th_Science__150`;
    // Seed an old stale alias snapshot with 88 marks
    localStorage.setItem(
      staleKey,
      JSON.stringify([{ id: 'st-1', roll: '1', name: 'রহিম', written: 60, mcq: 28, practical: 0, total: 88 }]),
    );

    const canonicalKeys = canonicalMarkKeysForSubject({
      exam,
      grade: '9th',
      branch: 'Science',
      selectedGroup: 'science',
      subjectCode: '150',
      subjectName: 'বাংলাদেশ ও বিশ্বপরিচয়',
    });
    expect(canonicalKeys).toHaveLength(4);

    const allCandidates = candidateMarkKeys(exam, '9th', 'Science', 'science', [
      '150',
      'বাংলাদেশ ও বিশ্বপরিচয়',
      'Bangladesh & Global Studies',
      'BGS',
    ]);

    // Teacher updates student's mark downward from 88 -> 74
    const updatedJson = JSON.stringify([
      { id: 'st-1', roll: '1', name: 'রহিম', written: 50, mcq: 24, practical: 0, total: 74 },
    ]);
    const { writtenKeys, removedAliasKeys } = writeCanonicalSubjectMarksToStorage({
      canonicalKeys,
      allCandidateKeysForSubject: allCandidates,
      jsonValue: updatedJson,
    });

    expect(writtenKeys).toHaveLength(4);
    expect(removedAliasKeys).toContain(staleKey);
    expect(localStorage.getItem(staleKey)).toBeNull();

    // Lookup by Bengali name, code, and English synonym all resolve the updated 74 (never shadowed by 88!)
    for (const querySub of ['বাংলাদেশ ও বিশ্বপরিচয়', '150', 'BGS']) {
      const resolved = getUniversalStudentMark({
        exam,
        grade: '9th',
        branch: 'Science',
        group: 'বিজ্ঞান',
        subjectCodeOrName: querySub,
        studentRoll: '01',
        studentId: 'st-1',
      });
      expect(resolved.hasMarks).toBe(true);
      expect(resolved.total).toBe(74);
      expect(resolved.cq).toBe(50);
      expect(resolved.mcq).toBe(24);
    }
  });

  it('recovers automatically from localStorage QuotaExceededError by pruning redundant __ alias keys', () => {
    const tightStorage = createMemoryStorage(5);
    Object.defineProperty(globalThis, 'localStorage', {
      value: tightStorage,
      configurable: true,
      writable: true,
    });

    // Fill storage to capacity (5/5) with redundant empty-group `__` alias blobs
    tightStorage.setItem('sms_marks_ExamA_6th_A__101', '[{"roll":"1","total":55}]');
    tightStorage.setItem('sms_marks_ExamA_6th_A__102', '[{"roll":"1","total":55}]');
    tightStorage.setItem('sms_marks_ExamA_6th_A__107', '[{"roll":"1","total":55}]');
    tightStorage.setItem('sms_marks_ExamA_6th_A__109', '[{"roll":"1","total":55}]');
    tightStorage.setItem('sms_students', '[{"id":"s1"}]');

    const canonicalKeys = canonicalMarkKeysForSubject({
      exam: 'বার্ষিক পরীক্ষা ২০২৬',
      grade: '6th',
      branch: 'A',
      selectedGroup: 'science',
      subjectCode: '109',
      subjectName: 'গণিত',
    });
    expect(canonicalKeys).toEqual([
      'sms_marks_বার্ষিক পরীক্ষা ২০২৬_6th_A_সাধারণ_109',
      'sms_marks_বার্ষিক পরীক্ষা ২০২৬_6th_A_সাধারণ_গণিত',
    ]);

    const { writtenKeys } = writeCanonicalSubjectMarksToStorage({
      canonicalKeys,
      jsonValue: '[{"id":"s1","roll":"1","written":65,"mcq":25,"total":90}]',
    });

    expect(writtenKeys).toEqual(canonicalKeys);
    expect(tightStorage.getItem('sms_students')).toBe('[{"id":"s1"}]');
    expect(pruneRedundantLocalMarkAliases()).toBe(0);
  });

  it('resolves unified exam titles across active Exam Setup, existing sms_marks_* keys, and Bengali presets', () => {
    localStorage.setItem('sms_marks_বিশেষ মডেল টেস্ট ২০২৬_10th_Science_বিজ্ঞান_109', '[]');
    const options = resolveUnifiedExamOptions(['Annual Examination 2026']);

    expect(options[0]).toBe('Annual Examination 2026');
    expect(options).toContain('বিশেষ মডেল টেস্ট ২০২৬');
    expect(options).toContain('অর্ধ-বার্ষিক পরীক্ষা ২০২৬');
    expect(options).toContain('বার্ষিক পরীক্ষা ২০২৬');
  });

  it('POST /api/workspace/mutate batch_set commits 600-byte Bengali mark docIds atomically with replace=true for teachers', async () => {
    vi.resetModules();
    const commitCalls: any[] = [];

    vi.doMock('../src/lib/webApiSecurity', async (importOriginal) => {
      const actual = (await importOriginal()) as Record<string, unknown>;
      return {
        ...actual,
        verifyFirebaseTokenViaRest: vi.fn().mockResolvedValue({
          valid: true,
          uid: 'teacher_T01',
          role: 'teacher',
          isAdmin: false,
          isSuperAdmin: false,
          isAccounts: false,
          isStaff: true,
        }),
      };
    });

    vi.doMock('../src/lib/firebaseServerAdmin', async (importOriginal) => {
      const actual = (await importOriginal()) as Record<string, unknown>;
      return {
        ...actual,
        isServiceAccountConfigured: () => true,
        commitFirestoreBatchAdmin: vi.fn(async (ops: any[]) => {
          commitCalls.push(ops);
          return { ok: true, committed: ops.length };
        }),
      };
    });

    const { POST } = await import('../src/lib/apiHandlers/workspaceMutateHandler');
    const storageKey =
      'sms_marks_অর্ধ-বার্ষিক পরীক্ষা ২০২৬_9th_Humanities_মানবিক_বাংলাদেশের ইতিহাস ও বিশ্বসভ্যতা';
    const docId = safeFirestoreStorageDocId(storageKey);

    const res = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/mutate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer teacher.jwt.token',
        },
        body: JSON.stringify({
          action: 'batch_set',
          collection: 'exam_marks',
          replace: true,
          items: [
            {
              docId,
              data: {
                storageKey,
                value: JSON.stringify([{ id: 's1', roll: '1', written: 55, mcq: 22, total: 77 }]),
              },
            },
          ],
        }),
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.written).toBe(1);
    expect(commitCalls).toHaveLength(1);
    expect(commitCalls[0][0].type).toBe('set');
    expect(commitCalls[0][0].collection).toBe('exam_marks');
    expect(commitCalls[0][0].docId).toBe(docId);
    expect(commitCalls[0][0].fields.updatedAt).toBeInstanceOf(Date);
    expect(commitCalls[0][0].fields.storageKey).toBe(storageKey);
  });
});

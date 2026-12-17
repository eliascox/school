import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  getPendingCloudDomains,
  enqueuePendingCloudDomain,
  clearPendingCloudDomain,
  clearAllPendingCloudDomains,
  flushPendingCloudDomains,
} from '../src/lib/cloudOfflineRetryQueue';
import {
  DESIGNATED_FIREBASE_ADMIN_UID,
  resolveFirebaseIdentity,
  toAuthenticatedCloudSessionMeta,
} from '../src/lib/firebaseAuthCore';

function createMemStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
  };
}

describe('Always-Synced Cloud Operations — Offline Retry Queue, 4-Role Session Parity & Write Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('queues, deduplicates, flushes, and retains failed offline cloud domains accurately', async () => {
    const store = createMemStorage();
    expect(getPendingCloudDomains(store)).toEqual([]);

    enqueuePendingCloudDomain('finance', store);
    enqueuePendingCloudDomain('finance', store);
    enqueuePendingCloudDomain('routine', store);
    enqueuePendingCloudDomain('homework', store);
    expect(getPendingCloudDomains(store)).toEqual(['finance', 'routine', 'homework']);

    const res = await flushPendingCloudDomains(
      {
        finance: vi.fn().mockResolvedValue(undefined),
        routine: vi.fn().mockRejectedValue(new Error('offline')),
        homework: vi.fn().mockResolvedValue(undefined),
      },
      store
    );

    expect(res.flushed).toEqual(['finance', 'homework']);
    expect(res.failed).toEqual(['routine']);
    expect(getPendingCloudDomains(store)).toEqual(['routine']);

    clearPendingCloudDomain('routine', store);
    expect(getPendingCloudDomains(store)).toEqual([]);

    enqueuePendingCloudDomain('students', store);
    clearAllPendingCloudDomains(store);
    expect(getPendingCloudDomains(store)).toEqual([]);
  });

  it('resolves all 4 roles cleanly in firebaseAuthCore including designated Super Admin & Accounts/Teacher sessions', () => {
    const rootIdentity = resolveFirebaseIdentity(
      { uid: DESIGNATED_FIREBASE_ADMIN_UID, email: 'admin@school.edu.bd', emailVerified: true, isAnonymous: false },
      {}
    );
    expect(rootIdentity?.isSuperAdmin).toBe(true);
    expect(rootIdentity?.isAdmin).toBe(true);
    expect(toAuthenticatedCloudSessionMeta(rootIdentity)?.isSuperAdmin).toBe(true);

    const accountsIdentity = resolveFirebaseIdentity(
      { uid: 'staff_acc_1', email: null, emailVerified: false, isAnonymous: false },
      { role: 'accounts', accountId: 'ACC-01', email_verified: true }
    );
    expect(accountsIdentity?.role).toBe('accounts');
    expect(accountsIdentity?.isAccounts).toBe(true);
    expect(toAuthenticatedCloudSessionMeta(accountsIdentity)).toMatchObject({
      uid: 'staff_acc_1',
      role: 'accounts',
      isAccounts: true,
      accountId: 'ACC-01',
    });

    const teacherIdentity = resolveFirebaseIdentity(
      { uid: 'teacher_t1', email: null, emailVerified: false, isAnonymous: false },
      { role: 'teacher', teacherId: 'TCH-01' }
    );
    expect(teacherIdentity?.role).toBe('teacher');
    expect(teacherIdentity?.isTeacher).toBe(true);
    expect(toAuthenticatedCloudSessionMeta(teacherIdentity)).toMatchObject({
      uid: 'teacher_t1',
      role: 'teacher',
      isTeacher: true,
      teacherId: 'TCH-01',
    });
  });

  it('guarantees static invariants across firebase.ts, studentService.ts, teacherAuthService.ts, and CRUD services', () => {
    const srcRoot = path.join(process.cwd(), 'src');

    const firebaseTs = fs.readFileSync(path.join(srcRoot, 'lib', 'firebase.ts'), 'utf8');
    expect(firebaseTs).toContain('isSupabaseConfigured');
    expect(firebaseTs).toContain('getActiveSupabaseAccessToken');

    const supabaseClientTs = fs.readFileSync(path.join(srcRoot, 'lib', 'supabaseClient.ts'), 'utf8');
    expect(supabaseClientTs).toContain('createClient');
    expect(supabaseClientTs).toContain('persistSession: isBrowser');

    // Verify studentService.updateStudent no longer overwrites cloud with pre-edit all[index]
    const studentSvc = fs.readFileSync(path.join(srcRoot, 'services', 'studentService.ts'), 'utf8');
    const updateIdx = studentSvc.indexOf('updateStudent: (student: Student)');
    const savePhotoIdx = studentSvc.indexOf('saveStudentPhoto:');
    const updateBody = studentSvc.slice(updateIdx, savePhotoIdx);
    expect(updateBody).toContain('firebaseSyncService.syncStudent(syncedStudent)');
    expect(updateBody).not.toContain('const updatedTarget = all[index]');
    expect(studentSvc).toContain('rawAny.fatherOccupation');

    // Verify teacherAuthService sends `identifier`, supports staff email before Firebase fallback, and hydrates teachers
    const authSvc = fs.readFileSync(path.join(srcRoot, 'services', 'teacherAuthService.ts'), 'utf8');
    expect(authSvc).toContain('identifier: cleanInput, phone: cleanInput');
    expect(authSvc).not.toContain("if (cloudSignedIn && user.role !== 'teacher')");

    // Verify DashboardLayout & MobileApp use 4-role subscribeCloudSession
    const dashLayout = fs.readFileSync(path.join(srcRoot, 'app', 'dashboard', 'layout.tsx'), 'utf8');
    expect(dashLayout).toContain('subscribeCloudSession');

    const mobilePage = fs.readFileSync(path.join(srcRoot, 'app', 'mobile-app', 'page.tsx'), 'utf8');
    expect(mobilePage).toContain('subscribeCloudSession');

    // Verify CRUD services now trigger instant cloud sync & delete propagation
    const crudChecks: Array<[string, string]> = [
      ['services/financeService.ts', 'scheduleFinanceCloudSync'],
      ['services/financeService.ts', 'deleteFinanceDocFromCloud'],
      ['services/ledgerService.ts', 'deleteFinanceDocFromCloud'],
      ['services/paymentGatewayService.ts', 'syncPaymentTransactionToCloud'],
      ['services/routineService.ts', 'scheduleRoutineCloudSync'],
      ['services/routineService.ts', 'deleteRoutineDocFromCloud'],
      ['services/curriculumService.ts', 'syncCurriculumToCloud'],
      ['services/teacherRBACService.ts', 'deleteTeacherFromCloud'],
      ['services/teacherRBACService.ts', 'syncRbacAssignmentsToCloud'],
      ['services/resultService.ts', 'syncMarksKeysToCloud'],
      ['services/leaveService.ts', 'deleteLeaveFromCloud'],
      ['services/examSeatPlanService.ts', 'syncExamSeatPlansToCloud'],
      ['services/homeworkService.ts', 'syncHomeworkToCloud'],
      ['services/homeworkService.ts', 'deleteHomeworkFromCloud'],
      ['services/libraryService.ts', 'syncLibraryBookToCloud'],
      ['services/libraryService.ts', 'deleteLibraryBookFromCloud'],
      ['services/alumniService.ts', 'syncAlumniToCloud'],
      ['services/alumniService.ts', 'deleteAlumniFromCloud'],
      ['app/dashboard/academic/classes/ClassesClient.tsx', 'deleteClassFromCloud'],
      ['app/dashboard/academic/session/page.tsx', 'syncCurriculumToCloud'],
    ];

    for (const [relPath, expectedToken] of crudChecks) {
      const content = fs.readFileSync(path.join(srcRoot, relPath), 'utf8');
      expect(content, `${relPath} must contain ${expectedToken}`).toContain(expectedToken);
    }

    // Verify firestore.rules includes all 4-role RBAC & workspace_config expansions
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), '..', '..', 'firestore.rules'), 'utf8');
    expect(rulesSrc).toContain('match /workspace_config/{docId}');
    expect(rulesSrc).toContain("isTeacher() && docId == 'omr_store'");
    expect(rulesSrc).toContain('isAdmin() || isAccounts()');
  });
});

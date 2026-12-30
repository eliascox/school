import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store: Record<string, string> = {};
const sessionStore: Record<string, string> = {};

const createMockStorage = (backing: Record<string, string>) => ({
  getItem: (k: string) => backing[k] ?? null,
  setItem: (k: string, v: string) => {
    backing[k] = String(v);
  },
  removeItem: (k: string) => {
    delete backing[k];
  },
  clear: () => {
    for (const k of Object.keys(backing)) delete backing[k];
  },
  get length() {
    return Object.keys(backing).length;
  },
  key: (i: number) => Object.keys(backing)[i] ?? null,
});

const mockLocalStorage = createMockStorage(store);
const mockSessionStorage = createMockStorage(sessionStore);

if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = mockLocalStorage;
}
if (typeof (globalThis as any).sessionStorage === 'undefined') {
  (globalThis as any).sessionStorage = mockSessionStorage;
}
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = {
    localStorage: mockLocalStorage,
    sessionStorage: mockSessionStorage,
    dispatchEvent: () => true,
  };
}
if (typeof (globalThis as any).Event === 'undefined') {
  (globalThis as any).Event = class MockEvent {
    type: string;
    constructor(type: string) {
      this.type = type;
    }
  };
}

import { teacherRBACService } from '@/services/teacherRBACService';
import {
  isCloudIdentityCompatibleWithSession,
  teacherAuthService,
} from '@/services/teacherAuthService';
import {
  mergeBootstrapTeachersByRole,
  supabaseSyncService,
} from '@/services/supabaseSyncService';
import {
  clearTeacherModalDraft,
  readTeacherModalDraft,
  writeTeacherModalDraft,
} from '@/components/teacher/teacherUtils';

describe('Bug 1 — Subject Distribution & Religion Bulk Assignment Speed/Atomicity', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('generates collision-free SubjectAssignment IDs even when assigned within the exact same millisecond', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1798615000123);

    for (const cls of ['6th', '7th', '8th', '9th', '10th']) {
      const res = teacherRBACService.assignSubject('TCH-101', cls, 'ইসলাম ও নৈতিক শিক্ষা', 2026);
      expect(res.success).toBe(true);
    }

    const list = teacherRBACService.getSubjectAssignments();
    expect(list).toHaveLength(5);
    const uniqueIds = new Set(list.map((a) => a.id));
    expect(uniqueIds.size).toBe(5);
  });

  it('atomically bulk-assigns a religion/general subject across all 5 classes in 1 storage write while replacing old teachers', () => {
    teacherRBACService.assignSubject('TCH-OLD-1', '6th', 'হিন্দুধর্ম ও নৈতিক শিক্ষা', 2026);
    teacherRBACService.assignSubject('TCH-OLD-2', '9th', 'হিন্দুধর্ম ও নৈতিক শিক্ষা', 2026);
    teacherRBACService.assignSubject('TCH-MATH', '8th', 'সাধারণ গণিত', 2026);

    const setItemSpy = vi.spyOn(localStorage, 'setItem');
    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');

    const res = teacherRBACService.assignSubjectsBulk({
      teacherId: 'TCH-HINDU-NEW',
      classIds: ['6th', '7th', '8th', '9th', '10th'],
      subjectId: 'হিন্দুধর্ম ও নৈতিক শিক্ষা',
      matchKeywords: ['হিন্দু'],
      academicYear: 2026,
      replaceExistingForSubject: true,
    });

    expect(res.success).toBe(true);
    expect(res.assignedCount).toBe(5);

    const assignmentWrites = setItemSpy.mock.calls.filter(
      ([key]) => key === 'sms_rbac_subject_assignments'
    );
    expect(assignmentWrites).toHaveLength(1);
    expect(dispatchSpy.mock.calls.length).toBeLessThanOrEqual(1);

    const all = teacherRBACService.getSubjectAssignments();
    const hindu = all.filter((a) => a.subjectId.includes('হিন্দু'));
    expect(hindu).toHaveLength(5);
    expect(hindu.every((a) => a.teacherId === 'TCH-HINDU-NEW')).toBe(true);
    expect(new Set(hindu.map((a) => a.id)).size).toBe(5);

    // Unrelated subject assignment remains untouched
    expect(all.some((a) => a.teacherId === 'TCH-MATH' && a.subjectId === 'সাধারণ গণিত')).toBe(true);
  });

  it('normalizes legacy uppercase or missing teacher status so active teachers never vanish from religion dropdowns', () => {
    localStorage.setItem(
      'sms_rbac_teachers',
      JSON.stringify([
        {
          id: 'TCH-UPPER',
          name: 'সঞ্জয় কুমার দে',
          phone: '01711000111',
          designation: 'সহকারী শিক্ষক (হিন্দুধর্ম)',
          status: 'Active',
        },
        {
          id: 'TCH-MISSING-STATUS',
          name: 'মাওলানা আব্দুল করিম',
          phone: '01811000222',
          designation: 'সহকারী শিক্ষক (ইসলাম শিক্ষা)',
        },
        {
          id: 'TCH-INACTIVE',
          name: 'অবসরপ্রাপ্ত শিক্ষক',
          phone: '01911000333',
          designation: 'সহকারী শিক্ষক',
          status: 'Inactive',
        },
      ])
    );

    const teachers = teacherRBACService.getTeachers();
    expect(teachers.find((t) => t.id === 'TCH-UPPER')?.status).toBe('active');
    expect(teachers.find((t) => t.id === 'TCH-MISSING-STATUS')?.status).toBe('active');
    expect(teachers.find((t) => t.id === 'TCH-INACTIVE')?.status).toBe('inactive');
  });
});

describe('Bug 2 — Add/Edit Teacher & Signature Modal Auto-Close Prevention & Cloud Preservation', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('preserves signatureUrl, indexNo, bloodGroup, dob, and mustChangePassword in teacherAuthService.getAllTeachers()', async () => {
    const created = await teacherRBACService.createTeacher({
      name: 'নাসরিন সুলতানা',
      phone: '01712345678',
      designation: 'সিনিয়র শিক্ষক',
      dob: '1987-06-15',
      status: 'active',
      staffCategory: 'teacher',
      passwordHash: 'SecurePass1',
      qualification: 'এম.এসসি',
      indexNo: 'N889900',
      bloodGroup: 'B+',
      signatureUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    });

    expect(created.success).toBe(true);
    const allFromAuth = teacherAuthService.getAllTeachers();
    const match = allFromAuth.find((t) => t.id === created.teacher!.id) as Record<string, any>;
    expect(match).toBeDefined();
    expect(match.signatureUrl).toContain('data:image/png;base64,');
    expect(match.indexNo).toBe('N889900');
    expect(match.bloodGroup).toBe('B+');
    expect(match.dob).toBe('1987-06-15');
    expect(match.mustChangePassword).toBe(true);
  });

  it('persists and restores open Add/Edit Teacher modal draft across file-picker page reloads via sessionStorage', () => {
    writeTeacherModalDraft({
      mode: 'add',
      addForm: {
        name: 'মোঃ সাইফুল ইসলাম',
        phone: '01819001122',
        designation: 'সহকারী শিক্ষক (গণিত)',
        signatureUrl: 'data:image/png;base64,TESTSIG',
      },
    });

    const restored = readTeacherModalDraft();
    expect(restored?.mode).toBe('add');
    expect(restored?.addForm?.name).toBe('মোঃ সাইফুল ইসলাম');
    expect(restored?.addForm?.signatureUrl).toBe('data:image/png;base64,TESTSIG');

    clearTeacherModalDraft();
    expect(readTeacherModalDraft()).toBeNull();
  });

  it('prevents accidental backdrop click-to-close on AddTeacherModal and EditTeacherModal and auto-commits canvas signatures', () => {
    const modalsSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/teacher/TeacherModals.tsx'),
      'utf8'
    );
    const sigSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/teacher/TeacherSignatureField.tsx'),
      'utf8'
    );

    // AddTeacherModal & EditTeacherModal outer backdrop <div ... fixed inset-0 ...> must not wire onClick={onClose}
    const addModalSection = modalsSrc.split('export function AddTeacherModal')[1]?.split('export function ResetPasswordModal')[0] || '';
    const editModalSection = modalsSrc.split('export function EditTeacherModal')[1]?.split('export function ViewTeacherModal')[0] || '';
    expect(addModalSection).toMatch(/<div[^>]*fixed inset-0[^>]*>/);
    expect(editModalSection).toMatch(/<div[^>]*fixed inset-0[^>]*>/);
    expect(addModalSection).not.toMatch(/<div[^>]*fixed inset-0[^>]*onClick=\{onClose\}/);
    expect(editModalSection).not.toMatch(/<div[^>]*fixed inset-0[^>]*onClick=\{onClose\}/);

    // Signature field must guard resize by width change and auto-commit strokes
    expect(sigSrc).toContain('lastCanvasWidthRef');
    expect(sigSrc).toContain('autoCommitTimerRef');
  });
});

describe('Bug 3 — Teacher Directory Never Collapses to Only the 1 Active Logged-in Teacher', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('unions sms_rbac_teachers and sms_teachers_list so a 1-teacher login cache never hides the remaining 15+ teachers', () => {
    localStorage.setItem(
      'sms_teachers_list',
      JSON.stringify([
        { id: 'TCH-1', name: 'প্রধান শিক্ষক', phone: '01711000001', designation: 'প্রধান শিক্ষক', status: 'active' },
        { id: 'TCH-2', name: 'সক্রিয় লগইন শিক্ষক', phone: '01711000002', designation: 'সহকারী শিক্ষক', status: 'active' },
        { id: 'TCH-3', name: 'তৃতীয় শিক্ষক', phone: '01711000003', designation: 'সহকারী শিক্ষক', status: 'active' },
        { id: 'STF-4', name: 'অফিস সহকারী', phone: '', designation: 'অফিস সহকারী', staffCategory: 'staff', status: 'active' },
      ])
    );

    // Simulate single teacher login having written only [TCH-2] into sms_rbac_teachers
    localStorage.setItem(
      'sms_rbac_teachers',
      JSON.stringify([
        {
          id: 'TCH-2',
          name: 'সক্রিয় লগইন শিক্ষক',
          phone: '01711000002',
          designation: 'সহকারী শিক্ষক',
          status: 'active',
          signatureUrl: 'data:image/png;base64,SIG2',
          passwordHash: 'pbkdf2:hash2',
        },
      ])
    );

    const all = teacherRBACService.getTeachers();
    expect(all).toHaveLength(4);
    expect(all.map((t) => t.id)).toEqual(expect.arrayContaining(['TCH-1', 'TCH-2', 'TCH-3', 'STF-4']));
    expect(all.find((t) => t.id === 'TCH-2')?.signatureUrl).toBe('data:image/png;base64,SIG2');
  });

  it('merges 1-teacher payload instead of overwriting full directory when bootstrap role is teacher', () => {
    const existingLocal = [
      { id: 'TCH-1', name: 'প্রধান শিক্ষক', phone: '01711000001', status: 'active', passwordHash: 'pbkdf2:h1', signatureUrl: 'sig-1' },
      { id: 'TCH-2', name: 'সহকারী শিক্ষক ২', phone: '01711000002', status: 'active', passwordHash: 'pbkdf2:h2', signatureUrl: 'sig-2' },
      { id: 'TCH-3', name: 'সহকারী শিক্ষক ৩', phone: '01711000003', status: 'active', passwordHash: 'pbkdf2:h3' },
    ];

    const teacherScopedCloud = [
      { id: 'TCH-2', name: 'সহকারী শিক্ষক ২ (আপডেটেড)', phone: '01711000002', status: 'Active' },
    ];

    const mergedForTeacherRole = mergeBootstrapTeachersByRole({
      cloudTeachers: teacherScopedCloud,
      existingLocalTeachers: existingLocal,
      bootstrapRole: 'teacher',
    });

    expect(mergedForTeacherRole).toHaveLength(3);
    const t2 = mergedForTeacherRole.find((t) => t.id === 'TCH-2')!;
    expect(t2.name).toBe('সহকারী শিক্ষক ২ (আপডেটেড)');
    expect(t2.passwordHash).toBe('pbkdf2:h2');
    expect(t2.signatureUrl).toBe('sig-2');
    expect(t2.status).toBe('active');
  });

  it('detects cross-role cloud token mismatch when Admin session has a leftover Teacher cloud identity', () => {
    expect(
      isCloudIdentityCompatibleWithSession(
        { role: 'admin' } as any,
        { role: 'teacher', uid: 'teacher_TCH-2', isAdmin: false, isSuperAdmin: false } as any
      )
    ).toBe(false);

    expect(
      isCloudIdentityCompatibleWithSession(
        { role: 'super_admin' } as any,
        { role: 'teacher', uid: 'teacher_TCH-2', isAdmin: false, isSuperAdmin: false } as any
      )
    ).toBe(false);

    expect(
      isCloudIdentityCompatibleWithSession(
        { role: 'admin' } as any,
        { role: 'admin', uid: 'staff_ADM-1', isAdmin: true, isSuperAdmin: false } as any
      )
    ).toBe(true);

    expect(
      isCloudIdentityCompatibleWithSession(
        { role: 'teacher', teacherId: 'TCH-2' } as any,
        { role: 'teacher', uid: 'teacher_TCH-2', teacherId: 'TCH-2', isAdmin: false, isSuperAdmin: false } as any
      )
    ).toBe(true);

    // Different teacher token left over from another teacher login on shared school PC!
    expect(
      isCloudIdentityCompatibleWithSession(
        { role: 'teacher', teacherId: 'TCH-9' } as any,
        { role: 'teacher', uid: 'teacher_TCH-2', teacherId: 'TCH-2', isAdmin: false, isSuperAdmin: false } as any
      )
    ).toBe(false);
  });

  it('protects local RBAC subject assignments from stale cloud snapshot overwrite while RBAC sync is pending/in-flight', () => {
    localStorage.setItem(
      'sms_rbac_subject_assignments',
      JSON.stringify([
        { id: 'SA-NEW-1', teacherId: 'TCH-1', classId: '6th', subjectId: 'ইসলাম ও নৈতিক শিক্ষা', academicYear: 2026 },
      ])
    );

    supabaseSyncService.markRbacAssignmentsPendingSync();
    (supabaseSyncService as any).applyWorkspaceConfigSnapshot('rbac_assignments', {
      subjectAssignments: [],
      classTeachers: [],
    });

    const preserved = teacherRBACService.getSubjectAssignments();
    expect(preserved).toHaveLength(1);
    expect(preserved[0].id).toBe('SA-NEW-1');
  });
});

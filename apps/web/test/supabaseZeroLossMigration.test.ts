import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockVerifyToken = vi.fn();
const mockIsSupabaseConfigured = vi.fn(() => true);
const mockCommitBatchAdmin = vi.fn();
const mockOffloadPayload = vi.fn();
const mockSetDocumentAdmin = vi.fn();
const mockExportFirestoreRest = vi.fn();

vi.mock('@/lib/webApiSecurity', () => ({
  buildCorsHeaders: () => ({ 'Access-Control-Allow-Origin': '*' }),
  verifyFirebaseTokenViaRest: (...args: unknown[]) => mockVerifyToken(...args),
}));

vi.mock('@/lib/firebaseServerAdmin', () => ({
  exportFirestoreCollectionsFromFirebaseRestAdmin: (...args: unknown[]) =>
    mockExportFirestoreRest(...args),
}));

vi.mock('@/lib/supabaseServerAdmin', () => ({
  isSupabaseAdminConfigured: () => mockIsSupabaseConfigured(),
  commitBatchAdmin: (...args: unknown[]) => mockCommitBatchAdmin(...args),
  offloadPayloadAssetsToStorageAdmin: (...args: unknown[]) => mockOffloadPayload(...args),
  setDocumentAdmin: (...args: unknown[]) => mockSetDocumentAdmin(...args),
}));

describe('Phase 6: Zero-Data-Loss Backup & Supabase Migration Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsSupabaseConfigured.mockReturnValue(true);
    mockOffloadPayload.mockImplementation(async (_col: string, _docId: string, payload: Record<string, unknown>) => {
      let uploadedCount = 0;
      const next = { ...payload };
      for (const k of ['schoolLogo', 'principalSignature', 'signature', 'photo'] as const) {
        if (typeof next[k] === 'string' && String(next[k]).startsWith('data:') && String(next[k]).length >= 32 * 1024) {
          next[k] = `https://jwwtfpshjngmdlhyfbyd.supabase.co/storage/v1/object/public/school-assets/${k}.png`;
          uploadedCount++;
        }
      }
      return { payload: next, uploadedCount };
    });
    mockCommitBatchAdmin.mockImplementation(async (ops: Array<{ collection: string }>) => ({
      ok: true,
      committed: ops.length,
    }));
    mockSetDocumentAdmin.mockResolvedValue(true);
  });

  it('normalizes browser JSON backup with zero loss across students, teacher signatures, Bengali mark keys & exam setups', async () => {
    const { buildMigrationBatchFromBackupPayload } = await import(
      '../src/lib/apiHandlers/workspaceMigrateHandler'
    );

    const largeLogo = `data:image/png;base64,${'A'.repeat(40 * 1024)}`;
    const largeTeacherSig = `data:image/png;base64,${'B'.repeat(36 * 1024)}`;
    const bengaliMarkKey =
      'sms_marks_' + encodeURIComponent('বার্ষিক পরীক্ষা ২০২৬_নবম শ্রেণি_বিজ্ঞান');

    const backupPayload = {
      exportDate: '2026-12-17T10:00:00.000Z',
      schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
      data: {
        sms_school_settings: {
          schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
          eiin: '106184',
          schoolLogo: largeLogo,
          showOnlineMarksheet: false,
        },
        sms_students: [
          {
            id: 'STU-101',
            name: 'Tanisha Sultana',
            roll: '01',
            className: 'Class Eight (8th)',
            section: 'A',
            religion: 'Islam',
          },
          {
            id: 'STU-102',
            name: 'Anik Barua',
            roll: '02',
            className: 'Class Nine (9th)',
            section: 'Science',
            religion: 'Hindu',
          },
        ],
        sms_rbac_teachers: [
          {
            id: 'TCH-01',
            name: 'Didarul Kabir',
            designation: 'প্রধান শিক্ষক',
            signature: largeTeacherSig,
          },
        ],
        sms_classes: [
          { id: 'CLS-8-A', className: 'Class Eight (8th)', section: 'A' },
        ],
        sms_notices: [
          { id: 'NOT-1', title: 'ফলাফল প্রকাশ', publishedAt: '2026-12-16' },
        ],
        sms_exam_setup: [
          {
            id: 'EX-2026',
            name: 'Annual Examination 2026',
            isPublished: true,
            publishMaxFailCount: 2,
          },
        ],
        [bengaliMarkKey]: {
          'STU-102': {
            'বাংলা ১ম পত্র': { cq: 45, mcq: 16 },
          },
        },
      },
    };

    const plan = buildMigrationBatchFromBackupPayload(backupPayload);

    expect(plan.sourceCounts.settings).toBe(1);
    expect(plan.sourceCounts.students).toBe(2);
    expect(plan.sourceCounts.teachers).toBe(1);
    expect(plan.sourceCounts.classes).toBe(1);
    expect(plan.sourceCounts.notices).toBe(1);
    expect(plan.sourceCounts.exam_setup).toBe(1);
    expect(plan.sourceCounts.exam_marks).toBe(1);

    const markOp = plan.ops.find((op) => op.collection === 'exam_marks');
    expect(markOp?.docId).toBe(bengaliMarkKey);
    expect((markOp?.fields as Record<string, unknown>)['STU-102']).toEqual({
      'বাংলা ১ম পত্র': { cq: 45, mcq: 16 },
    });

    const examSetupOp = plan.ops.find(
      (op) => op.collection === 'academic_data' && op.docId === 'exam_setup'
    );
    expect(examSetupOp?.fields.exams).toHaveLength(1);

    // Verify deterministic idempotency across consecutive runs
    const planAgain = buildMigrationBatchFromBackupPayload(backupPayload);
    expect(planAgain.ops.map((o) => `${o.collection}:${o.docId}`)).toEqual(
      plan.ops.map((o) => `${o.collection}:${o.docId}`)
    );
  });

  it('enforces Super Admin-only RBAC on POST /api/workspace/migrate (denies unauthenticated, teacher, accounts, regular admin)', async () => {
    const { POST } = await import('../src/app/api/workspace/[action]/route');
    const ctx = { params: Promise.resolve({ action: 'migrate' }) };

    const validBody = JSON.stringify({
      data: {
        sms_students: [{ id: 'STU-1', name: 'Test', roll: '1', className: '6th' }],
      },
    });

    // 1. Unauthenticated
    mockVerifyToken.mockResolvedValueOnce({ valid: false, error: 'Missing Bearer token' });
    const res401 = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validBody,
      }),
      ctx
    );
    expect(res401.status).toBe(401);

    // 2. Teacher -> 403
    mockVerifyToken.mockResolvedValueOnce({
      valid: true,
      uid: 'tch-1',
      role: 'teacher',
      isTeacher: true,
      isAdmin: false,
      isSuperAdmin: false,
      isStaff: true,
    });
    const resTeacher = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: validBody,
      }),
      ctx
    );
    expect(resTeacher.status).toBe(403);

    // 3. Regular staff Admin (not Super Admin) -> 403
    mockVerifyToken.mockResolvedValueOnce({
      valid: true,
      uid: 'adm-1',
      role: 'admin',
      isAdmin: true,
      isSuperAdmin: false,
      isStaff: true,
    });
    const resAdmin = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: validBody,
      }),
      ctx
    );
    expect(resAdmin.status).toBe(403);
    expect(mockCommitBatchAdmin).not.toHaveBeenCalled();
  });

  it('offloads 32KB+ Base64 logos/signatures to school-assets Storage, commits batch, and returns source == target report for Super Admin', async () => {
    const { POST } = await import('../src/app/api/workspace/[action]/route');
    const ctx = { params: Promise.resolve({ action: 'migrate' }) };

    const largeLogo = `data:image/png;base64,${'C'.repeat(42 * 1024)}`;
    const largeTeacherSig = `data:image/png;base64,${'D'.repeat(38 * 1024)}`;

    mockVerifyToken.mockResolvedValueOnce({
      valid: true,
      uid: 'super-admin-uid',
      role: 'super_admin',
      isAdmin: true,
      isSuperAdmin: true,
      isStaff: true,
    });

    const res = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer super.tok' },
        body: JSON.stringify({
          sourceLabel: 'browser_backup_json',
          data: {
            sms_school_settings: {
              schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
              schoolLogo: largeLogo,
            },
            sms_students: [
              { id: 'STU-10', name: 'Student Ten', roll: '10', className: 'Class Eight (8th)' },
              { id: 'STU-11', name: 'Student Eleven', roll: '11', className: 'Class Eight (8th)' },
            ],
            sms_rbac_teachers: [
              { id: 'TCH-5', name: 'Teacher Five', signature: largeTeacherSig },
            ],
          },
        }),
      }),
      ctx
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      success: boolean;
      offloadedAssetsCount: number;
      totalSourceRecords: number;
      totalMigratedRecords: number;
      sourceCounts: Record<string, number>;
      migratedCounts: Record<string, number>;
      verifiedZeroLoss: boolean;
    };

    expect(json.success).toBe(true);
    expect(json.offloadedAssetsCount).toBe(2);
    expect(json.sourceCounts.students).toBe(2);
    expect(json.migratedCounts.students).toBe(2);
    expect(json.sourceCounts.teachers).toBe(1);
    expect(json.migratedCounts.teachers).toBe(1);
    expect(json.totalMigratedRecords).toBe(json.totalSourceRecords);
    expect(json.verifiedZeroLoss).toBe(true);
    expect(mockOffloadPayload).toHaveBeenCalledTimes(4);
    expect(mockCommitBatchAdmin).toHaveBeenCalledTimes(1);

    const committedOps = mockCommitBatchAdmin.mock.calls[0][0] as Array<{
      collection: string;
      docId: string;
      fields: Record<string, unknown>;
    }>;
    const settingsWrite = committedOps.find((o) => o.collection === 'settings');
    expect(String(settingsWrite?.fields.schoolLogo)).toContain('school-assets');
    const teacherWrite = committedOps.find((o) => o.collection === 'teachers');
    expect(String(teacherWrite?.fields.signature)).toContain('school-assets');
  });

  it('supports Super Admin 1-click Firestore server sync mode and handles 429 quota cleanly', async () => {
    const { POST } = await import('../src/app/api/workspace/[action]/route');
    const ctx = { params: Promise.resolve({ action: 'migrate' }) };

    mockVerifyToken.mockResolvedValue({
      valid: true,
      uid: 'super-admin-uid',
      role: 'super_admin',
      isAdmin: true,
      isSuperAdmin: true,
      isStaff: true,
    });

    mockExportFirestoreRest.mockResolvedValueOnce({
      ok: false,
      quotaExceeded: true,
      collections: {},
      error: 'Firestore daily quota exceeded',
    });

    const quotaRes = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer super.tok' },
        body: JSON.stringify({ source: 'firestore_server_sync' }),
      }),
      ctx
    );
    expect(quotaRes.status).toBe(429);

    mockExportFirestoreRest.mockResolvedValueOnce({
      ok: true,
      collections: {
        students: [
          { id: 'STU-901', name: 'Amina', roll: '1', className: 'Class Six (6th)' },
        ],
        academic_data: [{ id: 'exam_setup', exams: [{ id: 'EX-1', name: 'Annual 2026' }] }],
      },
    });

    const okRes = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer super.tok' },
        body: JSON.stringify({ source: 'firestore_server_sync' }),
      }),
      ctx
    );
    expect(okRes.status).toBe(200);
    const json = (await okRes.json()) as {
      success: boolean;
      sourceLabel: string;
      sourceCounts: Record<string, number>;
      verifiedZeroLoss: boolean;
    };
    expect(json.success).toBe(true);
    expect(json.sourceLabel).toBe('firestore_server_sync');
    expect(json.sourceCounts.students).toBe(1);
    expect(json.verifiedZeroLoss).toBe(true);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockGetDocAdmin = vi.fn();
const mockListColAdmin = vi.fn();
const mockSetDocAdmin = vi.fn();
const mockPatchDocAdmin = vi.fn();
const mockDeleteDocAdmin = vi.fn();
const mockCommitBatchAdmin = vi.fn();
const mockIsSaConfigured = vi.fn(() => true);
const mockVerifyToken = vi.fn();

vi.mock('../src/lib/firebaseServerAdmin', () => ({
  getFirestoreDocumentAdmin: (...args: any[]) => mockGetDocAdmin(...args),
  listFirestoreCollectionAdmin: (...args: any[]) => mockListColAdmin(...args),
  setFirestoreDocumentAdmin: (...args: any[]) => mockSetDocAdmin(...args),
  patchFirestoreDocumentAdmin: (...args: any[]) => mockPatchDocAdmin(...args),
  deleteFirestoreDocumentAdmin: (...args: any[]) => mockDeleteDocAdmin(...args),
  commitFirestoreBatchAdmin: (...args: any[]) => mockCommitBatchAdmin(...args),
  isServiceAccountConfigured: () => mockIsSaConfigured(),
}));

vi.mock('../src/lib/webApiSecurity', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    verifyFirebaseTokenViaRest: (...args: any[]) => mockVerifyToken(...args),
  };
});

describe('Server-First Live Data APIs (/api/public/school-data, /api/workspace/bootstrap, /api/workspace/mutate)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsSaConfigured.mockReturnValue(true);
  });

  it('GET /api/public/school-data returns live class-wise student counts, PII-free teacher directory, clean settings, and notices', async () => {
    const { GET } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'school-data' }) };

    mockGetDocAdmin.mockImplementation(async (col: string, docId: string) => {
      if (col === 'settings' && docId === 'general') {
        return { schoolName: 'বরইতলী উচ্চ বিদ্যালয়', eiin: '106184', test: 'rogue_key' };
      }
      if (col === 'landing_page' && docId === 'published') {
        return { hero: { title: 'বরইতলী উচ্চ বিদ্যালয়' }, stats: { totalStudentsOverride: 565 }, academic: {} };
      }
      return null;
    });

    mockListColAdmin.mockImplementation(async (col: string) => {
      if (col === 'students') {
        return [
          { id: 's1', name: 'রহিম', grade: '6th', gender: 'পুরুষ', mobile: '01711000001', fatherNid: '123456' },
          { id: 's2', name: 'করিম', grade: '6th', gender: 'পুরুষ', mobile: '01711000002' },
          { id: 's3', name: 'সালমা', grade: '9th', gender: 'ছাত্রী', mobile: '01711000003' },
        ];
      }
      if (col === 'teachers') {
        return [
          {
            id: 't1',
            name: 'জনাব রফিকুল ইসলাম',
            designation: 'প্রধান শিক্ষক',
            subject: 'গণিত',
            status: 'active',
            passwordHash: 'pbkdf2:SECRET_HASH',
            nid: '1980123456789',
            salary: 45000,
          },
          { id: 't2', name: 'Inactive Teacher', status: 'inactive' },
        ];
      }
      if (col === 'notices') {
        return [{ id: 'n1', title: 'ভর্তি বিজ্ঞপ্তি ২০২৬', isPinned: true, publishedAt: '2026-12-01' }];
      }
      if (col === 'classes') {
        return [
          { id: 'cls-6', gradeNumber: 6, code: '6th', nameBn: '৬ষ্ঠ শ্রেণি', totalStudents: 0 },
          { id: 'cls-9', gradeNumber: 9, code: '9th', nameBn: '৯ম শ্রেণি', totalStudents: 0 },
        ];
      }
      return [];
    });

    const res = await GET(new NextRequest('https://baraitalihs.vercel.app/api/public/school-data'), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.totalStudents).toBe(3);
    expect(body.totalTeachers).toBe(1);
    expect(body.settings.test).toBeUndefined();
    expect(body.teachers[0].name).toBe('জনাব রফিকুল ইসলাম');
    expect(body.teachers[0].passwordHash).toBeUndefined();
    expect(body.teachers[0].nid).toBeUndefined();
    expect(body.teachers[0].salary).toBeUndefined();
    expect(body.landingConfig.stats.totalStudentsOverride).toBe(3);
    expect(body.landingConfig.stats.statsSource).toBe('live');
    expect(body.classes.find((c: any) => c.id === 'cls-6').totalStudents).toBe(2);
    expect(body.classes.find((c: any) => c.id === 'cls-9').totalStudents).toBe(1);
    expect(body.notices).toHaveLength(1);
  });

  it('GET /api/workspace/bootstrap enforces 401 without token and scopes collections by role (Accounts & Teacher)', async () => {
    const { GET } = await import('../src/app/api/workspace/[action]/route');
    const ctx = { params: Promise.resolve({ action: 'bootstrap' }) };

    // 1. Unauthenticated blocked
    mockVerifyToken.mockResolvedValueOnce({ valid: false, isStaff: false, error: 'Missing Bearer token' });
    const unauth = await GET(new NextRequest('https://baraitalihs.vercel.app/api/workspace/bootstrap'), ctx);
    expect(unauth.status).toBe(401);

    // 2. Accounts role gets finance + teachers (WITHOUT passwordHash) + students, NOT certificates
    mockVerifyToken.mockResolvedValueOnce({
      valid: true,
      uid: 'staff_acc_1',
      role: 'accounts',
      isAdmin: false,
      isSuperAdmin: false,
      isAccounts: true,
      isStaff: true,
    });
    mockGetDocAdmin.mockResolvedValue({ schoolName: 'বরইতলী উচ্চ বিদ্যালয়' });
    mockListColAdmin.mockImplementation(async (col: string) => {
      if (col === 'teachers') return [{ id: 't1', name: 'Teacher A', passwordHash: 'pbkdf2:SECRET' }];
      if (col === 'fee_invoices') return [{ id: 'inv-1', amount: 500 }];
      if (col === 'certificates') return [{ id: 'cert-1' }];
      return [];
    });

    const accRes = await GET(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/bootstrap', {
        headers: { Authorization: 'Bearer valid.accounts.token' },
      }),
      ctx
    );
    expect(accRes.status).toBe(200);
    const accData = await accRes.json();
    expect(accData.data.feeInvoices).toHaveLength(1);
    expect(accData.data.teachers[0].passwordHash).toBeUndefined();
    expect(accData.data.certificates).toEqual([]);

    // 3. Teacher role sees ONLY their own teacher_leaves
    mockVerifyToken.mockResolvedValueOnce({
      valid: true,
      uid: 'teacher_TCH-10',
      role: 'teacher',
      isAdmin: false,
      isSuperAdmin: false,
      isAccounts: false,
      isStaff: true,
    });
    mockListColAdmin.mockImplementation(async (col: string) => {
      if (col === 'teacher_leaves') {
        return [
          { id: 'lv-1', teacherId: 'TCH-10', status: 'pending' },
          { id: 'lv-2', teacherId: 'TCH-99', status: 'approved' },
        ];
      }
      return [];
    });
    const tchRes = await GET(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/bootstrap?teacherId=TCH-10', {
        headers: { Authorization: 'Bearer valid.teacher.token' },
      }),
      ctx
    );
    expect(tchRes.status).toBe(200);
    const tchData = await tchRes.json();
    expect(tchData.data.teacherLeaves).toHaveLength(1);
    expect(tchData.data.teacherLeaves[0].id).toBe('lv-1');
  });

  it('POST /api/workspace/mutate enforces strict 4-role write RBAC on server', async () => {
    const { POST } = await import('../src/app/api/workspace/[action]/route');
    const ctx = { params: Promise.resolve({ action: 'mutate' }) };
    mockSetDocAdmin.mockResolvedValue(true);
    mockPatchDocAdmin.mockResolvedValue(true);

    // Teacher blocked from writing settings/general (403)
    mockVerifyToken.mockResolvedValueOnce({
      valid: true,
      uid: 'teacher_t1',
      role: 'teacher',
      isAdmin: false,
      isSuperAdmin: false,
      isAccounts: false,
      isStaff: true,
    });
    const forbiddenRes = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/mutate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid.teacher.token' },
        body: JSON.stringify({ action: 'set', collection: 'settings', docId: 'general', data: { schoolName: 'Hacked' } }),
      }),
      ctx
    );
    expect(forbiddenRes.status).toBe(403);

    // Teacher allowed on academic_data/omr_store (200)
    mockVerifyToken.mockResolvedValueOnce({
      valid: true,
      uid: 'teacher_t1',
      role: 'teacher',
      isAdmin: false,
      isSuperAdmin: false,
      isAccounts: false,
      isStaff: true,
    });
    const omrRes = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/mutate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid.teacher.token' },
        body: JSON.stringify({ action: 'patch', collection: 'academic_data', docId: 'omr_store', data: { sessions: [] } }),
      }),
      ctx
    );
    expect(omrRes.status).toBe(200);

    // Admin allowed to full-set settings/general (purges rogue fields cleanly)
    mockVerifyToken.mockResolvedValueOnce({
      valid: true,
      uid: 'uid-admin-1',
      role: 'super_admin',
      isAdmin: true,
      isSuperAdmin: true,
      isAccounts: false,
      isStaff: true,
    });
    const adminRes = await POST(
      new NextRequest('https://baraitalihs.vercel.app/api/workspace/mutate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid.admin.token' },
        body: JSON.stringify({ action: 'set', collection: 'settings', docId: 'general', data: { schoolName: 'বরইতলী উচ্চ বিদ্যালয়' } }),
      }),
      ctx
    );
    expect(adminRes.status).toBe(200);
    expect(mockSetDocAdmin).toHaveBeenCalledWith(
      'settings',
      'general',
      expect.objectContaining({ schoolName: 'বরইতলী উচ্চ বিদ্যালয়' })
    );
  });

  it('keeps total Next.js API route handlers within Vercel Hobby 12-function deployment limit', () => {
    const apiRoot = path.resolve(process.cwd(), 'src/app/api');
    const routeFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && /^route\.(ts|js|mts|mjs)$/.test(entry.name)) routeFiles.push(full);
      }
    };
    walk(apiRoot);
    expect(routeFiles.length).toBeLessThanOrEqual(12);
    expect(routeFiles.length).toBeGreaterThanOrEqual(8);
  });
});

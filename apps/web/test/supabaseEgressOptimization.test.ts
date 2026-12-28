import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('Supabase Egress Optimization (Watermarks, Conditional Marks & Persistent Snapshot)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns notModified: true with zero collection reads when ifVersion matches server watermark', async () => {
    vi.resetModules();
    const listMock = vi.fn().mockResolvedValue([]);
    const getMock = vi.fn().mockResolvedValue(null);

    vi.doMock('@/lib/webApiSecurity', () => ({
      buildCorsHeaders: () => ({}),
      verifyFirebaseTokenViaRest: vi.fn().mockResolvedValue({
        valid: true,
        isStaff: true,
        isAdmin: true,
        isSuperAdmin: true,
        isAccounts: false,
        role: 'super_admin',
        uid: 'admin-1',
      }),
    }));
    vi.doMock('@/lib/firebaseServerAdmin', () => ({
      isServiceAccountConfigured: () => true,
      getFirestoreDocumentAdmin: getMock,
      listFirestoreCollectionAdmin: listMock,
    }));
    vi.doMock('@/lib/supabaseServerAdmin', () => ({
      isSupabaseAdminConfigured: () => true,
      getWorkspaceWatermarksAdmin: vi.fn().mockResolvedValue({
        workspaceVersion: 'w1:abc123',
        marksVersion: 'm1:def456',
        latestMarksUpdatedAt: '2026-12-28T10:00:00Z',
      }),
    }));

    const { GET } = await import('../src/lib/apiHandlers/workspaceBootstrapHandler');
    const req = {
      headers: { get: () => null },
      nextUrl: {
        searchParams: new URLSearchParams({ ifVersion: 'w1:abc123', marksVersion: 'm1:def456' }),
      },
    } as any;

    const res = await GET(req);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.notModified).toBe(true);
    expect(body.version).toBe('w1:abc123');
    expect(listMock).not.toHaveBeenCalled();
    expect(getMock).not.toHaveBeenCalled();
  });

  it('skips fetching heavy exam_marks when workspace changed but marksVersion is unchanged', async () => {
    vi.resetModules();
    const listMock = vi.fn().mockResolvedValue([]);
    const getMock = vi.fn().mockResolvedValue(null);

    vi.doMock('@/lib/webApiSecurity', () => ({
      buildCorsHeaders: () => ({}),
      verifyFirebaseTokenViaRest: vi.fn().mockResolvedValue({
        valid: true,
        isStaff: true,
        isAdmin: true,
        isSuperAdmin: false,
        isAccounts: false,
        role: 'admin',
        uid: 'admin-1',
      }),
    }));
    vi.doMock('@/lib/firebaseServerAdmin', () => ({
      isServiceAccountConfigured: () => true,
      getFirestoreDocumentAdmin: getMock,
      listFirestoreCollectionAdmin: listMock,
    }));
    vi.doMock('@/lib/supabaseServerAdmin', () => ({
      isSupabaseAdminConfigured: () => true,
      getWorkspaceWatermarksAdmin: vi.fn().mockResolvedValue({
        workspaceVersion: 'w1:new-version',
        marksVersion: 'm1:same-marks',
        latestMarksUpdatedAt: '2026-12-28T10:00:00Z',
      }),
    }));

    const { GET } = await import('../src/lib/apiHandlers/workspaceBootstrapHandler');
    const req = {
      headers: { get: () => null },
      nextUrl: {
        searchParams: new URLSearchParams({
          ifVersion: 'w1:old-version',
          marksVersion: 'm1:same-marks',
        }),
      },
    } as any;

    const res = await GET(req);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.notModified).toBe(false);
    expect(body.examMarksUnchanged).toBe(true);
    expect(body.data.examMarks).toEqual([]);
    const calledCollections = listMock.mock.calls.map((c) => c[0]);
    expect(calledCollections).not.toContain('exam_marks');
  });

  it('reuses persistent best_students_snapshot on publicSchoolData without downloading exam_marks and sets 300s CDN cache', async () => {
    vi.resetModules();
    const listCollectionMock = vi.fn().mockResolvedValue([]);
    const setDocMock = vi.fn().mockResolvedValue(true);

    vi.doMock('@/lib/webApiSecurity', () => ({
      buildCorsHeaders: () => ({}),
    }));
    vi.doMock('@/lib/publicApiGuard', () => ({
      deduplicatePublicLandingAssets: (l: unknown) => l,
      sanitizePublicSchoolSettings: (s: unknown) => s || {},
    }));
    vi.doMock('@/lib/firebaseServerAdmin', () => ({
      isServiceAccountConfigured: () => true,
      getFirestoreDocumentAdmin: vi.fn().mockImplementation(async (col: string, id: string) => {
        if (col === 'academic_data' && id === 'exam_setup') {
          return {
            exams: [{ id: 'ex-1', title: 'Annual 2026', isPublished: true }],
          };
        }
        if (col === 'academic_data' && id === 'best_students_snapshot') {
          return {
            examKey: 'ex-1::Annual 2026',
            marksUpdatedAt: '2026-12-28T09:00:00Z',
            items: [{ id: 'S1', name: 'Top Student', grade: '6th', roll: '1', gpa: '5.00' }],
          };
        }
        return null;
      }),
      listFirestoreCollectionAdmin: vi.fn().mockResolvedValue([]),
      setFirestoreDocumentAdmin: setDocMock,
    }));
    vi.doMock('@/lib/supabaseServerAdmin', () => ({
      isSupabaseAdminConfigured: () => true,
      getPublicStudentCountsAdmin: vi.fn().mockResolvedValue({
        totalStudents: 326,
        countsByGrade: { '6th': 80, '7th': 70, '8th': 66, '9th': 60, '10th': 50 },
        genderCounts: { boys: 160, girls: 166 },
      }),
      getTableLatestUpdatedAtAdmin: vi.fn().mockResolvedValue('2026-12-28T09:00:00Z'),
      listCollectionAdmin: listCollectionMock,
    }));

    const { GET } = await import('../src/lib/apiHandlers/publicSchoolDataHandler');
    const req = { headers: { get: () => null } } as any;
    const res = await GET(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.bestStudents).toHaveLength(1);
    expect(body.bestStudents[0].name).toBe('Top Student');
    expect(listCollectionMock).not.toHaveBeenCalled();
    expect(res.headers.get('cache-control')).toContain('s-maxage=300');
  });
});

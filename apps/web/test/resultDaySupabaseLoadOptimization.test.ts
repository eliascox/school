import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

describe('Result-Day Supabase Load Optimization (CDN GET, Batched Views, Slim Select, Client Cache & Snapshots)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('OPT-02: Batches result_views counter writes until threshold (25) or interval (60s) and requeues safely on failure', async () => {
    const { createResultViewCounterBatcher } = await import('@/lib/resultSnapshotUtils');

    const batcher = createResultViewCounterBatcher({
      flushThreshold: 25,
      flushIntervalMs: 60_000,
    });

    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 24; i++) {
      batcher.record(
        {
          examKey: 'annual_2026',
          isUniqueVisitor: i % 2 === 0,
          isWithheld: i === 5,
        },
        t0 + i * 100,
      );
    }

    expect(batcher.getPendingCount()).toBe(24);
    expect(batcher.shouldFlush(t0 + 10_000)).toBe(false);

    // 25th view hits count threshold immediately
    batcher.record(
      { examKey: 'annual_2026', isUniqueVisitor: true, isWithheld: false },
      t0 + 10_500,
    );
    expect(batcher.shouldFlush(t0 + 10_500)).toBe(true);

    const drained = batcher.takePending();
    expect(drained).toEqual({
      totalViews: 25,
      uniqueVisitors: 13,
      eligibleViews: 24,
      withheldViews: 1,
      'perExam.annual_2026': 25,
    });
    expect(batcher.getPendingCount()).toBe(0);
    expect(batcher.shouldFlush(t0 + 10_500)).toBe(false);

    // Failed flush can be requeued without losing counts
    batcher.requeue(drained, t0 + 10_500);
    expect(batcher.getPendingCount()).toBe(25);
    batcher.takePending();

    // Time-based flush triggers after 60s even with 1 pending view
    batcher.record({ examKey: 'half_yearly_2026', isUniqueVisitor: false, isWithheld: false }, t0 + 20_000);
    expect(batcher.shouldFlush(t0 + 50_000)).toBe(false);
    expect(batcher.shouldFlush(t0 + 80_001)).toBe(true);
  });

  it('OPT-03: Slim student decoding & projection strip base64 photos and private PII while keeping all NCTB fields', async () => {
    const {
      STUDENTS_COHORT_SLIM_SELECT,
      COHORT_STUDENTS_CACHE_TTL_MS,
      EXAM_MARKS_GRADE_CACHE_TTL_MS,
      decodeSlimCohortStudentRow,
    } = await import('@/lib/supabaseServerAdmin');

    expect(COHORT_STUDENTS_CACHE_TTL_MS).toBeGreaterThanOrEqual(10 * 60_000);
    expect(EXAM_MARKS_GRADE_CACHE_TTL_MS).toBeGreaterThanOrEqual(10 * 60_000);
    expect(STUDENTS_COHORT_SLIM_SELECT).not.toContain('*');
    expect(STUDENTS_COHORT_SLIM_SELECT).not.toMatch(/\bphoto\b/i);
    expect(STUDENTS_COHORT_SLIM_SELECT).not.toMatch(/\bmobile\b/i);

    const decoded = decodeSlimCohortStudentRow({
      id: 'ST-601',
      roll_norm: '1',
      grade_key: '6th',
      section_norm: 'A',
      group_key: 'general',
      religion: 'ইসলাম',
      name: 'তানজিম আহমেদ',
      roll: '01',
      grade: '6th',
      fatherName: 'মোঃ রফিকুল ইসলাম',
      motherName: 'সালমা বেগম',
      photo: `data:image/jpeg;base64,${'X'.repeat(5000)}`,
      mobile: '01711223344',
      fatherNid: '1988123456789',
      dob: '2013-04-12',
    });

    expect(decoded.id).toBe('ST-601');
    expect(decoded.name).toBe('তানজিম আহমেদ');
    expect(decoded.roll).toBe('01');
    expect(decoded.grade).toBe('6th');
    expect(decoded.religion).toBe('ইসলাম');
    expect(decoded.fatherName).toBe('মোঃ রফিকুল ইসলাম');
    expect(decoded.photo).toBe('');
    expect(decoded.mobile).toBeUndefined();
    expect(decoded.fatherNid).toBeUndefined();
    expect(decoded.dob).toBeUndefined();
  });

  it('OPT-04: Client sessionStorage cache respects version token & TTL, and GET query URL stays CDN-cache-key clean', async () => {
    const {
      buildClientResultCacheKey,
      buildPublicResultQueryUrl,
      readCachedPublicResult,
      writeCachedPublicResult,
      computeExamPublishVersionToken,
    } = await import('@/lib/resultSnapshotUtils');

    const store = new Map<string, string>();
    const fakeStorage = {
      get length() {
        return store.size;
      },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    const v1 = computeExamPublishVersionToken(
      { id: 'EX-1', title: 'Annual 2026', publishedAt: '2026-12-28T10:00:00Z', showOnlineMarksheet: true },
      '2026-12-28T09:50:00Z',
    );
    const v2 = computeExamPublishVersionToken(
      { id: 'EX-1', title: 'Annual 2026', publishedAt: '2026-12-28T10:00:00Z', showOnlineMarksheet: true },
      '2026-12-28T10:05:00Z',
    );
    expect(v1).not.toBe(v2);

    const url = buildPublicResultQueryUrl('https://baraitalihs.vercel.app/api/public/result/', {
      exam: 'Annual 2026',
      grade: '9th',
      group: 'Science',
      roll: '০১',
      version: v1,
    });
    expect(url).toContain('exam=Annual+2026');
    expect(url).toContain('grade=9th');
    expect(url).toContain('group=Science');
    expect(url).toContain('roll=1');
    expect(url).toContain(`v=${v1}`);
    expect(url).not.toContain('isUniqueVisitor');

    const keyV1 = buildClientResultCacheKey({ exam: 'Annual 2026', grade: '9th', group: 'Science', roll: '1', version: v1 });
    const keyV2 = buildClientResultCacheKey({ exam: 'Annual 2026', grade: '9th', group: 'Science', roll: '1', version: v2 });

    const now = 1_700_000_000_000;
    writeCachedPublicResult(keyV1, { success: true, meritPosition: 1, student: { id: 'ST-1' } }, fakeStorage, now);

    // Same version within TTL -> cache hit
    expect(readCachedPublicResult(keyV1, 10 * 60_000, fakeStorage, now + 60_000)).toEqual({
      success: true,
      meritPosition: 1,
      student: { id: 'ST-1' },
    });

    // Different version -> cache miss (instant invalidation on republish/marks update)
    expect(readCachedPublicResult(keyV2, 10 * 60_000, fakeStorage, now + 60_000)).toBeNull();

    // Expired TTL -> cache miss
    expect(readCachedPublicResult(keyV1, 10 * 60_000, fakeStorage, now + 11 * 60_000)).toBeNull();
  });

  it('OPT-05: Pre-computed cohort snapshot strips PII, hides withheld marks, blocks Missing Script (M), and supports O(1) Bangla/English roll lookup', async () => {
    const {
      buildCohortResultSnapshot,
      lookupStudentFromCohortSnapshot,
      SNAPSHOT_SCHEMA_VERSION,
    } = await import('@/lib/resultSnapshotUtils');

    const snapshot = buildCohortResultSnapshot({
      snapshotVersion: 'ver123456789',
      examId: 'EX-2026',
      examTitle: 'বার্ষিক পরীক্ষা ২০২৬',
      gradeKey: '8th',
      scopeKey: '8th__all',
      groupKey: 'general',
      sectionNorm: 'ALL',
      showOnlineMarksheet: true,
      curriculumSubjects: null,
      entries: [
        {
          student: {
            id: 'ST-1',
            name: 'রহিম উদ্দিন',
            roll: '01',
            grade: '8th',
            section: 'A',
            mobile: '01711000001',
            fatherNid: '1988000011112',
            photo: 'data:image/png;base64,HUGEB64',
          },
          sectionNorm: 'A',
          withheld: false,
          meritPosition: 1,
          meritTier: 'passed',
          totalClassStudents: 2,
          isSpeciallyApproved: false,
          markEntries: {
            'sms_marks_বার্ষিক পরীক্ষা ২০২৬_8th_A_সাধারণ_বাংলা': JSON.stringify([{ id: 'ST-1', roll: '01', total: 88 }]),
          },
          sectionHasMissing: false,
        },
        {
          student: {
            id: 'ST-2',
            name: 'করিম উদ্দিন',
            roll: '02',
            grade: '8th',
            section: 'A',
            mobile: '01711000002',
          },
          sectionNorm: 'A',
          withheld: true,
          meritPosition: null,
          meritTier: 'withheld',
          totalClassStudents: 2,
          isSpeciallyApproved: false,
          markEntries: {
            'sms_marks_বার্ষিক পরীক্ষা ২০২৬_8th_A_সাধারণ_বাংলা': JSON.stringify([{ id: 'ST-2', roll: '02', total: 12 }]),
          },
          sectionHasMissing: false,
        },
      ],
      missingSections: ['B'],
    });

    expect(snapshot.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
    const hit1 = lookupStudentFromCohortSnapshot(snapshot, '০১');
    expect(hit1?.student.id).toBe('ST-1');
    expect(hit1?.student.photo).toBe('');
    expect(hit1?.student.mobile).toBeUndefined();
    expect(hit1?.student.fatherNid).toBeUndefined();
    expect(hit1?.meritPosition).toBe(1);
    expect(Object.keys(hit1?.markEntries || {})).toHaveLength(1);

    // Withheld student NEVER stores markEntries in the snapshot!
    const hit2 = lookupStudentFromCohortSnapshot(snapshot, '2');
    expect(hit2?.withheld).toBe(true);
    expect(hit2?.markEntries).toEqual({});
    expect(hit2?.student.mobile).toBeUndefined();
    expect(snapshot.missingSections).toContain('B');
  });

  it('OPT-01 & OPT-05 (Integration): GET /api/public/result serves from Storage Snapshot with CDN Cache-Control and ZERO Postgres students/exam_marks reads', async () => {
    vi.resetModules();

    const listCohortStudentsMock = vi.fn().mockResolvedValue([]);
    const listExamMarksByGradeMock = vi.fn().mockResolvedValue([]);
    const writeSnapshotMock = vi.fn().mockResolvedValue(true);
    const mockIncrementCounters = vi.fn().mockResolvedValue({ ok: true });

    const { computeExamPublishVersionToken, SNAPSHOT_SCHEMA_VERSION } = await import('@/lib/resultSnapshotUtils');
    const examObj = {
      id: 'EX-ANNUAL-2026',
      title: 'Annual Examination 2026',
      isPublished: true,
      showOnlineMarksheet: true,
      publishedAt: '2026-12-28T08:00:00Z',
    };
    const marksTs = '2026-12-28T07:55:00Z';
    const expectedVersion = computeExamPublishVersionToken(examObj, marksTs);

    const precomputedSnapshot = {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      snapshotVersion: expectedVersion,
      generatedAt: '2026-12-28T08:01:00Z',
      examId: 'EX-ANNUAL-2026',
      examTitle: 'Annual Examination 2026',
      gradeKey: '8th',
      scopeKey: '8th__all',
      groupKey: 'general',
      sectionNorm: 'ALL',
      showOnlineMarksheet: true,
      totalClassStudents: 45,
      hasAnyMissingInCohort: false,
      missingSections: [],
      curriculumSubjects: null,
      byRoll: {
        '1': {
          student: {
            id: 'ST-801',
            name: 'তানিশা সুলতানা',
            nameEn: 'Tanisha Sultana',
            roll: '01',
            grade: '8th',
            gradeBn: '৮ম শ্রেণি',
            section: 'A',
            branch: 'A',
            group: 'সাধারণ',
            photo: '',
          },
          rollNorm: '1',
          sectionNorm: 'A',
          withheld: false,
          meritPosition: 1,
          meritTier: 'passed',
          totalClassStudents: 45,
          isSpeciallyApproved: false,
          sectionHasMissing: false,
          markEntries: {
            'sms_marks_Annual Examination 2026_8th_A_সাধারণ_বাংলা': JSON.stringify([
              { id: 'ST-801', roll: '01', cq: 62, mcq: 26, total: 88 },
            ]),
          },
        },
      },
    };

    const readSnapshotMock = vi.fn().mockResolvedValue(precomputedSnapshot);

    vi.doMock('@/lib/firebaseServerAdmin', () => ({
      isServiceAccountConfigured: () => true,
      getFirestoreDocumentAdmin: vi.fn().mockImplementation(async (col: string, id: string) => {
        if (col === 'academic_data' && id === 'exam_setup') {
          return { exams: [examObj] };
        }
        return null;
      }),
      listFirestoreCollectionAdmin: vi.fn().mockResolvedValue([]),
      incrementFirestoreCountersAdmin: (...args: unknown[]) => mockIncrementCounters(...args),
    }));

    vi.doMock('@/lib/supabaseServerAdmin', () => ({
      isSupabaseAdminConfigured: () => true,
      findStudentForPublicResultAdmin: vi.fn().mockResolvedValue(null),
      listCohortStudentsAdmin: (...args: unknown[]) => listCohortStudentsMock(...args),
      listExamMarksByGradeAdmin: (...args: unknown[]) => listExamMarksByGradeMock(...args),
      getTableLatestUpdatedAtAdmin: vi.fn().mockResolvedValue(marksTs),
      readPublicSnapshotJsonAdmin: (...args: unknown[]) => readSnapshotMock(...args),
      writePublicSnapshotJsonAdmin: (...args: unknown[]) => writeSnapshotMock(...args),
    }));

    const { GET } = await import('../src/lib/apiHandlers/publicResultHandler');

    const req = new NextRequest(
      `https://baraitalihs.vercel.app/api/public/result?exam=${encodeURIComponent('Annual Examination 2026')}&grade=8th&roll=1&v=${expectedVersion}`,
      { headers: { 'x-forwarded-for': '198.51.100.88' } },
    );

    const res = await GET(req);
    expect(res.status).toBe(200);
    const cc = res.headers.get('cache-control') || '';
    expect(cc).toContain('public');
    expect(cc).toContain('s-maxage=600');
    expect(cc).toContain('stale-while-revalidate=3600');

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.published).toBe(true);
    expect(body.found).toBe(true);
    expect(body.student.id).toBe('ST-801');
    expect(body.meritPosition).toBe(1);
    expect(body.totalClassStudents).toBe(45);
    expect(body.servedFromSnapshot).toBe(true);

    // ZERO heavy Postgres queries were executed!
    expect(readSnapshotMock).toHaveBeenCalledTimes(1);
    expect(listCohortStudentsMock).not.toHaveBeenCalled();
    expect(listExamMarksByGradeMock).not.toHaveBeenCalled();

    // Single view is buffered in memory (NO immediate DB write!)
    expect(mockIncrementCounters).not.toHaveBeenCalled();

    // 404 lookup from snapshot gets short CDN cache (60s) to stop invalid roll spam
    const missReq = new NextRequest(
      `https://baraitalihs.vercel.app/api/public/result?exam=${encodeURIComponent('Annual Examination 2026')}&grade=8th&roll=999&v=${expectedVersion}`,
      { headers: { 'x-forwarded-for': '198.51.100.88' } },
    );
    const missRes = await GET(missReq);
    expect(missRes.status).toBe(404);
    expect(missRes.headers.get('cache-control')).toContain('s-maxage=60');
  });

  it('OPT-05 (Cold Miss Write-Through): GET /api/public/result computes on Storage miss and writes sanitized snapshot asynchronously', async () => {
    vi.resetModules();

    const readSnapshotMock = vi.fn().mockResolvedValue(null);
    const writeSnapshotMock = vi.fn().mockResolvedValue(true);
    const listCohortStudentsMock = vi.fn().mockResolvedValue([
      {
        id: 'ST-601',
        name: 'সাদিয়া আক্তার',
        roll: '01',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        religion: 'ইসলাম',
        mobile: '01711000099',
        photo: 'data:image/png;base64,SECRET',
      },
    ]);
    const listExamMarksByGradeMock = vi.fn().mockResolvedValue([
      {
        id: 'mk-6-ban',
        storageKey: 'sms_marks_Annual Examination 2026_6th_A_সাধারণ_বাংলা',
        value: JSON.stringify([{ id: 'ST-601', roll: '01', cq: 60, mcq: 25, total: 85 }]),
      },
    ]);

    vi.doMock('@/lib/firebaseServerAdmin', () => ({
      isServiceAccountConfigured: () => true,
      getFirestoreDocumentAdmin: vi.fn().mockImplementation(async (col: string, id: string) => {
        if (col === 'academic_data' && id === 'exam_setup') {
          return {
            exams: [{ id: 'EX-COLD-2026', title: 'Annual Examination 2026', isPublished: true }],
          };
        }
        return null;
      }),
      listFirestoreCollectionAdmin: vi.fn().mockResolvedValue([]),
      incrementFirestoreCountersAdmin: vi.fn().mockResolvedValue({ ok: true }),
    }));

    vi.doMock('@/lib/supabaseServerAdmin', () => ({
      isSupabaseAdminConfigured: () => true,
      findStudentForPublicResultAdmin: vi.fn().mockResolvedValue(null),
      listCohortStudentsAdmin: (...args: unknown[]) => listCohortStudentsMock(...args),
      listExamMarksByGradeAdmin: (...args: unknown[]) => listExamMarksByGradeMock(...args),
      getTableLatestUpdatedAtAdmin: vi.fn().mockResolvedValue('2026-12-28T10:00:00Z'),
      readPublicSnapshotJsonAdmin: (...args: unknown[]) => readSnapshotMock(...args),
      writePublicSnapshotJsonAdmin: (...args: unknown[]) => writeSnapshotMock(...args),
    }));

    const { GET } = await import('../src/lib/apiHandlers/publicResultHandler');
    const req = new NextRequest(
      `https://baraitalihs.vercel.app/api/public/result?exam=${encodeURIComponent('Annual Examination 2026')}&grade=6th&roll=1`,
      { headers: { 'x-forwarded-for': '198.51.100.77' } },
    );

    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('s-maxage=300');
    const body = await res.json();
    expect(body.student.id).toBe('ST-601');
    expect(body.student.photo).toBe('');
    expect(body.student.mobile).toBeUndefined();

    // Wait one microtask tick for background write-through snapshot upload
    await new Promise((r) => setTimeout(r, 20));
    expect(writeSnapshotMock).toHaveBeenCalledTimes(1);
    const [uploadedPath, uploadedSnapshot] = writeSnapshotMock.mock.calls[0];
    expect(uploadedPath).toMatch(/^result_snapshots\/v1\/.*_6th_all_v[a-z0-9]+\.json$/);
    expect(uploadedSnapshot.byRoll['1'].student.mobile).toBeUndefined();
    expect(uploadedSnapshot.byRoll['1'].student.photo).toBe('');
  });

  it('SECURITY INVARIANT: /api/public/student-portal MUST NEVER be CDN-cached (keeps Cache-Control: no-store)', () => {
    const portalHandlerPath = path.resolve(
      __dirname,
      '../src/lib/apiHandlers/publicStudentPortalHandler.ts',
    );
    const src = fs.readFileSync(portalHandlerPath, 'utf8');
    expect(src).toContain("'Cache-Control': 'no-store'");
    expect(src).not.toMatch(/s-maxage/);
  });
});

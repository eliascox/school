import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockGetDocAdmin = vi.fn();
const mockListColAdmin = vi.fn();
const mockIsSaConfigured = vi.fn(() => true);
const mockIncrementCountersAdmin = vi.fn(async (..._args: any[]) => ({ ok: true }));

vi.mock('../src/lib/firebaseServerAdmin', () => ({
  getFirestoreDocumentAdmin: (...args: any[]) => mockGetDocAdmin(...args),
  listFirestoreCollectionAdmin: (...args: any[]) => mockListColAdmin(...args),
  incrementFirestoreCountersAdmin: (...args: any[]) => mockIncrementCountersAdmin(...args),
  isServiceAccountConfigured: () => mockIsSaConfigured(),
}));

describe('Public Cloud Portals API (/api/public/result, /api/public/admission-track, /api/public/verify)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsSaConfigured.mockReturnValue(true);
  });

  it('POST /api/public/result rejects unpublished exams (403) and returns ONLY the single sanitized student + marks for published exams', async () => {
    const { POST } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'result' }) };

    // 1. Unpublished exam blocked
    mockGetDocAdmin.mockResolvedValueOnce({
      exams: [{ id: 'EX-1', title: 'অর্ধবার্ষিক পরীক্ষা ২০২৬', resultPublished: false }],
    });
    const unpubReq = new NextRequest('https://baraitalihs.vercel.app/api/public/result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exam: 'অর্ধবার্ষিক পরীক্ষা ২০২৬', grade: '8th', roll: '1' }),
    });
    const unpubRes = await POST(unpubReq, ctx);
    expect(unpubRes.status).toBe(403);

    // 2. Published exam returns single matched student WITHOUT NID/mobile PII and WITHOUT other students' marks
    mockGetDocAdmin.mockResolvedValueOnce({
      exams: [{ id: 'EX-2', title: 'বার্ষিক পরীক্ষা ২০২৬', resultPublished: true }],
    });
    mockListColAdmin
      .mockResolvedValueOnce([
        {
          id: 'ST-1',
          name: 'রহিম উদ্দিন',
          roll: '01',
          grade: '8th',
          section: 'A',
          fatherName: 'আবুল কালাম',
          fatherNid: '19901234567890',
          mobile: '01711000001',
        },
        {
          id: 'ST-2',
          name: 'করিম উদ্দিন',
          roll: '02',
          grade: '8th',
          section: 'A',
          fatherNid: '19909999999999',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'mk-1',
          storageKey: 'sms_marks_বার্ষিক পরীক্ষা ২০২৬_8th_A_সাধারণ_বাংলা',
          value: JSON.stringify([
            { id: 'ST-1', roll: '01', name: 'রহিম উদ্দিন', total: 88 },
            { id: 'ST-2', roll: '02', name: 'করিম উদ্দিন', total: 72 },
          ]),
        },
      ]);

    const pubReq = new NextRequest('https://baraitalihs.vercel.app/api/public/result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exam: 'বার্ষিক পরীক্ষা ২০২৬', grade: '8th', roll: '১' }),
    });
    const pubRes = await POST(pubReq, ctx);
    expect(pubRes.status).toBe(200);
    const body = await pubRes.json();
    expect(body.success).toBe(true);
    expect(body.student.id).toBe('ST-1');
    expect(body.student.fatherNid).toBeUndefined();
    expect(body.student.mobile).toBeUndefined();
    const marksArr = JSON.parse(body.markEntries['sms_marks_বার্ষিক পরীক্ষা ২০২৬_8th_A_সাধারণ_বাংলা']);
    expect(marksArr).toHaveLength(1);
    expect(marksArr[0].id).toBe('ST-1');
  });

  it('GET and POST /api/public/result return 503 quotaExceeded instead of 403 Unpublished when Firestore hits 429', async () => {
    const { GET, POST } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'result' }) };
    const quotaErr = Object.assign(new Error('Firestore quota exceeded'), {
      status: 429,
      code: 'FIRESTORE_QUOTA_EXCEEDED',
    });

    mockGetDocAdmin.mockRejectedValueOnce(quotaErr);
    const getReq = new NextRequest('https://baraitalihs.vercel.app/api/public/result/');
    const getRes = await GET(getReq, ctx);
    expect(getRes.status).toBe(503);
    const getBody = await getRes.json();
    expect(getBody.quotaExceeded).toBe(true);

    mockGetDocAdmin.mockRejectedValueOnce(quotaErr);
    const postReq = new NextRequest('https://baraitalihs.vercel.app/api/public/result/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.99' },
      body: JSON.stringify({ exam: 'Annual Examination 2026', grade: '8th', roll: '1' }),
    });
    const postRes = await POST(postReq, ctx);
    expect(postRes.status).toBe(503);
    const postBody = await postRes.json();
    expect(postBody.quotaExceeded).toBe(true);
    expect(postBody.error).toContain('কোটা');
  });

  it('POST /api/public/admission-track finds application by App ID or 11-digit mobile and strips NID', async () => {
    const { POST } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'admission-track' }) };

    mockGetDocAdmin.mockResolvedValueOnce({
      appId: 'APP-2026-4455',
      studentName: 'তাসনিয়া আক্তার',
      appliedClass: '6th',
      mobile: '01812345678',
      fatherNid: '1988123456789',
      status: 'pending',
    });

    const req = new NextRequest('https://baraitalihs.vercel.app/api/public/admission-track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'APP-2026-4455' }),
    });
    const res = await POST(req, ctx);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.matches).toHaveLength(1);
    expect(data.matches[0].appId).toBe('APP-2026-4455');
    expect(data.matches[0].fatherNid).toBeUndefined();
  });

  it('GET /api/public/verify verifies certificates by verificationCode AND fee receipts by receiptId', async () => {
    const { GET } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'verify' }) };

    // 1. Certificate by verificationCode
    mockGetDocAdmin.mockResolvedValueOnce(null);
    mockListColAdmin
      .mockResolvedValueOnce([
        {
          id: 'CERT-2026-9901',
          verificationCode: 'VER-8899',
          studentName: 'আরিফুল ইসলাম',
          status: 'valid',
        },
      ])
      .mockResolvedValueOnce([]);

    const certReq = new NextRequest('https://baraitalihs.vercel.app/api/public/verify?code=VER-8899');
    const certRes = await GET(certReq, ctx);
    expect(certRes.status).toBe(200);
    const certData = await certRes.json();
    expect(certData.kind).toBe('certificate');
    expect(certData.record.id).toBe('CERT-2026-9901');

    // 2. Fee Receipt by REC-*
    mockGetDocAdmin.mockResolvedValueOnce({
      receiptId: 'REC-2026-501',
      studentName: 'নুসরাত জাহান',
      amount: 1200,
      status: 'verified',
    });
    const recReq = new NextRequest('https://baraitalihs.vercel.app/api/public/verify?code=REC-2026-501');
    const recRes = await GET(recReq, ctx);
    expect(recRes.status).toBe(200);
    const recData = await recRes.json();
    expect(recData.kind).toBe('receipt');
    expect(recData.record.amount).toBe(1200);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  resetPublicRateLimitsForTests,
  maskPublicPhone,
  sanitizePublicSchoolSettings,
  deduplicatePublicLandingAssets,
} from '../src/lib/publicApiGuard';
import {
  getUniversalStudentMark,
  invalidateMarkStorageCache,
} from '../src/lib/markStorageUtils';

const mockGetDocAdmin = vi.fn();
const mockListColAdmin = vi.fn();
const mockIsSaConfigured = vi.fn(() => true);
const mockIncrementCountersAdmin = vi.fn(async (..._args: unknown[]) => ({ ok: true }));

vi.mock('../src/lib/firebaseServerAdmin', () => ({
  getFirestoreDocumentAdmin: (...args: unknown[]) => mockGetDocAdmin(...args),
  listFirestoreCollectionAdmin: (...args: unknown[]) => mockListColAdmin(...args),
  incrementFirestoreCountersAdmin: (...args: unknown[]) => mockIncrementCountersAdmin(...args),
  isServiceAccountConfigured: () => mockIsSaConfigured(),
}));

describe('Full-Site Security Hardening & Public Result Core Logic Fixes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockIsSaConfigured.mockReturnValue(true);
    resetPublicRateLimitsForTests();
  });

  it('SEC-01: GET /api/public/school-data strips blank letterhead pad, principal signature, custom borders & deduplicates base64 logos', async () => {
    const { GET } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'school-data' }) };

    const hugeLogo = `data:image/png;base64,${'A'.repeat(2048)}`;
    const hugePadPdf = `data:application/pdf;base64,${'P'.repeat(8192)}`;
    const hugeSignature = `data:image/png;base64,${'S'.repeat(1024)}`;

    mockGetDocAdmin
      .mockResolvedValueOnce({
        schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
        eiin: '106184',
        estdYear: '1969',
        schoolLogo: hugeLogo,
        uploadedPadTemplateUrl: hugePadPdf,
        principalSignature: hugeSignature,
        customBorderPng: 'data:image/png;base64,BORDER',
        customBorders: [{ id: 'b1', url: 'data:image/png;base64,B1' }],
        apiBackendUrl: 'https://internal.example.com',
        padMargins: { top: 2.1, right: 0.7, bottom: 0.9, left: 0.7 },
      })
      .mockResolvedValueOnce({
        header: {
          schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
          logoUrl: hugeLogo,
        },
        seo: {
          metaTitle: 'বরইতলী উচ্চ বিদ্যালয়',
          ogImage: hugeLogo,
        },
      });
    mockListColAdmin
      .mockResolvedValueOnce([{ id: 'ST-1', grade: '6th', gender: 'ছাত্র' }])
      .mockResolvedValueOnce([{ id: 'TCH-1', name: 'আব্দুল করিম', status: 'active', passwordHash: 'secret' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const req = new NextRequest('https://baraitalihs.vercel.app/api/public/school-data');
    const res = await GET(req, ctx);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.settings.schoolName).toBe('বরইতলী উচ্চ বিদ্যালয়');
    expect(body.settings.schoolLogo).toBe(hugeLogo);
    expect(body.settings.uploadedPadTemplateUrl).toBeUndefined();
    expect(body.settings.principalSignature).toBeUndefined();
    expect(body.settings.customBorderPng).toBeUndefined();
    expect(body.settings.customBorders).toBeUndefined();
    expect(body.settings.apiBackendUrl).toBeUndefined();
    expect(body.settings.padMargins).toBeUndefined();

    // Duplicate base64 logo copies in landingConfig are deduplicated
    expect(body.landingConfig.header.logoUrl).toBe('');
    expect(body.landingConfig.seo.ogImage).toBe('/school-campus.jpg');
  });

  it('SEC-02: POST /api/public/admission-track masks phone PII, strips photo base64, and enforces per-IP rate limiting (429)', async () => {
    const { POST } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'admission-track' }) };

    mockGetDocAdmin.mockResolvedValueOnce({
      appId: 'APP-2026-7788',
      studentName: 'সাদিয়া ইসলাম',
      appliedClass: '6th',
      mobile: '01812345678',
      photo: 'data:image/jpeg;base64,SENSITIVE_PHOTO',
      fatherNid: '1988000011112',
      status: 'approved',
    });

    const firstReq = new NextRequest('https://baraitalihs.vercel.app/api/public/admission-track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.42' },
      body: JSON.stringify({ query: 'APP-2026-7788' }),
    });
    const firstRes = await POST(firstReq, ctx);
    expect(firstRes.status).toBe(200);
    const firstBody = await firstRes.json();
    expect(firstBody.matches[0].mobile).toBe(maskPublicPhone('01812345678'));
    expect(firstBody.matches[0].mobile).toBe('018******78');
    expect(firstBody.matches[0].photo).toBe('');
    expect(firstBody.matches[0].fatherNid).toBeUndefined();

    // Exhaust 20 req / 10 min rate limit for IP 203.0.113.42
    let lastStatus = 200;
    for (let i = 0; i < 20; i++) {
      mockGetDocAdmin.mockResolvedValueOnce(null);
      mockListColAdmin.mockResolvedValueOnce([]);
      const r = await POST(
        new NextRequest('https://baraitalihs.vercel.app/api/public/admission-track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.42' },
          body: JSON.stringify({ query: 'APP-2026-0000' }),
        }),
        ctx
      );
      lastStatus = r.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('SEC-03: GET /api/public/verify strips internal HMAC signatures, birthRegNo, addresses, phones & auditTrail', async () => {
    const { GET } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'verify' }) };

    // 1. Certificate strips private fields
    mockGetDocAdmin.mockResolvedValueOnce({
      id: 'CERT-2026-101',
      verificationCode: 'V-101',
      type: 'character_certificate',
      studentName: 'মাহমুদুল হাসান',
      roll: '04',
      grade: '10th',
      status: 'valid',
      issueDate: '2026-11-10',
      birthRegNo: '20101234567890123',
      address: 'বাড়ি ১২, গোপন ঠিকানা',
      phone: '01711223344',
      auditTrail: [{ actor: 'admin', ip: '10.0.0.1' }],
      createdBy: 'staff_STF-01',
    });

    const certRes = await GET(
      new NextRequest('https://baraitalihs.vercel.app/api/public/verify?code=CERT-2026-101', {
        headers: { 'x-forwarded-for': '198.51.100.7' },
      }),
      ctx
    );
    expect(certRes.status).toBe(200);
    const certJson = await certRes.json();
    expect(certJson.record.studentName).toBe('মাহমুদুল হাসান');
    expect(certJson.record.birthRegNo).toBeUndefined();
    expect(certJson.record.address).toBeUndefined();
    expect(certJson.record.phone).toBeUndefined();
    expect(certJson.record.auditTrail).toBeUndefined();
    expect(certJson.record.createdBy).toBeUndefined();

    // 2. Fee receipt strips HMAC checkout signature
    mockGetDocAdmin.mockResolvedValueOnce({
      id: 'REC-2026-808',
      receiptId: 'REC-2026-808',
      studentName: 'নুসরাত জাহান',
      amount: 1500,
      status: 'verified',
      signature: 'hmac-sha256-secret-digest',
      mobile: '01911223344',
      notes: 'Internal accounts note',
    });

    const recRes = await GET(
      new NextRequest('https://baraitalihs.vercel.app/api/public/verify?code=REC-2026-808', {
        headers: { 'x-forwarded-for': '198.51.100.7' },
      }),
      ctx
    );
    expect(recRes.status).toBe(200);
    const recJson = await recRes.json();
    expect(recJson.record.amount).toBe(1500);
    expect(recJson.record.signature).toBeUndefined();
    expect(recJson.record.mobile).toBeUndefined();
    expect(recJson.record.notes).toBeUndefined();
  });

  it('LOGIC-01 & LOGIC-02: POST /api/public/result resolves bilingual exam names AND prevents cross-group/cross-section Roll 1 collisions', async () => {
    const { POST } = await import('../src/app/api/public/[endpoint]/route');
    const ctx = { params: Promise.resolve({ endpoint: 'result' }) };

    // Exam configured in English, while teacher saved marks in Bangla AND Humanities also has Roll 01!
    mockGetDocAdmin.mockResolvedValueOnce({
      exams: [{ id: 'ex-annual-2026', title: 'Annual Examination 2026', isPublished: true }],
    });
    mockListColAdmin
      .mockResolvedValueOnce([
        {
          id: 'ST-SCI-1',
          name: 'রাফি আহমেদ (বিজ্ঞান)',
          roll: '01',
          grade: '9th',
          section: 'Science',
          group: 'বিজ্ঞান',
          photo: 'data:image/png;base64,BIGPHOTO',
        },
        {
          id: 'ST-HUM-1',
          name: 'সুমাইয়া আক্তার (মানবিক)',
          roll: '01',
          grade: '9th',
          section: 'Humanities',
          group: 'মানবিক',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'mk-sci-phy',
          storageKey: 'sms_marks_বার্ষিক পরীক্ষা ২০২৬_9th_Science_বিজ্ঞান_পদার্থবিজ্ঞান',
          value: JSON.stringify([
            { id: 'ST-SCI-1', roll: '01', cq: 62, mcq: 22, total: 84 },
          ]),
        },
        {
          id: 'mk-hum-ban',
          storageKey: 'sms_marks_বার্ষিক পরীক্ষা ২০২৬_9th_Humanities_মানবিক_বাংলা ১ম পত্র',
          value: JSON.stringify([
            { id: 'ST-HUM-1', roll: '01', cq: 45, mcq: 19, total: 64 },
          ]),
        },
        {
          id: 'mk-shared-eng',
          storageKey: 'sms_marks_Annual Examination 2026_9th_A_সাধারণ_ইংরেজি ১ম পত্র',
          value: JSON.stringify([
            { id: 'ST-SCI-1', roll: '01', cq: 78, total: 78 },
            { id: 'ST-HUM-1', roll: '01', cq: 51, total: 51 },
          ]),
        },
      ]);

    const req = new NextRequest('https://baraitalihs.vercel.app/api/public/result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '192.0.2.55' },
      body: JSON.stringify({
        exam: 'Annual Examination 2026',
        grade: '9th',
        group: 'Science',
        roll: '1',
      }),
    });

    const res = await POST(req, ctx);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.student.id).toBe('ST-SCI-1');
    // Photo stripped from public result payload
    expect(body.student.photo).toBe('');

    // 1. Bangla-named exam key matched English query!
    expect(
      body.markEntries['sms_marks_বার্ষিক পরীক্ষা ২০২৬_9th_Science_বিজ্ঞান_পদার্থবিজ্ঞান']
    ).toBeDefined();

    // 2. Opposite group (Humanities Roll 1) key strictly excluded!
    expect(
      body.markEntries['sms_marks_বার্ষিক পরীক্ষা ২০২৬_9th_Humanities_মানবিক_বাংলা ১ম পত্র']
    ).toBeUndefined();

    // 3. Shared sheet containing two Roll 01 rows only kept ST-SCI-1, never ST-HUM-1!
    const sharedRows = JSON.parse(
      body.markEntries['sms_marks_Annual Examination 2026_9th_A_সাধারণ_ইংরেজি ১ম পত্র']
    );
    expect(sharedRows).toHaveLength(1);
    expect(sharedRows[0].id).toBe('ST-SCI-1');
    expect(sharedRows[0].total).toBe(78);
  });

  it('LOGIC-02 (Client Engine): getUniversalStudentMark fallback never leaks opposite Class 9-10 group marks for same Roll', () => {
    const mem: Record<string, string> = {
      'sms_marks_বার্ষিক পরীক্ষা ২০২৬_9th_Humanities_মানবিক_বাংলা ১ম পত্র': JSON.stringify([
        { id: 'ST-HUM-1', roll: '01', cq: 55, mcq: 21, total: 76 },
      ]),
    };
    const keys = () => Object.keys(mem);
    const prevStorage = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = {
      get length() {
        return keys().length;
      },
      key: (i: number) => keys()[i] ?? null,
      getItem: (k: string) => mem[k] ?? null,
      setItem: (k: string, v: string) => {
        mem[k] = String(v);
      },
      removeItem: (k: string) => {
        delete mem[k];
      },
      clear: () => {
        for (const k of keys()) delete mem[k];
      },
    };
    if (typeof (globalThis as Record<string, unknown>).window === 'undefined') {
      (globalThis as Record<string, unknown>).window = globalThis;
    }

    try {
      invalidateMarkStorageCache();
      const sciLookup = getUniversalStudentMark({
        exam: 'Annual Examination 2026',
        grade: '9th',
        branch: 'Science',
        group: 'বিজ্ঞান',
        subjectCodeOrName: 'বাংলা ১ম পত্র',
        studentRoll: '01',
        studentId: 'ST-SCI-1',
      });
      expect(sciLookup.hasMarks).toBe(false);
      expect(sciLookup.total).toBe(0);
    } finally {
      invalidateMarkStorageCache();
      if (prevStorage !== undefined) {
        (globalThis as Record<string, unknown>).localStorage = prevStorage;
      }
    }
  });

  it('pure helpers sanitizePublicSchoolSettings & deduplicatePublicLandingAssets handle null/edge inputs safely', () => {
    expect(sanitizePublicSchoolSettings(null)).toBeNull();
    expect(deduplicatePublicLandingAssets(null, null)).toBeNull();
  });

  it('SEO, Performance & Security Headers: verifies robots.txt, sitemap.xml, JSON-LD, font pruning, Firebase decoupling & camera=(self)', () => {
    const webRoot = path.resolve(__dirname, '..');

    // 1. Static robots.txt & sitemap.xml (0 extra serverless functions)
    const robotsTxt = fs.readFileSync(path.join(webRoot, 'public', 'robots.txt'), 'utf8');
    expect(robotsTxt).toContain('Disallow: /dashboard/');
    expect(robotsTxt).toContain('Disallow: /api/');
    expect(robotsTxt).toContain('Disallow: /landing/');
    expect(robotsTxt).toContain('Sitemap: https://baraitalihs.vercel.app/sitemap.xml');

    const sitemapXml = fs.readFileSync(path.join(webRoot, 'public', 'sitemap.xml'), 'utf8');
    expect(sitemapXml).toContain('<loc>https://baraitalihs.vercel.app/</loc>');
    expect(sitemapXml).toContain('<loc>https://baraitalihs.vercel.app/result/</loc>');
    expect(sitemapXml).toContain('<loc>https://baraitalihs.vercel.app/admission/</loc>');

    // 2. Old demo landing prototype blocked from Google indexing
    const demoLanding = fs.readFileSync(path.join(webRoot, 'public', 'landing', 'index.html'), 'utf8');
    expect(demoLanding).toContain('content="noindex, nofollow"');

    // 3. RootLayout: institutional SEO, HighSchool JSON-LD, viewport, NO Font Awesome CDN, NO global decorative certificate fonts
    const rootLayout = fs.readFileSync(path.join(webRoot, 'src', 'app', 'layout.tsx'), 'utf8');
    expect(rootLayout).toContain('বরইতলী উচ্চ বিদ্যালয় | Baraitali High School (EIIN: 106184)');
    expect(rootLayout).toContain('application/ld+json');
    expect(rootLayout).toContain('HighSchool');
    expect(rootLayout).toContain('export const viewport: Viewport');
    expect(rootLayout).toContain('Hind+Siliguri');
    expect(rootLayout).not.toContain('font-awesome');
    expect(rootLayout).not.toContain('Great+Vibes');
    expect(rootLayout).not.toContain('Cinzel');

    // 4. Homepage: decoupled from static firebaseSyncService + uses next/dynamic code splitting
    const homePage = fs.readFileSync(path.join(webRoot, 'src', 'app', 'page.tsx'), 'utf8');
    expect(homePage).not.toContain("from '@/services/firebaseSyncService'");
    expect(homePage).toContain("from 'next/dynamic'");
    expect(homePage).toContain('fetchPublicSchoolOverviewClient');

    // 5. Vercel security headers: camera=(self) for OMR/QR, HSTS, CSP, immutable _next/static cache
    const vercelJson = fs.readFileSync(path.join(webRoot, 'vercel.json'), 'utf8');
    expect(vercelJson).toContain('camera=(self)');
    expect(vercelJson).toContain('Strict-Transport-Security');
    expect(vercelJson).toContain('Content-Security-Policy');
    expect(vercelJson).toContain('max-age=31536000, immutable');

    // 6. Hero campus image compressed under 200 KB
    const heroImgBytes = fs.statSync(path.join(webRoot, 'public', 'school-campus.jpg')).size;
    expect(heroImgBytes).toBeLessThan(200 * 1024);
  });
});

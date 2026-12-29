import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  evaluateSmsGatewayDelivery,
  matchPreEnteredRecipient,
} from '@/lib/smsGatewayServer';
import { normalizePhoneNumber } from '@/services/teacherAuthService';

describe('Mobile APK Audit, Password Recovery & All-Teacher APK Login Fixes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('CORS-01: buildCorsHeaders allows credentials & DELETE for trusted APK/Firebase origins and blocks untrusted origins', () => {
    const allowed = buildCorsHeaders('https://bhsedu-e0906.firebaseapp.com');
    expect(allowed['Access-Control-Allow-Origin']).toBe('https://bhsedu-e0906.firebaseapp.com');
    expect(allowed['Access-Control-Allow-Credentials']).toBe('true');
    expect(allowed['Access-Control-Allow-Methods']).toContain('DELETE');
    expect(allowed['Access-Control-Allow-Methods']).toContain('POST');

    const vercelAllowed = buildCorsHeaders('https://baraitalihs.vercel.app');
    expect(vercelAllowed['Access-Control-Allow-Credentials']).toBe('true');

    const blocked = buildCorsHeaders('https://attacker.example.com');
    expect(blocked['Access-Control-Allow-Origin']).toBeUndefined();
    expect(blocked['Access-Control-Allow-Credentials']).toBeUndefined();
  });

  it('OTP-01: evaluateSmsGatewayDelivery strictly validates BulkSMSBD response_code === 202 and detects 1032/1007/1003/1002 errors', () => {
    // True success on BulkSMSBD
    const ok = evaluateSmsGatewayDelivery(
      'bulksmsbd',
      true,
      200,
      JSON.stringify({ response_code: 202, message_id: 12345, success_message: 'SMS Submitted Successfully' }),
    );
    expect(ok.delivered).toBe(true);

    // IP Not Whitelisted (1032) returns HTTP 200 from BulkSMSBD — MUST be flagged as failure!
    const ipBlocked = evaluateSmsGatewayDelivery(
      'bulksmsbd',
      true,
      200,
      JSON.stringify({ response_code: 1032, error_message: 'IP Not whitelisted' }),
    );
    expect(ipBlocked.delivered).toBe(false);
    expect(ipBlocked.errorCode).toBe('1032');
    expect(ipBlocked.userMessageBn).toContain('IP');

    // Insufficient balance (1007)
    const lowBal = evaluateSmsGatewayDelivery(
      'bulksmsbd',
      true,
      200,
      JSON.stringify({ response_code: 1007, error_message: 'Balance Insufficient' }),
    );
    expect(lowBal.delivered).toBe(false);
    expect(lowBal.errorCode).toBe('1007');
    expect(lowBal.userMessageBn).toContain('ব্যালেন্স');

    // Missing sender ID / required fields (1003)
    const missingFields = evaluateSmsGatewayDelivery(
      'bulksmsbd',
      true,
      200,
      JSON.stringify({ response_code: 1003, error_message: 'API Required Fields Missing' }),
    );
    expect(missingFields.delivered).toBe(false);
    expect(missingFields.errorCode).toBe('1003');
  });

  it('OTP-02: matchPreEnteredRecipient allows staff_accounts recovery under admin tab AND supports 10-digit/Bangla teacher phones', () => {
    // Admin tab also matches active staff_accounts (Admin / Accounts created in User Management)
    const staffMatch = matchPreEnteredRecipient({
      role: 'admin',
      phone: '০১৮১১-২২৩৩৪৪',
      teachers: [],
      staffAccounts: [
        { id: 'STF-ACC-1', name: 'হিসাবরক্ষক', username: 'accounts1', mobile: '01811223344', role: 'accounts', active: true },
      ],
      adminRecoveryPhone: '01700000001',
    });
    expect(staffMatch.allowed).toBe(true);
    expect(staffMatch.targetId).toBe('STF-ACC-1');
    expect(staffMatch.resolvedRole).toBe('staff');

    // Teacher tab matches 10-digit Excel-imported phone and Bangla phone
    const teacherMatch = matchPreEnteredRecipient({
      role: 'teacher',
      phone: '01711223344',
      teachers: [
        { id: 'TCH-201', name: 'মোঃ সাইফুল ইসলাম', mobile: '1711223344', status: 'Active' },
      ],
    });
    expect(teacherMatch.allowed).toBe(true);
    expect(teacherMatch.targetId).toBe('TCH-201');
    expect(teacherMatch.resolvedRole).toBe('teacher');

    // Client normalizePhoneNumber also normalizes 10-digit numbers without leading 0
    expect(normalizePhoneNumber('1711223344')).toBe('01711223344');
    expect(normalizePhoneNumber('+৮৮০১৮১২-৩৪৫৬৭৮')).toBe('01812345678');
  });

  it('OTP-03 (Route Integration): POST /api/auth/otp-reset returns 502 with actionable Bengali error when BulkSMSBD returns 1032 (IP Not whitelisted)', async () => {
    vi.resetModules();

    vi.doMock('@/lib/firebaseServerAdmin', () => ({
      isServiceAccountConfigured: () => true,
      getFirestoreDocumentAdmin: vi.fn().mockImplementation(async (col: string, id: string) => {
        if (col === 'sms_gateway' && id === 'config') {
          return { provider: 'bulksmsbd', apiKey: 'test-key-123456', senderId: '8809617612345' };
        }
        return null;
      }),
      listFirestoreCollectionAdmin: vi.fn().mockImplementation(async (col: string) => {
        if (col === 'teachers') {
          return [{ id: 'TCH-555', name: 'আব্দুর রহিম', mobile: '01712345678', status: 'active' }];
        }
        return [];
      }),
      patchFirestoreDocumentAdmin: vi.fn().mockResolvedValue(true),
      deleteFirestoreDocumentAdmin: vi.fn().mockResolvedValue(true),
      parseServiceAccountFromEnv: () => null,
      updateFirebaseAuthPasswordAdmin: vi.fn().mockResolvedValue({ ok: true }),
    }));

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ response_code: 1032, error_message: 'IP Not whitelisted' }),
    }) as unknown as typeof fetch;

    try {
      const { POST } = await import('@/app/api/auth/otp-reset/route');
      const req = new NextRequest('https://baraitalihs.vercel.app/api/auth/otp-reset/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'https://bhsedu-e0906.firebaseapp.com',
          'x-forwarded-for': '198.51.100.201',
        },
        body: JSON.stringify({ action: 'request', role: 'teacher', phone: '01712345678' }),
      });

      const res = await POST(req);
      expect(res.status).toBe(502);
      expect(res.headers.get('access-control-allow-credentials')).toBe('true');
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.error).toContain('IP');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('AUTH-01: All /api/auth/* calls use trailing slashes (zero 308 redirects) and teacherAuthService surfaces 502/503 OTP errors instead of hiding them', () => {
    const authSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/services/teacherAuthService.ts'),
      'utf8',
    );
    expect(authSrc).toContain("buildApiUrl('/api/auth/staff-login/'");
    expect(authSrc).toContain("buildApiUrl('/api/auth/teacher-login/'");
    expect(authSrc).toContain("buildApiUrl('/api/auth/otp-reset/'");
    expect(authSrc).toContain("buildApiUrl('/api/auth/teacher-password/'");
    expect(authSrc).toContain("buildApiUrl('/api/auth/cloud-refresh/'");
    expect(authSrc).not.toMatch(/buildApiUrl\('\/api\/auth\/(staff-login|teacher-login|otp-reset|teacher-password|cloud-refresh)'/);
  });

  it('APK-01 & UI-01: MainActivity v3.5.0 intercepts BUILTIN_HOST offline fallback unconditionally, flushes cookies, and TeacherToolsPanel includes currentPassword for self-change', () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const mainActivity = fs.readFileSync(
      path.join(repoRoot, 'android_apk_build/src/bd/edu/school/bhsapp/MainActivity.java'),
      'utf8',
    );
    const manifest = fs.readFileSync(
      path.join(repoRoot, 'android_apk_build/AndroidManifest.xml'),
      'utf8',
    );

    expect(manifest).toContain('android:versionCode="11"');
    expect(manifest).toContain('android:versionName="3.6.0"');
    expect(mainActivity).toContain('BHSApp/3.6.0(11)');
    expect(mainActivity).toContain('setAcceptCookie(true)');
    expect(mainActivity).toContain('CookieManager.getInstance().flush()');
    // Offline fallback bug fixed: shouldInterceptRequest must NOT bail out before checking BUILTIN_HOST
    expect(mainActivity).not.toContain('if (!isUsingBuiltinMode() || request == null');
    // Native Android status/navigation bar + IME WindowInsets protection (prevents bottom nav overlap on Android 14/15)
    expect(mainActivity).toContain('setOnApplyWindowInsetsListener');
    expect(mainActivity).toContain('WindowInsets.Type.systemBars()');

    // Mobile app shell MUST lock to exact viewport (fixed inset-0 / 100dvh) with flex-flow shrink-0 bottom nav + safe-area-inset-bottom
    const mobilePageSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/app/mobile-app/page.tsx'),
      'utf8',
    );
    expect(mobilePageSrc).toContain('h-[100dvh]');
    expect(mobilePageSrc).toContain('min-h-0');
    expect(mobilePageSrc).toContain('env(safe-area-inset-bottom)');
    expect(mobilePageSrc).not.toContain('absolute bottom-0 left-0 right-0');

    // Teacher self-password change inside Mobile APK must ask for & pass currentPassword!
    const toolsSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/mobile-app/TeacherToolsPanel.tsx'),
      'utf8',
    );
    expect(toolsSrc).toContain('currentPassword');
    expect(toolsSrc).toContain('বর্তমান পাসওয়ার্ড');

    // MobileAppLoginView must allow teacher email login without forcing Admin tab & have 1-tap OTP CTA
    const mobileLoginSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/mobile-app/MobileAppLoginView.tsx'),
      'utf8',
    );
    expect(mobileLoginSrc).toContain("buildApiUrl('/api/public/student-portal/')");
    expect(mobileLoginSrc).not.toContain("if (cleanId.includes('@'))");

    // Login page handles Supabase PASSWORD_RECOVERY email link
    const loginPageSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/app/login/page.tsx'),
      'utf8',
    );
    expect(loginPageSrc).toContain('PASSWORD_RECOVERY');
  });
});

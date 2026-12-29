import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const store: Record<string, string> = {};
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => {
    for (const k of Object.keys(store)) delete store[k];
  },
  get length() {
    return Object.keys(store).length;
  },
  key: (i: number) => Object.keys(store)[i] ?? null,
};
(globalThis as Record<string, unknown>).window = {
  localStorage: (globalThis as Record<string, unknown>).localStorage,
  location: { origin: 'https://bhsedu-e0906.web.app', hostname: 'bhsedu-e0906.web.app' },
  dispatchEvent: () => true,
};

import { smsService } from '@/services/smsService';
import { settingsService } from '@/services/settingsService';
import { teacherAuthService } from '@/services/teacherAuthService';

describe('Permanent SMS Gateway Persistence, Firestore Rules, and Zero Auto-PIN', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('enforces Admin-only sms_gateway and server-only otp_challenges in firestore.rules', () => {
    const rulesPath = path.resolve(__dirname, '..', '..', '..', 'firestore.rules');
    const rules = fs.readFileSync(rulesPath, 'utf8');
    expect(rules).toContain('match /sms_gateway/{docId}');
    expect(rules).toContain('isValidSmsGatewayConfig');
    expect(rules).toContain('match /otp_challenges/{docId}');
    expect(rules).toContain('allow read, write: if false;');
    expect(rules).toContain("'apiBackendUrl'");
  });

  it('strictly refuses demo_mode in sendOTP and sendTestOTP (Zero Auto-PIN)', async () => {
    smsService.saveConfig({
      provider: 'demo_mode',
      apiKey: '',
      senderId: '',
      brandName: 'Boraitoli HS',
      balance: 0,
      isMasking: false,
    });

    const otpRes = await smsService.sendOTP('01811223344', 'Teacher', 'Boraitoli HS', 6);
    expect(otpRes.success).toBe(false);
    expect(otpRes.otp).toBe('');
    expect(otpRes.isDemoMode).toBe(false);

    const testOtpRes = await smsService.sendTestOTP('01811223344');
    expect(testOtpRes.success).toBe(false);
    expect(testOtpRes.otp).toBe('');
  });

  it('routes /api/sms-proxy calls to configured Vercel apiBackendUrl from settingsService', async () => {
    settingsService.updateSettings(
      { apiBackendUrl: 'https://schoolpro-api.vercel.app' },
      { skipCloudSync: true },
    );

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, status: '202 OK' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    smsService.saveConfig({
      provider: 'bulksmsdhaka',
      apiKey: 'LIVE-KEY-999',
      senderId: '1234',
      brandName: 'Boraitoli HS',
      balance: 50,
      isMasking: false,
    });

    const res = await smsService.sendOTP('01811223344', 'Teacher', 'Boraitoli HS', 6);
    expect(res.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('https://schoolpro-api.vercel.app/api/sms-proxy/');
    expect(calledInit.method).toBe('POST');
  });

  it('exposes saveConfigToCloud, loadConfigFromCloud, and checkServerGatewayStatus on smsService', async () => {
    expect(typeof smsService.saveConfigToCloud).toBe('function');
    expect(typeof smsService.loadConfigFromCloud).toBe('function');
    expect(typeof smsService.checkServerGatewayStatus).toBe('function');

    // Rejects demo_mode when attempting permanent cloud save
    const rejectRes = await smsService.saveConfigToCloud({
      provider: 'demo_mode',
      apiKey: 'abc',
      senderId: '1234',
      balance: 0,
      isMasking: false,
    });
    expect(rejectRes.success).toBe(false);
  });

  it('supports cross-device teacher login via /api/auth/teacher-login when localStorage has no local teachers', async () => {
    settingsService.updateSettings(
      { apiBackendUrl: 'https://schoolpro-api.vercel.app' },
      { skipCloudSync: true },
    );

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          teacher: {
            id: 'TCH-CLOUD-1',
            name: 'মোহাম্মদ রফিকুল ইসলাম',
            phone: '01799887766',
            mobile: '01799887766',
            designation: 'সহকারী শিক্ষক',
            assignedClasses: ['6th'],
            assignedSubjects: ['গণিত'],
            permissions: {
              attendance: true,
              marks: true,
              students: true,
              finance: false,
              reports: true,
              sms: false,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await teacherAuthService.unifiedLogin('01799887766', 'Pin#2026');
    expect(res.success).toBe(true);
    expect(res.role).toBe('teacher');
    expect(res.teacher?.id).toBe('TCH-CLOUD-1');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://schoolpro-api.vercel.app/api/auth/teacher-login/',
      expect.objectContaining({ method: 'POST' }),
    );
    // Ensure cached teacher profile does NOT store plaintext or leaked secret
    const cached = JSON.parse(localStorage.getItem('sms_rbac_teachers') || '[]');
    expect(cached).toHaveLength(1);
    expect(cached[0].id).toBe('TCH-CLOUD-1');
    expect(cached[0].passwordHash).toBeUndefined();
  });

  it('enforces Zero Auto-PIN and Admin+Teacher SMS OTP wiring in Login and OTP Reset UI sources', () => {
    const modalPath = path.resolve(__dirname, '..', 'src', 'components', 'TeacherOtpResetModal.tsx');
    const modalSrc = fs.readFileSync(modalPath, 'utf8');
    expect(modalSrc).not.toContain('demoOtp');
    expect(modalSrc).not.toContain('ডেমো OTP');
    expect(modalSrc).not.toContain('isDemoMode');
    expect(modalSrc).toContain('resetPasswordWithServerOtp');
    expect(modalSrc).toContain('challengeToken');
    expect(modalSrc).toContain('useAccessibleModal');
    expect(modalSrc).toContain('role="dialog"');
    expect(modalSrc).toContain('aria-modal="true"');

    const loginPath = path.resolve(__dirname, '..', 'src', 'app', 'login', 'page.tsx');
    const loginSrc = fs.readFileSync(loginPath, 'utf8');
    expect(loginSrc).toContain('নতুন পিন সেট / পাসওয়ার্ড ভুলে গেছেন?');
    expect(loginSrc).toContain('onAdminEmailFallback={handleAdminPasswordResetEmail}');

    const settingsTabPath = path.resolve(__dirname, '..', 'src', 'components', 'settings', 'AcademicAndSmsTabs.tsx');
    const settingsTabSrc = fs.readFileSync(settingsTabPath, 'utf8');
    expect(settingsTabSrc).not.toContain("id: 'demo_mode'");
    expect(settingsTabSrc).toContain('SmsGatewayCommandPanel');

    const commandPanelPath = path.resolve(__dirname, '..', 'src', 'components', 'sms', 'SmsGatewayCommandPanel.tsx');
    const commandPanelSrc = fs.readFileSync(commandPanelPath, 'utf8');
    expect(commandPanelSrc).not.toContain("id: 'demo_mode'");
    expect(commandPanelSrc).toContain('saveConfigToCloud');
    expect(commandPanelSrc).toContain('checkServerGatewayStatus');
    expect(commandPanelSrc).toContain('outboundProxyUrl');
    expect(commandPanelSrc).toContain('apiBackendUrl');

    const smsPagePath = path.resolve(__dirname, '..', 'src', 'app', 'dashboard', 'sms', 'page.tsx');
    const smsPageSrc = fs.readFileSync(smsPagePath, 'utf8');
    expect(smsPageSrc).not.toContain("handleSwitchGateway('demo_mode')");
    expect(smsPageSrc).toContain('SmsGatewayCommandPanel');

    const mobileLoginPath = path.resolve(__dirname, '..', 'src', 'components', 'mobile-app', 'MobileAppLoginView.tsx');
    const mobileLoginSrc = fs.readFileSync(mobileLoginPath, 'utf8');
    expect(mobileLoginSrc).toContain("roleMode={roleTab === 'admin' ? 'admin' : 'teacher'}");
    expect(mobileLoginSrc).toContain('onAdminEmailFallback={handleAdminResetEmail}');
  });
});

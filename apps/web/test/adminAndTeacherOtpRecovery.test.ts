import { describe, it, expect, beforeEach, vi } from 'vitest';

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

import { teacherAuthService } from '@/services/teacherAuthService';
import { smsService } from '@/services/smsService';
import { settingsService } from '@/services/settingsService';

describe('Admin & Teacher Real SMS-Only 6-Digit OTP Password Recovery (Zero Auto-PIN)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('uses Vercel /api/auth/otp-reset for Admin & Teacher 6-digit SMS OTP and never exposes OTP in payload', async () => {
    settingsService.updateSettings(
      { apiBackendUrl: 'https://schoolpro-api.vercel.app' },
      { skipCloudSync: true },
    );

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            message: 'মোবাইল নম্বরে ৬ ডিজিটের SMS OTP পাঠানো হয়েছে।',
            maskedPhone: '017****7788',
            recipientName: 'মিসেস সালমা খাতুন',
            challengeToken: 'v1.sealed.token',
            otpLength: 6,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            message: 'পাসওয়ার্ড/পিন সফলভাবে সেট হয়েছে।',
            role: 'teacher',
            loginId: '01755667788',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const sent = await teacherAuthService.sendTeacherResetOTP('০১৭৫৫৬৬৭৭৮৮');
    expect(sent.success).toBe(true);
    expect(sent.challengeToken).toBe('v1.sealed.token');
    expect(sent.teacherName).toBe('মিসেস সালমা খাতুন');
    expect(sent.maskedPhone).toBe('017****7788');
    // Zero auto-PIN guarantee
    expect((sent as Record<string, unknown>).otp).toBeUndefined();
    expect((sent as Record<string, unknown>).demoOtp).toBeUndefined();
    expect((sent as Record<string, unknown>).isDemoMode).toBeUndefined();

    const reset = await teacherAuthService.resetPasswordWithServerOtp({
      role: 'teacher',
      phone: '01755667788',
      otp: '৪৮২৯১১',
      newPassword: 'Salma@2027',
      challengeToken: 'v1.sealed.token',
    });
    expect(reset.success).toBe(true);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://schoolpro-api.vercel.app/api/auth/otp-reset/',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('sends 6-digit Admin OTP strictly to Admin registered phone, rejects teacher/unknown phones, and resets password securely when server backend is unavailable', async () => {
    await teacherAuthService.initializeAdminPassword('OldStrong#2026', 'admin');
    teacherAuthService.setAdminRecoveryPhone('01811223344');

    // Simulate unreachable server API -> falls back cleanly ONLY to live local SMS gateway
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    localStorage.setItem(
      'sms_rbac_teachers',
      JSON.stringify([
        {
          id: 'TCH-101',
          name: 'মোহাম্মদ কামরুল ইসলাম',
          phone: '01755667788',
          mobile: '01755667788',
          status: 'Active',
        },
      ]),
    );

    const wrongPhoneRes = await teacherAuthService.sendAdminResetOTP('01755667788');
    expect(wrongPhoneRes.success).toBe(false);
    expect(wrongPhoneRes.message).toContain('মেলেনি');

    const spySendOtp = vi.spyOn(smsService, 'sendOTP').mockResolvedValue({
      success: true,
      otp: '749281',
      message: 'OTP 01811223344 নম্বরে সফলভাবে পাঠানো হয়েছে!',
      gatewayResponse: '202 OK',
      isDemoMode: false,
    });

    const sentRes = await teacherAuthService.sendAdminResetOTP('০১৮১১২২৩৩৪৪');
    expect(sentRes.success).toBe(true);
    expect(sentRes.maskedPhone).toBe('018****3344');
    expect((sentRes as Record<string, unknown>).demoOtp).toBeUndefined();
    expect(spySendOtp).toHaveBeenCalledWith(
      '01811223344',
      'প্রধান শিক্ষক / অ্যাডমিন',
      expect.any(String),
      6,
    );

    const badOtp = teacherAuthService.verifyAdminResetOTP('01811223344', '111111');
    expect(badOtp.success).toBe(false);

    const okOtp = teacherAuthService.verifyAdminResetOTP('01811223344', '৭৪৯২৮১');
    expect(okOtp.success).toBe(true);

    const weakReset = await teacherAuthService.resetAdminPasswordWithOTP('01811223344', '749281', '123456');
    expect(weakReset.success).toBe(false);

    const strongReset = await teacherAuthService.resetAdminPasswordWithOTP(
      '01811223344',
      '749281',
      'Headmaster#2027',
    );
    expect(strongReset.success).toBe(true);
    expect(strongReset.loginId).toBe('admin');

    const oldLogin = await teacherAuthService.unifiedLogin('admin', 'OldStrong#2026');
    expect(oldLogin.success).toBe(false);
    const newLogin = await teacherAuthService.unifiedLogin('admin', 'Headmaster#2027');
    expect(newLogin.success).toBe(true);
    expect(newLogin.role).toBe('admin');
  });

  it('sends 6-digit Teacher OTP strictly to pre-entered Active Teacher phone, blocks Inactive/unlisted phones, and refuses gateway failures', async () => {
    teacherAuthService.setAdminRecoveryPhone('01811223344');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    localStorage.setItem(
      'sms_rbac_teachers',
      JSON.stringify([
        {
          id: 'TCH-202',
          name: 'মিসেস সালমা খাতুন',
          phone: '01755667788',
          mobile: '01755667788',
          status: 'Active',
        },
        {
          id: 'TCH-203',
          name: 'সাবেক শিক্ষক',
          phone: '01799999999',
          mobile: '01799999999',
          status: 'Inactive',
        },
      ]),
    );

    // Admin phone is NOT a teacher -> rejected
    const adminOnTeacher = await teacherAuthService.sendTeacherResetOTP('01811223344');
    expect(adminOnTeacher.success).toBe(false);

    // Inactive teacher -> rejected
    const inactiveTeacher = await teacherAuthService.sendTeacherResetOTP('01799999999');
    expect(inactiveTeacher.success).toBe(false);

    // Gateway failure -> NO OTP stored
    vi.spyOn(smsService, 'sendOTP').mockResolvedValueOnce({
      success: false,
      otp: '',
      message: 'API Key missing',
      isDemoMode: false,
    });
    const failedSend = await teacherAuthService.sendTeacherResetOTP('01755667788');
    expect(failedSend.success).toBe(false);
    expect(localStorage.getItem('sms_teacher_otp_01755667788')).toBeNull();

    // Live gateway success: 6-digit OTP strictly hidden from UI payload
    const spySend = vi.spyOn(smsService, 'sendOTP').mockResolvedValueOnce({
      success: true,
      otp: '482916',
      message: 'Sent',
      isDemoMode: false,
    });
    const teacherSent = await teacherAuthService.sendTeacherResetOTP('01755667788');
    expect(teacherSent.success).toBe(true);
    expect(teacherSent.teacherName).toBe('মিসেস সালমা খাতুন');
    expect((teacherSent as Record<string, unknown>).otp).toBeUndefined();
    expect(spySend).toHaveBeenCalledWith('01755667788', 'মিসেস সালমা খাতুন', expect.any(String), 6);

    const resetRes = await teacherAuthService.resetTeacherPasswordWithOTP(
      '01755667788',
      '৪৮২৯১৬',
      'Salma@2027',
    );
    expect(resetRes.success).toBe(true);

    const loginRes = await teacherAuthService.unifiedLogin('01755667788', 'Salma@2027');
    expect(loginRes.success).toBe(true);
    expect(loginRes.role).toBe('teacher');
  });
});

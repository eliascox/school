import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  GET as otpResetGet,
  POST as otpResetPost,
  OPTIONS as otpResetOptions,
} from '../src/app/api/auth/otp-reset/route';
import {
  POST as teacherLoginPost,
  OPTIONS as teacherLoginOptions,
} from '../src/app/api/auth/teacher-login/route';
import {
  GET as smsGatewayGet,
  POST as smsGatewayPost,
  OPTIONS as smsGatewayOptions,
} from '../src/app/api/sms-gateway/route';
import { resetOtpAttemptTrackerForTests } from '../src/lib/smsGatewayServer';

describe('Vercel Serverless Routes: /api/auth/otp-reset, /api/auth/teacher-login & /api/sms-gateway', () => {
  beforeEach(() => {
    resetOtpAttemptTrackerForTests();
    vi.restoreAllMocks();
  });

  it('handles CORS OPTIONS preflight strictly for Firebase Hosting origin and blocks untrusted origins', async () => {
    const okReq = new NextRequest('https://school.vercel.app/api/auth/otp-reset', {
      method: 'OPTIONS',
      headers: { origin: 'https://bhsedu-e0906.web.app' },
    });
    const okRes = await otpResetOptions(okReq);
    expect(okRes.status).toBe(204);
    expect(okRes.headers.get('access-control-allow-origin')).toBe('https://bhsedu-e0906.web.app');

    const badReq = new NextRequest('https://school.vercel.app/api/auth/teacher-login', {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example.com' },
    });
    const badRes = await teacherLoginOptions(badReq);
    expect(badRes.headers.get('access-control-allow-origin')).toBeNull();

    const gwRes = await smsGatewayOptions(okReq);
    expect(gwRes.status).toBe(204);
  });

  it('GET /api/auth/otp-reset returns readiness status without exposing secrets', async () => {
    const req = new NextRequest('https://school.vercel.app/api/auth/otp-reset', {
      method: 'GET',
      headers: { origin: 'https://bhsedu-e0906.web.app' },
    });
    const res = await otpResetGet(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(typeof body.gatewayConfigured).toBe('boolean');
    expect(body.apiKey).toBeUndefined();
    expect(body.outboundProxySecret).toBeUndefined();
  });

  it('POST /api/auth/otp-reset fails closed (503) when no live SMS gateway is configured (zero auto-PIN)', async () => {
    const oldProvider = process.env.SMS_GATEWAY_PROVIDER;
    const oldDhaka = process.env.BULKSMSDHAKA_API_KEY;
    const oldBd = process.env.BULKSMSBD_API_KEY;
    const oldSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    process.env.SMS_GATEWAY_PROVIDER = 'demo_mode';
    process.env.BULKSMSDHAKA_API_KEY = '';
    process.env.BULKSMSBD_API_KEY = '';
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';

    try {
      const req = new NextRequest('https://school.vercel.app/api/auth/otp-reset', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'request', role: 'teacher', phone: '01812345678' }),
      });
      const res = await otpResetPost(req);
      expect(res.status).toBe(503);
      const data = (await res.json()) as Record<string, unknown>;
      expect(data.success).toBe(false);
      expect(data.otp).toBeUndefined();
      expect(data.demoOtp).toBeUndefined();
    } finally {
      process.env.SMS_GATEWAY_PROVIDER = oldProvider;
      process.env.BULKSMSDHAKA_API_KEY = oldDhaka;
      process.env.BULKSMSBD_API_KEY = oldBd;
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = oldSa;
    }
  });

  it('POST /api/auth/teacher-login rejects missing credentials cleanly', async () => {
    const req = new NextRequest('https://school.vercel.app/api/auth/teacher-login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: '', password: '' }),
    });
    const res = await teacherLoginPost(req);
    expect(res.status).toBe(400);
  });

  it('GET and POST /api/sms-gateway reject unauthenticated requests (401)', async () => {
    const getReq = new NextRequest('https://school.vercel.app/api/sms-gateway', { method: 'GET' });
    const getRes = await smsGatewayGet(getReq);
    expect(getRes.status).toBe(401);

    const postReq = new NextRequest('https://school.vercel.app/api/sms-gateway', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'demo_mode', apiKey: 'abc' }),
    });
    const postRes = await smsGatewayPost(postReq);
    expect(postRes.status).toBe(401);
  });
});

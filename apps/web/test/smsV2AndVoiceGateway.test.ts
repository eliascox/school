import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  chunkVoiceNumbers,
  evaluateSmsGatewayDelivery,
  isBangladeshVoiceQuietHours,
  parseLiveBalanceResponse,
  validateBdVoiceNumbers,
} from '@/lib/smsGatewayServer';

describe('BulkSMSDhaka v2 SMS API, Voice/IVR v1 API, Multi-Device Server Vault & Static-IP Relay v2', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('BAL-01: parseLiveBalanceResponse accurately parses BulkSMSDhaka v2, v1 comma-formatted balance, BulkSMSBD, and detects errors', () => {
    // BulkSMSDhaka v2 JSON
    const v2 = parseLiveBalanceResponse(
      'bulksmsdhaka',
      JSON.stringify({ success: true, data: { balance: 96.16, currency: 'BDT' } }),
    );
    expect(v2.ok).toBe(true);
    expect(v2.balance).toBe(96.16);
    expect(v2.currency).toBe('BDT');

    // BulkSMSDhaka v1 JSON with thousand-separator comma
    const v1 = parseLiveBalanceResponse(
      'bulksmsdhaka',
      JSON.stringify({
        Balance: '1,835.10',
        Status: '100',
        Success: 'true',
        Message: 'Successfully Done.',
      }),
    );
    expect(v1.ok).toBe(true);
    expect(v1.balance).toBe(1835.1);

    // BulkSMSBD JSON
    const bd = parseLiveBalanceResponse(
      'bulksmsbd',
      JSON.stringify({ response_code: 202, balance: '420.75' }),
    );
    expect(bd.ok).toBe(true);
    expect(bd.balance).toBe(420.75);

    // Error response MUST fail closed (never overwrite balance with 0 silently)
    const err = parseLiveBalanceResponse(
      'bulksmsdhaka',
      JSON.stringify({
        success: false,
        error: { code: 'IP_NOT_WHITELISTED', message: 'Your IP is not allowed' },
      }),
    );
    expect(err.ok).toBe(false);
    expect(err.errorCode).toBe('IP_NOT_WHITELISTED');
    expect(err.errorBn).toContain('IP');
  });

  it('EVAL-01: evaluateSmsGatewayDelivery handles BulkSMSDhaka v2 JSON & Voice v1 error codes (1020, 1021, 2001)', () => {
    const v2Ok = evaluateSmsGatewayDelivery(
      'bulksmsdhaka',
      true,
      200,
      JSON.stringify({
        success: true,
        data: { message_id: 32772, status: 'Pending', sms_count: 1, cost: 0.32 },
      }),
    );
    expect(v2Ok.delivered).toBe(true);

    const v2Low = evaluateSmsGatewayDelivery(
      'bulksmsdhaka',
      false,
      402,
      JSON.stringify({
        success: false,
        error: { code: 'INSUFFICIENT_BALANCE', message: 'Not enough balance to send this.' },
      }),
    );
    expect(v2Low.delivered).toBe(false);
    expect(v2Low.errorCode).toBe('INSUFFICIENT_BALANCE');
    expect(v2Low.userMessageBn).toContain('ব্যালেন্স');

    const voiceQuiet = evaluateSmsGatewayDelivery(
      'bulksmsdhaka',
      true,
      200,
      JSON.stringify({
        success: false,
        status: '1021',
        message: 'Requests between 10:00 PM - 8:00 AM are refused',
      }),
    );
    expect(voiceQuiet.delivered).toBe(false);
    expect(voiceQuiet.errorCode).toBe('1021');
    expect(voiceQuiet.userMessageBn).toContain('১০:০০');

    const voiceLimit = evaluateSmsGatewayDelivery(
      'bulksmsdhaka',
      true,
      200,
      JSON.stringify({ success: false, status: '1020', message: 'Max 500 numbers exceeded' }),
    );
    expect(voiceLimit.delivered).toBe(false);
    expect(voiceLimit.errorCode).toBe('1020');
  });

  it('VOICE-01: validateBdVoiceNumbers, chunkVoiceNumbers (500/batch), and isBangladeshVoiceQuietHours enforce BulkSMSDhaka Voice API rules', () => {
    const validated = validateBdVoiceNumbers([
      '০১৭১১-২২৩৩৪৪',
      '+8801812345678',
      '01711223344', // duplicate after normalization
      '01211223344', // invalid operator prefix (must be 01[3-9])
      '12345', // too short
    ]);
    expect(validated.valid).toEqual(['01711223344', '01812345678']);
    expect(validated.duplicateCount).toBe(1);
    expect(validated.invalidCount).toBe(2);

    // 550 numbers auto-chunked into [500, 50]
    const list550 = Array.from({ length: 550 }, (_, i) => `017${String(10000000 + i)}`);
    const chunks = chunkVoiceNumbers(list550, 500);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toHaveLength(500);
    expect(chunks[1]).toHaveLength(50);

    // Quiet hours: 10:00 PM - 8:00 AM Asia/Dhaka (UTC+6)
    // 2026-12-29T16:30:00Z => 22:30 BST (Quiet = true)
    expect(isBangladeshVoiceQuietHours(new Date('2026-12-29T16:30:00Z'))).toBe(true);
    // 2026-12-29T01:15:00Z => 07:15 BST (Quiet = true)
    expect(isBangladeshVoiceQuietHours(new Date('2026-12-29T01:15:00Z'))).toBe(true);
    // 2026-12-29T04:30:00Z => 10:30 BST (Quiet = false)
    expect(isBangladeshVoiceQuietHours(new Date('2026-12-29T04:30:00Z'))).toBe(false);
    // 2026-12-29T15:59:00Z => 21:59 BST (Quiet = false)
    expect(isBangladeshVoiceQuietHours(new Date('2026-12-29T15:59:00Z'))).toBe(false);
  });

  it('PROXY-01 (Route Integration): POST /api/sms-proxy/ serves cross-device v2 balance, v2 bulk SMS & v1 Voice chunking using server-saved cloud key', async () => {
    vi.resetModules();

    vi.doMock('@/lib/webApiSecurity', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/lib/webApiSecurity')>();
      return {
        ...actual,
        authorizeSmsProxyRequest: vi.fn().mockResolvedValue({ authorized: true, status: 200 }),
      };
    });

    vi.doMock('@/lib/firebaseServerAdmin', () => ({
      isServiceAccountConfigured: () => true,
      getFirestoreDocumentAdmin: vi.fn().mockResolvedValue({
        provider: 'bulksmsdhaka',
        apiKey: 'SERVER-SECRET-KEY-XYZ999',
        senderId: '1234',
        brandName: 'Boraitoli HS',
        defaultAbsentVoiceCode: '1024',
      }),
      listFirestoreCollectionAdmin: vi.fn().mockResolvedValue([]),
      patchFirestoreDocumentAdmin: vi.fn().mockResolvedValue(true),
      deleteFirestoreDocumentAdmin: vi.fn().mockResolvedValue(true),
      parseServiceAccountFromEnv: () => null,
    }));

    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('/api/v2/balance')) {
        return new Response(
          JSON.stringify({ success: true, data: { balance: 245.5, currency: 'BDT' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (String(url).includes('/api/v2/sms/bulk')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { batch_id: 91, total: 2, accepted: 2, rejected_count: 0, cost: 0.64 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (String(url).includes('/api/v1/voice')) {
        return new Response(
          JSON.stringify({ success: true, status: '100', campaign_id: 'VC-501', message: 'Queued' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('OK', { status: 200 });
    }) as unknown as typeof fetch;

    try {
      const { POST } = await import('@/app/api/sms-proxy/route');

      // 1. Live Balance (NO apiKey sent from browser — loaded from server vault!)
      const balReq = new NextRequest('https://baraitalihs.vercel.app/api/sms-proxy/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff-jwt' },
        body: JSON.stringify({ action: 'balance', provider: 'bulksmsdhaka' }),
      });
      const balRes = await POST(balReq);
      expect(balRes.status).toBe(200);
      const balData = await balRes.json();
      expect(balData.success).toBe(true);
      expect(balData.balance).toBe(245.5);
      expect(balData.currency).toBe('BDT');
      expect(calls[0].url).toBe('https://bulksmsdhaka.net/api/v2/balance');
      expect((calls[0].init?.headers as Record<string, string>)?.Authorization).toBe(
        'Bearer SERVER-SECRET-KEY-XYZ999',
      );

      // 2. Bulk SMS v2 (Bearer header + JSON body, NO key in URL!)
      const bulkReq = new NextRequest('https://baraitalihs.vercel.app/api/sms-proxy/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff-jwt' },
        body: JSON.stringify({
          action: 'sms_bulk',
          provider: 'bulksmsdhaka',
          to: ['01711223344', '01811223344'],
          message: 'আগামীকাল বিদ্যালয় খোলা থাকবে।',
        }),
      });
      const bulkRes = await POST(bulkReq);
      expect(bulkRes.status).toBe(200);
      const bulkData = await bulkRes.json();
      expect(bulkData.success).toBe(true);
      expect(calls[1].url).toBe('https://bulksmsdhaka.net/api/v2/sms/bulk');
      expect(calls[1].init?.method).toBe('POST');
      expect((calls[1].init?.headers as Record<string, string>)?.Authorization).toBe(
        'Bearer SERVER-SECRET-KEY-XYZ999',
      );

      // 3. Voice Broadcast v1 with 510 numbers => automatically chunked into 2 calls (500 + 10)
      const numbers510 = Array.from({ length: 510 }, (_, i) => `018${String(10000000 + i)}`);
      const voiceReq = new NextRequest('https://baraitalihs.vercel.app/api/sms-proxy/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff-jwt' },
        body: JSON.stringify({
          action: 'voice_send',
          voicecode: '1024',
          title: 'আজকের অনুপস্থিতি কল',
          numbers: numbers510,
          bypassQuietHoursCheck: true,
        }),
      });
      const voiceRes = await POST(voiceReq);
      expect(voiceRes.status).toBe(200);
      const voiceData = await voiceRes.json();
      expect(voiceData.success).toBe(true);
      expect(voiceData.batchCount).toBe(2);
      expect(voiceData.totalAccepted).toBe(510);
      const voiceCalls = calls.filter((c) => c.url.includes('/api/v1/voice'));
      expect(voiceCalls).toHaveLength(2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('UI-RELAY-01: Static-IP Relay v2 supports POST+Bearer+JSON and SMS/Attendance dashboards have zero mock audiences and full Voice Call UI', () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const relaySrc = fs.readFileSync(path.join(repoRoot, 'deploy/sms-relay-worker.js'), 'utf8');
    expect(relaySrc).toContain('POST');
    expect(relaySrc).toContain('authorization');
    expect(relaySrc).toContain('client.request');

    const smsPageSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/app/dashboard/sms/page.tsx'),
      'utf8',
    );
    // Zero fake mock audiences!
    expect(smsPageSrc).not.toContain('idx % 3 === 0');
    expect(smsPageSrc).not.toContain('01819000001');
    expect(smsPageSrc).toContain('VoiceBroadcastTab');
    expect(smsPageSrc).toContain('SmsGatewayCommandPanel');

    const attPageSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/app/dashboard/academic/attendance/page.tsx'),
      'utf8',
    );
    expect(attPageSrc).toContain('dispatchAbsentVoiceCalls');
    expect(attPageSrc).toContain('বাল্ক ভয়েস কল');
  });
});

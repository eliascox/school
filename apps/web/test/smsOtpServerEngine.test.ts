import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  normalizeBdPhone,
  isSafeOutboundProxyUrl,
  resolveLiveGatewayFromEnv,
  buildLiveSmsTargetUrl,
  generateSixDigitOtp,
  createSealedOtpChallenge,
  verifySealedOtpChallenge,
  dispatchOutboundGatewayRequest,
  matchPreEnteredRecipient,
  resetOtpAttemptTrackerForTests,
} from '../src/lib/smsGatewayServer';
import {
  firestoreValueToJs,
  jsToFirestoreValue,
  parseServiceAccountFromEnv,
} from '../src/lib/firebaseServerAdmin';

describe('smsGatewayServer & firebaseServerAdmin — Strict SMS-Only OTP & Relay Engine', () => {
  beforeEach(() => {
    resetOtpAttemptTrackerForTests();
    vi.restoreAllMocks();
  });

  it('normalizes Bangla digits and +880 prefixes to 11-digit BD mobile numbers', () => {
    expect(normalizeBdPhone('+8801812-345678')).toBe('01812345678');
    expect(normalizeBdPhone('০১৮১২৩৪৫৬৭৮')).toBe('01812345678');
    expect(normalizeBdPhone('8801711001122')).toBe('01711001122');
  });

  it('rejects demo_mode or missing API keys when resolving live SMS gateway config', () => {
    expect(
      resolveLiveGatewayFromEnv({
        SMS_GATEWAY_PROVIDER: 'demo_mode',
        BULKSMSDHAKA_API_KEY: 'abc123',
      } as unknown as NodeJS.ProcessEnv)
    ).toBeNull();

    expect(
      resolveLiveGatewayFromEnv({
        SMS_GATEWAY_PROVIDER: 'bulksmsdhaka',
        BULKSMSDHAKA_API_KEY: '',
      } as unknown as NodeJS.ProcessEnv)
    ).toBeNull();

    const live = resolveLiveGatewayFromEnv({
      SMS_GATEWAY_PROVIDER: 'bulksmsdhaka',
      BULKSMSDHAKA_API_KEY: 'live-api-key-999',
      SMS_SENDER_ID: '1234',
      SMS_BRAND_NAME: 'Boraitoli HS',
    } as unknown as NodeJS.ProcessEnv);
    expect(live).not.toBeNull();
    expect(live?.provider).toBe('bulksmsdhaka');
    expect(live?.apiKey).toBe('live-api-key-999');
  });

  it('builds valid live SMS gateway URLs and refuses demo_mode', () => {
    const url = buildLiveSmsTargetUrl(
      {
        provider: 'bulksmsdhaka',
        apiKey: 'KEY-1',
        senderId: '1234',
        brandName: 'BHS',
      },
      '01812345678',
      'Your BHS OTP is 482910',
      true
    );
    expect(url).toContain('https://bulksmsdhaka.net/api/otpsend?');
    expect(url).toContain('number=8801812345678');

    const bdUrl = buildLiveSmsTargetUrl(
      {
        provider: 'bulksmsbd',
        apiKey: 'BD-KEY',
        senderId: 'BHSEDU',
      },
      '01711002233',
      'Your BHS OTP is 482910',
      true
    );
    expect(bdUrl).toContain('https://bulksmsbd.net/api/smsapi?');
  });

  it('enforces SSRF protection on outboundProxyUrl and forwards via static relay cleanly', async () => {
    expect(isSafeOutboundProxyUrl('http://127.0.0.1:8080/relay')).toBe(false);
    expect(isSafeOutboundProxyUrl('https://169.254.169.254/latest')).toBe(false);
    expect(isSafeOutboundProxyUrl('https://192.168.1.10/relay')).toBe(false);
    expect(isSafeOutboundProxyUrl('http://relay.example.com/sms')).toBe(false);
    expect(isSafeOutboundProxyUrl('https://relay.boraitoli-hs.edu.bd/relay')).toBe(true);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, status: 200, text: 'SMS_SUBMITTED' }),
    });

    const res = await dispatchOutboundGatewayRequest(
      'https://bulksmsdhaka.net/api/otpsend?apikey=x',
      {
        outboundProxyUrl: 'https://relay.boraitoli-hs.edu.bd/relay',
        outboundProxySecret: 'relay-sec-123',
      },
      fetchMock as unknown as typeof fetch
    );
    expect(res.ok).toBe(true);
    expect(res.text).toBe('SMS_SUBMITTED');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://relay.boraitoli-hs.edu.bd/relay',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'x-relay-secret': 'relay-sec-123',
        }),
      })
    );

    fetchMock.mockClear();
    const blockedDirectSsrf = await dispatchOutboundGatewayRequest(
      'http://169.254.169.254/latest/meta-data/',
      undefined,
      fetchMock as unknown as typeof fetch
    );
    expect(blockedDirectSsrf.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('generates 6-digit OTPs, seals challenges without plaintext OTP, and enforces expiry, tamper & 5-attempt lockout', () => {
    const otp = generateSixDigitOtp();
    expect(otp).toMatch(/^\d{6}$/);

    const secret = 'server-otp-hmac-signing-secret-2026';
    const now = 1_750_000_000_000;
    const challenge = createSealedOtpChallenge({
      role: 'teacher',
      targetId: 'TCH-101',
      phone: '01812345678',
      otp,
      signingSecret: secret,
      nowMs: now,
    });

    // Plaintext OTP must NEVER appear anywhere inside the challenge token
    expect(challenge.token).not.toContain(otp);
    expect(Buffer.from(challenge.token.split('.')[0], 'base64url').toString('utf8')).not.toContain(otp);

    // Tampered token rejected
    const tampered = challenge.token.slice(0, -4) + 'AAAA';
    expect(
      verifySealedOtpChallenge({
        token: tampered,
        role: 'teacher',
        phone: '01812345678',
        enteredOtp: otp,
        signingSecret: secret,
        nowMs: now + 10_000,
      }).valid
    ).toBe(false);

    // Wrong phone rejected
    expect(
      verifySealedOtpChallenge({
        token: challenge.token,
        role: 'teacher',
        phone: '01799999999',
        enteredOtp: otp,
        signingSecret: secret,
        nowMs: now + 10_000,
      }).valid
    ).toBe(false);

    // Expired (> 5 minutes) rejected
    expect(
      verifySealedOtpChallenge({
        token: challenge.token,
        role: 'teacher',
        phone: '01812345678',
        enteredOtp: otp,
        signingSecret: secret,
        nowMs: now + 5 * 60 * 1000 + 1,
      }).valid
    ).toBe(false);

    // 5 wrong guesses lock out the challenge even if the 6th guess is right,
    // AND every wrong attempt MUST return `nonce` so Firestore cross-instance attempt tracking increments!
    for (let i = 0; i < 5; i++) {
      const wrong = verifySealedOtpChallenge({
        token: challenge.token,
        role: 'teacher',
        phone: '01812345678',
        enteredOtp: '000000' === otp ? '111111' : '000000',
        signingSecret: secret,
        nowMs: now + 10_000,
      });
      expect(wrong.valid).toBe(false);
      expect(wrong.nonce).toBe(challenge.nonce);
    }
    const afterLockout = verifySealedOtpChallenge({
      token: challenge.token,
      role: 'teacher',
      phone: '01812345678',
      enteredOtp: otp,
      signingSecret: secret,
      nowMs: now + 15_000,
    });
    expect(afterLockout.valid).toBe(false);

    // Fresh valid challenge verifies cleanly on correct OTP
    const fresh = createSealedOtpChallenge({
      role: 'admin',
      targetId: 'sXHTp7LN7We9PxBaeCPPhcTpoXo1',
      phone: '01811223344',
      otp: '654321',
      signingSecret: secret,
      nowMs: now,
    });
    const ok = verifySealedOtpChallenge({
      token: fresh.token,
      role: 'admin',
      phone: '01811223344',
      enteredOtp: '654321',
      signingSecret: secret,
      nowMs: now + 5_000,
    });
    expect(ok.valid).toBe(true);
    expect(ok.targetId).toBe('sXHTp7LN7We9PxBaeCPPhcTpoXo1');
  });

  it('allows ONLY pre-entered active teachers and registered admin phone for reset', () => {
    const teachers = [
      { id: 'TCH-1', name: 'রহিম স্যার', mobile: '01811112222', status: 'active' },
      { id: 'TCH-2', name: 'নিষ্ক্রিয় শিক্ষক', mobile: '01833334444', status: 'inactive' },
    ];

    // Active pre-entered teacher allowed
    const allowedTeacher = matchPreEnteredRecipient({
      role: 'teacher',
      phone: '+8801811112222',
      teachers,
      adminRecoveryPhone: '01700001111',
    });
    expect(allowedTeacher.allowed).toBe(true);
    expect(allowedTeacher.targetId).toBe('TCH-1');

    // Inactive teacher blocked
    expect(
      matchPreEnteredRecipient({
        role: 'teacher',
        phone: '01833334444',
        teachers,
        adminRecoveryPhone: '01700001111',
      }).allowed
    ).toBe(false);

    // Unlisted stranger blocked
    expect(
      matchPreEnteredRecipient({
        role: 'teacher',
        phone: '01955556666',
        teachers,
        adminRecoveryPhone: '01700001111',
      }).allowed
    ).toBe(false);

    // Admin allowed only on exact registered admin recovery phone
    expect(
      matchPreEnteredRecipient({
        role: 'admin',
        phone: '01811112222', // Teacher phone must NOT reset Admin!
        teachers,
        adminRecoveryPhone: '01700001111',
      }).allowed
    ).toBe(false);

    const allowedAdmin = matchPreEnteredRecipient({
      role: 'admin',
      phone: '01700001111',
      teachers,
      adminRecoveryPhone: '01700001111',
    });
    expect(allowedAdmin.allowed).toBe(true);
  });

  it('converts Firestore REST values bidirectionally and parses Service Account JSON from env', () => {
    const sample = {
      provider: 'bulksmsdhaka',
      balance: 250.5,
      isMasking: true,
      savedGateways: { bulksmsdhaka: { senderId: '1234' } },
      tags: ['otp', 'live'],
    };
    const encoded = jsToFirestoreValue(sample);
    expect(firestoreValueToJs(encoded)).toEqual(sample);

    const sa = parseServiceAccountFromEnv({
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        project_id: 'bhsedu-e0906',
        client_email: 'sa@bhsedu-e0906.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n',
      }),
    } as unknown as NodeJS.ProcessEnv);
    expect(sa?.projectId).toBe('bhsedu-e0906');
    expect(sa?.privateKey).toContain('\nABC\n');
  });
});

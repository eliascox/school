import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_FIREBASE_WEB_API_KEY,
  timingSafeEqualSecret,
  verifyFirebaseTokenViaRest,
  authorizeBiometricRequest,
  resolveSafeCallbackOrigin,
  requirePaymentGatewaySecret,
  authorizePaymentVerify,
  authorizeSmsProxyRequest,
  signHmacHex,
} from '../src/lib/webApiSecurity';
import { DESIGNATED_FIREBASE_ADMIN_UID } from '../src/lib/firebaseAuthCore';

describe('webApiSecurity — P0 Fail-Closed Security for Web API Routes & server.js', () => {
  describe('timingSafeEqualSecret', () => {
    it('returns true only on exact match and false on empty or mismatched secrets', () => {
      expect(timingSafeEqualSecret('', '')).toBe(false);
      expect(timingSafeEqualSecret('abc', '')).toBe(false);
      expect(timingSafeEqualSecret('', 'abc')).toBe(false);
      expect(timingSafeEqualSecret('tok-123', 'tok-124')).toBe(false);
      expect(timingSafeEqualSecret('tok-123', 'tok-1234')).toBe(false);
      expect(timingSafeEqualSecret('tok-123', 'tok-123')).toBe(true);
    });
  });

  describe('Biometric ZKTeco Fail-Closed Auth', () => {
    it('fails closed (503) on POST when ZKTECO_PUSH_TOKEN is not configured', async () => {
      const res = await authorizeBiometricRequest({
        method: 'POST',
        expectedToken: '',
        providedDeviceToken: '',
        authHeader: null,
      });
      expect(res.authorized).toBe(false);
      expect(res.status).toBe(503);
    });

    it('rejects wrong device token on POST and allows valid device token', async () => {
      const bad = await authorizeBiometricRequest({
        method: 'POST',
        expectedToken: 'zk-secret-999',
        providedDeviceToken: 'wrong',
        authHeader: null,
      });
      expect(bad.authorized).toBe(false);
      expect(bad.status).toBe(401);

      const good = await authorizeBiometricRequest({
        method: 'POST',
        expectedToken: 'zk-secret-999',
        providedDeviceToken: 'zk-secret-999',
        authHeader: null,
      });
      expect(good.authorized).toBe(true);
    });

    it('rejects unauthenticated GET (?clear=1) even if ZKTECO_PUSH_TOKEN is unset, unless verified Firebase staff bearer token provided', async () => {
      const unauth = await authorizeBiometricRequest({
        method: 'GET',
        expectedToken: '',
        providedDeviceToken: '',
        authHeader: null,
      });
      expect(unauth.authorized).toBe(false);

      const verifyFn = vi.fn().mockResolvedValue({ valid: true, uid: 'admin-1', isStaff: true });
      const authGet = await authorizeBiometricRequest({
        method: 'GET',
        expectedToken: '',
        providedDeviceToken: '',
        authHeader: 'Bearer fake.firebase.jwt',
        verifyFirebaseTokenFn: verifyFn,
      });
      expect(authGet.authorized).toBe(true);
      expect(verifyFn).toHaveBeenCalledWith('Bearer fake.firebase.jwt');
    });
  });

  describe('Payment Gateway Hardening', () => {
    it('requires explicit PAYMENT_GATEWAY_SECRET and never accepts hardcoded fallback', () => {
      expect(requirePaymentGatewaySecret('')).toEqual({
        ok: false,
        status: 503,
        error: 'PAYMENT_GATEWAY_SECRET is not configured on server.',
      });
      expect(requirePaymentGatewaySecret('sms-local-gateway-verify-2026').ok).toBe(false);
      expect(requirePaymentGatewaySecret('real-32-byte-prod-secret-value')).toEqual({
        ok: true,
        secret: 'real-32-byte-prod-secret-value',
      });
    });

    it('blocks open redirect callbackOrigin values outside allowlist', () => {
      expect(resolveSafeCallbackOrigin('https://evil-phish.example.com', 'http://localhost:3000')).toEqual({
        ok: false,
        status: 400,
        error: 'Untrusted callbackOrigin rejected.',
      });
      expect(resolveSafeCallbackOrigin('javascript:alert(1)', 'http://localhost:3000').ok).toBe(false);
      expect(resolveSafeCallbackOrigin('https://bhsedu-e0906.web.app', 'http://localhost:3000')).toEqual({
        ok: true,
        origin: 'https://bhsedu-e0906.web.app',
      });
      expect(resolveSafeCallbackOrigin('http://localhost:3000', 'http://localhost:3000')).toEqual({
        ok: true,
        origin: 'http://localhost:3000',
      });
    });

    it('rejects unauthenticated payment verification forgery and permits authorized staff or valid sandbox challenge', async () => {
      const secret = 'real-32-byte-prod-secret-value';
      const unauth = await authorizePaymentVerify({
        authHeader: null,
        providedPaymentSecret: null,
        configuredSecret: secret,
        sandboxModeEnabled: false,
        provider: 'bKash',
        studentId: 'STU-1',
        amount: 500,
        trxId: 'TRX123456',
      });
      expect(unauth.authorized).toBe(false);
      expect(unauth.status).toBe(401);

      // Even in sandbox mode, an arbitrary trxId without matching HMAC signature is blocked
      const forgedSandbox = await authorizePaymentVerify({
        authHeader: null,
        providedPaymentSecret: null,
        configuredSecret: secret,
        sandboxModeEnabled: true,
        provider: 'bKash',
        studentId: 'STU-1',
        amount: 500,
        trxId: 'TRX123456',
        checkoutSignature: 'FORGED',
      });
      expect(forgedSandbox.authorized).toBe(false);

      const validSig = signHmacHex(secret, ['bKash', 'STU-1', 500, 'TRX123456'].join('|'));
      const validSandbox = await authorizePaymentVerify({
        authHeader: null,
        providedPaymentSecret: null,
        configuredSecret: secret,
        sandboxModeEnabled: true,
        provider: 'bKash',
        studentId: 'STU-1',
        amount: 500,
        trxId: 'TRX123456',
        checkoutSignature: validSig,
      });
      expect(validSandbox.authorized).toBe(true);
    });
  });

  describe('SMS Proxy Auth & Method Guard', () => {
    it('rejects HTTP GET (405) and unauthenticated POST requests', async () => {
      const getAttempt = await authorizeSmsProxyRequest({
        method: 'GET',
        configuredSecret: 'sms-sec',
        providedSecret: 'sms-sec',
        authHeader: null,
      });
      expect(getAttempt.authorized).toBe(false);
      expect(getAttempt.status).toBe(405);

      const anonPost = await authorizeSmsProxyRequest({
        method: 'POST',
        configuredSecret: 'sms-sec',
        providedSecret: '',
        authHeader: null,
      });
      expect(anonPost.authorized).toBe(false);
      expect(anonPost.status).toBe(401);

      const staffPost = await authorizeSmsProxyRequest({
        method: 'POST',
        configuredSecret: 'sms-sec',
        providedSecret: '',
        authHeader: 'Bearer valid.staff.token',
        verifyFirebaseTokenFn: vi.fn().mockResolvedValue({ valid: true, uid: 's1', isStaff: true }),
      });
      expect(staffPost.authorized).toBe(true);
    });

    it('verifyFirebaseTokenViaRest uses public Firebase Web API key fallback when NEXT_PUBLIC_FIREBASE_API_KEY is unset on server', async () => {
      const prevNextKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
      const prevWebKey = process.env.FIREBASE_WEB_API_KEY;
      delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
      delete process.env.FIREBASE_WEB_API_KEY;

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            users: [
              {
                localId: DESIGNATED_FIREBASE_ADMIN_UID,
                email: 'admin@baraitalihs.edu.bd',
                emailVerified: true,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      try {
        const res = await verifyFirebaseTokenViaRest('Bearer header.payload_token_1234567890.signature');
        expect(res.valid).toBe(true);
        expect(res.isSuperAdmin).toBe(true);
        expect(res.isAdmin).toBe(true);
        expect(res.isStaff).toBe(true);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(String(fetchSpy.mock.calls[0][0])).toContain(
          `accounts:lookup?key=${encodeURIComponent(DEFAULT_FIREBASE_WEB_API_KEY)}`
        );
      } finally {
        fetchSpy.mockRestore();
        if (prevNextKey !== undefined) process.env.NEXT_PUBLIC_FIREBASE_API_KEY = prevNextKey;
        if (prevWebKey !== undefined) process.env.FIREBASE_WEB_API_KEY = prevWebKey;
      }
    });
  });

  describe('server.js & route.ts Security Parity', () => {
    it('removes hardcoded payment secret and fail-open biometric bypass in server.js and route.ts', () => {
      const webRoot = process.cwd();
      const serverJs = fs.readFileSync(path.join(webRoot, 'server.js'), 'utf8');
      const paymentRoute = fs.readFileSync(path.join(webRoot, 'src/app/api/payment-gateway/route.ts'), 'utf8');
      const bioRoute = fs.readFileSync(path.join(webRoot, 'src/app/api/biometric/zkteco-push/route.ts'), 'utf8');
      const smsRoute = fs.readFileSync(path.join(webRoot, 'src/app/api/sms-proxy/route.ts'), 'utf8');

      expect(serverJs).not.toContain('sms-local-gateway-verify-2026');
      expect(paymentRoute).not.toContain('sms-local-gateway-verify-2026');
      expect(bioRoute).not.toContain('if (!expectedToken) return true;');
      expect(serverJs).not.toContain('if (expectedToken && providedToken !== expectedToken)');
      expect(smsRoute).toContain('authorizeSmsProxyRequest');
      expect(serverJs).toContain(DEFAULT_FIREBASE_WEB_API_KEY);
      expect(serverJs).toContain("role === 'accounts'");
    });
  });
});

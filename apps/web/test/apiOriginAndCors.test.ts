import { describe, it, expect } from 'vitest';
import {
  isTrustedApiBackendUrl,
  resolveApiBaseUrl,
  buildApiUrl,
  canSendAuthTokenToUrl,
} from '../src/lib/apiOrigin';
import { buildCorsHeaders } from '../src/lib/webApiSecurity';

describe('apiOrigin & Cross-Origin Vercel <-> Firebase Hosting Bridge', () => {
  describe('isTrustedApiBackendUrl', () => {
    it('accepts valid HTTPS origins and localhost dev origins only', () => {
      expect(isTrustedApiBackendUrl('https://bhs-schoolpro.vercel.app')).toBe(true);
      expect(isTrustedApiBackendUrl('https://api.boraitoli-hs.edu.bd/')).toBe(true);
      expect(isTrustedApiBackendUrl('http://localhost:3000')).toBe(true);
      expect(isTrustedApiBackendUrl('http://127.0.0.1:3000')).toBe(true);
    });

    it('rejects insecure HTTP remote URLs, private SSRF IPs, paths, or malformed strings', () => {
      expect(isTrustedApiBackendUrl('')).toBe(false);
      expect(isTrustedApiBackendUrl('http://evil.example.com')).toBe(false);
      expect(isTrustedApiBackendUrl('https://169.254.169.254')).toBe(false);
      expect(isTrustedApiBackendUrl('https://10.0.0.5')).toBe(false);
      expect(isTrustedApiBackendUrl('https://bhs-schoolpro.vercel.app/api/evil')).toBe(false);
      expect(isTrustedApiBackendUrl('javascript:alert(1)')).toBe(false);
    });
  });

  describe('resolveApiBaseUrl & buildApiUrl', () => {
    it('routes Firebase Hosting origins to configured Vercel backend URL', () => {
      const base = resolveApiBaseUrl({
        currentOrigin: 'https://bhsedu-e0906.web.app',
        envBackendUrl: 'https://bhs-schoolpro.vercel.app/',
      });
      expect(base).toBe('https://bhs-schoolpro.vercel.app');
      expect(
        buildApiUrl('/api/auth/otp-reset', {
          currentOrigin: 'https://bhsedu-e0906.web.app',
          envBackendUrl: 'https://bhs-schoolpro.vercel.app/',
        })
      ).toBe('https://bhs-schoolpro.vercel.app/api/auth/otp-reset');
    });

    it('falls back to validated settingsBackendUrl on Firebase Hosting when env is unset', () => {
      const url = buildApiUrl('/api/sms-proxy', {
        currentOrigin: 'https://bhsedu-e0906.firebaseapp.com',
        envBackendUrl: '',
        settingsBackendUrl: 'https://school-api.vercel.app',
      });
      expect(url).toBe('https://school-api.vercel.app/api/sms-proxy');
    });

    it('uses same-origin relative path on Vercel or localhost when no explicit override is forced', () => {
      expect(
        buildApiUrl('/api/auth/otp-reset', {
          currentOrigin: 'https://bhs-schoolpro.vercel.app',
          envBackendUrl: '',
          settingsBackendUrl: 'https://other.vercel.app',
        })
      ).toBe('/api/auth/otp-reset');

      expect(
        buildApiUrl('/api/sms-proxy', {
          currentOrigin: 'http://localhost:3000',
          envBackendUrl: '',
          settingsBackendUrl: 'https://bhs-schoolpro.vercel.app',
        })
      ).toBe('/api/sms-proxy');
    });
  });

  describe('canSendAuthTokenToUrl', () => {
    it('permits relative, same-origin, or explicitly trusted backend URLs and blocks arbitrary hosts', () => {
      expect(canSendAuthTokenToUrl('/api/sms-proxy', 'https://bhsedu-e0906.web.app')).toBe(true);
      expect(
        canSendAuthTokenToUrl(
          'https://bhs-schoolpro.vercel.app/api/sms-proxy',
          'https://bhsedu-e0906.web.app',
          'https://bhs-schoolpro.vercel.app'
        )
      ).toBe(true);
      expect(
        canSendAuthTokenToUrl(
          'https://attacker.vercel.app/api/sms-proxy',
          'https://bhsedu-e0906.web.app',
          'https://bhs-schoolpro.vercel.app'
        )
      ).toBe(false);
    });
  });

  describe('buildCorsHeaders', () => {
    it('allows Firebase Hosting and localhost origins and omits ACAO for untrusted origins', () => {
      const allowed = buildCorsHeaders('https://bhsedu-e0906.web.app');
      expect(allowed['Access-Control-Allow-Origin']).toBe('https://bhsedu-e0906.web.app');
      expect(allowed['Vary']).toBe('Origin');

      const allowedFb = buildCorsHeaders('https://bhsedu-e0906.firebaseapp.com');
      expect(allowedFb['Access-Control-Allow-Origin']).toBe('https://bhsedu-e0906.firebaseapp.com');

      const blocked = buildCorsHeaders('https://evil-phishing.example.com');
      expect(blocked['Access-Control-Allow-Origin']).toBeUndefined();
    });
  });
});

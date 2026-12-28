import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveApiBaseUrl,
  buildApiUrl,
  DEFAULT_PRODUCTION_API_ORIGIN,
} from '../src/lib/apiOrigin';
import { shouldShowPwaInstallPrompt } from '../src/lib/pwaInstallUtils';

describe('BHS APP Login, PWA Install & Offline Fallback Fix', () => {
  it('routes static Firebase / legacy BHS APK origins to baraitalihs.vercel.app by default instead of 404', () => {
    expect(DEFAULT_PRODUCTION_API_ORIGIN).toBe('https://baraitalihs.vercel.app');
    expect(
      resolveApiBaseUrl({
        currentOrigin: 'https://bhsedu-e0906.firebaseapp.com',
        envBackendUrl: '',
        settingsBackendUrl: '',
      })
    ).toBe('https://baraitalihs.vercel.app');

    expect(
      buildApiUrl('/api/auth/staff-login', {
        currentOrigin: 'https://bhsedu-e0906.firebaseapp.com',
        envBackendUrl: '',
        settingsBackendUrl: '',
      })
    ).toBe('https://baraitalihs.vercel.app/api/auth/staff-login');
  });

  it('keeps same-origin relative paths when already running on baraitalihs.vercel.app', () => {
    expect(
      resolveApiBaseUrl({
        currentOrigin: 'https://baraitalihs.vercel.app',
        envBackendUrl: '',
        settingsBackendUrl: '',
      })
    ).toBe('');
  });

  it('configures manifest.json with separate any and maskable PNG icons and /mobile-app/ start_url', () => {
    const manifestPath = path.resolve(__dirname, '../public/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      id?: string;
      start_url?: string;
      display?: string;
      icons?: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };

    expect(manifest.id).toBe('/mobile-app/');
    expect(manifest.start_url).toBe('/mobile-app/');
    expect(manifest.display).toBe('standalone');

    const icons = manifest.icons || [];
    expect(icons.some((i) => i.src === '/icons/icon-192x192.png' && i.type === 'image/png' && i.purpose === 'any')).toBe(true);
    expect(icons.some((i) => i.src === '/icons/icon-512x512.png' && i.type === 'image/png' && i.purpose === 'any')).toBe(true);
    expect(icons.some((i) => i.src === '/icons/icon-maskable-512x512.png' && i.type === 'image/png' && i.purpose === 'maskable')).toBe(true);
  });

  it('ships valid sw.js v7 that never intercepts /api/ or /_next/ and falls back to /mobile-app/', () => {
    const swPath = path.resolve(__dirname, '../public/sw.js');
    const sw = fs.readFileSync(swPath, 'utf8');
    expect(sw).toContain('schoolpro-static-v7');
    expect(sw).toContain('/mobile-app/');
    expect(sw).toContain("url.pathname.startsWith('/api/')");
    expect(sw).toContain("url.pathname.startsWith('/_next/')");
  });

  it('hides install banner inside standalone PWA or native BHSApp/ WebView', () => {
    expect(
      shouldShowPwaInstallPrompt({
        isStandalone: true,
        userAgent: 'Mozilla/5.0 Android',
      })
    ).toBe(false);
    expect(
      shouldShowPwaInstallPrompt({
        isStandalone: false,
        userAgent: 'Mozilla/5.0 Linux Android BHSApp/3.4.0 Mobile Safari/537.36',
      })
    ).toBe(false);
    expect(
      shouldShowPwaInstallPrompt({
        isStandalone: false,
        userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36',
      })
    ).toBe(true);
  });
});

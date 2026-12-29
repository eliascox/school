import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveApiBaseUrl,
  buildApiUrl,
  DEFAULT_PRODUCTION_API_ORIGIN,
} from '../src/lib/apiOrigin';
import { shouldShowPwaInstallPrompt } from '../src/lib/pwaInstallUtils';
import {
  DEFAULT_MOBILE_APP_CONFIG,
  normalizeMobileAppConfig,
} from '../src/services/landingPageService';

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

  it('ships valid sw.js v9 with SKIP_WAITING auto-update that never intercepts /api/, /_next/, or /app-version.json and falls back to /mobile-app/', () => {
    const swPath = path.resolve(__dirname, '../public/sw.js');
    const sw = fs.readFileSync(swPath, 'utf8');
    expect(sw).toContain('schoolpro-static-v9');
    expect(sw).toContain('SKIP_WAITING');
    expect(sw).toContain('/mobile-app/');
    expect(sw).toContain("url.pathname.startsWith('/api/')");
    expect(sw).toContain("url.pathname.startsWith('/_next/')");
    expect(sw).toContain("url.pathname === '/app-version.json'");
  });

  it('removes all landing page (href="/") links from the mobile app login and shell', () => {
    const loginView = fs.readFileSync(
      path.resolve(__dirname, '../src/components/mobile-app/MobileAppLoginView.tsx'),
      'utf8'
    );
    const mobilePage = fs.readFileSync(
      path.resolve(__dirname, '../src/app/mobile-app/page.tsx'),
      'utf8'
    );
    expect(loginView).not.toContain('href="/"');
    expect(mobilePage).not.toContain('href="/"');
    expect(mobilePage).toContain('AppAutoUpdateWatcher');
  });

  it('renders full teacher class schedule card (not truncated to 2 periods) even on off-days', () => {
    const teacherHome = fs.readFileSync(
      path.resolve(__dirname, '../src/components/mobile-app/TeacherDashboardHome.tsx'),
      'utf8'
    );
    expect(teacherHome).toContain('আজকের ক্লাস সিডিউল');
    expect(teacherHome).toContain('সাপ্তাহিক সিডিউল');
    expect(teacherHome).not.toContain('myTodayRoutines.slice(0, 2)');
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

  it('auto-migrates stale legacy v1.2.0 / 18.4 MB mobileApp metadata while preserving custom edits', () => {
    const migrated = normalizeMobileAppConfig({
      version: '১.২.০ (v1.2.0)',
      fileSize: '১৮.৪ মেগাবাইট (18.4 MB)',
      releaseDate: 'অক্টোবর ২০২৬',
      apkDownloadUrl: '/downloads/school-app.apk',
    });
    expect(migrated.version).toBe(DEFAULT_MOBILE_APP_CONFIG.version);
    expect(migrated.fileSize).toBe(DEFAULT_MOBILE_APP_CONFIG.fileSize);
    expect(migrated.apkDownloadUrl).toBe('/downloads/bhs-app.apk');

    const custom = normalizeMobileAppConfig({
      version: '৪.০.০ (v4.0.0)',
      fileSize: '৫.২ MB',
    });
    expect(custom.version).toBe('৪.০.০ (v4.0.0)');
    expect(custom.fileSize).toBe('৫.২ MB');
  });
});

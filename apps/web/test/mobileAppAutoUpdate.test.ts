import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseInstalledApkVersionCode,
  shouldTriggerOtaReload,
  isNewerApkAvailable,
  stripBom,
  BHS_APP_WEB_VERSION,
} from '@/lib/appUpdateUtils';

const VALID_SHA256 =
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

describe('BHS APP Auto-Update Architecture (Web OTA + Native APK Self-Updater)', () => {
  it('OTA-01: parseInstalledApkVersionCode resolves native bridge, parenthesized UA, legacy BHSApp UA, and returns null for browsers', () => {
    // 1. Native bridge takes highest priority
    expect(
      parseInstalledApkVersionCode('Mozilla/5.0 Android BHSApp/3.6.0(11)', 11),
    ).toBe(11);
    expect(parseInstalledApkVersionCode('Mozilla/5.0 Chrome/131.0', 12)).toBe(12);

    // 2. User-Agent with explicit versionCode in parentheses
    expect(
      parseInstalledApkVersionCode(
        'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 BHSApp/3.6.0(11)',
      ),
    ).toBe(11);
    expect(
      parseInstalledApkVersionCode('Mozilla/5.0 Android BHSApp/4.0.0(15)'),
    ).toBe(15);

    // 3. Legacy BHSApp APKs without parenthesized versionCode still detected for 1-tap upgrade prompt
    expect(parseInstalledApkVersionCode('Mozilla/5.0 Android BHSApp/3.5.1')).toBe(10);
    expect(parseInstalledApkVersionCode('Mozilla/5.0 Android BHSApp/3.5.0')).toBe(9);
    expect(parseInstalledApkVersionCode('Mozilla/5.0 Android BHSApp/3.4.0')).toBe(8);

    // 4. Regular mobile/desktop browsers return null (PWA mode, not native APK)
    expect(
      parseInstalledApkVersionCode(
        'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36',
      ),
    ).toBeNull();
    expect(parseInstalledApkVersionCode('')).toBeNull();
  });

  it('OTA-02: shouldTriggerOtaReload auto-reloads cleanly on new buildId, protects unsaved marks, and breaks reload loops', () => {
    // Identical or missing buildIds -> no reload
    expect(
      shouldTriggerOtaReload({
        currentBuildId: '20261229-abc1234',
        remoteBuildId: '20261229-abc1234',
        hasUnsavedChanges: false,
      }),
    ).toBe('none');
    expect(
      shouldTriggerOtaReload({
        currentBuildId: '',
        remoteBuildId: '20261229-def5678',
        hasUnsavedChanges: false,
      }),
    ).toBe('none');

    // New deployment with clean state -> silent 0-tap auto-reload
    expect(
      shouldTriggerOtaReload({
        currentBuildId: '20261229-abc1234',
        remoteBuildId: '20261229-def5678',
        lastReloadedBuildId: null,
        hasUnsavedChanges: false,
      }),
    ).toBe('auto-reload');

    // Teacher has unsaved marks -> NEVER lose data, show banner instead
    expect(
      shouldTriggerOtaReload({
        currentBuildId: '20261229-abc1234',
        remoteBuildId: '20261229-def5678',
        lastReloadedBuildId: null,
        hasUnsavedChanges: true,
      }),
    ).toBe('banner-only');

    // Loop-breaker: if we already reloaded once for this remoteBuildId, fall back to banner
    expect(
      shouldTriggerOtaReload({
        currentBuildId: '20261229-abc1234',
        remoteBuildId: '20261229-def5678',
        lastReloadedBuildId: '20261229-def5678',
        hasUnsavedChanges: false,
      }),
    ).toBe('banner-only');
  });

  it('APK-UPD-01: isNewerApkAvailable compares versionCode and fails closed when SHA-256 is missing or malformed', () => {
    expect(
      isNewerApkAvailable({
        installedVersionCode: 10,
        remoteMeta: {
          version: '3.6.0',
          versionCode: 11,
          sha256: VALID_SHA256,
        },
      }),
    ).toBe(true);

    // Same or older versionCode -> false
    expect(
      isNewerApkAvailable({
        installedVersionCode: 11,
        remoteMeta: {
          version: '3.6.0',
          versionCode: 11,
          sha256: VALID_SHA256,
        },
      }),
    ).toBe(false);

    // Fail-closed: missing or invalid SHA-256 MUST return false
    expect(
      isNewerApkAvailable({
        installedVersionCode: 10,
        remoteMeta: {
          version: '3.6.0',
          versionCode: 11,
          sha256: '',
        },
      }),
    ).toBe(false);
    expect(
      isNewerApkAvailable({
        installedVersionCode: 10,
        remoteMeta: {
          version: '3.6.0',
          versionCode: 11,
          sha256: 'not-a-valid-sha',
        },
      }),
    ).toBe(false);

    // Browser (null installedVersionCode) -> false
    expect(
      isNewerApkAvailable({
        installedVersionCode: null,
        remoteMeta: {
          version: '3.6.0',
          versionCode: 11,
          sha256: VALID_SHA256,
        },
      }),
    ).toBe(false);

    expect(stripBom('\uFEFF{"version":"3.6.0"}')).toBe('{"version":"3.6.0"}');
    expect(BHS_APP_WEB_VERSION).toBe('3.6.0');
  });

  it('SEC-01: Native Android APK v3.6.0 wires scoped FileProvider, SHA-256 fail-closed updater, trusted-origin bridge & BOM-free metadata', () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const manifest = fs.readFileSync(
      path.join(repoRoot, 'android_apk_build/AndroidManifest.xml'),
      'utf8',
    );
    const mainActivity = fs.readFileSync(
      path.join(repoRoot, 'android_apk_build/src/bd/edu/school/bhsapp/MainActivity.java'),
      'utf8',
    );
    const fileProvider = fs.readFileSync(
      path.join(repoRoot, 'android_apk_build/src/bd/edu/school/bhsapp/BhsApkFileProvider.java'),
      'utf8',
    );
    const buildApkPs1 = fs.readFileSync(
      path.join(repoRoot, 'android_apk_build/build_apk.ps1'),
      'utf8',
    );

    // Manifest checks
    expect(manifest).toContain('android:versionCode="11"');
    expect(manifest).toContain('android:versionName="3.6.0"');
    expect(manifest).toContain('android.permission.REQUEST_INSTALL_PACKAGES');
    expect(manifest).toContain('android:name=".BhsApkFileProvider"');
    expect(manifest).toContain('android:authorities="bd.edu.school.bhsapp.apkprovider"');
    expect(manifest).toContain('android:exported="false"');
    expect(manifest).toContain('android:grantUriPermissions="true"');

    // Scoped FileProvider security checks
    expect(fileProvider).toContain('bd.edu.school.bhsapp.apkprovider');
    expect(fileProvider).toContain('MODE_READ_ONLY');
    expect(fileProvider).toContain('bhs-app-update.apk');
    expect(fileProvider).toContain('SecurityException');

    // MainActivity native updater & JS bridge security checks
    expect(mainActivity).toContain('BHSApp/3.6.0(11)');
    expect(mainActivity).toContain('BhsNativeBridge');
    expect(mainActivity).toContain('MessageDigest.getInstance("SHA-256")');
    expect(mainActivity).toContain('canRequestPackageInstalls()');
    expect(mainActivity).toContain('ACTION_MANAGE_UNKNOWN_APP_SOURCES');
    expect(mainActivity).toContain('\\uFEFF');
    expect(mainActivity).toContain('clearCache(true)');

    // build_apk.ps1 compiles BhsApkFileProvider and writes BOM-free UTF-8 JSON
    expect(buildApkPs1).toContain('BhsApkFileProvider.java');
    expect(buildApkPs1).toContain('UTF8Encoding($false)');
  });

  it('BUILD-01: build.mjs generates /app-version.json + NEXT_PUBLIC_APP_BUILD_ID, vercel.json & sw.js prevent caching update manifests', () => {
    const webRoot = path.resolve(__dirname, '..');
    const buildMjs = fs.readFileSync(path.join(webRoot, 'scripts/build.mjs'), 'utf8');
    const vercelJson = fs.readFileSync(path.join(webRoot, 'vercel.json'), 'utf8');
    const swJs = fs.readFileSync(path.join(webRoot, 'public/sw.js'), 'utf8');
    const watcherSrc = fs.readFileSync(
      path.join(webRoot, 'src/components/mobile-app/AppAutoUpdateWatcher.tsx'),
      'utf8',
    );
    const mobilePageSrc = fs.readFileSync(
      path.join(webRoot, 'src/app/mobile-app/page.tsx'),
      'utf8',
    );
    const rootPkg = JSON.parse(
      fs.readFileSync(path.resolve(webRoot, '../../package.json'), 'utf8'),
    ) as { scripts?: Record<string, string> };

    expect(buildMjs).toContain('app-version.json');
    expect(buildMjs).toContain('NEXT_PUBLIC_APP_BUILD_ID');

    expect(vercelJson).toContain('/app-version.json');
    expect(vercelJson).toContain('/downloads/bhs-app-meta.json');
    expect(vercelJson).toContain('/mobile-app/(.*)');

    expect(swJs).toContain("url.pathname === '/app-version.json'");
    expect(swJs).toContain("url.pathname.startsWith('/downloads/')");

    expect(watcherSrc).toContain('/app-version.json');
    expect(watcherSrc).toContain('/downloads/bhs-app-meta.json');
    expect(watcherSrc).toContain('hasUnsavedChanges');
    expect(watcherSrc).toContain('startNativeApkUpdate');

    expect(mobilePageSrc).toContain('hasUnsavedChanges={adminHasUnsavedMarks || teacherHasUnsavedMarks}');
    expect(rootPkg.scripts?.['release:mobile-apk']).toBeTruthy();
  });
});

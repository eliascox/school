export interface AppVersionManifest {
  buildId: string;
  builtAt?: string;
  webVersion?: string;
}

export interface ApkMetaManifest {
  version: string;
  versionCode: number;
  fileName?: string;
  sizeBytes?: number;
  sizeLabel?: string;
  sha256?: string;
  updatedAt?: string;
}

export interface BhsNativeBridgeApi {
  getAppVersionCode?: () => number;
  getAppVersionName?: () => string;
  clearWebCache?: () => void;
  startNativeApkUpdate?: () => void;
}

export const BHS_APP_WEB_VERSION = process.env.NEXT_PUBLIC_APP_WEB_VERSION || '3.6.1';
export const BHS_APP_BUILD_ID = process.env.NEXT_PUBLIC_APP_BUILD_ID || '';
export const OTA_LAST_RELOADED_KEY = 'bhs_ota_last_reloaded_build_id';
export const MANUAL_UPDATE_CHECK_EVENT = 'bhs:manual-update-check';
export const UPDATE_CHECK_RESULT_EVENT = 'bhs:update-check-result';

export type OtaReloadDecision = 'none' | 'auto-reload' | 'banner-only';

export type ManualUpdateCheckOutcome =
  | { status: 'up-to-date'; version: string; buildId: string }
  | { status: 'web-update-applying'; buildId: string }
  | { status: 'web-update-ready'; buildId: string; deferredForUnsaved: boolean }
  | { status: 'apk-update-ready'; version: string; versionCode: number; sizeLabel?: string }
  | { status: 'offline' }
  | { status: 'error' };

const LEGACY_BHS_APP_VERSION_CODES: Record<string, number> = {
  '3.6.0': 11,
  '3.5.1': 10,
  '3.5.0': 9,
  '3.4.0': 8,
  '3.3.0': 7,
  '3.2.0': 6,
  '3.1.0': 5,
  '3.0.0': 5,
  '3.0': 5,
};

const SHA256_HEX_RE = /^[a-fA-F0-9]{64}$/;

export function stripBom(raw: string): string {
  return raw.replace(/^\uFEFF/, '');
}

export function getBhsNativeBridge(): BhsNativeBridgeApi | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & { BhsNativeBridge?: BhsNativeBridgeApi };
  return win.BhsNativeBridge || null;
}

/**
 * Resolves the installed Android APK versionCode from:
 * 1) window.BhsNativeBridge.getAppVersionCode() (v3.6.0+),
 * 2) User-Agent `BHSApp/3.6.0(11)` parenthesized code, or
 * 3) Legacy `BHSApp/3.5.x` User-Agent mapping so older APKs still receive upgrade alerts.
 * Returns `null` when running in a standard browser / PWA (not inside the Android APK).
 */
export function parseInstalledApkVersionCode(
  userAgent?: string,
  bridgeVersionCode?: number | null,
): number | null {
  if (
    typeof bridgeVersionCode === 'number' &&
    Number.isFinite(bridgeVersionCode) &&
    bridgeVersionCode > 0
  ) {
    return Math.floor(bridgeVersionCode);
  }

  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';

  if (!ua) return null;

  const withCode = ua.match(/BHSApp\/\d+(?:\.\d+)*\((\d+)\)/i);
  if (withCode && withCode[1]) {
    const parsed = parseInt(withCode[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const legacyMatch = ua.match(/BHSApp\/(\d+(?:\.\d+)*)/i);
  if (legacyMatch && legacyMatch[1]) {
    const known = LEGACY_BHS_APP_VERSION_CODES[legacyMatch[1]];
    return known || 1;
  }

  return null;
}

export function shouldTriggerOtaReload(params: {
  currentBuildId: string;
  remoteBuildId: string;
  lastReloadedBuildId?: string | null;
  hasUnsavedChanges: boolean;
}): OtaReloadDecision {
  const current = String(params.currentBuildId || '').trim();
  const remote = String(params.remoteBuildId || '').trim();
  if (!current || !remote || current === remote) {
    return 'none';
  }
  if (params.hasUnsavedChanges) {
    return 'banner-only';
  }
  const lastReloaded = String(params.lastReloadedBuildId || '').trim();
  if (lastReloaded && lastReloaded === remote) {
    return 'banner-only';
  }
  return 'auto-reload';
}

export function isNewerApkAvailable(params: {
  installedVersionCode: number | null;
  remoteMeta: ApkMetaManifest | null;
}): boolean {
  const { installedVersionCode, remoteMeta } = params;
  if (
    installedVersionCode === null ||
    !Number.isFinite(installedVersionCode) ||
    installedVersionCode <= 0
  ) {
    return false;
  }
  if (!remoteMeta) return false;
  const remoteCode = Number(remoteMeta.versionCode);
  const remoteVersion = String(remoteMeta.version || '').trim();
  const sha256 = String(remoteMeta.sha256 || '').trim();

  if (!Number.isInteger(remoteCode) || remoteCode <= installedVersionCode) {
    return false;
  }
  if (!remoteVersion) return false;
  // Fail-closed: never advertise or initiate an APK update without a valid SHA-256 digest
  if (!SHA256_HEX_RE.test(sha256)) {
    return false;
  }
  return true;
}

export async function clearClientAppCaches(): Promise<void> {
  try {
    getBhsNativeBridge()?.clearWebCache?.();
  } catch {
    // Ignore bridge unavailability
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('schoolpro-dynamic'))
          .map((key) => window.caches.delete(key)),
      );
    } catch {
      // Ignore private-mode CacheStorage restrictions
    }
  }
}

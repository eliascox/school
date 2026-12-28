/**
 * Cross-origin API origin resolver for connecting static Firebase Hosting
 * (`bhsedu-e0906.web.app` / `bhsedu-e0906.firebaseapp.com`) cleanly to the
 * Next.js Vercel serverless backend (`/api/*`) without leaking Bearer tokens
 * to untrusted hosts.
 */

const PRIVATE_HOST_REGEX =
  /^(10\.|192\.168\.|169\.254\.|100\.64\.|172\.(1[6-9]|2\d|3[0-1])\.|0\.0\.0\.0|::1|fc00:|fd00:|fe80:)/i;

/** Default live Vercel Next.js API backend used by static Firebase Hosting & built-in BHS APP APK origins. */
export const DEFAULT_PRODUCTION_API_ORIGIN = 'https://baraitalihs.vercel.app';

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '127.0.0.1';
}

function isStaticFirebaseOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    return host.endsWith('.web.app') || host.endsWith('.firebaseapp.com');
  } catch {
    return false;
  }
}

export function isTrustedApiBackendUrl(rawUrl: string | null | undefined): boolean {
  const candidate = (rawUrl || '').trim();
  if (!candidate || candidate.length > 200) return false;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return false;
  }

  // Disallow path/query/hash so callers can only specify a clean origin
  if (
    (parsed.pathname && parsed.pathname !== '/') ||
    parsed.search ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  ) {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) return false;

  if (parsed.protocol === 'http:') {
    return isLoopbackHost(hostname);
  }

  if (parsed.protocol !== 'https:') {
    return false;
  }

  if (isLoopbackHost(hostname) || PRIVATE_HOST_REGEX.test(hostname)) {
    return false;
  }

  return hostname.includes('.');
}

function readSavedSettingsBackendUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = localStorage.getItem('sms_school_settings');
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { apiBackendUrl?: unknown };
    return typeof parsed?.apiBackendUrl === 'string' ? parsed.apiBackendUrl.trim() : '';
  } catch {
    return '';
  }
}

export interface ApiOriginOptions {
  currentOrigin?: string;
  envBackendUrl?: string;
  settingsBackendUrl?: string;
}

export function resolveApiBaseUrl(options: ApiOriginOptions = {}): string {
  const currentOrigin =
    options.currentOrigin ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  const envBackend =
    options.envBackendUrl !== undefined
      ? options.envBackendUrl
      : process.env.NEXT_PUBLIC_API_BACKEND_URL || '';
  const settingsBackend =
    options.settingsBackendUrl !== undefined
      ? options.settingsBackendUrl
      : readSavedSettingsBackendUrl();

  const cleanEnv = envBackend.trim().replace(/\/+$/, '');
  const cleanSettings = settingsBackend.trim().replace(/\/+$/, '');

  // Explicit env override always wins when valid
  if (cleanEnv && isTrustedApiBackendUrl(cleanEnv)) {
    if (currentOrigin && cleanEnv === currentOrigin.replace(/\/+$/, '')) {
      return '';
    }
    return new URL(cleanEnv).origin;
  }

  // Static Firebase Hosting (*.web.app / *.firebaseapp.com) cannot execute Next.js /api/* routes locally;
  // route to the Admin-configured HTTPS Vercel backend origin (or default live production backend).
  if (currentOrigin && isStaticFirebaseOrigin(currentOrigin)) {
    if (cleanSettings && isTrustedApiBackendUrl(cleanSettings)) {
      return new URL(cleanSettings).origin;
    }
    return DEFAULT_PRODUCTION_API_ORIGIN;
  }

  // Same-origin relative path on Vercel, Docker, or localhost preview server
  return '';
}

export function buildApiUrl(apiPath: string, options: ApiOriginOptions = {}): string {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const base = resolveApiBaseUrl(options);
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function canSendAuthTokenToUrl(
  targetUrl: string,
  currentOrigin?: string,
  trustedBackendUrl?: string
): boolean {
  if (!targetUrl) return false;
  if (targetUrl.startsWith('/')) return true;

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(targetUrl);
  } catch {
    return false;
  }

  const originNow =
    currentOrigin ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  if (originNow) {
    try {
      if (new URL(originNow).origin === parsedTarget.origin) return true;
    } catch {}
  }

  const trustedCandidate =
    trustedBackendUrl ??
    resolveApiBaseUrl({ currentOrigin: originNow });
  if (trustedCandidate && isTrustedApiBackendUrl(trustedCandidate)) {
    try {
      return new URL(trustedCandidate).origin === parsedTarget.origin;
    } catch {
      return false;
    }
  }

  return false;
}

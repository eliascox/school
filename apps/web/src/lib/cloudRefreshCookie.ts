import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { parseServiceAccountFromEnv } from './firebaseServerAdmin';

/**
 * Long-lived, httpOnly "cloud refresh" cookie.
 *
 * Issued ONLY after a successful password-verified staff/teacher login.
 * Lets the browser silently obtain a fresh Firebase custom token when the
 * Firebase Auth session has dropped (logout elsewhere, browser cleanup,
 * token revocation) WITHOUT asking for the password again and WITHOUT
 * storing any password anywhere. The cookie value is HMAC-signed with a
 * key derived from the server-only service-account private key, so it
 * cannot be forged client-side. The server re-checks that the account is
 * still active before minting a token.
 */
export const CLOUD_REFRESH_COOKIE = 'sms_cloud_refresh';
export const CLOUD_REFRESH_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days, sliding

export interface CloudRefreshPayload {
  kind: 'staff' | 'teacher';
  id: string;
  role: string;
  exp: number;
}

function signingKey(): Buffer | null {
  const explicitSecret = (
    process.env.CLOUD_REFRESH_COOKIE_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  if (explicitSecret.length >= 16) {
    return createHash('sha256').update(`sms-cloud-refresh-sb:${explicitSecret}`).digest();
  }
  const sa = parseServiceAccountFromEnv();
  if (!sa) return null;
  return createHash('sha256').update(`sms-cloud-refresh:${sa.privateKey}`).digest();
}

function b64url(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function createCloudRefreshCookieValue(
  payload: Omit<CloudRefreshPayload, 'exp'>,
  nowMs: number = Date.now()
): string | null {
  const key = signingKey();
  if (!key) return null;
  const body: CloudRefreshPayload = {
    ...payload,
    exp: nowMs + CLOUD_REFRESH_TTL_MS,
  };
  const encoded = b64url(JSON.stringify(body));
  const sig = b64url(createHmac('sha256', key).update(encoded).digest());
  return `${encoded}.${sig}`;
}

export function verifyCloudRefreshCookieValue(
  value: string | null | undefined,
  nowMs: number = Date.now()
): CloudRefreshPayload | null {
  if (!value) return null;
  const key = signingKey();
  if (!key) return null;
  const [encoded, sig] = value.split('.');
  if (!encoded || !sig) return null;
  const expected = b64url(createHmac('sha256', key).update(encoded).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    ) as CloudRefreshPayload;
    if (
      (payload.kind !== 'staff' && payload.kind !== 'teacher') ||
      !payload.id ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowMs
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function cloudRefreshSetCookieHeader(value: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const maxAge = Math.floor(CLOUD_REFRESH_TTL_MS / 1000);
  return `${CLOUD_REFRESH_COOKIE}=${value}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function cloudRefreshClearCookieHeader(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${CLOUD_REFRESH_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function readCloudRefreshCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === CLOUD_REFRESH_COOKIE) return rest.join('=') || null;
  }
  return null;
}

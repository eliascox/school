import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { DESIGNATED_FIREBASE_ADMIN_UID, resolveFirebaseIdentity } from './firebaseAuthCore';
import { isSupabaseAdminConfigured } from './supabaseServerAdmin';
import { verifySupabaseBearerToken } from './supabaseAuthBridge';

/** Public Firebase Web API key identifier for project bhsedu-e0906 (matches src/lib/firebase.ts). */
export const DEFAULT_FIREBASE_WEB_API_KEY = 'AIzaSyAezcd-uTdee0jfTqMVKiwJuTcDvel-zUs';

export interface VerifiedFirebaseTokenResult {
  valid: boolean;
  uid?: string;
  role?: string;
  isSuperAdmin?: boolean;
  isAdmin?: boolean;
  isAccounts?: boolean;
  isStaff?: boolean;
  error?: string;
}

export type FirebaseTokenVerifier = (
  authHeader: string | null | undefined
) => Promise<VerifiedFirebaseTokenResult>;

export function timingSafeEqualSecret(
  provided: string | null | undefined,
  expected: string | null | undefined
): boolean {
  if (!provided || !expected) return false;
  const a = createHash('sha256').update(provided, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b);
}

export function signHmacHex(secret: string, data: string, length = 16): string {
  return createHmac('sha256', secret)
    .update(data)
    .digest('hex')
    .slice(0, length)
    .toUpperCase();
}

export async function verifyFirebaseTokenViaRest(
  authHeader: string | null | undefined,
  apiKey?: string
): Promise<VerifiedFirebaseTokenResult> {
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { valid: false, error: 'Missing Bearer token' };
  }
  if (!apiKey && isSupabaseAdminConfigured()) {
    return verifySupabaseBearerToken(authHeader);
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length < 20) {
    return { valid: false, error: 'Malformed Bearer token' };
  }
  const firebaseApiKey =
    apiKey ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    process.env.FIREBASE_WEB_API_KEY ||
    DEFAULT_FIREBASE_WEB_API_KEY;
  if (!firebaseApiKey) {
    return { valid: false, error: 'Firebase API key unavailable for token lookup' };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) {
      return { valid: false, error: 'Invalid or expired Firebase ID token' };
    }
    const data = (await res.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        customAttributes?: string;
      }>;
    };
    const account = data.users?.[0];
    if (!account?.localId) {
      return { valid: false, error: 'Firebase user not found' };
    }
    let claims: Record<string, unknown> = {};
    // Extract claims from the Google-verified ID token payload (required for signInWithCustomToken claims)
    const jwtParts = idToken.split('.');
    if (jwtParts.length === 3) {
      try {
        const decodedJwt = JSON.parse(
          Buffer.from(jwtParts[1], 'base64url').toString('utf8')
        ) as Record<string, unknown>;
        const jwtSub = String(decodedJwt.user_id || decodedJwt.sub || '');
        if (jwtSub && jwtSub === account.localId) {
          if (typeof decodedJwt.role === 'string') claims.role = decodedJwt.role;
          if (typeof decodedJwt.accountId === 'string') claims.accountId = decodedJwt.accountId;
          if (typeof decodedJwt.teacherId === 'string') claims.teacherId = decodedJwt.teacherId;
        }
      } catch {
        // Non-fatal: rely on customAttributes below
      }
    }
    if (account.customAttributes) {
      try {
        claims = {
          ...claims,
          ...(JSON.parse(account.customAttributes) as Record<string, unknown>),
        };
      } catch {
        // Keep previously extracted verified claims
      }
    }
    if (account.email && account.emailVerified === false) {
      claims = { ...claims, email: account.email, email_verified: false };
    }
    const identity = resolveFirebaseIdentity(
      {
        uid: account.localId,
        email: account.email || null,
        emailVerified: Boolean(account.emailVerified),
        isAnonymous: false,
      },
      claims
    );
    const isSuperAdmin =
      Boolean(identity?.isSuperAdmin) || account.localId === DESIGNATED_FIREBASE_ADMIN_UID;
    const isAdmin = isSuperAdmin || Boolean(identity?.isAdmin);
    const isAccounts = Boolean(identity?.isAccounts);
    const isStaff = isAdmin || isAccounts || Boolean(identity?.isTeacher);
    return {
      valid: isStaff,
      uid: account.localId,
      role: isSuperAdmin ? 'super_admin' : identity?.role || 'unauthorized',
      isSuperAdmin,
      isAdmin,
      isAccounts,
      isStaff,
      error: isStaff ? undefined : 'Account lacks staff/admin privileges',
    };
  } catch {
    return { valid: false, error: 'Token verification request failed' };
  }
}

export async function authorizeBiometricRequest(params: {
  method: string;
  expectedToken: string;
  providedDeviceToken: string | null | undefined;
  authHeader: string | null | undefined;
  verifyFirebaseTokenFn?: FirebaseTokenVerifier;
}): Promise<{ authorized: boolean; status: number; error?: string }> {
  const { expectedToken, providedDeviceToken, authHeader } = params;
  const method = params.method.toUpperCase();

  if (method === 'POST') {
    if (!expectedToken) {
      return {
        authorized: false,
        status: 503,
        error: 'Server biometric push token (ZKTECO_PUSH_TOKEN) is not configured.',
      };
    }
    if (!timingSafeEqualSecret(providedDeviceToken, expectedToken)) {
      return { authorized: false, status: 401, error: 'Unauthorized device token' };
    }
    return { authorized: true, status: 200 };
  }

  if (expectedToken && timingSafeEqualSecret(providedDeviceToken, expectedToken)) {
    return { authorized: true, status: 200 };
  }

  if (authHeader) {
    const verifier = params.verifyFirebaseTokenFn ?? verifyFirebaseTokenViaRest;
    const verified = await verifier(authHeader);
    if (verified.valid && verified.isStaff) {
      return { authorized: true, status: 200 };
    }
  }

  return {
    authorized: false,
    status: 401,
    error: 'Unauthorized: valid device token or authenticated staff Bearer token required.',
  };
}

const DISALLOWED_PAYMENT_FALLBACK_HASHES = new Set([
  '4be2de2027647f9185a8e61b2cbe24678f58c74b9c18529daf617c704c215b2c',
  'aec8084845b41a6952d46cbaa1c9b798659487ffd133796d95d05ba45d9096c2',
  '057ba03d6c44104863dc7361fe4578965d1887360f90a0895882e58a6248fc86',
]);

export function requirePaymentGatewaySecret(
  rawSecret: string | null | undefined
): { ok: true; secret: string } | { ok: false; status: number; error: string } {
  const secret = (rawSecret || '').trim();
  const secretHash = secret ? createHash('sha256').update(secret, 'utf8').digest('hex') : '';
  if (!secret || DISALLOWED_PAYMENT_FALLBACK_HASHES.has(secretHash) || secret.length < 16) {
    return {
      ok: false,
      status: 503,
      error: 'PAYMENT_GATEWAY_SECRET is not configured on server.',
    };
  }
  return { ok: true, secret };
}

export function resolveSafeCallbackOrigin(
  rawOrigin: string | null | undefined,
  requestOrigin: string,
  extraAllowedOrigins: string[] = []
): { ok: true; origin: string } | { ok: false; status: number; error: string } {
  const candidate = (rawOrigin || '').trim();
  if (!candidate) {
    return { ok: true, origin: requestOrigin };
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, status: 400, error: 'Untrusted callbackOrigin rejected.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, status: 400, error: 'Untrusted callbackOrigin rejected.' };
  }

  const normalized = parsed.origin;
  const trustedOrigins = new Set<string>([
    requestOrigin,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://bhsedu-e0906.web.app',
    'https://bhsedu-e0906.firebaseapp.com',
    ...extraAllowedOrigins.filter(Boolean),
  ]);
  if (process.env.NEXT_PUBLIC_APP_URL) {
    try {
      trustedOrigins.add(new URL(process.env.NEXT_PUBLIC_APP_URL).origin);
    } catch {}
  }

  if (!trustedOrigins.has(normalized)) {
    return { ok: false, status: 400, error: 'Untrusted callbackOrigin rejected.' };
  }
  return { ok: true, origin: normalized };
}

export async function authorizePaymentVerify(params: {
  authHeader: string | null | undefined;
  providedPaymentSecret: string | null | undefined;
  configuredSecret: string;
  sandboxModeEnabled: boolean;
  provider: string;
  studentId: string;
  amount: number;
  trxId: string;
  checkoutSignature?: string | null;
  verifyFirebaseTokenFn?: FirebaseTokenVerifier;
}): Promise<{ authorized: boolean; status: number; error?: string }> {
  if (
    params.providedPaymentSecret &&
    timingSafeEqualSecret(params.providedPaymentSecret, params.configuredSecret)
  ) {
    return { authorized: true, status: 200 };
  }

  if (params.authHeader) {
    const verifier = params.verifyFirebaseTokenFn ?? verifyFirebaseTokenViaRest;
    const verified = await verifier(params.authHeader);
    if (verified.valid && verified.isStaff) {
      return { authorized: true, status: 200 };
    }
  }

  if (params.sandboxModeEnabled && params.checkoutSignature) {
    const expectedSig = signHmacHex(
      params.configuredSecret,
      [params.provider, params.studentId, params.amount, params.trxId].join('|')
    );
    if (timingSafeEqualSecret(params.checkoutSignature, expectedSig)) {
      return { authorized: true, status: 200 };
    }
  }

  return {
    authorized: false,
    status: 401,
    error: 'Unauthorized payment verification attempt.',
  };
}

export async function authorizeSmsProxyRequest(params: {
  method: string;
  configuredSecret: string;
  providedSecret: string | null | undefined;
  authHeader: string | null | undefined;
  verifyFirebaseTokenFn?: FirebaseTokenVerifier;
}): Promise<{ authorized: boolean; status: number; error?: string }> {
  if (params.method.toUpperCase() === 'GET') {
    return {
      authorized: false,
      status: 405,
      error: 'Method Not Allowed. Use POST /api/sms-proxy with authentication.',
    };
  }

  if (
    params.configuredSecret &&
    timingSafeEqualSecret(params.providedSecret, params.configuredSecret)
  ) {
    return { authorized: true, status: 200 };
  }

  if (params.authHeader) {
    const verifier = params.verifyFirebaseTokenFn ?? verifyFirebaseTokenViaRest;
    const verified = await verifier(params.authHeader);
    if (verified.valid && verified.isStaff) {
      return { authorized: true, status: 200 };
    }
  }

  return {
    authorized: false,
    status: 401,
    error: 'Unauthorized SMS gateway proxy call. Staff/Admin authentication required.',
  };
}

const DEFAULT_ALLOWED_CORS_ORIGINS = [
  'https://baraitalihs.vercel.app',
  'https://bhsedu-e0906.web.app',
  'https://bhsedu-e0906.firebaseapp.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

export function buildCorsHeaders(
  requestOrigin: string | null | undefined,
  extraAllowedOrigins: string[] = []
): Record<string, string> {
  const origin = (requestOrigin || '').trim();
  if (!origin) return {};

  const allowed = new Set<string>(DEFAULT_ALLOWED_CORS_ORIGINS);
  for (const candidate of [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NEXT_PUBLIC_API_BACKEND_URL,
    ...extraAllowedOrigins,
  ]) {
    if (!candidate) continue;
    try {
      allowed.add(new URL(candidate).origin);
    } catch {}
  }

  const isLocalhostOrigin = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
  if (!allowed.has(origin) && !isLocalhostOrigin) {
    return {};
  }

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, x-sms-proxy-secret, x-device-token, x-payment-secret',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

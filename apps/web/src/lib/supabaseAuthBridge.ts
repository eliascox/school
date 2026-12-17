import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  DEFAULT_SUPABASE_URL,
} from './supabaseClient';
import {
  getSupabaseAdminClient,
  resolveSupabaseServerEnv,
} from './supabaseServerAdmin';
import { DESIGNATED_FIREBASE_ADMIN_UID } from './firebaseAuthCore';

export const SUPABASE_SESSION_TOKEN_PREFIX = 'sbsession:';
const INTERNAL_AUTH_EMAIL_DOMAIN = 'auth.baraitalihs.internal';

export interface SupabaseSessionTokenPair {
  access_token: string;
  refresh_token: string;
}

export interface VerifiedSupabaseTokenResult {
  valid: boolean;
  uid?: string;
  email?: string;
  role?: string;
  accountId?: string;
  teacherId?: string;
  isSuperAdmin?: boolean;
  isAdmin?: boolean;
  isAccounts?: boolean;
  isStaff?: boolean;
  error?: string;
}

function toBase64UrlUtf8(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  }
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64UrlUtf8(b64url: string): string {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function encodeSupabaseSessionCustomToken(
  tokens: SupabaseSessionTokenPair
): string {
  return `${SUPABASE_SESSION_TOKEN_PREFIX}${toBase64UrlUtf8(
    JSON.stringify({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
    })
  )}`;
}

export function decodeSupabaseSessionCustomToken(
  raw: string | null | undefined
): SupabaseSessionTokenPair | null {
  const clean = String(raw || '').trim();
  if (!clean.startsWith(SUPABASE_SESSION_TOKEN_PREFIX)) return null;
  const encoded = clean.slice(SUPABASE_SESSION_TOKEN_PREFIX.length);
  if (!encoded) return null;
  try {
    const parsed = JSON.parse(fromBase64UrlUtf8(encoded)) as {
      access_token?: unknown;
      refresh_token?: unknown;
    };
    if (
      typeof parsed?.access_token === 'string' &&
      parsed.access_token.length > 0 &&
      typeof parsed?.refresh_token === 'string' &&
      parsed.refresh_token.length > 0
    ) {
      return {
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildInternalSupabaseAuthEmail(identityKey: string): string {
  const safe = String(identityKey || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_');
  return `${safe || 'staff_user'}@${INTERNAL_AUTH_EMAIL_DOMAIN}`;
}

/**
 * Verifies a Bearer JWT strictly via `supabaseAdmin.auth.getUser(jwt)` and reads
 * authorization roles EXCLUSIVELY from `user.app_metadata` (never `user.user_metadata`).
 */
export async function verifySupabaseBearerToken(
  authHeader: string | null | undefined,
  injectedAdminClient?: SupabaseClient | null
): Promise<VerifiedSupabaseTokenResult> {
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { valid: false, error: 'Missing Bearer token' };
  }
  const jwt = authHeader.slice(7).trim();
  if (!jwt || jwt.length < 20) {
    return { valid: false, error: 'Malformed Bearer token' };
  }

  const adminClient = injectedAdminClient ?? getSupabaseAdminClient();
  if (!adminClient) {
    return { valid: false, error: 'Supabase service_role key unavailable on server' };
  }

  try {
    const { data, error } = await adminClient.auth.getUser(jwt);
    if (error || !data?.user) {
      return { valid: false, error: 'Invalid or expired Supabase access token' };
    }

    const user = data.user;
    // CRITICAL SECURITY INVARIANT: ONLY inspect `app_metadata` (server-controlled), NEVER `user_metadata`
    const appMeta =
      user.app_metadata && typeof user.app_metadata === 'object'
        ? (user.app_metadata as Record<string, unknown>)
        : {};

    const rawRole = typeof appMeta.role === 'string' ? appMeta.role.trim().toLowerCase() : '';
    const accountId =
      typeof appMeta.accountId === 'string' && appMeta.accountId.trim()
        ? appMeta.accountId.trim()
        : undefined;
    const teacherId =
      typeof appMeta.teacherId === 'string' && appMeta.teacherId.trim()
        ? appMeta.teacherId.trim()
        : undefined;

    const designatedAdminEmail = (process.env.SUPABASE_SUPER_ADMIN_EMAIL || '')
      .trim()
      .toLowerCase();
    const userEmailLower = String(user.email || '').trim().toLowerCase();
    const isDesignatedRoot =
      user.id === DESIGNATED_FIREBASE_ADMIN_UID ||
      (Boolean(designatedAdminEmail) &&
        Boolean(userEmailLower) &&
        userEmailLower === designatedAdminEmail &&
        Boolean(user.email_confirmed_at));

    const isSuperAdmin = isDesignatedRoot || rawRole === 'super_admin';
    const isAdmin = isSuperAdmin || rawRole === 'admin';
    const isAccounts = !isAdmin && rawRole === 'accounts';
    const isTeacher = !isAdmin && !isAccounts && rawRole === 'teacher';
    const isStaff = isAdmin || isAccounts || isTeacher;
    const resolvedRole = isSuperAdmin
      ? 'super_admin'
      : isAdmin
        ? 'admin'
        : isAccounts
          ? 'accounts'
          : isTeacher
            ? 'teacher'
            : 'unauthorized';

    return {
      valid: isStaff,
      uid: user.id,
      email: user.email || undefined,
      role: resolvedRole,
      accountId,
      teacherId,
      isSuperAdmin,
      isAdmin,
      isAccounts,
      isStaff,
      error: isStaff ? undefined : 'Account lacks staff/admin privileges in app_metadata',
    };
  } catch {
    return { valid: false, error: 'Supabase token verification failed' };
  }
}

const authEmailToUuidCache = new Map<string, string>();

function createEphemeralPublicClient(): SupabaseClient | null {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    DEFAULT_SUPABASE_URL
  )
    .trim()
    .replace(/\/+$/, '');
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    DEFAULT_SUPABASE_PUBLISHABLE_KEY
  ).trim();
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

async function ensureSupabaseAuthUserWithClaims(
  adminClient: SupabaseClient,
  email: string,
  appMeta: Record<string, unknown>
): Promise<string | null> {
  const cachedId = authEmailToUuidCache.get(email);
  if (cachedId) {
    const upd = await adminClient.auth.admin.updateUserById(cachedId, {
      email_confirm: true,
      app_metadata: appMeta,
    });
    if (!upd.error && upd.data?.user?.id) {
      return upd.data.user.id;
    }
    authEmailToUuidCache.delete(email);
  }

  const listRes = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const existing = listRes.data?.users?.find(
    (u) => String(u.email || '').trim().toLowerCase() === email
  );
  if (existing?.id) {
    authEmailToUuidCache.set(email, existing.id);
    await adminClient.auth.admin.updateUserById(existing.id, {
      email_confirm: true,
      app_metadata: {
        ...(existing.app_metadata || {}),
        ...appMeta,
      },
    });
    return existing.id;
  }

  const created = await adminClient.auth.admin.createUser({
    email,
    email_confirm: true,
    app_metadata: appMeta,
  });
  if (created.error || !created.data?.user?.id) {
    return null;
  }
  authEmailToUuidCache.set(email, created.data.user.id);
  return created.data.user.id;
}

/**
 * Mints a verified Supabase Auth session (`sbsession:<base64url>`) for a PBKDF2-authenticated
 * staff member or teacher, binding `{ role, accountId, teacherId }` into `app_metadata`.
 */
export async function mintSupabaseSessionTokenForIdentity(
  identityKey: string,
  claims: Record<string, unknown> = {},
  injected?: {
    adminClient?: SupabaseClient | null;
    publicClient?: SupabaseClient | null;
  }
): Promise<string | null> {
  const cleanKey = String(identityKey || '').trim();
  if (!cleanKey || cleanKey.length > 128) return null;

  const adminClient = injected?.adminClient ?? getSupabaseAdminClient();
  const publicClient = injected?.publicClient ?? createEphemeralPublicClient();
  if (!adminClient || !publicClient) return null;

  const email = buildInternalSupabaseAuthEmail(cleanKey);
  const appMeta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(claims)) {
    if (v !== undefined) appMeta[k] = v;
  }

  try {
    const userId = await ensureSupabaseAuthUserWithClaims(adminClient, email, appMeta);
    if (!userId) return null;

    const linkRes = await adminClient.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });
    const hashedToken = linkRes.data?.properties?.hashed_token;
    if (linkRes.error || !hashedToken) return null;

    const otpRes = await publicClient.auth.verifyOtp({
      token_hash: hashedToken,
      type: 'magiclink',
    });
    const session = otpRes.data?.session;
    if (otpRes.error || !session?.access_token || !session?.refresh_token) {
      return null;
    }

    return encodeSupabaseSessionCustomToken({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
  } catch {
    return null;
  }
}

export async function updateSupabaseAuthPasswordAdmin(
  uidOrEmail: string,
  newPassword: string
): Promise<{ ok: boolean; email?: string; error?: string }> {
  const cfg = resolveSupabaseServerEnv();
  const adminClient = getSupabaseAdminClient();
  if (!cfg || !adminClient) {
    return { ok: false, error: 'Supabase service_role key is not configured on server.' };
  }

  const target = String(uidOrEmail || '').trim();
  if (!target) return { ok: false, error: 'Target user ID or email is required.' };

  try {
    let resolvedUserId = target;
    let resolvedEmail: string | undefined;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target);
    if (!isUuid) {
      const listRes = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const users = listRes.data?.users || [];
      const match =
        users.find((u) => String(u.email || '').toLowerCase() === target.toLowerCase()) ||
        users.find((u) => {
          const r = String((u.app_metadata as Record<string, unknown> | undefined)?.role || '');
          return r === 'super_admin' || r === 'admin';
        });
      if (!match?.id) {
        return { ok: false, error: 'Admin Supabase Auth user not found.' };
      }
      resolvedUserId = match.id;
      resolvedEmail = match.email;
    }

    const { data, error } = await adminClient.auth.admin.updateUserById(resolvedUserId, {
      password: newPassword,
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true, email: data.user?.email || resolvedEmail };
  } catch {
    return { ok: false, error: 'Supabase Auth password update failed.' };
  }
}

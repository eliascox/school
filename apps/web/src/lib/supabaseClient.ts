import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

export const DEFAULT_SUPABASE_URL = 'https://jwwtfpshjngmdlhyfbyd.supabase.co';
export const DEFAULT_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_vZ5P2JjlEdwLsh1p4iiLlA_3jQ70SKr';
export const DEFAULT_SUPABASE_STORAGE_BUCKET = 'school-assets';

function extractProjectRef(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const first = host.split('.')[0];
    return first || 'jwwtfpshjngmdlhyfbyd';
  } catch {
    return 'jwwtfpshjngmdlhyfbyd';
  }
}

const resolvedUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL)
  .trim()
  .replace(/\/+$/, '');

const resolvedAnonKey = (
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  DEFAULT_SUPABASE_PUBLISHABLE_KEY
).trim();

export const supabaseConfig = {
  url: resolvedUrl,
  anonKey: resolvedAnonKey,
  projectId: extractProjectRef(resolvedUrl),
  storageBucket: (
    process.env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET || DEFAULT_SUPABASE_STORAGE_BUCKET
  ).trim(),
};

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseConfig.url && supabaseConfig.anonKey);
}

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (browserClient) return browserClient;

  const isBrowser = typeof window !== 'undefined';
  browserClient = createClient(supabaseConfig.url, supabaseConfig.anonKey, {
    auth: {
      persistSession: isBrowser,
      autoRefreshToken: isBrowser,
      detectSessionInUrl: isBrowser,
      storageKey: 'sms_supabase_auth_v1',
    },
  });
  return browserClient;
}

export async function getActiveSupabaseSession(): Promise<Session | null> {
  const client = getSupabaseBrowserClient();
  if (!client) return null;
  try {
    const { data, error } = await client.auth.getSession();
    if (error || !data?.session) return null;
    const expSec = data.session.expires_at ?? 0;
    if (expSec > 0 && expSec * 1000 - Date.now() < 60_000) {
      const refreshed = await client.auth.refreshSession();
      if (refreshed.data?.session) return refreshed.data.session;
    }
    return data.session;
  } catch {
    return null;
  }
}

export async function getActiveSupabaseAccessToken(): Promise<string | null> {
  const session = await getActiveSupabaseSession();
  return session?.access_token || null;
}

export async function setSupabaseSessionTokens(tokens: {
  access_token: string;
  refresh_token: string;
}): Promise<Session | null> {
  const client = getSupabaseBrowserClient();
  if (!client || !tokens.access_token || !tokens.refresh_token) return null;
  try {
    const { data, error } = await client.auth.setSession({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
    });
    if (error) return null;
    return data.session;
  } catch {
    return null;
  }
}

export async function signOutSupabaseSession(): Promise<void> {
  const client = getSupabaseBrowserClient();
  if (!client) return;
  try {
    await client.auth.signOut({ scope: 'local' });
  } catch {
    // Ignore local sign-out failure
  }
}

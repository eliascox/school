/**
 * Cloud Client Compatibility Bridge — Backed 100% by Supabase (`@supabase/supabase-js`)
 * Preserves legacy imports across existing modules with zero Firebase SDK dependency.
 */

import {
  getActiveSupabaseAccessToken,
  isSupabaseConfigured,
  supabaseConfig,
} from './supabaseClient';

export const firebaseConfig = {
  apiKey: supabaseConfig.anonKey,
  authDomain: supabaseConfig.url,
  projectId: supabaseConfig.projectId,
  storageBucket: supabaseConfig.storageBucket,
  messagingSenderId: '',
  appId: '',
  measurementId: '',
};

export const FIREBASE_VAPID_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY ||
  'BAYtfWauVBDI_va8v9cRCFnXLIO4eKRBlCEEeBUUt1GdMoEanmOfLKnUsD80tMm8yhymeNbiA7cgcHkgnLYzUh0';

export const app = null;
export const db = null;
export const auth = null;
export const storage = null;

export async function getActiveFirebaseIdToken(): Promise<string | null> {
  return getActiveSupabaseAccessToken();
}

export const isFirebaseConfigured = (): boolean => {
  return isSupabaseConfigured();
};

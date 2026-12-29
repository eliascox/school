import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DESIGNATED_FIREBASE_ADMIN_UID } from './firebaseAuthCore';
import {
  deleteFirestoreDocumentAdmin,
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
  parseServiceAccountFromEnv,
  patchFirestoreDocumentAdmin,
} from './firebaseServerAdmin';

export type LiveSmsProvider = 'bulksmsdhaka' | 'bulksmsbd' | 'greenweb' | 'custom_api';

export interface ServerSmsGatewayConfig {
  provider: LiveSmsProvider;
  apiKey: string;
  senderId: string;
  brandName?: string;
  customApiUrl?: string;
  outboundProxyUrl?: string;
  outboundProxySecret?: string;
  adminRecoveryPhone?: string;
  adminUid?: string;
  source?: 'firestore' | 'env' | 'local-vault';
}

const LIVE_PROVIDERS = new Set<LiveSmsProvider>([
  'bulksmsdhaka',
  'bulksmsbd',
  'greenweb',
  'custom_api',
]);

const PRIVATE_OR_LOOPBACK_HOST =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|100\.64\.|172\.(1[6-9]|2\d|3[0-1])\.|0\.0\.0\.0|::1|::|fc00:|fd00:|fe80:)/i;

const LOCAL_VAULT_PATH = path.resolve(process.cwd(), '.sms-gateway-vault.json');

let processEphemeralOtpSecret: string | null = null;
const memoryAttemptTracker = new Map<string, { attempts: number; expiresAt: number }>();
const memoryIpRateLimiter = new Map<string, { count: number; windowStart: number }>();

export function resetOtpAttemptTrackerForTests(): void {
  memoryAttemptTracker.clear();
  memoryIpRateLimiter.clear();
}

export function normalizeBdPhone(raw: string | null | undefined): string {
  if (!raw) return '';
  const bnToEn: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  const converted = String(raw).replace(/[০-৯]/g, (ch) => bnToEn[ch] || ch);
  const digits = converted.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length === 13) {
    return digits.slice(2);
  }
  if (digits.startsWith('88') && digits.length === 13) {
    return digits.slice(2);
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    return `0${digits}`;
  }
  return digits;
}

export function maskBdPhone(phone: string): string {
  const clean = normalizeBdPhone(phone);
  if (clean.length < 7) return '****';
  return `${clean.slice(0, 3)}****${clean.slice(-4)}`;
}

export function isSafeOutboundProxyUrl(rawUrl: string | null | undefined): boolean {
  const candidate = (rawUrl || '').trim();
  if (!candidate || candidate.length > 500) return false;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || !host.includes('.')) return false;
  if (
    PRIVATE_OR_LOOPBACK_HOST.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return false;
  }
  return true;
}

export function resolveLiveGatewayFromEnv(
  env: NodeJS.ProcessEnv = process.env
): ServerSmsGatewayConfig | null {
  const rawProvider = (env.SMS_GATEWAY_PROVIDER || '').trim().toLowerCase();
  if (rawProvider === 'demo_mode') {
    return null;
  }

  let provider: LiveSmsProvider | null = null;
  if (LIVE_PROVIDERS.has(rawProvider as LiveSmsProvider)) {
    provider = rawProvider as LiveSmsProvider;
  } else if ((env.BULKSMSDHAKA_API_KEY || '').trim()) {
    provider = 'bulksmsdhaka';
  } else if ((env.BULKSMSBD_API_KEY || '').trim()) {
    provider = 'bulksmsbd';
  } else if ((env.GREENWEB_TOKEN || '').trim()) {
    provider = 'greenweb';
  } else if ((env.SMS_CUSTOM_API_URL || '').trim()) {
    provider = 'custom_api';
  }

  if (!provider) return null;

  const apiKey =
    provider === 'bulksmsdhaka'
      ? (env.BULKSMSDHAKA_API_KEY || env.SMS_API_KEY || '').trim()
      : provider === 'bulksmsbd'
        ? (env.BULKSMSBD_API_KEY || env.SMS_API_KEY || '').trim()
        : provider === 'greenweb'
          ? (env.GREENWEB_TOKEN || env.SMS_API_KEY || '').trim()
          : (env.SMS_API_KEY || '').trim();

  if (provider !== 'custom_api' && !apiKey) {
    return null;
  }
  if (provider === 'custom_api' && !(env.SMS_CUSTOM_API_URL || '').trim()) {
    return null;
  }

  return {
    provider,
    apiKey,
    senderId: (env.SMS_SENDER_ID || (provider === 'bulksmsdhaka' ? '1234' : '')).trim(),
    brandName: (env.SMS_BRAND_NAME || 'Boraitoli HS').trim(),
    customApiUrl: (env.SMS_CUSTOM_API_URL || '').trim() || undefined,
    outboundProxyUrl: (env.SMS_OUTBOUND_PROXY_URL || '').trim() || undefined,
    outboundProxySecret: (env.SMS_OUTBOUND_PROXY_SECRET || '').trim() || undefined,
    adminRecoveryPhone: normalizeBdPhone(env.ADMIN_RECOVERY_PHONE) || undefined,
    adminUid: (env.ADMIN_FIREBASE_UID || DESIGNATED_FIREBASE_ADMIN_UID).trim(),
    source: 'env',
  };
}

export function readLocalSmsVault(): ServerSmsGatewayConfig | null {
  if (process.env.VERCEL) return null;
  try {
    if (!fs.existsSync(LOCAL_VAULT_PATH)) return null;
    const raw = fs.readFileSync(LOCAL_VAULT_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerSmsGatewayConfig>;
    if (!parsed.provider || !LIVE_PROVIDERS.has(parsed.provider)) return null;
    if (parsed.provider !== 'custom_api' && !parsed.apiKey?.trim()) return null;
    return {
      provider: parsed.provider,
      apiKey: (parsed.apiKey || '').trim(),
      senderId: (parsed.senderId || '1234').trim(),
      brandName: (parsed.brandName || 'Boraitoli HS').trim(),
      customApiUrl: parsed.customApiUrl?.trim() || undefined,
      outboundProxyUrl: parsed.outboundProxyUrl?.trim() || undefined,
      outboundProxySecret: parsed.outboundProxySecret?.trim() || undefined,
      adminRecoveryPhone: normalizeBdPhone(parsed.adminRecoveryPhone) || undefined,
      adminUid: (parsed.adminUid || DESIGNATED_FIREBASE_ADMIN_UID).trim(),
      source: 'local-vault',
    };
  } catch {
    return null;
  }
}

export function writeLocalSmsVault(config: ServerSmsGatewayConfig): boolean {
  if (process.env.VERCEL) return false;
  try {
    fs.writeFileSync(LOCAL_VAULT_PATH, JSON.stringify(config, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

export async function loadServerSmsGatewayConfig(): Promise<ServerSmsGatewayConfig | null> {
  // 1. Live Admin-saved Cloud Firestore `sms_gateway/config` (highest priority when Service Account is configured)
  if (isServiceAccountConfigured()) {
    try {
      const doc = await getFirestoreDocumentAdmin('sms_gateway', 'config');
      const provider = String(doc?.provider || '').trim() as LiveSmsProvider;
      const apiKey = String(doc?.apiKey || '').trim();
      const customApiUrl = String(doc?.customApiUrl || '').trim();
      if (
        LIVE_PROVIDERS.has(provider) &&
        (provider === 'custom_api' ? Boolean(customApiUrl) : Boolean(apiKey))
      ) {
        return {
          provider,
          apiKey,
          senderId: String(doc?.senderId || (provider === 'bulksmsdhaka' ? '1234' : '')).trim(),
          brandName: String(doc?.brandName || 'Boraitoli HS').trim(),
          customApiUrl: customApiUrl || undefined,
          outboundProxyUrl:
            String(doc?.outboundProxyUrl || process.env.SMS_OUTBOUND_PROXY_URL || '').trim() ||
            undefined,
          outboundProxySecret:
            String(
              doc?.outboundProxySecret || process.env.SMS_OUTBOUND_PROXY_SECRET || ''
            ).trim() || undefined,
          adminRecoveryPhone:
            normalizeBdPhone(
              String(doc?.adminRecoveryPhone || process.env.ADMIN_RECOVERY_PHONE || '')
            ) || undefined,
          adminUid: String(
            doc?.adminUid || process.env.ADMIN_FIREBASE_UID || DESIGNATED_FIREBASE_ADMIN_UID
          ).trim(),
          source: 'firestore',
        };
      }
    } catch {
      // Fall through cleanly to ENV / local vault
    }
  }

  // 2. Server Environment Variables (Vercel / Docker)
  const fromEnv = resolveLiveGatewayFromEnv(process.env);
  if (fromEnv) return fromEnv;

  // 3. Local standalone disk vault (non-Vercel local Node runtime)
  return readLocalSmsVault();
}

export function buildLiveSmsTargetUrl(
  config: ServerSmsGatewayConfig,
  rawPhone: string,
  message: string,
  isOtp: boolean
): string {
  const clean11 = normalizeBdPhone(rawPhone);
  if (!clean11 || clean11.length < 11) {
    throw new Error('Invalid BD mobile number');
  }
  const intlNumber = `88${clean11}`;

  if (config.provider === 'bulksmsdhaka') {
    const endpoint = isOtp ? 'otpsend' : 'sendtext';
    const callerID = config.senderId || '1234';
    return `https://bulksmsdhaka.net/api/${endpoint}?apikey=${encodeURIComponent(config.apiKey)}&callerID=${encodeURIComponent(callerID)}&number=${encodeURIComponent(intlNumber)}&message=${encodeURIComponent(message)}`;
  }

  if (config.provider === 'bulksmsbd') {
    const hasBangla = /[\u0980-\u09FF]/.test(message);
    const type = hasBangla ? 'unicode' : 'text';
    return `https://bulksmsbd.net/api/smsapi?api_key=${encodeURIComponent(config.apiKey)}&type=${type}&number=${encodeURIComponent(intlNumber)}&senderid=${encodeURIComponent(config.senderId)}&message=${encodeURIComponent(message)}`;
  }

  if (config.provider === 'greenweb') {
    return `https://api.greenweb.com.bd/api.php?token=${encodeURIComponent(config.apiKey)}&to=${encodeURIComponent(clean11)}&message=${encodeURIComponent(message)}`;
  }

  if (config.provider === 'custom_api' && config.customApiUrl) {
    return config.customApiUrl
      .replace(/\{number\}/gi, encodeURIComponent(intlNumber))
      .replace(/\{phone\}/gi, encodeURIComponent(clean11))
      .replace(/\{message\}/gi, encodeURIComponent(message))
      .replace(/\{apikey\}/gi, encodeURIComponent(config.apiKey))
      .replace(/\{senderid\}/gi, encodeURIComponent(config.senderId));
  }

  throw new Error('Unsupported or unconfigured live SMS provider');
}

export async function dispatchOutboundGatewayRequest(
  targetUrl: string,
  relay?: { outboundProxyUrl?: string; outboundProxySecret?: string },
  fetchFn: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; text: string; viaRelay: boolean }> {
  // Always enforce SSRF protection on the target SMS gateway URL itself (especially for custom_api)
  if (!isSafeOutboundProxyUrl(targetUrl)) {
    return {
      ok: false,
      status: 400,
      text: 'Blocked unsafe SMS gateway targetUrl (must be a public HTTPS endpoint).',
      viaRelay: false,
    };
  }

  const proxyUrl = (relay?.outboundProxyUrl || '').trim();

  if (proxyUrl) {
    if (!isSafeOutboundProxyUrl(proxyUrl)) {
      return {
        ok: false,
        status: 400,
        text: 'Blocked unsafe outboundProxyUrl (must be public HTTPS URL).',
        viaRelay: true,
      };
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (relay?.outboundProxySecret) {
      headers['x-relay-secret'] = relay.outboundProxySecret;
    }
    const res = await fetchFn(proxyUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ targetUrl, method: 'GET' }),
      signal: AbortSignal.timeout(10_000),
    });
    const raw = await res.text();
    try {
      const parsed = JSON.parse(raw) as { ok?: boolean; status?: number; text?: string };
      if (typeof parsed.text === 'string') {
        return {
          ok: Boolean(parsed.ok ?? res.ok),
          status: parsed.status ?? res.status,
          text: parsed.text,
          viaRelay: true,
        };
      }
    } catch {
      // Upstream relay returned plain text directly
    }
    return { ok: res.ok, status: res.status, text: raw, viaRelay: true };
  }

  const res = await fetchFn(targetUrl, {
    method: 'GET',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text, viaRelay: false };
}

export async function detectServerOutboundIp(
  relay?: { outboundProxyUrl?: string; outboundProxySecret?: string },
  fetchFn: typeof fetch = fetch
): Promise<{
  ip: string | null;
  viaRelay: boolean;
  isServerlessVercel: boolean;
  error?: string;
}> {
  const isServerlessVercel = Boolean(process.env.VERCEL);
  try {
    const res = await dispatchOutboundGatewayRequest(
      'https://api.ipify.org?format=json',
      relay,
      fetchFn
    );
    if (!res.ok) {
      return { ip: null, viaRelay: res.viaRelay, isServerlessVercel, error: `HTTP ${res.status}` };
    }
    const parsed = JSON.parse(res.text) as { ip?: string };
    return {
      ip: parsed.ip || null,
      viaRelay: res.viaRelay,
      isServerlessVercel,
    };
  } catch (err) {
    return {
      ip: null,
      viaRelay: Boolean(relay?.outboundProxyUrl),
      isServerlessVercel,
      error: err instanceof Error ? err.message : 'Unable to query outbound IP',
    };
  }
}

export function resolveOtpSigningSecret(gatewayApiKey?: string): string {
  const explicit = (
    process.env.OTP_SIGNING_SECRET ||
    process.env.CLOUD_REFRESH_COOKIE_SECRET ||
    process.env.PAYMENT_GATEWAY_SECRET ||
    ''
  ).trim();
  if (explicit.length >= 16) return explicit;

  const sbSecret = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  if (sbSecret.length >= 16) {
    return createHash('sha256')
      .update(`schoolpro-otp-sb-v1:${sbSecret}`, 'utf8')
      .digest('hex');
  }

  const sa = parseServiceAccountFromEnv();
  if (sa?.privateKey) {
    return createHash('sha256')
      .update(`schoolpro-otp-sa-v1:${sa.privateKey}`, 'utf8')
      .digest('hex');
  }

  if (gatewayApiKey && gatewayApiKey.trim().length >= 8) {
    return createHash('sha256')
      .update(`schoolpro-otp-gw-v1:${gatewayApiKey.trim()}`, 'utf8')
      .digest('hex');
  }

  if (!processEphemeralOtpSecret) {
    processEphemeralOtpSecret = randomBytes(32).toString('hex');
  }
  return processEphemeralOtpSecret;
}

export function generateSixDigitOtp(): string {
  return String(randomInt(100000, 1000000));
}

export function checkOtpRequestRateLimit(
  key: string,
  maxRequests = 5,
  windowMs = 15 * 60 * 1000,
  nowMs = Date.now()
): { allowed: boolean; retryAfterSec?: number } {
  const entry = memoryIpRateLimiter.get(key);
  if (!entry || nowMs - entry.windowStart > windowMs) {
    memoryIpRateLimiter.set(key, { count: 1, windowStart: nowMs });
    return { allowed: true };
  }
  if (entry.count >= maxRequests) {
    const remaining = Math.ceil((windowMs - (nowMs - entry.windowStart)) / 1000);
    return { allowed: false, retryAfterSec: Math.max(1, remaining) };
  }
  entry.count += 1;
  return { allowed: true };
}

export interface SmsGatewayDeliveryAssessment {
  delivered: boolean;
  errorCode?: string;
  rawError?: string;
  userMessageBn: string;
}

const BULKSMSBD_ERROR_MAP_BN: Record<number, string> = {
  1001: 'অবৈধ মোবাইল নম্বর (BulkSMSBD কোড 1001)। সঠিক ১১ ডিজিটের নম্বর দিন।',
  1002: 'SMS গেটওয়ের Sender ID সঠিক নয় বা নিষ্ক্রিয় (কোড 1002)। ড্যাশবোর্ড → SMS সেটিংস যাচাই করুন।',
  1003: 'SMS গেটওয়ের প্রয়োজনীয় তথ্য (API Key / Sender ID) অসম্পূর্ণ (কোড 1003)। ড্যাশবোর্ড → SMS সেটিংসে Sender ID সংরক্ষণ করুন।',
  1005: 'SMS গেটওয়ের অভ্যন্তরীণ ত্রুটি হয়েছে (কোড 1005)। কিছুক্ষণ পর পুনরায় চেষ্টা করুন।',
  1006: 'SMS গেটওয়ে অ্যাকাউন্টের ব্যালেন্স ভ্যালিডেশন ব্যর্থ হয়েছে (কোড 1006)।',
  1007: 'SMS গেটওয়ে অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই (কোড 1007)। অনুগ্রহ করে SMS রিচার্জ করুন।',
  1011: 'SMS গেটওয়ে ইউজার আইডি পাওয়া যায়নি (কোড 1011)।',
  1012: 'SMS গেটওয়ে অ্যাকাউন্ট স্থগিত বা নিষ্ক্রিয় রয়েছে (কোড 1012)।',
  1013: 'Sender ID-তে সঠিক গেটওয়ে অনুমোদন নেই (কোড 1013)।',
  1014: 'Sender Type পাওয়া যায়নি (কোড 1014)।',
  1015: 'Sender ID-র সাথে ভ্যালিড গেটওয়ে যুক্ত নেই (কোড 1015)।',
  1016: 'Sender ID-র প্রাইস ইনফো পাওয়া যায়নি (কোড 1016)।',
  1017: 'Sender ID-র রেট কনফিগারেশন পাওয়া যায়নি (কোড 1017)।',
  1019: 'এই অ্যাকাউন্টের প্রাইস প্ল্যান নিষ্ক্রিয় রয়েছে (কোড 1019)।',
  1020: 'প্যারেন্ট অ্যাকাউন্ট পাওয়া যায়নি (কোড 1020)।',
  1021: 'প্যারেন্ট অ্যাকাউন্টের রেট পাওয়া যায়নি (কোড 1021)।',
  1031: 'আপনার BulkSMSBD অ্যাকাউন্ট এখনো ভেরিফায়েড নয় (কোড 1031)।',
  1032: 'BulkSMSBD-তে সার্ভারের IP হোয়াইটলিস্ট করা নেই (কোড 1032: IP Not Whitelisted)। BulkSMSBD ড্যাশবোর্ড থেকে IP Whitelist বন্ধ করুন অথবা স্থায়ী IP রিলে যুক্ত করুন।',
};

/**
 * Provider-aware delivery verification for live Bangladesh SMS gateways.
 * BulkSMSBD returns HTTP 200 even on errors (e.g. response_code 1032 IP Not Whitelisted or 1007 Low Balance),
 * where ONLY response_code === 202 indicates the SMS was accepted for delivery.
 */
export function evaluateSmsGatewayDelivery(
  provider: LiveSmsProvider,
  httpOk: boolean,
  httpStatus: number,
  responseText: string,
): SmsGatewayDeliveryAssessment {
  const raw = String(responseText || '').trim();
  const lower = raw.toLowerCase();

  if (!httpOk || !raw) {
    return {
      delivered: false,
      errorCode: httpStatus ? `HTTP_${httpStatus}` : 'EMPTY_RESPONSE',
      rawError: raw || `HTTP ${httpStatus}`,
      userMessageBn:
        'SMS গেটওয়ে সার্ভার থেকে সাড়া পাওয়া যায়নি। অনুগ্রহ করে গেটওয়ে সংযোগ ও ব্যালেন্স যাচাই করুন।',
    };
  }

  let parsedJson: Record<string, unknown> | null = null;
  if (raw.startsWith('{') || raw.startsWith('[')) {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsedJson = obj as Record<string, unknown>;
      }
    } catch {
      // Fall through to plain-text evaluation
    }
  }

  if (provider === 'bulksmsbd') {
    const rawCode = parsedJson?.response_code;
    const numericCode =
      rawCode !== undefined && rawCode !== null && String(rawCode).trim() !== ''
        ? Number(rawCode)
        : Number.NaN;
    if (Number.isFinite(numericCode)) {
      if (numericCode === 202) {
        return {
          delivered: true,
          userMessageBn: 'SMS সফলভাবে গেটওয়েতে জমা হয়েছে।',
        };
      }
      const errMsg = String(parsedJson?.error_message || '').trim();
      return {
        delivered: false,
        errorCode: String(numericCode),
        rawError: errMsg || raw.slice(0, 200),
        userMessageBn:
          BULKSMSBD_ERROR_MAP_BN[numericCode] ||
          `SMS গেটওয়ে (BulkSMSBD) OTP পাঠাতে ব্যর্থ হয়েছে (কোড ${numericCode}${errMsg ? `: ${errMsg}` : ''})।`,
      };
    }
    if (lower.includes('submitted successfully') || lower.includes('"response_code":202')) {
      return { delivered: true, userMessageBn: 'SMS সফলভাবে গেটওয়েতে জমা হয়েছে।' };
    }
  }

  if (parsedJson) {
    const statusStr = String(parsedJson.status || '').trim().toLowerCase();
    const errMsg = String(parsedJson.error_message || parsedJson.error || '').trim();
    const rawCode = parsedJson.response_code ?? parsedJson.error_code;
    const numericCode =
      rawCode !== undefined && rawCode !== null && String(rawCode).trim() !== ''
        ? Number(rawCode)
        : Number.NaN;
    if (
      statusStr === 'error' ||
      statusStr === 'failed' ||
      (errMsg.length > 0 && statusStr !== 'success' && numericCode !== 202) ||
      (Number.isFinite(numericCode) && numericCode >= 1000)
    ) {
      return {
        delivered: false,
        errorCode: Number.isFinite(numericCode) ? String(numericCode) : 'GATEWAY_ERROR',
        rawError: errMsg || raw.slice(0, 200),
        userMessageBn:
          (Number.isFinite(numericCode) && BULKSMSBD_ERROR_MAP_BN[numericCode]) ||
          `SMS গেটওয়ে OTP পাঠাতে ব্যর্থ হয়েছে (${errMsg || 'API Key, ব্যালেন্স ও IP অনুমোদন যাচাই করুন'})।`,
      };
    }
  }

  const genericFailurePatterns: Array<{ pattern: RegExp; code: string; msgBn: string }> = [
    {
      pattern: /ip\s*not\s*(whitelisted|allowed)|ip\s*blocked/i,
      code: 'IP_BLOCKED',
      msgBn:
        'SMS গেটওয়েতে সার্ভারের IP অনুমোদিত (Whitelisted) নয়। গেটওয়ে প্যানেলে IP Whitelist বন্ধ করুন অথবা স্থায়ী IP রিলে সেট করুন।',
    },
    {
      pattern: /insufficient\s*balance|low\s*balance|no\s*credit/i,
      code: 'LOW_BALANCE',
      msgBn: 'SMS গেটওয়ে অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই। অনুগ্রহ করে SMS রিচার্জ করুন।',
    },
    {
      pattern: /invalid\s*(api|key|token|sender)|unauthorized/i,
      code: 'INVALID_CREDENTIALS',
      msgBn: 'SMS গেটওয়ের API Key বা Sender ID সঠিক নয়। ড্যাশবোর্ড → SMS সেটিংস যাচাই করুন।',
    },
    {
      pattern: /"response_code"\s*:\s*(1001|1002|1003|1005|1006|1007|1011|1012|1013|1014|1015|1016|1017|1019|1020|1021|1031|1032)/i,
      code: 'GATEWAY_REJECTED',
      msgBn:
        'SMS গেটওয়ে OTP পাঠাতে ব্যর্থ হয়েছে। অনুগ্রহ করে গেটওয়ের API Key, Sender ID, ব্যালেন্স এবং IP অনুমোদন যাচাই করুন।',
    },
  ];

  for (const check of genericFailurePatterns) {
    if (check.pattern.test(raw)) {
      return {
        delivered: false,
        errorCode: check.code,
        rawError: raw.slice(0, 200),
        userMessageBn: check.msgBn,
      };
    }
  }

  return {
    delivered: true,
    userMessageBn: 'SMS সফলভাবে গেটওয়েতে পাঠানো হয়েছে।',
  };
}

export type OtpResetRole = 'admin' | 'teacher' | 'staff';

interface SealedOtpPayload {
  nonce: string;
  role: OtpResetRole;
  targetRole?: OtpResetRole;
  targetId: string;
  phoneHash: string;
  otpHash: string;
  exp: number;
}

export function createSealedOtpChallenge(params: {
  role: OtpResetRole;
  targetRole?: OtpResetRole;
  targetId: string;
  phone: string;
  otp: string;
  signingSecret: string;
  ttlMs?: number;
  nowMs?: number;
}): { token: string; nonce: string; expiresAt: number } {
  const now = params.nowMs ?? Date.now();
  const expiresAt = now + (params.ttlMs ?? 5 * 60 * 1000);
  const nonce = randomBytes(12).toString('hex');
  const cleanPhone = normalizeBdPhone(params.phone);
  const phoneHash = createHmac('sha256', params.signingSecret)
    .update(`phone:${cleanPhone}`)
    .digest('hex');
  const otpHash = createHmac('sha256', params.signingSecret)
    .update(`otp:${nonce}:${cleanPhone}:${params.otp}`)
    .digest('hex');

  const payload: SealedOtpPayload = {
    nonce,
    role: params.role,
    ...(params.targetRole && params.targetRole !== params.role
      ? { targetRole: params.targetRole }
      : {}),
    targetId: params.targetId,
    phoneHash,
    otpHash,
    exp: expiresAt,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', params.signingSecret)
    .update(payloadB64)
    .digest('base64url');

  return { token: `${payloadB64}.${sig}`, nonce, expiresAt };
}

function timingSafeHexEq(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export function verifySealedOtpChallenge(params: {
  token: string;
  role: OtpResetRole;
  phone: string;
  enteredOtp: string;
  signingSecret: string;
  nowMs?: number;
  maxAttempts?: number;
}): {
  valid: boolean;
  targetId?: string;
  targetRole?: OtpResetRole;
  nonce?: string;
  locked?: boolean;
  remainingAttempts?: number;
  error?: string;
} {
  const now = params.nowMs ?? Date.now();
  const maxAttempts = params.maxAttempts ?? 5;
  const parts = String(params.token || '').split('.');
  if (parts.length !== 2) {
    return { valid: false, error: 'অবৈধ OTP চ্যালেঞ্জ টোকেন। অনুগ্রহ করে নতুন OTP পাঠান।' };
  }

  const [payloadB64, sig] = parts;
  const expectedSig = createHmac('sha256', params.signingSecret)
    .update(payloadB64)
    .digest('base64url');
  if (!timingSafeHexEq(sig, expectedSig)) {
    return { valid: false, error: 'OTP সেশন যাচাই ব্যর্থ হয়েছে। অনুগ্রহ করে নতুন OTP পাঠান।' };
  }

  let payload: SealedOtpPayload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SealedOtpPayload;
  } catch {
    return { valid: false, error: 'OTP সেশন ডেটা অকার্যকর।' };
  }

  if (payload.role !== params.role) {
    return { valid: false, error: 'OTP রোল অমিল রয়েছে।' };
  }

  if (now > payload.exp) {
    memoryAttemptTracker.delete(payload.nonce);
    return { valid: false, error: 'OTP কোডের মেয়াদ (৫ মিনিট) শেষ হয়ে গেছে। নতুন OTP পাঠান।' };
  }

  const cleanPhone = normalizeBdPhone(params.phone);
  const expectedPhoneHash = createHmac('sha256', params.signingSecret)
    .update(`phone:${cleanPhone}`)
    .digest('hex');
  if (!timingSafeHexEq(payload.phoneHash, expectedPhoneHash)) {
    return { valid: false, error: 'মোবাইল নম্বরটি প্রেরিত OTP-এর সাথে মিলছে না।' };
  }

  const attemptRecord = memoryAttemptTracker.get(payload.nonce) || {
    attempts: 0,
    expiresAt: payload.exp,
  };
  if (attemptRecord.attempts >= maxAttempts) {
    return {
      valid: false,
      nonce: payload.nonce,
      locked: true,
      remainingAttempts: 0,
      error: 'পরপর ৫ বার ভুল OTP দেওয়ার কারণে এই কোডটি বাতিল করা হয়েছে। অনুগ্রহ করে নতুন OTP পাঠান।',
    };
  }

  const cleanOtp = normalizeBdPhone(params.enteredOtp);
  const candidateOtpHash = createHmac('sha256', params.signingSecret)
    .update(`otp:${payload.nonce}:${cleanPhone}:${cleanOtp}`)
    .digest('hex');

  if (!timingSafeHexEq(payload.otpHash, candidateOtpHash)) {
    attemptRecord.attempts += 1;
    memoryAttemptTracker.set(payload.nonce, attemptRecord);
    const remaining = Math.max(0, maxAttempts - attemptRecord.attempts);
    return {
      valid: false,
      nonce: payload.nonce,
      locked: remaining === 0,
      remainingAttempts: remaining,
      error:
        remaining === 0
          ? 'পরপর ৫ বার ভুল OTP দেওয়ার কারণে এই কোডটি বাতিল করা হয়েছে। নতুন OTP পাঠান।'
          : `ভুল OTP কোড! আপনার মোবাইলের SMS ইনবক্স থেকে সঠিক ৬ ডিজিটের কোড দিন (বাকি সুযোগ: ${remaining} বার)।`,
    };
  }

  memoryAttemptTracker.delete(payload.nonce);
  return {
    valid: true,
    targetId: payload.targetId,
    targetRole: payload.targetRole || payload.role,
    nonce: payload.nonce,
  };
}

export interface PreEnteredTeacherLite {
  id: string;
  name?: string;
  mobile?: string;
  phone?: string;
  status?: string;
  email?: string;
  passwordHash?: string;
}

export interface PreEnteredStaffLite {
  id: string;
  name?: string;
  username?: string;
  mobile?: string;
  role?: string;
  active?: boolean;
}

export function matchPreEnteredRecipient(params: {
  role: OtpResetRole;
  phone: string;
  teachers: PreEnteredTeacherLite[];
  staffAccounts?: PreEnteredStaffLite[];
  adminRecoveryPhone?: string | null;
  adminUid?: string;
}): {
  allowed: boolean;
  targetId?: string;
  resolvedRole?: OtpResetRole;
  recipientName?: string;
  error?: string;
} {
  const cleanPhone = normalizeBdPhone(params.phone);
  if (!cleanPhone || cleanPhone.length < 11) {
    return {
      allowed: false,
      error: 'অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 018XXXXXXXX)।',
    };
  }

  const findActiveStaffByPhone = () =>
    (params.staffAccounts || []).find((s) => {
      if (s.active === false) return false;
      const m = normalizeBdPhone(s.mobile);
      return Boolean(m && m === cleanPhone);
    });

  if (params.role === 'staff') {
    const matchedStaff = findActiveStaffByPhone();
    if (!matchedStaff) {
      return {
        allowed: false,
        error:
          'এই মোবাইল নম্বরটি সক্রিয় কোনো অ্যাডমিন বা একাউন্স স্টাফ অ্যাকাউন্টের সাথে নিবন্ধিত নেই।',
      };
    }
    return {
      allowed: true,
      targetId: matchedStaff.id,
      resolvedRole: 'staff',
      recipientName: matchedStaff.name || matchedStaff.username || 'স্টাফ অ্যাকাউন্ট',
    };
  }

  if (params.role === 'admin') {
    const registeredAdmin = normalizeBdPhone(params.adminRecoveryPhone);
    if (registeredAdmin && cleanPhone === registeredAdmin) {
      return {
        allowed: true,
        targetId: params.adminUid || DESIGNATED_FIREBASE_ADMIN_UID,
        resolvedRole: 'admin',
        recipientName: 'প্রধান শিক্ষক / অ্যাডমিন',
      };
    }
    // Also allow active Admin / Super Admin / Accounts users stored in `staff_accounts` to recover via Admin tab
    const matchedStaff = findActiveStaffByPhone();
    if (matchedStaff) {
      return {
        allowed: true,
        targetId: matchedStaff.id,
        resolvedRole: 'staff',
        recipientName: matchedStaff.name || matchedStaff.username || 'অ্যাডমিন / স্টাফ',
      };
    }
    if (!registeredAdmin) {
      return {
        allowed: false,
        error:
          'সিস্টেমে অ্যাডমিনের নিবন্ধিত রিকভারি মোবাইল নম্বর সেট করা নেই। ড্যাশবোর্ড সেটিংসে অ্যাডমিনের মোবাইল নম্বর সংরক্ষণ করুন।',
      };
    }
    return {
      allowed: false,
      error: 'এই মোবাইল নম্বরটি পূর্বে নিবন্ধিত অ্যাডমিন বা স্টাফ নম্বরের সাথে মেলেনি!',
    };
  }

  const matched = params.teachers.find((t) => {
    const status = String(t.status || 'active').toLowerCase();
    if (status === 'inactive' || status === 'disabled' || status === 'suspended') {
      return false;
    }
    const m1 = normalizeBdPhone(t.mobile);
    const m2 = normalizeBdPhone(t.phone);
    return (m1 && m1 === cleanPhone) || (m2 && m2 === cleanPhone);
  });

  if (!matched) {
    return {
      allowed: false,
      error:
        'এই মোবাইল নম্বরটি অ্যাডমিন কর্তৃক পূর্বে নিবন্ধিত কোনো সক্রিয় শিক্ষকের সাথে মেলেনি। অনুগ্রহ করে প্রধান শিক্ষকের সাথে যোগাযোগ করুন।',
    };
  }

  return {
    allowed: true,
    targetId: matched.id,
    resolvedRole: 'teacher',
    recipientName: matched.name || 'শিক্ষক',
  };
}

export async function recordOtpChallengeInFirestore(
  nonce: string,
  expiresAt: number
): Promise<boolean> {
  if (!isServiceAccountConfigured()) return true;
  return patchFirestoreDocumentAdmin('otp_challenges', nonce, {
    attempts: 0,
    used: false,
    expiresAt,
    createdAt: new Date().toISOString(),
  }).catch(() => false);
}

export async function checkAndConsumeFirestoreChallenge(
  nonce: string,
  isCorrectOtp: boolean,
  maxAttempts = 5
): Promise<{ allowed: boolean; error?: string }> {
  if (!isServiceAccountConfigured()) {
    return { allowed: true };
  }
  try {
    const doc = await getFirestoreDocumentAdmin('otp_challenges', nonce);
    if (!doc) {
      return {
        allowed: false,
        error: 'OTP সেশনটি ইতিমধ্যে ব্যবহৃত হয়েছে বা বাতিল হয়েছে। অনুগ্রহ করে নতুন OTP পাঠান।',
      };
    }
    if (doc.used === true) {
      return {
        allowed: false,
        error: 'এই OTP কোডটি ইতিমধ্যে ব্যবহৃত হয়েছে। অনুগ্রহ করে নতুন OTP পাঠান।',
      };
    }
    const attempts = Number(doc.attempts || 0);
    if (attempts >= maxAttempts) {
      return {
        allowed: false,
        error: 'পরপর ৫ বার ভুল OTP দেওয়ার কারণে এই কোডটি বাতিল করা হয়েছে।',
      };
    }
    if (!isCorrectOtp) {
      const updated = await patchFirestoreDocumentAdmin('otp_challenges', nonce, {
        attempts: attempts + 1,
      });
      if (!updated) {
        return {
          allowed: false,
          error: 'OTP নিরাপত্তা যাচাইকরণ সাময়িকভাবে অপ্রাপ্য। অনুগ্রহ করে আবার চেষ্টা করুন।',
        };
      }
      return { allowed: true };
    }
    const deleted = await deleteFirestoreDocumentAdmin('otp_challenges', nonce);
    if (!deleted) {
      return {
        allowed: false,
        error: 'OTP নিরাপত্তা ভল্ট আপডেট করতে ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      };
    }
    return { allowed: true };
  } catch {
    return {
      allowed: false,
      error: 'OTP নিরাপত্তা ভল্ট সাময়িকভাবে অপ্রাপ্য। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  }
}

export async function loadPreEnteredDirectoryFromFirestore(
  gatewayConfig?: ServerSmsGatewayConfig | null
): Promise<{
  teachers: PreEnteredTeacherLite[];
  staffAccounts: PreEnteredStaffLite[];
  adminRecoveryPhone: string;
  adminUid: string;
  schoolName: string;
}> {
  const teachers: PreEnteredTeacherLite[] = [];
  const staffAccounts: PreEnteredStaffLite[] = [];
  let adminRecoveryPhone = normalizeBdPhone(
    gatewayConfig?.adminRecoveryPhone || process.env.ADMIN_RECOVERY_PHONE || ''
  );
  const adminUid =
    gatewayConfig?.adminUid || process.env.ADMIN_FIREBASE_UID || DESIGNATED_FIREBASE_ADMIN_UID;
  let schoolName = gatewayConfig?.brandName || 'Boraitoli HS';

  if (isServiceAccountConfigured()) {
    const [teacherDocs, staffDocs, settingsDoc] = await Promise.all([
      listFirestoreCollectionAdmin('teachers').catch(() => []),
      listFirestoreCollectionAdmin('staff_accounts').catch(() => []),
      getFirestoreDocumentAdmin('settings', 'general').catch(() => null),
    ]);

    for (const d of teacherDocs) {
      teachers.push({
        id: d.id,
        name: String(d.name || ''),
        mobile: String(d.mobile || ''),
        phone: String(d.phone || ''),
        status: String(d.status || 'active'),
        email: String(d.email || ''),
        passwordHash: String(d.passwordHash || ''),
      });
    }

    for (const s of staffDocs) {
      const statusStr = String(s.status || 'active').toLowerCase();
      staffAccounts.push({
        id: s.id,
        name: String(s.name || ''),
        username: String(s.username || ''),
        mobile: String(s.mobile || ''),
        role: String(s.role || ''),
        active: s.active !== false && statusStr === 'active',
      });
    }

    if (!adminRecoveryPhone && settingsDoc?.phone) {
      adminRecoveryPhone = normalizeBdPhone(String(settingsDoc.phone));
    }
    if (settingsDoc?.schoolNameEn) {
      schoolName = String(settingsDoc.schoolNameEn);
    } else if (settingsDoc?.schoolName) {
      schoolName = String(settingsDoc.schoolName);
    }
  }

  return { teachers, staffAccounts, adminRecoveryPhone, adminUid, schoolName };
}

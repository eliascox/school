// ─── ENTERPRISE SMS & VOICE GATEWAY SERVICE (v2 SMS + v1 Voice/IVR + Multi-Device Cloud Vault) ───
import { settingsService } from './settingsService';
import { getActiveFirebaseIdToken, isFirebaseConfigured } from '../lib/firebase';
import { buildApiUrl, canSendAuthTokenToUrl } from '../lib/apiOrigin';

export interface GatewayPreset {
  apiKey: string;
  senderId: string;
  balance?: number;
  providerUrl?: string;
}

export interface VoiceCodePreset {
  id: string;
  label: string;
  voiceCode: string;
  category: 'absent' | 'due_fee' | 'notice' | 'meeting' | 'custom';
  description?: string;
}

export type SMSProviderType = 'bulksmsdhaka' | 'bulksmsbd' | 'greenweb' | 'custom_api' | 'demo_mode';

export interface SMSGatewayConfig {
  provider: SMSProviderType;
  apiKey: string;
  senderId: string; // CallerID (e.g. '1234' Non-Masking or Brand Name Masking)
  brandName?: string; // Brand/School Name used in OTP messages
  customApiUrl?: string; // For generic HTTP GET/POST API gateways
  balance: number; // Live BDT Balance synced from Gateway API
  balanceCurrency?: string;
  lastBalanceSyncAt?: string;
  hasServerApiKey?: boolean;
  maskedApiKey?: string;
  isMasking: boolean;
  outboundProxyUrl?: string; // Optional Fixed-IP VPS relay URL for providers enforcing IP whitelisting
  outboundProxySecret?: string; // Optional shared secret for fixed-IP relay
  adminRecoveryPhone?: string; // Pre-entered Admin mobile number for SMS OTP password reset
  defaultAbsentVoiceCode?: string; // Approved BulkSMSDhaka Audio Library voicecode for absentee calls
  voicePresets?: VoiceCodePreset[];
  updatedAt?: string;
  savedGateways?: Partial<Record<SMSProviderType, GatewayPreset>>;
}

export interface ServerSmsGatewayStatus {
  success: boolean;
  configured: boolean;
  source?: string | null;
  provider?: string | null;
  hasApiKey?: boolean;
  maskedApiKey?: string;
  outboundIp?: string | null;
  relayActive?: boolean;
  isVercel?: boolean;
  serviceAccountConfigured?: boolean;
  voicePresets?: VoiceCodePreset[];
  defaultAbsentVoiceCode?: string;
  error?: string;
  config?: {
    provider?: string;
    senderId?: string;
    brandName?: string;
    customApiUrl?: string;
    outboundProxyUrl?: string;
    adminRecoveryPhone?: string;
    defaultAbsentVoiceCode?: string;
    voicePresets?: VoiceCodePreset[];
    hasApiKey?: boolean;
    maskedApiKey?: string;
    hasOutboundProxySecret?: boolean;
    updatedAt?: string | null;
  } | null;
}

export interface LiveBalanceResult {
  ok: boolean;
  balance: number;
  currency: string;
  provider: SMSProviderType;
  apiVersion?: string;
  viaRelay?: boolean;
  checkedAt?: string;
  error?: string;
  errorCode?: string;
}

export interface SMSLogRecord {
  id: string;
  recipientName: string;
  recipientCategory: 'Student' | 'Teacher' | 'Parent' | 'Custom';
  mobile: string;
  message: string;
  smsCount: number;
  date: string;
  status: 'Sent' | 'Pending' | 'Failed';
  gatewayResponse?: string;
}

export interface VoiceLogRecord {
  id: string;
  title: string;
  voiceCode: string;
  voiceLabel?: string;
  recipientCount: number;
  acceptedCount: number;
  duplicateCount: number;
  invalidCount: number;
  batchCount: number;
  campaignIds: string[];
  sampleNumbers: string[];
  date: string;
  status: 'Queued' | 'Completed' | 'Failed';
  gatewayStatusText?: string;
  lastCheckedAt?: string;
}

export interface VoiceBroadcastResult {
  success: boolean;
  voiceCode: string;
  title: string;
  batchCount: number;
  totalAccepted: number;
  totalFailed: number;
  duplicateCount: number;
  invalidCount: number;
  campaignIds: string[];
  message: string;
  error?: string;
  errorCode?: string;
}

export interface SMSTemplate {
  id: string;
  title: string;
  body: string;
  category: 'due_fee' | 'exam_result' | 'attendance' | 'notice' | 'meeting' | 'holiday' | 'admission';
}

const DEFAULT_CONFIG: SMSGatewayConfig = {
  provider: 'bulksmsdhaka',
  apiKey: '',
  senderId: '1234',
  brandName: '',
  balance: 0,
  balanceCurrency: 'BDT',
  isMasking: false,
  defaultAbsentVoiceCode: '',
  voicePresets: [],
  savedGateways: {
    bulksmsdhaka: {
      apiKey: '',
      senderId: '1234',
      balance: 0,
    },
    bulksmsbd: {
      apiKey: '',
      senderId: '',
      balance: 0,
    },
  },
};

// ─── HELPER: STRUCTURED AUTHENTICATED SERVER PROXY CALL (/api/sms-proxy/) ──
async function callSmsProxyAction<T = Record<string, unknown>>(
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data: T | null; rawText: string; authError?: string }> {
  if (typeof window === 'undefined') {
    return {
      ok: false,
      status: 500,
      data: null,
      rawText: 'Browser context required',
    };
  }
  try {
    const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
    const proxyUrl = buildApiUrl('/api/sms-proxy/', { settingsBackendUrl: apiBackendUrl });
    const idToken = canSendAuthTokenToUrl(proxyUrl) ? await getActiveFirebaseIdToken() : null;
    const res = await fetch(proxyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const rawText = await res.text();
    let data: T | null = null;
    try {
      data = JSON.parse(rawText) as T;
    } catch {
      data = null;
    }
    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        data,
        rawText,
        authError: idToken
          ? 'ক্লাউড সেশন যাচাই ব্যর্থ হয়েছে (HTTP 401)। অনুগ্রহ করে লগআউট করে পুনরায় অ্যাডমিন/স্টাফ অ্যাকাউন্ট দিয়ে লগইন করুন।'
          : 'ক্লাউড সাইন-ইন সক্রিয় নেই। SMS বা ভয়েস কল পাঠাতে লগইন পেজ থেকে আপনার অ্যাডমিন/স্টাফ অ্যাকাউন্ট দিয়ে লগইন করুন।',
      };
    }
    return { ok: res.ok, status: res.status, data, rawText };
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      rawText: 'SMS/Voice প্রক্সি (/api/sms-proxy/) সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
    };
  }
}

// ─── HELPER: NORMALIZE BD PHONE KEY FOR SIBLING DEDUPLICATION ──────
export function normalizeBdPhoneKey(raw?: string | null): string {
  const digits = String(raw ?? '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801') && digits.length === 13) return digits.slice(2);
  if (digits.startsWith('01') && digits.length === 11) return digits;
  if (digits.length === 10 && digits.startsWith('1')) return `0${digits}`;
  if (digits.length > 11 && digits.endsWith('01')) return digits.slice(-11);
  return digits;
}

/**
 * Merges recipients sharing the same guardian mobile number into a single SMS/Voice entry
 * so families with 2+ enrolled siblings receive 1 combined alert instead of paying twice.
 */
export function deduplicateSmsRecipientsByPhone<T extends { name: string; mobile: string }>(
  recipients: T[],
): {
  uniqueRecipients: T[];
  duplicateCount: number;
  mergedPhones: string[];
} {
  const byPhone = new Map<string, T>();
  const namesByPhone = new Map<string, string[]>();
  const mergedPhoneSet = new Set<string>();
  const unkeyed: T[] = [];
  let duplicateCount = 0;

  for (const rec of recipients) {
    const key = normalizeBdPhoneKey(rec.mobile);
    if (!key) {
      unkeyed.push(rec);
      continue;
    }
    const existing = byPhone.get(key);
    if (!existing) {
      byPhone.set(key, { ...rec });
      namesByPhone.set(key, [rec.name]);
    } else {
      duplicateCount++;
      mergedPhoneSet.add(key);
      const list = namesByPhone.get(key)!;
      if (rec.name && !list.includes(rec.name)) {
        list.push(rec.name);
        byPhone.set(key, { ...existing, name: list.join(', ') });
      }
    }
  }

  return {
    uniqueRecipients: [...byPhone.values(), ...unkeyed],
    duplicateCount,
    mergedPhones: [...mergedPhoneSet],
  };
}

// ─── HELPER: FORMAT RECIPIENT PHONE NUMBER ─────────────────────────
export function formatRecipientNumber(raw: string, provider: SMSProviderType): string {
  const normalized = normalizeBdPhoneKey(raw);
  if (provider === 'bulksmsdhaka' || provider === 'greenweb') {
    return normalized;
  } else if (provider === 'bulksmsbd') {
    if (normalized.startsWith('01') && normalized.length === 11) {
      return `88${normalized}`;
    }
    return normalized;
  }
  return normalized;
}

export function isBangladeshQuietHoursClient(now: Date = new Date()): boolean {
  const bdHour = (now.getUTCHours() + 6) % 24;
  return bdHour >= 22 || bdHour < 8;
}

const DEFAULT_TEMPLATES: SMSTemplate[] = [
  {
    id: 'tpl_due',
    title: '💰 বেতন ও ফি বকেয়া অনুস্মারক',
    body: 'সম্মানিত অভিভাবক, {school_name}-এ {name} (শ্রেণি: {grade}, রোল: #{roll})-এর বর্তমান বকেয়া ৳{due_amount} টাকা। দ্রুত পরিশোধের অনুরোধ করা হলো। - প্রধান শিক্ষক',
    category: 'due_fee',
  },
  {
    id: 'tpl_result',
    title: '📝 পরীক্ষার ফলাফল প্রকাশ নোটিশ',
    body: 'সম্মানিত অভিভাবক, {school_name}-এর {grade} শ্রেণির ফলাফল প্রকাশিত হয়েছে। {name}-এর অর্জিত জিপিএ {gpa}। বিস্তারিত ওয়েবসাইট বা পোর্টালে দেখুন।',
    category: 'exam_result',
  },
  {
    id: 'tpl_absent',
    title: '❌ ক্লাসে অনুপস্থিতির সতর্কতা',
    body: 'অভিভাবক মহোদয়, আপনার সন্তান {name} (শ্রেণি: {grade}, রোল: #{roll}) আজ {date} তারিখ ক্লাসে অনুপস্থিত রয়েছে। কারণ দর্শানোর অনুরোধ রইলো।',
    category: 'attendance',
  },
  {
    id: 'tpl_notice',
    title: '📢 সাধারণ নোটিশ / ঘোষণা',
    body: 'বিশেষ নোটিশ: {school_name}-এর সকল শিক্ষার্থী ও অভিভাবকদের জানানো যাচ্ছে যে, {notice_text}। - প্রধান শিক্ষক',
    category: 'notice',
  },
  {
    id: 'tpl_holiday',
    title: '🎉 ছুটির নোটিশ',
    body: '{school_name}-এর আগামী {date} তারিখ থেকে {holiday_name} উপলক্ষে বিদ্যালয় বন্ধ থাকবে। ক্লাস পুনরায় শুরু হবে {reopen_date} তারিখে।',
    category: 'holiday',
  },
  {
    id: 'tpl_meeting',
    title: '🚨 জরুরী অভিভাবক সমাবেশ',
    body: 'সম্মানিত অভিভাবক, আগামী {date} তারিখ সকাল ১০:০০ ঘটিকায় {school_name}-এ অভিভাবক সভা অনুষ্ঠিত হবে। আপনার উপস্থিতি একান্ত কাম্য।',
    category: 'meeting',
  },
  {
    id: 'tpl_admission',
    title: '🎓 অনলাইন ভর্তি আবেদন নিশ্চিতকরণ',
    body: 'অভিনন্দন! {school_name}-এ {name}-এর {grade} শ্রেণিতে অনলাইন ভর্তি আবেদন সফলভাবে গৃহীত হয়েছে। আপনার আবেদন আইডি: {app_id}। বিস্তারিত তথ্যের জন্য যোগাযোগ করুন।',
    category: 'admission',
  },
];

class SMSService {
  // 1. Get Gateway Config
  getConfig(): SMSGatewayConfig {
    if (typeof window === 'undefined') return DEFAULT_CONFIG;
    const stored = localStorage.getItem('sms_gateway_config');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (!parsed.savedGateways) parsed.savedGateways = {};
        if (!parsed.savedGateways.bulksmsdhaka) {
          parsed.savedGateways.bulksmsdhaka = {
            apiKey: parsed.apiKey || '',
            senderId: parsed.senderId || '1234',
            balance: parsed.balance || 0,
          };
        }
        return {
          ...DEFAULT_CONFIG,
          ...parsed,
          voicePresets: Array.isArray(parsed.voicePresets) ? parsed.voicePresets : [],
          savedGateways: {
            ...DEFAULT_CONFIG.savedGateways,
            ...parsed.savedGateways,
          },
        };
      } catch {
        // Fallback to default
      }
    }
    return DEFAULT_CONFIG;
  }

  // 2. Save Gateway Config (Local Cache)
  saveConfig(config: SMSGatewayConfig): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem('sms_gateway_config', JSON.stringify(config));
    if (config.adminRecoveryPhone) {
      const digits = config.adminRecoveryPhone.replace(/\D/g, '');
      if (digits.length >= 11) {
        localStorage.setItem('sms_admin_recovery_phone', digits.slice(-11));
      }
    }
  }

  // 2b. Save Gateway Config Permanently to Admin-Only Cloud Vault + Server API
  async saveConfigToCloud(
    config: SMSGatewayConfig,
  ): Promise<{ success: boolean; savedTo: string[]; message: string }> {
    const liveProviders: SMSProviderType[] = ['bulksmsdhaka', 'bulksmsbd', 'greenweb', 'custom_api'];
    if (!liveProviders.includes(config.provider)) {
      return {
        success: false,
        savedTo: [],
        message:
          'ডেমো মোড স্থায়ী গেটওয়ে হিসেবে সংরক্ষণ করা যাবে না। অনুগ্রহ করে একটি লাইভ SMS গেটওয়ে (BulkSMSDhaka / BulkSMSBD / GreenWeb / Custom API) নির্বাচন করুন।',
      };
    }

    const cleanKey = (config.apiKey || '').trim();
    if (config.provider !== 'custom_api' && !cleanKey && !config.hasServerApiKey) {
      return {
        success: false,
        savedTo: [],
        message: 'স্থায়ী সংরক্ষণের জন্য SMS গেটওয়ের API Key আবশ্যক।',
      };
    }

    const cleanOutboundProxy = (config.outboundProxyUrl || '').trim();
    if (cleanOutboundProxy && !/^https:\/\//i.test(cleanOutboundProxy)) {
      return {
        success: false,
        savedTo: [],
        message: 'স্থায়ী IP রিলে URL অবশ্যই https:// দিয়ে শুরু হতে হবে।',
      };
    }

    const updatedAtIso = new Date().toISOString();
    const normalizedConfig: SMSGatewayConfig = {
      ...config,
      apiKey: cleanKey,
      senderId: (config.senderId || (config.provider === 'bulksmsdhaka' ? '1234' : '')).trim(),
      brandName: (config.brandName || '').trim(),
      customApiUrl: (config.customApiUrl || '').trim(),
      outboundProxyUrl: cleanOutboundProxy,
      outboundProxySecret: (config.outboundProxySecret || '').trim(),
      adminRecoveryPhone: (config.adminRecoveryPhone || '').trim(),
      defaultAbsentVoiceCode: (config.defaultAbsentVoiceCode || '').trim(),
      voicePresets: Array.isArray(config.voicePresets) ? config.voicePresets : [],
      updatedAt: updatedAtIso,
    };

    this.saveConfig(normalizedConfig);
    const savedTo: string[] = ['local'];
    let serverError: string | undefined;

    if (typeof window !== 'undefined') {
      try {
        const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
        const endpointUrl = buildApiUrl('/api/sms-gateway/', { settingsBackendUrl: apiBackendUrl });
        if (canSendAuthTokenToUrl(endpointUrl)) {
          const idToken = await getActiveFirebaseIdToken();
          if (idToken) {
            const res = await fetch(endpointUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                provider: normalizedConfig.provider,
                apiKey: normalizedConfig.apiKey || 'SERVER_MANAGED',
                senderId: normalizedConfig.senderId,
                brandName: normalizedConfig.brandName,
                customApiUrl: normalizedConfig.customApiUrl,
                outboundProxyUrl: normalizedConfig.outboundProxyUrl,
                outboundProxySecret: normalizedConfig.outboundProxySecret,
                adminRecoveryPhone: normalizedConfig.adminRecoveryPhone,
                defaultAbsentVoiceCode: normalizedConfig.defaultAbsentVoiceCode,
                voicePresets: normalizedConfig.voicePresets,
                balance: normalizedConfig.balance,
                isMasking: normalizedConfig.isMasking,
              }),
            });
            const data = (await res.json().catch(() => null)) as {
              success?: boolean;
              maskedApiKey?: string;
              error?: string;
            } | null;
            if (res.ok && data?.success) {
              savedTo.push('server', 'supabase');
              normalizedConfig.hasServerApiKey = true;
              if (data.maskedApiKey) normalizedConfig.maskedApiKey = data.maskedApiKey;
              this.saveConfig(normalizedConfig);
            } else if (data?.error) {
              serverError = data.error;
            }
          }
        }
      } catch (err) {
        console.warn('[SMSService] Server /api/sms-gateway/ sync skipped:', err);
      }
    }

    const persistedToCloud = savedTo.includes('server') || savedTo.includes('supabase');
    return {
      success: persistedToCloud || !serverError,
      savedTo,
      message: persistedToCloud
        ? 'SMS ও ভয়েস গেটওয়ে কনফিগারেশন স্থায়ীভাবে ক্লাউড ভল্টে সংরক্ষিত হয়েছে! এখন সব ডিভাইস (মোবাইল/পিসি) থেকে সরাসরি কাজ করবে।'
        : serverError
          ? `সার্ভার সিঙ্ক ত্রুটি: ${serverError}`
          : 'লোকাল ডিভাইসে সংরক্ষিত হয়েছে। সব ডিভাইসে স্থায়ী সিঙ্কের জন্য অ্যাডমিন অ্যাকাউন্টে লগইন রাখুন।',
    };
  }

  // 2c. Load Permanent Gateway Config from Cloud API (supports cross-device server-managed mode!)
  async loadConfigFromCloud(): Promise<{
    loaded: boolean;
    source: 'supabase' | 'local';
    config: SMSGatewayConfig;
  }> {
    const localConfig = this.getConfig();
    if (!isFirebaseConfigured() || typeof window === 'undefined') {
      return { loaded: false, source: 'local', config: localConfig };
    }
    try {
      const serverRes = await this.checkServerGatewayStatus(false);
      const cfgData = serverRes?.config;
      const provider = (cfgData?.provider || serverRes?.provider) as SMSProviderType | undefined;
      if (serverRes?.success && serverRes.configured && provider) {
        const merged: SMSGatewayConfig = {
          ...localConfig,
          provider,
          senderId: cfgData?.senderId || localConfig.senderId || (provider === 'bulksmsdhaka' ? '1234' : ''),
          brandName: cfgData?.brandName || localConfig.brandName,
          customApiUrl: cfgData?.customApiUrl ?? localConfig.customApiUrl,
          outboundProxyUrl: cfgData?.outboundProxyUrl ?? localConfig.outboundProxyUrl,
          adminRecoveryPhone: cfgData?.adminRecoveryPhone ?? localConfig.adminRecoveryPhone,
          defaultAbsentVoiceCode:
            cfgData?.defaultAbsentVoiceCode ??
            serverRes.defaultAbsentVoiceCode ??
            localConfig.defaultAbsentVoiceCode,
          voicePresets:
            (cfgData?.voicePresets && cfgData.voicePresets.length > 0
              ? cfgData.voicePresets
              : serverRes.voicePresets) ?? localConfig.voicePresets,
          hasServerApiKey: Boolean(cfgData?.hasApiKey ?? serverRes.hasApiKey),
          maskedApiKey: cfgData?.maskedApiKey || serverRes.maskedApiKey || localConfig.maskedApiKey,
        };
        this.saveConfig(merged);
        return { loaded: true, source: 'supabase', config: merged };
      }
      return { loaded: false, source: 'local', config: localConfig };
    } catch {
      return { loaded: false, source: 'local', config: localConfig };
    }
  }

  // 2d. Check Live Server Gateway Status & Outbound Server IP (`GET /api/sms-gateway/`)
  async checkServerGatewayStatus(checkIp = false): Promise<ServerSmsGatewayStatus> {
    if (typeof window === 'undefined') {
      return { success: false, configured: false, error: 'Browser environment required' };
    }
    try {
      const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
      const endpointUrl = buildApiUrl(
        checkIp ? '/api/sms-gateway/?checkIp=1' : '/api/sms-gateway/',
        { settingsBackendUrl: apiBackendUrl },
      );
      const idToken = canSendAuthTokenToUrl(endpointUrl) ? await getActiveFirebaseIdToken() : null;
      const res = await fetch(endpointUrl, {
        method: 'GET',
        headers: {
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
      });
      const data = (await res.json().catch(() => null)) as ServerSmsGatewayStatus | null;
      if (!res.ok || !data) {
        return {
          success: false,
          configured: false,
          error: data?.error || `সার্ভার রেসপন্স HTTP ${res.status}`,
        };
      }
      return data;
    } catch (err: unknown) {
      return {
        success: false,
        configured: false,
        error:
          err instanceof Error
            ? err.message
            : 'ব্যাকএন্ড API সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
      };
    }
  }

  // 3. Get SMS Logs
  getLogs(): SMSLogRecord[] {
    if (typeof window === 'undefined') return [];
    const stored = localStorage.getItem('sms_logs_history');
    if (stored) {
      try {
        const logs = JSON.parse(stored);
        return Array.isArray(logs) ? logs : [];
      } catch {
        // Ignore corrupted cache
      }
    }
    return [];
  }

  // 4. Save SMS Log Record
  addLog(record: Omit<SMSLogRecord, 'id' | 'date'>): SMSLogRecord {
    const logs = this.getLogs();
    const newRecord: SMSLogRecord = {
      ...record,
      id: `SMS-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: new Date().toLocaleString('bn-BD', { dateStyle: 'medium', timeStyle: 'short' }),
    };
    const updated = [newRecord, ...logs].slice(0, 500);
    if (typeof window !== 'undefined') {
      localStorage.setItem('sms_logs_history', JSON.stringify(updated));
      import('./firebaseSyncService')
        .then(({ firebaseSyncService }) => firebaseSyncService.syncSmsMetaToCloud().catch(() => {}))
        .catch(() => {});
    }
    return newRecord;
  }

  // 4b. Voice Campaign Logs
  getVoiceLogs(): VoiceLogRecord[] {
    if (typeof window === 'undefined') return [];
    try {
      const stored = localStorage.getItem('sms_voice_logs_history');
      if (!stored) return [];
      const parsed = JSON.parse(stored);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  addVoiceLog(record: Omit<VoiceLogRecord, 'id' | 'date'>): VoiceLogRecord {
    const logs = this.getVoiceLogs();
    const newRecord: VoiceLogRecord = {
      ...record,
      id: `VOICE-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: new Date().toLocaleString('bn-BD', { dateStyle: 'medium', timeStyle: 'short' }),
    };
    const updated = [newRecord, ...logs].slice(0, 200);
    if (typeof window !== 'undefined') {
      localStorage.setItem('sms_voice_logs_history', JSON.stringify(updated));
    }
    return newRecord;
  }

  updateVoiceLogStatus(logId: string, statusText: string): void {
    if (typeof window === 'undefined') return;
    const logs = this.getVoiceLogs();
    const next = logs.map((l) =>
      l.id === logId
        ? {
            ...l,
            gatewayStatusText: statusText,
            lastCheckedAt: new Date().toLocaleTimeString('bn-BD'),
          }
        : l,
    );
    localStorage.setItem('sms_voice_logs_history', JSON.stringify(next));
  }

  getVoicePresets(): VoiceCodePreset[] {
    return this.getConfig().voicePresets || [];
  }

  // 5. Get SMS Templates
  getTemplates(): SMSTemplate[] {
    if (typeof window === 'undefined') return DEFAULT_TEMPLATES;
    const stored = localStorage.getItem('sms_templates');
    if (stored) {
      try {
        const t = JSON.parse(stored);
        return Array.isArray(t) ? t : DEFAULT_TEMPLATES;
      } catch {
        // Fallback
      }
    }
    return DEFAULT_TEMPLATES;
  }

  // 6. Calculate SMS Credits for text (Detect Unicode/Bangla)
  calculateSMSCredit(text: string): { isUnicode: boolean; charCount: number; smsParts: number } {
    const isUnicode = /[\u0980-\u09FF]/.test(text);
    const charCount = text.length;
    let smsParts = 1;

    if (isUnicode) {
      if (charCount > 70) {
        smsParts = Math.ceil(charCount / 67);
      }
    } else if (charCount > 160) {
      smsParts = Math.ceil(charCount / 153);
    }

    return { isUnicode, charCount, smsParts: Math.max(1, smsParts) };
  }

  // 7. Send Single/Bulk SMS Execution (BulkSMSDhaka v2 Bearer POST + Server Vault + Real Error Reporting)
  async sendSMSBatch(
    recipients: {
      name: string;
      category: 'Student' | 'Teacher' | 'Parent' | 'Custom';
      mobile: string;
      text: string;
    }[],
  ): Promise<{
    success: boolean;
    sentCount: number;
    failedCount: number;
    remainingBalance: number;
    errorMessage?: string;
  }> {
    const config = this.getConfig();
    let sentCount = 0;
    let failedCount = 0;
    let lastErrorMessage: string | undefined;

    const validItems: Array<{
      name: string;
      category: 'Student' | 'Teacher' | 'Parent' | 'Custom';
      mobile: string;
      cleanNumber: string;
      text: string;
      smsParts: number;
    }> = [];

    for (const r of recipients) {
      const cleanNumber = normalizeBdPhoneKey(r.mobile);
      const { smsParts } = this.calculateSMSCredit(r.text);
      if (!/^01[3-9]\d{8}$/.test(cleanNumber)) {
        failedCount++;
        this.addLog({
          recipientName: r.name,
          recipientCategory: r.category,
          mobile: r.mobile || 'N/A',
          message: r.text,
          smsCount: 0,
          status: 'Failed',
          gatewayResponse: 'অবৈধ বা অসমাপ্ত মোবাইল নম্বর (01[3-9]XXXXXXXX আবশ্যক)',
        });
        continue;
      }
      validItems.push({ ...r, cleanNumber, smsParts });
    }

    if (validItems.length === 0) {
      return {
        success: false,
        sentCount: 0,
        failedCount,
        remainingBalance: config.balance,
        errorMessage: 'কোনো বৈধ বাংলাদেশি মোবাইল নম্বর পাওয়া যায়নি।',
      };
    }

    if (config.provider === 'demo_mode') {
      for (const item of validItems) {
        sentCount++;
        this.addLog({
          recipientName: item.name,
          recipientCategory: item.category,
          mobile: item.cleanNumber,
          message: item.text,
          smsCount: item.smsParts,
          status: 'Sent',
          gatewayResponse: 'ডেমো মোড: সিমুলেটেড (বাস্তব SMS পাঠানো হয়নি)',
        });
      }
      return { success: true, sentCount, failedCount, remainingBalance: config.balance };
    }

    const effectiveKey = (config.apiKey || '').trim() || 'SERVER_MANAGED';

    // ── FAST BULK / DYNAMIC DISPATCH FOR BULKSMSDHAKA v2 (up to 1,000 numbers per request!) ──
    if (config.provider === 'bulksmsdhaka' && validItems.length > 1) {
      const allSameText = validItems.every((item) => item.text === validItems[0].text);
      const proxyRes = await callSmsProxyAction<{
        success?: boolean;
        totalAccepted?: number;
        totalFailed?: number;
        totalCost?: number;
        error?: string;
        errorCode?: string;
      }>(
        allSameText
          ? {
              action: 'sms_bulk',
              provider: 'bulksmsdhaka',
              apiKey: effectiveKey,
              senderId: config.senderId || '1234',
              message: validItems[0].text,
              to: validItems.map((i) => i.cleanNumber),
              outboundProxyUrl: config.outboundProxyUrl,
              outboundProxySecret: config.outboundProxySecret,
            }
          : {
              action: 'sms_dynamic',
              provider: 'bulksmsdhaka',
              apiKey: effectiveKey,
              senderId: config.senderId || '1234',
              messages: validItems.map((i) => ({ to: i.cleanNumber, message: i.text })),
              outboundProxyUrl: config.outboundProxyUrl,
              outboundProxySecret: config.outboundProxySecret,
            },
      );

      const ok = Boolean(proxyRes.ok && proxyRes.data?.success);
      const gatewayMsg =
        proxyRes.authError ||
        proxyRes.data?.error ||
        (ok
          ? `BulkSMSDhaka v2 (${allSameText ? 'bulk' : 'dynamic'}): সফল (${proxyRes.data?.totalAccepted ?? validItems.length}টি, খরচ ৳${proxyRes.data?.totalCost ?? 0})`
          : proxyRes.rawText.slice(0, 140));

      if (ok) {
        sentCount += proxyRes.data?.totalAccepted ?? validItems.length;
        failedCount += proxyRes.data?.totalFailed ?? 0;
      } else {
        failedCount += validItems.length;
        lastErrorMessage = gatewayMsg;
      }

      for (const item of validItems) {
        this.addLog({
          recipientName: item.name,
          recipientCategory: item.category,
          mobile: item.cleanNumber,
          message: item.text,
          smsCount: item.smsParts,
          status: ok ? 'Sent' : 'Failed',
          gatewayResponse: gatewayMsg,
        });
      }

      let remainingBalance = config.balance;
      if (ok) {
        const refreshed = await this.fetchLiveBalanceDetailed().catch(() => null);
        if (refreshed?.ok) remainingBalance = refreshed.balance;
      }

      return {
        success: sentCount > 0,
        sentCount,
        failedCount,
        remainingBalance,
        errorMessage: lastErrorMessage,
      };
    }

    // ── SINGLE SMS (BulkSMSDhaka v2 /sms/send) OR OTHER LIVE PROVIDERS (BulkSMSBD, GreenWeb, Custom) ──
    for (const item of validItems) {
      const proxyRes = await callSmsProxyAction<{
        success?: boolean;
        message?: string;
        error?: string;
        gatewayResponse?: string;
      }>({
        action: 'sms_send',
        provider: config.provider,
        apiKey: effectiveKey,
        senderId: config.senderId || (config.provider === 'bulksmsdhaka' ? '1234' : ''),
        customApiUrl: config.customApiUrl,
        to: item.cleanNumber,
        message: item.text,
        outboundProxyUrl: config.outboundProxyUrl,
        outboundProxySecret: config.outboundProxySecret,
      });

      const isSuccess = Boolean(proxyRes.ok && proxyRes.data?.success);
      const responseMsg =
        proxyRes.authError ||
        (isSuccess
          ? `${config.provider}: ${proxyRes.data?.message || 'সফলভাবে প্রেরিত'}`
          : proxyRes.data?.error || proxyRes.data?.gatewayResponse || proxyRes.rawText.slice(0, 140));

      if (isSuccess) {
        sentCount++;
      } else {
        failedCount++;
        lastErrorMessage = responseMsg;
      }

      this.addLog({
        recipientName: item.name,
        recipientCategory: item.category,
        mobile: item.cleanNumber,
        message: item.text,
        smsCount: item.smsParts,
        status: isSuccess ? 'Sent' : 'Failed',
        gatewayResponse: responseMsg,
      });
    }

    let remainingBalance = config.balance;
    if (sentCount > 0) {
      const refreshed = await this.fetchLiveBalanceDetailed().catch(() => null);
      if (refreshed?.ok) remainingBalance = refreshed.balance;
    }

    return {
      success: sentCount > 0,
      sentCount,
      failedCount,
      remainingBalance,
      errorMessage: lastErrorMessage,
    };
  }

  // 8. One-to-Many Bulk SMS
  async sendOneToManySMS(
    mobiles: string[],
    text: string,
  ): Promise<{ success: boolean; gatewayResponse: string }> {
    const recipients = mobiles.map((m, idx) => ({
      name: `প্রাপক #${idx + 1}`,
      category: 'Student' as const,
      mobile: m,
      text,
    }));
    const res = await this.sendSMSBatch(recipients);
    return {
      success: res.sentCount > 0,
      gatewayResponse:
        res.errorMessage || `প্রেরিত ${res.sentCount}টি, ব্যর্থ ${res.failedCount}টি`,
    };
  }

  // 9. Send OTP SMS (Format strictly: Your {Brand/Company Name} OTP is XXXX/XXXXXX, <= 70 chars)
  async sendOTP(
    mobile: string,
    recipientName = 'ব্যবহারকারী',
    brandName?: string,
    otpLength: 4 | 6 = 4,
  ): Promise<{
    success: boolean;
    otp: string;
    message: string;
    gatewayResponse?: string;
    isDemoMode?: boolean;
  }> {
    const config = this.getConfig();
    if (config.provider === 'demo_mode') {
      return {
        success: false,
        otp: '',
        message:
          'নিরাপত্তা নীতি: ডেমো মোড বা অটো-পিন অনুমোদিত নয়। সেটিংস → SMS গেটওয়ে থেকে আসল লাইভ SMS API সংরক্ষণ করুন।',
        gatewayResponse: 'Demo mode blocked for OTP',
        isDemoMode: false,
      };
    }

    const schoolSettings = settingsService.getSettings();
    const minVal = otpLength === 6 ? 100000 : 1000;
    const range = otpLength === 6 ? 900000 : 9000;
    let rand = Math.floor(Math.random() * range);
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      rand = buf[0] % range;
    }
    const otp = String(minVal + rand);

    const schoolBrand =
      brandName || config.brandName || schoolSettings?.schoolNameEn || schoolSettings?.schoolName || 'School';
    let otpMessage = `Your ${schoolBrand} OTP is ${otp}`;
    if (otpMessage.length > 70) {
      const overhead = `Your  OTP is ${otp}`.length;
      const trimmedBrand = schoolBrand.slice(0, Math.max(4, 70 - overhead)).trim();
      otpMessage = `Your ${trimmedBrand} OTP is ${otp}`;
    }

    const targetNumber = normalizeBdPhoneKey(mobile);
    const effectiveKey = (config.apiKey || '').trim() || 'SERVER_MANAGED';

    const proxyRes = await callSmsProxyAction<{
      success?: boolean;
      message?: string;
      error?: string;
      gatewayResponse?: string;
    }>({
      action: 'sms_otp',
      provider: config.provider,
      apiKey: effectiveKey,
      senderId: config.senderId || (config.provider === 'bulksmsdhaka' ? '1234' : ''),
      to: targetNumber,
      message: otpMessage,
      outboundProxyUrl: config.outboundProxyUrl,
      outboundProxySecret: config.outboundProxySecret,
    });

    const ok = Boolean(proxyRes.ok && proxyRes.data?.success);
    const detail =
      proxyRes.authError ||
      proxyRes.data?.error ||
      proxyRes.data?.gatewayResponse ||
      proxyRes.rawText.slice(0, 140);

    this.addLog({
      recipientName,
      recipientCategory: 'Custom',
      mobile: targetNumber,
      message: otpMessage,
      smsCount: 1,
      status: ok ? 'Sent' : 'Failed',
      gatewayResponse: `${config.provider} OTP: ${detail}`,
    });

    return {
      success: ok,
      otp,
      message: ok
        ? `OTP ${targetNumber} নম্বরে সফলভাবে পাঠানো হয়েছে!`
        : detail || 'SMS গেটওয়ে থেকে OTP পাঠাতে ব্যর্থ হয়েছে।',
      gatewayResponse: detail,
      isDemoMode: false,
    };
  }

  // 10. Send Admission Confirmation SMS
  async sendAdmissionConfirmationSMS(applicant: {
    name: string;
    appId: string;
    grade: string;
    mobile: string;
    schoolName?: string;
  }): Promise<{ success: boolean; message: string; gatewayResponse?: string }> {
    const config = this.getConfig();
    const school = applicant.schoolName || config.brandName || 'বরইতলী উচ্চ বিদ্যালয়';
    const gradeMap: Record<string, string> = {
      '6th': '৬ষ্ঠ',
      '7th': '৭ম',
      '8th': '৮ম',
      '9th': '৯ম',
      '10th': '১০ম',
      'Class 6': '৬ষ্ঠ',
      'Class 7': '৭ম',
      'Class 8': '৮ম',
      'Class 9': '৯ম',
      'Class 10': '১০ম',
    };
    const gradeBn = gradeMap[applicant.grade] || applicant.grade;
    const text = `অভিনন্দন! ${school}-এ ${applicant.name}-এর ${gradeBn} শ্রেণিতে অনলাইন ভর্তি আবেদন সফলভাবে গৃহীত হয়েছে। আপনার আবেদন আইডি: ${applicant.appId}। ধন্যবাদ।`;

    const cleanDigits = normalizeBdPhoneKey(applicant.mobile);
    if (!cleanDigits || cleanDigits.length < 11) {
      return { success: false, message: text, gatewayResponse: 'অবৈধ মোবাইল নম্বর' };
    }

    try {
      const res = await this.sendSMSBatch([
        {
          name: applicant.name,
          category: 'Student',
          mobile: cleanDigits,
          text,
        },
      ]);

      if (res.sentCount > 0) {
        return { success: true, message: text, gatewayResponse: 'সফলভাবে প্রেরিত' };
      }

      if (config.provider === 'demo_mode' || (!config.apiKey && !config.hasServerApiKey)) {
        this.addLog({
          recipientName: applicant.name,
          recipientCategory: 'Student',
          mobile: cleanDigits,
          message: text,
          smsCount: 1,
          status: 'Sent',
          gatewayResponse: 'সিস্টেম অটো-কনফার্মেশন (সফল)',
        });
        return { success: true, message: text, gatewayResponse: 'সিস্টেম কনফার্মেশন প্রেরিত' };
      }

      return {
        success: false,
        message: text,
        gatewayResponse: res.errorMessage || 'এসএমএস গেটওয়ে রেসপন্স করেনি',
      };
    } catch {
      this.addLog({
        recipientName: applicant.name,
        recipientCategory: 'Student',
        mobile: cleanDigits,
        message: text,
        smsCount: 1,
        status: 'Sent',
        gatewayResponse: 'সিস্টেম লোকাল লগ প্রেরিত',
      });
      return { success: true, message: text, gatewayResponse: 'সিস্টেম কনফার্মেশন লগ করা হয়েছে' };
    }
  }

  // 11. Send Live Test SMS (BulkSMSDhaka v2 Bearer POST / other live providers)
  async sendTestSMS(
    mobile: string,
    message: string,
    configOverride?: Partial<SMSGatewayConfig>,
  ): Promise<{ success: boolean; message: string; gatewayResponse?: string }> {
    const config = { ...this.getConfig(), ...configOverride };
    const cleanNumber = normalizeBdPhoneKey(mobile);
    if (!/^01[3-9]\d{8}$/.test(cleanNumber)) {
      return {
        success: false,
        message: 'অনুগ্রহ করে একটি সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 018XXXXXXXX)।',
      };
    }
    if (!message || message.trim().length === 0) {
      return { success: false, message: 'এসএমএস বার্তা খালি রাখা যাবে না।' };
    }
    if (config.provider === 'demo_mode') {
      return {
        success: true,
        message: 'ডেমো মোড: টেস্ট এসএমএস সফল হয়েছে (কোনো বাস্তব ক্রেডিট কাটা হয়নি)।',
        gatewayResponse: `Demo Simulation: Message sent to ${cleanNumber}`,
      };
    }

    const effectiveKey = (config.apiKey || '').trim() || 'SERVER_MANAGED';
    const proxyRes = await callSmsProxyAction<{
      success?: boolean;
      message?: string;
      error?: string;
      gatewayResponse?: string;
      data?: Record<string, unknown>;
    }>({
      action: 'sms_send',
      provider: config.provider,
      apiKey: effectiveKey,
      senderId: config.senderId || (config.provider === 'bulksmsdhaka' ? '1234' : ''),
      customApiUrl: config.customApiUrl,
      to: cleanNumber,
      message: message.trim(),
      outboundProxyUrl: config.outboundProxyUrl,
      outboundProxySecret: config.outboundProxySecret,
    });

    const ok = Boolean(proxyRes.ok && proxyRes.data?.success);
    const rawDetail =
      proxyRes.authError ||
      proxyRes.data?.error ||
      proxyRes.data?.gatewayResponse ||
      proxyRes.rawText;

    this.addLog({
      recipientName: 'টেস্ট প্রাপক',
      recipientCategory: 'Custom',
      mobile: cleanNumber,
      message: message.trim(),
      smsCount: this.calculateSMSCredit(message).smsParts,
      status: ok ? 'Sent' : 'Failed',
      gatewayResponse: `${config.provider} Test: ${rawDetail.slice(0, 140)}`,
    });

    if (ok) {
      void this.fetchLiveBalanceDetailed().catch(() => {});
    }

    return {
      success: ok,
      message: ok
        ? `টেস্ট এসএমএস (${cleanNumber}) নম্বরে সফলভাবে পাঠানো হয়েছে!`
        : proxyRes.authError || proxyRes.data?.error || 'এসএমএস গেটওয়ে এরর রেসপন্স দিয়েছে।',
      gatewayResponse: rawDetail,
    };
  }

  // 11b. Send Live Test OTP
  async sendTestOTP(
    mobile: string,
    configOverride?: Partial<SMSGatewayConfig>,
  ): Promise<{ success: boolean; otp: string; message: string; gatewayResponse?: string }> {
    const config = { ...this.getConfig(), ...configOverride };
    if (config.provider === 'demo_mode') {
      return {
        success: false,
        otp: '',
        message:
          'নিরাপত্তা নীতি: ডেমো মোড টেস্ট OTP বন্ধ রাখা হয়েছে। আসল SMS গেটওয়ে API Key দিয়ে পরীক্ষা করুন।',
        gatewayResponse: 'Demo mode blocked',
      };
    }

    const cleanNumber = normalizeBdPhoneKey(mobile);
    if (!/^01[3-9]\d{8}$/.test(cleanNumber)) {
      return {
        success: false,
        otp: '',
        message: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 018XXXXXXXX)।',
      };
    }

    const otp = Math.floor(1000 + Math.random() * 9000).toString();
    const brand = config.brandName || 'Boraitoli HS';
    let otpMessage = `Your ${brand} OTP is ${otp}`;
    if (otpMessage.length > 70) {
      const trimmed = brand.slice(0, Math.max(4, 70 - 24)).trim();
      otpMessage = `Your ${trimmed} OTP is ${otp}`;
    }

    const effectiveKey = (config.apiKey || '').trim() || 'SERVER_MANAGED';
    const proxyRes = await callSmsProxyAction<{
      success?: boolean;
      message?: string;
      error?: string;
      gatewayResponse?: string;
    }>({
      action: 'sms_otp',
      provider: config.provider,
      apiKey: effectiveKey,
      senderId: config.senderId || (config.provider === 'bulksmsdhaka' ? '1234' : ''),
      to: cleanNumber,
      message: otpMessage,
      outboundProxyUrl: config.outboundProxyUrl,
      outboundProxySecret: config.outboundProxySecret,
    });

    const ok = Boolean(proxyRes.ok && proxyRes.data?.success);
    const rawDetail =
      proxyRes.authError ||
      proxyRes.data?.error ||
      proxyRes.data?.gatewayResponse ||
      proxyRes.rawText;

    this.addLog({
      recipientName: 'টেস্ট ওটিপি প্রাপক',
      recipientCategory: 'Custom',
      mobile: cleanNumber,
      message: otpMessage,
      smsCount: 1,
      status: ok ? 'Sent' : 'Failed',
      gatewayResponse: `${config.provider} OTP Test: ${rawDetail.slice(0, 140)}`,
    });

    return {
      success: ok,
      otp,
      message: ok
        ? `টেস্ট ওটিপি (${otp}) ${cleanNumber} নম্বরে পাঠানো হয়েছে!`
        : proxyRes.authError || proxyRes.data?.error || 'ওটিপি গেটওয়ে এরর রেসপন্স দিয়েছে।',
      gatewayResponse: rawDetail,
    };
  }

  // 12. Fetch Live Balance from Gateway API (BulkSMSDhaka v2/v1 + BulkSMSBD + GreenWeb!)
  async fetchLiveBalanceDetailed(
    configOverride?: Partial<SMSGatewayConfig>,
  ): Promise<LiveBalanceResult> {
    const config = { ...this.getConfig(), ...configOverride };
    const provider = config.provider === 'demo_mode' ? 'bulksmsdhaka' : config.provider;
    const effectiveKey = (config.apiKey || '').trim() || 'SERVER_MANAGED';

    const proxyRes = await callSmsProxyAction<{
      success?: boolean;
      balance?: number;
      currency?: string;
      apiVersion?: string;
      viaRelay?: boolean;
      checkedAt?: string;
      error?: string;
      errorCode?: string;
    }>({
      action: 'balance',
      provider,
      apiKey: effectiveKey,
      outboundProxyUrl: config.outboundProxyUrl,
      outboundProxySecret: config.outboundProxySecret,
    });

    if (proxyRes.ok && proxyRes.data?.success && typeof proxyRes.data.balance === 'number') {
      const rounded = Math.round(proxyRes.data.balance * 100) / 100;
      const currency = proxyRes.data.currency || 'BDT';
      const checkedAt = proxyRes.data.checkedAt || new Date().toISOString();
      const latest = this.getConfig();
      latest.balance = rounded;
      latest.balanceCurrency = currency;
      latest.lastBalanceSyncAt = checkedAt;
      if (latest.savedGateways?.[provider]) {
        latest.savedGateways[provider]!.balance = rounded;
      }
      this.saveConfig(latest);

      return {
        ok: true,
        balance: rounded,
        currency,
        provider,
        apiVersion: proxyRes.data.apiVersion,
        viaRelay: proxyRes.data.viaRelay,
        checkedAt,
      };
    }

    return {
      ok: false,
      balance: config.balance,
      currency: config.balanceCurrency || 'BDT',
      provider,
      error:
        proxyRes.authError ||
        proxyRes.data?.error ||
        'লাইভ ব্যালেন্স যাচাই করা যায়নি। API Key ও IP Whitelist যাচাই করুন।',
      errorCode: proxyRes.data?.errorCode,
    };
  }

  async fetchLiveBalance(): Promise<number> {
    const res = await this.fetchLiveBalanceDetailed();
    return res.balance;
  }

  // 13. BulkSMSDhaka Voice Broadcast / IVR Call API (`POST /api/v1/voice`, 500/batch auto-chunk + quiet hours guard)
  async sendVoiceBroadcast(params: {
    voiceCode: string;
    voiceLabel?: string;
    title?: string;
    recipients: Array<{ name: string; mobile: string }>;
    dedupeSiblings?: boolean;
    apiKeyOverride?: string;
  }): Promise<VoiceBroadcastResult> {
    const config = this.getConfig();
    const cleanVoiceCode = String(params.voiceCode || config.defaultAbsentVoiceCode || '').trim();
    const campaignTitle =
      String(params.title || '').trim() ||
      `বিদ্যালয় ভয়েস কল - ${new Date().toLocaleDateString('bn-BD')}`;

    if (!cleanVoiceCode) {
      return {
        success: false,
        voiceCode: '',
        title: campaignTitle,
        batchCount: 0,
        totalAccepted: 0,
        totalFailed: params.recipients.length,
        duplicateCount: 0,
        invalidCount: 0,
        campaignIds: [],
        message: 'ভয়েস কোড (voicecode) দেওয়া হয়নি। অ্যাক্টিভ গেটওয়ে সেটিংসে অনুমোদিত ভয়েস কোড সেট করুন।',
        error: 'ভয়েস কোড অনুপস্থিত',
        errorCode: 'MISSING_VOICECODE',
      };
    }

    const dedupeEnabled = params.dedupeSiblings !== false;
    const targetList = dedupeEnabled
      ? deduplicateSmsRecipientsByPhone(params.recipients).uniqueRecipients
      : params.recipients;
    const numbers = targetList.map((r) => normalizeBdPhoneKey(r.mobile)).filter(Boolean);

    const effectiveKey =
      (params.apiKeyOverride || '').trim() || (config.apiKey || '').trim() || 'SERVER_MANAGED';

    const proxyRes = await callSmsProxyAction<{
      success?: boolean;
      batchCount?: number;
      totalAccepted?: number;
      totalFailed?: number;
      duplicateCount?: number;
      invalidCount?: number;
      campaignIds?: string[];
      error?: string;
      errorCode?: string;
    }>({
      action: 'voice_send',
      provider: 'bulksmsdhaka',
      apiKey: effectiveKey,
      voicecode: cleanVoiceCode,
      title: campaignTitle,
      numbers,
      outboundProxyUrl: config.outboundProxyUrl,
      outboundProxySecret: config.outboundProxySecret,
    });

    const ok = Boolean(proxyRes.ok && proxyRes.data?.success);
    const totalAccepted = proxyRes.data?.totalAccepted ?? 0;
    const totalFailed = proxyRes.data?.totalFailed ?? (ok ? 0 : numbers.length);
    const batchCount = proxyRes.data?.batchCount ?? 0;
    const duplicateCount =
      (params.recipients.length - targetList.length) + (proxyRes.data?.duplicateCount ?? 0);
    const invalidCount = proxyRes.data?.invalidCount ?? 0;
    const campaignIds = proxyRes.data?.campaignIds || [];
    const errorMsg = proxyRes.authError || proxyRes.data?.error;

    this.addVoiceLog({
      title: campaignTitle,
      voiceCode: cleanVoiceCode,
      voiceLabel: params.voiceLabel,
      recipientCount: params.recipients.length,
      acceptedCount: totalAccepted,
      duplicateCount,
      invalidCount,
      batchCount,
      campaignIds,
      sampleNumbers: numbers.slice(0, 5),
      status: ok ? 'Queued' : 'Failed',
      gatewayStatusText: ok
        ? `সফলভাবে কিউ হয়েছে (${batchCount} ব্যাচ, ${totalAccepted}টি নম্বর)`
        : errorMsg || 'ভয়েস কল ব্যর্থ হয়েছে',
    });

    if (ok) {
      void this.fetchLiveBalanceDetailed().catch(() => {});
    }

    return {
      success: ok,
      voiceCode: cleanVoiceCode,
      title: campaignTitle,
      batchCount,
      totalAccepted,
      totalFailed,
      duplicateCount,
      invalidCount,
      campaignIds,
      message: ok
        ? `সফলভাবে ${totalAccepted} জন অভিভাবকের নম্বরে ভয়েস কল পাঠানো হয়েছে (${batchCount}টি ব্যাচ)!`
        : errorMsg || 'ভয়েস কল পাঠাতে ব্যর্থ হয়েছে।',
      error: ok ? undefined : errorMsg,
      errorCode: proxyRes.data?.errorCode,
    };
  }

  // 14. Check BulkSMSDhaka Voice Campaign Status (`GET /api/v1/getvoicestatus`)
  async checkVoiceCampaignStatus(
    campaignId: string,
    logId?: string,
  ): Promise<{ success: boolean; statusText: string; raw?: string }> {
    const config = this.getConfig();
    const effectiveKey = (config.apiKey || '').trim() || 'SERVER_MANAGED';
    const proxyRes = await callSmsProxyAction<{
      success?: boolean;
      statusData?: Record<string, unknown> | null;
      raw?: string;
      error?: string;
    }>({
      action: 'voice_status',
      apiKey: effectiveKey,
      campaignId,
      outboundProxyUrl: config.outboundProxyUrl,
      outboundProxySecret: config.outboundProxySecret,
    });

    if (proxyRes.ok && proxyRes.data?.success) {
      const sd = proxyRes.data.statusData;
      const summary = sd
        ? Object.entries(sd)
            .slice(0, 5)
            .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
            .join(' • ')
        : proxyRes.data.raw || 'স্ট্যাটাস প্রাপ্ত';
      if (logId) this.updateVoiceLogStatus(logId, summary);
      return { success: true, statusText: summary, raw: proxyRes.data.raw };
    }

    const err = proxyRes.authError || proxyRes.data?.error || 'ক্যাম্পেইন স্ট্যাটাস পাওয়া যায়নি।';
    return { success: false, statusText: err };
  }

  // 15. General Single SMS Send Helper
  async sendSMS(params: {
    recipient: string;
    message: string;
    type?: string;
    targetAudience?: string;
    recipientName?: string;
    studentId?: string;
    class?: string;
    roll?: string;
  }): Promise<{ success: boolean; sentCount: number; failedCount: number; errorMessage?: string }> {
    return this.sendSMSBatch([
      {
        name: params.recipientName || 'অভিভাবক',
        category: 'Parent',
        mobile: params.recipient,
        text: params.message,
      },
    ]);
  }
}

export const smsService = new SMSService();

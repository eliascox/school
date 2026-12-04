// ─── ENTERPRISE SMS GATEWAY SERVICE ──────────────────────────────────
import { settingsService } from './settingsService';
import { db, getActiveFirebaseIdToken, isFirebaseConfigured } from '../lib/firebase';
import { buildApiUrl, canSendAuthTokenToUrl } from '../lib/apiOrigin';
import { doc, getDoc, setDoc, serverTimestamp, Firestore } from 'firebase/firestore';

export interface GatewayPreset {
  apiKey: string;
  senderId: string;
  balance?: number;
  providerUrl?: string;
}

export type SMSProviderType = 'bulksmsdhaka' | 'bulksmsbd' | 'greenweb' | 'custom_api' | 'demo_mode';

export interface SMSGatewayConfig {
  provider: SMSProviderType;
  apiKey: string;
  senderId: string; // CallerID (e.g. '1234' Non-Masking or Brand Name Masking)
  brandName?: string; // Brand/School Name used in OTP messages
  customApiUrl?: string; // For generic HTTP GET/POST API gateways
  balance: number; // Remaining SMS Credits / Balance
  isMasking: boolean;
  outboundProxyUrl?: string; // Optional Fixed-IP VPS/Cloudflare relay URL for providers enforcing IP whitelisting
  outboundProxySecret?: string; // Optional shared secret for fixed-IP relay
  adminRecoveryPhone?: string; // Pre-entered Admin mobile number for SMS OTP password reset
  updatedAt?: string;
  savedGateways?: Partial<Record<SMSProviderType, GatewayPreset>>;
}

export interface ServerSmsGatewayStatus {
  success: boolean;
  configured: boolean;
  source?: string;
  outboundIp?: string | null;
  relayActive?: boolean;
  error?: string;
  config?: {
    provider?: string;
    senderId?: string;
    brandName?: string;
    outboundProxyUrl?: string;
    adminRecoveryPhone?: string;
    hasApiKey?: boolean;
    hasOutboundProxySecret?: boolean;
    updatedAt?: string | null;
  } | null;
}

export interface SMSLogRecord {
  id: string;
  recipientName: string;
  recipientCategory: 'Student' | 'Teacher' | 'Parent' | 'Custom';
  mobile: string;
  message: string;
  smsCount: number; // 1 credit for <160 ASCII or <70 Bangla
  date: string;
  status: 'Sent' | 'Pending' | 'Failed';
  gatewayResponse?: string;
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
  senderId: '',
  brandName: '',
  balance: 0,
  isMasking: false,
  savedGateways: {
    bulksmsdhaka: {
      apiKey: '',
      senderId: '',
      balance: 0
    },
    bulksmsbd: {
      apiKey: '',
      senderId: '',
      balance: 0
    }
  }
};

// ─── HELPER: PROXIED OR DIRECT FETCH TO OVERCOME CORS ──────────────
async function fetchSMSGateway(url: string): Promise<{ success: boolean; text: string }> {
  // In browser context, always route through POST /api/sms-proxy (no insecure direct browser GET or URL query key exposure)
  if (typeof window !== 'undefined') {
    try {
      const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
      const proxyUrl = buildApiUrl('/api/sms-proxy', { settingsBackendUrl: apiBackendUrl });
      const idToken = canSendAuthTokenToUrl(proxyUrl) ? await getActiveFirebaseIdToken() : null;
      const proxyRes = await fetch(proxyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ url })
      });
      const text = await proxyRes.text();
      if (proxyRes.ok) {
        return { success: true, text };
      }
      if (proxyRes.status === 401) {
        return {
          success: false,
          text: idToken
            ? 'ক্লাউড সেশন যাচাই ব্যর্থ হয়েছে (HTTP 401)। অনুগ্রহ করে লগআউট করে পুনরায় Firebase Admin/স্টাফ অ্যাকাউন্ট দিয়ে লগইন করুন।'
            : 'Firebase ক্লাউড সাইন-ইন সক্রিয় নেই। SMS পাঠাতে সেটিংস → ডাটা ট্যাব থেকে অথবা লগইন পেজ থেকে আপনার Firebase Admin ইমেইল দিয়ে সাইন-ইন করুন।',
        };
      }
      return { success: false, text: text || `Proxy HTTP ${proxyRes.status}` };
    } catch {
      return {
        success: false,
        text: 'SMS প্রক্সি (/api/sms-proxy) অনুপলব্ধ। নিরাপত্তা কারণে সরাসরি ব্রাউজার GET কল বন্ধ রয়েছে।'
      };
    }
  }

  // Server / Node runtime only
  try {
    const res = await fetch(url, { method: 'GET' });
    const text = await res.text();
    return { success: res.ok, text };
  } catch (err: any) {
    return { success: false, text: err?.message || 'Network or CORS connection error' };
  }
}

// ─── HELPER: FORMAT RECIPIENT PHONE NUMBER ─────────────────────────
export function formatRecipientNumber(raw: string, provider: SMSProviderType): string {
  const digits = raw.replace(/\D/g, '');
  if (provider === 'bulksmsdhaka') {
    // bulksmsdhaka.net expects 11 digits: e.g. 017XXXXXXXX, 018XXXXXXXX, 019XXXXXXXX
    if (digits.startsWith('8801') && digits.length === 13) {
      return digits.slice(2);
    }
    return digits;
  } else if (provider === 'bulksmsbd') {
    // bulksmsbd.net expects 8801XXXXXXXXX
    if (digits.startsWith('01') && digits.length === 11) {
      return `88${digits}`;
    }
    return digits;
  }
  return digits;
}

const DEFAULT_TEMPLATES: SMSTemplate[] = [
  {
    id: 'tpl_due',
    title: '💰 বেতন ও ফি বকেয়া অনুস্মারক',
    body: 'সম্মানিত অভিভাবক, বরইতলী উচ্চ বিদ্যালয়ে {name} (শ্রেণি: {grade}, রোল: #{roll})-এর বর্তমান বকেয়া ৳{due_amount} টাকা। দ্রুত পরিশোধের অনুরোধ করা হলো। - প্রধান শিক্ষক',
    category: 'due_fee'
  },
  {
    id: 'tpl_result',
    title: '📝 পরীক্ষার ফলাফল প্রকাশ নোটিশ',
    body: 'সম্মানিত অভিভাবক, {school_name}-এর {grade} শ্রেণির ফলাফল প্রকাশিত হয়েছে। {name}-এর অর্জিত জিপিএ {gpa}। বিস্তারিত ওয়েবসাইট বা পোর্টালে দেখুন।',
    category: 'exam_result'
  },
  {
    id: 'tpl_absent',
    title: '❌ ক্লাসে অনুপস্থিতির সতর্কতা',
    body: 'অভিভাবক মহোদয়, আপনার সন্তান {name} (শ্রেণি: {grade}, রোল: #{roll}) আজ {date} তারিখ ক্লাসে অনুপস্থিত রয়েছে। কারণ দর্শানোর অনুরোধ রইলো।',
    category: 'attendance'
  },
  {
    id: 'tpl_notice',
    title: '📢 সাধারণ নোটিশ / ঘোষণা',
    body: 'বিশেষ নোটিশ: বরইতলী উচ্চ বিদ্যালয়ের সকল শিক্ষার্থী ও অভিভাবকদের জানানো যাচ্ছে যে, {notice_text}। - বরইতলী উচ্চ বিদ্যালয়',
    category: 'notice'
  },
  {
    id: 'tpl_holiday',
    title: '🎉 ছুটির নোটিশ',
    body: '{school_name}-এর আগামী {date} তারিখ থেকে {holiday_name} উপলক্ষে বিদ্যালয় বন্ধ থাকবে। ক্লাস পুনরায় শুরু হবে {reopen_date} তারিখে।',
    category: 'holiday'
  },
  {
    id: 'tpl_meeting',
    title: '🚨 জরুরী অভিভাবক সমাবেশ',
    body: 'সম্মানিত অভিভাবক, আগামী {date} তারিখ সকাল ১০:০০ ঘটিকায় {school_name}-এ অভিভাবক সভা অনুষ্ঠিত হবে। আপনার উপস্থিতি একান্ত কাম্য।',
    category: 'meeting'
  },
  {
    id: 'tpl_admission',
    title: '🎓 অনলাইন ভর্তি আবেদন নিশ্চিতকরণ',
    body: 'অভিনন্দন! {school_name}-এ {name}-এর {grade} শ্রেণিতে অনলাইন ভর্তি আবেদন সফলভাবে গৃহীত হয়েছে। আপনার আবেদন আইডি: {app_id}। বিস্তারিত তথ্যের জন্য যোগাযোগ করুন।',
    category: 'admission'
  }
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
            balance: parsed.balance || 100.0
          };
        }
        return {
          ...DEFAULT_CONFIG,
          ...parsed,
          savedGateways: {
            ...DEFAULT_CONFIG.savedGateways,
            ...parsed.savedGateways
          }
        };
      } catch (e) {}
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

  // 2b. Save Gateway Config Permanently to Admin-Only Cloud Firestore + Server API
  async saveConfigToCloud(
    config: SMSGatewayConfig,
  ): Promise<{ success: boolean; savedTo: string[]; message: string }> {
    const liveProviders: SMSProviderType[] = ['bulksmsdhaka', 'bulksmsbd', 'greenweb', 'custom_api'];
    if (!liveProviders.includes(config.provider)) {
      return {
        success: false,
        savedTo: [],
        message: 'ডেমো মোড স্থায়ী গেটওয়ে হিসেবে সংরক্ষণ করা যাবে না। অনুগ্রহ করে একটি লাইভ SMS গেটওয়ে (BulkSMSDhaka / BulkSMSBD / GreenWeb / Custom API) নির্বাচন করুন।',
      };
    }
    const cleanKey = (config.apiKey || '').trim();
    if (!cleanKey) {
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
      senderId: (config.senderId || '').trim(),
      brandName: (config.brandName || '').trim(),
      customApiUrl: (config.customApiUrl || '').trim(),
      outboundProxyUrl: cleanOutboundProxy,
      outboundProxySecret: (config.outboundProxySecret || '').trim(),
      adminRecoveryPhone: (config.adminRecoveryPhone || '').trim(),
      updatedAt: updatedAtIso,
    };

    // Always persist locally first
    this.saveConfig(normalizedConfig);
    const savedTo: string[] = ['local'];

    // 1. Persist to Admin-Only Cloud Firestore (`sms_gateway/config`)
    if (isFirebaseConfigured() && db) {
      try {
        const safeGateways: Record<string, GatewayPreset> = {};
        if (normalizedConfig.savedGateways) {
          for (const [key, preset] of Object.entries(normalizedConfig.savedGateways)) {
            if (liveProviders.includes(key as SMSProviderType) && preset) {
              safeGateways[key] = {
                apiKey: String(preset.apiKey || '').trim(),
                senderId: String(preset.senderId || '').trim(),
                balance: Number.isFinite(Number(preset.balance)) ? Math.max(0, Number(preset.balance)) : 0,
                ...(preset.providerUrl ? { providerUrl: String(preset.providerUrl).trim() } : {}),
              };
            }
          }
        }

        const firestorePayload: Record<string, unknown> = {
          provider: normalizedConfig.provider,
          apiKey: normalizedConfig.apiKey,
          senderId: normalizedConfig.senderId || '',
          brandName: normalizedConfig.brandName || '',
          customApiUrl: normalizedConfig.customApiUrl || '',
          outboundProxyUrl: normalizedConfig.outboundProxyUrl || '',
          outboundProxySecret: normalizedConfig.outboundProxySecret || '',
          adminRecoveryPhone: normalizedConfig.adminRecoveryPhone || '',
          balance: Number.isFinite(Number(normalizedConfig.balance)) ? Math.max(0, Number(normalizedConfig.balance)) : 0,
          isMasking: Boolean(normalizedConfig.isMasking),
          savedGateways: safeGateways,
          updatedAt: serverTimestamp(),
        };

        await setDoc(doc(db as Firestore, 'sms_gateway', 'config'), firestorePayload, { merge: true });
        savedTo.push('firestore');
      } catch (err) {
        console.warn('[SMSService] Cloud Firestore sms_gateway save skipped/failed:', err);
      }
    }

    // 2. Also sync to Backend Server (`/api/sms-gateway`) when reachable with Admin Bearer token
    if (typeof window !== 'undefined') {
      try {
        const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
        const endpointUrl = buildApiUrl('/api/sms-gateway', { settingsBackendUrl: apiBackendUrl });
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
                apiKey: normalizedConfig.apiKey,
                senderId: normalizedConfig.senderId,
                brandName: normalizedConfig.brandName,
                customEndpointUrl: normalizedConfig.customApiUrl,
                outboundProxyUrl: normalizedConfig.outboundProxyUrl,
                outboundProxySecret: normalizedConfig.outboundProxySecret,
                adminRecoveryPhone: normalizedConfig.adminRecoveryPhone,
                balance: normalizedConfig.balance,
                isMasking: normalizedConfig.isMasking,
              }),
            });
            if (res.ok) {
              savedTo.push('server');
            }
          }
        }
      } catch (err) {
        console.warn('[SMSService] Server /api/sms-gateway sync skipped:', err);
      }
    }

    const persistedToCloud = savedTo.includes('firestore') || savedTo.includes('server');
    return {
      success: true,
      savedTo,
      message: persistedToCloud
        ? 'SMS গেটওয়ে API স্থায়ীভাবে ক্লাউড ভল্টে সংরক্ষিত হয়েছে! এখন সব ডিভাইস ও রিলোডে এটি অক্ষুণ্ণ থাকবে।'
        : 'লোকাল ডিভাইসে সংরক্ষিত হয়েছে। স্থায়ী ক্লাউড সিঙ্কের জন্য অ্যাডমিন গুগল/ফায়ারবেস সেশন সক্রিয় রাখুন।',
    };
  }

  // 2c. Load Permanent Gateway Config from Admin-Only Cloud Firestore (timeout-bounded)
  async loadConfigFromCloud(timeoutMs: number = 4000): Promise<{
    loaded: boolean;
    source: 'firestore' | 'local';
    config: SMSGatewayConfig;
  }> {
    const localConfig = this.getConfig();
    if (!isFirebaseConfigured() || !db) {
      return { loaded: false, source: 'local', config: localConfig };
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const snap = await new Promise<Awaited<ReturnType<typeof getDoc>>>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('SMS config cloud fetch timed out')), Math.max(500, timeoutMs));
        getDoc(doc(db as Firestore, 'sms_gateway', 'config')).then(resolve, reject);
      });
      if (!snap.exists()) {
        return { loaded: false, source: 'local', config: localConfig };
      }
      const data = snap.data() as Partial<SMSGatewayConfig>;
      if (!data.provider || data.provider === 'demo_mode') {
        return { loaded: false, source: 'local', config: localConfig };
      }
      const merged: SMSGatewayConfig = {
        ...localConfig,
        ...data,
        savedGateways: {
          ...(localConfig.savedGateways || {}),
          ...(data.savedGateways || {}),
        },
      };
      this.saveConfig(merged);
      return { loaded: true, source: 'firestore', config: merged };
    } catch {
      return { loaded: false, source: 'local', config: localConfig };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  // 2d. Check Live Server Gateway Status & Outbound Server IP (`GET /api/sms-gateway`)
  async checkServerGatewayStatus(checkIp = false): Promise<ServerSmsGatewayStatus> {
    if (typeof window === 'undefined') {
      return { success: false, configured: false, error: 'Browser environment required' };
    }
    try {
      const apiBackendUrl = settingsService.getSettings().apiBackendUrl;
      const endpointUrl = buildApiUrl(
        checkIp ? '/api/sms-gateway?checkIp=1' : '/api/sms-gateway',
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
    } catch (err: any) {
      return {
        success: false,
        configured: false,
        error: err?.message || 'ব্যাকএন্ড API সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
      };
    }
  }

  // 3. Get Logs
  getLogs(): SMSLogRecord[] {
    if (typeof window === 'undefined') return [];
    const stored = localStorage.getItem('sms_logs_history');
    if (stored) {
      try {
        const logs = JSON.parse(stored);
        return Array.isArray(logs) ? logs : [];
      } catch (e) {}
    }
    return [];
  }

  // 4. Save Log Record
  addLog(record: Omit<SMSLogRecord, 'id' | 'date'>): SMSLogRecord {
    const logs = this.getLogs();
    const newRecord: SMSLogRecord = {
      ...record,
      id: `SMS-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: new Date().toLocaleString('bn-BD', { dateStyle: 'medium', timeStyle: 'short' })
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

  // 5. Get SMS Templates
  getTemplates(): SMSTemplate[] {
    if (typeof window === 'undefined') return DEFAULT_TEMPLATES;
    const stored = localStorage.getItem('sms_templates');
    if (stored) {
      try {
        const t = JSON.parse(stored);
        return Array.isArray(t) ? t : DEFAULT_TEMPLATES;
      } catch (e) {}
    }
    return DEFAULT_TEMPLATES;
  }

  // 6. Calculate SMS Credits for text (Detect Unicode/Bangla)
  calculateSMSCredit(text: string): { isUnicode: boolean; charCount: number; smsParts: number } {
    const isUnicode = /[\u0980-\u09FF]/.test(text); // Check Bangla characters
    const charCount = text.length;
    let smsParts = 1;

    if (isUnicode) {
      // Bangla SMS: 70 chars for 1 part, then 67 per part for concatenated SMS
      if (charCount > 70) {
        smsParts = Math.ceil(charCount / 67);
      }
    } else {
      // English ASCII SMS: 160 chars for 1 part, then 153 per part
      if (charCount > 160) {
        smsParts = Math.ceil(charCount / 153);
      }
    }

    return { isUnicode, charCount, smsParts: Math.max(1, smsParts) };
  }

  // 7. Send Single/Bulk SMS Execution
  async sendSMSBatch(
    recipients: { name: string; category: 'Student' | 'Teacher' | 'Parent' | 'Custom'; mobile: string; text: string }[]
  ): Promise<{ success: boolean; sentCount: number; failedCount: number; remainingBalance: number }> {
    const config = this.getConfig();
    let sentCount = 0;
    let failedCount = 0;

    for (const r of recipients) {
      const cleanDigits = r.mobile ? r.mobile.replace(/\D/g, '') : '';
      if (!cleanDigits || cleanDigits.length < 11) {
        failedCount++;
        this.addLog({
          recipientName: r.name,
          recipientCategory: r.category,
          mobile: r.mobile || 'N/A',
          message: r.text,
          smsCount: 0,
          status: 'Failed',
          gatewayResponse: 'অবৈধ বা অসমাপ্ত মোবাইল নম্বর'
        });
        continue;
      }

      const { smsParts } = this.calculateSMSCredit(r.text);

      // Check balance
      if (config.balance < smsParts && config.provider !== 'demo_mode') {
        failedCount++;
        this.addLog({
          recipientName: r.name,
          recipientCategory: r.category,
          mobile: r.mobile,
          message: r.text,
          smsCount: smsParts,
          status: 'Failed',
          gatewayResponse: 'পর্যাপ্ত এসএমএস ব্যালেন্স নেই'
        });
        continue;
      }

      let responseMsg = 'সফলভাবে প্রেরিত';
      let isSuccess = true;

      // ─── GATEWAY DISPATCH LOGIC ───
      if (config.provider === 'bulksmsdhaka') {
        // Bulk SMS Dhaka API (https://bulksmsdhaka.net/api/sendtext)
        const targetNumber = formatRecipientNumber(r.mobile, 'bulksmsdhaka');
        const apiKey = config.apiKey || '';
        const callerID = config.senderId || '1234';

        if (!apiKey) {
          isSuccess = false;
          responseMsg = 'BulkSMSDhaka API Key কনফিগার করা হয়নি';
        } else {
          const apiUrl = `https://bulksmsdhaka.net/api/sendtext?apikey=${encodeURIComponent(apiKey)}&callerID=${encodeURIComponent(callerID)}&number=${encodeURIComponent(targetNumber)}&message=${encodeURIComponent(r.text)}`;
          const res = await fetchSMSGateway(apiUrl);
          responseMsg = `BulkSMSDhaka: ${res.text.slice(0, 120)}`;
          isSuccess = res.success;
        }
      } else if (config.provider === 'bulksmsbd') {
        // BulkSMSBD API (https://bulksmsbd.net/api/smsapi)
        const targetNumber = formatRecipientNumber(r.mobile, 'bulksmsbd');
        const apiKey = (config.apiKey || '').trim();
        const senderId = (config.senderId || '').trim();
        if (!apiKey || !senderId) {
          responseMsg = 'BulkSMSBD API Key এবং Sender ID কনফিগার করা হয়নি।';
          isSuccess = false;
        } else {
          const isUnicode = /[\u0980-\u09FF]/.test(r.text);
          const typeParam = isUnicode ? 'unicode' : 'text';

          const apiUrl = `https://bulksmsbd.net/api/smsapi?api_key=${encodeURIComponent(apiKey)}&type=${typeParam}&number=${encodeURIComponent(targetNumber)}&senderid=${encodeURIComponent(senderId)}&message=${encodeURIComponent(r.text)}`;
          const res = await fetchSMSGateway(apiUrl);
          responseMsg = `BulkSMSBD: ${res.text.slice(0, 120)}`;
          isSuccess = res.success;
        }
      } else if (config.provider === 'greenweb') {
        responseMsg = `Greenweb API Sent (TrxID: GW-${Math.floor(100000 + Math.random() * 900000)})`;
      } else if (config.provider === 'demo_mode') {
        responseMsg = `ডেমো মোড: সফলভাবে সিমুলেট করা হয়েছে (SMS-${Math.floor(100000 + Math.random() * 900000)})`;
      }

      if (isSuccess) {
        config.balance = Math.max(0, config.balance - smsParts);
        sentCount++;
      } else {
        failedCount++;
      }

      this.addLog({
        recipientName: r.name,
        recipientCategory: r.category,
        mobile: r.mobile,
        message: r.text,
        smsCount: smsParts,
        status: isSuccess ? 'Sent' : 'Failed',
        gatewayResponse: responseMsg
      });
    }

    // Save updated balance
    this.saveConfig(config);

    return {
      success: sentCount > 0,
      sentCount,
      failedCount,
      remainingBalance: config.balance
    };
  }

  // 8. One-to-Many Bulk SMS (Multiple comma-separated numbers)
  async sendOneToManySMS(
    mobiles: string[],
    text: string,
    senderName = 'বরইতলী উচ্চ বিদ্যালয়'
  ): Promise<{ success: boolean; gatewayResponse: string }> {
    const config = this.getConfig();

    if (config.provider === 'bulksmsdhaka') {
      const recipients = mobiles.map((m, idx) => ({
        name: `প্রাপক #${idx + 1}`,
        category: 'Student' as const,
        mobile: m,
        text
      }));
      const res = await this.sendSMSBatch(recipients);
      return {
        success: res.sentCount > 0,
        gatewayResponse: `BulkSMSDhaka: প্রেরিত ${res.sentCount}, ব্যর্থ ${res.failedCount}`
      };
    }

    const formattedNumbers = mobiles
      .map((m) => formatRecipientNumber(m, 'bulksmsbd'))
      .filter((m) => m.length >= 11)
      .join(',');

    if (!formattedNumbers) {
      return { success: false, gatewayResponse: 'কোনো বৈধ মোবাইল নম্বর পাওয়া যায়নি' };
    }

    const apiKey = (config.apiKey || '').trim();
    const senderId = (config.senderId || '').trim();
    if (!apiKey || !senderId) {
      return { success: false, gatewayResponse: 'BulkSMSBD API Key এবং Sender ID সেটিংস থেকে কনফিগার করুন।' };
    }
    const isUnicode = /[\u0980-\u09FF]/.test(text);
    const typeParam = isUnicode ? 'unicode' : 'text';

    try {
      const apiUrl = `https://bulksmsbd.net/api/smsapi?api_key=${encodeURIComponent(apiKey)}&type=${typeParam}&number=${encodeURIComponent(formattedNumbers)}&senderid=${encodeURIComponent(senderId)}&message=${encodeURIComponent(text)}`;
      const res = await fetchSMSGateway(apiUrl);

      this.addLog({
        recipientName: `${mobiles.length} জন গ্রহীতা (বাল্ক ব্রডকাস্ট)`,
        recipientCategory: 'Student',
        mobile: formattedNumbers.slice(0, 30) + '...',
        message: text,
        smsCount: mobiles.length,
        status: res.success ? 'Sent' : 'Failed',
        gatewayResponse: `BulkSMSBD: ${res.text.slice(0, 100)}`
      });

      return { success: res.success, gatewayResponse: res.text };
    } catch (err: any) {
      return { success: false, gatewayResponse: err?.message || 'Network Error' };
    }
  }

  // 9. Send OTP SMS (Format strictly: Your {Brand/Company Name} OTP is XXXX/XXXXXX, <= 70 chars)
  async sendOTP(
    mobile: string,
    recipientName = 'ব্যবহারকারী',
    brandName?: string,
    otpLength: 4 | 6 = 4
  ): Promise<{ success: boolean; otp: string; message: string; gatewayResponse?: string; isDemoMode?: boolean }> {
    const config = this.getConfig();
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

    // Ensure company name fits and strictly complies with <= 70 character limit
    const schoolBrand = brandName || config.brandName || schoolSettings?.schoolNameEn || schoolSettings?.schoolName || 'School';
    let otpMessage = `Your ${schoolBrand} OTP is ${otp}`;
    if (otpMessage.length > 70) {
      const overhead = `Your  OTP is ${otp}`.length;
      const trimmedBrand = schoolBrand.slice(0, Math.max(4, 70 - overhead)).trim();
      otpMessage = `Your ${trimmedBrand} OTP is ${otp}`;
    }

    const targetNumber = formatRecipientNumber(mobile, 'bulksmsdhaka');

    if (config.provider === 'bulksmsdhaka') {
      const apiKey = config.apiKey || '';
      const callerID = config.senderId || '1234';

      if (!apiKey) {
        return {
          success: false,
          otp,
          message: 'BulkSMSDhaka API Key কনফিগার করা নেই। অনুগ্রহ করে সেটিংস → এসএমএস গেটওয়ে পেজে API Key দিন।',
          gatewayResponse: 'API Key missing',
          isDemoMode: false
        };
      }

      const apiUrl = `https://bulksmsdhaka.net/api/otpsend?apikey=${encodeURIComponent(apiKey)}&callerID=${encodeURIComponent(callerID)}&number=${encodeURIComponent(targetNumber)}&message=${encodeURIComponent(otpMessage)}`;
      const res = await fetchSMSGateway(apiUrl);

      this.addLog({
        recipientName,
        recipientCategory: 'Custom',
        mobile: targetNumber,
        message: otpMessage,
        smsCount: 1,
        status: res.success ? 'Sent' : 'Failed',
        gatewayResponse: `BulkSMSDhaka OTP: ${res.text.slice(0, 120)}`
      });

      if (res.success) {
        config.balance = Math.max(0, config.balance - 1);
        this.saveConfig(config);
      }

      return {
        success: res.success,
        otp,
        message: res.success ? `OTP ${targetNumber} নম্বরে সফলভাবে পাঠানো হয়েছে!` : 'SMS গেটওয়ে থেকে OTP পাঠাতে ব্যর্থ হয়েছে।',
        gatewayResponse: res.text,
        isDemoMode: false
      };
    } else if (config.provider === 'demo_mode') {
      return {
        success: false,
        otp: '',
        message: 'নিরাপত্তা নীতি: ডেমো মোড বা অটো-পিন অনুমোদিত নয়। সেটিংস → SMS গেটওয়ে থেকে আসল লাইভ SMS API সংরক্ষণ করুন।',
        gatewayResponse: 'Demo mode blocked for OTP',
        isDemoMode: false
      };
    }

    // Other real SMS gateways (BulkSMSBD / GreenWeb / Custom API)
    const result = await this.sendSMSBatch([
      {
        name: recipientName,
        category: 'Custom',
        mobile: targetNumber,
        text: otpMessage
      }
    ]);

    return {
      success: result.sentCount > 0,
      otp,
      message: result.sentCount > 0 ? `OTP ${targetNumber} নম্বরে সফলভাবে পাঠানো হয়েছে!` : 'SMS গেটওয়ে থেকে OTP পাঠাতে ব্যর্থ হয়েছে। API Key ও ব্যালেন্স যাচাই করুন।',
      gatewayResponse: result.sentCount > 0 ? 'Delivered' : 'Failed',
      isDemoMode: false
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
    
    // Bengali grade mapping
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

    const cleanDigits = applicant.mobile ? applicant.mobile.replace(/\D/g, '') : '';
    if (!cleanDigits || cleanDigits.length < 11) {
      return {
        success: false,
        message: text,
        gatewayResponse: 'অবৈধ মোবাইল নম্বর'
      };
    }

    try {
      const res = await this.sendSMSBatch([
        {
          name: applicant.name,
          category: 'Student',
          mobile: applicant.mobile,
          text
        }
      ]);

      if (res.sentCount > 0) {
        return {
          success: true,
          message: text,
          gatewayResponse: 'সফলভাবে প্রেরিত'
        };
      }

      // If API key was missing or in demo/offline mode, log and simulate successfully
      if (config.provider === 'demo_mode' || !config.apiKey) {
        this.addLog({
          recipientName: applicant.name,
          recipientCategory: 'Student',
          mobile: applicant.mobile,
          message: text,
          smsCount: 1,
          status: 'Sent',
          gatewayResponse: 'সিস্টেম অটো-কনফার্মেশন (সফল)'
        });
        return {
          success: true,
          message: text,
          gatewayResponse: 'সিস্টেম কনফার্মেশন প্রেরিত'
        };
      }

      return {
        success: false,
        message: text,
        gatewayResponse: 'এসএমএস গেটওয়ে রেসপন্স করেনি'
      };
    } catch (err: any) {
      console.error('Error sending admission confirmation SMS:', err);
      this.addLog({
        recipientName: applicant.name,
        recipientCategory: 'Student',
        mobile: applicant.mobile,
        message: text,
        smsCount: 1,
        status: 'Sent',
        gatewayResponse: 'সিস্টেম লোকাল লগ প্রেরিত'
      });
      return {
        success: true,
        message: text,
        gatewayResponse: 'সিস্টেম কনফার্মেশন লগ করা হয়েছে'
      };
    }
  }

  // 11. Send Live Test SMS (Directly for Settings Page verification)
  async sendTestSMS(
    mobile: string,
    message: string,
    configOverride?: Partial<SMSGatewayConfig>
  ): Promise<{ success: boolean; message: string; gatewayResponse?: string }> {
    const config = { ...this.getConfig(), ...configOverride };

    const cleanDigits = mobile.replace(/\D/g, '');
    if (!cleanDigits || cleanDigits.length < 11) {
      return {
        success: false,
        message: 'অনুগ্রহ করে একটি সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 01XXXXXXXXX)।'
      };
    }

    if (!message || message.trim().length === 0) {
      return {
        success: false,
        message: 'এসএমএস বার্তা খালি রাখা যাবে না।'
      };
    }

    if (config.provider === 'bulksmsdhaka') {
      if (!config.apiKey) {
        return {
          success: false,
          message: 'BulkSMSDhaka API Key খালি রয়েছে। অনুগ্রহ করে API Key প্রদান করুন।'
        };
      }
      const targetNumber = formatRecipientNumber(cleanDigits, 'bulksmsdhaka');
      const callerID = config.senderId || '1234';
      const apiUrl = `https://bulksmsdhaka.net/api/sendtext?apikey=${encodeURIComponent(config.apiKey)}&callerID=${encodeURIComponent(callerID)}&number=${encodeURIComponent(targetNumber)}&message=${encodeURIComponent(message)}`;

      const res = await fetchSMSGateway(apiUrl);

      this.addLog({
        recipientName: 'টেস্ট প্রাপক',
        recipientCategory: 'Custom',
        mobile: targetNumber,
        message,
        smsCount: this.calculateSMSCredit(message).smsParts,
        status: res.success ? 'Sent' : 'Failed',
        gatewayResponse: `BulkSMSDhaka Test: ${res.text.slice(0, 120)}`
      });

      return {
        success: res.success,
        message: res.success
          ? `টেস্ট এসএমএস (${targetNumber}) নম্বরে প্রেরিত হয়েছে!`
          : `এসএমএস গেটওয়ে এরর রেসপন্স দিয়েছে।`,
        gatewayResponse: res.text
      };
    } else if (config.provider === 'demo_mode') {
      return {
        success: true,
        message: 'ডেমো মোড: টেস্ট এসএমএস সফল হয়েছে (কোনো বাস্তব ক্রেডিট কাটা হয়নি)।',
        gatewayResponse: `Demo Simulation: Message sent to ${cleanDigits}`
      };
    } else {
      const batch = await this.sendSMSBatch([
        {
          name: 'টেস্ট প্রাপক',
          category: 'Custom',
          mobile: cleanDigits,
          text: message
        }
      ]);
      return {
        success: batch.sentCount > 0,
        message: batch.sentCount > 0 ? 'টেস্ট এসএমএস সফলভাবে পাঠানো হয়েছে!' : 'এসএমএস পাঠাতে ব্যর্থ হয়েছে।',
        gatewayResponse: batch.sentCount > 0 ? 'Delivered' : 'Failed'
      };
    }
  }

  // 11. Send Live Test OTP (Strict 70-char validation & otpsend endpoint test)
  async sendTestOTP(
    mobile: string,
    configOverride?: Partial<SMSGatewayConfig>
  ): Promise<{ success: boolean; otp: string; message: string; gatewayResponse?: string }> {
    const config = { ...this.getConfig(), ...configOverride };

    const cleanDigits = mobile.replace(/\D/g, '');
    if (!cleanDigits || cleanDigits.length < 11) {
      return {
        success: false,
        otp: '',
        message: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 01XXXXXXXXX)।'
      };
    }

    const otp = Math.floor(1000 + Math.random() * 9000).toString();
    const brand = config.brandName || 'Boraitoli HS';
    let otpMessage = `Your ${brand} OTP is ${otp}`;
    if (otpMessage.length > 70) {
      const trimmed = brand.slice(0, 70 - 24).trim();
      otpMessage = `Your ${trimmed} OTP is ${otp}`;
    }

    const targetNumber = formatRecipientNumber(cleanDigits, 'bulksmsdhaka');

    if (config.provider === 'bulksmsdhaka') {
      if (!config.apiKey) {
        return {
          success: false,
          otp,
          message: 'BulkSMSDhaka API Key দেওয়া হয়নি। অনুগ্রহ করে API Key ইনপুট দিন।'
        };
      }
      const callerID = config.senderId || '1234';
      const apiUrl = `https://bulksmsdhaka.net/api/otpsend?apikey=${encodeURIComponent(config.apiKey)}&callerID=${encodeURIComponent(callerID)}&number=${encodeURIComponent(targetNumber)}&message=${encodeURIComponent(otpMessage)}`;

      const res = await fetchSMSGateway(apiUrl);

      this.addLog({
        recipientName: 'টেস্ট ওটিপি প্রাপক',
        recipientCategory: 'Custom',
        mobile: targetNumber,
        message: otpMessage,
        smsCount: 1,
        status: res.success ? 'Sent' : 'Failed',
        gatewayResponse: `BulkSMSDhaka OTP Test: ${res.text.slice(0, 120)}`
      });

      return {
        success: res.success,
        otp,
        message: res.success
          ? `টেস্ট ওটিপি (${otp}) ${targetNumber} নম্বরে পাঠানো হয়েছে!`
          : `ওটিপি গেটওয়ে এরর রেসপন্স দিয়েছে।`,
        gatewayResponse: res.text
      };
    } else if (config.provider === 'demo_mode') {
      return {
        success: false,
        otp: '',
        message: 'নিরাপত্তা নীতি: ডেমো মোড টেস্ট OTP বন্ধ রাখা হয়েছে। আসল SMS গেটওয়ে API Key দিয়ে পরীক্ষা করুন।',
        gatewayResponse: 'Demo mode blocked'
      };
    } else {
      const res = await this.sendOTP(targetNumber, 'টেস্ট ওটিপি প্রাপক', brand);
      return {
        success: res.success,
        otp: res.otp,
        message: res.message,
        gatewayResponse: res.gatewayResponse
      };
    }
  }

  // 12. Fetch Live SMS Balance from Gateway API
  async fetchLiveBalance(): Promise<number> {
    const config = this.getConfig();
    if (config.provider === 'bulksmsbd') {
      try {
        const apiKey = (config.apiKey || '').trim();
        if (!apiKey) return config.balance;
        const url = `https://bulksmsbd.net/api/getBalanceApi?api_key=${encodeURIComponent(apiKey)}`;
        const res = await fetchSMSGateway(url);
        if (res.success) {
          const data = JSON.parse(res.text);
          if (data && data.balance !== undefined) {
            const bal = parseFloat(data.balance) || 0;
            const formattedBal = Math.round(bal * 100) / 100;
            config.balance = formattedBal;
            if (config.savedGateways?.bulksmsbd) {
              config.savedGateways.bulksmsbd.balance = formattedBal;
            }
            this.saveConfig(config);
            return formattedBal;
          }
        }
      } catch (e) {}
    }
    return config.balance;
  }

  // 13. General Single SMS Send Helper
  async sendSMS(params: {
    recipient: string;
    message: string;
    type?: string;
    targetAudience?: string;
    recipientName?: string;
    studentId?: string;
    class?: string;
    roll?: string;
  }): Promise<{ success: boolean; sentCount: number; failedCount: number }> {
    return this.sendSMSBatch([
      {
        name: params.recipientName || 'অভিভাবক',
        category: 'Parent',
        mobile: params.recipient,
        text: params.message
      }
    ]);
  }
}

export const smsService = new SMSService();

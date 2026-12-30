'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  Globe,
  PhoneCall,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Send,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
  Volume2,
  Wifi,
} from 'lucide-react';
import {
  LiveBalanceResult,
  SMSGatewayConfig,
  SMSProviderType,
  ServerSmsGatewayStatus,
  VoiceCodePreset,
  isBangladeshQuietHoursClient,
  smsService,
} from '@/services/smsService';
import { settingsService } from '@/services/settingsService';
import { teacherAuthService } from '@/services/teacherAuthService';
import { isTrustedApiBackendUrl } from '@/lib/apiOrigin';

interface SmsGatewayCommandPanelProps {
  onConfigUpdated?: (config: SMSGatewayConfig) => void;
  showBackendUrlField?: boolean;
}

const VOICE_CATEGORY_LABELS: Record<VoiceCodePreset['category'], string> = {
  absent: 'অনুপস্থিতি সতর্কতা',
  due_fee: 'বকেয়া বেতন',
  notice: 'জরুরি নোটিশ',
  meeting: 'অভিভাবক সমাবেশ',
  custom: 'কাস্টম ভয়েস',
};

const PROVIDER_CARDS: Array<{
  id: SMSProviderType;
  name: string;
  domain: string;
  badge: string;
  accent: string;
  supportsVoice?: boolean;
}> = [
  {
    id: 'bulksmsdhaka',
    name: 'Bulk SMS Dhaka',
    domain: 'bulksmsdhaka.net (API v2 + Voice v1)',
    badge: 'প্রস্তাবিত ও ভয়েস সাপোর্টেড',
    accent: 'emerald',
    supportsVoice: true,
  },
  {
    id: 'bulksmsbd',
    name: 'BulkSMSBD',
    domain: 'bulksmsbd.net',
    badge: 'বিকল্প SMS গেটওয়ে',
    accent: 'blue',
  },
  {
    id: 'greenweb',
    name: 'GreenWeb BD',
    domain: 'api.greenweb.com.bd',
    badge: 'লাইভ SMS গেটওয়ে',
    accent: 'teal',
  },
  {
    id: 'custom_api',
    name: 'কাস্টম HTTPS API',
    domain: 'নিজস্ব গেটওয়ে URL',
    badge: 'অ্যাডভান্সড',
    accent: 'slate',
  },
];

export default function SmsGatewayCommandPanel({
  onConfigUpdated,
  showBackendUrlField = true,
}: SmsGatewayCommandPanelProps) {
  const [smsConfig, setSmsConfig] = useState<SMSGatewayConfig>(() => {
    const cfg = smsService.getConfig();
    return {
      ...cfg,
      provider: cfg.provider === 'demo_mode' ? 'bulksmsdhaka' : cfg.provider,
      adminRecoveryPhone: cfg.adminRecoveryPhone || teacherAuthService.getAdminRecoveryPhone(),
    };
  });
  const [apiBackendUrl, setApiBackendUrl] = useState<string>(
    () => settingsService.getSettings().apiBackendUrl || '',
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [cloudSynced, setCloudSynced] = useState(false);
  const [saveAlert, setSaveAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  // Live Balance & Server IP Diagnostics
  const [balanceState, setBalanceState] = useState<LiveBalanceResult | null>(null);
  const [isCheckingBalance, setIsCheckingBalance] = useState(false);
  const [serverDiag, setServerDiag] = useState<ServerSmsGatewayStatus | null>(null);
  const [isCheckingIp, setIsCheckingIp] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);

  // Voice Code Preset Editor
  const [newPresetLabel, setNewPresetLabel] = useState('');
  const [newPresetCode, setNewPresetCode] = useState('');
  const [newPresetCategory, setNewPresetCategory] = useState<VoiceCodePreset['category']>('absent');

  // 3-Mode Live Test Console (SMS v2 / OTP / Voice v1)
  const [testMode, setTestMode] = useState<'text' | 'otp' | 'voice'>('text');
  const [testMobile, setTestMobile] = useState('');
  const [testMessage, setTestMessage] = useState(
    'বরইতলী উচ্চ বিদ্যালয়: SMS API v2 গেটওয়ে সফলভাবে সক্রিয় হয়েছে।',
  );
  const [testVoiceCode, setTestVoiceCode] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    response?: string;
  } | null>(null);

  const handleRefreshBalance = useCallback(
    async (overrideCfg?: Partial<SMSGatewayConfig>) => {
      setIsCheckingBalance(true);
      try {
        const res = await smsService.fetchLiveBalanceDetailed(overrideCfg);
        setBalanceState(res);
        const latest = smsService.getConfig();
        setSmsConfig((prev) => ({
          ...prev,
          balance: latest.balance,
          balanceCurrency: latest.balanceCurrency,
          lastBalanceSyncAt: latest.lastBalanceSyncAt,
        }));
        onConfigUpdated?.(latest);
      } finally {
        setIsCheckingBalance(false);
      }
    },
    [onConfigUpdated],
  );

  useEffect(() => {
    let active = true;
    smsService
      .loadConfigFromCloud()
      .then((res) => {
        if (!active) return;
        if (res.loaded) {
          setCloudSynced(true);
          const nextCfg: SMSGatewayConfig = {
            ...res.config,
            provider: res.config.provider === 'demo_mode' ? 'bulksmsdhaka' : res.config.provider,
            adminRecoveryPhone:
              res.config.adminRecoveryPhone || teacherAuthService.getAdminRecoveryPhone(),
          };
          setSmsConfig(nextCfg);
          if (nextCfg.defaultAbsentVoiceCode) {
            setTestVoiceCode((prev) => prev || nextCfg.defaultAbsentVoiceCode || '');
          }
          onConfigUpdated?.(nextCfg);
        }
        void handleRefreshBalance();
      })
      .catch(() => {
        if (active) void handleRefreshBalance();
      });

    return () => {
      active = false;
    };
  }, [handleRefreshBalance, onConfigUpdated]);

  const handleSelectProvider = (provider: SMSProviderType) => {
    setSmsConfig((prev) => {
      const saved = prev.savedGateways?.[provider];
      return {
        ...prev,
        provider,
        apiKey: saved?.apiKey ?? (prev.provider === provider ? prev.apiKey : ''),
        senderId: saved?.senderId ?? (provider === 'bulksmsdhaka' ? '1234' : ''),
      };
    });
  };

  const handleAddVoicePreset = () => {
    const label = newPresetLabel.trim();
    const voiceCode = newPresetCode.trim();
    if (!label || !voiceCode) {
      setSaveAlert({
        type: 'error',
        message: 'ভয়েস প্রিসেট যোগ করতে শিরোনাম এবং অনুমোদিত Voice Code উভয়ই লিখুন।',
      });
      return;
    }
    const preset: VoiceCodePreset = {
      id: `vp_${Date.now()}`,
      label,
      voiceCode,
      category: newPresetCategory,
    };
    setSmsConfig((prev) => {
      const nextPresets = [...(prev.voicePresets || []), preset];
      const nextDefaultAbsent =
        !prev.defaultAbsentVoiceCode && newPresetCategory === 'absent'
          ? voiceCode
          : prev.defaultAbsentVoiceCode;
      return {
        ...prev,
        voicePresets: nextPresets,
        defaultAbsentVoiceCode: nextDefaultAbsent,
      };
    });
    if (!testVoiceCode) setTestVoiceCode(voiceCode);
    setNewPresetLabel('');
    setNewPresetCode('');
    setSaveAlert({
      type: 'success',
      message: `ভয়েস প্রিসেট "${label}" (${voiceCode}) তালিকায় যুক্ত হয়েছে — স্থায়ী করতে নিচে "সংরক্ষণ করুন" চাপুন।`,
    });
  };

  const handleDeleteVoicePreset = (id: string) => {
    setSmsConfig((prev) => ({
      ...prev,
      voicePresets: (prev.voicePresets || []).filter((p) => p.id !== id),
    }));
  };

  const handleSaveAll = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    setSaveAlert(null);
    try {
      const cleanBackend = apiBackendUrl.trim().replace(/\/+$/, '');
      if (cleanBackend && !isTrustedApiBackendUrl(cleanBackend)) {
        setSaveAlert({
          type: 'error',
          message:
            'ব্যাকএন্ড URL অবশ্যই একটি বৈধ HTTPS ডোমেইন হতে হবে (যেমন: https://baraitalihs.vercel.app)।',
        });
        return;
      }

      if (showBackendUrlField) {
        settingsService.updateSettings({ apiBackendUrl: cleanBackend });
      }
      if (smsConfig.adminRecoveryPhone) {
        teacherAuthService.setAdminRecoveryPhone(smsConfig.adminRecoveryPhone);
      }

      const activeProvider: SMSProviderType =
        smsConfig.provider === 'demo_mode' ? 'bulksmsdhaka' : smsConfig.provider;
      const toSave: SMSGatewayConfig = {
        ...smsConfig,
        provider: activeProvider,
        savedGateways: {
          ...smsConfig.savedGateways,
          [activeProvider]: {
            apiKey: smsConfig.apiKey,
            senderId: smsConfig.senderId,
            balance: smsConfig.balance,
          },
        },
      };

      const res = await smsService.saveConfigToCloud(toSave);
      if (res.success) {
        const synced = res.savedTo.includes('server') || res.savedTo.includes('supabase');
        if (synced) setCloudSynced(true);
        const latest = smsService.getConfig();
        setSmsConfig(latest);
        onConfigUpdated?.(latest);
        setSaveAlert({ type: 'success', message: res.message });
        void handleRefreshBalance(latest);
      } else {
        setSaveAlert({ type: 'error', message: res.message });
      }
    } catch (err: unknown) {
      setSaveAlert({
        type: 'error',
        message: `সংরক্ষণে ত্রুটি: ${err instanceof Error ? err.message : 'অজানা ত্রুটি'}`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCheckServerIp = async () => {
    setIsCheckingIp(true);
    try {
      const status = await smsService.checkServerGatewayStatus(true);
      setServerDiag(status);
    } finally {
      setIsCheckingIp(false);
    }
  };

  const handleCopyIp = () => {
    if (!serverDiag?.outboundIp) return;
    navigator.clipboard?.writeText(serverDiag.outboundIp).then(() => {
      setCopiedIp(true);
      setTimeout(() => setCopiedIp(false), 2000);
    });
  };

  const handleRunLiveTest = async () => {
    const cleanDigits = testMobile.replace(/\D/g, '');
    if (!cleanDigits || cleanDigits.length < 11) {
      setTestResult({
        success: false,
        message: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 018XXXXXXXX)।',
      });
      return;
    }

    setIsTesting(true);
    setTestResult(null);
    try {
      if (testMode === 'otp') {
        const res = await smsService.sendTestOTP(cleanDigits, smsConfig);
        setTestResult({
          success: res.success,
          message: res.message,
          response: res.gatewayResponse,
        });
      } else if (testMode === 'voice') {
        const code = (testVoiceCode || smsConfig.defaultAbsentVoiceCode || '').trim();
        const res = await smsService.sendVoiceBroadcast({
          voiceCode: code,
          voiceLabel: 'টেস্ট ভয়েস কল',
          title: 'BHS লাইভ টেস্ট ভয়েস কল',
          recipients: [{ name: 'টেস্ট প্রাপক', mobile: cleanDigits }],
          apiKeyOverride: smsConfig.apiKey,
        });
        setTestResult({
          success: res.success,
          message: res.message,
          response: res.campaignIds.length > 0 ? `Campaign ID: ${res.campaignIds.join(', ')}` : res.error,
        });
      } else {
        const res = await smsService.sendTestSMS(cleanDigits, testMessage, smsConfig);
        setTestResult({
          success: res.success,
          message: res.message,
          response: res.gatewayResponse,
        });
      }
      void handleRefreshBalance();
    } catch (err: unknown) {
      setTestResult({
        success: false,
        message: `পরীক্ষা ব্যর্থ হয়েছে: ${err instanceof Error ? err.message : 'গেটওয়ে ত্রুটি'}`,
      });
    } finally {
      setIsTesting(false);
    }
  };

  const activeProviderMeta =
    PROVIDER_CARDS.find((p) => p.id === smsConfig.provider) || PROVIDER_CARDS[0];
  const isQuietHoursNow = isBangladeshQuietHoursClient();

  return (
    <div className="space-y-5">
      {/* 1. EXECUTIVE ACTIVE GATEWAY COMMAND HEADER */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#042f20] via-[#0B5D3B] to-slate-900 text-white p-5 sm:p-6 shadow-lg border border-emerald-800/60">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-400/20 border border-emerald-300/35 text-emerald-100 text-[11px] font-black">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                অ্যাক্টিভ গেটওয়ে: {activeProviderMeta.name}
              </span>
              {smsConfig.provider === 'bulksmsdhaka' && (
                <span className="px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[10.5px] font-black">
                  SMS API v2 (Bearer) + Voice Call v1
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-slate-100 text-[10.5px] font-bold">
                <Cloud className="w-3 h-3 text-emerald-300" />
                {cloudSynced || smsConfig.hasServerApiKey
                  ? 'ক্লাউড ভল্ট সিঙ্কড (যেকোনো ডিভাইসে সচল)'
                  : 'ক্লাউডে সংরক্ষণ করুন'}
              </span>
            </div>

            <h3 className="text-lg sm:text-xl font-black tracking-tight">
              প্রফেশনাল SMS ও ভয়েস কল (IVR) গেটওয়ে কমান্ড সেন্টার
            </h3>
            <p className="text-xs text-emerald-100/85 max-w-2xl leading-relaxed">
              আপনার API Key সরাসরি সার্ভারের এনক্রিপ্টেড ক্লাউড ভল্টে সুরক্ষিত থাকে — ব্রাউজার বা URL-এ কখনো প্রকাশ হয় না।
              একবার সেভ করলেই মোবাইল অ্যাপ, ল্যাপটপ ও অফিসের পিসি থেকে সরাসরি লাইভ ব্যালেন্স, বাল্ক SMS এবং অনুপস্থিতি ভয়েস কল যাবে।
            </p>
          </div>

          {/* LIVE BALANCE TILE */}
          <div className="bg-slate-950/55 backdrop-blur-md border border-white/15 rounded-2xl p-4 min-w-[235px] shrink-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-bold text-emerald-200 uppercase tracking-wide">
                লাইভ গেটওয়ে ব্যালেন্স
              </span>
              <button
                type="button"
                disabled={isCheckingBalance}
                onClick={() => void handleRefreshBalance()}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10.5px] font-black inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${isCheckingBalance ? 'animate-spin' : ''}`} />
                <span>রিফ্রেশ</span>
              </button>
            </div>

            <div className="flex items-baseline gap-1.5">
              <strong className="text-2xl sm:text-3xl font-black font-mono text-amber-300">
                ৳{Number(smsConfig.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
              <span className="text-xs font-bold text-emerald-200">
                {smsConfig.balanceCurrency || 'BDT'}
              </span>
            </div>

            <div className="flex items-center justify-between text-[10px] text-emerald-100/75 pt-1 border-t border-white/10">
              <span>Sender: <strong className="font-mono text-white">{smsConfig.senderId || '1234'}</strong></span>
              <span>
                {balanceState?.apiVersion
                  ? `API ${balanceState.apiVersion.toUpperCase()} লাইভ ✓`
                  : smsConfig.lastBalanceSyncAt
                    ? `আপডেট: ${new Date(smsConfig.lastBalanceSyncAt).toLocaleTimeString('bn-BD')}`
                    : 'যাচাই অপেক্ষমাণ'}
              </span>
            </div>
          </div>
        </div>

        {/* Live Balance Error Diagnostic Strip (never hides real gateway error!) */}
        {balanceState && !balanceState.ok && balanceState.error && (
          <div className="mt-4 p-3 rounded-2xl bg-rose-950/75 border border-rose-400/40 text-rose-100 text-xs font-bold flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="block font-black text-amber-200">
                লাইভ ব্যালেন্স ডায়াগনস্টিক সতর্কতা {balanceState.errorCode ? `(${balanceState.errorCode})` : ''}
              </span>
              <span className="text-[11px] leading-relaxed block">{balanceState.error}</span>
            </div>
          </div>
        )}
      </div>

      {/* Save Feedback Alert */}
      {saveAlert && (
        <div
          className={`p-4 rounded-2xl text-xs font-bold flex items-center justify-between border shadow-sm ${
            saveAlert.type === 'success'
              ? 'bg-emerald-50 text-emerald-950 border-emerald-300 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 text-rose-950 border-rose-300 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {saveAlert.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span>{saveAlert.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveAlert(null)}
            className="text-slate-400 hover:text-slate-700 font-black cursor-pointer ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {/* 2. PROVIDER & CREDENTIALS FORM */}
      <form
        onSubmit={handleSaveAll}
        className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-6 space-y-6"
      >
        <div className="space-y-2.5">
          <label className="text-xs font-black text-slate-800 dark:text-slate-100 block">
            ১. সক্রিয় গেটওয়ে প্রোভাইডার নির্বাচন করুন
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {PROVIDER_CARDS.map((p) => {
              const selected = smsConfig.provider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectProvider(p.id)}
                  className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    selected
                      ? 'border-[#0B5D3B] bg-emerald-50/70 dark:bg-emerald-950/40 ring-2 ring-emerald-500/20 shadow-xs'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900 dark:text-white">{p.name}</span>
                    {selected && <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />}
                  </div>
                  <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {p.domain}
                  </p>
                  <span
                    className={`inline-flex items-center gap-1 mt-2 px-2 py-0.5 rounded-md text-[9.5px] font-bold ${
                      p.supportsVoice
                        ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200'
                        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {p.supportsVoice && <Volume2 className="w-3 h-3" />}
                    {p.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Credentials Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="space-y-1.5">
            <label htmlFor="df-017bdd-1" className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
              <span>
                API Key (Bearer Token) <span className="text-rose-500">*</span>
              </span>
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                className="text-[10.5px] text-[#0B5D3B] dark:text-emerald-400 font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                {showApiKey ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                {showApiKey ? 'লুকান' : 'দেখুন'}
              </button>
            </label>
            <input id="df-017bdd-1"
              type={showApiKey ? 'text' : 'password'}
              autoComplete="off"
              value={smsConfig.apiKey}
              onChange={(e) => {
                const val = e.target.value;
                setSmsConfig((prev) => ({ ...prev, apiKey: val }));
              }}
              placeholder={
                smsConfig.hasServerApiKey
                  ? `সার্ভার ভল্টে সংরক্ষিত (${smsConfig.maskedApiKey || '******'}) — বদলাতে নতুন Key দিন`
                  : 'bulksmsdhaka.net ড্যাশবোর্ডের API Key দিন'
              }
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] outline-none"
            />
            {smsConfig.hasServerApiKey && !smsConfig.apiKey && (
              <p className="text-[10.5px] text-emerald-700 dark:text-emerald-400 font-bold">
                ✓ সার্ভার ক্লাউড ভল্টে নিরাপদ API Key আছে ({smsConfig.maskedApiKey || '******'})। অন্য সেটিংস সেভ করলে এটি অক্ষুণ্ণ থাকবে।
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="df-017bdd-2" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              Caller ID / Sender ID <span className="text-rose-500">*</span>
            </label>
            <input id="df-017bdd-2"
              type="text"
              value={smsConfig.senderId}
              onChange={(e) => setSmsConfig((prev) => ({ ...prev, senderId: e.target.value }))}
              placeholder="যেমন: 1234 (নন-মাস্কিং) অথবা BoraitoliHS"
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] outline-none"
            />
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
              BulkSMSDhaka নন-মাস্কিংয়ের জন্য <code className="font-mono font-bold">1234</code> এবং মাস্কিংয়ের জন্য অনুমোদিত Brand Name দিন।
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="df-017bdd-3" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              OTP ব্র্যান্ডের নাম (ইংরেজি, সংক্ষিপ্ত)
            </label>
            <input id="df-017bdd-3"
              type="text"
              value={smsConfig.brandName || ''}
              onChange={(e) => setSmsConfig((prev) => ({ ...prev, brandName: e.target.value }))}
              placeholder="যেমন: Boraitoli HS"
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="df-017bdd-4" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              অ্যাডমিন রিকভারি মোবাইল নম্বর (পাসওয়ার্ড রিসেট OTP)
            </label>
            <input inputMode="tel" id="df-017bdd-4"
              type="tel"
              value={smsConfig.adminRecoveryPhone || ''}
              onChange={(e) =>
                setSmsConfig((prev) => ({ ...prev, adminRecoveryPhone: e.target.value }))
              }
              placeholder="018XXXXXXXX"
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] outline-none"
            />
          </div>

          {smsConfig.provider === 'custom_api' && (
            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="df-017bdd-5" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                Custom HTTPS SMS URL Template *
              </label>
              <input id="df-017bdd-5"
                type="url"
                value={smsConfig.customApiUrl || ''}
                onChange={(e) => setSmsConfig((prev) => ({ ...prev, customApiUrl: e.target.value }))}
                placeholder="https://example.com/sms?apikey={apikey}&to={phone}&msg={message}"
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white focus:border-[#0B5D3B] outline-none"
              />
            </div>
          )}
        </div>

        {/* 3. VOICE CALL (IVR) PRESET LIBRARY */}
        <div className="p-4 sm:p-5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-800/60 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Volume2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                ২. BulkSMSDhaka ভয়েস কল / IVR অডিও কোড লাইব্রেরি (`POST /api/v1/voice`)
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                <code className="font-mono font-bold">bulksmsdhaka.net → Audio Library</code>-তে অনুমোদিত বাংলা অডিওর{' '}
                <strong>Voice Code</strong> (যেমন <code className="font-mono font-bold">1024</code>) এখানে সেভ করলে অনুপস্থিতি ও নোটিশের ১-ক্লিক বাল্ক ভয়েস কল চালু হবে।
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                isQuietHoursNow
                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
              }`}
            >
              {isQuietHoursNow
                ? '🌙 রাত ১০টা–সকাল ৮টা: ভয়েস কল বন্ধ (কোড 1021)'
                : '📞 ভয়েস কল সময় সচল (সকাল ৮টা–রাত ১০টা)'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="df-017bdd-6" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                ডিফল্ট অনুপস্থিতি ভয়েস কোড (Default Absentee Voice Code)
              </label>
              <input id="df-017bdd-6"
                type="text"
                value={smsConfig.defaultAbsentVoiceCode || ''}
                onChange={(e) => {
                  const v = e.target.value;
                  setSmsConfig((prev) => ({ ...prev, defaultAbsentVoiceCode: v }));
                  if (!testVoiceCode) setTestVoiceCode(v);
                }}
                placeholder="যেমন: 1024"
                className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-mono font-black text-slate-900 dark:text-white outline-none focus:border-[#0B5D3B] dark:focus:border-emerald-400"
              />
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                দৈনিক হাজিরার <strong>অনুপস্থিত কেন্দ্রীয় প্যানেল</strong> থেকে ১-ক্লিক বাল্ক ভয়েস কলে এই কোডটি অটো ব্যবহৃত হবে।
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="df-017bdd-7" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                নতুন ভয়েস প্রিসেট যোগ করুন
              </label>
              <div className="grid grid-cols-12 gap-2">
                <input id="df-017bdd-7"
                  type="text"
                  value={newPresetLabel}
                  onChange={(e) => setNewPresetLabel(e.target.value)}
                  placeholder="নাম (যেমন: অনুপস্থিতি কল)"
                  className="col-span-5 px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                />
                <input
                  type="text"
                  value={newPresetCode}
                  onChange={(e) => setNewPresetCode(e.target.value)}
                  placeholder="কোড (1024)"
                  className="col-span-3 px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                />
                <select
                  value={newPresetCategory}
                  onChange={(e) =>
                    setNewPresetCategory(e.target.value as VoiceCodePreset['category'])
                  }
                  aria-label="ভয়েস ক্যাটাগরি"
                  className="col-span-4 px-2 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-[11px] font-bold outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                >
                  {Object.entries(VOICE_CATEGORY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handleAddVoicePreset}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>ভয়েস প্রিসেট তালিকায় যুক্ত করুন</span>
              </button>
            </div>
          </div>

          {(smsConfig.voicePresets || []).length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
              {(smsConfig.voicePresets || []).map((preset) => {
                const isDefaultAbsent = smsConfig.defaultAbsentVoiceCode === preset.voiceCode;
                return (
                  <div
                    key={preset.id}
                    className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-800/60 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                        {preset.label}
                      </p>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono">
                        Code: <strong className="text-indigo-700 dark:text-indigo-300">{preset.voiceCode}</strong> •{' '}
                        {VOICE_CATEGORY_LABELS[preset.category]}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setSmsConfig((prev) => ({
                            ...prev,
                            defaultAbsentVoiceCode: preset.voiceCode,
                          }))
                        }
                        title="অনুপস্থিতি ডিফল্ট সেট করুন"
                        className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                          isDefaultAbsent
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-100'
                        }`}
                      >
                        {isDefaultAbsent ? 'ডিফল্ট ✓' : 'ডিফল্ট'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteVoicePreset(preset.id)}
                        aria-label="প্রিসেট মুছুন"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 4. IP STABILITY & MULTI-DEVICE CONFIGURATION */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-[#0B5D3B]" />
                ৩. IP অটো-পরিবর্তন রোধ ও যেকোনো ডিভাইস থেকে SMS/কল সমাধান
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Vercel ক্লাউডের ডিফল্ট IP সময়ে সময়ে বদলায়। নিচের যেকোনো ১টি পদ্ধতি বেছে নিলে IP ব্লক ছাড়াই সব ডিভাইস থেকে ২৪/৭ চলবে:
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
            <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-1">
              <strong className="text-emerald-900 dark:text-emerald-200 block font-black">
                ✅ বিকল্প A (সবচেয়ে সহজ ও ফ্রি — সুপারিশকৃত)
              </strong>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                <strong>bulksmsdhaka.net</strong> ড্যাশবোর্ডে গিয়ে <strong>API Settings → IP Whitelist বন্ধ (খালি)</strong> রাখুন।
                এখন API Key কেবল সার্ভারের Supabase ভল্ট ও <code className="font-mono">Authorization: Bearer</code> হেডারে যায়—তাই IP লক ছাড়াই নিরাপদ এবং যেকোনো মোবাইল/পিসি থেকে সবসময় কাজ করবে।
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
              <strong className="text-slate-900 dark:text-white block font-black">
                🔒 বিকল্প B (যদি IP Whitelist চালু রাখতেই চান)
              </strong>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                <code className="font-mono font-bold">deploy/sms-relay-worker.js</code> (v2 — GET/POST/Bearer/Voice)
                যেকোনো ১টি স্থায়ী-IP VPS-এ চালিয়ে সেই VPS-এর IP হোয়াইটলিস্ট করুন এবং নিচে <strong>Static-IP Relay URL</strong> দিন।
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {showBackendUrlField && (
              <div className="space-y-1.5 md:col-span-2">
                <label htmlFor="df-017bdd-8" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                  Vercel ব্যাকএন্ড API URL (ঐচ্ছিক — ডিফল্ট: বর্তমান লাইভ সার্ভার)
                </label>
                <input id="df-017bdd-8"
                  type="url"
                  value={apiBackendUrl}
                  onChange={(e) => setApiBackendUrl(e.target.value)}
                  placeholder="https://baraitalihs.vercel.app"
                  className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-[#0B5D3B]"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="df-017bdd-9" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                স্থায়ী IP আউটবাউন্ড রিলে URL (ঐচ্ছিক)
              </label>
              <input id="df-017bdd-9"
                type="url"
                value={smsConfig.outboundProxyUrl || ''}
                onChange={(e) =>
                  setSmsConfig((prev) => ({ ...prev, outboundProxyUrl: e.target.value }))
                }
                placeholder="https://relay.yourdomain.com/relay"
                className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="df-017bdd-10" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                রিলে সিক্রেট টোকেন (`x-relay-secret` — ঐচ্ছিক)
              </label>
              <input id="df-017bdd-10"
                type={showApiKey ? 'text' : 'password'}
                value={smsConfig.outboundProxySecret || ''}
                onChange={(e) =>
                  setSmsConfig((prev) => ({ ...prev, outboundProxySecret: e.target.value }))
                }
                placeholder="রিলে সার্ভারের RELAY_SECRET"
                className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-[#0B5D3B]"
              />
            </div>
          </div>

          {/* Live Server Outbound IP Bar */}
          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="text-xs">
              {serverDiag ? (
                serverDiag.success ? (
                  <div className="flex flex-wrap items-center gap-2 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    <Wifi className="w-4 h-4 shrink-0" />
                    <span>সার্ভার IP: {serverDiag.outboundIp || 'অজানা'}</span>
                    {serverDiag.outboundIp && (
                      <button
                        type="button"
                        onClick={handleCopyIp}
                        className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/50 text-[10px] font-sans font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedIp ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedIp ? 'কপি হয়েছে' : 'কপি'}
                      </button>
                    )}
                    <span className="text-slate-400">•</span>
                    <span className="font-sans text-[11px]">
                      {serverDiag.relayActive
                        ? 'স্থায়ী IP রিলে সক্রিয় ✓'
                        : 'সরাসরি ক্লাউড (ডাইনামিক IP — IP Whitelist বন্ধ রাখুন)'}
                    </span>
                  </div>
                ) : (
                  <span className="text-rose-600 dark:text-rose-400 font-bold">{serverDiag.error}</span>
                )
              ) : (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  সার্ভারের বর্তমান আউটবাউন্ড IP ও রিলে স্ট্যাটাস যাচাই করতে ডানদিকের বাটনে ক্লিক করুন।
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={isCheckingIp}
              onClick={handleCheckServerIp}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingIp ? 'animate-spin' : ''}`} />
              <span>সার্ভারের বর্তমান IP চেক করুন</span>
            </button>
          </div>
        </div>

        {/* Save Primary CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-[#0B5D3B]" />
            ক্লাউড ভল্টে একবার সংরক্ষণ করলেই সকল শিক্ষক/অ্যাডমিন ডিভাইস থেকে SMS ও ভয়েস কল চলবে।
          </p>
          <button
            type="submit"
            disabled={isSaving}
            className="px-7 py-3 rounded-2xl bg-[#0B5D3B] hover:bg-[#08492e] text-white font-black text-xs inline-flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:opacity-60 transition"
          >
            <Save className="w-4 h-4" />
            <span>
              {isSaving ? 'ক্লাউড ভল্টে সংরক্ষণ হচ্ছে...' : 'অ্যাক্টিভ গেটওয়ে ও ভয়েস সেটিংস স্থায়ীভাবে সংরক্ষণ করুন'}
            </span>
          </button>
        </div>
      </form>

      {/* 5. INTEGRATED 3-MODE LIVE TEST CONSOLE (SMS v2 / OTP / VOICE CALL v1) */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#0B5D3B]" />
              লাইভ টেস্ট কনসোল (SMS v2 • OTP • ভয়েস কল v1)
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              একটি নম্বরে তাৎক্ষণিক টেস্ট করে নিশ্চিত হোন যে আপনার API Key, ব্যালেন্স ও ভয়েস কোড সঠিকভাবে কাজ করছে।
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            {(
              [
                { id: 'text', label: 'টেক্সট SMS (v2)' },
                { id: 'otp', label: 'OTP টেস্ট' },
                { id: 'voice', label: 'ভয়েস কল (v1)' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setTestMode(m.id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition ${
                  testMode === m.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="df-017bdd-11" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              টেস্ট মোবাইল নম্বর (১১ ডিজিট) *
            </label>
            <input inputMode="tel" id="df-017bdd-11"
              type="tel"
              value={testMobile}
              onChange={(e) => setTestMobile(e.target.value)}
              placeholder="যেমন: 018XXXXXXXX"
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold outline-none focus:border-[#0B5D3B]"
            />
          </div>

          {testMode === 'voice' ? (
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                অনুমোদিত Voice Code *
              </label>
              <input
                type="text"
                value={testVoiceCode || smsConfig.defaultAbsentVoiceCode || ''}
                onChange={(e) => setTestVoiceCode(e.target.value)}
                placeholder="যেমন: 1024"
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold outline-none focus:border-[#0B5D3B] dark:focus:border-emerald-400"
              />
            </div>
          ) : testMode === 'text' ? (
            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                টেস্ট বার্তা
              </label>
              <textarea
                rows={2}
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold outline-none focus:border-[#0B5D3B]"
              />
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono">
              <span className="text-emerald-700 dark:text-emerald-300 font-bold block">
                Your {smsConfig.brandName || 'Boraitoli HS'} OTP is [XXXX]
              </span>
              <span className="text-[10.5px] font-sans text-slate-500 mt-1 block">
                ৭০ ক্যারেক্টারের মধ্যে নিরাপদ OTP ফরম্যাট
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isTesting}
            onClick={() => void handleRunLiveTest()}
            className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#0B5D3B] dark:hover:bg-[#08492e] text-white text-xs font-black inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 transition"
          >
            {isTesting ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : testMode === 'voice' ? (
              <PhoneCall className="w-3.5 h-3.5" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>
              {isTesting
                ? 'পাঠানো হচ্ছে...'
                : testMode === 'voice'
                  ? 'টেস্ট ভয়েস কল পাঠান'
                  : testMode === 'otp'
                    ? 'টেস্ট OTP পাঠান'
                    : 'টেস্ট SMS (v2) পাঠান'}
            </span>
          </button>

          <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D3B]" />
            সার্ভার প্রক্সি (`/api/sms-proxy/`) দিয়ে নিরাপদে পাঠানো হয়
          </span>
        </div>

        {testResult && (
          <div
            className={`p-3.5 rounded-2xl text-xs border space-y-1 ${
              testResult.success
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-200'
            }`}
          >
            <div className="font-black flex items-center gap-1.5">
              {testResult.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
            {testResult.response && (
              <div className="text-[10.5px] font-mono bg-black/5 dark:bg-black/30 p-2 rounded-lg break-all">
                {testResult.response}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact BulkSMSDhaka v2 & Voice v1 Spec Reference */}
      <div className="p-4 rounded-2xl bg-slate-900 text-slate-200 text-[11px] flex flex-wrap items-center justify-between gap-2 border border-slate-800">
        <div className="flex flex-wrap items-center gap-3 font-mono">
          <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
            <Smartphone className="w-3.5 h-3.5" /> SMS v2:
          </span>
          <span>/api/v2/balance</span>
          <span>•</span>
          <span>/api/v2/sms/send</span>
          <span>•</span>
          <span>/api/v2/sms/bulk</span>
          <span>•</span>
          <span>/api/v2/sms/dynamic</span>
        </div>
        <div className="flex items-center gap-2 font-mono text-amber-300 font-bold">
          <PhoneCall className="w-3.5 h-3.5" />
          <span>Voice v1: POST /api/v1/voice (≤500/ব্যাচ, ৮am–১০pm)</span>
        </div>
      </div>
    </div>
  );
}

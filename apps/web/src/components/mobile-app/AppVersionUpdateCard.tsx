'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, Smartphone } from 'lucide-react';
import {
  BHS_APP_BUILD_ID,
  BHS_APP_WEB_VERSION,
  MANUAL_UPDATE_CHECK_EVENT,
  ManualUpdateCheckOutcome,
  UPDATE_CHECK_RESULT_EVENT,
  getBhsNativeBridge,
  parseInstalledApkVersionCode,
} from '@/lib/appUpdateUtils';

export default function AppVersionUpdateCard() {
  const [checking, setChecking] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [statusTone, setStatusTone] = useState<'neutral' | 'success' | 'warning'>('neutral');
  const [isNativeApk, setIsNativeApk] = useState(false);
  const [apkVersionLabel, setApkVersionLabel] = useState<string>('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const bridge = getBhsNativeBridge();
      const bridgeCode =
        typeof bridge?.getAppVersionCode === 'function' ? bridge.getAppVersionCode() : null;
      const detectedCode = parseInstalledApkVersionCode(navigator.userAgent, bridgeCode);
      setIsNativeApk(detectedCode !== null);
      if (typeof bridge?.getAppVersionName === 'function') {
        const name = bridge.getAppVersionName();
        if (name) setApkVersionLabel(name);
      }
    });

    const onResult = (ev: Event) => {
      const custom = ev as CustomEvent<ManualUpdateCheckOutcome>;
      const detail = custom.detail;
      setChecking(false);
      if (!detail) return;
      switch (detail.status) {
        case 'up-to-date':
          setStatusTone('success');
          setStatusMessage(`সর্বশেষ ভার্সন (v${detail.version}) চালু আছে ✓`);
          break;
        case 'web-update-applying':
          setStatusTone('success');
          setStatusMessage('নতুন আপডেট পাওয়া গেছে — অটো-রিলোড হচ্ছে...');
          break;
        case 'web-update-ready':
          setStatusTone('warning');
          setStatusMessage(
            detail.deferredForUnsaved
              ? 'নতুন আপডেট প্রস্তুত — নম্বর সেভ করে উপরের ব্যানার থেকে আপডেট করুন।'
              : 'নতুন আপডেট প্রস্তুত — উপরের ব্যানার থেকে আপডেট করুন।',
          );
          break;
        case 'apk-update-ready':
          setStatusTone('warning');
          setStatusMessage(
            `নতুন Android APK v${detail.version}${detail.sizeLabel ? ` (${detail.sizeLabel})` : ''} প্রস্তুত!`,
          );
          break;
        case 'offline':
          setStatusTone('warning');
          setStatusMessage('ইন্টারনেট সংযোগ চালু করে পুনরায় চেষ্টা করুন।');
          break;
        default:
          setStatusTone('warning');
          setStatusMessage('আপডেট যাচাই করা যায়নি, পরে আবার চেষ্টা করুন।');
          break;
      }
    };

    window.addEventListener(UPDATE_CHECK_RESULT_EVENT, onResult);
    return () => {
      active = false;
      window.removeEventListener(UPDATE_CHECK_RESULT_EVENT, onResult);
    };
  }, []);

  const handleCheckUpdate = () => {
    if (checking) return;
    setChecking(true);
    setStatusTone('neutral');
    setStatusMessage('সার্ভার থেকে সর্বশেষ ভার্সন যাচাই হচ্ছে...');
    window.dispatchEvent(new CustomEvent(MANUAL_UPDATE_CHECK_EVENT));

    // Safety fallback timeout if watcher isn't mounted
    window.setTimeout(() => {
      setChecking((prev) => {
        if (prev) {
          setStatusTone('success');
          setStatusMessage(`BHS APP v${BHS_APP_WEB_VERSION} চালু আছে`);
        }
        return false;
      });
    }, 8000);
  };

  const handleNativeApkCheck = () => {
    const bridge = getBhsNativeBridge();
    if (typeof bridge?.startNativeApkUpdate === 'function') {
      bridge.startNativeApkUpdate();
    } else {
      window.location.href = `/downloads/bhs-app.apk?v=${BHS_APP_WEB_VERSION}`;
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-[24px] p-4 border border-slate-200/90 dark:border-slate-800 shadow-2xs space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-xs font-black text-slate-900 dark:text-white truncate">
              অ্যাপ ভার্সন ও অটো-আপডেট
            </h3>
            <p className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              BHS APP v{apkVersionLabel || BHS_APP_WEB_VERSION}
              {isNativeApk ? ' (Android APK)' : ' (Web App)'}
              {BHS_APP_BUILD_ID ? ` • #${BHS_APP_BUILD_ID.slice(-7)}` : ''}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 text-[9.5px] font-black shrink-0">
          <CheckCircle2 className="w-3 h-3" />
          <span>অটো চালু</span>
        </span>
      </div>

      {statusMessage && (
        <p
          className={`text-[11px] font-bold px-3 py-2 rounded-xl border ${
            statusTone === 'success'
              ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
              : statusTone === 'warning'
                ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300'
                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          {statusMessage}
        </p>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={checking}
          onClick={handleCheckUpdate}
          className="flex-1 py-2.5 px-3 rounded-2xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? 'যাচাই হচ্ছে...' : 'আপডেট চেক করুন'}</span>
        </button>

        {isNativeApk && (
          <button
            type="button"
            onClick={handleNativeApkCheck}
            className="py-2.5 px-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-black inline-flex items-center justify-center gap-1 cursor-pointer transition shrink-0"
            title="নেটিভ Android APK আপডেট যাচাই"
          >
            <Download className="w-3.5 h-3.5" />
            <span>APK চেক</span>
          </button>
        )}
      </div>
    </div>
  );
}

'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, Sparkles } from 'lucide-react';
import {
  ApkMetaManifest,
  AppVersionManifest,
  BHS_APP_BUILD_ID,
  BHS_APP_WEB_VERSION,
  MANUAL_UPDATE_CHECK_EVENT,
  ManualUpdateCheckOutcome,
  OTA_LAST_RELOADED_KEY,
  UPDATE_CHECK_RESULT_EVENT,
  clearClientAppCaches,
  getBhsNativeBridge,
  isNewerApkAvailable,
  parseInstalledApkVersionCode,
  shouldTriggerOtaReload,
  stripBom,
} from '@/lib/appUpdateUtils';

interface AppAutoUpdateWatcherProps {
  onResumeSync?: () => void;
  hasUnsavedChanges?: boolean;
}

/**
 * 3-Layer Auto-Update Watcher for BHS APP (Installed Android APK & PWA):
 * 1) Layer 1 (Instant Web/UI OTA): Polls `/app-version.json?t=...` on launch, resume, reconnect,
 *    and every 5 minutes. When a newly deployed `buildId` is detected, clears WebView & SW caches
 *    and auto-reloads silently (0-tap) unless the user has unsaved marks — in which case a safe
 *    amber banner protects their work.
 * 2) Layer 2 (Native Android APK Self-Updater): Inside `BHSApp/` APK WebViews, checks
 *    `/downloads/bhs-app-meta.json` and surfaces a 1-tap upgrade banner that triggers
 *    `window.BhsNativeBridge.startNativeApkUpdate()` (with SHA-256 verification) or direct APK fallback.
 * 3) Layer 3 (Cloud Data Resume Sync): Triggers `onResumeSync` when returning from background or
 *    reconnecting online so routines, notices, students & attendance stay live.
 */
export default function AppAutoUpdateWatcher({
  onResumeSync,
  hasUnsavedChanges = false,
}: AppAutoUpdateWatcherProps) {
  const [webUpdateReady, setWebUpdateReady] = useState(false);
  const [deferredForUnsaved, setDeferredForUnsaved] = useState(false);
  const [apkUpdateMeta, setApkUpdateMeta] = useState<ApkMetaManifest | null>(null);
  const [applying, setApplying] = useState(false);

  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const lastSyncAtRef = useRef<number>(0);
  const hasUnsavedRef = useRef<boolean>(hasUnsavedChanges);
  const pendingBuildIdRef = useRef<string>('');

  useEffect(() => {
    hasUnsavedRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    let refreshing = false;

    const emitManualResult = (detail: ManualUpdateCheckOutcome) => {
      try {
        window.dispatchEvent(new CustomEvent(UPDATE_CHECK_RESULT_EVENT, { detail }));
      } catch {
        // Ignore event dispatch errors
      }
    };

    const reloadWithCleanCacheOnce = async (remoteBuildId?: string) => {
      if (refreshing) return;
      refreshing = true;
      if (remoteBuildId) {
        try {
          sessionStorage.setItem(OTA_LAST_RELOADED_KEY, remoteBuildId);
        } catch {
          // Ignore storage quota errors
        }
      }
      await clearClientAppCaches();
      window.location.reload();
    };

    const activateWaitingWorker = (worker: ServiceWorker | null) => {
      if (!worker) return;
      waitingWorkerRef.current = worker;
      if (hasUnsavedRef.current) {
        setWebUpdateReady(true);
        setDeferredForUnsaved(true);
        return;
      }
      setWebUpdateReady(true);
      try {
        worker.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        // User can tap the banner button as fallback
      }
    };

    const checkServiceWorkerUpdate = async () => {
      if (!('serviceWorker' in navigator)) return;
      if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
        return;
      }
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg || !active) return;
        if (reg.waiting) {
          activateWaitingWorker(reg.waiting);
        }
        await reg.update().catch(() => {});
        if (reg.waiting && active) {
          activateWaitingWorker(reg.waiting);
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller &&
              active
            ) {
              activateWaitingWorker(installing);
            }
          });
        });
      } catch {
        // Ignore transient offline SW errors
      }
    };

    const checkWebBuildManifest = async (
      isManual: boolean,
    ): Promise<'none' | 'reloading' | 'banner'> => {
      const isLocal =
        window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      if (isLocal && !isManual) return 'none';
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'none';

      try {
        const res = await fetch(`/app-version.json?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok || !active) return 'none';
        const rawText = stripBom(await res.text());
        const remote = JSON.parse(rawText) as Partial<AppVersionManifest>;
        const remoteBuildId = String(remote.buildId || '').trim();
        if (!remoteBuildId) return 'none';

        let lastReloaded: string | null = null;
        try {
          lastReloaded = sessionStorage.getItem(OTA_LAST_RELOADED_KEY);
        } catch {
          lastReloaded = null;
        }

        const decision = shouldTriggerOtaReload({
          currentBuildId: BHS_APP_BUILD_ID,
          remoteBuildId,
          lastReloadedBuildId: lastReloaded,
          hasUnsavedChanges: hasUnsavedRef.current,
        });

        if (decision === 'auto-reload') {
          pendingBuildIdRef.current = remoteBuildId;
          if (isManual) {
            emitManualResult({ status: 'web-update-applying', buildId: remoteBuildId });
          }
          await reloadWithCleanCacheOnce(remoteBuildId);
          return 'reloading';
        }

        if (decision === 'banner-only') {
          pendingBuildIdRef.current = remoteBuildId;
          setWebUpdateReady(true);
          setDeferredForUnsaved(hasUnsavedRef.current);
          if (isManual) {
            emitManualResult({
              status: 'web-update-ready',
              buildId: remoteBuildId,
              deferredForUnsaved: hasUnsavedRef.current,
            });
          }
          return 'banner';
        }
      } catch {
        // Ignore transient network errors
      }
      return 'none';
    };

    const checkNativeApkManifest = async (): Promise<ApkMetaManifest | null> => {
      const bridge = getBhsNativeBridge();
      const bridgeCode =
        typeof bridge?.getAppVersionCode === 'function' ? bridge.getAppVersionCode() : null;
      const installedVersionCode = parseInstalledApkVersionCode(navigator.userAgent, bridgeCode);
      if (installedVersionCode === null) return null;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

      try {
        const res = await fetch(`/downloads/bhs-app-meta.json?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok || !active) return null;
        const rawText = stripBom(await res.text());
        const remoteMeta = JSON.parse(rawText) as ApkMetaManifest;
        if (isNewerApkAvailable({ installedVersionCode, remoteMeta })) {
          setApkUpdateMeta(remoteMeta);
          return remoteMeta;
        }
        setApkUpdateMeta(null);
      } catch {
        // Ignore offline or malformed response
      }
      return null;
    };

    const runFullUpdateCheck = async (isManual = false) => {
      if (!active) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (isManual) emitManualResult({ status: 'offline' });
        return;
      }

      try {
        await checkServiceWorkerUpdate();
        const webResult = await checkWebBuildManifest(isManual);
        if (webResult === 'reloading' || !active) return;

        const newerApk = await checkNativeApkManifest();
        if (!active) return;

        if (isManual) {
          if (newerApk) {
            emitManualResult({
              status: 'apk-update-ready',
              version: newerApk.version,
              versionCode: newerApk.versionCode,
              sizeLabel: newerApk.sizeLabel,
            });
          } else if (webResult === 'none') {
            emitManualResult({
              status: 'up-to-date',
              version: BHS_APP_WEB_VERSION,
              buildId: BHS_APP_BUILD_ID,
            });
          }
        }
      } catch {
        if (isManual) emitManualResult({ status: 'error' });
      }
    };

    const handleControllerChange = () => {
      if (!active) return;
      if (hasUnsavedRef.current) {
        setWebUpdateReady(true);
        setDeferredForUnsaved(true);
        return;
      }
      void reloadWithCleanCacheOnce();
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    }

    const startupTimer = window.setTimeout(() => {
      void runFullUpdateCheck(false);
    }, 1200);

    const handleResume = () => {
      if (!active) return;
      if (document.visibilityState === 'visible') {
        void runFullUpdateCheck(false);
        const now = Date.now();
        if (onResumeSync && now - lastSyncAtRef.current > 45_000) {
          lastSyncAtRef.current = now;
          onResumeSync();
        }
      }
    };

    const handleOnline = () => {
      if (!active) return;
      void runFullUpdateCheck(false);
      if (onResumeSync) {
        lastSyncAtRef.current = Date.now();
        onResumeSync();
      }
    };

    const handleManualCheckEvent = () => {
      void runFullUpdateCheck(true);
    };

    const intervalId = window.setInterval(() => {
      if (active && document.visibilityState === 'visible') {
        void runFullUpdateCheck(false);
      }
    }, 5 * 60 * 1000);

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleOnline);
    window.addEventListener(MANUAL_UPDATE_CHECK_EVENT, handleManualCheckEvent);

    return () => {
      active = false;
      window.clearTimeout(startupTimer);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener(MANUAL_UPDATE_CHECK_EVENT, handleManualCheckEvent);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
    };
  }, [onResumeSync]);

  if (!webUpdateReady && !apkUpdateMeta) return null;

  const handleApplyWebNow = async () => {
    setApplying(true);
    try {
      if (pendingBuildIdRef.current) {
        sessionStorage.setItem(OTA_LAST_RELOADED_KEY, pendingBuildIdRef.current);
      }
    } catch {
      // Ignore storage error
    }
    try {
      waitingWorkerRef.current?.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      // Ignore SW error
    }
    await clearClientAppCaches();
    window.setTimeout(() => window.location.reload(), 300);
  };

  const handleStartNativeApkUpdate = () => {
    const bridge = getBhsNativeBridge();
    if (typeof bridge?.startNativeApkUpdate === 'function') {
      bridge.startNativeApkUpdate();
      return;
    }
    const ver = encodeURIComponent(apkUpdateMeta?.version || BHS_APP_WEB_VERSION);
    window.location.href = `/downloads/bhs-app.apk?v=${ver}`;
  };

  return (
    <div className="shrink-0 z-30 flex flex-col">
      {webUpdateReady && (
        <div
          role="status"
          className="bg-amber-400 text-slate-950 px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] font-black shadow-md"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {deferredForUnsaved
                ? 'নতুন আপডেট প্রস্তুত — নম্বর সেভ করে আপডেট করুন'
                : 'BHS APP-এর নতুন আপডেট পাওয়া গেছে!'}
            </span>
          </div>
          <button
            type="button"
            disabled={applying}
            onClick={() => void handleApplyWebNow()}
            className="px-2.5 py-1 rounded-lg bg-slate-950 text-white text-[10.5px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${applying ? 'animate-spin' : ''}`} />
            <span>{applying ? 'আপডেট হচ্ছে...' : 'আপডেট করুন'}</span>
          </button>
        </div>
      )}

      {apkUpdateMeta && (
        <div
          role="status"
          className="bg-emerald-950 text-emerald-50 border-b border-emerald-700/70 px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] font-black shadow-md"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Download className="w-3.5 h-3.5 text-[#F4B400] shrink-0" />
            <span className="truncate">
              নতুন অ্যাপ ভার্সন v{apkUpdateMeta.version}
              {apkUpdateMeta.sizeLabel ? ` (${apkUpdateMeta.sizeLabel})` : ''} প্রস্তুত!
            </span>
          </div>
          <button
            type="button"
            onClick={handleStartNativeApkUpdate}
            className="px-2.5 py-1 rounded-lg bg-[#F4B400] hover:bg-amber-300 text-slate-950 text-[10.5px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer transition"
          >
            <Download className="w-3 h-3" />
            <span>১-ট্যাপে আপডেট</span>
          </button>
        </div>
      )}
    </div>
  );
}

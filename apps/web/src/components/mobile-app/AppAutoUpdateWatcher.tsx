'use client';

import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';

interface AppAutoUpdateWatcherProps {
  onResumeSync?: () => void;
}

/**
 * Keeps installed BHS APP (PWA & Live-First APK) automatically updated:
 * - Checks for new Service Worker / web bundle whenever the app opens, resumes from background,
 *   reconnects online, or every 10 minutes.
 * - Automatically activates waiting Service Workers (`SKIP_WAITING`) and refreshes seamlessly
 *   so newly deployed features & version updates appear inside already-installed apps.
 * - Also triggers live cloud data refresh on app resume so routines, notices & attendance stay fresh.
 */
export default function AppAutoUpdateWatcher({ onResumeSync }: AppAutoUpdateWatcherProps) {
  const [updateReady, setUpdateReady] = useState(false);
  const [applying, setApplying] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const lastSyncAtRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    let refreshing = false;

    const triggerReloadOnce = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };

    const activateWaiting = (worker: ServiceWorker | null) => {
      if (!worker) return;
      waitingWorkerRef.current = worker;
      setUpdateReady(true);
      try {
        worker.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        // Fallback: user can tap the update button
      }
    };

    const checkForAppUpdate = async () => {
      if (!('serviceWorker' in navigator)) return;
      if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
        return;
      }
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg || !active) return;
        if (reg.waiting) {
          activateWaiting(reg.waiting);
        }
        await reg.update().catch(() => {});
        if (reg.waiting && active) {
          activateWaiting(reg.waiting);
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
              activateWaiting(installing);
            }
          });
        });
      } catch {
        // Ignore transient offline SW check errors
      }
    };

    const handleControllerChange = () => {
      if (active) triggerReloadOnce();
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      void checkForAppUpdate();
    }

    const handleResume = () => {
      if (!active) return;
      if (document.visibilityState === 'visible') {
        void checkForAppUpdate();
        const now = Date.now();
        if (onResumeSync && now - lastSyncAtRef.current > 45_000) {
          lastSyncAtRef.current = now;
          onResumeSync();
        }
      }
    };

    const handleOnline = () => {
      if (!active) return;
      void checkForAppUpdate();
      if (onResumeSync) {
        lastSyncAtRef.current = Date.now();
        onResumeSync();
      }
    };

    const intervalId = window.setInterval(() => {
      if (active && document.visibilityState === 'visible') {
        void checkForAppUpdate();
      }
    }, 10 * 60 * 1000);

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleOnline);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleOnline);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
    };
  }, [onResumeSync]);

  if (!updateReady) return null;

  const handleApplyNow = () => {
    setApplying(true);
    try {
      waitingWorkerRef.current?.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      // Ignore
    }
    window.setTimeout(() => window.location.reload(), 450);
  };

  return (
    <div
      role="status"
      className="bg-amber-400 text-slate-950 px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] font-black shadow-md shrink-0 z-30"
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <Sparkles className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">BHS APP-এর নতুন আপডেট পাওয়া গেছে!</span>
      </div>
      <button
        type="button"
        disabled={applying}
        onClick={handleApplyNow}
        className="px-2.5 py-1 rounded-lg bg-slate-950 text-white text-[10.5px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-60"
      >
        <RefreshCw className={`w-3 h-3 ${applying ? 'animate-spin' : ''}`} />
        <span>{applying ? 'আপডেট হচ্ছে...' : 'আপডেট করুন'}</span>
      </button>
    </div>
  );
}

'use client';

import React, { useEffect, useState } from 'react';
import { Download, Share, Smartphone, X, PlusSquare, CheckCircle2 } from 'lucide-react';
import {
  BHS_APP_APK_URL,
  BHS_APP_VERSION_LABEL,
  isIosSafari,
  isStandalonePwa,
  shouldShowPwaInstallPrompt,
} from '@/lib/pwaInstallUtils';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function PwaInstallBanner({ compact = false }: { compact?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [iosDevice, setIosDevice] = useState(false);
  const [installedJustNow, setInstalledJustNow] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const okToShow = shouldShowPwaInstallPrompt({
      isStandalone: isStandalonePwa(),
      userAgent: navigator.userAgent || '',
    });
    if (!okToShow) return;

    setIosDevice(isIosSafari(navigator.userAgent || ''));
    setVisible(true);

    const w = window as unknown as { __deferredPwaPrompt?: BeforeInstallPromptEvent };
    if (w.__deferredPwaPrompt) {
      setDeferredPrompt(w.__deferredPwaPrompt);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      const evt = e as BeforeInstallPromptEvent;
      w.__deferredPwaPrompt = evt;
      setDeferredPrompt(evt);
      setVisible(true);
    };

    const onInstalled = () => {
      setInstalledJustNow(true);
      setDeferredPrompt(null);
      w.__deferredPwaPrompt = undefined;
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!visible) return null;

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstalledJustNow(true);
      }
      setDeferredPrompt(null);
      return;
    }
    if (iosDevice) {
      setShowIosGuide(true);
      return;
    }
    setShowIosGuide(true);
  };

  if (installedJustNow) {
    return (
      <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#0B5D3B] flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>BHS APP হোম স্ক্রিনে সফলভাবে ইনস্টল হয়েছে!</span>
      </div>
    );
  }

  return (
    <>
      <div
        className={`rounded-2xl bg-gradient-to-r from-emerald-50 to-teal-50/70 border border-emerald-200/90 ${
          compact ? 'p-2.5' : 'p-3.5'
        } space-y-2`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Smartphone className="w-4 h-4 text-[#F4B400]" />
            </div>
            <div className="min-w-0">
              <p className="text-[11.5px] font-black text-slate-900 truncate">
                BHS APP ফোনে ইনস্টল করুন ({BHS_APP_VERSION_LABEL})
              </p>
              <p className="text-[10px] font-semibold text-slate-600 truncate">
                রোল কল, নম্বর এন্ট্রি ও নোটিশের জন্য দ্রুত অ্যাপ অভিজ্ঞতা
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleInstallClick}
            className="min-h-[40px] px-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#064E3B] text-white text-[11px] font-black flex items-center justify-center gap-1.5 transition cursor-pointer shadow-2xs"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#F4B400]" />
            <span>{deferredPrompt ? '১-ট্যাপ ইনস্টল' : 'হোম স্ক্রিনে নিন'}</span>
          </button>

          {!iosDevice ? (
            <a
              href={BHS_APP_APK_URL}
              download="bhs-app.apk"
              className="min-h-[40px] px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black flex items-center justify-center gap-1.5 transition shadow-2xs"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>APK ডাউনলোড</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setShowIosGuide(true)}
              className="min-h-[40px] px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Share className="w-3.5 h-3.5 text-[#F4B400]" />
              <span>iPhone গাইড</span>
            </button>
          )}
        </div>
      </div>

      {showIosGuide && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-3"
          onClick={() => setShowIosGuide(false)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-3xl p-5 space-y-4 shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">
                ফোনের হোম স্ক্রিনে BHS APP ইনস্টল করুন
              </h3>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {iosDevice ? (
              <ol className="space-y-2.5 text-xs font-semibold text-slate-700">
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#0B5D3B] font-black flex items-center justify-center shrink-0">১</span>
                  <span>Safari ব্রাউজারের নিচে <strong>Share</strong> (<Share className="w-3.5 h-3.5 inline text-[#0B5D3B]" />) আইকনে ট্যাপ করুন।</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#0B5D3B] font-black flex items-center justify-center shrink-0">২</span>
                  <span>নিচে স্ক্রল করে <strong>&ldquo;Add to Home Screen&rdquo;</strong> (<PlusSquare className="w-3.5 h-3.5 inline text-[#0B5D3B]" />) নির্বাচন করুন।</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#0B5D3B] font-black flex items-center justify-center shrink-0">৩</span>
                  <span>উপরে ডান পাশে <strong>&ldquo;Add&rdquo;</strong> চাপলেই BHS APP আইকন চলে আসবে!</span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs font-semibold text-slate-700">
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#0B5D3B] font-black flex items-center justify-center shrink-0">১</span>
                  <span>Chrome ব্রাউজারের উপরে ডানপাশে <strong>⋮ (মেনু)</strong> আইকনে ট্যাপ করুন।</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#0B5D3B] font-black flex items-center justify-center shrink-0">২</span>
                  <span><strong>&ldquo;Install app&rdquo;</strong> অথবা <strong>&ldquo;Add to Home screen&rdquo;</strong> নির্বাচন করুন।</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#0B5D3B] font-black flex items-center justify-center shrink-0">৩</span>
                  <span>অথবা সরাসরি নিচের <strong>APK ডাউনলোড</strong> বাটন থেকে Android অ্যাপটি ইনস্টল করুন।</span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowIosGuide(false)}
              className="w-full py-2.5 rounded-xl bg-[#0B5D3B] text-white text-xs font-black cursor-pointer"
            >
              বুঝেছি
            </button>
          </div>
        </div>
      )}
    </>
  );
}

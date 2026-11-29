'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Smartphone,
  Download,
  QrCode,
  CheckCircle2,
  ExternalLink,
  Copy,
  Check,
  Info,
  X,
} from 'lucide-react';
import { MobileAppConfig, DEFAULT_MOBILE_APP_CONFIG } from '@/services/landingPageService';
import { SchoolSettings } from '@/services/settingsService';
import QRCodeLib from 'qrcode';

interface PublicMobileAppSectionProps {
  appConfig?: MobileAppConfig | null;
  settings?: SchoolSettings | null;
}

const COMPACT_HIGHLIGHTS = [
  'ডিজিটাল হাজিরা',
  'ফলাফল ও মার্কশিট',
  'অনলাইন ফি ও রসিদ',
  'নোটিশ ও ক্লাস রুটিন',
];

export default function PublicMobileAppSection({
  appConfig,
  settings,
}: PublicMobileAppSectionProps) {
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [generatedQr, setGeneratedQr] = useState<string>('');
  const [qrMode, setQrMode] = useState<'webapp' | 'apk'>('webapp');

  const cfg = appConfig || DEFAULT_MOBILE_APP_CONFIG;
  const schoolName = settings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়';
  const rawApkUrl = cfg.apkDownloadUrl || '/downloads/bhs-app.apk';
  const apkUrl =
    rawApkUrl === '/downloads/school-app.apk' || rawApkUrl === '/downloads/baraitoli-school.apk'
      ? '/downloads/bhs-app.apk'
      : rawApkUrl;
  const cleanEyebrow = (cfg.eyebrow || 'অফিশিয়াল মোবাইল অ্যাপ')
    .replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\s]+/u, '')
    .trim();

  const getScannableBaseOrigin = () => {
    if (typeof window === 'undefined') return '';
    try {
      const savedLanUrl = localStorage.getItem('sms_lan_server_url')?.trim();
      if (savedLanUrl) return savedLanUrl.replace(/\/$/, '');
    } catch {}
    return window.location.origin;
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const origin = getScannableBaseOrigin();
    const targetPath = qrMode === 'webapp' ? '/mobile-app' : apkUrl;
    QRCodeLib.toDataURL(origin + targetPath, {
      width: 180,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => setGeneratedQr(url))
      .catch(() => {});
  }, [apkUrl, qrMode]);

  useEffect(() => {
    if (!showInstallModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowInstallModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showInstallModal]);

  if (cfg.enabled === false) {
    return null;
  }

  const handleCopyLink = () => {
    if (typeof window === 'undefined') return;
    const origin = getScannableBaseOrigin();
    const targetPath = qrMode === 'webapp' ? '/mobile-app' : apkUrl;
    navigator.clipboard?.writeText(origin + targetPath).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    });
  };

  return (
    <section
      id="mobile-app"
      className="py-10 sm:py-12 bg-[#F8FAFC] dark:bg-slate-950 border-t border-slate-200/80 dark:border-slate-800 transition-colors"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-sm p-6 sm:p-8">
          {/* Subtle top emerald-gold hairline */}
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#0B5D3B] via-emerald-500 to-[#F4B400]" />

          <div className="flex flex-col lg:flex-row items-center justify-between gap-6 lg:gap-8">
            {/* Left: Compact Info + Feature Chips + Actions */}
            <div className="flex-1 min-w-0 space-y-4 text-center lg:text-left">
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-extrabold">
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  <span>{cleanEyebrow || 'অফিশিয়াল মোবাইল অ্যাপ'}</span>
                </span>
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {cfg.version || 'v1.2.0'} • {cfg.fileSize || '18.4 MB'}
                </span>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-xl sm:text-2xl lg:text-[26px] font-black text-slate-900 dark:text-white tracking-tight leading-snug">
                  {cfg.title || `${schoolName}-এর অফিশিয়াল মোবাইল অ্যাপ`}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl mx-auto lg:mx-0">
                  {cfg.subtitle ||
                    'শিক্ষার্থী, অভিভাবক ও শিক্ষকদের জন্য হাজিরা, পরীক্ষার ফলাফল, ফি ও নোটিশ — সবকিছু এক অ্যাপে।'}
                </p>
              </div>

              {/* Compact Inline Feature Strip */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-4 gap-y-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                {COMPACT_HIGHLIGHTS.map((item) => (
                  <span key={item} className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
                    <span>{item}</span>
                  </span>
                ))}
              </div>

              {/* Primary Compact Action Controls */}
              <div className="pt-1 flex flex-wrap items-center justify-center lg:justify-start gap-2.5">
                <a
                  href={apkUrl}
                  download="bhs-app.apk"
                  onClick={() => setShowInstallModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs sm:text-sm font-extrabold shadow-sm shadow-emerald-900/15 transition active:scale-[0.98]"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>BHS APP ডাউনলোড (APK)</span>
                </a>

                <Link
                  href="/mobile-app"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-[0.98]"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>ওয়েব অ্যাপ চালু করুন</span>
                </Link>

                <button
                  type="button"
                  onClick={() => setShowInstallModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#0B5D3B] dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>ইনস্টল নিয়ম</span>
                </button>
              </div>
            </div>

            {/* Right: Compact Scannable QR Widget */}
            <div className="shrink-0 flex flex-col items-center gap-2 p-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-slate-800/70 border border-slate-200/90 dark:border-slate-700">
              <div className="p-1.5 bg-white rounded-xl border border-slate-200 shadow-2xs">
                {generatedQr ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={generatedQr}
                    alt="School Mobile App QR Code"
                    className="w-24 h-24 rounded-md object-contain"
                  />
                ) : (
                  <div className="w-24 h-24 flex items-center justify-center bg-slate-100 rounded-md text-slate-400">
                    <QrCode className="w-9 h-9" />
                  </div>
                )}
              </div>

              <div className="inline-flex rounded-lg bg-white dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-700 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setQrMode('webapp')}
                  className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                    qrMode === 'webapp'
                      ? 'bg-[#0B5D3B] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  ওয়েব অ্যাপ
                </button>
                <button
                  type="button"
                  onClick={() => setQrMode('apk')}
                  className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                    qrMode === 'apk'
                      ? 'bg-[#0B5D3B] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  APK
                </button>
              </div>

              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#0B5D3B] dark:text-emerald-400 hover:underline cursor-pointer"
              >
                {copiedLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedLink ? 'লিংক কপি হয়েছে' : 'লিংক কপি করুন'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Compact Installation Guide Modal */}
      {showInstallModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setShowInstallModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-5 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowInstallModal(false)}
              aria-label="বন্ধ করুন"
              className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 pr-6">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Download className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  মোবাইল অ্যাপ ইনস্টলের নিয়ম
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Android APK অথবা সরাসরি ওয়েব অ্যাপ
                </p>
              </div>
            </div>

            <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="w-5 h-5 rounded-full bg-[#0B5D3B] text-white font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  ১
                </span>
                <p>
                  ডাউনলোড শেষে ফোনের <strong>Downloads</strong> ফোল্ডার থেকে{' '}
                  <strong>bhs-app.apk</strong> ফাইলটি খুলুন।
                </p>
              </div>
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="w-5 h-5 rounded-full bg-[#0B5D3B] text-white font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  ২
                </span>
                <p>
                  প্রয়োজনে <strong>Allow from this source</strong> চালু করে <strong>Install</strong>{' '}
                  বাটনে ট্যাপ করুন।
                </p>
              </div>
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                <span className="w-5 h-5 rounded-full bg-[#0B5D3B] text-white font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                  ৩
                </span>
                <p>
                  অথবা ইনস্টল ছাড়াই Android ও iPhone থেকে সরাসরি <strong>ওয়েব অ্যাপ</strong> ব্যবহার
                  করুন।
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Link
                href="/mobile-app"
                onClick={() => setShowInstallModal(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition"
              >
                ওয়েব অ্যাপ খুলুন
              </Link>
              <a
                href={apkUrl}
                download="bhs-app.apk"
                className="px-3.5 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white font-bold text-xs transition"
              >
                APK ডাউনলোড
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

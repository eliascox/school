'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Globe,
  Loader2,
  Monitor,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import {
  APP_BRANDING_UPDATED_EVENT,
  computeLogoFingerprint,
  getAppBrandingConfig,
  parseDataUrlImage,
  renderLogoToSquareIconDataUrls,
  saveAppBrandingConfig,
  wrapPngBytesAsIco,
  type AppBrandingIconConfig,
  type IconBackgroundStyle,
  type IconShapeStyle,
} from '@/lib/appBrandingIconUtils';
import { showToast } from '@/components/ui/ToastProvider';
import { SettingsCard } from './settingsShared';

interface AppIconAndFaviconCardProps {
  schoolLogo: string;
  schoolName: string;
}

export function AppIconAndFaviconCard({
  schoolLogo,
  schoolName,
}: AppIconAndFaviconCardProps) {
  const [cfg, setCfg] = useState<AppBrandingIconConfig>(() => getAppBrandingConfig());
  const [previewFavicon, setPreviewFavicon] = useState<string>(
    () => getAppBrandingConfig().favicon64Png || schoolLogo || '/logo.png'
  );
  const [previewAppIcon, setPreviewAppIcon] = useState<string>(
    () => getAppBrandingConfig().icon192Png || schoolLogo || '/logo.png'
  );
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    const syncLocal = () => {
      const latest = getAppBrandingConfig();
      setCfg(latest);
      if (latest.favicon64Png) setPreviewFavicon(latest.favicon64Png);
      if (latest.icon192Png) setPreviewAppIcon(latest.icon192Png);
    };
    window.addEventListener(APP_BRANDING_UPDATED_EVENT, syncLocal);
    return () => window.removeEventListener(APP_BRANDING_UPDATED_EVENT, syncLocal);
  }, []);

  // Re-render live preview whenever logo or style controls change
  useEffect(() => {
    let active = true;
    const src = (schoolLogo || '').trim();
    if (!src) {
      setPreviewFavicon('/logo.png');
      setPreviewAppIcon('/logo.png');
      return;
    }
    renderLogoToSquareIconDataUrls(src, cfg)
      .then((res) => {
        if (!active) return;
        setPreviewFavicon(res.favicon64Png);
        setPreviewAppIcon(res.icon192Png);
      })
      .catch(() => {
        if (!active) return;
        setPreviewFavicon(src);
        setPreviewAppIcon(src);
      });
    return () => {
      active = false;
    };
  }, [schoolLogo, cfg.backgroundStyle, cfg.shape, cfg.paddingPct]);

  const handleApplyAndSync = async () => {
    const src = (schoolLogo || '').trim();
    if (!src) {
      showToast(
        'অনুগ্রহ করে আগে উপরের কার্ড থেকে প্রতিষ্ঠানের লোগো আপলোড করুন।',
        'warning'
      );
      return;
    }

    setIsApplying(true);
    try {
      const rendered = await renderLogoToSquareIconDataUrls(src, cfg);
      const hash = computeLogoFingerprint(src, cfg);
      const saved = saveAppBrandingConfig(
        {
          ...cfg,
          ...rendered,
          sourceLogoHash: hash,
        },
        { syncCloud: true }
      );
      setCfg(saved);
      setPreviewFavicon(rendered.favicon64Png);
      setPreviewAppIcon(rendered.icon192Png);
      showToast(
        'স্কুল লোগোটি অ্যাপ আইকন ও ফেভিকন হিসেবে সেট এবং ক্লাউডে সিঙ্ক হয়েছে!',
        'success'
      );
    } catch (err: any) {
      showToast(
        err?.message || 'অ্যাপ আইকন ও ফেভিকন তৈরি করা যায়নি।',
        'error'
      );
    } finally {
      setIsApplying(false);
    }
  };

  const handleDownloadPng = async (
    target: 'icon192Png' | 'icon512Png' | 'apple180Png',
    fileName: string
  ) => {
    const src = (schoolLogo || '').trim();
    if (!src) {
      showToast('ডাউনলোড করার আগে স্কুল লোগো আপলোড করুন।', 'warning');
      return;
    }
    try {
      const rendered = await renderLogoToSquareIconDataUrls(src, cfg);
      const a = document.createElement('a');
      a.href = rendered[target];
      a.download = fileName;
      a.click();
    } catch {
      showToast('আইকন ডাউনলোড করা যায়নি।', 'error');
    }
  };

  const handleDownloadFaviconIco = async () => {
    const src = (schoolLogo || '').trim();
    if (!src) {
      showToast('ডাউনলোড করার আগে স্কুল লোগো আপলোড করুন।', 'warning');
      return;
    }
    try {
      const rendered = await renderLogoToSquareIconDataUrls(src, cfg);
      const parsed = parseDataUrlImage(rendered.favicon64Png);
      if (!parsed) throw new Error('Invalid PNG');
      const icoBytes = wrapPngBytesAsIco(parsed.buffer, 64, 64);
      const blob = new Blob([icoBytes.buffer as ArrayBuffer], {
        type: 'image/x-icon',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'favicon.ico';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showToast('favicon.ico ফাইল ডাউনলোড হয়েছে!', 'success');
    } catch {
      showToast('favicon.ico তৈরি করা যায়নি।', 'error');
    }
  };

  const cleanSchoolTitle = (schoolName || '').trim() || 'বরইতলী উচ্চ বিদ্যালয়';

  return (
    <SettingsCard
      id="section-app-icon"
      title="অ্যাপ আইকন ও ফেভিকন (App Icon & Favicon)"
      subtitle="আপলোডকৃত স্কুল লোগোটিকে স্বয়ংক্রিয়ভাবে ব্রাউজার ট্যাব ফেভিকন, মোবাইল অ্যাপ ও পিসি অ্যাপ আইকন হিসেবে ব্যবহার করুন"
      icon={<Smartphone className="w-4.5 h-4.5" />}
      iconBg="bg-emerald-50 dark:bg-emerald-950/60"
      iconColor="text-[#0B5D3B] dark:text-emerald-400"
    >
      <div className="space-y-4">
        {/* Enable Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
            <div>
              <div className="text-xs font-black text-slate-900 dark:text-white">
                ফেভিকন হিসেবে স্কুল লোগো
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                ব্রাউজার ট্যাব ও বুকমার্কে স্কুল লোগো দেখাবে
              </div>
            </div>
            <input
              type="checkbox"
              checked={cfg.useLogoAsFavicon}
              onChange={(e) =>
                setCfg((p) => ({ ...p, useLogoAsFavicon: e.target.checked }))
              }
              className="w-4 h-4 accent-[#0B5D3B]"
            />
          </label>

          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
            <div>
              <div className="text-xs font-black text-slate-900 dark:text-white">
                অ্যাপ আইকন হিসেবে স্কুল লোগো
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                মোবাইল হোমস্ক্রিন (PWA/iOS/Android) ও ওয়েব অ্যাপে দেখাবে
              </div>
            </div>
            <input
              type="checkbox"
              checked={cfg.useLogoAsAppIcon}
              onChange={(e) =>
                setCfg((p) => ({ ...p, useLogoAsAppIcon: e.target.checked }))
              }
              className="w-4 h-4 accent-[#0B5D3B]"
            />
          </label>
        </div>

        {/* Customization Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div>
            <label htmlFor="df-efc22d-1" className="block text-[11px] font-black text-slate-600 dark:text-slate-300 mb-1.5">
              আইকন ব্যাকগ্রাউন্ড
            </label>
            <select id="df-efc22d-1"
              value={cfg.backgroundStyle}
              onChange={(e) =>
                setCfg((p) => ({
                  ...p,
                  backgroundStyle: e.target.value as IconBackgroundStyle,
                }))
              }
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
            >
              <option value="white">সাদা ব্যাজ (#FFFFFF) ★</option>
              <option value="school_green">স্কুল গ্রিন (#0B5D3B)</option>
              <option value="dark_navy">গাঢ় নেভি (#0F172A)</option>
              <option value="transparent">স্বচ্ছ / ট্রান্সপারেন্ট</option>
            </select>
          </div>

          <div>
            <label htmlFor="df-efc22d-2" className="block text-[11px] font-black text-slate-600 dark:text-slate-300 mb-1.5">
              আইকনের আকৃতি
            </label>
            <select id="df-efc22d-2"
              value={cfg.shape}
              onChange={(e) =>
                setCfg((p) => ({
                  ...p,
                  shape: e.target.value as IconShapeStyle,
                }))
              }
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
            >
              <option value="rounded">রাউন্ডেড অ্যাপ স্টাইল</option>
              <option value="circle">বৃত্তাকার (Circle)</option>
              <option value="square">পূর্ণ বর্গাকার (Square)</option>
            </select>
          </div>

          <div>
            <label htmlFor="df-efc22d-3" className="block text-[11px] font-black text-slate-600 dark:text-slate-300 mb-1.5">
              চারপাশের মার্জিন: {cfg.paddingPct}%
            </label>
            <input id="df-efc22d-3"
              type="range"
              min={0}
              max={24}
              step={2}
              value={cfg.paddingPct}
              onChange={(e) =>
                setCfg((p) => ({ ...p, paddingPct: Number(e.target.value) }))
              }
              className="w-full h-2 mt-2.5 bg-slate-200 dark:bg-slate-800 rounded-lg accent-[#0B5D3B] cursor-pointer"
            />
          </div>

          <div>
            <label htmlFor="df-efc22d-4" className="block text-[11px] font-black text-slate-600 dark:text-slate-300 mb-1.5">
              মোবাইল অ্যাপ নাম
            </label>
            <input id="df-efc22d-4"
              type="text"
              value={cfg.appShortName}
              onChange={(e) =>
                setCfg((p) => ({ ...p, appShortName: e.target.value }))
              }
              placeholder="BHS APP"
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
            />
          </div>
        </div>

        {/* 3-Surface Live Preview Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* 1. Browser Tab Favicon Preview */}
          <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-[11px] font-black text-slate-500 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" /> ১. ব্রাউজার ট্যাব (Favicon)
            </div>
            <div className="px-3 py-2 rounded-t-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2 shadow-2xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={cfg.useLogoAsFavicon ? previewFavicon : '/logo.png'}
                alt="Favicon Preview"
                className="w-4 h-4 object-contain shrink-0"
              />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                {cleanSchoolTitle}
              </span>
              <span className="ml-auto text-[10px] text-slate-400">×</span>
            </div>
          </div>

          {/* 2. Mobile Home Screen App Icon Preview */}
          <div className="p-3.5 rounded-xl bg-gradient-to-br from-emerald-900 to-slate-900 text-white border border-slate-800 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-black text-emerald-300 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5" /> ২. মোবাইল অ্যাপ আইকন
              </div>
              <p className="text-[10.5px] text-slate-300 mt-1">
                হোমস্ক্রিনে ইনস্টল করলে এই আইকন ও নাম দেখাবে
              </p>
            </div>
            <div className="flex flex-col items-center shrink-0">
              <div className="w-14 h-14 rounded-2xl overflow-hidden shadow-lg flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cfg.useLogoAsAppIcon ? previewAppIcon : '/logo.png'}
                  alt="Mobile App Icon Preview"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-[10px] font-bold text-white mt-1 max-w-[76px] truncate">
                {cfg.appShortName || 'BHS APP'}
              </span>
            </div>
          </div>

          {/* 3. Desktop App / Taskbar Icon Preview */}
          <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-black text-slate-500 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5" /> ৩. পিসি টাস্কবার ও শর্টকাট
              </div>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1">
                ডেস্কটপ অ্যাপ ও `.ico` ফাইলের প্রিভিউ
              </p>
            </div>
            <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1.5 shadow-xs flex items-center justify-center shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={cfg.useLogoAsAppIcon ? previewAppIcon : '/logo.png'}
                alt="Desktop Icon Preview"
                className="w-full h-full object-contain"
              />
            </div>
          </div>
        </div>

        {/* Apply & Download Icon Pack Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadFaviconIco()}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0B5D3B]" /> favicon.ico
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPng('icon192Png', 'icon-192x192.png')}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-indigo-600" /> 192×192 PNG
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPng('icon512Png', 'icon-512x512.png')}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-indigo-600" /> 512×512 PNG
            </button>
          </div>

          <button
            type="button"
            disabled={isApplying}
            onClick={() => void handleApplyAndSync()}
            className="px-4 py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] disabled:opacity-60 text-white text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer transition"
          >
            {isApplying ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : cfg.sourceLogoHash ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>অ্যাপ আইকন ও ফেভিকন সেট করুন</span>
          </button>
        </div>
      </div>
    </SettingsCard>
  );
}

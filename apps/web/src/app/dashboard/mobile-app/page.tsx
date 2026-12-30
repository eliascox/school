'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Smartphone, Download, QrCode, RefreshCw, ExternalLink,
  CheckCircle2, Users, Bell, CalendarCheck2, ShieldCheck,
  Copy, Check, Wifi, Globe, Sparkles, ArrowRight
} from 'lucide-react';
import { studentService } from '@/services/studentService';
import { noticeService } from '@/services/noticeService';
import { teacherRBACService } from '@/services/teacherRBACService';
import { BHS_APP_APK_URL, BHS_APP_VERSION_LABEL } from '@/lib/pwaInstallUtils';
import QRCodeLib from 'qrcode';

const toBnDigit = (num: number | string) => {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/[0-9]/g, (d) => bn[parseInt(d, 10)]);
};

export default function DashboardMobileAppHub() {
  const [studentCount, setStudentCount] = useState(0);
  const [teacherCount, setTeacherCount] = useState(0);
  const [noticeCount, setNoticeCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState(false);

  // Smart Host / URL for QR Code so scanning from a phone on Wi-Fi works cleanly
  const [baseOrigin, setBaseOrigin] = useState('');
  const [qrTarget, setQrTarget] = useState<'app' | 'teacher' | 'apk'>('app');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [apkMeta, setApkMeta] = useState<{ version?: string; sizeLabel?: string; updatedAt?: string } | null>(null);

  const loadStats = () => {
    setStudentCount(studentService.getAllStudents().length);
    setTeacherCount(teacherRBACService.getTeachers().length);
    setNoticeCount(noticeService.getNotices().length);
  };

  useEffect(() => {
    loadStats();
    if (typeof window !== 'undefined') {
      const savedLanUrl = localStorage.getItem('sms_lan_server_url')?.trim();
      setBaseOrigin(savedLanUrl || window.location.origin);

      const w = window as any;
      if (w.__deferredPwaPrompt) setDeferredPrompt(w.__deferredPwaPrompt);
      const onPrompt = (e: Event) => {
        e.preventDefault();
        w.__deferredPwaPrompt = e;
        setDeferredPrompt(e);
      };
      window.addEventListener('beforeinstallprompt', onPrompt);
      fetch('/downloads/bhs-app-meta.json', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((meta) => {
          if (meta && typeof meta === 'object') setApkMeta(meta);
        })
        .catch(() => {});
      return () => window.removeEventListener('beforeinstallprompt', onPrompt);
    }
  }, []);

  const normalizedOrigin = baseOrigin.trim().replace(/\/$/, '') || (typeof window !== 'undefined' ? window.location.origin : '');
  const liveVersionLabel = apkMeta?.version ? `v${apkMeta.version}` : BHS_APP_VERSION_LABEL;
  const apkHref = `${BHS_APP_APK_URL}`;
  const targetUrl =
    qrTarget === 'app'
      ? `${normalizedOrigin}/mobile-app/`
      : qrTarget === 'teacher'
      ? `${normalizedOrigin}/dashboard/teacher-portal/`
      : `${normalizedOrigin}${apkHref}`;

  useEffect(() => {
    if (!targetUrl || typeof window === 'undefined') return;
    let active = true;
    QRCodeLib.toDataURL(targetUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' }
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [targetUrl]);

  const handleSyncCloud = async () => {
    setSyncing(true);
    setSyncSuccess(false);
    try {
      const { firebaseSyncService } = await import('@/services/firebaseSyncService');
      await firebaseSyncService.uploadAllToCloud();
      await firebaseSyncService.pullAllFromCloud(undefined, { force: true, reason: 'mobile-qr-manual-sync' });
      loadStats();
      setSyncSuccess(true);
      setTimeout(() => setSyncSuccess(false), 3500);
    } catch {
    } finally {
      setSyncing(false);
    }
  };

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleInstallPwa = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
    } else {
      window.open('/mobile-app', '_blank');
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Hero Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 text-white p-6 sm:p-8 shadow-xl border border-emerald-700/40 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>BHS APP — অফিশিয়াল মোবাইল অ্যাপ ও PWA কন্ট্রোল হাব ({liveVersionLabel}{apkMeta?.sizeLabel ? ` • ${apkMeta.sizeLabel}` : ''})</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            শিক্ষার্থী, অভিভাবক ও শিক্ষক মোবাইল অ্যাপ পোর্টাল
          </h1>
          <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
            অ্যান্ড্রয়েড APK ডাউনলোড, ওয়ান-ক্লিক Web App (PWA) ইনস্টলেশন এবং ক্লাউড ডাটাবেজের সাথে রিয়েল-টাইম হাজিরা, ফলাফল, বেতন ও নোটিশ সিঙ্ক্রোনাইজেশন এখান থেকে নিয়ন্ত্রণ করুন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Link
            href="/mobile-app"
            target="_blank"
            className="px-4 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs sm:text-sm flex items-center gap-2 shadow-lg transition"
          >
            <Smartphone className="w-4 h-4" />
            <span>মোবাইল অ্যাপ ওপেন করুন</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>

          <Link
            href="/dashboard/teacher-portal"
            className="px-4 py-3 rounded-2xl bg-white/15 hover:bg-white/25 dark:hover:bg-slate-800 text-white border border-white/20 font-bold text-xs sm:text-sm flex items-center gap-2 transition"
          >
            <ShieldCheck className="w-4 h-4 text-amber-300" />
            <span>শিক্ষক মোবাইল পোর্টাল</span>
          </Link>

          <Link
            href="/dashboard/settings?tab=appearance#section-app-icon"
            className="px-4 py-3 rounded-2xl bg-white/15 hover:bg-white/25 dark:hover:bg-slate-800 text-white border border-white/20 font-bold text-xs sm:text-sm flex items-center gap-2 transition"
          >
            <Sparkles className="w-4 h-4 text-emerald-300" />
            <span>অ্যাপ আইকন ও ফেভিকন</span>
          </Link>

          <a
            href={apkHref}
            download="bhs-app.apk"
            className="px-4 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs sm:text-sm flex items-center gap-2 shadow-md transition"
          >
            <Download className="w-4 h-4" />
            <span>BHS APP APK ({liveVersionLabel})</span>
          </a>
        </div>
      </div>

      {/* Live Sync KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">অ্যাপে সিঙ্ককৃত শিক্ষার্থী</span>
            <span className="text-2xl font-black text-slate-900 dark:text-white mt-1 block">
              {toBnDigit(studentCount)} জন
            </span>
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">লাইভ প্রোফাইল ও ফলাফল সক্রিয়</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">শিক্ষক পোর্টাল একাউন্ট</span>
            <span className="text-2xl font-black text-slate-900 dark:text-white mt-1 block">
              {toBnDigit(teacherCount)} জন
            </span>
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">মোবাইল হাজিরা ও মার্ক এন্ট্রি</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <CalendarCheck2 className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">পুশ নোটিশ ও বিজ্ঞপ্তি</span>
            <span className="text-2xl font-black text-slate-900 dark:text-white mt-1 block">
              {toBnDigit(noticeCount)} টি
            </span>
            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">অ্যাপ নোটিশ বোর্ডে প্রকাশিত</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <Bell className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-800 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">ক্লাউড ও মোবাইল ডাটা সিঙ্ক</span>
            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800/60">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
              সংযুক্ত
            </span>
          </div>
          <button
            type="button"
            onClick={handleSyncCloud}
            disabled={syncing}
            className="mt-3 w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-xs flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'ক্লাউডে সিঙ্ক হচ্ছে...' : syncSuccess ? 'সিঙ্ক সফল হয়েছে!' : 'এখনই ক্লাউড সিঙ্ক করুন'}</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Left QR & Connection Manager (5 cols) | Right Live Interactive Phone Simulator (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left Column: Smart QR Code & APK/PWA Distribution */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-xs space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900 dark:text-white">
                  স্মার্ট QR কোড ও ওয়াইফাই অ্যাপ স্ক্যানার
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ফোনের ক্যামেরা দিয়ে স্ক্যান করে সরাসরি অ্যাপ ওপেন বা ডাউনলোড করুন
                </p>
              </div>
            </div>

            {/* Target Selector Tabs */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setQrTarget('app')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  qrTarget === 'app' ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                📱 স্টুডেন্ট অ্যাপ
              </button>
              <button
                type="button"
                onClick={() => setQrTarget('teacher')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  qrTarget === 'teacher' ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                👨‍🏫 শিক্ষক পোর্টাল
              </button>
              <button
                type="button"
                onClick={() => setQrTarget('apk')}
                className={`py-2 px-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  qrTarget === 'apk' ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                📦 APK ফাইল
              </button>
            </div>

            {/* QR Code Display */}
            <div className="flex flex-col items-center justify-center p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-3">
              <div className="p-3 bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-emerald-200 dark:border-emerald-800/60">
                {qrDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrDataUrl}
                    alt="Mobile App QR Code"
                    className="w-44 h-44 object-contain rounded-lg"
                  />
                ) : (
                  <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400">QR লোড হচ্ছে...</div>
                )}
              </div>
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300 text-center">
                {qrTarget === 'app'
                  ? 'স্ক্যান করলে সরাসরি শিক্ষার্থী ও অভিভাবক মোবাইল অ্যাপ চালু হবে'
                  : qrTarget === 'teacher'
                  ? 'স্ক্যান করলে সরাসরি শিক্ষক মোবাইল পোর্টাল চালু হবে'
                  : 'স্ক্যান করলে সরাসরি BHS APP (bhs-app.apk) ডাউনলোড হবে'}
              </p>
            </div>

            {/* Server / LAN IP Configuration */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>সার্ভার / লোকাল ওয়াইফাই ঠিকানা (LAN / Cloud URL):</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const cloud = process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '');
                    setBaseOrigin(cloud);
                    try { localStorage.setItem('sms_lan_server_url', cloud); } catch {}
                  }}
                  className="text-[11px] text-emerald-700 dark:text-emerald-300 hover:underline font-bold cursor-pointer"
                >
                  বর্তমান ডোমেইন সেট করুন
                </button>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={baseOrigin}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBaseOrigin(v);
                    try {
                      if (v.trim()) localStorage.setItem('sms_lan_server_url', v.trim());
                      else localStorage.removeItem('sms_lan_server_url');
                    } catch {}
                  }}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  placeholder="https://your-school-domain.com বা http://<LAN-IP>:3000"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'কপি হয়েছে' : 'লিংক কপি'}</span>
                </button>
              </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  বর্তমান টার্গেট লিংক: <code className="text-emerald-700 dark:text-emerald-300 font-semibold break-all">{targetUrl}</code>
                </p>
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  নোট: Web App (PWA) যেকোনো কাস্টম ডোমেইনে স্বয়ংক্রিয়ভাবে কাজ করে; প্রি-বিল্ট <code>bhs-app.apk</code> কেবল ডিফল্ট হোস্টের জন্য বান্ডেল করা।
                </p>
              </div>

            {/* Direct Action Buttons */}
            <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleInstallPwa}
                className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
              >
                <Smartphone className="w-4 h-4" />
                <span>ওয়েব অ্যাপ ইনস্টল (PWA)</span>
              </button>

              <a
                href={apkHref}
                download="bhs-app.apk"
                className="py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm transition"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                <span>BHS APP APK ({liveVersionLabel})</span>
              </a>
            </div>
          </div>
        </div>

        {/* Right Column: Live Embedded Mobile App Preview */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
              <h2 className="text-base font-black text-slate-900 dark:text-white">
                লাইভ ইন্টারেক্টিভ মোবাইল অ্যাপ প্রিভিউ (সিমুলেটর)
              </h2>
            </div>
            <Link
              href="/mobile-app"
              target="_blank"
              className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 hover:underline flex items-center gap-1"
            >
              <span>ফুল-স্ক্রিন মোডে ওপেন করুন</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="w-full flex justify-center bg-slate-950 rounded-3xl p-3 sm:p-6">
            <iframe
              src="/mobile-app"
              title="Official Teacher & School Mobile App Preview"
              className="w-full max-w-[400px] h-[720px] rounded-[32px] border-4 border-slate-800 bg-white shadow-2xl"
            />
          </div>
        </div>

      </div>
    </div>
  );
}

'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type {
  DesktopUpdateStatusEvent,
  GoogleDriveBackupConfig,
  OfflineLicenseStatus,
} from '@/types/electron';
import { showToast } from '@/components/ui/ToastProvider';
import { SettingsCard } from './settingsShared';

export function DesktopAppControlPanel() {
  const [isDesktop, setIsDesktop] = useState(false);
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [userDataPath, setUserDataPath] = useState('');
  const [hwFingerprint, setHwFingerprint] = useState('');
  const [driveConfig, setDriveConfig] = useState<GoogleDriveBackupConfig | null>(null);
  const [licenseStatus, setLicenseStatus] = useState<OfflineLicenseStatus | null>(null);
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [updateStatus, setUpdateStatus] = useState<DesktopUpdateStatusEvent | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const refreshDesktopState = useCallback(async () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (!api?.isDesktop) return;
    setIsDesktop(true);
    try {
      const [ver, uPath, hw, gd, lic] = await Promise.all([
        api.getAppVersion?.() || Promise.resolve('1.0.0'),
        api.getUserDataPath?.() || Promise.resolve(''),
        api.getHardwareFingerprint?.().catch(() => null),
        api.getGoogleDriveBackupConfig?.() || Promise.resolve(null),
        api.getOfflineLicenseStatus?.() || Promise.resolve(null),
      ]);
      setAppVersion(ver);
      setUserDataPath(uPath);
      if (hw?.fingerprint) setHwFingerprint(hw.fingerprint);
      if (gd) setDriveConfig(gd);
      if (lic) setLicenseStatus(lic);
    } catch {
      // Ignore partial IPC failures during boot
    }
  }, []);

  useEffect(() => {
    refreshDesktopState();
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (!api?.onUpdateStatus) return;
    return api.onUpdateStatus((ev) => setUpdateStatus(ev));
  }, [refreshDesktopState]);

  if (!isDesktop) {
    return (
      <SettingsCard
        title="উইন্ডোজ ডেস্কটপ অ্যাপ (.exe) — অফলাইন, Google Drive ব্যাকআপ ও লাইসেন্স"
        subtitle="এই কন্ট্রোল প্যানেলটি SchoolPro Windows Desktop (.exe) অ্যাপে চালু হলে স্বয়ংক্রিয়ভাবে সক্রিয় হয়।"
        icon={<HardDrive size={18} />}
        iconBg="bg-emerald-50 dark:bg-emerald-950/60"
        iconColor="text-[#0B5D3B] dark:text-emerald-400"
      >
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 space-y-1.5">
          <p>
            আপনি বর্তমানে ওয়েব ব্রাউজারে আছেন। <strong>SchoolPro-Setup.exe</strong> ইনস্টল করলে এখান থেকেই পাবেন:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-[11.5px]">
            <li>১০০% অফলাইনে সকল কাজ ও লোকাল ব্যাকআপ ফোল্ডার</li>
            <li>Google Drive for Desktop ফোল্ডারে এনক্রিপ্টেড (AES-256) অটো-ব্যাকআপ মিরর</li>
            <li>ইন্টারনেট পেলেই স্বয়ংক্রিয় সফটওয়্যার আপডেট (ডাটা সুরক্ষিত রেখে)</li>
            <li>পিসি হার্ডওয়্যার-লকড Ed25519 অফলাইন লাইসেন্স নিয়ন্ত্রণ</li>
          </ul>
        </div>
      </SettingsCard>
    );
  }

  const handlePickDriveFolder = async () => {
    const api = window.electronAPI;
    if (!api?.pickGoogleDriveFolder) return;
    const res = await api.pickGoogleDriveFolder();
    if (!res.canceled && res.config) {
      setDriveConfig(res.config);
      showToast('Google Drive ব্যাকআপ ফোল্ডার সংরক্ষিত হয়েছে!', 'success');
    }
  };

  const handleBackupNowAndMirror = async () => {
    const api = window.electronAPI;
    if (!api?.createLocalBackup) return;
    setBusyAction('backup');
    try {
      const webData: Record<string, string | null> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('sms_') || k.startsWith('school_'))) {
          webData[k] = localStorage.getItem(k);
        }
      }
      const res = await api.createLocalBackup({
        schoolId: 'SCH-LOCAL',
        isAutomated: false,
        webStorageData: webData,
      });
      if (res?.success) {
        const mirrored = res.driveMirror?.success;
        showToast(
          mirrored
            ? 'ব্যাকআপ তৈরি ও Google Drive ফোল্ডারে অটো-কপি হয়েছে!'
            : `লোকাল ব্যাকআপ সফল হয়েছে। ${res.driveMirror?.error || ''}`,
          mirrored ? 'success' : 'info',
        );
      } else {
        showToast(res?.error || 'ব্যাকআপ ব্যর্থ হয়েছে।', 'error');
      }
      await refreshDesktopState();
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckUpdate = async () => {
    const api = window.electronAPI;
    if (!api?.checkForUpdates) return;
    setBusyAction('update');
    try {
      const res = await api.checkForUpdates({ currentVersion: appVersion, schoolId: 'SCH-LOCAL' });
      if (res?.hasUpdate) {
        setUpdateStatus({ state: 'available', version: res.version });
        showToast(`নতুন ভার্সন v${res.version} পাওয়া গেছে!`, 'success');
      } else if (res?.success) {
        setUpdateStatus({ state: 'up_to_date', version: appVersion });
        showToast('আপনি সর্বশেষ ভার্সন ব্যবহার করছেন।', 'success');
      } else {
        setUpdateStatus({ state: 'offline_or_error', message: res?.message });
        showToast('অফলাইন বা আপডেট সার্ভারে পৌঁছানো যায়নি।', 'info');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleInstallLicenseText = async () => {
    const api = window.electronAPI;
    if (!api?.installOfflineLicense || !licenseKeyInput.trim()) return;
    setBusyAction('license');
    try {
      const res = await api.installOfflineLicense(licenseKeyInput.trim());
      setLicenseStatus(res);
      if (res.valid) {
        setLicenseKeyInput('');
        showToast('অফলাইন লাইসেন্স সফলভাবে সক্রিয় হয়েছে!', 'success');
      } else {
        showToast(res.message, 'error');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePickLicenseFile = async () => {
    const api = window.electronAPI;
    if (!api?.pickAndInstallLicenseFile) return;
    const res = await api.pickAndInstallLicenseFile();
    if (res.canceled) return;
    setLicenseStatus(res);
    showToast(res.message, res.valid ? 'success' : 'error');
  };

  return (
    <div className="space-y-4">
      {/* 1. Google Drive Desktop Auto-Backup Card */}
      <SettingsCard
        title="Google Drive অটো-ব্যাকআপ (এনক্রিপ্টেড .spbackup)"
        subtitle="প্রতি ২৪ ঘণ্টায় ও অ্যাপ বন্ধের আগে সম্পূর্ণ ডাটা AES-256 এনক্রিপ্টেড অবস্থায় Google Drive ফোল্ডারে অটো-কপি হয়।"
        icon={<CloudUpload size={18} />}
        iconBg="bg-emerald-50 dark:bg-emerald-950/60"
        iconColor="text-[#0B5D3B] dark:text-emerald-400"
      >
        <div className="space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-extrabold text-slate-700 dark:text-slate-200">
              নির্বাচিত Google Drive ফোল্ডার:
            </div>
            <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400 break-all">
              {driveConfig?.targetFolder || 'কোনো ফোল্ডার পাওয়া যায়নি (Google Drive for Desktop ইনস্টল করুন বা ফোল্ডার বাছাই করুন)'}
            </div>
            {driveConfig?.lastMirrorAt && (
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 pt-1">
                <CheckCircle2 size={12} /> শেষ ব্যাকআপ: {new Date(driveConfig.lastMirrorAt).toLocaleString('bn-BD')}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBackupNowAndMirror}
              disabled={busyAction === 'backup'}
              className="h-9 px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {busyAction === 'backup' ? <RefreshCw size={13} className="animate-spin" /> : <CloudUpload size={13} />}
              এখনই ব্যাকআপ ও ড্রাইভে কপি করুন
            </button>
            <button
              type="button"
              onClick={handlePickDriveFolder}
              className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FolderOpen size={13} /> ফোল্ডার পরিবর্তন
            </button>
            <button
              type="button"
              onClick={() => window.electronAPI?.openLocalFolder?.(userDataPath)}
              className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <HardDrive size={13} /> ডাটা ফোল্ডার খুলুন
            </button>
          </div>
        </div>
      </SettingsCard>

      {/* 2. Software Auto-Update Card */}
      <SettingsCard
        title={`সফটওয়্যার অটো-আপডেট (বর্তমান ভার্সন: v${appVersion})`}
        subtitle="ইন্টারনেট থাকলেই পটভূমিতে নতুন আপডেট যাচাই করে — আপনার কোনো ডাটা বা ব্যাকআপ মুছবে না।"
        icon={<Download size={18} />}
        iconBg="bg-indigo-50 dark:bg-indigo-950/60"
        iconColor="text-indigo-600 dark:text-indigo-400"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-slate-600 dark:text-slate-300">
            {updateStatus?.state === 'available' && `নতুন ভার্সন v${updateStatus.version} ডাউনলোডের জন্য প্রস্তুত।`}
            {updateStatus?.state === 'downloading' && `ডাউনলোড হচ্ছে: ${updateStatus.percent || 0}%`}
            {updateStatus?.state === 'downloaded' && `আপডেট v${updateStatus.version} প্রস্তুত — রিস্টার্ট করে ইনস্টল করুন।`}
            {updateStatus?.state === 'up_to_date' && 'আপনি সর্বশেষ আপডেটেড ভার্সন ব্যবহার করছেন।'}
            {(!updateStatus || updateStatus.state === 'offline_or_error') &&
              (updateStatus?.message || 'অফলাইন মোড সচল — ইন্টারনেট পেলেই আপডেট চেক হবে।')}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCheckUpdate}
              disabled={busyAction === 'update'}
              className="h-9 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} className={busyAction === 'update' ? 'animate-spin' : ''} />
              আপডেট চেক করুন
            </button>
            {updateStatus?.state === 'available' && (
              <button
                type="button"
                onClick={() => window.electronAPI?.downloadUpdate?.({})}
                className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
              >
                ডাউনলোড করুন
              </button>
            )}
            {updateStatus?.state === 'downloaded' && (
              <button
                type="button"
                onClick={() => window.electronAPI?.applyUpdate?.()}
                className="h-9 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
              >
                রিস্টার্ট ও আপডেট
              </button>
            )}
          </div>
        </div>
      </SettingsCard>

      {/* 3. Offline Hardware-Locked License Control Card */}
      <SettingsCard
        title="অফলাইন লাইসেন্স ও ডিভাইস নিরাপত্তা (Ed25519)"
        subtitle="এই পিসির হার্ডওয়্যার ফিঙ্গারপ্রিন্ট অনুযায়ী লাইসেন্স যাচাই ও নবায়ন করুন।"
        icon={<KeyRound size={18} />}
        iconBg="bg-amber-50 dark:bg-amber-950/60"
        iconColor="text-amber-600 dark:text-amber-400"
      >
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-[10.5px] font-bold text-slate-400">এই পিসির ডিভাইস আইডি (Hardware Fingerprint)</div>
              <div className="font-mono font-black text-slate-900 dark:text-white">{hwFingerprint || '—'}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (hwFingerprint && navigator.clipboard) {
                  navigator.clipboard.writeText(hwFingerprint).catch(() => {});
                  showToast('ডিভাইস আইডি কপি করা হয়েছে!', 'success');
                }
              }}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy size={12} /> কপি
            </button>
          </div>

          {licenseStatus && (
            <div
              className={`p-3 rounded-xl border font-bold flex items-start gap-2 ${
                licenseStatus.valid
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              }`}
            >
              {licenseStatus.valid ? <ShieldCheck size={16} className="shrink-0 mt-0.5" /> : <ShieldAlert size={16} className="shrink-0 mt-0.5" />}
              <div className="space-y-0.5">
                <div>{licenseStatus.message}</div>
                {licenseStatus.payload && (
                  <div className="text-[10.5px] opacity-80 font-mono">
                    {licenseStatus.payload.schoolName} • প্ল্যান: {licenseStatus.payload.plan} • মেয়াদ: {licenseStatus.payload.expiresAt}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={licenseKeyInput}
              onChange={(e) => setLicenseKeyInput(e.target.value)}
              placeholder="SPL1.xxxx লাইসেন্স কী এখানে পেস্ট করুন..."
              className="flex-1 min-w-[220px] h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-xs outline-none focus:border-[#0B5D3B]"
            />
            <button
              type="button"
              onClick={handleInstallLicenseText}
              disabled={!licenseKeyInput.trim() || busyAction === 'license'}
              className="h-9 px-3.5 rounded-xl bg-[#0B5D3B] text-white font-bold cursor-pointer disabled:opacity-50"
            >
              সক্রিয় করুন
            </button>
            <button
              type="button"
              onClick={handlePickLicenseFile}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload size={13} /> .splicense ফাইল
            </button>
          </div>
        </div>
      </SettingsCard>
    </div>
  );
}

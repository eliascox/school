'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Database,
  Download,
  FileSpreadsheet,
  Globe,
  GraduationCap,
  HardDrive,
  Info,
  Printer,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Zap,
} from 'lucide-react';
import DisasterRecoveryPanel from '@/components/DisasterRecoveryPanel';
import { SecurityDeleteModal } from '@/components/SecurityDeleteModal';
import FirebaseCloudSyncPanel from '@/components/dashboard/FirebaseCloudSyncPanel';
import { backupService, BackupValidationResult } from '@/services/backupService';
import { getActiveFirebaseIdToken } from '@/lib/firebase';
import { AppLanguage } from '@/services/languageService';
import {
  SchoolSettings,
  settingsService,
  getEnglishSchoolName,
  getEnglishAddress,
  getEnglishPrincipalNameFromSettings,
  getEnglishPrincipalTitleFromSettings,
} from '@/services/settingsService';
import { SystemPurgeReport } from '@/services/systemResetService';
import { showToast } from '@/components/ui/ToastProvider';
import { DangerZoneCard, SettingsCard } from './settingsShared';
import { DbHealthBackupCard } from './DbHealthBackupCard';
import { DesktopAppControlPanel } from './DesktopAppControlPanel';

interface DataSettingsTabProps {
  sessionRole?: string;
  sessionTeacherName?: string;
  setFormData: React.Dispatch<React.SetStateAction<SchoolSettings>>;
  onRestored?: (nextSettings: SchoolSettings) => void;
}

export function DataSettingsTab({
  sessionRole,
  sessionTeacherName,
  setFormData,
  onRestored,
}: DataSettingsTabProps) {
  const [backupStats, setBackupStats] = useState<ReturnType<typeof backupService.getDatabaseStats> | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupAlert, setBackupAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [restoreValidation, setRestoreValidation] = useState<BackupValidationResult | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [showSecurityDeleteModal, setShowSecurityDeleteModal] = useState(false);
  const [isMigratingSupabase, setIsMigratingSupabase] = useState(false);
  const [migrationReport, setMigrationReport] = useState<{
    sourceLabel: string;
    totalSourceRecords: number;
    totalMigratedRecords: number;
    offloadedAssetsCount: number;
    verifiedZeroLoss: boolean;
    sourceCounts: Record<string, number>;
    migratedCounts: Record<string, number>;
  } | null>(null);

  const refreshBackupStats = useCallback(() => {
    if (typeof window !== 'undefined') {
      try {
        setBackupStats(backupService.getDatabaseStats());
      } catch (e) {
        console.error('Failed to get database stats:', e);
      }
    }
  }, []);

  useEffect(() => {
    refreshBackupStats();
  }, [refreshBackupStats]);

  const handleDownloadFullBackup = () => {
    setIsBackingUp(true);
    try {
      const userName = sessionTeacherName || (sessionRole === 'admin' ? 'প্রধান শিক্ষক' : 'অ্যাডমিন');
      const res = backupService.downloadBackupFile(userName);
      if (res.success) {
        setBackupAlert({
          type: 'success',
          message: `সম্পূর্ণ ডেটাবেস JSON ব্যাকআপ সফলভাবে ডাউনলোড হয়েছে! ফাইল: ${res.filename} (${res.sizeKb} KB)`,
        });
        refreshBackupStats();
      } else {
        setBackupAlert({
          type: 'error',
          message: 'ব্যাকআপ তৈরিতে সমস্যা হয়েছে। ব্রাউজারের অনুমতি পরীক্ষা করুন।',
        });
      }
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'অজানা সমস্যা';
      setBackupAlert({
        type: 'error',
        message: `ব্যাকআপ ত্রুটি: ${message}`,
      });
    } finally {
      setIsBackingUp(false);
      setTimeout(() => setBackupAlert(null), 8000);
    }
  };

  const handleJSONFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      const validation = backupService.validateBackupFile(content);
      setRestoreValidation(validation);
      if (validation.valid) {
        setRestoreConfirmOpen(true);
      } else {
        setBackupAlert({
          type: 'error',
          message: validation.message,
        });
      }
    };
    reader.onerror = () => {
      setBackupAlert({
        type: 'error',
        message: 'ফাইলটি পড়তে সমস্যা হয়েছে।',
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExecuteRestore = () => {
    if (!restoreValidation || !restoreValidation.data) return;

    setIsRestoring(true);
    try {
      const userName = sessionTeacherName || (sessionRole === 'admin' ? 'প্রধান শিক্ষক' : 'অ্যাডমিন');
      const result = backupService.restoreDatabase(restoreValidation.data, userName);
      if (result.success) {
        setBackupAlert({ type: 'success', message: result.message });
        setRestoreConfirmOpen(false);
        setRestoreValidation(null);
        refreshBackupStats();
        const reloaded = settingsService.getSettings();
        setFormData(reloaded);
        onRestored?.(reloaded);
        setTimeout(() => {
          window.location.reload();
        }, 1800);
      } else {
        setBackupAlert({ type: 'error', message: result.message });
      }
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'অজানা ত্রুটি';
      setBackupAlert({
        type: 'error',
        message: `রিস্টোর ত্রুটি: ${message}`,
      });
    } finally {
      setIsRestoring(false);
    }
  };

  const handleSecurityPurgeSuccess = (report: SystemPurgeReport) => {
    const msg = `সকল স্তরের ডেমো ডাটা সফলভাবে মুছে সম্পূর্ণ ফ্রেশ ডেটাবেস প্রস্তুত করা হয়েছে! (কমেন্ট: "${report.comment}")`;
    setBackupAlert({ type: 'success', message: msg });
    showToast(msg, 'success');
    refreshBackupStats();
  };

  const runSupabaseZeroLossMigration = async (payload: Record<string, unknown>, sourceLabel: string) => {
    setIsMigratingSupabase(true);
    setMigrationReport(null);
    try {
      const token = await getActiveFirebaseIdToken();
      if (!token) {
        const msg = 'Supabase মাইগ্রেশন চালাতে উপরে থাকা Supabase ক্লাউড সাইন-ইন বক্স থেকে Super Admin ইমেইল দিয়ে সাইন-ইন করুন।';
        setBackupAlert({ type: 'error', message: msg });
        showToast(msg, 'warning');
        return;
      }

      const res = await fetch('/api/workspace/migrate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...payload, sourceLabel }),
      });

      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        sourceLabel?: string;
        totalSourceRecords?: number;
        totalMigratedRecords?: number;
        offloadedAssetsCount?: number;
        verifiedZeroLoss?: boolean;
        sourceCounts?: Record<string, number>;
        migratedCounts?: Record<string, number>;
      };

      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      setMigrationReport({
        sourceLabel: json.sourceLabel || sourceLabel,
        totalSourceRecords: json.totalSourceRecords || 0,
        totalMigratedRecords: json.totalMigratedRecords || 0,
        offloadedAssetsCount: json.offloadedAssetsCount || 0,
        verifiedZeroLoss: Boolean(json.verifiedZeroLoss),
        sourceCounts: json.sourceCounts || {},
        migratedCounts: json.migratedCounts || {},
      });

      const okMsg = `Supabase জিরো-লস মাইগ্রেশন সম্পন্ন (${json.totalMigratedRecords}/${json.totalSourceRecords} রেকর্ড, Storage মিডিয়া: ${json.offloadedAssetsCount}টি)।`;
      setBackupAlert({ type: 'success', message: okMsg });
      showToast(okMsg, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'মাইগ্রেশন ব্যর্থ হয়েছে।';
      setBackupAlert({ type: 'error', message: `Supabase মাইগ্রেশন ত্রুটি: ${msg}` });
      showToast(msg, 'error');
    } finally {
      setIsMigratingSupabase(false);
    }
  };

  const handleMigrateCurrentBrowserToSupabase = async () => {
    if (typeof window === 'undefined') return;
    const fullDump: Record<string, unknown> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && !key.startsWith('next-') && !key.startsWith('webpack')) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          fullDump[key] = JSON.parse(raw);
        } catch {
          fullDump[key] = raw;
        }
      }
    }
    await runSupabaseZeroLossMigration({ data: fullDump }, 'current_browser_localstorage');
  };

  const handleMigrateBackupFileToSupabase = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '{}')) as Record<string, unknown>;
        await runSupabaseZeroLossMigration(parsed, `file:${file.name}`);
      } catch {
        setBackupAlert({ type: 'error', message: 'বৈধ JSON ব্যাকআপ ফাইল পড়া যায়নি।' });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      <DesktopAppControlPanel />
      <DbHealthBackupCard />
      {backupAlert && (
        <div
          className={`p-4 rounded-2xl text-xs font-bold flex items-center justify-between border shadow-xs animate-in fade-in ${
            backupAlert.type === 'success'
              ? 'bg-emerald-50 text-emerald-950 border-emerald-300 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 text-rose-950 border-rose-300 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {backupAlert.type === 'success' ? (
              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4.5 h-4.5 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span>{backupAlert.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBackupAlert(null)}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 font-black cursor-pointer ml-4"
          >
            ✕
          </button>
        </div>
      )}

      <FirebaseCloudSyncPanel />
      <DisasterRecoveryPanel />

      {/* Compact Bulk Student Import Shortcut */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              বাল্ক শিক্ষার্থী ইমপোর্ট (Excel / CSV)
            </h3>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">
              একসাথে শত শত শিক্ষার্থীর তথ্য আপলোড ও যাচাই করতে ডেডিকেটেড বাল্ক ইমপোর্ট পেজ ব্যবহার করুন।
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/students/bulk-import/"
          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-black flex items-center justify-center gap-1.5 shrink-0 transition"
        >
          <span>ইমপোর্ট পেজে যান</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Zero-Data-Loss Supabase Migration Wizard */}
      <SettingsCard
        id="section-supabase-migration"
        title="Supabase জিরো-লস ডেটা স্থানান্তর উইজার্ড"
        subtitle="বর্তমান ব্রাউজার বা পুরনো JSON ব্যাকআপ/Firestore এক্সপোর্ট থেকে ১টিও শিক্ষার্থী, স্বাক্ষর বা নম্বর না হারিয়ে সরাসরি Supabase PostgreSQL ও Storage-এ স্থানান্তর করুন"
        icon={<Sparkles className="w-4.5 h-4.5" />}
        iconBg="bg-emerald-50 dark:bg-emerald-950/60"
        iconColor="text-emerald-600 dark:text-emerald-400"
        badge={
          <span className="px-3 py-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-full text-[11px] font-black shrink-0">
            Zero Data Loss
          </span>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() =>
              runSupabaseZeroLossMigration(
                { source: 'firestore_server_sync' },
                'firestore_server_sync'
              )
            }
            disabled={isMigratingSupabase}
            className="px-4 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isMigratingSupabase ? 'animate-spin' : ''}`} />
            <span>
              {isMigratingSupabase
                ? 'Firestore থেকে আনা হচ্ছে...'
                : 'Firestore → Supabase সরাসরি ইমপোর্ট'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleMigrateCurrentBrowserToSupabase}
            disabled={isMigratingSupabase}
            className="px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
          >
            <Zap className={`w-4 h-4 ${isMigratingSupabase ? 'animate-spin' : ''}`} />
            <span>
              {isMigratingSupabase
                ? 'Supabase-এ স্থানান্তর হচ্ছে...'
                : 'বর্তমান ব্রাউজার → Supabase মাইগ্রেশন'}
            </span>
          </button>

          <label className="px-4 py-3 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>ব্যাকআপ .json ফাইল → Supabase আপলোড</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleMigrateBackupFileToSupabase}
              disabled={isMigratingSupabase}
              className="hidden"
            />
          </label>
        </div>

        {migrationReport && (
          <div className="mt-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-emerald-200 dark:border-emerald-800 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-black text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {migrationReport.verifiedZeroLoss
                    ? '১০০% জিরো-লস যাচাই সম্পন্ন (Source == Target)'
                    : 'মাইগ্রেশন রিপোর্ট'}
                </span>
              </div>
              <span className="font-mono font-bold text-slate-600 dark:text-slate-300">
                মোট: {migrationReport.totalMigratedRecords}/{migrationReport.totalSourceRecords} • Storage:{' '}
                {migrationReport.offloadedAssetsCount} ফাইল
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Object.entries(migrationReport.sourceCounts).map(([tableName, srcCount]) => (
                <div
                  key={tableName}
                  className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                >
                  <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate">
                    {tableName}
                  </span>
                  <span className="font-mono text-[11px] font-black text-emerald-700 dark:text-emerald-400 shrink-0">
                    {migrationReport.migratedCounts[tableName] ?? 0}/{srcCount}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </SettingsCard>

      {/* Complete Database JSON Backup */}
      <SettingsCard
        id="section-backup"
        title="সম্পূর্ণ ডেটাবেস JSON ব্যাকআপ"
        subtitle="প্রতিষ্ঠানের সকল শিক্ষার্থী, শিক্ষক, ফলাফল, উপস্থিতি, হিসাব ও সেটিংস এক ক্লিকে অফলাইনে সুরক্ষিত রাখুন"
        icon={<Database className="w-4.5 h-4.5" />}
        iconBg="bg-indigo-50 dark:bg-indigo-950/60"
        iconColor="text-indigo-600 dark:text-indigo-400"
        badge={
          <span className="px-3 py-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-full text-[11px] font-black flex items-center gap-1 shrink-0">
            <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> সুরক্ষিত JSON
          </span>
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200/80 dark:border-slate-800 text-center">
          <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 font-bold block">মোট শিক্ষার্থী</span>
            <strong className="text-sm font-black text-slate-900 dark:text-slate-100 font-mono">
              {backupStats ? backupStats.studentsCount : 0} জন
            </strong>
          </div>
          <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 font-bold block">শিক্ষক ও স্টাফ</span>
            <strong className="text-sm font-black text-indigo-700 dark:text-indigo-300 font-mono">
              {backupStats ? backupStats.teachersCount : 0} জন
            </strong>
          </div>
          <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 font-bold block">নম্বর এন্ট্রি</span>
            <strong className="text-sm font-black text-emerald-700 dark:text-emerald-300 font-mono">
              {backupStats ? backupStats.markEntriesCount : 0} টি
            </strong>
          </div>
          <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 font-bold block">হাজিরা দিন</span>
            <strong className="text-sm font-black text-teal-700 dark:text-teal-300 font-mono">
              {backupStats ? backupStats.attendanceDaysCount : 0} দিন
            </strong>
          </div>
          <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 font-bold block">নোটিশ</span>
            <strong className="text-sm font-black text-rose-700 dark:text-rose-300 font-mono">
              {backupStats ? backupStats.noticesCount : 0} টি
            </strong>
          </div>
          <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 font-bold block">ডেটাবেস সাইজ</span>
            <strong className="text-sm font-black text-purple-700 dark:text-purple-300 font-mono">
              {backupStats ? `${backupStats.totalSizeKb} KB` : '...'}
            </strong>
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-4 sm:p-5 bg-slate-900 dark:bg-slate-950 text-white rounded-2xl border border-slate-800">
          <div className="space-y-1.5 max-w-xl">
            <h4 className="text-sm sm:text-base font-black flex items-center gap-2">
              <Download className="w-4.5 h-4.5 text-sky-400" />
              এক ক্লিকে সম্পূর্ণ ডেটাবেস JSON ফাইল ডাউনলোড
            </h4>
            <p className="text-xs text-slate-300 leading-relaxed">
              প্রতিষ্ঠানের সকল সাধারণ তথ্য, শিক্ষার্থী তালিকা, ফলাফল, মার্কশিট, হাজিরা, শিক্ষক বণ্টন ও নোটিশ একটি একক JSON ফাইলে ডাউনলোড হবে।
            </p>
            {backupStats?.lastBackup && (
              <div className="pt-1 flex items-center gap-1.5 text-[11px] text-emerald-300 font-bold">
                <Clock className="w-3.5 h-3.5" />
                <span>সর্বশেষ ব্যাকআপ: {backupStats.lastBackup.dateBangla} ({backupStats.lastBackup.sizeKb} KB)</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleDownloadFullBackup}
            disabled={isBackingUp}
            className="w-full md:w-auto px-5 py-3 bg-indigo-500 hover:bg-indigo-400 text-white rounded-xl font-black text-xs shadow-sm transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer active:scale-95 disabled:opacity-50"
          >
            <Download className={`w-4 h-4 ${isBackingUp ? 'animate-bounce' : ''}`} />
            <span>{isBackingUp ? 'ব্যাকআপ তৈরি হচ্ছে...' : 'সম্পূর্ণ ডেটাবেস ডাউনলোড'}</span>
          </button>
        </div>

        <div className="p-3.5 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong>সুরক্ষা পরামর্শ:</strong> নতুন পরীক্ষা শুরু, বার্ষিক ফলাফল প্রকাশ কিংবা ব্রাউজার ডেটা ক্লিয়ার করার আগে অবশ্যই JSON ব্যাকআপটি নিরাপদ জায়গায় সংরক্ষণ করুন।
          </div>
        </div>
      </SettingsCard>

      {/* Restore Database from JSON Backup */}
      <SettingsCard
        title="JSON ব্যাকআপ থেকে ডেটাবেস রিস্টোর"
        subtitle="পূর্বে ডাউনলোড করা যেকোনো JSON ব্যাকআপ ফাইল নির্বাচন করে সমস্ত ডেটা ফিরিয়ে আনুন"
        icon={<RefreshCw className="w-4.5 h-4.5" />}
        iconBg="bg-teal-50 dark:bg-teal-950/60"
        iconColor="text-teal-600 dark:text-teal-400"
      >
        <div className="p-6 border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/60 rounded-2xl text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 flex items-center justify-center">
            <Upload className="w-6 h-6" />
          </div>
          <div>
            <label className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-black rounded-xl shadow-xs cursor-pointer transition-all active:scale-95">
              <Upload className="w-4 h-4" /> JSON ব্যাকআপ ফাইল নির্বাচন করুন
              <input type="file" accept=".json,application/json" onChange={handleJSONFileSelect} className="hidden" />
            </label>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-2">
              শুধুমাত্র .json ফরম্যাটের বৈধ ব্যাকআপ ফাইল নির্বাচন করুন
            </p>
          </div>
        </div>

        {restoreConfirmOpen && restoreValidation && restoreValidation.preview && (
          <div className="p-5 bg-white dark:bg-slate-900 border-2 border-indigo-500 rounded-2xl space-y-4 shadow-lg animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h4 className="font-black text-sm text-slate-900 dark:text-slate-100">
                  ব্যাকআপ ফাইল বিশ্লেষণ সম্পন্ন — রিস্টোর অনুমোদন দিন
                </h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRestoreConfirmOpen(false);
                  setRestoreValidation(null);
                }}
                className="text-slate-400 hover:text-slate-600 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 bg-slate-50 dark:bg-slate-800 rounded-xl">
                <span className="text-slate-400 font-bold block text-[10px]">প্রতিষ্ঠানের নাম</span>
                <strong className="text-slate-900 dark:text-slate-100 block truncate">{restoreValidation.preview.schoolName}</strong>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-800 rounded-xl">
                <span className="text-slate-400 font-bold block text-[10px]">ব্যাকআপের সময়</span>
                <strong className="text-slate-900 dark:text-slate-100 block text-[11px]">{restoreValidation.preview.exportDateBangla}</strong>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-800 rounded-xl">
                <span className="text-slate-400 font-bold block text-[10px]">অন্তর্ভুক্ত শিক্ষার্থী</span>
                <strong className="text-indigo-600 dark:text-indigo-400 block font-mono">{restoreValidation.preview.studentsCount} জন</strong>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-800 rounded-xl">
                <span className="text-slate-400 font-bold block text-[10px]">ডেটা টেবিল কি</span>
                <strong className="text-emerald-600 dark:text-emerald-400 block font-mono">{restoreValidation.preview.totalKeys} টি কি</strong>
              </div>
            </div>

            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                <strong>সতর্কতা:</strong> রিস্টোর নিশ্চিত করলে বর্তমান ব্রাউজারের সকল তথ্য এই ব্যাকআপ ফাইলের তথ্য দ্বারা হালনাগাদ হবে।
              </span>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setRestoreConfirmOpen(false);
                  setRestoreValidation(null);
                }}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                বাতিল করুন
              </button>
              <button
                type="button"
                onClick={handleExecuteRestore}
                disabled={isRestoring}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-xs transition flex items-center gap-1.5 active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{isRestoring ? 'রিস্টোর সম্পন্ন হচ্ছে...' : 'নিশ্চিত করুন ও রিস্টোর করুন'}</span>
              </button>
            </div>
          </div>
        )}
      </SettingsCard>

      {/* Isolated Danger Zone: Fresh Start Database Purge */}
      <DangerZoneCard
        id="section-data-danger"
        title="ডেটাবেস রিসেট ও ফ্রেশ স্টার্ট"
        description="সমস্ত শিক্ষার্থী, ফলাফল, হাজিরা ও ডেমো রেকর্ড স্থায়ীভাবে মুছে প্রতিষ্ঠানকে সম্পূর্ণ খালি অবস্থায় শুরু করুন। এই কাজটি করার আগে অবশ্যই JSON ব্যাকআপ ডাউনলোড করে নিন।"
      >
        <button
          type="button"
          onClick={() => setShowSecurityDeleteModal(true)}
          className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-xs transition-all inline-flex items-center gap-2 cursor-pointer"
        >
          <Trash2 className="w-4 h-4" /> সমস্ত ডেটা মুছে ফ্রেশ স্টার্ট করুন
        </button>
      </DangerZoneCard>

      <SecurityDeleteModal
        isOpen={showSecurityDeleteModal}
        onClose={() => setShowSecurityDeleteModal(false)}
        onSuccess={handleSecurityPurgeSuccess}
        performedBy={sessionTeacherName || (sessionRole === 'admin' ? 'প্রধান শিক্ষক' : 'অ্যাডমিন')}
      />
    </div>
  );
}

interface SystemSettingsTabProps {
  formData: SchoolSettings;
  currentLang: AppLanguage;
  onLanguageChange: (lang: AppLanguage) => void;
  totalStudents: number;
  onResetDefaults: () => void;
}

export function SystemSettingsTab({
  formData,
  currentLang,
  onLanguageChange,
  totalStudents,
  onResetDefaults,
}: SystemSettingsTabProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyEIIN = () => {
    navigator.clipboard.writeText(formData.eiin);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-5">
      <SettingsCard
        id="section-language"
        title={currentLang === 'en' ? 'Language & Translation Control' : 'ভাষা ও আন্তর্জাতিকীকরণ নিয়ন্ত্রণ'}
        subtitle={
          currentLang === 'en'
            ? 'Set the default system language for dashboard, forms and reports'
            : 'সম্পূর্ণ সাইটের ডিফল্ট ভাষা নির্ধারণ ও পরিবর্তন করুন'
        }
        icon={<Globe className="w-4.5 h-4.5" />}
        iconBg="bg-indigo-50 dark:bg-indigo-950/60"
        iconColor="text-indigo-600 dark:text-indigo-400"
      >
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">
                {currentLang === 'en' ? 'Active System Language' : 'সক্রিয় সিস্টেম ভাষা'}
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {currentLang === 'en'
                  ? 'Controls navigation menu, headers, form labels, and dashboard summaries'
                  : 'মেন্যু, হেডার, ফিল্ড লেবেল ও রিপোর্টসমূহ নির্বাচিত ভাষায় প্রদর্শিত হবে'}
              </p>
            </div>
            <div className="flex bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0">
              <button
                type="button"
                onClick={() => onLanguageChange('bn')}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  currentLang === 'bn'
                    ? 'bg-indigo-600 text-white shadow-xs font-black'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => onLanguageChange('en')}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  currentLang === 'en'
                    ? 'bg-indigo-600 text-white shadow-xs font-black'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                English
              </button>
            </div>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        title={currentLang === 'en' ? 'System Information & Diagnostics' : 'সিস্টেম তথ্য ও স্ট্যাটাস'}
        subtitle={
          currentLang === 'en'
            ? 'Software version, statistics & diagnostics'
            : 'সফটওয়্যার সংস্করণ, পরিসংখ্যান ও ডায়াগনোস্টিকস'
        }
        icon={<Cpu className="w-4.5 h-4.5" />}
        iconBg="bg-sky-50 dark:bg-sky-950/60"
        iconColor="text-sky-600 dark:text-sky-400"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            {
              label: 'সফটওয়্যার সংস্করণ',
              value: 'v2.0.0',
              icon: <Zap className="w-4 h-4" />,
              color: 'text-indigo-600 dark:text-indigo-400',
              card: 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-200/70 dark:border-indigo-800/50',
            },
            {
              label: 'মোট শিক্ষার্থী',
              value: `${totalStudents} জন`,
              icon: <Users className="w-4 h-4" />,
              color: 'text-emerald-600 dark:text-emerald-400',
              card: 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200/70 dark:border-emerald-800/50',
            },
            {
              label: 'ডাটা স্টোরেজ',
              value: 'Local + Cloud',
              icon: <HardDrive className="w-4 h-4" />,
              color: 'text-amber-600 dark:text-amber-400',
              card: 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200/70 dark:border-amber-800/50',
            },
            {
              label: 'ফ্রেমওয়ার্ক',
              value: 'Next.js 16',
              icon: <Cpu className="w-4 h-4" />,
              color: 'text-sky-600 dark:text-sky-400',
              card: 'bg-sky-50/70 dark:bg-sky-950/40 border-sky-200/70 dark:border-sky-800/50',
            },
          ].map((stat, idx) => (
            <div key={idx} className={`p-3.5 ${stat.card} rounded-xl border space-y-1.5`}>
              <div className={stat.color}>{stat.icon}</div>
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                {stat.label}
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white">{stat.value}</div>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-500" /> সক্রিয় সিস্টেম মডিউলসমূহ
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {[
              'ড্যাশবোর্ড',
              'শিক্ষার্থী তালিকা',
              'ভর্তি ফর্ম',
              'পরীক্ষা ও নম্বর',
              'ফিনান্স ও ফি',
              'নোটিশ বোর্ড',
              'উপবৃত্তি',
              'শিক্ষক প্যানেল',
              'একাডেমিক',
              'সনদ ও প্রত্যয়ন',
              'মোবাইল অ্যাপ',
              'এইচআর',
            ].map((mod, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2 p-2.5 bg-slate-50 dark:bg-slate-950 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 border border-slate-100 dark:border-slate-800"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                {mod}
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
          <div className="text-[11px] font-black text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            প্রতিষ্ঠানের সংক্ষিপ্ত তথ্য
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">প্রতিষ্ঠান</span>
              <span className="font-black text-slate-900 dark:text-white text-sm">
                {formData.schoolName || 'নির্ধারিত নয়'}
              </span>
            </div>
            <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">EIIN</span>
              <div className="flex items-center gap-2">
                <span className="font-mono font-black text-slate-900 dark:text-white text-sm">
                  {formData.eiin || '—'}
                </span>
                {formData.eiin && (
                  <button
                    type="button"
                    onClick={handleCopyEIIN}
                    className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                    aria-label="EIIN কপি করুন"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                )}
              </div>
            </div>
            <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block">স্থাপিত</span>
              <span className="font-mono font-black text-slate-900 dark:text-white text-sm">
                {formData.estdYear || '—'} খ্রি.
              </span>
            </div>
          </div>
        </div>
      </SettingsCard>

      {/* Isolated Danger Zone: Reset Settings to Factory Defaults */}
      <DangerZoneCard
        id="section-system-danger"
        title="ডিফল্ট সেটিংস রিসেট"
        description="প্রতিষ্ঠানের নাম, ঠিকানা, EIIN, লোগো, ওয়াটারমার্ক ও স্বাক্ষর লেবেলসহ সকল সেটিংস ফ্যাক্টরি ডিফল্ট অবস্থায় ফিরিয়ে নিন। শিক্ষার্থী ও পরীক্ষার মূল ডাটা অক্ষুণ্ণ থাকবে।"
      >
        <button
          type="button"
          onClick={onResetDefaults}
          className="px-4 py-2.5 bg-white dark:bg-slate-900 hover:bg-rose-600 hover:text-white text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 rounded-xl text-xs font-black transition-all inline-flex items-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" /> ডিফল্ট সেটিংস রিসেট করুন
        </button>
      </DangerZoneCard>
    </div>
  );
}

interface SettingsSidebarPreviewProps {
  formData: SchoolSettings;
  examNames: string[];
  currentSession: string;
  totalStudents: number;
  currentLang?: AppLanguage;
}

export function SettingsSidebarPreview({
  formData,
  examNames,
  currentSession,
  totalStudents,
  currentLang = 'bn',
}: SettingsSidebarPreviewProps) {
  const isEnPreview = currentLang === 'en';
  const previewSchoolName = isEnPreview
    ? getEnglishSchoolName(formData, 'Institution Name')
    : formData.schoolName || 'প্রতিষ্ঠানের নাম';
  const previewAddress = isEnPreview
    ? getEnglishAddress(formData, 'Institution Address')
    : formData.address || 'প্রতিষ্ঠানের ঠিকানা';
  const previewPrincipalTitle = isEnPreview
    ? getEnglishPrincipalTitleFromSettings(formData, 'Headmaster')
    : formData.principalTitle || 'প্রধান শিক্ষক';
  const previewPrincipalName = isEnPreview
    ? (formData.principalNameEn?.trim() || '')
    : (formData.principalName?.trim() || '');
  const previewClassTeacherTitle = isEnPreview
    ? 'Class Teacher'
    : formData.classTeacherTitle || 'শ্রেণি শিক্ষকের স্বাক্ষর';
  return (
    <aside className="xl:col-span-4 space-y-4">
      <div className="sticky top-4 bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-black text-xs">
            <Printer className="w-3.5 h-3.5 text-indigo-500" /> লাইভ মার্কশিট প্রিভিউ
          </div>
          <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-full text-[10px] font-bold border border-emerald-200/80 dark:border-emerald-800/60">
            লাইভ
          </span>
        </div>

        {/* Crisp Paper Preview Sheet (Always white paper surface even in Dark Mode) */}
        <div className="bg-white p-4 border border-slate-300 dark:border-slate-700 rounded-xl relative overflow-hidden font-sans text-slate-950 shadow-2xs">
          {formData.showWatermark && (
            <div
              className="absolute inset-0 flex items-center justify-center pointer-events-none select-none"
              style={{ opacity: formData.watermarkOpacity * 2.5 }}
            >
              {formData.schoolLogo ? (
                <img src={formData.schoolLogo} alt="Watermark" className="w-[125px] h-[125px] object-contain grayscale" />
              ) : (
                <div className="w-[110px] h-[110px] flex flex-col items-center justify-center text-slate-400">
                  <GraduationCap className="w-12 h-12 text-slate-400" />
                  <span className="text-[10px] font-bold text-slate-500 mt-1">{formData.estdYear}</span>
                </div>
              )}
            </div>
          )}

          <div className="relative z-10 space-y-1 text-center">
            <div className="flex items-center justify-center gap-2">
              <div className="w-8 h-8 flex flex-col items-center justify-center text-slate-950 overflow-hidden shrink-0">
                {formData.schoolLogo ? (
                  <img src={formData.schoolLogo} alt="Logo" className="w-full h-full object-contain" />
                ) : (
                  <div className="w-7 h-7 rounded-full border border-slate-900 flex flex-col items-center justify-center bg-slate-50">
                    <GraduationCap className="w-3.5 h-3.5 text-slate-700" />
                  </div>
                )}
              </div>
              <h3 className="text-[12.5px] font-black text-slate-950 leading-tight">
                {previewSchoolName}
              </h3>
            </div>

            <p className="text-[9px] font-bold text-slate-700">{previewAddress}</p>
            <p className="text-[8px] font-bold text-slate-600 font-mono">
              {isEnPreview
                ? `Estd: ${formData.estdYear || '1969'} • EIIN: ${formData.eiin || '106184'}`
                : `স্থাপিত: ${formData.estdYear || '1969'} খ্রি. । EIIN: ${formData.eiin || '106184'}`}
            </p>

            <div className="w-full border-b border-slate-900 my-1.5" />

            <div className="text-center space-y-0.5">
              <div className="text-[9px] font-black uppercase text-slate-950">
                {isEnPreview ? 'Academic Transcript / Marksheet' : 'একাডেমিক ট্রান্সক্রিপ্ট / নম্বরপত্র'}
              </div>
              <span className="inline-block px-2.5 py-0.5 bg-slate-950 text-white font-black text-[8px] tracking-wider rounded-xs">
                {(Array.isArray(examNames) && examNames[0]) || (isEnPreview ? 'Half-Yearly Exam' : 'অর্ধ-বার্ষিক পরীক্ষা')} {currentSession}
              </span>
            </div>
          </div>

          <div className="pt-6 flex justify-between text-[8px] font-bold border-t border-slate-200 mt-4 relative z-10 text-slate-800">
            <div>
              <div className="w-14 border-b border-slate-900 mb-0.5" />
              <span>{previewClassTeacherTitle}</span>
            </div>
            <div className="text-right">
              <div className="w-14 border-b border-slate-900 mb-0.5 ml-auto" />
              <span className="font-black">{previewPrincipalTitle}</span>
              {previewPrincipalName && (
                <div className="text-[7px] font-normal text-slate-600">
                  ({previewPrincipalName})
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Compact Status Summary */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block">শিক্ষার্থী</span>
            <strong className="text-xs font-black text-slate-900 dark:text-white font-mono">{totalStudents}</strong>
          </div>
          <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block">সেশন</span>
            <strong className="text-xs font-black text-indigo-600 dark:text-indigo-400 font-mono">{currentSession}</strong>
          </div>
          <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block">জলছাপ</span>
            <strong className={`text-xs font-black ${formData.showWatermark ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
              {formData.showWatermark ? 'সক্রিয়' : 'বন্ধ'}
            </strong>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed flex items-start gap-1.5">
          <Info className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
          <span>সংরক্ষিত তথ্য মার্কশিট, ট্যাবুলেশন ও সকল প্রিন্ট মডিউলে রিয়েল-টাইমে হালনাগাদ হয়।</span>
        </p>
      </div>
    </aside>
  );
}

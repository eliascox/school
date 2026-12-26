'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  type BackupDryRunReport,
  type BackupManifest,
  buildBackupManifest,
  validateSchoolBackupSnapshot,
} from '@/lib/backupVerificationUtils';
import { showToast } from '@/components/ui/ToastProvider';

function collectBrowserSnapshot(): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (typeof window === 'undefined') return data;
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i);
    if (!k) continue;
    if (k.startsWith('next-') || k.startsWith('webpack')) continue;
    const raw = localStorage.getItem(k);
    if (raw === null) continue;
    try {
      data[k] = JSON.parse(raw);
    } catch {
      data[k] = raw;
    }
  }
  return data;
}

export function DbHealthBackupCard() {
  const [manifest, setManifest] = useState<BackupManifest | null>(null);
  const [dryRunReport, setDryRunReport] = useState<BackupDryRunReport | null>(null);
  const [dryRunFileName, setDryRunFileName] = useState<string>('');
  const [checking, setChecking] = useState(false);

  const refreshHealth = useCallback(() => {
    setChecking(true);
    try {
      const snap = collectBrowserSnapshot();
      setManifest(buildBackupManifest(snap, '2.0'));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  const handleDownloadSnapshot = () => {
    try {
      const snap = collectBrowserSnapshot();
      const nextManifest = buildBackupManifest(snap, '2.0');
      setManifest(nextManifest);

      const bundle = {
        format: 'schoolpro_backup_v2',
        createdAt: nextManifest.createdAt,
        manifest: nextManifest,
        data: snap,
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = nextManifest.createdAt.slice(0, 10);
      a.href = url;
      a.download = `schoolpro-safe-backup-${stamp}-${nextManifest.checksum}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(
        `ব্যাকআপ ডাউনলোড সম্পন্ন (${nextManifest.totalRecords} রেকর্ড, চেকসাম: ${nextManifest.checksum})`,
        'success',
      );
    } catch {
      showToast('ব্যাকআপ ডাউনলোড করতে সমস্যা হয়েছে।', 'error');
    }
  };

  const handleDryRunFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setDryRunFileName(file.name);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const report = validateSchoolBackupSnapshot(parsed);
      setDryRunReport(report);
      showToast(
        report.valid
          ? `Dry-Run সফল: ফাইলটি বৈধ (${report.totalRecords} রেকর্ড)`
          : 'Dry-Run সতর্কতা: ব্যাকআপ ফাইলে ত্রুটি পাওয়া গেছে',
        report.valid ? 'success' : 'warning',
      );
    } catch {
      setDryRunReport({
        valid: false,
        errors: ['ফাইলটি পড়া যায়নি বা এটি বৈধ JSON নয়।'],
        warnings: [],
        formatDetected: 'unknown',
        totalCollections: 0,
        totalRecords: 0,
        tables: [],
        checksum: '00000000',
      });
      showToast('অবৈধ JSON ফাইল।', 'error');
    }
  };

  const coreTables = (manifest?.tables || []).slice(0, 8);

  return (
    <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[#0B5D3B] dark:text-emerald-300 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <span>DB Health ও ব্যাকআপ ভেরিফিকেশন স্টুডিও</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black">
                Dry-Run Safe
              </span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              কোনো ডেটা ওভাররাইট না করেই বর্তমান স্ন্যাপশট ডাউনলোড, টেবিল রো-কাউন্ট এবং যেকোনো ব্যাকআপ ফাইল যাচাই করুন।
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refreshHealth}
            disabled={checking}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>রিফ্রেশ</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadSnapshot}
            className="h-9 px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>নিরাপদ JSON ব্যাকআপ</span>
          </button>
        </div>
      </div>

      {/* Live Snapshot Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3">
          <span className="text-[10.5px] font-bold text-slate-500 block">মোট কালেকশন</span>
          <strong className="text-lg font-black">{manifest?.totalCollections ?? 0}</strong>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3">
          <span className="text-[10.5px] font-bold text-slate-500 block">মোট রেকর্ড</span>
          <strong className="text-lg font-black text-[#0B5D3B] dark:text-emerald-400">
            {manifest?.totalRecords ?? 0}
          </strong>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3">
          <span className="text-[10.5px] font-bold text-slate-500 block">চেকসাম (FNV-1a)</span>
          <strong className="text-sm font-mono font-black block mt-1">
            {manifest?.checksum || '—'}
          </strong>
        </div>
        <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 p-3">
          <span className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 block">
            ফলাফল ফ্রিজ নিরাপত্তা
          </span>
          <strong className="text-xs font-black text-[#0B5D3B] dark:text-emerald-300 inline-flex items-center gap-1 mt-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>অক্ষত (Read-Only)</span>
          </strong>
        </div>
      </div>

      {/* Top Table Counts */}
      {coreTables.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          {coreTables.map((t) => (
            <div
              key={t.key}
              className="rounded-lg bg-slate-50/80 dark:bg-slate-950 border border-slate-200/60 dark:border-slate-800 px-2.5 py-2 flex items-center justify-between gap-2"
            >
              <span className="truncate font-semibold text-slate-600 dark:text-slate-300" title={t.key}>
                {t.labelBn}
              </span>
              <strong className="font-mono font-black text-slate-900 dark:text-slate-100 shrink-0">
                {t.count}
              </strong>
            </div>
          ))}
        </div>
      )}

      {/* Dry-Run Backup Verifier */}
      <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/60 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
            <FileJson className="w-4 h-4 text-[#0B5D3B]" />
            <span>ব্যাকআপ ফাইল যাচাই করুন (Restore Dry-Run — কোনো ডেটা পরিবর্তন হবে না)</span>
          </div>
          <label className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#0B5D3B]/50">
            <Upload className="w-3.5 h-3.5" />
            <span>JSON নির্বাচন করুন</span>
            <input type="file" accept=".json,application/json" onChange={handleDryRunFile} className="hidden" />
          </label>
        </div>

        {dryRunReport && (
          <div
            className={`rounded-xl border p-3.5 space-y-2 text-xs ${
              dryRunReport.valid
                ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                : 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="inline-flex items-center gap-1.5 font-black">
                {dryRunReport.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                )}
                <span>
                  {dryRunReport.valid ? 'বৈধ ব্যাকআপ ফাইল' : 'ব্যাকআপ ফাইলে সমস্যা'} — {dryRunFileName}
                </span>
              </strong>
              <span className="font-mono text-[10.5px] font-bold opacity-80">
                ফরম্যাট: {dryRunReport.formatDetected} · চেকসাম: {dryRunReport.checksum}
              </span>
            </div>
            <p className="font-semibold">
              মোট কালেকশন: {dryRunReport.totalCollections} · মোট রেকর্ড: {dryRunReport.totalRecords}
            </p>
            {dryRunReport.errors.map((err, i) => (
              <p key={i} className="font-bold text-rose-700 dark:text-rose-300">
                • {err}
              </p>
            ))}
            {dryRunReport.warnings.map((w, i) => (
              <p key={i} className="font-semibold text-amber-800 dark:text-amber-300">
                • সতর্কতা: {w}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

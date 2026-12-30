'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { getActiveFirebaseIdToken } from '@/lib/firebase';

interface IssuedLicenseRow {
  licenseId: string;
  schoolId: string;
  schoolName: string;
  deviceFingerprint: string;
  plan: string;
  issuedAt: string;
  expiresAt: string;
  maxStudents: number;
  compactKey: string;
  fileName: string;
  issuedBy?: string;
}

interface OnlineLicenseGeneratorTabProps {
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

function downloadTextFile(fileName: string, content: string) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function OnlineLicenseGeneratorTab({ onNotify }: OnlineLicenseGeneratorTabProps) {
  const [schoolId, setSchoolId] = useState('SCH-');
  const [schoolName, setSchoolName] = useState('');
  const [deviceFingerprint, setDeviceFingerprint] = useState('');
  const [plan, setPlan] = useState<'standard' | 'pro' | 'enterprise'>('pro');
  const [days, setDays] = useState(365);
  const [maxStudents, setMaxStudents] = useState(0);

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);
  const [licenses, setLicenses] = useState<IssuedLicenseRow[]>([]);
  const [latestIssued, setLatestIssued] = useState<{
    licenseId: string;
    compactKey: string;
    fileName: string;
    envelopeJson: string;
    schoolName: string;
    expiresAt: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadRegister = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getActiveFirebaseIdToken().catch(() => null);
      const res = await fetch('/api/super-admin/licenses/issue', {
        method: 'GET',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setKeyConfigured(Boolean(data.keyConfigured));
        setLicenses(Array.isArray(data.licenses) ? data.licenses : []);
      } else {
        setKeyConfigured(false);
      }
    } catch {
      setKeyConfigured(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getActiveFirebaseIdToken().catch(() => null);
        const res = await fetch('/api/super-admin/licenses/issue', {
          method: 'GET',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data?.success) {
          setKeyConfigured(Boolean(data.keyConfigured));
          setLicenses(Array.isArray(data.licenses) ? data.licenses : []);
        } else {
          setKeyConfigured(false);
        }
      } catch {
        if (!cancelled) setKeyConfigured(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCopy = (id: string, text: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    onNotify('লাইসেন্স কী কপি করা হয়েছে!', 'success');
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const token = await getActiveFirebaseIdToken().catch(() => null);
      const res = await fetch('/api/super-admin/licenses/issue', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          schoolId,
          schoolName,
          deviceFingerprint,
          plan,
          days,
          maxStudents,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'লাইসেন্স তৈরি করা যায়নি।', 'error');
        return;
      }
      setLatestIssued({
        licenseId: data.licenseId,
        compactKey: data.compactKey,
        fileName: data.fileName,
        envelopeJson: JSON.stringify(data.envelope, null, 2),
        schoolName: data.envelope?.payload?.schoolName || schoolName,
        expiresAt: data.envelope?.payload?.expiresAt || '',
      });
      onNotify('Ed25519 ডিজিটাল লাইসেন্স সফলভাবে তৈরি হয়েছে!', 'success');
      await loadRegister();
    } catch {
      onNotify('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRenewPrefill = (row: IssuedLicenseRow) => {
    setSchoolId(row.schoolId);
    setSchoolName(row.schoolName);
    setDeviceFingerprint(row.deviceFingerprint);
    setPlan((['standard', 'pro', 'enterprise'].includes(row.plan) ? row.plan : 'pro') as 'standard' | 'pro' | 'enterprise');
    setMaxStudents(row.maxStudents || 0);
    setDays(365);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const buildWhatsAppUrl = (name: string, expiresAt: string, key: string) => {
    const msg = `SchoolPro অফলাইন লাইসেন্স কী\nস্কুল: ${name}\nমেয়াদ: ${expiresAt}\n\n${key}`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  return (
    <div className="space-y-6">
      {keyConfigured === false && (
        <div className="p-4 rounded-2xl bg-amber-950/50 border border-amber-700/60 text-amber-200 text-xs space-y-1">
          <div className="font-black flex items-center gap-1.5 text-amber-300">
            <AlertTriangle size={15} /> Vercel-এ প্রাইভেট কী এখনো কনফিগার করা হয়নি
          </div>
          <p className="font-semibold leading-relaxed">
            অনলাইনে লাইসেন্স সাইন করতে Vercel Project Settings → Environment Variables-এ{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-950 text-amber-300 font-mono">
              SCHOOLPRO_LICENSE_PRIVATE_KEY_PEM
            </code>{' '}
            নামে আপনার <code className="font-mono">.license-keys/license-private.priv.pem</code> ফাইলের মানটি যোগ করে পুনরায় ডিপ্লয় করুন।
          </p>
        </div>
      )}

      {/* Generator Form Card */}
      <form
        onSubmit={handleIssue}
        className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
              <KeyRound size={18} />
            </div>
            <div>
              <h2 className="text-sm font-black text-white">অনলাইন অফলাইন-লাইসেন্স জেনারেটর (Ed25519)</h2>
              <p className="text-[11px] font-semibold text-slate-400">
                তৈরি করা `SPL1.` কী ও `.splicense` ফাইল যেকোনো SchoolPro-Setup.exe-এ ১০০% অফলাইনে কাজ করবে।
              </p>
            </div>
          </div>
          {keyConfigured && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10.5px] font-extrabold">
              <ShieldCheck size={12} /> সাইনিং কী সক্রিয়
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label htmlFor="df-f59dfa-1" className="block text-[11px] font-bold text-slate-400 mb-1">স্কুল আইডি / EIIN *</label>
            <input id="df-f59dfa-1"
              required
              value={schoolId}
              onChange={(e) => setSchoolId(e.target.value)}
              placeholder="যেমন: SCH-106184"
              className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono font-bold outline-none focus:border-emerald-500"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="df-f59dfa-2" className="block text-[11px] font-bold text-slate-400 mb-1">স্কুলের নাম *</label>
            <input id="df-f59dfa-2"
              required
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="যেমন: বরইতলী উচ্চ বিদ্যালয়"
              className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold outline-none focus:border-emerald-500"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="df-f59dfa-3" className="block text-[11px] font-bold text-slate-400 mb-1">
              ডিভাইস ফিঙ্গারপ্রিন্ট (`HW-...` অথবা সব পিসির জন্য `*`) *
            </label>
            <input id="df-f59dfa-3"
              required
              value={deviceFingerprint}
              onChange={(e) => setDeviceFingerprint(e.target.value)}
              placeholder="HW-A1B2-C3D4-E5F6-7890"
              className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono font-bold outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label htmlFor="df-f59dfa-4" className="block text-[11px] font-bold text-slate-400 mb-1">প্ল্যান</label>
            <select id="df-f59dfa-4"
              value={plan}
              onChange={(e) => setPlan(e.target.value as 'standard' | 'pro' | 'enterprise')}
              className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold outline-none focus:border-emerald-500"
            >
              <option value="standard">Standard</option>
              <option value="pro">Pro</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
          <div>
            <label htmlFor="df-f59dfa-5" className="block text-[11px] font-bold text-slate-400 mb-1">মেয়াদ (দিন)</label>
            <input id="df-f59dfa-5"
              type="number"
              min={1}
              max={3650}
              value={days}
              onChange={(e) => setDays(Number(e.target.value) || 365)}
              className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono font-bold outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label htmlFor="df-f59dfa-6" className="block text-[11px] font-bold text-slate-400 mb-1">সর্বোচ্চ শিক্ষার্থী (0 = আনলিমিটেড)</label>
            <input id="df-f59dfa-6"
              type="number"
              min={0}
              value={maxStudents}
              onChange={(e) => setMaxStudents(Number(e.target.value) || 0)}
              className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono font-bold outline-none focus:border-emerald-500"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              {submitting ? <RefreshCw size={14} className="animate-spin" /> : <KeyRound size={14} />}
              লাইসেন্স তৈরি ও সাইন করুন
            </button>
          </div>
        </div>
      </form>

      {/* Latest Issued Result Card */}
      {latestIssued && (
        <div className="p-5 rounded-2xl bg-emerald-950/40 border border-emerald-700/60 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-black text-emerald-300">
              <CheckCircle2 size={16} />
              <span>নতুন লাইসেন্স প্রস্তুত: {latestIssued.schoolName} (মেয়াদ: {latestIssued.expiresAt})</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy('latest', latestIssued.compactKey)}
                className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedId === 'latest' ? <Check size={12} /> : <Copy size={12} />} কী কপি করুন
              </button>
              <button
                type="button"
                onClick={() => downloadTextFile(latestIssued.fileName, latestIssued.envelopeJson)}
                className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Download size={12} /> .splicense ডাউনলোড
              </button>
              <a
                href={buildWhatsAppUrl(latestIssued.schoolName, latestIssued.expiresAt, latestIssued.compactKey)}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-3 rounded-lg bg-green-700 hover:bg-green-600 text-white font-bold inline-flex items-center gap-1"
              >
                <Share2 size={12} /> WhatsApp
              </a>
            </div>
          </div>
          <textarea
            readOnly
            value={latestIssued.compactKey}
            rows={3}
            className="w-full p-2.5 rounded-xl bg-slate-950 border border-emerald-800/70 text-emerald-200 font-mono text-[11px] break-all focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
          />
        </div>
      )}

      {/* Issued License Register Table */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-xs font-black text-white">ইস্যুকৃত ডেস্কটপ লাইসেন্স রেজিস্টার ({licenses.length})</h3>
          <button
            type="button"
            onClick={loadRegister}
            className="h-7 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw size={11} className={loading ? 'animate-spin' : ''} /> রিফ্রেশ
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-slate-400 text-[11px]">
              <tr>
                <th className="p-3">স্কুল</th>
                <th className="p-3">ডিভাইস আইডি</th>
                <th className="p-3">প্ল্যান</th>
                <th className="p-3">মেয়াদ</th>
                <th className="p-3 text-right">অ্যাকশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {licenses.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-500 font-semibold">
                    এখনো কোনো অনলাইন লাইসেন্স ইস্যু করা হয়নি।
                  </td>
                </tr>
              ) : (
                licenses.map((row) => (
                  <tr key={row.licenseId} className="hover:bg-slate-800/30">
                    <td className="p-3">
                      <div className="font-bold text-white">{row.schoolName}</div>
                      <div className="font-mono text-[10.5px] text-slate-400">{row.schoolId}</div>
                    </td>
                    <td className="p-3 font-mono text-[11px] text-indigo-300">{row.deviceFingerprint}</td>
                    <td className="p-3 uppercase font-bold text-amber-300 text-[11px]">{row.plan}</td>
                    <td className="p-3 font-mono text-[11px] text-slate-200">{row.expiresAt}</td>
                    <td className="p-3 text-right whitespace-nowrap space-x-1.5">
                      {row.compactKey && (
                        <button
                          type="button"
                          onClick={() => handleCopy(row.licenseId, row.compactKey)}
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10.5px] font-bold cursor-pointer"
                        >
                          {copiedId === row.licenseId ? 'কপি হয়েছে' : 'কী কপি'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRenewPrefill(row)}
                        className="px-2 py-1 rounded-lg bg-emerald-700/80 hover:bg-emerald-600 text-white text-[10.5px] font-bold cursor-pointer"
                      >
                        নবায়ন
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

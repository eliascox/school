'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  PhoneCall,
  RefreshCw,
  Users,
  Volume2,
} from 'lucide-react';
import {
  SMSGatewayConfig,
  VoiceLogRecord,
  deduplicateSmsRecipientsByPhone,
  isBangladeshQuietHoursClient,
  normalizeBdPhoneKey,
  smsService,
} from '@/services/smsService';
import { Student } from '@/services/studentService';
import { attendanceService } from '@/services/attendanceService';
import { financeService } from '@/services/financeService';
import { teacherRBACService } from '@/services/teacherRBACService';
import { localDateKey } from '@/lib/dateUtils';
import { confirmDialog, showToast } from '@/components/ui/ToastProvider';

interface VoiceBroadcastTabProps {
  gatewayConfig: SMSGatewayConfig;
  students: Student[];
  onAfterSend?: () => void;
  onOpenGatewaySettings?: () => void;
}

type VoiceAudience =
  | 'absent_students'
  | 'due_students'
  | 'grade_students'
  | 'all_students'
  | 'teachers'
  | 'custom';

export default function VoiceBroadcastTab({
  gatewayConfig,
  students,
  onAfterSend,
  onOpenGatewaySettings,
}: VoiceBroadcastTabProps) {
  const [audience, setAudience] = useState<VoiceAudience>('absent_students');
  const [absentDate, setAbsentDate] = useState<string>(() => localDateKey());
  const [selectedGrade, setSelectedGrade] = useState<string>('6th');
  const [customNumbersText, setCustomNumbersText] = useState<string>('');
  const [voiceCode, setVoiceCode] = useState<string>(
    () => gatewayConfig.defaultAbsentVoiceCode || gatewayConfig.voicePresets?.[0]?.voiceCode || '',
  );
  const [selectedPresetLabel, setSelectedPresetLabel] = useState<string>('অনুপস্থিতি সতর্কতা ভয়েস');
  const [campaignTitle, setCampaignTitle] = useState<string>(
    () => `অনুপস্থিতি ভয়েস কল (${localDateKey()})`,
  );
  const [dedupeSiblings, setDedupeSiblings] = useState<boolean>(true);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [voiceLogs, setVoiceLogs] = useState<VoiceLogRecord[]>(() => smsService.getVoiceLogs());
  const [checkingLogId, setCheckingLogId] = useState<string>('');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const presets = gatewayConfig.voicePresets || [];
  const isQuietHours = isBangladeshQuietHoursClient();

  // Real target recipients (zero mock data!)
  const rawRecipients = useMemo<Array<{ name: string; mobile: string; subtitle?: string }>>(() => {
    if (audience === 'custom') {
      return customNumbersText
        .split(/[\s,;\n\r]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((num, idx) => ({
          name: `কাস্টম প্রাপক #${idx + 1}`,
          mobile: num,
        }));
    }

    if (audience === 'absent_students') {
      const absentees = attendanceService
        .getAllAbsenteesForDate(absentDate)
        .filter((r) => r.status === 'Absent');
      return absentees
        .filter((a) => /^01[3-9]\d{8}$/.test(normalizeBdPhoneKey(a.mobile)))
        .map((a) => ({
          name: a.guardian || a.name,
          mobile: normalizeBdPhoneKey(a.mobile),
          subtitle: `${a.name} (${a.grade}, রোল ${a.roll})`,
        }));
    }

    if (audience === 'teachers') {
      return teacherRBACService
        .getTeachers()
        .filter((t) => String(t.status || 'Active').toLowerCase() !== 'inactive')
        .map((t) => ({
          name: t.name,
          mobile: normalizeBdPhoneKey(t.phone),
          subtitle: t.designation || 'শিক্ষক',
        }))
        .filter((t) => /^01[3-9]\d{8}$/.test(t.mobile));
    }

    if (audience === 'due_students') {
      const ledgers = financeService.getAllStudentLedgers();
      return students
        .filter((s) => (ledgers[s.id]?.totalDue || 0) > 0)
        .map((s) => ({
          name: s.guardian || s.name,
          mobile: normalizeBdPhoneKey(s.mobile),
          subtitle: `${s.name} — বকেয়া ৳${ledgers[s.id]?.totalDue || 0}`,
        }))
        .filter((s) => /^01[3-9]\d{8}$/.test(s.mobile));
    }

    const filtered =
      audience === 'grade_students'
        ? students.filter((s) => s.grade === selectedGrade)
        : students;

    return filtered
      .map((s) => ({
        name: s.guardian || s.name,
        mobile: normalizeBdPhoneKey(s.mobile),
        subtitle: `${s.name} (রোল ${s.roll})`,
      }))
      .filter((s) => /^01[3-9]\d{8}$/.test(s.mobile));
  }, [audience, absentDate, selectedGrade, customNumbersText, students]);

  const dedupeResult = useMemo(
    () => deduplicateSmsRecipientsByPhone(rawRecipients),
    [rawRecipients],
  );

  const effectiveRecipients = useMemo(
    () => (dedupeSiblings ? dedupeResult.uniqueRecipients : rawRecipients),
    [dedupeSiblings, dedupeResult.uniqueRecipients, rawRecipients],
  );

  const validCount = useMemo(
    () =>
      effectiveRecipients.filter((r) => /^01[3-9]\d{8}$/.test(normalizeBdPhoneKey(r.mobile)))
        .length,
    [effectiveRecipients],
  );

  const batchCount = Math.max(0, Math.ceil(validCount / 500));

  const handleDispatchVoice = async () => {
    const cleanCode = voiceCode.trim();
    if (!cleanCode) {
      showToast(
        'ভয়েস কোড (voicecode) দিন অথবা অ্যাক্টিভ গেটওয়ে সেটিংস থেকে অনুমোদিত কোড সেভ করুন।',
        'warning',
      );
      return;
    }
    if (validCount === 0) {
      showToast('ভয়েস কল পাঠানোর জন্য অন্তত একজন বৈধ প্রাপক নির্বাচন করুন!', 'warning');
      return;
    }

    const ok = await confirmDialog({
      title: 'বাল্ক ভয়েস কল (IVR) নিশ্চিতকরণ',
      message: `আপনি কি নিশ্চিত যে ভয়েস কোড "${cleanCode}" ব্যবহার করে ${validCount} জন অভিভাবকের নম্বরে (${batchCount}টি ব্যাচে) অটোমেটেড ভয়েস কল পাঠাতে চান?${dedupeSiblings && dedupeResult.duplicateCount > 0 ? ` (ভাই-বোন একত্রিত করায় ${dedupeResult.duplicateCount}টি ডুপ্লিকেট কল সাশ্রয় হয়েছে)` : ''}`,
      confirmLabel: 'বাল্ক ভয়েস কল পাঠান',
    });
    if (!ok) return;

    setIsSending(true);
    setBanner(null);
    try {
      const res = await smsService.sendVoiceBroadcast({
        voiceCode: cleanCode,
        voiceLabel: selectedPresetLabel,
        title: campaignTitle.trim() || `BHS ভয়েস কল (${localDateKey()})`,
        recipients: rawRecipients,
        dedupeSiblings,
      });

      setVoiceLogs(smsService.getVoiceLogs());
      if (res.success) {
        setBanner({ type: 'success', text: res.message });
        showToast(res.message, 'success');
        onAfterSend?.();
      } else {
        setBanner({ type: 'error', text: res.message });
        showToast(res.message, 'error');
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleCheckCampaignStatus = async (log: VoiceLogRecord) => {
    const cid = log.campaignIds[0];
    if (!cid) {
      showToast('এই ক্যাম্পেইনের কোনো Campaign ID সংরক্ষিত নেই।', 'warning');
      return;
    }
    setCheckingLogId(log.id);
    try {
      const res = await smsService.checkVoiceCampaignStatus(cid, log.id);
      setVoiceLogs(smsService.getVoiceLogs());
      showToast(
        res.success ? `স্ট্যাটাস আপডেট হয়েছে: ${res.statusText}` : res.statusText,
        res.success ? 'success' : 'error',
      );
    } finally {
      setCheckingLogId('');
    }
  };

  return (
    <div className="space-y-5 print:hidden">
      {/* Quiet Hours & API Safeguard Banner */}
      <div
        className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-xs font-bold ${
          isQuietHours
            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200'
            : 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/60 text-indigo-950 dark:text-indigo-200'
        }`}
      >
        <div className="flex items-center gap-2.5">
          {isQuietHours ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          ) : (
            <Volume2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          )}
          <span>
            {isQuietHours
              ? 'সতর্কতা: বাংলাদেশ সময় রাত ১০:০০টা – সকাল ৮:০০টা পর্যন্ত BulkSMSDhaka ভয়েস কল গ্রহণ করে না (কোড 1021)। সকাল ৮:০০টার পর পাঠান।'
              : 'BulkSMSDhaka ভয়েস কল (IVR) সক্রিয় — অনুপস্থিত শিক্ষার্থী ও জরুরি নোটিশে ১-ক্লিকে প্রি-রেকর্ডেড বাংলা ভয়েস কল পাঠান (প্রতি ব্যাচে ৫০০ নম্বর অটো-চ্যাংকিং)।'}
          </span>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-900/70 border border-indigo-200/70 dark:border-indigo-800 text-[10.5px] font-black">
          <Clock className="w-3 h-3" />
          সকাল ৮:০০ – রাত ১০:০০ (BST)
        </span>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-300 text-rose-950 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            {banner.text}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-400 hover:text-slate-700 font-black cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Real Target Audience Selector */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
          <h3 className="font-black text-slate-900 dark:text-white text-xs flex items-center gap-1.5 border-b border-slate-100 dark:border-slate-800 pb-2">
            <Users className="w-4 h-4 text-indigo-600" />
            ১. ভয়েস কলের প্রাপক নির্বাচন করুন
          </h3>

          <div className="space-y-2 text-xs font-bold">
            {(
              [
                {
                  id: 'absent_students',
                  label: '❌ অনুপস্থিত শিক্ষার্থী (রিয়েল হাজিরা)',
                  desc: 'নির্বাচিত তারিখের প্রকৃত অনুপস্থিত অভিভাবক',
                },
                {
                  id: 'due_students',
                  label: '💰 বকেয়া বেতনযুক্ত শিক্ষার্থী',
                  desc: 'প্রকৃত বকেয়া লেজার অনুযায়ী',
                },
                {
                  id: 'grade_students',
                  label: '🏫 শ্রেণি ভিত্তিক শিক্ষার্থী',
                  desc: 'নির্দিষ্ট শ্রেণির সকল অভিভাবক',
                },
                {
                  id: 'all_students',
                  label: '🎓 সকল সক্রিয় শিক্ষার্থী',
                  desc: 'পুরো বিদ্যালয়ের অভিভাবক তালিকা',
                },
                {
                  id: 'teachers',
                  label: '👨‍🏫 সকল সক্রিয় শিক্ষক',
                  desc: 'শিক্ষক ডিরেক্টরি থেকে সরাসরি',
                },
                {
                  id: 'custom',
                  label: '📋 কাস্টম মোবাইল নম্বর তালিকা',
                  desc: 'কমা বা নতুন লাইনে নম্বর দিন',
                },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                onClick={() => setAudience(opt.id)}
                className={`p-3 rounded-2xl border flex items-start justify-between cursor-pointer transition ${
                  audience === opt.id
                    ? 'bg-indigo-950 text-white border-indigo-950 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100'
                }`}
              >
                <div>
                  <span className="block font-black text-xs">{opt.label}</span>
                  <span
                    className={`text-[10px] ${
                      audience === opt.id ? 'text-indigo-200' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {opt.desc}
                  </span>
                </div>
                <input
                  type="radio"
                  name="voice_audience"
                  checked={audience === opt.id}
                  readOnly
                  className="mt-1 accent-indigo-500"
                />
              </label>
            ))}
          </div>

          {audience === 'absent_students' && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-indigo-600" /> হাজিরার তারিখ নির্বাচন:
              </label>
              <input
                type="date"
                value={absentDate}
                onChange={(e) => {
                  setAbsentDate(e.target.value);
                  setCampaignTitle(`অনুপস্থিতি ভয়েস কল (${e.target.value})`);
                }}
                className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
            </div>
          )}

          {audience === 'grade_students' && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="grid grid-cols-5 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                {['6th', '7th', '8th', '9th', '10th'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSelectedGrade(c)}
                    className={`py-1.5 rounded-lg text-[10.5px] font-black cursor-pointer transition ${
                      selectedGrade === c
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {c === '6th' ? '৬ষ্ঠ' : c === '7th' ? '৭ম' : c === '8th' ? '৮ম' : c === '9th' ? '৯ম' : '১০ম'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {audience === 'custom' && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
              <label htmlFor="df-623a14-1" className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">
                মোবাইল নম্বরসমূহ (কমা বা নতুন লাইনে):
              </label>
              <textarea id="df-623a14-1"
                rows={4}
                value={customNumbersText}
                onChange={(e) => setCustomNumbersText(e.target.value)}
                placeholder={'017XXXXXXXX\n018XXXXXXXX\n019XXXXXXXX'}
                className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
            </div>
          )}

          <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 flex items-center justify-between text-xs font-bold text-indigo-950 dark:text-indigo-200">
            <span>বৈধ মোবাইল নম্বর পাওয়া গেছে:</span>
            <span className="font-mono text-sm px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white">
              {validCount} জন
            </span>
          </div>
        </div>

        {/* Right: Voice Composer & Dispatch */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <h3 className="font-black text-slate-900 dark:text-white text-sm flex items-center gap-1.5">
              <PhoneCall className="w-4 h-4 text-indigo-600" />
              ২. অনুমোদিত ভয়েস অডিও (Voice Code) ও ক্যাম্পেইন কনফিগারেশন
            </h3>
            {onOpenGatewaySettings && (
              <button
                type="button"
                onClick={onOpenGatewaySettings}
                className="text-[11px] font-black text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                + নতুন ভয়েস কোড প্রিসেট যোগ করুন ↗
              </button>
            )}
          </div>

          {/* Saved Voice Presets Grid */}
          {presets.length > 0 ? (
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
                সংরক্ষিত ভয়েস প্রিসেট থেকে ১-ক্লিকে নির্বাচন করুন:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {presets.map((p) => {
                  const selected = voiceCode === p.voiceCode;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setVoiceCode(p.voiceCode);
                        setSelectedPresetLabel(p.label);
                        setCampaignTitle(`${p.label} (${localDateKey()})`);
                      }}
                      className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-center justify-between gap-2 ${
                        selected
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 ring-2 ring-indigo-500/20'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                          {p.label}
                        </p>
                        <span className="text-[10.5px] font-mono text-indigo-700 dark:text-indigo-300 font-bold">
                          voicecode: {p.voiceCode}
                        </span>
                      </div>
                      {selected && <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400">
              এখনো কোনো ভয়েস প্রিসেট সংরক্ষিত নেই। নিচে সরাসরি আপনার <strong>BulkSMSDhaka Audio Library</strong> থেকে পাওয়া{' '}
              <code className="font-mono font-bold">voicecode</code> (যেমন <code className="font-mono font-bold">1024</code>) লিখে কল পাঠাতে পারেন, অথবা{' '}
              <strong>অ্যাক্টিভ গেটওয়ে সেটিংস</strong> ট্যাবে স্থায়ী প্রিসেট সেভ করে রাখতে পারেন।
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="df-623a14-2" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                BulkSMSDhaka Voice Code (`voicecode`) *
              </label>
              <input id="df-623a14-2"
                type="text"
                value={voiceCode}
                onChange={(e) => setVoiceCode(e.target.value)}
                placeholder="যেমন: 1024"
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-black outline-none focus:border-[#0B5D3B] dark:focus:border-emerald-400"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="df-623a14-3" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                ক্যাম্পেইন শিরোনাম (`title`)
              </label>
              <input id="df-623a14-3"
                type="text"
                value={campaignTitle}
                onChange={(e) => setCampaignTitle(e.target.value)}
                placeholder="যেমন: আজকের অনুপস্থিতি কল"
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold outline-none focus:border-[#0B5D3B] dark:focus:border-emerald-400"
              />
            </div>
          </div>

          {/* Sibling Dedupe Toggle */}
          <label className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/90 dark:border-emerald-800/80 text-xs cursor-pointer select-none">
            <span className="flex items-center gap-2 font-bold text-emerald-950 dark:text-emerald-200">
              <input
                type="checkbox"
                checked={dedupeSiblings}
                onChange={(e) => setDedupeSiblings(e.target.checked)}
                className="w-4 h-4 rounded accent-[#0B5D3B]"
              />
              <span>একই অভিভাবকের একাধিক সন্তানের জন্য ১টি ভয়েস কল (Sibling Dedupe)</span>
            </span>
            {dedupeResult.duplicateCount > 0 ? (
              <span className="px-2 py-0.5 rounded-full bg-[#0B5D3B] text-white text-[10.5px] font-black">
                {dedupeResult.duplicateCount}টি ডুপ্লিকেট কল সাশ্রয়
              </span>
            ) : (
              <span className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                সব নম্বর ইউনিক
              </span>
            )}
          </label>

          {/* Metrics Bar */}
          <div className="p-4 bg-slate-900 text-white rounded-2xl grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs font-bold">
            <div>
              <span className="text-[9.5px] text-slate-400 uppercase block">ভয়েস কোড</span>
              <strong className="text-sm font-mono text-amber-300">{voiceCode || '—'}</strong>
            </div>
            <div>
              <span className="text-[9.5px] text-slate-400 uppercase block">বৈধ ইউনিক কল</span>
              <strong className="text-sm font-mono text-emerald-400">{validCount} জন</strong>
            </div>
            <div>
              <span className="text-[9.5px] text-slate-400 uppercase block">অটো ব্যাচ (≤৫০০)</span>
              <strong className="text-sm font-mono text-sky-300">{batchCount} ব্যাচ</strong>
            </div>
            <div>
              <span className="text-[9.5px] text-slate-400 uppercase block">সময় স্ট্যাটাস</span>
              <strong className={`text-xs font-black ${isQuietHours ? 'text-rose-400' : 'text-emerald-400'}`}>
                {isQuietHours ? 'বন্ধ (১০pm–৮am)' : 'সচল ✓'}
              </strong>
            </div>
          </div>

          <div className="flex items-center justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={isSending || validCount === 0 || !voiceCode.trim()}
              onClick={() => void handleDispatchVoice()}
              className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-black text-xs inline-flex items-center gap-2 shadow-lg cursor-pointer transition"
            >
              {isSending ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>ভয়েস কল পাঠানো হচ্ছে...</span>
                </>
              ) : (
                <>
                  <PhoneCall className="w-4 h-4" />
                  <span>বাল্ক ভয়েস কল (IVR) পাঠান ({validCount} জন)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Voice Broadcast Campaign History & Live Status Tracking */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
          <h3 className="font-black text-slate-900 dark:text-white text-sm flex items-center gap-1.5">
            <Volume2 className="w-4 h-4 text-indigo-600" />
            ভয়েস কল ক্যাম্পেইন ইতিহাস ও লাইভ স্ট্যাটাস (`getvoicestatus`)
          </h3>
          <span className="text-[11px] font-bold text-slate-500">
            মোট {voiceLogs.length}টি ক্যাম্পেইন
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10.5px] font-black uppercase">
                <th className="p-2.5">তারিখ</th>
                <th className="p-2.5">ক্যাম্পেইন ও ভয়েস কোড</th>
                <th className="p-2.5 text-center">কল সংখ্যা</th>
                <th className="p-2.5 text-center">Campaign ID</th>
                <th className="p-2.5">গেটওয়ে স্ট্যাটাস</th>
                <th className="p-2.5 text-center">যাচাই</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {voiceLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400 italic">
                    এখনো কোনো ভয়েস কল ক্যাম্পেইন পাঠানো হয়নি।
                  </td>
                </tr>
              ) : (
                voiceLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="p-2.5 font-mono text-[10.5px] whitespace-nowrap">{log.date}</td>
                    <td className="p-2.5">
                      <span className="font-black text-slate-900 dark:text-white block">
                        {log.title}
                      </span>
                      <span className="text-[10.5px] font-mono text-indigo-600 dark:text-indigo-400">
                        Code: {log.voiceCode} {log.voiceLabel ? `• ${log.voiceLabel}` : ''}
                      </span>
                    </td>
                    <td className="p-2.5 text-center font-mono font-bold">
                      {log.acceptedCount}/{log.recipientCount}
                      {log.batchCount > 1 && (
                        <span className="block text-[9.5px] text-slate-400">
                          ({log.batchCount} ব্যাচ)
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 text-center font-mono text-[10.5px]">
                      {log.campaignIds.length > 0 ? log.campaignIds.join(', ') : '—'}
                    </td>
                    <td className="p-2.5 text-[11px]">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-black mr-1.5 ${
                          log.status === 'Failed'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                        }`}
                      >
                        {log.status === 'Failed' ? 'ব্যর্থ' : 'কিউ হয়েছে'}
                      </span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {log.gatewayStatusText || '—'}
                      </span>
                    </td>
                    <td className="p-2.5 text-center">
                      {log.campaignIds.length > 0 ? (
                        <button
                          type="button"
                          disabled={checkingLogId === log.id}
                          onClick={() => void handleCheckCampaignStatus(log)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-[10px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${checkingLogId === log.id ? 'animate-spin' : ''}`}
                          />
                          <span>স্ট্যাটাস</span>
                        </button>
                      ) : (
                        <span className="text-slate-400 text-[10px]">—</span>
                      )}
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

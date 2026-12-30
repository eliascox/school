'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Send,
  MessageSquare,
  Users,
  Settings,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  Search,
  RefreshCw,
  FileText,
  Printer,
  PhoneCall,
  Calendar,
  Cloud,
  Volume2,
} from 'lucide-react';
import {
  smsService,
  deduplicateSmsRecipientsByPhone,
  normalizeBdPhoneKey,
  LiveBalanceResult,
  SMSGatewayConfig,
  SMSLogRecord,
  SMSTemplate,
} from '@/services/smsService';
import { studentService, Student } from '@/services/studentService';
import { attendanceService } from '@/services/attendanceService';
import { financeService } from '@/services/financeService';
import { teacherRBACService } from '@/services/teacherRBACService';
import { settingsService } from '@/services/settingsService';
import { languageService, AppLanguage } from '@/services/languageService';
import { localDateKey } from '@/lib/dateUtils';
import { confirmDialog, showToast } from '@/components/ui/ToastProvider';
import SmsGatewayCommandPanel from '@/components/sms/SmsGatewayCommandPanel';
import VoiceBroadcastTab from '@/components/sms/VoiceBroadcastTab';

type SMSTab = 'send' | 'voice' | 'logs' | 'config';

export default function SMSDashboardPage() {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<SMSTab>('send');
  const [currentLang, setCurrentLang] = useState<AppLanguage>('bn');

  // Active Gateway & Live Balance State
  const [gatewayConfig, setGatewayConfig] = useState<SMSGatewayConfig>(smsService.getConfig());
  const [liveBalanceMeta, setLiveBalanceMeta] = useState<LiveBalanceResult | null>(null);
  const [isBalanceLoading, setIsBalanceLoading] = useState(false);

  // Real Audience Data
  const [students, setStudents] = useState<Student[]>([]);
  const [targetGroup, setTargetGroup] = useState<
    'absent_students' | 'due_students' | 'all_students' | 'grade_students' | 'teachers' | 'custom'
  >('absent_students');
  const [absentDate, setAbsentDate] = useState<string>(() => localDateKey());
  const [selectedGrade, setSelectedGrade] = useState<string>('6th');
  const [customMobile, setCustomMobile] = useState<string>('');
  const [customName, setCustomName] = useState<string>('');

  // Message & Templates
  const [templates, setTemplates] = useState<SMSTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('tpl_absent');
  const [messageBody, setMessageBody] = useState<string>('');
  const [dedupeSiblings, setDedupeSiblings] = useState<boolean>(true);

  // Execution States
  const [isSending, setIsSending] = useState(false);
  const [sendAlert, setSendAlert] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [logs, setLogs] = useState<SMSLogRecord[]>([]);

  // Logs Filter
  const [logSearch, setLogSearch] = useState('');
  const [logFilterStatus, setLogFilterStatus] = useState<'All' | 'Sent' | 'Failed'>('All');

  const fetchLiveBalance = useCallback(async () => {
    setIsBalanceLoading(true);
    try {
      const result = await smsService.fetchLiveBalanceDetailed();
      setLiveBalanceMeta(result);
      setGatewayConfig(smsService.getConfig());
    } finally {
      setIsBalanceLoading(false);
    }
  }, []);

  const refreshData = useCallback(() => {
    if (typeof window === 'undefined') return;
    setGatewayConfig(smsService.getConfig());
    setLogs(smsService.getLogs());
    setTemplates(smsService.getTemplates());
    setStudents(studentService.getActiveStudents());
  }, []);

  useEffect(() => {
    setMounted(true);
    setCurrentLang(languageService.getLanguage());
    const unsubLang = languageService.subscribe((l) => setCurrentLang(l));
    refreshData();
    smsService
      .loadConfigFromCloud()
      .then(() => {
        setGatewayConfig(smsService.getConfig());
        void fetchLiveBalance();
      })
      .catch(() => {
        void fetchLiveBalance();
      });
    return () => unsubLang();
  }, [refreshData, fetchLiveBalance]);

  useEffect(() => {
    const tpl = templates.find((t) => t.id === selectedTemplateId);
    if (tpl) {
      setMessageBody(tpl.body);
    }
  }, [selectedTemplateId, templates]);

  // 100% REAL Target Recipients (zero mock filters or hardcoded numbers!)
  const targetRecipients = useMemo<
    Array<{
      name: string;
      category: 'Student' | 'Teacher' | 'Parent' | 'Custom';
      mobile: string;
      dueAmount: number;
      grade: string;
      roll: string;
    }>
  >(() => {
    if (targetGroup === 'custom') {
      const clean = normalizeBdPhoneKey(customMobile);
      if (!clean) return [];
      return [
        {
          name: customName || 'কাস্টম গ্রহীতা',
          category: 'Custom' as const,
          mobile: clean,
          dueAmount: 0,
          grade: 'N/A',
          roll: 'N/A',
        },
      ];
    }

    if (targetGroup === 'teachers') {
      return teacherRBACService
        .getTeachers()
        .filter((t) => String(t.status || 'Active').toLowerCase() !== 'inactive')
        .map((t) => ({
          name: t.name,
          category: 'Teacher' as const,
          mobile: normalizeBdPhoneKey(t.phone),
          dueAmount: 0,
          grade: t.designation || 'শিক্ষক',
          roll: t.id,
        }))
        .filter((t) => /^01[3-9]\d{8}$/.test(t.mobile));
    }

    if (targetGroup === 'absent_students') {
      const absentees = attendanceService
        .getAllAbsenteesForDate(absentDate)
        .filter((r) => r.status === 'Absent');
      return absentees
        .map((a) => ({
          name: a.name,
          category: 'Student' as const,
          mobile: normalizeBdPhoneKey(a.mobile),
          dueAmount: 0,
          grade: a.grade || '6th',
          roll: a.roll || '01',
        }))
        .filter((s) => /^01[3-9]\d{8}$/.test(s.mobile));
    }

    if (targetGroup === 'due_students') {
      const ledgers = financeService.getAllStudentLedgers();
      return students
        .filter((s) => (ledgers[s.id]?.totalDue || 0) > 0)
        .map((s) => ({
          name: s.name,
          category: 'Student' as const,
          mobile: normalizeBdPhoneKey(s.mobile),
          dueAmount: Math.round(ledgers[s.id]?.totalDue || 0),
          grade: s.grade || '6th',
          roll: s.roll || '01',
        }))
        .filter((s) => /^01[3-9]\d{8}$/.test(s.mobile));
    }

    const list =
      targetGroup === 'grade_students'
        ? students.filter((s) => s.grade === selectedGrade)
        : students;

    return list
      .map((s) => ({
        name: s.name,
        category: 'Student' as const,
        mobile: normalizeBdPhoneKey(s.mobile),
        dueAmount: 0,
        grade: s.grade || '6th',
        roll: s.roll || '01',
      }))
      .filter((s) => /^01[3-9]\d{8}$/.test(s.mobile));
  }, [targetGroup, absentDate, selectedGrade, students, customMobile, customName]);

  const dedupeResult = useMemo(
    () => deduplicateSmsRecipientsByPhone(targetRecipients),
    [targetRecipients],
  );

  const effectiveRecipients = useMemo(
    () => (dedupeSiblings ? dedupeResult.uniqueRecipients : targetRecipients),
    [dedupeSiblings, dedupeResult.uniqueRecipients, targetRecipients],
  );

  const smsCreditInfo = useMemo(() => smsService.calculateSMSCredit(messageBody), [messageBody]);

  const totalCreditsRequired = useMemo(
    () => effectiveRecipients.length * smsCreditInfo.smsParts,
    [effectiveRecipients.length, smsCreditInfo.smsParts],
  );

  const savedSiblingCredits = useMemo(
    () => (dedupeSiblings ? dedupeResult.duplicateCount * smsCreditInfo.smsParts : 0),
    [dedupeSiblings, dedupeResult.duplicateCount, smsCreditInfo.smsParts],
  );

  const insertVariable = (variableKey: string) => {
    setMessageBody((prev) => prev + ` ${variableKey} `);
  };

  const handleSendSMS = async () => {
    if (effectiveRecipients.length === 0) {
      showToast('এসএমএস পাঠানোর জন্য অন্তত একজন বৈধ প্রাপক নির্বাচন করুন!', 'warning');
      return;
    }

    if (!messageBody.trim()) {
      showToast('এসএমএস-এর মূল বার্তা ফাঁকা রাখা যাবে না!', 'warning');
      return;
    }

    if (
      !(await confirmDialog({
        title: 'এসএমএস প্রেরণ নিশ্চিতকরণ',
        message: `আপনি কি নিশ্চিত যে ${effectiveRecipients.length} জন প্রাপককে মোট ${totalCreditsRequired} পার্ট SMS পাঠাতে চান?${savedSiblingCredits > 0 ? ` (ভাই-বোন একত্রিত করায় ${savedSiblingCredits} পার্ট সাশ্রয় হয়েছে)` : ''}`,
        confirmLabel: 'এসএমএস পাঠান',
      }))
    ) {
      return;
    }

    setIsSending(true);
    setSendAlert(null);

    const dynamicSchoolName = settingsService.getSettings().schoolName || 'শিক্ষা প্রতিষ্ঠান';

    const batchPayload = effectiveRecipients.map((r) => {
      const interpolated = messageBody
        .replace(/{name}/g, r.name)
        .replace(
          /{grade}/g,
          r.grade === '6th'
            ? '৬ষ্ঠ'
            : r.grade === '7th'
              ? '৭ম'
              : r.grade === '8th'
                ? '৮ম'
                : r.grade === '9th'
                  ? '৯ম'
                  : r.grade === '10th'
                    ? '১০ম'
                    : r.grade,
        )
        .replace(/{roll}/g, r.roll)
        .replace(/{due_amount}/g, String(r.dueAmount))
        .replace(/{school_name}/g, dynamicSchoolName)
        .replace(/{date}/g, new Date().toLocaleDateString('bn-BD'));

      return {
        name: r.name,
        category: r.category,
        mobile: r.mobile,
        text: interpolated,
      };
    });

    const res = await smsService.sendSMSBatch(batchPayload);
    setIsSending(false);
    refreshData();

    if (res.sentCount > 0) {
      setSendAlert({
        type: 'success',
        text: `সফলভাবে ${res.sentCount} জন প্রাপকের কাছে SMS পাঠানো হয়েছে! (ব্যর্থ: ${res.failedCount} জন) · বর্তমান ব্যালেন্স: ৳${res.remainingBalance}`,
      });
    } else {
      setSendAlert({
        type: 'error',
        text:
          res.errorMessage ||
          'SMS পাঠাতে ব্যর্থ হয়েছে। অ্যাক্টিভ গেটওয়ে ট্যাবে API Key, ব্যালেন্স ও IP Whitelist যাচাই করুন।',
      });
    }
  };

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      const matchesStatus = logFilterStatus === 'All' || l.status === logFilterStatus;
      const q = logSearch.toLowerCase();
      const matchesSearch =
        l.recipientName.toLowerCase().includes(q) ||
        l.mobile.includes(logSearch) ||
        l.message.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [logs, logFilterStatus, logSearch]);

  if (!mounted) return null;

  const providerTitle =
    gatewayConfig.provider === 'bulksmsdhaka'
      ? 'Bulk SMS Dhaka (v2 + Voice)'
      : gatewayConfig.provider === 'bulksmsbd'
        ? 'BulkSMSBD'
        : gatewayConfig.provider === 'greenweb'
          ? 'GreenWeb BD'
          : gatewayConfig.provider === 'custom_api'
            ? 'কাস্টম HTTPS API'
            : 'Bulk SMS Dhaka';

  return (
    <div
      className="w-full space-y-5 pb-16 font-sans text-slate-900 dark:text-white"
      suppressHydrationWarning
    >
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
        }
      `}</style>

      {/* PROFESSIONAL ACTIVE GATEWAY STATUS STRIP */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Smartphone size={20} />
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                {providerTitle}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black text-[#0B5D3B] dark:text-emerald-300">
                <Cloud size={11} />
                {gatewayConfig.hasServerApiKey || gatewayConfig.apiKey
                  ? 'ক্লাউড ভল্ট সক্রিয়'
                  : 'API Key সেট করুন'}
              </span>
              {gatewayConfig.defaultAbsentVoiceCode && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-[10px] font-black text-indigo-700 dark:text-indigo-300 font-mono">
                  <Volume2 size={11} />
                  Voice: {gatewayConfig.defaultAbsentVoiceCode}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Sender ID: <strong className="font-mono text-slate-800 dark:text-slate-200">{gatewayConfig.senderId || '1234'}</strong>
              {liveBalanceMeta && !liveBalanceMeta.ok && liveBalanceMeta.error && (
                <span className="ml-2 text-rose-600 dark:text-rose-400 font-bold">
                  • ⚠️ {liveBalanceMeta.error}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Live Balance Box */}
        <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-4 py-2.5 rounded-2xl shrink-0">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase">
                লাইভ ব্যালেন্স
              </span>
              <button
                type="button"
                onClick={() => void fetchLiveBalance()}
                disabled={isBalanceLoading}
                title="সার্ভার API থেকে আসল ব্যালেন্স রিফ্রেশ করুন"
                className="text-slate-500 hover:text-[#0B5D3B] cursor-pointer transition p-0.5"
              >
                <RefreshCw
                  size={12}
                  className={isBalanceLoading ? 'animate-spin text-[#0B5D3B]' : ''}
                />
              </button>
            </div>
            <div className="flex items-baseline gap-1">
              <strong className="text-lg font-black text-[#0B5D3B] dark:text-emerald-300 font-mono">
                ৳{Number(gatewayConfig.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
              <span className="text-[10.5px] font-bold text-slate-500">
                {gatewayConfig.balanceCurrency || 'BDT'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-[11px] font-black cursor-pointer transition"
          >
            সেটিংস
          </button>
        </div>
      </div>

      {/* TAB NAVIGATION (4 CLEAN TABS INCLUDING VOICE CALL) */}
      <div className="bg-slate-200/60 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-800 p-1.5 shadow-sm print:hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {[
            { id: 'send', label: 'বাল্ক SMS পাঠান (v2)', icon: <Send size={14} /> },
            { id: 'voice', label: 'ভয়েস কল / IVR ব্রডকাস্ট', icon: <PhoneCall size={14} /> },
            { id: 'logs', label: 'SMS ডেলিভারি লগ', icon: <FileText size={14} /> },
            { id: 'config', label: 'অ্যাক্টিভ গেটওয়ে ও API সেটিংস', icon: <Settings size={14} /> },
          ].map((tab, i) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as SMSTab)}
              className={`px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center gap-2 text-xs font-bold whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm border border-slate-200/80 dark:border-slate-800 font-black'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.icon}
              <span>
                {i + 1}. {tab.label}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* FEEDBACK ALERT */}
      {sendAlert && (
        <div
          className={`p-4 font-bold rounded-2xl text-xs flex items-center justify-between shadow-sm border ${
            sendAlert.type === 'success'
              ? 'bg-emerald-50 text-emerald-950 border-emerald-300 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 text-rose-950 border-rose-300 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {sendAlert.type === 'success' ? (
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle size={18} className="text-rose-600 shrink-0" />
            )}
            {sendAlert.text}
          </span>
          <button
            type="button"
            onClick={() => setSendAlert(null)}
            className="p-1 hover:bg-black/5 rounded cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════ */}
      {/* TAB 1: বাল্ক SMS পাঠান (REAL AUDIENCE + v2 BULK/DYNAMIC) */}
      {/* ══════════════════════════════════════════════════════════ */}
      {activeTab === 'send' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 print:hidden">
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <h3 className="font-extrabold text-slate-900 dark:text-white text-xs flex items-center gap-1.5 border-b border-slate-100 dark:border-slate-800 pb-2">
                <Users size={15} className="text-[#0B5D3B]" />
                ১. প্রাপক নির্বাচন করুন (প্রকৃত লাইভ তালিকা)
              </h3>

              <div className="space-y-2 text-xs font-bold">
                {(
                  [
                    {
                      id: 'absent_students',
                      label: '❌ আজকের অনুপস্থিত শিক্ষার্থী',
                      desc: 'রোল কলের প্রকৃত অনুপস্থিত তালিকা',
                    },
                    {
                      id: 'due_students',
                      label: '⚠️ বকেয়া বেতনযুক্ত শিক্ষার্থী',
                      desc: 'ফাইন্যান্স লেজারের প্রকৃত বকেয়া সহ',
                    },
                    {
                      id: 'grade_students',
                      label: '🏫 শ্রেণি ভিত্তিক শিক্ষার্থী',
                      desc: 'নির্দিষ্ট শ্রেণির সক্রিয় শিক্ষার্থী',
                    },
                    {
                      id: 'all_students',
                      label: '🎓 সকল সক্রিয় শিক্ষার্থী',
                      desc: 'পুরো বিদ্যালয়ের অভিভাবক',
                    },
                    {
                      id: 'teachers',
                      label: '👨‍🏫 সকল সক্রিয় শিক্ষক',
                      desc: 'শিক্ষক তালিকা থেকে সরাসরি',
                    },
                    {
                      id: 'custom',
                      label: '👤 একক ফোন নম্বর / কাস্টম',
                      desc: 'ম্যানুয়ালি নম্বর ইনপুট',
                    },
                  ] as const
                ).map((tgt) => (
                  <label
                    key={tgt.id}
                    onClick={() => setTargetGroup(tgt.id)}
                    className={`p-3 rounded-2xl border flex items-start justify-between cursor-pointer transition ${
                      targetGroup === tgt.id
                        ? 'bg-slate-900 text-white border-slate-950 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <div>
                      <span className="block font-black text-xs">{tgt.label}</span>
                      <span
                        className={`text-[10px] ${
                          targetGroup === tgt.id
                            ? 'text-slate-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {tgt.desc}
                      </span>
                    </div>
                    <input
                      type="radio"
                      name="target_group"
                      checked={targetGroup === tgt.id}
                      readOnly
                      className="mt-1 accent-emerald-500"
                    />
                  </label>
                ))}
              </div>

              {targetGroup === 'absent_students' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <label className="text-[10.5px] text-slate-500 dark:text-slate-400 font-bold flex items-center gap-1">
                    <Calendar size={12} /> হাজিরার তারিখ:
                  </label>
                  <input
                    type="date"
                    value={absentDate}
                    onChange={(e) => setAbsentDate(e.target.value)}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none font-mono text-xs font-bold focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>
              )}

              {targetGroup === 'grade_students' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <label className="block text-[11px] uppercase text-slate-500 dark:text-slate-400 font-bold">
                    শ্রেণি নির্বাচন:
                  </label>
                  <div className="grid grid-cols-5 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    {['6th', '7th', '8th', '9th', '10th'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setSelectedGrade(c)}
                        className={`py-1 rounded-lg text-[10px] font-bold text-center transition cursor-pointer ${
                          selectedGrade === c
                            ? 'bg-[#0B5D3B] text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {c === '6th' ? '৬ষ্ঠ' : c === '7th' ? '৭ম' : c === '8th' ? '৮ম' : c === '9th' ? '৯ম' : '১০ম'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {targetGroup === 'custom' && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs font-bold">
                  <div>
                    <label htmlFor="df-118672-1" className="block text-slate-600 dark:text-slate-400 mb-1">
                      প্রাপকের নাম:
                    </label>
                    <input id="df-118672-1"
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="যেমন: অভিভাবক"
                      className="w-full p-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                    />
                  </div>
                  <div>
                    <label htmlFor="df-118672-2" className="block text-slate-600 dark:text-slate-400 mb-1">
                      মোবাইল নম্বর (১১ ডিজিট):
                    </label>
                    <input id="df-118672-2"
                      type="text"
                      value={customMobile}
                      onChange={(e) => setCustomMobile(e.target.value)}
                      placeholder="018XXXXXXXX"
                      className="w-full p-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none font-mono focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                    />
                  </div>
                </div>
              )}

              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-2xl flex items-center justify-between text-xs font-bold text-emerald-950 dark:text-emerald-200">
                <span>নির্বাচিত বৈধ প্রাপক:</span>
                <span className="font-mono text-sm px-2.5 py-0.5 bg-[#0B5D3B] text-white rounded-lg">
                  {targetRecipients.length} জন
                </span>
              </div>
            </div>
          </div>

          {/* Right Column: Message Composer */}
          <div className="md:col-span-2 bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
              <h3 className="font-extrabold text-slate-900 dark:text-white text-sm flex items-center gap-1.5">
                <MessageSquare size={16} className="text-[#0B5D3B]" />
                ২. এসএমএস টেমপ্লেট ও বার্তা তৈরি
              </h3>

              <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-[10px] font-bold rounded-lg border border-slate-200 dark:border-slate-700 font-mono">
                Sender ID: <strong>{gatewayConfig.senderId || '1234'}</strong>
              </span>
            </div>

            <div className="space-y-1 text-xs font-bold">
              <label htmlFor="df-118672-3" className="block text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                প্রস্তুতকৃত টেমপ্লেট নির্বাচন করুন:
              </label>
              <select id="df-118672-3"
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none cursor-pointer font-bold text-slate-800 dark:text-slate-100 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              >
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-slate-500 dark:text-slate-400 uppercase text-[11px] font-bold">
                অটো-ম্যাপিং ভেরিয়েবল ট্যাগসমূহ (ক্লিক করে যুক্ত করুন):
              </label>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                {[
                  { tag: '{name}', label: 'শিক্ষার্থীর নাম' },
                  { tag: '{grade}', label: 'শ্রেণি' },
                  { tag: '{roll}', label: 'রোল' },
                  { tag: '{due_amount}', label: 'বকেয়া টাকা' },
                  { tag: '{gpa}', label: 'প্রাপ্ত জিপিএ' },
                  { tag: '{school_name}', label: 'প্রতিষ্ঠানের নাম' },
                  { tag: '{date}', label: 'আজকের তারিখ' },
                ].map((v) => (
                  <button
                    key={v.tag}
                    type="button"
                    onClick={() => insertVariable(v.tag)}
                    className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-slate-700 dark:text-slate-300 rounded-lg border border-slate-200 dark:border-slate-700 font-mono transition cursor-pointer flex items-center gap-1"
                  >
                    <span>+ {v.tag}</span>
                    <span className="text-[9px] text-slate-400">({v.label})</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1 text-xs font-bold">
              <div className="flex items-center justify-between">
                <label className="block text-slate-700 dark:text-slate-300">
                  এসএমএস মূল বার্তা (Bangla / English) *
                </label>
                <span className="text-[10px] text-[#0B5D3B] dark:text-emerald-400 font-mono">
                  {smsCreditInfo.isUnicode ? 'বাংলা / ইউনিকোড এসএমএস' : 'English ASCII SMS'}
                </span>
              </div>
              <textarea
                rows={4}
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder="এখানে আপনার বার্তা লিখুন..."
                className="w-full p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl outline-none text-xs font-bold leading-relaxed text-slate-900 dark:text-white focus:border-[#0B5D3B] transition"
              />
            </div>

            <label className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/90 dark:border-emerald-800/80 text-xs cursor-pointer select-none">
              <span className="flex items-center gap-2 font-bold text-emerald-950 dark:text-emerald-200">
                <input
                  type="checkbox"
                  checked={dedupeSiblings}
                  onChange={(e) => setDedupeSiblings(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#0B5D3B]"
                />
                <span>একই অভিভাবকের একাধিক সন্তানের SMS একত্রিত করুন (Sibling Dedupe)</span>
              </span>
              {dedupeResult.duplicateCount > 0 ? (
                <span className="px-2 py-0.5 rounded-full bg-[#0B5D3B] text-white text-[10.5px] font-black shrink-0">
                  {dedupeResult.duplicateCount} টি ডুপ্লিকেট বাদ · {savedSiblingCredits} পার্ট সাশ্রয়
                </span>
              ) : (
                <span className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                  সব নম্বর ইউনিক
                </span>
              )}
            </label>

            <div className="p-4 bg-slate-900 text-white rounded-2xl grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs font-bold">
              <div>
                <span className="text-[9.5px] text-slate-400 uppercase block">অক্ষর সংখ্যা</span>
                <strong className="text-sm font-mono text-amber-300">
                  {smsCreditInfo.charCount}
                </strong>
              </div>
              <div>
                <span className="text-[9.5px] text-slate-400 uppercase block">এসএমএস পার্টস</span>
                <strong className="text-sm font-mono text-amber-300">
                  {smsCreditInfo.smsParts} পার্ট / জন
                </strong>
              </div>
              <div>
                <span className="text-[9.5px] text-slate-400 uppercase block">মোট প্রাপক</span>
                <strong className="text-sm font-mono text-amber-300">
                  {effectiveRecipients.length} জন
                </strong>
              </div>
              <div>
                <span className="text-[9.5px] text-slate-400 uppercase block">মোট SMS পার্ট</span>
                <strong className="text-sm font-mono text-emerald-400 font-black">
                  {totalCreditsRequired} পার্ট
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveTab('voice')}
                className="px-4 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                <PhoneCall size={14} />
                <span>অথবা ভয়েস কল (IVR) পাঠান ↗</span>
              </button>

              <button
                type="button"
                disabled={isSending || effectiveRecipients.length === 0}
                onClick={() => void handleSendSMS()}
                className="px-6 py-3 bg-[#0B5D3B] hover:bg-[#08492e] disabled:bg-slate-300 text-white font-black rounded-xl text-xs flex items-center gap-2 cursor-pointer shadow-lg transition"
              >
                {isSending ? (
                  <>
                    <RefreshCw size={15} className="animate-spin text-amber-300" />
                    এসএমএস পাঠানো হচ্ছে...
                  </>
                ) : (
                  <>
                    <Send size={15} />
                    তাৎক্ষণিক বাল্ক SMS পাঠান ({effectiveRecipients.length} জন)
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════ */}
      {/* TAB 2: ভয়েস কল / IVR ব্রডকাস্ট (POST /api/v1/voice)      */}
      {/* ══════════════════════════════════════════════════════════ */}
      {activeTab === 'voice' && (
        <VoiceBroadcastTab
          gatewayConfig={gatewayConfig}
          students={students}
          onAfterSend={() => {
            refreshData();
            void fetchLiveBalance();
          }}
          onOpenGatewaySettings={() => setActiveTab('config')}
        />
      )}

      {/* ══════════════════════════════════════════════════════════ */}
      {/* TAB 3: এসএমএস লগ ও ডেলিভারি রিপোর্ট                      */}
      {/* ══════════════════════════════════════════════════════════ */}
      {activeTab === 'logs' && (
        <div className="space-y-4 print:p-0 print:space-y-0">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs font-bold print:hidden">
            <div className="flex items-center gap-3 flex-1">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="নাম, মোবাইল বা বার্তা দিয়ে খুঁজুন..."
                  className="w-full pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none font-bold text-xs text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                />
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
              </div>

              <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
                {(['All', 'Sent', 'Failed'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setLogFilterStatus(st)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      logFilterStatus === st
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {st === 'All'
                      ? currentLang === 'en'
                        ? 'All'
                        : 'সকল'
                      : st === 'Sent'
                        ? currentLang === 'en'
                          ? 'Sent'
                          : 'সফল'
                        : currentLang === 'en'
                          ? 'Failed'
                          : 'ব্যর্থ'}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 bg-slate-900 text-white rounded-xl flex items-center gap-1.5 cursor-pointer hover:bg-slate-800 shrink-0"
            >
              <Printer size={15} /> লগ রিপোর্ট প্রিন্ট
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 print:bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 print:p-0 print:border-none print:shadow-none print:text-black">
            <div className="text-center border-b-2 border-slate-950 pb-3 space-y-1">
              <h2 className="text-xl font-black text-slate-950 dark:text-white print:text-black">
                {settingsService.getSettings().schoolName || 'শিক্ষা প্রতিষ্ঠান'}
              </h2>
              <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 print:text-slate-700">
                এসএমএস গেটওয়ে ডেলিভারি লগ রিপোর্ট
              </p>
            </div>

            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-left text-xs border-collapse border border-slate-950 font-sans">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 print:bg-slate-100 text-slate-950 dark:text-white print:text-black font-black border-b border-slate-950 text-[10px] uppercase">
                    <th className="p-2 border-r border-slate-950 text-center w-24">তারিখ ও সময়</th>
                    <th className="p-2 border-r border-slate-950">প্রাপক নাম ও ক্যাটাগরি</th>
                    <th className="p-2 border-r border-slate-950 text-center w-28">মোবাইল নম্বর</th>
                    <th className="p-2 border-r border-slate-950">প্রেরিত এসএমএস বার্তা</th>
                    <th className="p-2 border-r border-slate-950 text-center w-16">পার্টস</th>
                    <th className="p-2 border-r border-slate-950 text-center w-20">স্ট্যাটাস</th>
                    <th className="p-2 text-left w-40">গেটওয়ে প্রতিক্রিয়া</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-950 font-medium">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="p-6 text-center text-slate-500 dark:text-slate-400 italic"
                      >
                        কোনো এসএমএস প্রেরণের ইতিহাস পাওয়া যায়নি।
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map((l) => (
                      <tr
                        key={l.id}
                        className="border-b border-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <td className="p-2 text-center font-mono text-[10px] border-r border-slate-950">
                          {l.date}
                        </td>
                        <td className="p-2 border-r border-slate-950 font-bold">
                          <div>{l.recipientName}</div>
                          <span className="text-[9px] text-slate-500 dark:text-slate-400 font-semibold">
                            {l.recipientCategory}
                          </span>
                        </td>
                        <td className="p-2 text-center border-r border-slate-950 font-mono font-bold">
                          {l.mobile}
                        </td>
                        <td className="p-2 border-r border-slate-950 text-[11px] leading-snug">
                          {l.message}
                        </td>
                        <td className="p-2 text-center border-r border-slate-950 font-mono font-bold">
                          {l.smsCount}
                        </td>
                        <td className="p-2 text-center border-r border-slate-950">
                          {l.status === 'Sent' ? (
                            <span className="px-2 py-0.5 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 text-[9px] font-black rounded uppercase">
                              সফল
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 bg-rose-100 dark:bg-rose-900/40 text-rose-800 dark:text-rose-200 text-[9px] font-black rounded uppercase">
                              ব্যর্থ
                            </span>
                          )}
                        </td>
                        <td className="p-2 font-mono text-[9.5px] text-slate-600 dark:text-slate-400">
                          {l.gatewayResponse}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════ */}
      {/* TAB 4: প্রফেশনাল অ্যাক্টিভ গেটওয়ে ও API কনফিগারেশন         */}
      {/* ══════════════════════════════════════════════════════════ */}
      {activeTab === 'config' && (
        <div className="print:hidden">
          <SmsGatewayCommandPanel
            showBackendUrlField={true}
            onConfigUpdated={(cfg) => setGatewayConfig(cfg)}
          />
        </div>
      )}
    </div>
  );
}

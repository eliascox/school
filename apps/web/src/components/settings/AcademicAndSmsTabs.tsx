'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Award,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  FileText,
  Save,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import { AppLanguage } from '@/services/languageService';
import { SchoolSettings, settingsService } from '@/services/settingsService';
import { paymentGatewayService, PaymentGatewayConfig } from '@/services/paymentGatewayService';
import SmsGatewayCommandPanel from '@/components/sms/SmsGatewayCommandPanel';
import { FormInput, SettingsCard } from './settingsShared';

interface AcademicSettingsTabProps {
  formData: SchoolSettings;
  setFormData: React.Dispatch<React.SetStateAction<SchoolSettings>>;
  currentSession: string;
  setCurrentSession: React.Dispatch<React.SetStateAction<string>>;
  examNames: string[];
  setExamNames: React.Dispatch<React.SetStateAction<string[]>>;
  currentLang: AppLanguage;
}

export function AcademicSettingsTab({
  formData,
  setFormData,
  currentSession,
  setCurrentSession,
  examNames,
  setExamNames,
  currentLang,
}: AcademicSettingsTabProps) {
  return (
    <>
      <SettingsCard
        title="একাডেমিক সেশন ও পরীক্ষা কনফিগারেশন"
        subtitle="বর্তমান শিক্ষা বর্ষ, পরীক্ষার ধরন ও একাডেমিক সেটিংস"
        icon={<CalendarDays className="w-5 h-5" />}
        iconBg="bg-emerald-50"
        iconColor="text-emerald-600"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormInput
            label="বর্তমান সেশন / শিক্ষা বর্ষ"
            value={currentSession}
            onChange={setCurrentSession}
            placeholder="যেমন: ২০২৬"
            mono
            icon={<CalendarDays className="w-3.5 h-3.5" />}
          />
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-slate-400" /> শ্রেণি পরিসর
            </label>
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm font-bold text-slate-700 dark:text-slate-300">
              ৬ষ্ঠ — ১০ম শ্রেণি (Class 6th – 10th)
            </div>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">মাধ্যমিক স্তরের সকল শ্রেণি সাপোর্টেড</p>
          </div>
        </div>

        {/* Exam Names Configuration */}
        <div className="space-y-3 pt-2">
          <div className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-slate-400" /> পরীক্ষার নামসমূহ
          </div>
          <div className="space-y-2">
            {(Array.isArray(examNames) ? examNames : []).map((name, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-black flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    const updated = [...examNames];
                    updated[idx] = e.target.value;
                    setExamNames(updated);
                  }}
                  className="flex-1 px-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm font-bold text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:border-[#0B5D3B] dark:focus:border-emerald-400 focus:ring-2 focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25 outline-none transition-all"
                />
                {examNames.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setExamNames(examNames.filter((_, i) => i !== idx))}
                    className="p-2 text-rose-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setExamNames([...examNames, ''])}
              className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 mt-1 transition-colors"
            >
              <Zap className="w-3.5 h-3.5" /> নতুন পরীক্ষা যোগ করুন
            </button>
          </div>
        </div>

        {/* Grading System Info */}
        <div className="p-4 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 rounded-xl space-y-2">
          <div className="text-[11px] font-black text-emerald-800 dark:text-emerald-200 uppercase tracking-wider flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5" /> গ্রেডিং সিস্টেম (NCTB)
          </div>
          <div className="grid grid-cols-5 gap-1.5 text-[10px] font-bold">
            {[
              { grade: 'A+', range: '৮০-১০০', gpa: '৫.০০', color: 'bg-emerald-600' },
              { grade: 'A', range: '৭০-৭৯', gpa: '৪.০০', color: 'bg-blue-600' },
              { grade: 'A-', range: '৬০-৬৯', gpa: '৩.৫০', color: 'bg-indigo-600' },
              { grade: 'B', range: '৫০-৫৯', gpa: '৩.০০', color: 'bg-amber-600' },
              { grade: 'F', range: '০-৩২', gpa: '০.০০', color: 'bg-rose-600' },
            ].map((g) => (
              <div key={g.grade} className="text-center p-2 bg-white dark:bg-slate-900 rounded-lg border border-emerald-100 dark:border-emerald-800/60">
                <div className={`inline-block px-2 py-0.5 ${g.color} text-white rounded-md text-[9px] font-black mb-1`}>{g.grade}</div>
                <div className="text-slate-600 dark:text-slate-400">{g.range}</div>
                <div className="text-emerald-700 dark:text-emerald-300 font-mono">{g.gpa}</div>
              </div>
            ))}
          </div>
        </div>
      </SettingsCard>

      {/* Online Admission Form Portal Toggle */}
      <SettingsCard
        title={currentLang === 'en' ? 'Online Admission Form Control' : 'অনলাইন ভর্তি আবেদন পোর্টাল নিয়ন্ত্রণ'}
        subtitle={
          currentLang === 'en'
            ? 'Turn online admission form ON or OFF for public applicants'
            : 'সর্বসাধারণ ও অভিভাবকদের জন্য অনলাইন ভর্তি আবেদন ফরম চালু বা বন্ধ রাখুন'
        }
        icon={<UserPlus className="w-5 h-5" />}
        iconBg="bg-amber-50"
        iconColor="text-amber-600"
        badge={
          <span
            className={`px-3 py-1 rounded-full text-xs font-black flex items-center gap-1.5 ${
              formData.onlineAdmissionEnabled !== false
                ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800/60'
                : 'bg-rose-100 dark:bg-rose-900/40 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-800/60'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${formData.onlineAdmissionEnabled !== false ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></span>
            {formData.onlineAdmissionEnabled !== false
              ? currentLang === 'en'
                ? 'Portal Active (ON)'
                : 'পোর্টাল চালু'
              : currentLang === 'en'
                ? 'Portal Closed (OFF)'
                : 'পোর্টাল বন্ধ'}
          </span>
        }
      >
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">
                {currentLang === 'en' ? 'Public Online Admission Form Status' : 'অনলাইন ভর্তি ফরম স্ট্যাটাস'}
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 max-w-xl leading-relaxed">
                {formData.onlineAdmissionEnabled !== false
                  ? currentLang === 'en'
                    ? 'Online admission is OPEN. Applicants can submit admission forms directly at /admission.'
                    : 'অনলাইন ভর্তি আবেদন বর্তমানে চালু আছে। যেকোনো অভিভাবক বা শিক্ষার্থী সরাসরি অনলাইনে ভর্তি ফরম পূরণ করতে পারবেন।'
                  : currentLang === 'en'
                    ? 'Online admission is CLOSED. Visiting /admission will show a closed notice with school contact info.'
                    : 'অনলাইন ভর্তি আবেদন বর্তমানে বন্ধ রয়েছে। /admission পেজে গেলে আবেদন স্থগিতের নোটিশ প্রদর্শিত হবে।'}
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const updated = {
                    ...formData,
                    onlineAdmissionEnabled: formData.onlineAdmissionEnabled === false ? true : false,
                  };
                  setFormData(updated);
                  settingsService.updateSettings({ onlineAdmissionEnabled: updated.onlineAdmissionEnabled });
                }}
                className={`relative inline-flex h-7 w-14 items-center rounded-full transition-colors focus:outline-none cursor-pointer ${
                  formData.onlineAdmissionEnabled !== false ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-slate-900 transition-transform shadow-md ${
                    formData.onlineAdmissionEnabled !== false ? 'translate-x-8' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-bold">
              {currentLang === 'en' ? 'Public Form URL:' : 'পাবলিক ফরম লিংক:'}{' '}
              <Link href="/admission" target="_blank" className="text-indigo-600 dark:text-indigo-400 font-mono font-bold hover:underline">
                /admission ↗
              </Link>
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              {formData.onlineAdmissionEnabled !== false ? '✅ নতুন আবেদন গ্রহণ চলছে' : '⛔ আবেদন গ্রহণ বন্ধ'}
            </span>
          </div>
        </div>
      </SettingsCard>
    </>
  );
}

export function SmsGatewaySettingsTab() {
  const [pgConfig, setPgConfig] = useState<PaymentGatewayConfig>(() => paymentGatewayService.getConfig());
  const [pgSavedAlert, setPgSavedAlert] = useState(false);

  return (
    <>
      {/* Unified Professional Active SMS v2 + Voice Call v1 Command Studio */}
      <SmsGatewayCommandPanel showBackendUrlField={true} />

      {/* Online Payment Gateway Settings (bKash / Nagad / SSLCommerz) */}
      <SettingsCard
        title="অনলাইন পেমেন্ট গেটওয়ে (bKash / Nagad / SSLCommerz)"
        subtitle="অভিভাবক মোবাইল অ্যাপ ও ফি কালেকশনের জন্য গেটওয়ে মার্চেন্ট ও স্যান্ডবক্স কনফিগারেশন"
        icon={<Zap className="w-5 h-5" />}
        iconBg="bg-indigo-50"
        iconColor="text-indigo-600"
      >
        <div className="space-y-4">
          {pgSavedAlert && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> অনলাইন পেমেন্ট গেটওয়ে সেটিংস সংরক্ষিত হয়েছে!
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
              <label className="flex items-center justify-between text-xs font-black text-slate-800 dark:text-white cursor-pointer">
                <span>bKash পেমেন্ট সক্রিয়</span>
                <input
                  type="checkbox"
                  checked={pgConfig.bKashEnabled}
                  onChange={(e) => setPgConfig({ ...pgConfig, bKashEnabled: e.target.checked })}
                />
              </label>
              <FormInput
                label="bKash মার্চেন্ট / এজেন্ট নম্বর"
                value={pgConfig.bKashMerchantNo}
                onChange={(val) => setPgConfig({ ...pgConfig, bKashMerchantNo: val })}
                placeholder="01XXXXXXXXX"
                mono
              />
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
              <label className="flex items-center justify-between text-xs font-black text-slate-800 dark:text-white cursor-pointer">
                <span>Nagad পেমেন্ট সক্রিয়</span>
                <input
                  type="checkbox"
                  checked={pgConfig.nagadEnabled}
                  onChange={(e) => setPgConfig({ ...pgConfig, nagadEnabled: e.target.checked })}
                />
              </label>
              <FormInput
                label="Nagad মার্চেন্ট নম্বর"
                value={pgConfig.nagadMerchantNo}
                onChange={(val) => setPgConfig({ ...pgConfig, nagadMerchantNo: val })}
                placeholder="01XXXXXXXXX"
                mono
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-xs font-bold text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pgConfig.sslEnabled}
                  onChange={(e) => setPgConfig({ ...pgConfig, sslEnabled: e.target.checked })}
                />
                SSLCommerz গেটওয়ে সক্রিয় রাখুন
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pgConfig.sandboxMode}
                  onChange={(e) => setPgConfig({ ...pgConfig, sandboxMode: e.target.checked })}
                />
                Sandbox / টেস্ট মোড চালু
              </label>
            </div>

            <button
              type="button"
              onClick={() => {
                paymentGatewayService.saveConfig(pgConfig);
                setPgSavedAlert(true);
                setTimeout(() => setPgSavedAlert(false), 3500);
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> গেটওয়ে সেটিংস সেভ করুন
            </button>
          </div>
        </div>
      </SettingsCard>
    </>
  );
}

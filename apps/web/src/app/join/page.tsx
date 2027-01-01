'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Home,
  Printer,
  QrCode,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { buildApiUrl } from '@/lib/apiOrigin';
import { settingsService } from '@/services/settingsService';
import { validateQrJoinSubmission } from '@/lib/studentPortalUtils';

const GRADES = [
  { id: '6th', labelBn: '৬ষ্ঠ শ্রেণি' },
  { id: '7th', labelBn: '৭ম শ্রেণি' },
  { id: '8th', labelBn: '৮ম শ্রেণি' },
  { id: '9th', labelBn: '৯ম শ্রেণি' },
  { id: '10th', labelBn: '১০ম শ্রেণি' },
];

function JoinPortalInner() {
  const searchParams = useSearchParams();
  const urlKey = searchParams?.get('key') || '';
  const showPosterMode = searchParams?.get('poster') === '1';

  const [schoolName, setSchoolName] = useState('বরইতলী উচ্চ বিদ্যালয়');
  const [joinEnabled, setJoinEnabled] = useState(true);
  const [posterOpen, setPosterOpen] = useState(showPosterMode);
  const [qrDataUrl, setQrDataUrl] = useState('');

  // Form fields
  const [name, setName] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [grade, setGrade] = useState('6th');
  const [section, setSection] = useState('A');
  const [group, setGroup] = useState('বিজ্ঞান');
  const [previousRoll, setPreviousRoll] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
  const [mobile, setMobile] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('ছাত্র');
  const [religion, setReligion] = useState('ইসলাম');
  const [address, setAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedAppId, setSubmittedAppId] = useState<string | null>(null);

  useEffect(() => {
    const localName = settingsService.getSettings().schoolName;
    if (localName) setSchoolName(localName);

    fetch(buildApiUrl('/api/public/join'))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { schoolName?: string; joinEnabled?: boolean } | null) => {
        if (d?.schoolName) setSchoolName(d.schoolName);
        if (typeof d?.joinEnabled === 'boolean') setJoinEnabled(d.joinEnabled);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/join${urlKey ? `?key=${encodeURIComponent(urlKey)}` : ''}`;
    QRCode.toDataURL(shareUrl, { width: 260, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [urlKey]);

  const isUpper = grade === '9th' || grade === '10th';

  const persistLocalPendingQueue = (record: Record<string, unknown>) => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem('sms_online_applications');
      const list = raw ? (JSON.parse(raw) as unknown[]) : [];
      const safeList = Array.isArray(list) ? list : [];
      safeList.unshift(record);
      localStorage.setItem('sms_online_applications', JSON.stringify(safeList));
      import('@/services/firebaseSyncService')
        .then(({ firebaseSyncService }) => {
          firebaseSyncService.syncOnlineApplicationToCloud(record).catch(() => {});
        })
        .catch(() => {});
    } catch {
      // Ignore localStorage quota errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const payload = {
      name,
      nameEn,
      grade,
      section,
      group: isUpper ? group : 'সাধারণ',
      previousRoll,
      fatherName,
      motherName,
      mobile,
      dob,
      gender,
      religion,
      address,
      qrKey: urlKey,
    };

    const localCheck = validateQrJoinSubmission(payload, { joinEnabled });
    if (!localCheck.valid || !localCheck.record) {
      setErrorMsg(localCheck.error || 'তথ্য যাচাই করুন।');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(buildApiUrl('/api/public/join'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          appId?: string;
          record?: Record<string, unknown>;
        };
        const savedRecord = data.record || localCheck.record;
        persistLocalPendingQueue(savedRecord);
        setSubmittedAppId(String(data.appId || savedRecord.appId));
        return;
      }

      if (res.status === 400 || res.status === 429) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(data.error || 'আবেদন জমা দেওয়া যায়নি।');
        return;
      }

      // Offline / dev fallback
      persistLocalPendingQueue(localCheck.record);
      setSubmittedAppId(String(localCheck.record.appId));
    } catch {
      persistLocalPendingQueue(localCheck.record);
      setSubmittedAppId(String(localCheck.record.appId));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 flex items-center justify-between print:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shrink-0">
            <QrCode className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-black truncate">{schoolName}</h1>
            <p className="text-[11px] font-semibold text-slate-500 truncate">
              QR দ্রুত শিক্ষার্থী তথ্য নিবন্ধন (অ্যাডমিন অনুমোদন সাপেক্ষে)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setPosterOpen((v) => !v)}
            className="h-8 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>QR পোস্টার</span>
          </button>
          <Link
            href="/"
            className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1"
          >
            <Home className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">হোম</span>
          </Link>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-4 sm:p-6 space-y-5">
        {posterOpen && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border-2 border-[#0B5D3B] p-6 text-center space-y-3 shadow-sm">
            <h2 className="text-xl font-black">{schoolName}</h2>
            <p className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-300">
              মোবাইল ক্যামেরায় নিচের QR কোড স্ক্যান করে শিক্ষার্থী নিবন্ধন ফরম পূরণ করুন
            </p>
            {qrDataUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrDataUrl}
                alt="QR Join Poster"
                className="w-52 h-52 mx-auto rounded-xl border border-slate-200 p-2 bg-white"
              />
            )}
            <div className="pt-1 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="h-9 px-4 rounded-xl bg-[#0B5D3B] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>A4 পোস্টার প্রিন্ট করুন</span>
              </button>
            </div>
          </div>
        )}

        {submittedAppId ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-300 dark:border-emerald-800 p-6 text-center space-y-3 print:hidden">
            <CheckCircle2 className="w-11 h-11 text-[#0B5D3B] mx-auto" />
            <h2 className="text-lg font-black">নিবন্ধন তথ্য সফলভাবে জমা হয়েছে!</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              আপনার ট্র্যাকিং আইডি: <strong className="font-mono text-sm text-[#0B5D3B]">{submittedAppId}</strong>
            </p>
            <p className="text-xs text-slate-500">
              বিদ্যালয় কর্তৃপক্ষ যাচাই ও অনুমোদন করার পর চূড়ান্ত শিক্ষার্থী তালিকায় যুক্ত হবে।
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmittedAppId(null);
                setName('');
                setPreviousRoll('');
              }}
              className="h-9 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
            >
              আরেকজন শিক্ষার্থীর তথ্য দিন
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 text-xs print:hidden"
          >
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <ShieldCheck className="w-4 h-4 text-[#0B5D3B]" />
              <span className="font-black text-sm">শিক্ষার্থীর তথ্য পূরণ করুন</span>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 text-rose-800 dark:text-rose-200 font-bold">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label htmlFor="join-name" className="form-label">শিক্ষার্থীর নাম (বাংলা / English) *</label>
                <input
                  id="join-name"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="পূর্ণ নাম"
                  className="form-input form-input-compact"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="join-name-en" className="form-label">নাম (ইংরেজি বড় হাতের — ঐচ্ছিক)</label>
                <input
                  id="join-name-en"
                  autoComplete="name"
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                  placeholder="STUDENT NAME"
                  className="form-input form-input-compact uppercase"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="join-grade" className="form-label">শ্রেণি *</label>
                <select
                  id="join-grade"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  className="form-select form-select-compact"
                >
                  {GRADES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.labelBn}
                    </option>
                  ))}
                </select>
              </div>

              {isUpper ? (
                <div className="space-y-1">
                  <label htmlFor="join-group" className="form-label">বিভাগ *</label>
                  <select
                    id="join-group"
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                    className="form-select form-select-compact"
                  >
                    <option value="বিজ্ঞান">বিজ্ঞান</option>
                    <option value="মানবিক">মানবিক</option>
                    <option value="ব্যবসায় শিক্ষা">ব্যবসায় শিক্ষা</option>
                  </select>
                </div>
              ) : (
                <div className="space-y-1">
                  <label htmlFor="join-section" className="form-label">শাখা</label>
                  <select
                    id="join-section"
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="form-select form-select-compact"
                  >
                    <option value="A">শাখা A (ক)</option>
                    <option value="B">শাখা B (খ)</option>
                    <option value="C">শাখা C (গ)</option>
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="join-father" className="form-label">পিতা / অভিভাবকের নাম *</label>
                <input
                  id="join-father"
                  required
                  value={fatherName}
                  onChange={(e) => setFatherName(e.target.value)}
                  className="form-input form-input-compact"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="join-mother" className="form-label">মাতার নাম</label>
                <input
                  id="join-mother"
                  value={motherName}
                  onChange={(e) => setMotherName(e.target.value)}
                  className="form-input form-input-compact"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="join-mobile" className="form-label">অভিভাবকের মোবাইল (১১ ডিজিট) *</label>
                <input
                  id="join-mobile"
                  required
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="form-input form-input-compact font-mono"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="join-prev-roll" className="form-label">বর্তমান/পূর্বের রোল (থাকলে)</label>
                <input
                  id="join-prev-roll"
                  inputMode="numeric"
                  value={previousRoll}
                  onChange={(e) => setPreviousRoll(e.target.value)}
                  placeholder="যেমন: 12"
                  className="form-input form-input-compact font-mono tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="join-dob" className="form-label">জন্মতারিখ</label>
                <input
                  id="join-dob"
                  type="date"
                  autoComplete="bday"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="form-input form-input-compact"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label htmlFor="join-gender" className="form-label">লিঙ্গ</label>
                  <select
                    id="join-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="form-select form-select-compact"
                  >
                    <option value="ছাত্র">ছাত্র</option>
                    <option value="ছাত্রী">ছাত্রী</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="join-religion" className="form-label">ধর্ম</label>
                  <select
                    id="join-religion"
                    value={religion}
                    onChange={(e) => setReligion(e.target.value)}
                    className="form-select form-select-compact"
                  >
                    <option value="ইসলাম">ইসলাম</option>
                    <option value="হিন্দু">হিন্দু</option>
                    <option value="বৌদ্ধ">বৌদ্ধ</option>
                    <option value="খ্রিস্টান">খ্রিস্টান</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="join-address" className="form-label">বর্তমান ঠিকানা</label>
              <input
                id="join-address"
                autoComplete="street-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="গ্রাম / পাড়া, ইউনিয়ন, উপজেলা"
                className="form-input form-input-compact"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !joinEnabled}
              className="form-btn-primary w-full"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'জমা হচ্ছে...' : 'অনুমোদনের জন্য তথ্য জমা দিন'}</span>
            </button>
          </form>
        )}
      </main>
    </div>
  );
}

export default function QrJoinPortalPage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-xs font-bold text-slate-400">লোড হচ্ছে...</div>}>
      <JoinPortalInner />
    </Suspense>
  );
}

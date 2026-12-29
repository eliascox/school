'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { School, Printer, ArrowLeft, Globe } from 'lucide-react';
import {
  SchoolSettings,
  getEnglishAddress,
  getEnglishSchoolName,
} from '@/services/settingsService';
import { languageService } from '@/services/languageService';
import {
  resolveAdmissionAddressFields,
  resolveAdmissionGenderCode,
  resolveAdmissionGradeCode,
  resolveAdmissionGroupCode,
  resolveAdmissionSessionLabel,
  splitBirthRegDigits,
} from '@/lib/admissionUtils';
import { normalizeRollDigits, toBanglaDigits } from '@/lib/resultPortalUtils';

export interface AdmissionFormData {
  appId?: string;
  admissionType?: 'new' | 'old';
  session?: string;
  name?: string;
  nameEn?: string;
  grade?: string;
  gradeBn?: string;
  section?: string;
  roll?: string;
  group?: string;
  optionalSubject?: string;
  dob?: string;
  gender?: string;
  religion?: string;
  bloodGroup?: string;
  nationality?: string;
  birthRegNo?: string;
  fatherName?: string;
  fatherNameEn?: string;
  fatherMobile?: string;
  fatherNid?: string;
  fatherOccupation?: string;
  motherName?: string;
  motherNameEn?: string;
  motherMobile?: string;
  motherNid?: string;
  motherOccupation?: string;
  guardian?: string;
  guardianRelation?: string;
  guardianMobile?: string;
  guardianNid?: string;
  guardianDob?: string;
  mobile?: string;
  currentAddress?: string;
  permanentAddress?: string;
  village?: string;
  postOffice?: string;
  upazila?: string;
  district?: string;
  permanentVillage?: string;
  permanentPostOffice?: string;
  permanentUpazila?: string;
  permanentDistrict?: string;
  prevSchoolName?: string;
  prevClass?: string;
  prevRoll?: string;
  prevGpa?: string;
  photo?: string;
  qrCodeUrl?: string;
  isStipend?: boolean;
  appliedAt?: string;
  formFee?: string;
}

interface OfficialAdmissionFormProps {
  data?: AdmissionFormData;
  isBlank?: boolean;
  settings?: SchoolSettings | null;
  onClose?: () => void;
  onPrint?: () => void;
  showOnlineApplyLink?: boolean;
}

const DEFAULT_PUBLIC_ORIGIN = 'https://baraitalihs.vercel.app';

function FormCheckBox({ checked = false, label }: { checked?: boolean; label: string }) {
  return (
    <span className="oaf-cb-item">
      <span className={`oaf-cb ${checked ? 'oaf-cb-checked' : ''}`}>
        {checked ? '✓' : ''}
      </span>
      <span>{label}</span>
    </span>
  );
}

function DottedField({
  label,
  value,
  grow = 1,
  mono = false,
  uppercase = false,
}: {
  label: string;
  value?: string;
  grow?: number;
  mono?: boolean;
  uppercase?: boolean;
}) {
  return (
    <div className="oaf-f" style={{ flex: `${grow} ${grow} 0%` }}>
      <span className="oaf-lbl">{label}</span>
      <span
        className={`oaf-w ${mono ? 'oaf-mono' : ''} ${uppercase ? 'uppercase' : ''}`}
      >
        {value || ''}
      </span>
    </div>
  );
}

export default function OfficialAdmissionForm({
  data,
  isBlank = false,
  settings,
  onClose,
  onPrint,
  showOnlineApplyLink = false,
}: OfficialAdmissionFormProps) {
  const [formLang, setFormLang] = useState<'bn' | 'en'>(() => languageService.getLanguage());
  const [autoQrUrl, setAutoQrUrl] = useState<string>('');
  const [logoFailed, setLogoFailed] = useState<boolean>(false);

  useEffect(() => {
    return languageService.subscribe((next) => setFormLang(next));
  }, []);

  const isEn = formLang === 'en';

  const hasConfiguredSchool = Boolean(settings?.schoolName?.trim());
  const schoolName = isEn
    ? getEnglishSchoolName(settings, 'Baraitali High School')
    : settings?.schoolName?.trim() || 'বরইতলী উচ্চ বিদ্যালয়';
  const schoolAddress = isEn
    ? getEnglishAddress(settings, "Baraitali, Chakaria, Cox's Bazar")
    : settings?.address?.trim() || 'বরইতলী, চকরিয়া, কক্সবাজার';
  const eiin = settings?.eiin?.trim() || (hasConfiguredSchool ? '' : '106184');
  const estdYear = settings?.estdYear?.trim() || '';
  const phone = settings?.phone?.trim() || (hasConfiguredSchool ? '' : '01812000109');
  const websiteOrigin = useMemo(() => {
    const raw = settings?.website?.trim();
    if (raw && /^https?:\/\//i.test(raw)) {
      return raw.replace(/\/+$/, '');
    }
    return DEFAULT_PUBLIC_ORIGIN;
  }, [settings?.website]);
  const onlineApplyUrl = `${websiteOrigin}/admission`;
  const schoolLogo = !logoFailed ? settings?.schoolLogo || '/logo.png' : '';

  const qrTarget = !isBlank && data?.appId ? data.appId : onlineApplyUrl;
  const effectiveQrUrl = data?.qrCodeUrl || autoQrUrl;

  useEffect(() => {
    if (data?.qrCodeUrl) return;
    let active = true;
    QRCode.toDataURL(qrTarget, {
      margin: 1,
      width: 140,
      color: { dark: '#12307e', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setAutoQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [data?.qrCodeUrl, qrTarget]);

  const handlePrint = () => {
    if (onPrint) {
      onPrint();
    } else if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const sessionLabel = resolveAdmissionSessionLabel(data?.session, isEn);
  const gradeCode = isBlank ? '' : resolveAdmissionGradeCode(data?.grade || data?.gradeBn);
  const groupCode = isBlank ? '' : resolveAdmissionGroupCode(data?.group);
  const genderCode = isBlank ? '' : resolveAdmissionGenderCode(data?.gender);
  const admissionType = isBlank ? '' : data?.admissionType || 'new';
  const birthRegBoxes = useMemo(
    () => splitBirthRegDigits(isBlank ? '' : data?.birthRegNo, 17),
    [isBlank, data?.birthRegNo]
  );
  const addressFields = useMemo(
    () => resolveAdmissionAddressFields(data, isBlank),
    [data, isBlank]
  );

  const formattedDate = useMemo(() => {
    if (isBlank) return '';
    const d = data?.appliedAt ? new Date(data.appliedAt) : new Date();
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(isEn ? 'en-GB' : 'bn-BD');
  }, [isBlank, data?.appliedAt, isEn]);

  const formattedRoll = useMemo(() => {
    if (isBlank || !data?.roll) return '';
    if (data.roll === 'অপেক্ষমাণ' || data.roll.toLowerCase() === 'pending') return '';
    return isEn ? data.roll : toBanglaDigits(data.roll);
  }, [isBlank, data?.roll, isEn]);

  const prevClassOrGpa = useMemo(() => {
    if (isBlank) return '';
    return [data?.prevClass, data?.prevGpa].filter(Boolean).join(' / ');
  }, [isBlank, data?.prevClass, data?.prevGpa]);

  const classOptions: Array<{ code: '6th' | '7th' | '8th' | '9th' | '10th'; bn: string; en: string }> = [
    { code: '6th', bn: '৬ষ্ঠ', en: '6' },
    { code: '7th', bn: '৭ম', en: '7' },
    { code: '8th', bn: '৮ম', en: '8' },
    { code: '9th', bn: '৯ম', en: '9' },
    { code: '10th', bn: '১০ম', en: '10' },
  ];

  const groupOptions: Array<{ code: 'science' | 'business' | 'humanities' | 'general'; bn: string; en: string }> = [
    { code: 'science', bn: 'বিজ্ঞান', en: 'Science' },
    { code: 'business', bn: 'ব্যবসায় শিক্ষা', en: 'Business' },
    { code: 'humanities', bn: 'মানবিক', en: 'Humanities' },
    { code: 'general', bn: 'সাধারণ', en: 'General' },
  ];

  const val = (v?: string | null) => (isBlank ? '' : (v || '').trim());
  const nationalityVal = isBlank
    ? ''
    : data?.nationality?.trim() || (isEn ? 'Bangladeshi' : 'বাংলাদেশী');

  const thirdGuardianExtraLabel =
    !isBlank && (data?.section || data?.optionalSubject)
      ? isEn
        ? 'Sec / 4th Sub.:'
        : 'শাখা / ৪র্থ বিষয়:'
      : isEn
      ? 'Date of birth:'
      : 'জন্ম তারিখ:';
  const thirdGuardianExtraValue =
    !isBlank && (data?.section || data?.optionalSubject)
      ? [
          data?.section ? (isEn ? `Sec ${data.section}` : `শাখা ${data.section}`) : '',
          data?.optionalSubject || '',
        ]
          .filter(Boolean)
          .join(' • ')
      : val(data?.guardianDob);

  return (
    <div className="w-full print:w-full print:m-0 print:p-0">
      {/* ─── DEDICATED A4 SINGLE-PAGE PRINT & SCREEN STYLES ─── */}
      <style>{`
        @page {
          size: A4 portrait;
          margin: 0mm !important;
        }
        .oaf-stage {
          background: linear-gradient(135deg, #eef2fb 0%, #f7f8fc 52%, #fbf7ea 100%);
        }
        .oaf-page {
          position: relative;
          width: 210mm;
          min-height: 297mm;
          margin: 0 auto;
          background: #ffffff;
          color: #1e293b;
          padding: 9.5mm 11.5mm 8.5mm;
          box-sizing: border-box;
          box-shadow: 0 12px 34px -8px rgba(18, 48, 126, 0.18), 0 2px 8px rgba(15, 23, 42, 0.08);
          overflow: hidden;
          display: flex;
          flex-direction: column;
          font-size: 12.2px;
          line-height: 1.3;
        }
        .oaf-watermark {
          position: absolute;
          top: 52%;
          left: 50%;
          transform: translate(-50%, -50%);
          width: 375px;
          height: 375px;
          opacity: 0.06;
          pointer-events: none;
          z-index: 0;
          object-fit: contain;
        }
        .oaf-content {
          position: relative;
          z-index: 1;
          display: flex;
          flex-direction: column;
          flex: 1;
        }
        .oaf-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }
        .oaf-logo-box {
          width: 78px;
          height: 78px;
          flex: 0 0 78px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .oaf-header-center {
          flex: 1;
          text-align: center;
          min-width: 0;
        }
        .oaf-inst-name {
          font-size: 22.5px;
          font-weight: 800;
          color: #12307e;
          letter-spacing: 0.35px;
          line-height: 1.15;
          margin: 0;
        }
        .oaf-inst-meta {
          font-size: 11.2px;
          color: #3f4b66;
          margin-top: 2px;
          font-weight: 500;
        }
        .oaf-qr-box {
          width: 78px;
          flex: 0 0 78px;
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .oaf-qr-frame {
          width: 66px;
          height: 66px;
          border: 1px solid #1b46b4;
          border-radius: 4px;
          padding: 2px;
          background: #ffffff;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .oaf-qr-caption {
          font-size: 8.5px;
          color: #4b5b85;
          font-weight: 600;
          margin-top: 2px;
          text-align: center;
          line-height: 1.1;
        }
        .oaf-banner {
          background: #12307e;
          color: #ffffff;
          border-radius: 4px;
          padding: 5px 12px 4.5px;
          margin: 7px 0 6px;
          text-align: center;
          display: flex;
          align-items: baseline;
          justify-content: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        .oaf-banner-title {
          font-size: 14.5px;
          font-weight: 800;
          letter-spacing: 0.6px;
        }
        .oaf-banner-sub {
          font-size: 11.5px;
          color: #dbe4fb;
          font-weight: 500;
        }
        .oaf-top-block {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 4px;
        }
        .oaf-top-left {
          flex: 1;
          min-width: 0;
        }
        .oaf-photo-box {
          width: 30mm;
          height: 35mm;
          flex: 0 0 30mm;
          border: 1.5px dashed #1b46b4;
          border-radius: 4px;
          background: #fafcff;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
          text-align: center;
          padding: 4px;
          color: #4b5b85;
          font-size: 9.8px;
          font-weight: 600;
          line-height: 1.3;
        }
        .oaf-sec-title {
          border-left: 4px solid #ffc83d;
          padding-left: 7px;
          border-bottom: 1.5px solid #1b46b4;
          padding-bottom: 2px;
          margin: 6px 0 3.5px;
          font-size: 12.8px;
          font-weight: 700;
          color: #12307e;
          display: flex;
          align-items: baseline;
          gap: 5px;
        }
        .oaf-sec-sub {
          font-size: 11px;
          font-weight: 500;
          color: #4b5b85;
        }
        .oaf-row {
          display: flex;
          align-items: flex-end;
          gap: 10px;
          min-height: 7.4mm;
          margin-bottom: 0.6mm;
        }
        .oaf-f {
          display: flex;
          align-items: flex-end;
          gap: 5px;
          min-width: 0;
        }
        .oaf-lbl {
          color: #33416b;
          font-size: 11.8px;
          font-weight: 600;
          white-space: nowrap;
          flex: 0 0 auto;
          padding-bottom: 1px;
        }
        .oaf-sub-lbl {
          color: #1b46b4;
          font-size: 11.8px;
          font-weight: 700;
          white-space: nowrap;
          flex: 0 0 auto;
          padding-bottom: 1px;
        }
        .oaf-w {
          flex: 1;
          min-width: 18px;
          border-bottom: 1px dotted #6b7aa6;
          min-height: 5.8mm;
          padding: 0 3px 1px;
          font-size: 12px;
          font-weight: 700;
          color: #0f172a;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .oaf-mono {
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 11.5px;
          letter-spacing: 0.2px;
        }
        .oaf-cb-group {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 11px;
          padding-bottom: 1px;
        }
        .oaf-cb-item {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 11.8px;
          font-weight: 600;
          color: #1e293b;
          white-space: nowrap;
        }
        .oaf-cb {
          width: 12px;
          height: 12px;
          border: 1.3px solid #12307e;
          border-radius: 2px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 9.5px;
          font-weight: 900;
          line-height: 1;
          background: #ffffff;
          color: #12307e;
          flex-shrink: 0;
        }
        .oaf-cb-checked {
          background: #12307e;
          color: #ffffff;
        }
        .oaf-digits {
          display: inline-flex;
          align-items: center;
        }
        .oaf-digits span {
          width: 6.1mm;
          height: 6.1mm;
          border: 1px solid #6b7aa6;
          margin-left: -1px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 11.5px;
          font-weight: 700;
          color: #0f172a;
          background: #ffffff;
        }
        .oaf-digits span:first-child {
          margin-left: 0;
        }
        .oaf-notice {
          background: #fffaeb;
          border: 1px solid #f0c24a;
          border-left: 4px solid #e0a100;
          border-radius: 4px;
          padding: 5px 9px;
          margin-top: 6px;
          font-size: 11px;
          color: #292524;
        }
        .oaf-notice-title {
          font-weight: 700;
          color: #12307e;
          margin-bottom: 2px;
        }
        .oaf-notice-list {
          display: flex;
          flex-wrap: wrap;
          gap: 2px 14px;
          font-weight: 600;
        }
        .oaf-office {
          background: #f7f9ff;
          border: 1px solid #c9d4ef;
          border-radius: 4px;
          padding: 3px 9px 5px;
          margin-top: 5.5px;
        }
        .oaf-office-title {
          font-size: 10.5px;
          font-weight: 700;
          color: #4b5b85;
          margin-bottom: 1px;
        }
        .oaf-bottom {
          margin-top: auto;
          padding-top: 7mm;
        }
        .oaf-signatures {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 14px;
        }
        .oaf-sig-col {
          border-top: 1px solid #12307e;
          padding-top: 3px;
          text-align: center;
          font-size: 10.5px;
          font-weight: 600;
          color: #1e293b;
          line-height: 1.25;
        }
        .oaf-footer {
          margin-top: 4mm;
          padding-top: 3px;
          border-top: 1px solid #d6e0f7;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          font-size: 9px;
          color: #5b6780;
        }
        @media print {
          html, body {
            margin: 0mm !important;
            padding: 0mm !important;
            background: #ffffff !important;
            color: #000000 !important;
            width: 210mm !important;
            height: 297mm !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print\\:hidden,
          header,
          aside,
          nav,
          .print-hide {
            display: none !important;
          }
          .oaf-stage {
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            border: none !important;
            border-radius: 0 !important;
            overflow: visible !important;
          }
          .oaf-page {
            width: 210mm !important;
            height: 297mm !important;
            min-height: 297mm !important;
            max-height: 297mm !important;
            margin: 0 !important;
            box-shadow: none !important;
            border: none !important;
            page-break-after: auto !important;
            break-after: auto !important;
          }
        }
      `}</style>

      {/* ─── CLEAN SCREEN-ONLY ACTION BAR ─── */}
      <div className="print:hidden mb-4 flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-slate-900 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center gap-2">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition cursor-pointer"
            >
              <ArrowLeft size={15} />
              <span>{isEn ? 'Back' : 'ফিরে যান'}</span>
            </button>
          )}
          <span className="hidden sm:inline text-xs font-bold text-slate-500 dark:text-slate-400">
            {isBlank
              ? isEn
                ? 'A4 Blank Admission Form'
                : 'A4 ফাঁকা ভর্তি আবেদন ফরম'
              : isEn
              ? 'Official A4 Admission Form'
              : 'অফিশিয়াল A4 ভর্তি ফরম'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Language Switch for the Printable A4 Sheet */}
          <div
            role="group"
            aria-label={isEn ? 'Form Language' : 'ফরমের ভাষা'}
            className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              onClick={() => setFormLang('bn')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                !isEn
                  ? 'bg-[#12307e] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setFormLang('en')}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                isEn
                  ? 'bg-[#12307e] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              English
            </button>
          </div>

          {showOnlineApplyLink && isBlank && (
            <Link
              href="/admission"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs font-extrabold transition"
            >
              <Globe size={14} />
              <span>{isEn ? 'Apply Online' : 'অনলাইনে আবেদন'}</span>
            </Link>
          )}

          <button
            type="button"
            onClick={handlePrint}
            className="min-h-[38px] inline-flex items-center gap-2 px-4 py-1.5 rounded-xl bg-[#12307e] hover:bg-[#0d2461] text-white text-xs font-extrabold shadow-sm transition active:scale-[0.98] cursor-pointer"
          >
            <Printer size={15} />
            <span>{isEn ? 'Print / Save PDF' : 'প্রিন্ট / PDF ডাউনলোড'}</span>
          </button>
        </div>
      </div>

      {/* ─── SOFT PASTEL SCREEN PREVIEW STAGE + EXACT 210×297MM A4 SHEET ─── */}
      <div className="oaf-stage rounded-2xl p-3 sm:p-6 overflow-x-auto print:overflow-visible print:p-0 print:rounded-none">
        <div className="oaf-page">
          {/* Faint Centered School Emblem Watermark */}
          {schoolLogo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={schoolLogo} alt="" aria-hidden="true" className="oaf-watermark" />
          )}

          <div className="oaf-content">
            {/* ── 1. THREE-COLUMN OFFICIAL HEADER ── */}
            <div className="oaf-header">
              <div className="oaf-logo-box">
                {schoolLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={schoolLogo}
                    alt={schoolName}
                    onError={() => setLogoFailed(true)}
                    className="w-[74px] h-[74px] object-contain"
                  />
                ) : (
                  <School size={42} className="text-[#12307e]" />
                )}
              </div>

              <div className="oaf-header-center">
                <div className={`oaf-inst-name ${isEn ? 'uppercase' : ''}`}>{schoolName}</div>
                <div className="oaf-inst-meta">{schoolAddress}</div>
                <div className="oaf-inst-meta">
                  {[
                    eiin ? `EIIN: ${isEn ? normalizeRollDigits(eiin) : toBanglaDigits(eiin)}` : '',
                    estdYear
                      ? isEn
                        ? `Estd: ${normalizeRollDigits(estdYear)}`
                        : `স্থাপিত: ${toBanglaDigits(estdYear)}`
                      : '',
                    phone
                      ? `${isEn ? 'Mobile' : 'মোবাইল'}: ${
                          isEn ? normalizeRollDigits(phone) : toBanglaDigits(phone)
                        }`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' | ')}
                </div>
              </div>

              <div className="oaf-qr-box">
                <div className="oaf-qr-frame">
                  {effectiveQrUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={effectiveQrUrl}
                      alt={isEn ? 'Online admission QR code' : 'অনলাইন ভর্তি QR কোড'}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[9px] text-slate-400 font-bold">QR</span>
                  )}
                </div>
                <span className="oaf-qr-caption">
                  {!isBlank && data?.appId
                    ? isEn
                      ? 'Application ID'
                      : 'আবেদন যাচাই'
                    : isEn
                    ? 'Apply online'
                    : 'অনলাইনে আবেদন'}
                </span>
              </div>
            </div>

            {/* ── 2. NAVY TITLE BANNER ── */}
            <div className="oaf-banner">
              <span className="oaf-banner-title">
                {isEn ? 'ADMISSION APPLICATION FORM' : 'ভর্তি আবেদন ফরম'}
              </span>
              <span className="oaf-banner-sub">
                — {isEn ? `Academic Year ${sessionLabel}` : `শিক্ষাবর্ষ ${sessionLabel}`}
              </span>
            </div>

            {/* ── 3. TOP META BLOCK + RIGHT PASSPORT PHOTO FRAME ── */}
            <div className="oaf-top-block">
              <div className="oaf-top-left">
                <div className="oaf-row">
                  <div className="oaf-f" style={{ flex: '1 1 0%' }}>
                    <span className="oaf-lbl">{isEn ? 'Type:' : 'ধরন:'}</span>
                    <div className="oaf-cb-group">
                      <FormCheckBox
                        checked={admissionType === 'new'}
                        label={isEn ? 'New admission' : 'নতুন ভর্তি'}
                      />
                      <FormCheckBox
                        checked={admissionType === 'old'}
                        label={isEn ? 'Old student' : 'পুরাতন শিক্ষার্থী'}
                      />
                    </div>
                  </div>
                </div>

                <div className="oaf-row">
                  <div className="oaf-f" style={{ flex: '1 1 0%' }}>
                    <span className="oaf-lbl">{isEn ? 'Class:' : 'শ্রেণি:'}</span>
                    <div className="oaf-cb-group">
                      {classOptions.map((c) => (
                        <FormCheckBox
                          key={c.code}
                          checked={gradeCode === c.code}
                          label={isEn ? c.en : c.bn}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="oaf-row">
                  <div className="oaf-f" style={{ flex: '1 1 0%' }}>
                    <span className="oaf-lbl">
                      {isEn ? 'Group (IX-X):' : 'বিভাগ (৯ম-১০ম):'}
                    </span>
                    <div className="oaf-cb-group">
                      {groupOptions.map((g) => (
                        <FormCheckBox
                          key={g.code}
                          checked={groupCode === g.code}
                          label={isEn ? g.en : g.bn}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="oaf-row">
                  <DottedField
                    label={isEn ? 'Mobile:' : 'মোবাইল:'}
                    value={val(data?.mobile)}
                    mono
                  />
                  <DottedField
                    label={isEn ? 'Date:' : 'তারিখ:'}
                    value={formattedDate}
                    mono
                  />
                </div>
              </div>

              <div className="oaf-photo-box">
                {!isBlank && data?.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={data.photo}
                    alt={data.name || 'Student Photo'}
                    className="w-full h-full object-cover rounded-[2px]"
                  />
                ) : (
                  <div>
                    <div>{isEn ? 'Paste passport' : 'পাসপোর্ট সাইজ'}</div>
                    <div>{isEn ? 'size photo' : 'ছবি লাগান'}</div>
                  </div>
                )}
              </div>
            </div>

            {/* ── 4. SECTION 1: STUDENT'S INFORMATION ── */}
            <div className="oaf-sec-title">
              <span>{isEn ? "Student's information" : 'শিক্ষার্থীর তথ্য'}</span>
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? 'Name (Bangla):' : 'নাম (বাংলায়):'}
                value={val(data?.name)}
              />
            </div>

            <div className="oaf-row">
              <DottedField
                label={
                  isEn
                    ? 'Name (English, CAPITAL letters):'
                    : 'নাম (ইংরেজি, CAPITAL অক্ষরে):'
                }
                value={val(data?.nameEn)}
                uppercase
              />
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? 'Date of birth:' : 'জন্ম তারিখ:'}
                value={val(data?.dob)}
                mono
              />
              <div className="oaf-f" style={{ flex: '1 1 0%' }}>
                <span className="oaf-lbl">{isEn ? 'Gender:' : 'লিঙ্গ:'}</span>
                <div className="oaf-cb-group">
                  <FormCheckBox
                    checked={genderCode === 'male'}
                    label={isEn ? 'Male' : 'ছাত্র'}
                  />
                  <FormCheckBox
                    checked={genderCode === 'female'}
                    label={isEn ? 'Female' : 'ছাত্রী'}
                  />
                </div>
              </div>
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? 'Religion:' : 'ধর্ম:'}
                value={val(data?.religion)}
              />
              <DottedField
                label={isEn ? 'Blood group:' : 'রক্তের গ্রুপ:'}
                value={val(data?.bloodGroup)}
              />
              <DottedField
                label={isEn ? 'Nationality:' : 'জাতীয়তা:'}
                value={nationalityVal}
              />
            </div>

            <div className="oaf-row" style={{ alignItems: 'center', marginTop: '1mm' }}>
              <div className="oaf-f" style={{ flex: '1 1 0%', alignItems: 'center' }}>
                <span className="oaf-lbl">
                  {isEn ? 'Birth reg. no.:' : 'জন্ম নিবন্ধন নং:'}
                </span>
                <div className="oaf-digits" aria-label="17-digit birth registration number">
                  {birthRegBoxes.map((digit, idx) => (
                    <span key={idx}>{digit}</span>
                  ))}
                </div>
              </div>
            </div>

            {/* ── 5. SECTION 2: PARENTS' INFORMATION ── */}
            <div className="oaf-sec-title">
              <span>{isEn ? "Parents' information" : 'পিতা-মাতা ও অভিভাবকের তথ্য'}</span>
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? "Father's name (Bangla):" : 'পিতার নাম (বাংলায়):'}
                value={val(data?.fatherName)}
              />
              <DottedField
                label={isEn ? 'In English:' : 'ইংরেজিতে:'}
                value={val(data?.fatherNameEn)}
                uppercase
              />
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? 'Mobile:' : 'মোবাইল:'}
                value={val(data?.fatherMobile)}
                mono
              />
              <DottedField
                label={isEn ? 'Occupation:' : 'পেশা:'}
                value={val(data?.fatherOccupation)}
              />
              <DottedField
                label={isEn ? 'NID no.:' : 'এনআইডি নং:'}
                value={val(data?.fatherNid)}
                mono
              />
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? "Mother's name (Bangla):" : 'মাতার নাম (বাংলায়):'}
                value={val(data?.motherName)}
              />
              <DottedField
                label={isEn ? 'In English:' : 'ইংরেজিতে:'}
                value={val(data?.motherNameEn)}
                uppercase
              />
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? 'Mobile:' : 'মোবাইল:'}
                value={val(data?.motherMobile)}
                mono
              />
              <DottedField
                label={isEn ? 'Occupation:' : 'পেশা:'}
                value={val(data?.motherOccupation)}
              />
              <DottedField
                label={isEn ? 'NID no.:' : 'এনআইডি নং:'}
                value={val(data?.motherNid)}
                mono
              />
            </div>

            <div className="oaf-row">
              <DottedField
                label={
                  isEn
                    ? 'Guardian (☐ Father ☐ Mother ☐ Other) name:'
                    : 'অভিভাবক (☐ পিতা ☐ মাতা ☐ অন্যান্য) নাম:'
                }
                value={val(data?.guardian || data?.fatherName)}
                grow={2}
              />
              <DottedField
                label={isEn ? 'Relation:' : 'সম্পর্ক:'}
                value={val(data?.guardianRelation)}
                grow={1}
              />
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? 'Guardian mobile:' : 'অভিভাবকের মোবাইল:'}
                value={val(data?.guardianMobile || data?.mobile)}
                mono
              />
              <DottedField
                label={isEn ? 'NID no.:' : 'এনআইডি নং:'}
                value={val(data?.guardianNid)}
                mono
              />
              <DottedField
                label={thirdGuardianExtraLabel}
                value={thirdGuardianExtraValue}
              />
            </div>

            {/* ── 6. SECTION 3: ADDRESS ── */}
            <div className="oaf-sec-title">
              <span>{isEn ? 'Address' : 'ঠিকানা'}</span>
            </div>

            <div className="oaf-row">
              <span className="oaf-sub-lbl">
                {isEn ? 'Present address —' : 'বর্তমান ঠিকানা —'}
              </span>
              <DottedField
                label={isEn ? 'Village/Area:' : 'গ্রাম/এলাকা:'}
                value={addressFields.present.village}
              />
              <DottedField
                label={isEn ? 'Post office:' : 'ডাকঘর:'}
                value={addressFields.present.postOffice}
              />
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? 'Upazila/Thana:' : 'উপজেলা/থানা:'}
                value={addressFields.present.upazila}
              />
              <DottedField
                label={isEn ? 'District:' : 'জেলা:'}
                value={addressFields.present.district}
              />
            </div>

            <div className="oaf-row">
              <span className="oaf-sub-lbl">
                {isEn ? 'Permanent address —' : 'স্থায়ী ঠিকানা —'}
              </span>
              <DottedField
                label={isEn ? 'Village/Area:' : 'গ্রাম/এলাকা:'}
                value={addressFields.permanent.village}
              />
              <DottedField
                label={isEn ? 'Post office:' : 'ডাকঘর:'}
                value={addressFields.permanent.postOffice}
              />
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? 'Upazila/Thana:' : 'উপজেলা/থানা:'}
                value={addressFields.permanent.upazila}
              />
              <DottedField
                label={isEn ? 'District:' : 'জেলা:'}
                value={addressFields.permanent.district}
              />
            </div>

            {/* ── 7. SECTION 4: PREVIOUS INSTITUTION ── */}
            <div className="oaf-sec-title">
              <span>{isEn ? 'Previous institution' : 'পূর্ববর্তী শিক্ষা প্রতিষ্ঠান'}</span>
              <span className="oaf-sec-sub">{isEn ? '(if any)' : '(যদি থাকে)'}</span>
            </div>

            <div className="oaf-row">
              <DottedField
                label={isEn ? 'Institution:' : 'প্রতিষ্ঠানের নাম:'}
                value={val(data?.prevSchoolName)}
                grow={3}
              />
              <DottedField
                label={isEn ? 'Class / GPA:' : 'শ্রেণি / জিপিএ:'}
                value={prevClassOrGpa}
                grow={1.2}
              />
              <DottedField
                label={isEn ? 'Roll:' : 'রোল:'}
                value={val(data?.prevRoll)}
                grow={0.8}
                mono
              />
            </div>

            {/* ── 8. DOCUMENT CHECKLIST NOTICE BOX ── */}
            <div className="oaf-notice">
              <div className="oaf-notice-title">
                {isEn ? 'Bring with this form:' : 'ফরম জমার সময় সাথে আনতে হবে:'}
              </div>
              <div className="oaf-notice-list">
                <span>✓ {isEn ? 'Birth certificate' : 'জন্ম নিবন্ধন সনদ'}</span>
                <span>✓ {isEn ? 'Transfer certificate (TC)' : 'ছাড়পত্র (TC)'}</span>
                <span>✓ {isEn ? "Father's NID" : 'পিতার এনআইডি'}</span>
                <span>✓ {isEn ? "Mother's NID" : 'মাতার এনআইডি'}</span>
                <span>✓ {isEn ? 'Passport size photo (2 copies)' : 'পাসপোর্ট সাইজ ছবি (২ কপি)'}</span>
                {data?.formFee && (
                  <span>
                    ✓ {isEn ? 'Form fee:' : 'ফরম ফি:'} {data.formFee}
                  </span>
                )}
              </div>
            </div>

            {/* ── 9. FOR OFFICE USE BOX ── */}
            <div className="oaf-office">
              <div className="oaf-office-title">
                {isEn ? 'For office use' : 'অফিসের ব্যবহারের জন্য'}
              </div>
              <div className="oaf-row" style={{ minHeight: '6.6mm', marginBottom: 0 }}>
                <DottedField
                  label={isEn ? 'Form no.:' : 'ফরম নং:'}
                  value={val(data?.appId)}
                  mono
                />
                <DottedField label={isEn ? 'Receipt no.:' : 'রসিদ নং:'} value="" mono />
                <DottedField label={isEn ? 'Amount:' : 'পরিমাণ:'} value="" />
                <DottedField
                  label={isEn ? 'Roll:' : 'রোল:'}
                  value={formattedRoll}
                  mono
                />
              </div>
            </div>

            {/* ── 10. FOUR SIGNATURE COLUMNS + INSTITUTIONAL FOOTER ── */}
            <div className="oaf-bottom">
              <div className="oaf-signatures">
                <div className="oaf-sig-col">
                  {isEn ? "Student's signature" : 'শিক্ষার্থীর স্বাক্ষর'}
                </div>
                <div className="oaf-sig-col">
                  {isEn ? "Guardian's signature" : 'অভিভাবকের স্বাক্ষর'}
                </div>
                <div className="oaf-sig-col">
                  {isEn ? "Class teacher's signature" : 'শ্রেণি শিক্ষকের স্বাক্ষর'}
                </div>
                <div className="oaf-sig-col">
                  {isEn
                    ? "Head of institution's signature & seal"
                    : 'প্রধান শিক্ষকের স্বাক্ষর ও সীল'}
                </div>
              </div>

              <div className="oaf-footer">
                <span>
                  {isEn ? 'Apply online:' : 'অনলাইন আবেদন:'} {onlineApplyUrl}
                  {phone
                    ? ` | ${isEn ? 'Contact:' : 'যোগাযোগ:'} ${
                        isEn ? normalizeRollDigits(phone) : toBanglaDigits(phone)
                      }`
                    : ''}
                </span>
                <span>
                  {schoolName} • {isEn ? 'Official Admission Form' : 'অফিশিয়াল ভর্তি ফরম'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

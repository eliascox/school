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

function CheckChoice({
  checked = false,
  label,
  large = false,
}: {
  checked?: boolean;
  label: string;
  large?: boolean;
}) {
  return (
    <span className={`oaf-choice ${large ? 'oaf-choice-lg' : ''}`}>
      <span
        className={`oaf-box ${large ? 'oaf-box-lg' : ''} ${checked ? 'oaf-box-on' : ''}`}
      >
        {checked ? '✓' : ''}
      </span>
      <span>{label}</span>
    </span>
  );
}

function SectionRule({ num, title, note }: { num: string; title: string; note?: string }) {
  return (
    <div className="oaf-sec-head">
      <span className="oaf-sec-num">{num}</span>
      <span className="oaf-sec-label">{title}</span>
      {note && <span className="oaf-sec-note">{note}</span>}
      <span className="oaf-sec-line" aria-hidden="true" />
    </div>
  );
}

function LineField({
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
    <div className="oaf-field" style={{ flex: `${grow} ${grow} 0%` }}>
      <span className="oaf-lbl">{label}</span>
      <span className={`oaf-line ${mono ? 'oaf-mono' : ''} ${uppercase ? 'uppercase' : ''}`}>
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
      width: 120,
      color: { dark: '#0B5D3B', light: '#ffffff' },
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
    return isEn ? normalizeRollDigits(data.roll) : toBanglaDigits(data.roll);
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
    { code: 'business', bn: 'ব্যবসায়', en: 'Business' },
    { code: 'humanities', bn: 'মানবিক', en: 'Humanities' },
    { code: 'general', bn: 'সাধারণ', en: 'General' },
  ];

  const val = (v?: string | null) => (isBlank ? '' : (v || '').trim());
  const nationalityVal = isBlank
    ? ''
    : data?.nationality?.trim() || (isEn ? 'Bangladeshi' : 'বাংলাদেশী');

  const metaLineText = [
    eiin ? `EIIN: ${isEn ? normalizeRollDigits(eiin) : toBanglaDigits(eiin)}` : '',
    estdYear
      ? isEn
        ? `Estd: ${normalizeRollDigits(estdYear)}`
        : `স্থাপিত: ${toBanglaDigits(estdYear)}`
      : '',
    phone
      ? `${isEn ? 'Phone' : 'ফোন'}: ${isEn ? normalizeRollDigits(phone) : toBanglaDigits(phone)}`
      : '',
  ]
    .filter(Boolean)
    .join('  •  ');

  return (
    <div className="w-full print:w-full print:m-0 print:p-0">
      {/* ─── BESPOKE SINGLE-PAGE A4 INSTITUTIONAL STATIONERY CSS ─── */}
      <style>{`
        @page {
          size: A4 portrait;
          margin: 0mm !important;
        }
        .oaf-desk {
          background: #eef2f1;
        }
        .oaf-page {
          position: relative;
          width: 210mm;
          min-height: 297mm;
          margin: 0 auto;
          background: #ffffff;
          color: #1e293b;
          padding: 7.5mm 10.5mm 7mm;
          box-sizing: border-box;
          box-shadow: 0 14px 36px -12px rgba(15, 23, 42, 0.16), 0 1px 4px rgba(15, 23, 42, 0.06);
          overflow: hidden;
          display: flex;
          flex-direction: column;
          font-size: 12.2px;
          line-height: 1.32;
        }
        .oaf-frame {
          position: relative;
          flex: 1;
          border: 1px solid #cbd5e1;
          border-top: 3.5px solid #0B5D3B;
          border-radius: 3px;
          padding: 5.2mm 7.5mm 4.2mm;
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }
        .oaf-frame::before {
          content: '';
          position: absolute;
          top: 2px;
          left: 0;
          right: 0;
          height: 1px;
          background: #c99b3b;
          pointer-events: none;
        }
        .oaf-watermark {
          position: absolute;
          top: 52%;
          left: 50%;
          transform: translate(-50%, -50%);
          width: 340px;
          height: 340px;
          opacity: 0.045;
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

        /* 1. Editorial Header: Logo Left | School Identity + Form Title Pill Below | Passport Photo Right */
        .oaf-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding-bottom: 4.5mm;
          border-bottom: 1.5px solid #0B5D3B;
        }
        .oaf-logo-ring {
          width: 74px;
          height: 74px;
          flex: 0 0 74px;
          border-radius: 9999px;
          border: 1px solid #d5e5dc;
          background: #ffffff;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 4px;
        }
        .oaf-title-block {
          flex: 1;
          text-align: center;
          min-width: 0;
        }
        .oaf-inst-name {
          font-size: 22.5px;
          font-weight: 800;
          color: #0f172a;
          letter-spacing: 0.25px;
          line-height: 1.15;
        }
        .oaf-inst-addr {
          font-size: 11.2px;
          color: #475569;
          font-weight: 500;
          margin-top: 2px;
        }
        .oaf-inst-meta {
          font-size: 10.6px;
          color: #334155;
          font-weight: 600;
          margin-top: 1.5px;
        }
        .oaf-form-title-pill {
          display: inline-block;
          margin-top: 6px;
          font-size: 12.2px;
          font-weight: 800;
          letter-spacing: 0.6px;
          color: #ffffff;
          background: #0B5D3B;
          border-radius: 9999px;
          padding: 3px 18px;
        }
        .oaf-photo-slot {
          width: 28mm;
          height: 33mm;
          flex: 0 0 28mm;
          border: 1.2px solid #94a3b8;
          outline: 1px solid #e2e8f0;
          outline-offset: -3px;
          border-radius: 3px;
          background: #f8fafc;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
          text-align: center;
          padding: 5px;
          color: #64748b;
          font-size: 9px;
          font-weight: 600;
          line-height: 1.3;
        }

        /* 2. Application Meta & Prominent Class Selection Strip */
        .oaf-meta-strip {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 5px 10px;
          margin-top: 4.5px;
          background: #f5f9f7;
          border: 1px solid #d7e6de;
          border-radius: 3px;
          font-size: 11.4px;
        }
        .oaf-meta-item {
          display: inline-flex;
          align-items: baseline;
          gap: 5px;
          color: #334155;
          font-weight: 600;
          white-space: nowrap;
        }
        .oaf-meta-val {
          font-weight: 800;
          color: #0B5D3B;
        }
        .oaf-class-bar {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          justify-content: space-between;
          gap: 12px;
          padding: 6.5px 4px 5.5px;
          border-bottom: 1px solid #d8e2dc;
          margin-bottom: 3px;
        }

        /* 3. Original Numbered Pill + Extending Hairline Section Header */
        .oaf-sec-head {
          display: flex;
          align-items: center;
          gap: 7px;
          margin: 6.5px 0 4px;
        }
        .oaf-sec-num {
          font-size: 10px;
          font-weight: 800;
          color: #ffffff;
          background: #0B5D3B;
          border-radius: 3px;
          padding: 1.5px 6px;
          line-height: 1.35;
          letter-spacing: 0.3px;
          flex-shrink: 0;
        }
        .oaf-sec-label {
          font-size: 12.4px;
          font-weight: 800;
          color: #0f172a;
          letter-spacing: 0.15px;
          white-space: nowrap;
        }
        .oaf-sec-note {
          font-size: 10.5px;
          font-weight: 500;
          color: #64748b;
          white-space: nowrap;
        }
        .oaf-sec-line {
          flex: 1;
          height: 1px;
          background: #cbd5e1;
        }

        /* 4. Comfortable Handwriting Solid-Baseline Field Rows */
        .oaf-row {
          display: flex;
          align-items: flex-end;
          gap: 12px;
          min-height: 7.55mm;
          margin-bottom: 0.7mm;
        }
        .oaf-field {
          display: flex;
          align-items: flex-end;
          gap: 6px;
          min-width: 0;
        }
        .oaf-lbl {
          color: #475569;
          font-size: 11.4px;
          font-weight: 600;
          white-space: nowrap;
          flex: 0 0 auto;
          padding-bottom: 1.5px;
        }
        .oaf-lbl-lg {
          color: #0f172a;
          font-size: 12.8px;
          font-weight: 800;
          white-space: nowrap;
          flex: 0 0 auto;
        }
        .oaf-line {
          flex: 1;
          min-width: 18px;
          border-bottom: 1px solid #94a3b8;
          min-height: 6.2mm;
          padding: 0 4px 1px;
          font-size: 11.8px;
          font-weight: 700;
          color: #0f172a;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .oaf-mono {
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 11.4px;
          letter-spacing: 0.15px;
        }
        .oaf-choices {
          display: inline-flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 10px;
          padding-bottom: 1px;
        }
        .oaf-choices-lg {
          gap: 13px;
          padding-bottom: 0;
        }
        .oaf-choice {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 11.5px;
          font-weight: 600;
          color: #1e293b;
          white-space: nowrap;
        }
        .oaf-choice-lg {
          gap: 5px;
          font-size: 14px;
          font-weight: 800;
          color: #0f172a;
        }
        .oaf-box {
          width: 12px;
          height: 12px;
          border: 1.3px solid #0B5D3B;
          border-radius: 2px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 9px;
          font-weight: 900;
          line-height: 1;
          background: #ffffff;
          color: #0B5D3B;
          flex-shrink: 0;
        }
        .oaf-box-lg {
          width: 14.5px;
          height: 14.5px;
          border-width: 1.6px;
          border-radius: 2.5px;
          font-size: 11px;
        }
        .oaf-box-on {
          background: #0B5D3B;
          color: #ffffff;
        }

        /* 5. Grouped 17-Digit Birth Reg Grid (4 - 4 - 9 visual cadence) */
        .oaf-digits {
          display: inline-flex;
          align-items: center;
        }
        .oaf-digits span {
          width: 5.9mm;
          height: 6.1mm;
          border: 1px solid #94a3b8;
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
          border-radius: 2px 0 0 2px;
        }
        .oaf-digits span:last-child {
          border-radius: 0 2px 2px 0;
        }
        .oaf-digits span.oaf-digit-gap {
          margin-left: 2.2mm;
          border-radius: 2px 0 0 2px;
        }

        /* 6. Full-Width Stacked Present & Permanent Address Blocks (Pen-Friendly!) */
        .oaf-addr-stack {
          display: flex;
          flex-direction: column;
          gap: 3.5px;
        }
        .oaf-addr-block {
          padding: 3.5px 6px 4.5px;
          border-left: 2.5px solid #0B5D3B;
          background: #fafcfb;
          border-radius: 0 3px 3px 0;
        }
        .oaf-addr-tag {
          font-size: 10.8px;
          font-weight: 800;
          color: #0B5D3B;
          margin-bottom: 1px;
          letter-spacing: 0.2px;
        }

        /* 7. Bottom Dual Institutional Panel (Declaration+Docs Left | Office+QR Right) */
        .oaf-dual-footer-panel {
          display: grid;
          grid-template-columns: 1.28fr 1fr;
          gap: 8px;
          margin-top: 7px;
        }
        .oaf-decl-card {
          border: 1px solid #d7e6de;
          background: #fafcfb;
          border-radius: 4px;
          padding: 6px 9px;
          font-size: 10.3px;
          color: #334155;
          line-height: 1.4;
        }
        .oaf-card-heading {
          font-size: 10.5px;
          font-weight: 800;
          color: #0B5D3B;
          margin-bottom: 2px;
        }
        .oaf-doc-tags {
          display: flex;
          flex-wrap: wrap;
          gap: 3px 10px;
          margin-top: 4.5px;
          padding-top: 4px;
          border-top: 1px dashed #cbd5e1;
          font-size: 10px;
          font-weight: 600;
          color: #1e293b;
        }
        .oaf-office-card {
          border: 1px solid #cbd5e1;
          background: #f8fafc;
          border-radius: 4px;
          padding: 6px 8.5px;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .oaf-office-fields {
          flex: 1;
          min-width: 0;
        }
        .oaf-office-qr {
          width: 56px;
          flex: 0 0 56px;
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .oaf-office-qr-box {
          width: 52px;
          height: 52px;
          border: 1px solid #cbd5e1;
          border-radius: 3px;
          padding: 2px;
          background: #ffffff;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .oaf-office-qr-lbl {
          font-size: 7.8px;
          font-weight: 700;
          color: #475569;
          margin-top: 2px;
          text-align: center;
          line-height: 1.1;
        }

        /* 8. Balanced Signatures & Minimal Footer (Zero Excessive Dead Space) */
        .oaf-bottom {
          margin-top: auto;
          padding-top: 8mm;
        }
        .oaf-signatures {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 14px;
        }
        .oaf-sig-col {
          border-top: 1px solid #334155;
          padding-top: 3.5px;
          text-align: center;
          font-size: 10.3px;
          font-weight: 600;
          color: #1e293b;
          line-height: 1.25;
        }
        .oaf-footer {
          margin-top: 3.5mm;
          padding-top: 3px;
          border-top: 1px solid #e2e8f0;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          font-size: 8.8px;
          color: #64748b;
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
          .oaf-desk {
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

      {/* ─── SIMPLE SCREEN TOOLBAR ─── */}
      <div className="print:hidden mb-4 flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-slate-900 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
        <div className="flex items-center gap-2.5">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>{isEn ? 'Back' : 'ফিরে যান'}</span>
            </button>
          )}
          <span className="hidden sm:inline text-xs font-bold text-slate-500 dark:text-slate-400">
            {isBlank
              ? isEn
                ? 'A4 Printable Blank Form'
                : 'A4 ফাঁকা ভর্তি ফরম'
              : isEn
              ? 'Official A4 Admission Form'
              : 'অফিশিয়াল A4 ভর্তি ফরম'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label={isEn ? 'Form Language' : 'ফরমের ভাষা'}
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              onClick={() => setFormLang('bn')}
              className={`min-h-[32px] px-3 rounded-md text-xs font-bold transition cursor-pointer ${
                !isEn
                  ? 'bg-[#0B5D3B] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setFormLang('en')}
              className={`min-h-[32px] px-3 rounded-md text-xs font-bold transition cursor-pointer ${
                isEn
                  ? 'bg-[#0B5D3B] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              English
            </button>
          </div>

          {showOnlineApplyLink && isBlank && (
            <Link
              href="/admission"
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold transition"
            >
              <Globe size={14} className="text-[#0B5D3B]" />
              <span>{isEn ? 'Online Form' : 'অনলাইন ফরম'}</span>
            </Link>
          )}

          <button
            type="button"
            onClick={handlePrint}
            className="min-h-[36px] inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-extrabold shadow-xs transition active:scale-[0.98] cursor-pointer"
          >
            <Printer size={14} />
            <span>{isEn ? 'Print / Save PDF' : 'প্রিন্ট / PDF ডাউনলোড'}</span>
          </button>
        </div>
      </div>

      {/* ─── CLEAN STUDIO DESK + EXACT 210×297MM A4 DOCUMENT ─── */}
      <div className="oaf-desk rounded-2xl p-3 sm:p-6 overflow-x-auto print:overflow-visible print:p-0 print:rounded-none">
        <div className="oaf-page">
          <div className="oaf-frame">
            {schoolLogo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={schoolLogo} alt="" aria-hidden="true" className="oaf-watermark" />
            )}

            <div className="oaf-content">
              {/* ── 1. BESPOKE EDITORIAL HEADER (School Identity FIRST, Form Title Pill BELOW) ── */}
              <div className="oaf-header">
                <div className="oaf-logo-ring">
                  {schoolLogo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={schoolLogo}
                      alt={schoolName}
                      onError={() => setLogoFailed(true)}
                      className="w-[62px] h-[62px] object-contain"
                    />
                  ) : (
                    <School size={36} className="text-[#0B5D3B]" />
                  )}
                </div>

                <div className="oaf-title-block">
                  <div className={`oaf-inst-name ${isEn ? 'uppercase' : ''}`}>{schoolName}</div>
                  <div className="oaf-inst-addr">{schoolAddress}</div>
                  {metaLineText && <div className="oaf-inst-meta">{metaLineText}</div>}
                  <div className="oaf-form-title-pill">
                    {isEn ? 'STUDENT ADMISSION FORM' : 'শিক্ষার্থী ভর্তি আবেদন ফরম'}
                  </div>
                </div>

                <div className="oaf-photo-slot">
                  {!isBlank && data?.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={data.photo}
                      alt={data.name || 'Student Photo'}
                      className="w-full h-full object-cover rounded-[2px]"
                    />
                  ) : (
                    <div>
                      <div>{isEn ? 'Passport Size' : 'পাসপোর্ট সাইজ'}</div>
                      <div>{isEn ? 'Photograph' : 'রঙিন ছবি'}</div>
                    </div>
                  )}
                </div>
              </div>

              {/* ── 2. APPLICATION META STRIP (Clean, No New/Old Clutter) ── */}
              <div className="oaf-meta-strip">
                <span className="oaf-meta-item">
                  <span>{isEn ? 'Academic Session:' : 'শিক্ষাবর্ষ:'}</span>
                  <span className="oaf-meta-val">{sessionLabel}</span>
                </span>
                <span className="oaf-meta-item">
                  <span>{isEn ? 'Form No.:' : 'ফরম নং:'}</span>
                  <span className="oaf-mono font-bold text-slate-900">
                    {val(data?.appId) || '________________________'}
                  </span>
                </span>
                <span className="oaf-meta-item">
                  <span>{isEn ? 'Date:' : 'তারিখ:'}</span>
                  <span className="oaf-mono font-bold text-slate-900">
                    {formattedDate || '____ / ____ / ________'}
                  </span>
                </span>
              </div>

              {/* ── PROMINENT LARGE CLASS & GROUP CHECKBOX BAR ── */}
              <div className="oaf-class-bar">
                <div className="oaf-field" style={{ flex: '0 0 auto', alignItems: 'center' }}>
                  <span className="oaf-lbl-lg">{isEn ? 'Class:' : 'শ্রেণি:'}</span>
                  <div className="oaf-choices oaf-choices-lg">
                    {classOptions.map((c) => (
                      <CheckChoice
                        key={c.code}
                        checked={gradeCode === c.code}
                        label={isEn ? c.en : c.bn}
                        large
                      />
                    ))}
                  </div>
                </div>

                <div className="oaf-field" style={{ flex: '0 0 auto', alignItems: 'center' }}>
                  <span className="oaf-lbl">{isEn ? 'Group (9–10):' : 'বিভাগ (৯ম–১০ম):'}</span>
                  <div className="oaf-choices">
                    {groupOptions.map((g) => (
                      <CheckChoice
                        key={g.code}
                        checked={groupCode === g.code}
                        label={isEn ? g.en : g.bn}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* ── 3. SECTION 01: STUDENT INFORMATION ── */}
              <SectionRule
                num={isEn ? '01' : '০১'}
                title={isEn ? 'Student Particulars' : 'শিক্ষার্থীর পরিচিতি'}
              />

              <div className="oaf-row">
                <LineField
                  label={isEn ? 'Full Name (Bangla):' : 'শিক্ষার্থীর নাম (বাংলায়):'}
                  value={val(data?.name)}
                />
              </div>

              <div className="oaf-row">
                <LineField
                  label={isEn ? 'Full Name (English, Block Letters):' : 'নাম (ইংরেজি, বড় হাতের অক্ষরে):'}
                  value={val(data?.nameEn)}
                  uppercase
                />
              </div>

              <div className="oaf-row">
                <LineField
                  label={isEn ? 'Date of Birth:' : 'জন্ম তারিখ:'}
                  value={val(data?.dob)}
                  grow={1}
                  mono
                />
                <div className="oaf-field" style={{ flex: '1 1 0%' }}>
                  <span className="oaf-lbl">{isEn ? 'Gender:' : 'লিঙ্গ:'}</span>
                  <div className="oaf-choices">
                    <CheckChoice
                      checked={genderCode === 'male'}
                      label={isEn ? 'Male' : 'ছাত্র'}
                    />
                    <CheckChoice
                      checked={genderCode === 'female'}
                      label={isEn ? 'Female' : 'ছাত্রী'}
                    />
                  </div>
                </div>
                <LineField
                  label={isEn ? 'Religion:' : 'ধর্ম:'}
                  value={val(data?.religion)}
                  grow={1}
                />
              </div>

              <div className="oaf-row">
                <LineField
                  label={isEn ? 'Blood Group:' : 'রক্তের গ্রুপ:'}
                  value={val(data?.bloodGroup)}
                  grow={0.85}
                />
                <LineField
                  label={isEn ? 'Nationality:' : 'জাতীয়তা:'}
                  value={nationalityVal}
                  grow={1}
                />
                <LineField
                  label={isEn ? 'Optional Subject:' : '৪র্থ / ঐচ্ছিক বিষয়:'}
                  value={val(data?.optionalSubject)}
                  grow={1.25}
                />
              </div>

              <div className="oaf-row" style={{ alignItems: 'center', marginTop: '0.8mm' }}>
                <div className="oaf-field" style={{ flex: '1 1 0%', alignItems: 'center' }}>
                  <span className="oaf-lbl">
                    {isEn ? 'Birth Reg. No. (17 Digits):' : 'জন্ম নিবন্ধন নম্বর (১৭ ডিজিট):'}
                  </span>
                  <div className="oaf-digits" aria-label="17-digit birth registration number">
                    {birthRegBoxes.map((digit, idx) => (
                      <span
                        key={idx}
                        className={idx === 4 || idx === 8 ? 'oaf-digit-gap' : ''}
                      >
                        {digit}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* ── 4. SECTION 02: PARENTS & GUARDIAN INFORMATION ── */}
              <SectionRule
                num={isEn ? '02' : '০২'}
                title={isEn ? 'Parents & Guardian Details' : 'পিতা-মাতা ও অভিভাবকের তথ্য'}
              />

              <div className="oaf-row">
                <LineField
                  label={isEn ? "Father's Name (Bangla):" : 'পিতার নাম (বাংলায়):'}
                  value={val(data?.fatherName)}
                />
                <LineField
                  label={isEn ? 'In English:' : 'ইংরেজিতে:'}
                  value={val(data?.fatherNameEn)}
                  uppercase
                />
              </div>

              <div className="oaf-row">
                <LineField
                  label={isEn ? 'Mobile:' : 'মোবাইল:'}
                  value={val(data?.fatherMobile)}
                  mono
                />
                <LineField
                  label={isEn ? 'Occupation:' : 'পেশা:'}
                  value={val(data?.fatherOccupation)}
                />
                <LineField
                  label={isEn ? 'NID No.:' : 'এনআইডি নং:'}
                  value={val(data?.fatherNid)}
                  mono
                />
              </div>

              <div className="oaf-row">
                <LineField
                  label={isEn ? "Mother's Name (Bangla):" : 'মাতার নাম (বাংলায়):'}
                  value={val(data?.motherName)}
                />
                <LineField
                  label={isEn ? 'In English:' : 'ইংরেজিতে:'}
                  value={val(data?.motherNameEn)}
                  uppercase
                />
              </div>

              <div className="oaf-row">
                <LineField
                  label={isEn ? 'Mobile:' : 'মোবাইল:'}
                  value={val(data?.motherMobile)}
                  mono
                />
                <LineField
                  label={isEn ? 'Occupation:' : 'পেশা:'}
                  value={val(data?.motherOccupation)}
                />
                <LineField
                  label={isEn ? 'NID No.:' : 'এনআইডি নং:'}
                  value={val(data?.motherNid)}
                  mono
                />
              </div>

              <div className="oaf-row">
                <LineField
                  label={isEn ? 'Guardian Name:' : 'অভিভাবকের নাম:'}
                  value={val(data?.guardian || data?.fatherName)}
                  grow={1.6}
                />
                <LineField
                  label={isEn ? 'Relation:' : 'সম্পর্ক:'}
                  value={val(data?.guardianRelation)}
                  grow={0.9}
                />
                <LineField
                  label={isEn ? 'Emergency Mobile:' : 'জরুরি মোবাইল:'}
                  value={val(data?.guardianMobile || data?.mobile)}
                  grow={1.2}
                  mono
                />
              </div>

              {/* ── 5. SECTION 03: FULL-WIDTH SEPARATE PRESENT & PERMANENT ADDRESS ── */}
              <SectionRule
                num={isEn ? '03' : '০৩'}
                title={isEn ? 'Residential Address' : 'বর্তমান ও স্থায়ী ঠিকানা'}
              />

              <div className="oaf-addr-stack">
                <div className="oaf-addr-block">
                  <div className="oaf-addr-tag">
                    {isEn ? 'Present Address' : 'বর্তমান ঠিকানা'}
                  </div>
                  <div className="oaf-row" style={{ minHeight: '7.1mm' }}>
                    <LineField
                      label={isEn ? 'Village / Area:' : 'গ্রাম / এলাকা:'}
                      value={addressFields.present.village}
                      grow={1.2}
                    />
                    <LineField
                      label={isEn ? 'Post Office:' : 'ডাকঘর:'}
                      value={addressFields.present.postOffice}
                      grow={1}
                    />
                  </div>
                  <div className="oaf-row" style={{ minHeight: '7.1mm', marginBottom: 0 }}>
                    <LineField
                      label={isEn ? 'Upazila / Thana:' : 'উপজেলা / থানা:'}
                      value={addressFields.present.upazila}
                      grow={1.2}
                    />
                    <LineField
                      label={isEn ? 'District:' : 'জেলা:'}
                      value={addressFields.present.district}
                      grow={1}
                    />
                  </div>
                </div>

                <div className="oaf-addr-block">
                  <div className="oaf-addr-tag">
                    {isEn ? 'Permanent Address' : 'স্থায়ী ঠিকানা'}
                  </div>
                  <div className="oaf-row" style={{ minHeight: '7.1mm' }}>
                    <LineField
                      label={isEn ? 'Village / Area:' : 'গ্রাম / এলাকা:'}
                      value={addressFields.permanent.village}
                      grow={1.2}
                    />
                    <LineField
                      label={isEn ? 'Post Office:' : 'ডাকঘর:'}
                      value={addressFields.permanent.postOffice}
                      grow={1}
                    />
                  </div>
                  <div className="oaf-row" style={{ minHeight: '7.1mm', marginBottom: 0 }}>
                    <LineField
                      label={isEn ? 'Upazila / Thana:' : 'উপজেলা / থানা:'}
                      value={addressFields.permanent.upazila}
                      grow={1.2}
                    />
                    <LineField
                      label={isEn ? 'District:' : 'জেলা:'}
                      value={addressFields.permanent.district}
                      grow={1}
                    />
                  </div>
                </div>
              </div>

              {/* ── 6. SECTION 04: PREVIOUS INSTITUTION ── */}
              <SectionRule
                num={isEn ? '04' : '০৪'}
                title={isEn ? 'Previous Academic Record' : 'পূর্ববর্তী শিক্ষা প্রতিষ্ঠান'}
                note={isEn ? '(if applicable)' : '(প্রযোজ্য ক্ষেত্রে)'}
              />

              <div className="oaf-row">
                <LineField
                  label={isEn ? 'School Name:' : 'প্রতিষ্ঠানের নাম:'}
                  value={val(data?.prevSchoolName)}
                  grow={2.8}
                />
                <LineField
                  label={isEn ? 'Class / GPA:' : 'শ্রেণি / জিপিএ:'}
                  value={prevClassOrGpa}
                  grow={1.2}
                />
                <LineField
                  label={isEn ? 'Prev. Roll:' : 'পূর্বের রোল:'}
                  value={val(data?.prevRoll)}
                  grow={0.85}
                  mono
                />
              </div>

              {/* ── 7. BESPOKE DUAL BOTTOM PANEL: DECLARATION+DOCS | OFFICE+QR ── */}
              <div className="oaf-dual-footer-panel">
                <div className="oaf-decl-card">
                  <div className="oaf-card-heading">
                    {isEn ? 'Declaration & Required Enclosures' : 'অঙ্গীকারনামা ও প্রয়োজনীয় কাগজপত্র'}
                  </div>
                  <div>
                    {isEn
                      ? 'I hereby declare that all statements made above are true and complete. I shall abide by all rules and regulations of the institution.'
                      : 'আমি অঙ্গীকার করছি যে উপরে প্রদত্ত সকল তথ্য সম্পূর্ণ সত্য ও সঠিক। বিদ্যালয়ের যাবতীয় নিয়ম-শৃঙ্খলা মেনে চলতে বাধ্য থাকব।'}
                  </div>
                  <div className="oaf-doc-tags">
                    <span>• {isEn ? 'Birth Certificate' : 'জন্ম নিবন্ধন কপি'}</span>
                    <span>• {isEn ? 'TC (if applicable)' : 'ছাড়পত্র (TC)'}</span>
                    <span>• {isEn ? "Parents' NID" : 'পিতা-মাতার এনআইডি'}</span>
                    <span>• {isEn ? '2 Passport Photos' : '২ কপি পাসপোর্ট ছবি'}</span>
                    {data?.formFee && (
                      <span>
                        • {isEn ? 'Fee:' : 'ফি:'} {data.formFee}
                      </span>
                    )}
                  </div>
                </div>

                <div className="oaf-office-card">
                  <div className="oaf-office-fields">
                    <div className="oaf-card-heading">
                      {isEn ? 'For Office Use Only' : 'দাপ্তরিক ব্যবহারের জন্য'}
                    </div>
                    <div className="oaf-row" style={{ minHeight: '6.5mm' }}>
                      <LineField
                        label={isEn ? 'Roll:' : 'রোল:'}
                        value={formattedRoll}
                        grow={0.9}
                        mono
                      />
                      <LineField
                        label={isEn ? 'Receipt:' : 'রসিদ নং:'}
                        value=""
                        grow={1.2}
                        mono
                      />
                    </div>
                    <div className="oaf-row" style={{ minHeight: '6.5mm', marginBottom: 0 }}>
                      <LineField
                        label={isEn ? 'Amount:' : 'টাকা:'}
                        value=""
                        grow={1}
                      />
                      <div className="oaf-field" style={{ flex: '1.1 1.1 0%' }}>
                        <div className="oaf-choices" style={{ gap: '6px' }}>
                          <CheckChoice label={isEn ? 'Approved' : 'অনুমোদিত'} />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="oaf-office-qr">
                    <div className="oaf-office-qr-box">
                      {effectiveQrUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={effectiveQrUrl}
                          alt={isEn ? 'Admission QR code' : 'ভর্তি QR কোড'}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <span className="text-[8px] text-slate-400 font-bold">QR</span>
                      )}
                    </div>
                    <span className="oaf-office-qr-lbl">
                      {!isBlank && data?.appId
                        ? isEn
                          ? 'Verify ID'
                          : 'যাচাই কোড'
                        : isEn
                        ? 'Apply Online'
                        : 'অনলাইন'}
                    </span>
                  </div>
                </div>
              </div>

              {/* ── 8. FOUR SIGNATURE COLUMNS + EDITORIAL FOOTER ── */}
              <div className="oaf-bottom">
                <div className="oaf-signatures">
                  <div className="oaf-sig-col">
                    {isEn ? "Applicant's Signature" : 'শিক্ষার্থীর স্বাক্ষর'}
                  </div>
                  <div className="oaf-sig-col">
                    {isEn ? "Guardian's Signature" : 'অভিভাবকের স্বাক্ষর'}
                  </div>
                  <div className="oaf-sig-col">
                    {isEn ? 'Class Teacher' : 'শ্রেণি শিক্ষক'}
                  </div>
                  <div className="oaf-sig-col">
                    {isEn ? 'Headmaster (Signature & Seal)' : 'প্রধান শিক্ষক (স্বাক্ষর ও সীল)'}
                  </div>
                </div>

                <div className="oaf-footer">
                  <span>
                    {isEn ? 'Online Portal:' : 'অনলাইন পোর্টাল:'} {onlineApplyUrl}
                  </span>
                  <span>
                    {schoolName}
                    {phone
                      ? ` • ${isEn ? 'Contact:' : 'যোগাযোগ:'} ${
                          isEn ? normalizeRollDigits(phone) : toBanglaDigits(phone)
                        }`
                      : ''}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  Printer,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_PAD_HEADER_FIELDS,
  DEFAULT_PAD_MARGINS,
  SchoolSettings,
  getEnglishAddress,
  getEnglishSchoolName,
} from '@/services/settingsService';
import { PadHeaderFieldsOverlay } from '@/components/SchoolPadWrapper';
import { PublicNoticeViewItem } from '@/lib/publicLandingUtils';
import { toBanglaDigits } from '@/lib/resultPortalUtils';
import {
  buildPadHeaderPrintHtml,
  cleanRefNoForPad,
  resolvePadHeaderDisplayMode,
} from '@/lib/padUtils';
import { useAccessibleModal } from '@/lib/useAccessibleModal';

interface PublicNoticePadModalProps {
  notice: PublicNoticeViewItem | null;
  settings?: SchoolSettings | null;
  schoolNameFallback?: string;
  onClose: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSafeMediaSrc(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  const isAllowedScheme =
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('/') ||
    /^data:image\/(png|jpeg|jpg|pjpeg|webp|gif|svg\+xml);base64,[a-z0-9+/=\s]+$/i.test(trimmed);
  return isAllowedScheme ? escapeHtml(trimmed) : '';
}

function clampSafeMarginInches(val: unknown, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(4, Math.max(0, Number(num.toFixed(3))));
}

function resolveSavedPrincipalSignature(settings?: SchoolSettings | null): string {
  const direct = settings?.principalSignature?.trim();
  if (direct) return direct;
  if (typeof window === 'undefined') return '';
  try {
    const rawIdTpl = localStorage.getItem('sms_id_card_template_v1');
    if (rawIdTpl) {
      const parsed = JSON.parse(rawIdTpl);
      if (
        typeof parsed?.principalSignatureDataUrl === 'string' &&
        parsed.principalSignatureDataUrl.startsWith('data:image/')
      ) {
        return parsed.principalSignatureDataUrl;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return '';
}

const AUTO_CALLIGRAPHY_SIGNATURE_SVG = `<svg viewBox="0 0 210 58" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="ডিজিটাল স্বাক্ষর">
  <path d="M16 40 C26 14, 42 10, 44 26 C46 39, 32 45, 50 32 C61 24, 71 15, 75 28 C78 36, 86 24, 96 27 C106 30, 114 14, 122 25 C128 33, 138 22, 149 26 C160 29, 174 18, 192 22" stroke="#1e293b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M28 46 C76 41, 132 41, 184 44" stroke="#0B5D3B" stroke-width="1.35" stroke-linecap="round" stroke-opacity="0.72"/>
</svg>`;

export default function PublicNoticePadModal({
  notice,
  settings,
  schoolNameFallback = 'বরইতলী উচ্চ বিদ্যালয়',
  onClose,
}: PublicNoticePadModalProps) {
  const [copiedText, setCopiedText] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [padImgError, setPadImgError] = useState(false);
  const [logoImgError, setLogoImgError] = useState(false);
  const [scale, setScale] = useState(1);
  const stageRef = useRef<HTMLDivElement>(null);

  const rawPadUrl = settings?.uploadedPadTemplateUrl?.trim() || '';
  const hasUploadedPad = Boolean(rawPadUrl && !padImgError);

  useEffect(() => {
    setPadImgError(false);
  }, [rawPadUrl]);

  useEffect(() => {
    setLogoImgError(false);
  }, [settings?.schoolLogo]);

  const modalRef = useAccessibleModal<HTMLDivElement>(Boolean(notice), onClose);

  // Responsive A4 fit-to-container scaling (794px = 210mm at 96dpi)
  useEffect(() => {
    if (!notice || !stageRef.current) return;
    const computeScale = () => {
      const width = stageRef.current?.clientWidth || 794;
      const available = Math.max(260, width - 24);
      const next = Math.min(1, available / 794);
      setScale(next);
    };
    computeScale();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(computeScale) : null;
    ro?.observe(stageRef.current);
    window.addEventListener('resize', computeScale);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', computeScale);
    };
  }, [notice]);

  const principalSigUrl = useMemo(() => resolveSavedPrincipalSignature(settings), [settings]);

  if (!notice) return null;

  const schoolName = settings?.schoolName?.trim() || schoolNameFallback;
  const schoolNameEn = getEnglishSchoolName(settings, 'Baraitali High School');
  const schoolAddress = settings?.address?.trim() || 'বরইতলী, চকরিয়া, কক্সবাজার';
  const schoolAddressEn = getEnglishAddress(settings, "Baraitali, Chakaria, Cox's Bazar");
  const schoolLogo = settings?.schoolLogo?.trim() || '/logo.png';
  const eiin = toBanglaDigits(settings?.eiin?.trim() || '106184');
  const estdYear = toBanglaDigits(settings?.estdYear?.trim() || '1969');
  const schoolPhone = settings?.phone?.trim() || '';
  const schoolEmail = settings?.email?.trim() || '';

  const principalName =
    notice.publisherName?.trim() || settings?.principalName?.trim() || 'মোহাম্মদ রফিকুল ইসলাম';
  const principalTitle =
    notice.publisherRole?.trim() || settings?.principalTitle?.trim() || 'প্রধান শিক্ষক';
  const refDisplay = cleanRefNoForPad(notice.refNo) || `ব.উ.বি/নোটিশ/${toBanglaDigits(new Date().getFullYear())}`;

  const padMargins = {
    ...DEFAULT_PAD_MARGINS,
    ...(settings?.padMargins || {}),
  };
  const headerFields = {
    ...DEFAULT_PAD_HEADER_FIELDS,
    ...(settings?.padHeaderFields || {}),
  };
  const fontSize = Math.min(17, Math.max(13, settings?.padFontSize || 14.5));
  const { showHeaderBoxes: useHeaderBoxesOverlay, showInlineMeta } =
    resolvePadHeaderDisplayMode(hasUploadedPad, headerFields.placement);

  const handleCopyText = () => {
    const plain = [
      schoolName,
      `স্মারক নং: ${refDisplay} | তারিখ: ${notice.date}`,
      '',
      notice.title,
      '',
      notice.description,
      '',
      `${principalName}`,
      `${principalTitle}, ${schoolName}`,
    ].join('\n');
    navigator.clipboard?.writeText(plain).then(() => {
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2200);
    });
  };

  const handleCopyShareLink = () => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/notices/?id=${encodeURIComponent(notice.id)}`;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    });
  };

  const handlePrintOnOfficialPad = () => {
    if (typeof window === 'undefined') return;
    const printWin = window.open('', '_blank', 'width=860,height=980');
    if (!printWin) {
      window.print();
      return;
    }

    const safeSchool = escapeHtml(schoolName);
    const safeSchoolEn = escapeHtml(schoolNameEn);
    const safeAddress = escapeHtml(schoolAddress);
    const safeRef = escapeHtml(refDisplay);
    const safeDate = escapeHtml(notice.date);
    const safeTitle = escapeHtml(notice.title);
    const safeBody = escapeHtml(notice.description).replace(/\n/g, '<br/>');
    const safePrincipal = escapeHtml(principalName);
    const safeRole = escapeHtml(principalTitle);
    const safeCategory = escapeHtml(notice.category);

    const safePrincipalSigSrc = sanitizeSafeMediaSrc(principalSigUrl);
    const safePadBgSrc = sanitizeSafeMediaSrc(rawPadUrl);
    const safeSchoolLogoSrc = sanitizeSafeMediaSrc(schoolLogo);

    const signatureVisualHtml = safePrincipalSigSrc
      ? `<img src="${safePrincipalSigSrc}" alt="Signature" style="height:46px;max-width:190px;object-fit:contain;margin:0 auto 4px;display:block;" />`
      : `<div style="width:168px;height:44px;margin:0 auto 2px;">${AUTO_CALLIGRAPHY_SIGNATURE_SVG}</div>`;

    const padBgHtml = hasUploadedPad && safePadBgSrc
      ? `<img src="${safePadBgSrc}" alt="School Pad" style="position:absolute;inset:0;width:210mm;height:297mm;object-fit:fill;z-index:0;" />`
      : '';

    const padHeaderOverlayHtml = useHeaderBoxesOverlay
      ? buildPadHeaderPrintHtml(headerFields, refDisplay, notice.publishedAtRaw || notice.date, 'bn')
      : '';

    const metaBarHtml = showInlineMeta
      ? `
        <div class="meta-bar">
          <span><strong>স্মারক নং:</strong> ${safeRef}</span>
          <span><strong>তারিখ:</strong> ${safeDate} খ্রি.</span>
        </div>
      `
      : '';

    const digitalHeaderHtml = !hasUploadedPad
      ? `
        <div class="digital-header">
          <div class="header-row">
            ${
              safeSchoolLogoSrc && !logoImgError
                ? `<img src="${safeSchoolLogoSrc}" alt="Logo" class="logo" />`
                : ''
            }
            <div class="school-meta">
              <div class="school-bn">${safeSchool}</div>
              <div class="school-en">${safeSchoolEn}</div>
              <div class="school-addr">${safeAddress}</div>
              <div class="school-codes">EIIN: ${escapeHtml(eiin)} &nbsp;|&nbsp; স্থাপিত: ${escapeHtml(estdYear)}${
                schoolPhone ? ` &nbsp;|&nbsp; মোবাইল: ${escapeHtml(schoolPhone)}` : ''
              }${schoolEmail ? ` &nbsp;|&nbsp; ইমেইল: ${escapeHtml(schoolEmail)}` : ''}</div>
            </div>
          </div>
          <div class="header-rule"></div>
        </div>
        ${metaBarHtml}
      `
      : metaBarHtml;

    const safeTopIn = clampSafeMarginInches(padMargins.top, DEFAULT_PAD_MARGINS.top);
    const safeRightIn = clampSafeMarginInches(padMargins.right, DEFAULT_PAD_MARGINS.right);
    const safeBottomIn = clampSafeMarginInches(padMargins.bottom, DEFAULT_PAD_MARGINS.bottom);
    const safeLeftIn = clampSafeMarginInches(padMargins.left, DEFAULT_PAD_MARGINS.left);
    const safeFontPx = Number.isFinite(Number(fontSize)) ? Math.min(17, Math.max(13, Number(fontSize))) : 14.5;

    const contentPaddingStyle = hasUploadedPad
      ? `padding:${safeTopIn}in ${safeRightIn}in ${safeBottomIn}in ${safeLeftIn}in;`
      : `padding:16mm 18mm 16mm 18mm;`;

    printWin.document.write(`<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle} — ${safeSchool}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Noto+Sans+Bengali:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    @font-face {
      font-family: 'BanglaNumerals';
      font-style: normal;
      font-weight: 400 900;
      font-display: swap;
      src: url('/fonts/noto-sans-bengali-numerals.woff2') format('woff2');
      unicode-range: U+09E6-09EF, U+09F3;
    }
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; padding: 0; background: #ffffff; font-family: 'BanglaNumerals', 'Hind Siliguri', 'Noto Sans Bengali', 'Kalpurush', 'SolaimanLipi', Arial, sans-serif; color: #0f172a; }
    .sheet { position: relative; width: 210mm; min-height: 297mm; margin: 0 auto; background: #ffffff; overflow: hidden; }
    .content { position: relative; z-index: 10; ${contentPaddingStyle} display: flex; flex-direction: column; min-height: 297mm; }
    .watermark { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; z-index: 2; opacity: 0.05; }
    .watermark img { width: 92mm; height: 92mm; object-fit: contain; }
    .digital-header { text-align: center; margin-bottom: 10px; }
    .header-row { display: flex; align-items: center; justify-content: center; gap: 14px; }
    .logo { width: 62px; height: 62px; object-fit: contain; }
    .school-bn { font-size: 26px; font-weight: 800; color: #0B5D3B; line-height: 1.15; }
    .school-en { font-size: 13px; font-weight: 700; color: #334155; letter-spacing: 0.04em; text-transform: uppercase; margin-top: 2px; }
    .school-addr { font-size: 13px; color: #475569; margin-top: 2px; font-weight: 600; }
    .school-codes { font-size: 11.5px; color: #334155; margin-top: 2px; font-weight: 600; }
    .header-rule { margin-top: 10px; height: 4px; border-top: 2.5px solid #0B5D3B; border-bottom: 1.2px solid #F4B400; }
    .meta-bar { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; color: #1e293b; border-bottom: 1px dashed #94a3b8; padding-bottom: 6px; margin: 8px 0 18px; }
    .notice-heading-wrap { text-align: center; margin-bottom: 14px; }
    .notice-pill { display: inline-block; padding: 4px 24px; border: 2px solid #0B5D3B; border-radius: 4px; font-size: 18px; font-weight: 800; color: #0B5D3B; background: #ecfdf5; letter-spacing: 0.04em; }
    .notice-cat { display: block; font-size: 11px; font-weight: 700; color: #64748b; margin-top: 4px; }
    .notice-subject { font-size: 16.5px; font-weight: 800; color: #0f172a; text-align: center; margin: 0 0 14px; line-height: 1.45; }
    .notice-body { font-size: ${safeFontPx}px; line-height: 1.9; text-align: justify; color: #0f172a; margin-bottom: 24px; }
    .copy-block { margin-top: 8px; font-size: 11.5px; color: #334155; line-height: 1.65; }
    .copy-block strong { text-decoration: underline; color: #0f172a; }
    .sig-row { margin-top: auto; padding-top: 28px; display: flex; justify-content: flex-end; page-break-inside: avoid; }
    .sig-box { text-align: center; min-width: 215px; }
    .sig-line { width: 205px; border-top: 1.6px solid #0f172a; margin: 0 auto 6px; }
    .sig-name { font-size: 13.5px; font-weight: 800; color: #0f172a; }
    .sig-role { font-size: 12px; font-weight: 700; color: #334155; }
    .sig-school { font-size: 11.5px; font-weight: 600; color: #475569; }
    .sig-stamp { display: inline-block; margin-top: 3px; font-size: 9.5px; color: #0B5D3B; border: 1px solid #a7f3d0; background: #ecfdf5; padding: 1px 8px; border-radius: 999px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="sheet">
    ${padBgHtml}
    ${padHeaderOverlayHtml}
    ${!hasUploadedPad && safeSchoolLogoSrc && !logoImgError ? `<div class="watermark"><img src="${safeSchoolLogoSrc}" alt="" /></div>` : ''}
    <div class="content">
      ${digitalHeaderHtml}
      <div class="notice-heading-wrap">
        <span class="notice-pill">বিজ্ঞপ্তি / নোটিশ</span>
        <span class="notice-cat">বিভাগ: ${safeCategory}</span>
      </div>
      <h1 class="notice-subject">বিষয়: ${safeTitle}</h1>
      <div class="notice-body">${safeBody}</div>
      <div class="copy-block">
        <strong>অনুলিপি (সদয় অবগতির জন্য):</strong><br/>
        ১. বিদ্যালয়ের নোটিশ বোর্ড ও অফিশিয়াল ওয়েব পোর্টাল<br/>
        ২. শিক্ষক মিলনায়তন ও সংশ্লিষ্ট শ্রেণি শিক্ষকবৃন্দ<br/>
        ৩. অফিস সংরক্ষণ নথি
      </div>
      <div class="sig-row">
        <div class="sig-box">
          ${signatureVisualHtml}
          <div class="sig-line"></div>
          <div class="sig-name">${safePrincipal}</div>
          <div class="sig-role">${safeRole}</div>
          <div class="sig-school">${safeSchool}</div>
          <div class="sig-school">${safeAddress}</div>
          <div class="sig-stamp">অফিশিয়াল ডিজিটাল প্যাড • স্বাক্ষরিত</div>
        </div>
      </div>
    </div>
  </div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`);
    printWin.document.close();
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="public-notice-pad-modal-title"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className="w-full max-w-4xl max-h-[94vh] bg-slate-100 dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Executive Action Bar */}
        <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2
                  id="public-notice-pad-modal-title"
                  className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate"
                >
                  অফিশিয়াল স্কুল প্যাড ভিউ
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold">
                  <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                  তাৎক্ষণিক জেনারেটেড
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                স্মারক: {refDisplay} • তারিখ: {notice.date}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleCopyText}
              aria-label={copiedText ? 'নোটিশের লেখা কপি হয়েছে' : 'নোটিশের লেখা কপি করুন'}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 sm:px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition cursor-pointer"
              title="নোটিশের লেখা কপি করুন"
            >
              {copiedText ? <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
              <span className="hidden sm:inline">{copiedText ? 'কপি হয়েছে' : 'টেক্সট কপি'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyShareLink}
              aria-label={copiedLink ? 'শেয়ার লিংক কপি হয়েছে' : 'শেয়ার লিংক কপি করুন'}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 sm:px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition cursor-pointer"
              title="এই নোটিশের সরাসরি লিংক কপি করুন"
            >
              {copiedLink ? <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" /> : <Share2 className="w-4 h-4" aria-hidden="true" />}
              <span className="hidden sm:inline">{copiedLink ? 'লিংক কপি হয়েছে' : 'শেয়ার লিংক'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintOnOfficialPad}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>A4 প্রিন্ট / PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Live A4 Official School Pad Canvas */}
        <div
          ref={stageRef}
          className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 flex justify-center bg-slate-200/80 dark:bg-slate-950/80"
        >
          <div
            style={{
              width: `${Math.round(794 * scale)}px`,
              height: `${Math.round(1123 * scale)}px`,
            }}
            className="shrink-0 relative"
          >
            {/* Exact A4 Sheet (794px × 1123px) */}
            <div
              className="bg-white text-slate-950 shadow-2xl border border-slate-300/80 relative overflow-hidden origin-top-left"
              style={{
                width: '794px',
                minHeight: '1123px',
                transform: `scale(${scale})`,
                fontFamily: "'BanglaNumerals', 'Hind Siliguri', 'Noto Sans Bengali', 'Kalpurush', 'SolaimanLipi', serif",
              }}
            >
              {/* Layer 1: Uploaded School Pad Background (When Configured in Settings) */}
              {hasUploadedPad && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={rawPadUrl}
                  alt="Official School Pad"
                  onError={() => setPadImgError(true)}
                  className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none z-0"
                />
              )}

              {/* Layer 1b: Subtle Centered School Crest Watermark (Digital Letterhead Mode) */}
              {!hasUploadedPad && schoolLogo && !logoImgError && (
                <div
                  className="absolute inset-0 flex items-center justify-center pointer-events-none select-none z-[1]"
                  aria-hidden="true"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={schoolLogo}
                    alt=""
                    className="w-[340px] h-[340px] object-contain opacity-[0.045]"
                  />
                </div>
              )}

              {/* Layer 1c: Uploaded Pad Header Box Overlay (সূত্র: & তারিখ: [][][]) */}
              {useHeaderBoxesOverlay && (
                <PadHeaderFieldsOverlay
                  refNo={refDisplay}
                  date={notice.publishedAtRaw || notice.date}
                  lang="bn"
                  config={headerFields}
                />
              )}

              {/* Layer 2: Main Official Notice Content */}
              <div
                className="relative z-10 flex flex-col min-h-[1123px]"
                style={
                  hasUploadedPad
                    ? {
                        paddingTop: `${padMargins.top}in`,
                        paddingLeft: `${padMargins.left}in`,
                        paddingRight: `${padMargins.right}in`,
                        paddingBottom: `${padMargins.bottom}in`,
                      }
                    : {
                        padding: '54px 64px 56px 64px',
                      }
                }
              >
                {/* Built-In Executive Digital School Letterhead Header (When No Uploaded Pad) */}
                {!hasUploadedPad && (
                  <div className="mb-4">
                    <div className="flex items-center justify-center gap-4 text-center">
                      {schoolLogo && !logoImgError && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={schoolLogo}
                          alt={schoolName}
                          onError={() => setLogoImgError(true)}
                          className="w-16 h-16 object-contain shrink-0"
                        />
                      )}
                      <div>
                        <h2 className="text-[28px] font-black text-[#0B5D3B] leading-tight tracking-tight">
                          {schoolName}
                        </h2>
                        <p className="text-[12.5px] font-bold text-slate-700 uppercase tracking-[0.06em] mt-0.5">
                          {schoolNameEn}
                        </p>
                        <p className="text-[13px] font-semibold text-slate-600 mt-0.5">
                          {schoolAddress}
                          {schoolAddressEn ? ` • ${schoolAddressEn}` : ''}
                        </p>
                        <p className="text-[11.5px] font-semibold text-slate-700 mt-0.5">
                          EIIN: {eiin} &nbsp;|&nbsp; স্থাপিত: {estdYear}
                          {schoolPhone ? ` | মোবাইল: ${schoolPhone}` : ''}
                          {schoolEmail ? ` | ইমেইল: ${schoolEmail}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3.5 border-t-[3px] border-[#0B5D3B] pt-[2px]">
                      <div className="border-t border-[#F4B400]" />
                    </div>
                  </div>
                )}

                {/* Smarok / Ref No & Date Bar (Shown only when inline_below or digital fallback without hide_ref_date) */}
                {showInlineMeta && (
                  <div className="flex items-center justify-between text-[13px] font-bold text-slate-800 pb-2 mb-5 border-b border-dashed border-slate-400">
                    <div>
                      <span className="text-slate-600">স্মারক নং: </span>
                      <span className="text-slate-950">{refDisplay}</span>
                    </div>
                    <div>
                      <span className="text-slate-600">তারিখ: </span>
                      <span className="text-slate-950">{notice.date} খ্রি.</span>
                    </div>
                  </div>
                )}

                {/* Official Notice Emblem Heading */}
                <div className="text-center mb-5">
                  <span className="inline-block px-7 py-1.5 rounded border-2 border-[#0B5D3B] bg-emerald-50/80 text-[#0B5D3B] text-[19px] font-black tracking-wide">
                    বিজ্ঞপ্তি / নোটিশ
                  </span>
                  <div className="mt-1.5 flex items-center justify-center gap-2 text-[11.5px] font-bold text-slate-500">
                    <span>বিভাগ: {notice.category}</span>
                    <span>•</span>
                    <span>{notice.remarks}</span>
                  </div>
                </div>

                {/* Notice Subject */}
                <h3 className="text-[17px] font-black text-slate-950 text-center leading-snug mb-4 px-2">
                  বিষয়: {notice.title}
                </h3>

                {/* Pure Text Notice Body */}
                <div
                  className="text-slate-900 text-justify whitespace-pre-line font-normal leading-[1.9] mb-6"
                  style={{ fontSize: `${fontSize}px` }}
                >
                  {notice.description}
                </div>

                {/* Official Copy-To (অনুলিপি) Footer */}
                <div className="mt-2 pt-3 border-t border-slate-200/80 text-[11.5px] text-slate-700 leading-relaxed space-y-0.5">
                  <p className="font-bold text-slate-900 underline underline-offset-2">
                    অনুলিপি (সদয় অবগতির জন্য প্রেরিত হলো):
                  </p>
                  <p>১. বিদ্যালয়ের নোটিশ বোর্ড ও অফিশিয়াল ডিজিটাল পোর্টাল</p>
                  <p>২. শিক্ষক মিলনায়তন ও সংশ্লিষ্ট শ্রেণি শিক্ষকবৃন্দ</p>
                  <p>৩. অফিস সংরক্ষণ নথি</p>
                </div>

                {/* Auto Principal Signature Block (Bottom Right) */}
                <div className="mt-auto pt-10 flex justify-end">
                  <div className="text-center min-w-[230px]">
                    {/* Handwritten Signature Image OR Dignified Auto Digital Calligraphic SVG */}
                    <div className="h-[52px] flex items-end justify-center mb-1">
                      {principalSigUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={principalSigUrl}
                          alt={`${principalName}-এর স্বাক্ষর`}
                          className="max-h-[48px] max-w-[190px] object-contain"
                        />
                      ) : (
                        <div
                          className="w-[170px] h-[46px]"
                          dangerouslySetInnerHTML={{ __html: AUTO_CALLIGRAPHY_SIGNATURE_SVG }}
                        />
                      )}
                    </div>
                    <div className="w-52 border-t-2 border-slate-900 mx-auto mb-1.5" />
                    <p className="text-[14px] font-black text-slate-950 leading-tight">
                      {principalName}
                    </p>
                    <p className="text-[12.5px] font-bold text-slate-800">{principalTitle}</p>
                    <p className="text-[12px] font-semibold text-slate-700">{schoolName}</p>
                    <p className="text-[11px] text-slate-600">{schoolAddress}</p>
                    <div className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[#0B5D3B] text-[9.5px] font-bold">
                      <ShieldCheck className="w-3 h-3" />
                      <span>ডিজিটাল প্যাড • স্বয়ংক্রিয় স্বাক্ষরিত</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

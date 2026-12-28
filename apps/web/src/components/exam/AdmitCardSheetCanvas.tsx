'use client';

import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  BookOpen,
  Calendar,
  Image as ImageIcon,
  Scissors,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { SchoolSettings } from '@/services/settingsService';
import {
  type AdmitCardDesignOptions,
  type AdmitCardLayoutId,
  type AdmitCardStudent,
  type AdmitDocLang,
  type AdmitFrontSubjectMode,
  type AdmitScheduleEntry,
  buildAdmitQrPayload,
  formatAdmitDigits,
  formatAdmitExamTitle,
  formatAdmitGradeLabel,
  formatAdmitReligion,
  formatAdmitSectionOrGroup,
  formatDisplayDateDmy,
  getAdmitDocLabels,
  getAdmitInstitutionHeader,
  mirrorCardsForDuplexBack,
  resolveStudentAdmitSchedule,
} from '@/lib/admitCardStudioUtils';

function AdmitQRCode({ text, sizePx }: { text: string; sizePx: number }) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(text, {
      margin: 1,
      width: 180,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [text]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: sizePx, height: sizePx }}
        className="bg-slate-50 border border-slate-300 rounded flex items-center justify-center text-[7px] text-slate-500 font-bold"
      >
        QR
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={dataUrl}
      alt="QR"
      style={{ width: sizePx, height: sizePx }}
      className="object-contain select-none rounded-[2px]"
    />
  );
}

function resolveEffectiveFrontSubjectMode(
  design: AdmitCardDesignOptions,
  layoutId: AdmitCardLayoutId,
): AdmitFrontSubjectMode {
  if (layoutId === 'compact_four_per_a4') return 'none';
  if (!design.showRoutine || design.frontSubjectMode === 'none') return 'none';
  return design.frontSubjectMode || (layoutId === 'single_full_a4' ? 'full_table' : 'compact_two_col');
}

function shortenDateForCompact(dmy: string): string {
  // Turns "15/11/2026" -> "15/11/26" for ultra-clean compact 2-column fit
  return dmy.replace(/\/20(\d{2})$/, '/$1');
}

interface SingleAdmitCardProps {
  student: AdmitCardStudent;
  settings: SchoolSettings;
  selectedExam: string;
  docLang: AdmitDocLang;
  layoutId: AdmitCardLayoutId;
  design: AdmitCardDesignOptions;
  schedule: AdmitScheduleEntry[];
  photoMap: Record<string, string>;
  draggingStudentId: string | null;
  onDragStudentChange: (id: string | null) => void;
  onUploadPhoto: (studentId: string, file: File) => void;
}

function SingleAdmitCard({
  student,
  settings,
  selectedExam,
  docLang,
  layoutId,
  design,
  schedule,
  photoMap,
  draggingStudentId,
  onDragStudentChange,
  onUploadPhoto,
}: SingleAdmitCardProps) {
  const header = getAdmitInstitutionHeader(settings, docLang);
  const labels = getAdmitDocLabels(docLang);
  const examTitle = formatAdmitExamTitle(selectedExam, docLang);
  const gradeLabel = formatAdmitGradeLabel(student.gradeKey, docLang);
  const secGroupLabel = formatAdmitSectionOrGroup(
    student.gradeKey,
    student.section,
    student.groupBn,
    docLang,
  );
  const displayName = docLang === 'en' ? student.nameEn || student.name : student.name;
  const rollText = formatAdmitDigits(student.roll, docLang);
  const regText = formatAdmitDigits(student.studentUid || student.regNo, docLang);
  const sessionText = formatAdmitDigits(design.sessionYear || '2026', docLang);
  const religionText = formatAdmitReligion(student.religion, docLang);

  const studentSchedule = useMemo(
    () => resolveStudentAdmitSchedule(student, schedule),
    [student, schedule],
  );

  const isCompact4 = layoutId === 'compact_four_per_a4';
  const isFullA4 = layoutId === 'single_full_a4';
  const isTwoCol = layoutId === 'two_col_grid';
  const frontMode = resolveEffectiveFrontSubjectMode(design, layoutId);
  const hasFrontSubjects = frontMode !== 'none' && studentSchedule.length > 0;

  const gradeNorm = student.gradeKey.toLowerCase().replace(/[^a-z0-9]/g, '');
  const photoSrc =
    student.photoUrl ||
    photoMap[student.id] ||
    (student.roll ? photoMap[`${gradeNorm}_${student.roll}`] : '') ||
    (student.roll ? photoMap[student.roll] : '') ||
    '';

  const qrText = buildAdmitQrPayload({
    student,
    schoolName: header.schoolName,
    examTitle,
    sessionYear: design.sessionYear || '2026',
    lang: docLang,
  });

  const brandColor = design.inkSaver ? '#000000' : '#0B5D3B';
  const badgeBg = design.inkSaver
    ? '#111827'
    : 'linear-gradient(135deg, #0B5D3B 0%, #117A4E 100%)';
  const labelBg = design.inkSaver ? '#ffffff' : '#f8fafc';

  const qrSize = isCompact4 ? 44 : isFullA4 ? 76 : isTwoCol ? 56 : hasFrontSubjects ? 56 : 64;
  const photoW = isCompact4 ? 50 : isFullA4 ? 86 : isTwoCol ? 62 : hasFrontSubjects ? 64 : 72;
  const photoH = isCompact4 ? 60 : isFullA4 ? 102 : isTwoCol ? 74 : hasFrontSubjects ? 76 : 84;

  const examTitleEl = (
    <div
      className={`font-black text-black tracking-tight leading-snug ${
        isCompact4
          ? 'text-[8.5px]'
          : isFullA4
          ? 'text-[14px]'
          : isTwoCol
          ? 'text-[10.5px]'
          : 'text-[11.5px]'
      }`}
    >
      {examTitle}
    </div>
  );

  const admitBadgeEl = (
    <div className="flex items-center justify-center">
      <span
        className={`inline-flex items-center justify-center font-black text-white uppercase ${
          docLang === 'en' ? 'tracking-[0.16em]' : 'tracking-wider'
        } ${
          isCompact4
            ? 'px-3 py-0.5 text-[7.5px]'
            : isFullA4
            ? 'px-7 py-1 text-[12px]'
            : 'px-5 py-0.5 text-[9.5px]'
        }`}
        style={{
          background: badgeBg,
          borderRadius: '999px',
          border: '1.25px solid #0f172a',
          boxShadow: design.inkSaver ? 'none' : '0 1px 2px rgba(15,23,42,0.12)',
        }}
      >
        {labels.badgeTitle}
      </span>
    </div>
  );

  return (
    <div
      className={`admit-card-unit bg-white text-black relative overflow-hidden flex flex-col justify-between transition-shadow ${
        draggingStudentId === student.id ? 'ring-4 ring-indigo-500' : ''
      }`}
      style={{
        border: design.showBorder ? '2px solid #0f172a' : '1px solid #94a3b8',
        borderRadius: design.showBorder ? '6px' : '2px',
        height: '100%',
        boxSizing: 'border-box',
      }}
      onDragOver={(e) => {
        if (student.isSample) return;
        e.preventDefault();
        onDragStudentChange(student.id);
      }}
      onDragLeave={() => onDragStudentChange(null)}
      onDrop={(e) => {
        if (student.isSample) return;
        e.preventDefault();
        onDragStudentChange(null);
        const file = e.dataTransfer.files?.[0];
        if (file) onUploadPhoto(student.id, file);
      }}
    >
      {/* Ornamental Corner Brackets */}
      {design.showBorder && (
        <>
          <div className="absolute top-1 left-1 w-2.5 h-2.5 border-t-2 border-l-2 border-slate-950 pointer-events-none z-20" />
          <div className="absolute top-1 right-1 w-2.5 h-2.5 border-t-2 border-r-2 border-slate-950 pointer-events-none z-20" />
          <div className="absolute bottom-1 left-1 w-2.5 h-2.5 border-b-2 border-l-2 border-slate-950 pointer-events-none z-20" />
          <div className="absolute bottom-1 right-1 w-2.5 h-2.5 border-b-2 border-r-2 border-slate-950 pointer-events-none z-20" />
        </>
      )}

      {/* Institutional Watermark */}
      {design.showWatermark && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.045] select-none z-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={settings.schoolLogo || '/logo.png'}
            alt=""
            className={`${isCompact4 ? 'w-24 h-24' : isFullA4 ? 'w-64 h-64' : 'w-40 h-40'} object-contain grayscale`}
          />
        </div>
      )}

      {/* Inner Frame */}
      <div
        className="relative z-10 flex flex-col h-full justify-between"
        style={{
          border: design.showBorder ? '1px solid #475569' : 'none',
          margin: design.showBorder ? '3px' : '0px',
          background: 'transparent',
        }}
      >
        {/* ── 1. BOARD-STYLE INSTITUTIONAL LETTERHEAD ── */}
        <div
          className={`border-b-[1.5px] border-slate-900 ${
            isCompact4
              ? 'px-2 py-1'
              : isFullA4
              ? 'px-5 py-3'
              : hasFrontSubjects
              ? 'px-3 py-1.5'
              : 'px-3 py-2'
          }`}
          style={{ background: design.inkSaver ? '#ffffff' : 'linear-gradient(180deg,#f8fafc 0%,#ffffff 100%)' }}
        >
          <div className="flex items-center justify-between gap-2">
            {/* LEFT: QR Verification Box */}
            {design.showQr ? (
              <div className="shrink-0 flex flex-col items-center justify-center p-1 bg-white border border-slate-400 rounded-[4px]">
                {!isCompact4 && (
                  <div className="w-full text-center pb-0.5 mb-0.5 border-b border-slate-200 flex items-center justify-center gap-0.5">
                    <ShieldCheck size={8} className={design.inkSaver ? 'text-black' : 'text-[#0B5D3B]'} />
                    <span className="text-[6px] font-black text-black tracking-tight">
                      {labels.qrLabel}
                    </span>
                  </div>
                )}
                <AdmitQRCode text={qrText} sizePx={qrSize} />
              </div>
            ) : (
              <div style={{ width: photoW }} className="shrink-0 hidden sm:block" />
            )}

            {/* CENTER: Balanced Crest + Institutional Title + Vertically Stacked Exam & Admit Ribbon */}
            <div className="flex-1 min-w-0 text-center flex flex-col items-center justify-center px-1">
              <div className="inline-flex items-center justify-center gap-2 max-w-full">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={settings.schoolLogo || '/logo.png'}
                  alt="Logo"
                  className={`${
                    isCompact4
                      ? 'w-7 h-7'
                      : isFullA4
                      ? 'w-13 h-13'
                      : hasFrontSubjects
                      ? 'w-9 h-9'
                      : 'w-10 h-10'
                  } object-contain shrink-0 ${design.inkSaver ? 'grayscale' : ''}`}
                />
                <div className="min-w-0 text-center">
                  <div
                    className={`${
                      isCompact4
                        ? 'text-[11.5px]'
                        : isFullA4
                        ? 'text-[22px]'
                        : isTwoCol
                        ? 'text-[14.5px]'
                        : hasFrontSubjects
                        ? 'text-[16px]'
                        : 'text-[17.5px]'
                    } font-black leading-tight ${
                      docLang === 'en' ? 'uppercase tracking-[0.03em]' : 'tracking-tight'
                    }`}
                    style={{ color: brandColor }}
                  >
                    {header.schoolName}
                  </div>
                  {header.address && (
                    <div
                      className={`${
                        isCompact4 ? 'text-[7px]' : isFullA4 ? 'text-[10.5px]' : 'text-[8.8px]'
                      } font-bold text-black leading-tight mt-0.5`}
                    >
                      {header.address}
                    </div>
                  )}
                  {header.metaLine && (
                    <div
                      className={`${
                        isCompact4 ? 'text-[6.5px]' : isFullA4 ? 'text-[9.5px]' : 'text-[8px]'
                      } font-bold text-slate-900 leading-tight`}
                    >
                      {header.metaLine}
                    </div>
                  )}
                </div>
              </div>

              {/* Vertically Stacked Exam Title & Admit Card Badge (Per User Red-Arrow Spec) */}
              <div
                className={`w-full flex flex-col items-center justify-center ${
                  isCompact4 ? 'gap-0.5 mt-0.5' : 'gap-1 mt-1'
                } pt-1 border-t border-dashed border-slate-300`}
              >
                {design.badgeOrder === 'badge_above_exam' ? (
                  <>
                    {admitBadgeEl}
                    {examTitleEl}
                  </>
                ) : (
                  <>
                    {examTitleEl}
                    {admitBadgeEl}
                  </>
                )}
              </div>
            </div>

            {/* RIGHT: Passport Photo Frame */}
            <div className="shrink-0 flex flex-col items-center justify-center p-1 bg-white border border-slate-400 rounded-[4px]">
              {!isCompact4 && (
                <div className="w-full text-center pb-0.5 mb-0.5 border-b border-slate-200 flex items-center justify-center gap-0.5">
                  <User size={8} className={design.inkSaver ? 'text-black' : 'text-[#0B5D3B]'} />
                  <span className="text-[6px] font-black text-black tracking-tight">
                    {labels.photoLabel}
                  </span>
                </div>
              )}
              <label
                className={`relative group flex flex-col items-center justify-center overflow-hidden ${
                  student.isSample ? 'cursor-default' : 'cursor-pointer'
                }`}
                style={{
                  width: photoW,
                  height: photoH,
                  border: photoSrc ? '1.5px solid #0f172a' : '1px dashed #64748b',
                  background: photoSrc ? 'transparent' : '#f8fafc',
                  borderRadius: '2px',
                }}
              >
                {photoSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photoSrc} alt={displayName} className="w-full h-full object-cover" />
                ) : (
                  <div className="p-1 text-center space-y-0.5 print:opacity-75">
                    <ImageIcon className={`${isCompact4 ? 'w-3 h-3' : 'w-4 h-4'} text-slate-400 mx-auto print:hidden`} />
                    <span className="text-[6px] font-bold text-slate-500 block leading-tight">
                      {labels.uploadPhotoHint}
                    </span>
                  </div>
                )}
                {!student.isSample && (
                  <>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) onUploadPhoto(student.id, file);
                      }}
                      className="hidden"
                    />
                    <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-[8px] font-bold print:hidden">
                      {labels.changePhotoHint}
                    </div>
                  </>
                )}
              </label>
            </div>
          </div>
        </div>

        {/* ── 2. STUDENT IDENTITY TABLE (100% Crisp Black Ink) ── */}
        <div
          className={
            isCompact4
              ? 'px-2 pt-1 pb-0.5'
              : isFullA4
              ? 'px-5 pt-3 pb-1.5'
              : hasFrontSubjects
              ? 'px-3 pt-1.5 pb-1'
              : 'px-3 pt-2 pb-1'
          }
        >
          <table
            className={`w-full border border-slate-950 text-black ${
              isCompact4
                ? 'text-[8px]'
                : isFullA4
                ? 'text-[12px]'
                : isTwoCol
                ? 'text-[9.5px]'
                : hasFrontSubjects
                ? 'text-[9.8px]'
                : 'text-[10.8px]'
            }`}
            style={{ borderCollapse: 'collapse' }}
          >
            <tbody>
              <tr className="border-b border-slate-950">
                <td
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '5px 9px' : hasFrontSubjects ? '2px 6px' : '3px 7px',
                    width: '23%',
                    background: labelBg,
                  }}
                >
                  {labels.studentName}
                </td>
                <td
                  colSpan={3}
                  className={`font-black text-black ${
                    isCompact4 ? 'text-[9px]' : isFullA4 ? 'text-[14.5px]' : hasFrontSubjects ? 'text-[11px]' : 'text-[12px]'
                  }`}
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '5px 9px' : hasFrontSubjects ? '2px 6px' : '3px 7px',
                  }}
                >
                  {displayName}
                </td>
              </tr>
              <tr className="border-b border-slate-950">
                <td
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                    background: labelBg,
                  }}
                >
                  {labels.fatherName}
                </td>
                <td
                  colSpan={isCompact4 ? 3 : 1}
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                  }}
                >
                  {student.fatherName}
                </td>
                {!isCompact4 && (
                  <>
                    <td
                      className="font-bold text-black border-r border-slate-950"
                      style={{
                        padding: isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                        width: '21%',
                        background: labelBg,
                      }}
                    >
                      {labels.motherName}
                    </td>
                    <td
                      className="font-bold text-black"
                      style={{
                        padding: isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                        width: '28%',
                      }}
                    >
                      {student.motherName}
                    </td>
                  </>
                )}
              </tr>
              <tr className="border-b border-slate-950">
                <td
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                    background: labelBg,
                  }}
                >
                  {labels.classLabel}
                </td>
                <td
                  className="font-black text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                  }}
                >
                  {gradeLabel}
                </td>
                <td
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                    width: '21%',
                    background: labelBg,
                  }}
                >
                  {labels.sectionOrGroup}
                </td>
                <td
                  className="font-black text-black"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                  }}
                >
                  {secGroupLabel}
                </td>
              </tr>
              <tr className="border-b border-slate-950">
                <td
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                    background: labelBg,
                  }}
                >
                  {labels.rollNo}
                </td>
                <td
                  className={`font-mono font-black border-r border-slate-950 ${
                    isCompact4 ? 'text-[10px]' : isFullA4 ? 'text-[15px]' : hasFrontSubjects ? 'text-[11.5px]' : 'text-[12.5px]'
                  }`}
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                    color: brandColor,
                  }}
                >
                  {rollText}
                </td>
                <td
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                    background: labelBg,
                  }}
                >
                  {labels.regNo}
                </td>
                <td
                  className="font-mono font-black text-black"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                  }}
                >
                  {regText}
                </td>
              </tr>
              <tr>
                <td
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                    background: labelBg,
                  }}
                >
                  {labels.religion}
                </td>
                <td
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                  }}
                >
                  {religionText}
                </td>
                <td
                  className="font-bold text-black border-r border-slate-950"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                    background: labelBg,
                  }}
                >
                  {labels.session}
                </td>
                <td
                  className="font-mono font-bold text-black"
                  style={{
                    padding: isCompact4 ? '1.5px 5px' : isFullA4 ? '4.5px 9px' : hasFrontSubjects ? '1.8px 6px' : '2.5px 7px',
                  }}
                >
                  {sessionText}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* ── 3. PER-STUDENT SUBJECTS & ROUTINE ON FRONT CARD ── */}
        {hasFrontSubjects && frontMode === 'compact_two_col' && (() => {
          const items = studentSchedule.slice(0, 12);
          const halfRows = Math.ceil(items.length / 2);
          const leftItems = items.slice(0, halfRows);
          const rightItems = items.slice(halfRows);
          const headerBg = design.inkSaver ? '#f3f4f6' : '#eef2f6';
          const cellPad = isFullA4 ? '2.5px 5px' : '1.4px 4px';
          const headPad = isFullA4 ? '3px 5px' : '1.8px 4px';

          return (
            <div className={isFullA4 ? 'px-5 py-1.5 flex-1' : 'px-3 py-0.5'}>
              {/* Connected Top Title Bar */}
              <div
                className={`flex items-center justify-between border border-b-0 border-slate-950 px-2 ${
                  isFullA4 ? 'py-1' : 'py-[2px]'
                }`}
                style={{ background: design.inkSaver ? '#ffffff' : '#f8fafc' }}
              >
                <span
                  className={`font-black text-black uppercase tracking-wide flex items-center gap-1 ${
                    isFullA4 ? 'text-[10px]' : 'text-[7.5px]'
                  }`}
                >
                  <BookOpen size={isFullA4 ? 11 : 9} />
                  {labels.subjectsHeading} ({formatAdmitDigits(items.length, docLang)})
                </span>
                {items[0]?.examTime && (
                  <span
                    className={`font-mono font-black text-black whitespace-nowrap ${
                      isFullA4 ? 'text-[9.5px]' : 'text-[7.3px]'
                    }`}
                  >
                    {labels.colTime}: {formatAdmitDigits(items[0].examTime, docLang)}
                  </span>
                )}
              </div>

              {/* Structured 8-Column Dual Subject Table with Headers & Full Grid Lines */}
              <table
                className={`w-full border border-slate-950 text-black table-fixed ${
                  isFullA4 ? 'text-[9.8px]' : 'text-[7.5px]'
                }`}
                style={{ borderCollapse: 'collapse' }}
              >
                <thead>
                  <tr
                    className="border-b border-slate-950 font-black text-black"
                    style={{ background: headerBg }}
                  >
                    <th className="border-r border-slate-950 text-center whitespace-nowrap" style={{ width: '5%', padding: headPad }}>
                      {labels.colSl}
                    </th>
                    <th className="border-r border-slate-950 text-center whitespace-nowrap" style={{ width: '6.5%', padding: headPad }}>
                      {labels.colCode}
                    </th>
                    <th className="border-r border-slate-950 text-left truncate" style={{ width: '28.5%', padding: headPad }}>
                      {labels.colSubject}
                    </th>
                    <th className="border-r-[1.5px] border-slate-950 text-center whitespace-nowrap" style={{ width: '10%', padding: headPad }}>
                      {labels.colDate}
                    </th>
                    <th className="border-r border-slate-950 text-center whitespace-nowrap" style={{ width: '5%', padding: headPad }}>
                      {labels.colSl}
                    </th>
                    <th className="border-r border-slate-950 text-center whitespace-nowrap" style={{ width: '6.5%', padding: headPad }}>
                      {labels.colCode}
                    </th>
                    <th className="border-r border-slate-950 text-left truncate" style={{ width: '28.5%', padding: headPad }}>
                      {labels.colSubject}
                    </th>
                    <th className="text-center whitespace-nowrap" style={{ width: '10%', padding: headPad }}>
                      {labels.colDate}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {leftItems.map((leftRow, rIdx) => {
                    const rightRow = rightItems[rIdx] ?? null;
                    const leftIdx = rIdx + 1;
                    const rightIdx = halfRows + rIdx + 1;
                    const leftName = docLang === 'en' ? leftRow.subjectNameEn : leftRow.subjectNameBn;
                    const leftDate = shortenDateForCompact(formatDisplayDateDmy(leftRow.examDate));
                    const rightName = rightRow
                      ? docLang === 'en'
                        ? rightRow.subjectNameEn
                        : rightRow.subjectNameBn
                      : '';
                    const rightDate = rightRow
                      ? shortenDateForCompact(formatDisplayDateDmy(rightRow.examDate))
                      : '';

                    return (
                      <tr key={leftRow.id} className="border-b border-slate-950 last:border-b-0">
                        {/* Left Half */}
                        <td className="border-r border-slate-950 text-center font-mono font-black whitespace-nowrap" style={{ padding: cellPad }}>
                          {formatAdmitDigits(String(leftIdx).padStart(2, '0'), docLang)}
                        </td>
                        <td className="border-r border-slate-950 text-center font-mono font-bold whitespace-nowrap" style={{ padding: cellPad }}>
                          {formatAdmitDigits(leftRow.subjectCode, docLang)}
                        </td>
                        <td className="border-r border-slate-950 font-bold truncate" style={{ padding: cellPad }}>
                          <span>{leftName}</span>
                          {leftRow.isOptional && (
                            <span className="ml-1 px-1 rounded bg-slate-100 border border-slate-400 text-[6.3px] font-black">
                              {labels.optionalTag}
                            </span>
                          )}
                        </td>
                        <td className="border-r-[1.5px] border-slate-950 text-center font-mono font-black whitespace-nowrap" style={{ padding: cellPad }}>
                          {formatAdmitDigits(leftDate, docLang)}
                        </td>

                        {/* Right Half (or cleanly bordered empty cells if odd count) */}
                        <td className="border-r border-slate-950 text-center font-mono font-black whitespace-nowrap" style={{ padding: cellPad }}>
                          {rightRow ? formatAdmitDigits(String(rightIdx).padStart(2, '0'), docLang) : '—'}
                        </td>
                        <td className="border-r border-slate-950 text-center font-mono font-bold whitespace-nowrap" style={{ padding: cellPad }}>
                          {rightRow ? formatAdmitDigits(rightRow.subjectCode, docLang) : '—'}
                        </td>
                        <td className="border-r border-slate-950 font-bold truncate" style={{ padding: cellPad }}>
                          {rightRow ? (
                            <>
                              <span>{rightName}</span>
                              {rightRow.isOptional && (
                                <span className="ml-1 px-1 rounded bg-slate-100 border border-slate-400 text-[6.3px] font-black">
                                  {labels.optionalTag}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="text-center font-mono font-black whitespace-nowrap" style={{ padding: cellPad }}>
                          {rightRow ? formatAdmitDigits(rightDate, docLang) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })()}

        {hasFrontSubjects && frontMode === 'full_table' && (
          <div className={isFullA4 ? 'px-5 py-2 flex-1' : 'px-3 py-1'}>
            <div
              className={`font-black text-black tracking-wide mb-0.5 flex items-center gap-1 ${
                isFullA4 ? 'text-[10.5px]' : 'text-[8px]'
              }`}
            >
              <Calendar size={isFullA4 ? 11 : 9} />
              {labels.subjectsHeading}
            </div>
            <table
              className={`w-full border border-slate-950 text-black ${
                isFullA4 ? 'text-[10.5px]' : 'text-[7.5px]'
              }`}
              style={{ borderCollapse: 'collapse' }}
            >
              <thead>
                <tr
                  className="border-b border-slate-950 font-black text-black"
                  style={{ background: design.inkSaver ? '#f3f4f6' : '#f1f5f9' }}
                >
                  <th className="border-r border-slate-950 px-1.5 py-0.5 text-center whitespace-nowrap w-20">{labels.colDate}</th>
                  {design.showDayColumn && isFullA4 && (
                    <th className="border-r border-slate-950 px-1.5 py-0.5 text-center whitespace-nowrap w-20">{labels.colDay}</th>
                  )}
                  <th className="border-r border-slate-950 px-1.5 py-0.5 text-center whitespace-nowrap w-12">{labels.colCode}</th>
                  <th className="border-r border-slate-950 px-2 py-0.5 text-left">{labels.colSubject}</th>
                  <th className="px-2 py-0.5 text-center whitespace-nowrap" style={{ width: '24%' }}>{labels.colTime}</th>
                </tr>
              </thead>
              <tbody>
                {(isFullA4 ? studentSchedule : studentSchedule.slice(0, 10)).map((row) => {
                  const dayLabel = docLang === 'en' ? row.dayEn : row.dayBn;
                  return (
                    <tr key={row.id} className="border-b border-slate-900 last:border-b-0">
                      <td className="border-r border-slate-950 px-1.5 py-[1.5px] text-center font-mono font-bold whitespace-nowrap">
                        {formatAdmitDigits(formatDisplayDateDmy(row.examDate), docLang)}
                      </td>
                      {design.showDayColumn && isFullA4 && (
                        <td className="border-r border-slate-950 px-1.5 py-[1.5px] text-center font-semibold whitespace-nowrap">
                          {dayLabel || '—'}
                        </td>
                      )}
                      <td className="border-r border-slate-950 px-1.5 py-[1.5px] text-center font-mono font-bold whitespace-nowrap">
                        {formatAdmitDigits(row.subjectCode, docLang)}
                      </td>
                      <td className="border-r border-slate-950 px-2 py-[1.5px] font-bold">
                        {docLang === 'en' ? row.subjectNameEn : row.subjectNameBn}
                        {row.isOptional && (
                          <span className="ml-1.5 px-1 py-0.2 rounded bg-slate-100 border border-slate-400 text-[7px] font-black">
                            {labels.optionalTag}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-[1.5px] text-center font-mono font-bold whitespace-nowrap">
                        {formatAdmitDigits(row.examTime, docLang)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* ── 4. OPTIONAL INSTRUCTIONS STRIP ── */}
        {design.showInstructions && !isCompact4 && (
          <div
            className={`border-t border-slate-900 ${
              isFullA4
                ? 'px-5 py-2 text-[10px]'
                : hasFrontSubjects
                ? 'px-3 py-1 text-[7.3px]'
                : 'px-3 py-1.5 text-[7.8px]'
            } text-black font-semibold`}
            style={{ background: design.inkSaver ? '#ffffff' : '#f8fafc' }}
          >
            <div className={`font-black text-black mb-0.5 ${isFullA4 ? 'text-[10.5px]' : 'text-[7.6px]'}`}>
              {labels.instructionsHeading}:
            </div>
            <div className={`grid ${isFullA4 ? 'grid-cols-2 gap-x-4 gap-y-0.5' : 'grid-cols-2 gap-x-2.5 gap-y-0.5'} leading-tight`}>
              {labels.instructions.map((line, i) => (
                <span key={i}>{line}</span>
              ))}
            </div>
          </div>
        )}

        {/* ── 5. OFFICIAL SIGNATURE FOOTER ── */}
        <div
          className={`flex items-end justify-between text-center border-t border-slate-900 bg-white mt-auto ${
            isCompact4
              ? 'px-3 pt-3.5 pb-1'
              : isFullA4
              ? 'px-10 pt-12 pb-3.5'
              : hasFrontSubjects
              ? 'px-5 pt-4 pb-1.5'
              : 'px-5 pt-6 pb-2'
          }`}
        >
          <div>
            <div
              className="mx-auto border-b border-dashed border-slate-900"
              style={{ width: isCompact4 ? '66px' : isFullA4 ? '130px' : '95px' }}
            />
            <p className={`${isCompact4 ? 'text-[7px]' : isFullA4 ? 'text-[11px]' : 'text-[8.2px]'} font-bold text-black mt-0.5`}>
              {labels.sigExaminee}
            </p>
          </div>
          {!isCompact4 && (
            <div>
              <div
                className="mx-auto border-b border-dashed border-slate-900"
                style={{ width: isFullA4 ? '130px' : '100px' }}
              />
              <p className={`${isFullA4 ? 'text-[11px]' : 'text-[8.2px]'} font-bold text-black mt-0.5`}>
                {header.classTeacherTitle}
              </p>
            </div>
          )}
          <div>
            <div
              className="mx-auto border-b border-dashed border-slate-900"
              style={{ width: isCompact4 ? '74px' : isFullA4 ? '145px' : '110px' }}
            />
            <p className={`${isCompact4 ? 'text-[7.2px]' : isFullA4 ? 'text-[11.5px]' : 'text-[8.5px]'} font-black text-black mt-0.5`}>
              {header.principalTitle}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Back-Part Duplex Routine Card — matches exact card outer dimensions of Front Admit Card
 * so printing duplex (or flipping paper manually) places each student's full Exam Routine
 * & Invigilator Signature sheet directly behind their Admit Card!
 */
function SingleAdmitBackRoutineCard({
  student,
  settings,
  selectedExam,
  docLang,
  layoutId,
  design,
  schedule,
}: {
  student: AdmitCardStudent;
  settings: SchoolSettings;
  selectedExam: string;
  docLang: AdmitDocLang;
  layoutId: AdmitCardLayoutId;
  design: AdmitCardDesignOptions;
  schedule: AdmitScheduleEntry[];
}) {
  const header = getAdmitInstitutionHeader(settings, docLang);
  const labels = getAdmitDocLabels(docLang);
  const examTitle = formatAdmitExamTitle(selectedExam, docLang);
  const gradeLabel = formatAdmitGradeLabel(student.gradeKey, docLang);
  const secGroupLabel = formatAdmitSectionOrGroup(
    student.gradeKey,
    student.section,
    student.groupBn,
    docLang,
  );
  const displayName = docLang === 'en' ? student.nameEn || student.name : student.name;
  const rollText = formatAdmitDigits(student.roll, docLang);
  const regText = formatAdmitDigits(student.studentUid || student.regNo, docLang);

  const studentSchedule = useMemo(
    () => resolveStudentAdmitSchedule(student, schedule),
    [student, schedule],
  );

  const isCompact4 = layoutId === 'compact_four_per_a4';
  const isFullA4 = layoutId === 'single_full_a4';
  const brandColor = design.inkSaver ? '#000000' : '#0B5D3B';

  return (
    <div
      className="admit-card-unit bg-white text-black relative overflow-hidden flex flex-col justify-between"
      style={{
        border: design.showBorder ? '2px solid #0f172a' : '1px solid #94a3b8',
        borderRadius: design.showBorder ? '6px' : '2px',
        height: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div
        className="relative z-10 flex flex-col h-full justify-between"
        style={{
          border: design.showBorder ? '1px solid #475569' : 'none',
          margin: design.showBorder ? '3px' : '0px',
        }}
      >
        {/* 1. Compact Back-Part Header */}
        <div
          className={`border-b-[1.5px] border-slate-900 text-center ${
            isCompact4 ? 'px-2 py-1' : isFullA4 ? 'px-5 py-3' : 'px-3 py-1.5'
          }`}
          style={{ background: design.inkSaver ? '#ffffff' : '#f8fafc' }}
        >
          <div className="flex items-center justify-center gap-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={settings.schoolLogo || '/logo.png'}
              alt=""
              className={`${isCompact4 ? 'w-5 h-5' : isFullA4 ? 'w-9 h-9' : 'w-6 h-6'} object-contain ${
                design.inkSaver ? 'grayscale' : ''
              }`}
            />
            <span
              className={`font-black ${
                docLang === 'en' ? 'uppercase tracking-wide' : ''
              } ${isCompact4 ? 'text-[9.5px]' : isFullA4 ? 'text-[17px]' : 'text-[12.5px]'}`}
              style={{ color: brandColor }}
            >
              {header.schoolName}
            </span>
          </div>
          <div className={`font-bold text-black ${isCompact4 ? 'text-[7.5px]' : isFullA4 ? 'text-[12px]' : 'text-[9.5px]'}`}>
            {examTitle} — <span className="font-black underline">{labels.backBadgeTitle}</span>
          </div>

          {/* Student Matching Identity Strip */}
          <div
            className={`mt-1 px-2 py-0.5 rounded border border-slate-800 bg-white flex flex-wrap items-center justify-between gap-1 font-bold text-black ${
              isCompact4 ? 'text-[7px]' : isFullA4 ? 'text-[11px]' : 'text-[8.5px]'
            }`}
          >
            <span className="truncate font-black">{displayName}</span>
            <span>
              {gradeLabel} ({secGroupLabel}) • {labels.rollNo} <strong className="font-mono">{rollText}</strong> • ID:{' '}
              <strong className="font-mono">{regText}</strong>
            </span>
          </div>
        </div>

        {/* 2. Full Personalized Chronological Routine Table (Single-Line Non-Wrapping Time Column) */}
        <div className={`flex-1 ${isCompact4 ? 'px-2 py-1' : isFullA4 ? 'px-5 py-3' : 'px-3 py-1.5'}`}>
          <table
            className={`w-full border border-slate-950 text-black ${
              isCompact4 ? 'text-[7.2px]' : isFullA4 ? 'text-[11.5px]' : 'text-[8.6px]'
            }`}
            style={{ borderCollapse: 'collapse' }}
          >
            <thead>
              <tr
                className="border-b border-slate-950 font-black text-black"
                style={{ background: design.inkSaver ? '#f3f4f6' : '#eef2f6' }}
              >
                <th className="border-r border-slate-950 px-1.5 py-1 text-center whitespace-nowrap" style={{ width: '5%' }}>
                  {labels.colSl}
                </th>
                <th className="border-r border-slate-950 px-1.5 py-1 text-center whitespace-nowrap" style={{ width: '13%' }}>
                  {labels.colDate}
                </th>
                {design.showDayColumn && !isCompact4 && (
                  <th className="border-r border-slate-950 px-1.5 py-1 text-center whitespace-nowrap" style={{ width: '12%' }}>
                    {labels.colDay}
                  </th>
                )}
                <th className="border-r border-slate-950 px-1.5 py-1 text-center whitespace-nowrap" style={{ width: '7%' }}>
                  {labels.colCode}
                </th>
                <th className="border-r border-slate-950 px-2 py-1 text-left">
                  {labels.colSubject}
                </th>
                <th
                  className={`${
                    design.showInvigilatorSignOnBack && !isCompact4 ? 'border-r border-slate-950' : ''
                  } px-2.5 py-1 text-center whitespace-nowrap`}
                  style={{ width: isCompact4 ? '28%' : '23%' }}
                >
                  {labels.colTime}
                </th>
                {design.showInvigilatorSignOnBack && !isCompact4 && (
                  <th className="px-2 py-1 text-center whitespace-nowrap" style={{ width: '16%' }}>
                    {labels.colInvigilator}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {(isCompact4 ? studentSchedule.slice(0, 10) : studentSchedule).map((row, idx) => {
                const dayLabel = docLang === 'en' ? row.dayEn : row.dayBn;
                return (
                  <tr key={row.id} className="border-b border-slate-900 last:border-b-0">
                    <td className="border-r border-slate-950 px-1.5 py-[2.5px] text-center font-mono font-bold whitespace-nowrap">
                      {formatAdmitDigits(String(idx + 1).padStart(2, '0'), docLang)}
                    </td>
                    <td className="border-r border-slate-950 px-1.5 py-[2.5px] text-center font-mono font-bold whitespace-nowrap">
                      {formatAdmitDigits(formatDisplayDateDmy(row.examDate), docLang)}
                    </td>
                    {design.showDayColumn && !isCompact4 && (
                      <td className="border-r border-slate-950 px-1.5 py-[2.5px] text-center font-semibold whitespace-nowrap">
                        {dayLabel || '—'}
                      </td>
                    )}
                    <td className="border-r border-slate-950 px-1.5 py-[2.5px] text-center font-mono font-bold whitespace-nowrap">
                      {formatAdmitDigits(row.subjectCode, docLang)}
                    </td>
                    <td className="border-r border-slate-950 px-2 py-[2.5px] font-bold">
                      {docLang === 'en' ? row.subjectNameEn : row.subjectNameBn}
                      {row.isOptional && (
                        <span className="ml-1 px-1 rounded bg-slate-100 border border-slate-400 text-[6.8px] font-black">
                          {labels.optionalTag}
                        </span>
                      )}
                    </td>
                    <td
                      className={`${
                        design.showInvigilatorSignOnBack && !isCompact4 ? 'border-r border-slate-950' : ''
                      } px-2.5 py-[2.5px] text-center font-mono font-bold whitespace-nowrap`}
                    >
                      {formatAdmitDigits(row.examTime, docLang)}
                    </td>
                    {design.showInvigilatorSignOnBack && !isCompact4 && (
                      <td className="px-2 py-[2.5px]" />
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 3. Back-Part Hall Rules & Authority Footer */}
        <div
          className={`border-t border-slate-900 ${
            isCompact4 ? 'px-2 py-1 text-[6.8px]' : isFullA4 ? 'px-5 py-2.5 text-[10.5px]' : 'px-3 py-1.5 text-[7.8px]'
          } text-black font-semibold`}
          style={{ background: design.inkSaver ? '#ffffff' : '#f8fafc' }}
        >
          <div className="font-black text-black mb-0.5">{labels.instructionsHeading}:</div>
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-0.5 leading-tight">
            {labels.instructions.map((line, i) => (
              <span key={i}>{line}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export interface AdmitCardSheetCanvasProps {
  pages: AdmitCardStudent[][];
  viewAllPages: boolean;
  currentPage: number;
  settings: SchoolSettings;
  selectedExam: string;
  docLang: AdmitDocLang;
  layoutId: AdmitCardLayoutId;
  design: AdmitCardDesignOptions;
  schedule: AdmitScheduleEntry[];
  photoMap: Record<string, string>;
  draggingStudentId: string | null;
  onDragStudentChange: (id: string | null) => void;
  onUploadPhoto: (studentId: string, file: File) => void;
}

interface PhysicalSheetDescriptor {
  key: string;
  logicalPageNum: number;
  side: 'front' | 'back';
  cards: Array<AdmitCardStudent | null>;
}

export function AdmitCardSheetCanvas({
  pages,
  viewAllPages,
  currentPage,
  settings,
  selectedExam,
  docLang,
  layoutId,
  design,
  schedule,
  photoMap,
  draggingStudentId,
  onDragStudentChange,
  onUploadPhoto,
}: AdmitCardSheetCanvasProps) {
  const labels = getAdmitDocLabels(docLang);
  const isLandscape = layoutId === 'two_col_grid';
  const isCompact4 = layoutId === 'compact_four_per_a4';
  const isFullA4 = layoutId === 'single_full_a4';

  const physicalSheets = useMemo<PhysicalSheetDescriptor[]>(() => {
    const out: PhysicalSheetDescriptor[] = [];
    const sideMode = design.printSideMode || 'front_only';

    pages.forEach((pageCards, idx) => {
      const logicalPageNum = idx + 1;
      if (sideMode === 'front_only' || sideMode === 'front_and_back') {
        out.push({
          key: `admit-sheet-${logicalPageNum}-front`,
          logicalPageNum,
          side: 'front',
          cards: pageCards,
        });
      }
      if (sideMode === 'back_only' || sideMode === 'front_and_back') {
        out.push({
          key: `admit-sheet-${logicalPageNum}-back`,
          logicalPageNum,
          side: 'back',
          cards: mirrorCardsForDuplexBack(pageCards, layoutId, design.duplexMirrorHorizontal),
        });
      }
    });
    return out;
  }, [pages, design.printSideMode, design.duplexMirrorHorizontal, layoutId]);

  const renderCardSlot = (st: AdmitCardStudent | null, side: 'front' | 'back') => {
    if (!st) {
      return <div className="h-full w-full" />;
    }
    if (side === 'back') {
      return (
        <SingleAdmitBackRoutineCard
          student={st}
          settings={settings}
          selectedExam={selectedExam}
          docLang={docLang}
          layoutId={layoutId}
          design={design}
          schedule={schedule}
        />
      );
    }
    return (
      <SingleAdmitCard
        student={st}
        settings={settings}
        selectedExam={selectedExam}
        docLang={docLang}
        layoutId={layoutId}
        design={design}
        schedule={schedule}
        photoMap={photoMap}
        draggingStudentId={draggingStudentId}
        onDragStudentChange={onDragStudentChange}
        onUploadPhoto={onUploadPhoto}
      />
    );
  };

  return (
    <div className="space-y-6 print:space-y-0">
      {physicalSheets.map((sheet, sheetIdx) => {
        const isLastPhysical = sheetIdx === physicalSheets.length - 1;
        const hiddenOnScreen = !viewAllPages && currentPage !== sheet.logicalPageNum;

        return (
          <React.Fragment key={sheet.key}>
            {/* Screen-Only Sheet Label when Duplex / Back mode is active */}
            {!hiddenOnScreen && design.printSideMode !== 'front_only' && (
              <div className="max-w-[780px] mx-auto flex items-center justify-between px-2 -mb-4 text-[11px] font-black text-slate-600 dark:text-slate-300 print:hidden">
                <span>
                  {docLang === 'en' ? `Sheet ${sheet.logicalPageNum}` : `পাতা ${formatAdmitDigits(sheet.logicalPageNum, 'bn')}`} —{' '}
                  <span className={sheet.side === 'back' ? 'text-indigo-600 dark:text-indigo-400' : 'text-[#0B5D3B] dark:text-emerald-400'}>
                    {sheet.side === 'back' ? labels.backPageTag : labels.frontPageTag}
                  </span>
                </span>
                {sheet.side === 'back' && (isLandscape || isCompact4) && design.duplexMirrorHorizontal && (
                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400">
                    ⇄ ডুপ্লেক্স মিরর অ্যালাইনড
                  </span>
                )}
              </div>
            )}

            <div
              style={hiddenOnScreen ? { display: 'none' } : undefined}
              className={`admit-a4-sheet mx-auto bg-white shadow-md dark:shadow-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl print:shadow-none print:border-0 print:rounded-none ${
                !isLastPhysical ? 'admit-page-break' : ''
              } ${
                isLandscape
                  ? 'w-full max-w-[1060px] p-4 sm:p-5 print:w-[297mm] print:h-[209mm] print:p-[6mm]'
                  : 'w-full max-w-[780px] p-4 sm:p-5 print:w-[210mm] print:h-[296mm] print:p-[6mm]'
              }`}
            >
              {/* 1 PER A4 (Full Page Board-Style) */}
              {isFullA4 && (
                <div className="min-h-[820px] print:h-full">
                  {renderCardSlot(sheet.cards[0] ?? null, sheet.side)}
                </div>
              )}

              {/* 2 PER A4 PORTRAIT (A5 x 2 Stacked) */}
              {layoutId === 'a5_two_per_a4' && (
                <div className="flex flex-col justify-between gap-4 print:gap-0 print:h-full">
                  {sheet.cards.map((st, cardIdx) => (
                    <React.Fragment key={st?.id || `empty-${cardIdx}`}>
                      <div className="print:h-[138mm]">
                        {renderCardSlot(st, sheet.side)}
                      </div>
                      {cardIdx === 0 && sheet.cards.length > 1 && design.showCutGuide && (
                        <div className="flex items-center justify-center gap-2 py-0.5 print:py-1">
                          <div className="flex-1 border-b border-dashed border-slate-400" />
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[8px] font-bold border border-slate-300">
                            <Scissors size={9} /> {labels.cutGuideText}
                          </span>
                          <div className="flex-1 border-b border-dashed border-slate-400" />
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}

              {/* 4 PER A4 PORTRAIT (2x2 Eco Compact Grid) */}
              {isCompact4 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 print:gap-3 print:h-full">
                  {sheet.cards.map((st, cardIdx) => (
                    <div
                      key={st?.id || `empty4-${cardIdx}`}
                      className={`min-h-[300px] print:h-[139mm] ${
                        design.showCutGuide && st ? 'p-0.5 border border-dashed border-slate-300 rounded-md' : ''
                      }`}
                    >
                      {renderCardSlot(st, sheet.side)}
                    </div>
                  ))}
                </div>
              )}

              {/* 2-COLUMN A4 LANDSCAPE SIDE-BY-SIDE */}
              {isLandscape && (
                <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4 print:gap-4 print:h-full">
                  {sheet.cards.map((st, idx) => (
                    <div
                      key={st?.id || `emptyL-${idx}`}
                      className={`min-h-[500px] print:h-full ${
                        design.showCutGuide && idx === 0
                          ? 'md:border-r md:border-dashed md:border-slate-400 md:pr-4 print:border-r print:border-dashed print:border-slate-500 print:pr-4'
                          : ''
                      }`}
                    >
                      {renderCardSlot(st, sheet.side)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}

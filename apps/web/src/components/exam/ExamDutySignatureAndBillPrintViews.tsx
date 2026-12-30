'use client';

import React from 'react';
import type { SchoolSettings } from '@/services/settingsService';
import type { TeacherRecord } from '@/services/teacherRBACService';
import type { RoomDoorSummary } from '@/lib/seatPlanUtils';
import {
  formatSeatPrintDigits,
  formatSeatPrintExam,
  getSeatPlanInstitutionHeader,
  type SeatPrintLang,
} from '@/lib/seatPlanPrintUtils';
import {
  formatExamDateBn,
  getBanglaWeekdayLabel,
} from '@/lib/examRoutineUtils';
import type {
  ComputedExamDutyBill,
  ExamDutyRosterPlan,
  ExamSessionDutyAssignment,
} from '@/lib/examDutyStudioUtils';

function PrintDocHeader({
  settings,
  examTitle,
  subtitle,
  metaLine,
  docLang = 'bn',
}: {
  settings: SchoolSettings | null;
  examTitle: string;
  subtitle: string;
  metaLine?: string;
  docLang?: SeatPrintLang;
}) {
  const header = getSeatPlanInstitutionHeader(settings, docLang);
  const formattedExam = formatSeatPrintExam(examTitle, docLang);

  return (
    <div className="flex items-center justify-between gap-4 border-b-2 border-slate-900 dark:border-slate-700 pb-3 print:border-black">
      <div className="flex items-center gap-3 min-w-0">
        {settings?.schoolLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={settings.schoolLogo}
            alt="School Logo"
            className="w-12 h-12 object-contain shrink-0"
          />
        ) : null}
        <div className="min-w-0">
          <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white leading-tight print:text-black">
            {header.schoolName}
          </div>
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 print:text-black">
            {[header.address, header.eiinText].filter(Boolean).join(' • ')}
          </div>
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="text-sm font-black text-[#0B5D3B] dark:text-emerald-400 print:text-black">
          {formattedExam}
        </div>
        <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200 print:text-black">
          {subtitle}
        </div>
        {metaLine && (
          <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400 print:text-black mt-0.5">
            {metaLine}
          </div>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. DAILY / SHIFT-WISE TEACHER & STAFF DUTY ATTENDANCE SIGNATURE SHEET
// ─────────────────────────────────────────────────────────────────────────────

export function DailyDutySignatureSheetPrintView({
  plan,
  sessionsToRender,
  personnelById,
  summariesByRoomId,
  settings,
  docLang = 'bn',
}: {
  plan: ExamDutyRosterPlan;
  sessionsToRender: ExamSessionDutyAssignment[];
  personnelById: Map<string, TeacherRecord>;
  summariesByRoomId: Map<string, RoomDoorSummary>;
  settings: SchoolSettings | null;
  docLang?: SeatPrintLang;
}) {
  const isEn = docLang === 'en';

  if (sessionsToRender.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 text-center text-xs font-bold text-slate-500 border border-slate-200 dark:border-slate-800">
        স্বাক্ষর তালিকা প্রিন্ট করার জন্য আগে অন্তত একটি পরীক্ষার তারিখ ও শিফটে ডিউটি বণ্টন করুন।
      </div>
    );
  }

  return (
    <div className="space-y-6 print:space-y-0">
      {sessionsToRender.map((sess, sIdx) => {
        const isLast = sIdx === sessionsToRender.length - 1;
        const shiftText =
          sess.shift === 'Morning'
            ? isEn
              ? 'Morning Shift'
              : 'সকাল শিফট'
            : isEn
              ? 'Afternoon Shift'
              : 'বিকাল শিফট';
        const dateText = isEn ? sess.date : formatExamDateBn(sess.date);
        const weekdayBn = getBanglaWeekdayLabel(sess.date);
        const metaLine = [
          `${isEn ? 'Date' : 'তারিখ'}: ${dateText}${!isEn && weekdayBn ? ` (${weekdayBn})` : ''}`,
          shiftText,
          sess.subjectSummary || '',
        ]
          .filter(Boolean)
          .join(' • ');

        // Flatten room invigilator rows + reliever rows for clean signature lines
        const teacherRows: Array<{
          key: string;
          dutyLabel: string;
          isReliever: boolean;
          personName: string;
          designation: string;
          examineeInfo: string;
        }> = [];

        sess.roomDuties.forEach((rd) => {
          const roomSum = summariesByRoomId.get(rd.roomId);
          const examineeInfo = roomSum
            ? `${formatSeatPrintDigits(roomSum.totalAssigned, docLang)}${isEn ? '' : ' জন'}`
            : '—';

          if (rd.teacherIds.length === 0) {
            teacherRows.push({
              key: `${rd.roomId}-empty`,
              dutyLabel: `${isEn ? 'Room' : 'কক্ষ নং'} ${formatSeatPrintDigits(rd.roomNo, docLang)}`,
              isReliever: false,
              personName: isEn ? 'Unassigned' : 'অনির্ধারিত',
              designation: '—',
              examineeInfo,
            });
          } else {
            rd.teacherIds.forEach((tid, idx) => {
              const rec = personnelById.get(tid);
              teacherRows.push({
                key: `${rd.roomId}-${tid}-${idx}`,
                dutyLabel: `${isEn ? 'Room' : 'কক্ষ নং'} ${formatSeatPrintDigits(rd.roomNo, docLang)}`,
                isReliever: false,
                personName: rec?.name || rd.teacherNames[idx] || '—',
                designation: rec?.designation || (isEn ? 'Assistant Teacher' : 'সহকারী শিক্ষক'),
                examineeInfo,
              });
            });
          }
        });

        sess.relieverIds.forEach((rid, idx) => {
          const rec = personnelById.get(rid);
          teacherRows.push({
            key: `reliever-${rid}-${idx}`,
            dutyLabel: isEn
              ? `Reliever (${sess.shift})`
              : `রিলিভার (${sess.shift === 'Morning' ? 'সকাল' : 'বিকাল'})`,
            isReliever: true,
            personName: rec?.name || sess.relieverNames[idx] || '—',
            designation: rec?.designation || (isEn ? 'Assistant Teacher' : 'সহকারী শিক্ষক'),
            examineeInfo: isEn ? 'All Rooms' : 'সকল কক্ষ সহায়তা',
          });
        });

        return (
          <div
            key={sess.sessionId}
            className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 print:border-0 print:rounded-none print:p-0 print:text-black ${
              isLast ? 'seat-print-last' : 'seat-print-break'
            }`}
          >
            <PrintDocHeader
              settings={settings}
              examTitle={plan.examTitle}
              subtitle={
                isEn
                  ? 'TEACHER & STAFF EXAM DUTY ATTENDANCE & SIGNATURE SHEET'
                  : 'শিক্ষক ও কর্মচারী পরীক্ষা ডিউটি উপস্থিতি ও স্বাক্ষর তালিকা'
              }
              metaLine={metaLine}
              docLang={docLang}
            />

            {/* Block 1: Hall Secretary (Headmaster) & Hall Superintendent */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 print:grid-cols-2">
              <div className="rounded-xl border border-slate-300 dark:border-slate-700 p-3 flex items-center justify-between gap-3 print:border-black">
                <div>
                  <div className="text-[10.5px] font-black uppercase tracking-wide text-[#0B5D3B] dark:text-emerald-400 print:text-black">
                    {isEn ? 'Hall Secretary' : 'হল সচিব (প্রধান শিক্ষক)'}
                  </div>
                  <div className="text-sm font-black text-slate-900 dark:text-white print:text-black">
                    {plan.hallSecretaryName || '—'}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 print:text-black">
                    {plan.hallSecretaryDesignation}
                  </div>
                </div>
                <div className="w-28 pt-6 border-b border-dashed border-slate-400 print:border-black text-center text-[10px] font-bold text-slate-400 print:text-black">
                  {isEn ? 'Signature' : 'স্বাক্ষর'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-300 dark:border-slate-700 p-3 flex items-center justify-between gap-3 print:border-black">
                <div>
                  <div className="text-[10.5px] font-black uppercase tracking-wide text-indigo-700 dark:text-indigo-300 print:text-black">
                    {isEn ? 'Hall Superintendent' : 'হল সুপার'}
                  </div>
                  <div className="text-sm font-black text-slate-900 dark:text-white print:text-black">
                    {plan.hallSuperName || '—'}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 print:text-black">
                    {plan.hallSuperDesignation}
                  </div>
                </div>
                <div className="w-28 pt-6 border-b border-dashed border-slate-400 print:border-black text-center text-[10px] font-bold text-slate-400 print:text-black">
                  {isEn ? 'Signature' : 'স্বাক্ষর'}
                </div>
              </div>
            </div>

            {/* Block 2: Room Invigilators & Reliever Teachers Signature Table */}
            <div className="space-y-1.5">
              <h4 className="text-xs font-black text-slate-900 dark:text-white print:text-black">
                {isEn
                  ? 'A. Room Invigilators & Reliever Teachers'
                  : 'ক. কক্ষ পরিদর্শক ও রিলিভার শিক্ষকবৃন্দের ডিউটি ও স্বাক্ষর তালিকা'}
              </h4>
              <table className="w-full text-xs border-collapse print:text-black">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white print:bg-slate-100 print:text-black">
                    <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-10 text-center">
                      {isEn ? 'SL' : 'ক্র.'}
                    </th>
                    <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-32 text-left">
                      {isEn ? 'Room / Duty' : 'কক্ষ নং / দায়িত্ব'}
                    </th>
                    <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black text-left">
                      {isEn ? 'Teacher Name & Designation' : 'শিক্ষকের নাম ও পদবী'}
                    </th>
                    <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-24 text-center">
                      {isEn ? 'Examinees' : 'পরীক্ষার্থী'}
                    </th>
                    <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-24 text-center">
                      {isEn ? 'In-Time' : 'উপস্থিতির সময়'}
                    </th>
                    <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-36 text-center">
                      {isEn ? 'Teacher Signature' : 'শিক্ষকের স্বাক্ষর'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {teacherRows.map((row, idx) => (
                    <tr
                      key={row.key}
                      className={`seat-avoid-break ${
                        row.isReliever
                          ? 'bg-amber-50/50 dark:bg-amber-950/20 print:bg-white'
                          : ''
                      }`}
                    >
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                        {formatSeatPrintDigits(idx + 1, docLang)}
                      </td>
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black font-black">
                        {row.dutyLabel}
                      </td>
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black">
                        <span className="font-black text-slate-900 dark:text-white print:text-black">
                          {row.personName}
                        </span>
                        <span className="ml-1.5 text-[11px] font-semibold text-slate-500 print:text-black">
                          ({row.designation})
                        </span>
                      </td>
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                        {row.examineeInfo}
                      </td>
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center" />
                      <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black h-10" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Block 3: Support Staff Duty & Signature Table */}
            <div className="space-y-1.5">
              <h4 className="text-xs font-black text-slate-900 dark:text-white print:text-black">
                {isEn
                  ? 'B. Support Staff Exam Duty & Signature List'
                  : 'খ. পরীক্ষা ডিউটিরত কর্মচারীবৃন্দের উপস্থিতি ও স্বাক্ষর তালিকা'}
              </h4>
              {sess.staffDuties.length === 0 ? (
                <div className="p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-500 print:border-black print:text-black">
                  {isEn
                    ? 'No staff assigned for this shift.'
                    : 'এই শিফটে কোনো কর্মচারী ডিউটি নির্ধারিত নেই।'}
                </div>
              ) : (
                <table className="w-full text-xs border-collapse print:text-black">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white print:bg-slate-100 print:text-black">
                      <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-10 text-center">
                        {isEn ? 'SL' : 'ক্র.'}
                      </th>
                      <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black text-left">
                        {isEn ? 'Staff Name & Designation' : 'কর্মচারীর নাম ও পদবী'}
                      </th>
                      <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black text-left">
                        {isEn ? 'Assigned Responsibility' : 'নির্ধারিত দায়িত্ব'}
                      </th>
                      <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-24 text-center">
                        {isEn ? 'Shift' : 'শিফট'}
                      </th>
                      <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-36 text-center">
                        {isEn ? 'Staff Signature' : 'কর্মচারীর স্বাক্ষর'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sess.staffDuties.map((sd, idx) => (
                      <tr key={`${sd.staffId}-${idx}`} className="seat-avoid-break">
                        <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                          {formatSeatPrintDigits(idx + 1, docLang)}
                        </td>
                        <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black">
                          <span className="font-black text-slate-900 dark:text-white print:text-black">
                            {sd.staffName}
                          </span>
                          <span className="ml-1.5 text-[11px] font-semibold text-slate-500 print:text-black">
                            ({sd.designation})
                          </span>
                        </td>
                        <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black font-semibold">
                          {sd.taskLabel}
                        </td>
                        <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                          {shiftText}
                        </td>
                        <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black h-10" />
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Footer Approval Signatures */}
            <div className="grid grid-cols-2 gap-8 pt-10 text-xs font-bold text-slate-800 dark:text-slate-200 print:text-black seat-avoid-break">
              <div>
                <div className="w-48 border-t border-slate-700 print:border-black pt-1 text-center">
                  {isEn ? 'Hall Superintendent' : `হল সুপার (${plan.hallSuperName || ''})`}
                </div>
              </div>
              <div className="text-right">
                <div className="w-52 ml-auto border-t border-slate-700 print:border-black pt-1 text-center">
                  {isEn
                    ? 'Hall Secretary / Headmaster'
                    : `হল সচিব ও প্রধান শিক্ষক`}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. FULL-EXAM MASTER BY-ROTATION DUTY REGISTER PRINT VIEW
// ─────────────────────────────────────────────────────────────────────────────

export function MasterExamDutyRegisterPrintView({
  plan,
  billSummary,
  settings,
  docLang = 'bn',
}: {
  plan: ExamDutyRosterPlan;
  billSummary: ComputedExamDutyBill;
  settings: SchoolSettings | null;
  docLang?: SeatPrintLang;
}) {
  const isEn = docLang === 'en';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 print:border-0 print:rounded-none print:p-0 print:text-black">
      <PrintDocHeader
        settings={settings}
        examTitle={plan.examTitle}
        subtitle={
          isEn
            ? 'MASTER BY-ROTATION EXAMINATION DUTY ROSTER (TEACHERS & STAFF)'
            : 'মাস্টার বাই-রোটেশন পরীক্ষা ডিউটি রোস্টার (শিক্ষক ও কর্মচারী)'
        }
        metaLine={`${isEn ? 'Hall Secretary' : 'হল সচিব'}: ${plan.hallSecretaryName} • ${
          isEn ? 'Hall Super' : 'হল সুপার'
        }: ${plan.hallSuperName || '—'}`}
        docLang={docLang}
      />

      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse print:text-black">
          <thead>
            <tr className="bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white print:bg-slate-100 print:text-black">
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-10 text-center">
                {isEn ? 'SL' : 'ক্র.'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-32 text-left">
                {isEn ? 'Date & Shift' : 'তারিখ ও শিফট'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black text-left">
                {isEn ? 'Room Invigilators (By-Rotation)' : 'কক্ষ পরিদর্শকবৃন্দ (বাই-রোটেশন)'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-40 text-left">
                {isEn ? 'Reliever' : 'রিলিভার শিক্ষক'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-48 text-left">
                {isEn ? 'Support Staff' : 'কর্মচারী ডিউটি'}
              </th>
            </tr>
          </thead>
          <tbody>
            {plan.sessions.map((sess, idx) => (
              <tr key={sess.sessionId} className="seat-avoid-break">
                <td className="p-2 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                  {formatSeatPrintDigits(idx + 1, docLang)}
                </td>
                <td className="p-2 border border-slate-300 dark:border-slate-700 print:border-black">
                  <div className="font-black">
                    {isEn ? sess.date : formatExamDateBn(sess.date)}
                  </div>
                  <div className="text-[11px] font-bold text-[#0B5D3B] dark:text-emerald-400 print:text-black">
                    {sess.shift === 'Morning'
                      ? isEn
                        ? 'Morning'
                        : 'সকাল'
                      : isEn
                        ? 'Afternoon'
                        : 'বিকাল'}
                    {sess.subjectSummary ? ` • ${sess.subjectSummary}` : ''}
                  </div>
                </td>
                <td className="p-2 border border-slate-300 dark:border-slate-700 print:border-black">
                  <div className="flex flex-wrap gap-1.5">
                    {sess.roomDuties.map((rd) => (
                      <span
                        key={rd.roomId}
                        className="inline-block px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-bold print:bg-white print:border print:border-black"
                      >
                        <strong>কক্ষ {formatSeatPrintDigits(rd.roomNo, docLang)}:</strong>{' '}
                        {rd.teacherNames.join(', ') || '—'}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="p-2 border border-slate-300 dark:border-slate-700 print:border-black font-black text-amber-800 dark:text-amber-300 print:text-black">
                  {sess.relieverNames.join(', ') || '—'}
                </td>
                <td className="p-2 border border-slate-300 dark:border-slate-700 print:border-black font-semibold">
                  {sess.staffDuties.map((s) => `${s.staffName} (${s.designation})`).join(', ') ||
                    '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Compact Equal Distribution Summary */}
      <div className="space-y-1.5 seat-avoid-break">
        <h4 className="text-xs font-black text-slate-800 dark:text-slate-200 print:text-black">
          {isEn
            ? 'Person-wise Total Duty Summary'
            : 'শিক্ষক ও কর্মচারীওয়ারী সমহারে বণ্টিত মোট ডিউটি সারসংক্ষেপ'}
        </h4>
        <div className="flex flex-wrap gap-1.5">
          {billSummary.activeRows.map((r) => (
            <span
              key={r.personId}
              className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold print:bg-white print:border-black"
            >
              {r.name} ({r.roleLabelBn}):{' '}
              <strong>{formatSeatPrintDigits(r.effectiveDuties, docLang)}</strong>
            </span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-8 pt-8 text-xs font-bold text-slate-800 dark:text-slate-200 print:text-black seat-avoid-break">
        <div>
          <div className="w-48 border-t border-slate-700 print:border-black pt-1 text-center">
            {isEn ? 'Hall Superintendent' : 'হল সুপার'}
          </div>
        </div>
        <div className="text-right">
          <div className="w-52 ml-auto border-t border-slate-700 print:border-black pt-1 text-center">
            {isEn ? 'Hall Secretary / Headmaster' : 'হল সচিব ও প্রধান শিক্ষক'}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. OFFICIAL AUTO EXAM DUTY HONORARIUM BILL & ACQUITTANCE SHEET
// ─────────────────────────────────────────────────────────────────────────────

export function ExamDutyHonorariumBillPrintView({
  examTitle,
  bill,
  postedVoucherNo,
  settings,
  docLang = 'bn',
}: {
  examTitle: string;
  bill: ComputedExamDutyBill;
  postedVoucherNo?: string;
  settings: SchoolSettings | null;
  docLang?: SeatPrintLang;
}) {
  const isEn = docLang === 'en';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 print:border-0 print:rounded-none print:p-0 print:text-black">
      <PrintDocHeader
        settings={settings}
        examTitle={examTitle}
        subtitle={
          isEn
            ? 'EXAMINATION DUTY HONORARIUM BILL & PAYMENT ACQUITTANCE SHEET'
            : 'শিক্ষক ও কর্মচারী পরীক্ষা ডিউটি সম্মানী বিল ও প্রাপ্তি স্বাক্ষর তালিকা'
        }
        metaLine={
          postedVoucherNo
            ? `${isEn ? 'Voucher No' : 'ভাউচার নং'}: ${postedVoucherNo}`
            : undefined
        }
        docLang={docLang}
      />

      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse print:text-black">
          <thead>
            <tr className="bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white print:bg-slate-100 print:text-black">
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-9 text-center">
                {isEn ? 'SL' : 'ক্র.'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black text-left">
                {isEn ? 'Name & Designation' : 'নাম ও পদবী'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-32 text-left">
                {isEn ? 'Role' : 'দায়িত্বের ধরন'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-32 text-center">
                {isEn ? 'Duty Breakdown' : 'ডিউটি বিবরণ'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-16 text-center">
                {isEn ? 'Total' : 'মোট ডিউটি'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-20 text-right">
                {isEn ? 'Rate (৳)' : 'হার (৳)'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-20 text-right">
                {isEn ? 'Adj. (৳)' : 'ভাতা/কর্তন'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-24 text-right">
                {isEn ? 'Net Payable (৳)' : 'নিট প্রদেয় (৳)'}
              </th>
              <th className="p-2 border border-slate-300 dark:border-slate-700 print:border-black w-36 text-center">
                {isEn ? 'Receiver Signature' : 'প্রাপকের স্বাক্ষর'}
              </th>
            </tr>
          </thead>
          <tbody>
            {bill.activeRows.map((row, idx) => {
              const netAdj = row.extraAllowance - row.deduction;
              const breakdown = row.isFixedLumpSum
                ? isEn
                  ? 'Fixed Honorarium'
                  : 'এককালীন সম্মানী'
                : row.role === 'room_invigilator'
                  ? isEn
                    ? `Room: ${row.roomDuties} + Rel: ${row.relieverDuties}`
                    : `কক্ষ: ${formatSeatPrintDigits(row.roomDuties, docLang)} + রিলিভার: ${formatSeatPrintDigits(row.relieverDuties, docLang)}`
                  : row.role === 'staff_duty'
                    ? isEn
                      ? `Staff Duty: ${row.staffDuties}`
                      : `স্টাফ ডিউটি: ${formatSeatPrintDigits(row.staffDuties, docLang)}`
                    : `${formatSeatPrintDigits(row.rosterDuties, docLang)}`;

              return (
                <tr key={row.personId} className="seat-avoid-break">
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-bold">
                    {formatSeatPrintDigits(idx + 1, docLang)}
                  </td>
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black">
                    <div className="font-black text-slate-900 dark:text-white print:text-black">
                      {row.name}
                    </div>
                    <div className="text-[10.5px] font-semibold text-slate-500 print:text-black">
                      {row.designation}
                      {row.remarks ? ` • ${row.remarks}` : ''}
                    </div>
                  </td>
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black font-bold">
                    {isEn ? row.roleLabelEn : row.roleLabelBn}
                  </td>
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-semibold">
                    {breakdown}
                  </td>
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center font-black">
                    {row.isFixedLumpSum
                      ? isEn
                        ? 'Lump'
                        : 'এককালীন'
                      : formatSeatPrintDigits(row.effectiveDuties, docLang)}
                  </td>
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-right font-bold">
                    ৳{formatSeatPrintDigits(row.unitRate, docLang)}
                  </td>
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-right font-semibold">
                    {netAdj === 0
                      ? '—'
                      : netAdj > 0
                        ? `+৳${formatSeatPrintDigits(netAdj, docLang)}`
                        : `-৳${formatSeatPrintDigits(Math.abs(netAdj), docLang)}`}
                  </td>
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-right font-black text-slate-950 dark:text-white print:text-black">
                    ৳{formatSeatPrintDigits(row.netPayable, docLang)}
                  </td>
                  <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black h-11" />
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-slate-100 dark:bg-slate-800 font-black text-slate-950 dark:text-white print:bg-slate-100 print:text-black seat-avoid-break">
              <td
                colSpan={4}
                className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-right"
              >
                {isEn ? 'Grand Total Payable:' : 'সর্বমোট প্রদেয় বিল:'}
              </td>
              <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-center">
                {formatSeatPrintDigits(bill.totalDutyUnits, docLang)}
              </td>
              <td
                colSpan={2}
                className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-right"
              />
              <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black text-right text-sm">
                ৳{formatSeatPrintDigits(bill.grandTotal, docLang)}
              </td>
              <td className="p-2.5 border border-slate-300 dark:border-slate-700 print:border-black" />
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-black text-slate-900 dark:text-white print:bg-white print:border-black print:text-black seat-avoid-break">
        {isEn ? 'In Words (BDT): ' : 'কথায়: '}
        {bill.grandTotalWordsBn}
      </div>

      <div className="grid grid-cols-3 gap-6 pt-10 text-xs font-bold text-slate-800 dark:text-slate-200 print:text-black seat-avoid-break">
        <div>
          <div className="w-40 border-t border-slate-700 print:border-black pt-1 text-center">
            {isEn ? 'Prepared By / Accountant' : 'প্রস্তুতকারক / হিসাবরক্ষক'}
          </div>
        </div>
        <div className="text-center">
          <div className="w-40 mx-auto border-t border-slate-700 print:border-black pt-1 text-center">
            {isEn ? 'Hall Superintendent' : 'হল সুপার'}
          </div>
        </div>
        <div className="text-right">
          <div className="w-48 ml-auto border-t border-slate-700 print:border-black pt-1 text-center">
            {isEn ? 'Approved By (Hall Secretary / HM)' : 'হল সচিব ও প্রধান শিক্ষক (অনুমোদনকারী)'}
          </div>
        </div>
      </div>
    </div>
  );
}

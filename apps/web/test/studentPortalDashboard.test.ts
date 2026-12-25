import { describe, expect, it } from 'vitest';
import {
  buildStudentAttendanceReport,
  sanitizeCertificateForPortal,
  sanitizeClassRoutineForPortal,
  sanitizeFeeSummaryForPortal,
  sanitizeStudentForPortal,
  verifyStudentPortalPasscode,
} from '@/lib/studentPortalUtils';

describe('Student & Guardian Portal Utilities & Security Isolation', () => {
  it('verifies last 4 digits of guardian mobile, rejects weak defaults and mismatched passcodes', () => {
    const student = {
      id: 'st-101',
      mobile: '01712345678',
      dob: '2012-05-14',
      portalPin: '1234', // weak default must be ignored
    };
    expect(verifyStudentPortalPasscode(student, '5678').verified).toBe(true);
    expect(verifyStudentPortalPasscode(student, '৫৬৭৮').verified).toBe(true); // Bangla digits
    expect(verifyStudentPortalPasscode(student, '2012-05-14').verified).toBe(true);
    expect(verifyStudentPortalPasscode(student, '1234').verified).toBe(false);
    expect(verifyStudentPortalPasscode(student, '9999').verified).toBe(false);
  });

  it('aggregates attendance strictly for the target student, deduplicating dates and isolating peers/classes', () => {
    const entries = [
      {
        storageKey: 'sms_attendance_2026-11-01_6th-A',
        value: JSON.stringify([
          { id: 'st-1', roll: '01', grade: '6th', branch: 'A', status: 'Present', checkInTime: '09:50' },
          { id: 'st-2', roll: '02', grade: '6th', branch: 'A', status: 'Absent', reason: 'Sick' },
        ]),
      },
      {
        // Duplicate save on same calendar date (later entry with exact ID match)
        storageKey: 'sms_attendance_2026-11-01_6th-A',
        value: JSON.stringify([
          { id: 'st-1', roll: '1', grade: '6th', branch: 'A', status: 'Present', checkInTime: '09:48' },
        ]),
      },
      {
        storageKey: 'sms_attendance_2026-11-02_6th-A',
        value: JSON.stringify([
          { id: 'st-1', roll: '01', grade: '6th', branch: 'A', status: 'Absent', reason: 'Fever' },
        ]),
      },
      {
        storageKey: 'sms_attendance_2026-10-15_6th-A',
        value: JSON.stringify([
          { id: 'st-1', roll: '01', grade: '6th', branch: 'A', status: 'Leave', reason: 'Family' },
        ]),
      },
      {
        // Different class same roll — MUST be ignored
        storageKey: 'sms_attendance_2026-11-03_7th-A',
        value: JSON.stringify([
          { id: 'st-99', roll: '01', grade: '7th', branch: 'A', status: 'Absent' },
        ]),
      },
    ];

    const report = buildStudentAttendanceReport(entries, {
      id: 'st-1',
      roll: '০১',
      grade: '6th',
      section: 'A',
    });

    expect(report.totalDays).toBe(3);
    expect(report.presentDays).toBe(1);
    expect(report.absentDays).toBe(1);
    expect(report.leaveDays).toBe(1);
    expect(report.attendancePct).toBe(33.3);
    expect(report.monthlyBreakdown.map((m) => m.monthKey)).toEqual(['2026-11', '2026-10']);
    expect(report.recentDays[0]).toMatchObject({ date: '2026-11-02', status: 'Absent', reason: 'Fever' });
    expect(report.recentDays[1]).toMatchObject({ date: '2026-11-01', status: 'Present', checkInTime: '09:48' });
  });

  it('sanitizes fee summaries strictly by student_id with zero peer or sensitive data leakage', () => {
    const invoices = [
      {
        id: 'INV-1',
        invoiceNo: 'INV-2611-01',
        studentId: 'st-1',
        month: 'নভেম্বর',
        year: 2026,
        totalPayable: 500,
        totalPaid: 200,
        dueAmount: 300,
        status: 'partial',
        mobile: '01712345678',
      },
      {
        id: 'INV-OTHER',
        studentId: 'st-2',
        totalPayable: 9999,
        totalPaid: 0,
        dueAmount: 9999,
        status: 'unpaid',
      },
    ];
    const txns = [
      {
        receiptId: 'RCP-1',
        studentId: 'st-1',
        date: '2026-11-05',
        paidAmount: 200,
        paymentMethod: 'bKash',
        trxId: 'TXN123',
        mobile: '01712345678',
        feeItems: [{ name: 'মাসিক বেতন' }],
      },
      {
        receiptId: 'RCP-OTHER',
        studentId: 'st-2',
        date: '2026-11-06',
        paidAmount: 5000,
      },
    ];

    const summary = sanitizeFeeSummaryForPortal(invoices, [], txns, 'st-1');
    expect(summary.totalBilled).toBe(500);
    expect(summary.totalPaid).toBe(200);
    expect(summary.totalDue).toBe(300);
    expect(summary.pendingCount).toBe(1);
    expect(summary.invoices).toHaveLength(1);
    expect(summary.recentPayments).toHaveLength(1);
    expect(JSON.stringify(summary)).not.toContain('01712345678');
    expect(JSON.stringify(summary)).not.toContain('INV-OTHER');
    expect(JSON.stringify(summary)).not.toContain('RCP-OTHER');
  });

  it('filters class routine to the exact class/section and sanitizes certificates strictly by studentId', () => {
    const slots = [
      { id: 'r1', grade: '6th', branch: 'A', day: 'Sunday', periodNo: 2, subject: 'Math' },
      { id: 'r2', grade: '6th', branch: 'A', day: 'Saturday', periodNo: 1, subject: 'Bangla' },
      { id: 'r3', grade: '7th', branch: 'A', day: 'Saturday', periodNo: 1, subject: 'English' },
    ];
    const filtered = sanitizeClassRoutineForPortal(slots, '6th', 'A', 'সাধারণ');
    expect(filtered.map((s) => s.id)).toEqual(['r2', 'r1']);

    expect(
      sanitizeCertificateForPortal(
        { id: 'CERT-1', studentId: 'st-1', type: 'character_certificate', title: 'Character', refNo: 'R-1', issueDate: '2026-12-01' },
        'st-1',
      ),
    ).toMatchObject({ id: 'CERT-1', title: 'Character', verificationCode: 'CERT-1' });

    expect(
      sanitizeCertificateForPortal({ id: 'CERT-2', studentId: 'st-2', type: 'tc' }, 'st-1'),
    ).toBeNull();

    const prof = sanitizeStudentForPortal({ id: 'st-1', mobile: '01712345678', nid: '9999999999' });
    expect(prof.maskedMobile).not.toBe('01712345678');
    expect(JSON.stringify(prof)).not.toContain('9999999999');
  });
});

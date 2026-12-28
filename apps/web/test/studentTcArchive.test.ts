import { describe, it, expect, beforeEach, vi } from 'vitest';
import { studentService } from '../src/services/studentService';
import { attendanceService } from '../src/services/attendanceService';
import { loadMobileMarkRows } from '../src/lib/teacherMobileUtils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Minimal in-memory localStorage mock for Node test environment
const store: Record<string, string> = {};
const mockStorage = {
  getItem: (k: string) => (k in store ? store[k] : null),
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => {
    Object.keys(store).forEach((k) => delete store[k]);
  },
  key: (i: number) => Object.keys(store)[i] ?? null,
  get length() {
    return Object.keys(store).length;
  },
};

vi.stubGlobal('window', {
  localStorage: mockStorage,
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  Event: class Event {
    constructor(public type: string) {}
  },
});
vi.stubGlobal('localStorage', mockStorage);

describe('Student TC (Transfer Certificate) Archive & Operational Exclusion', () => {
  beforeEach(() => {
    mockStorage.clear();
    studentService.invalidateCache();

    studentService.saveBulkStudents(
      [
        {
          id: 'STD-1',
          studentUid: '2606001',
          name: 'আব্দুল্লাহ আল মামুন',
          roll: '01',
          grade: '6th',
          section: 'A',
          branch: 'A',
          group: 'সাধারণ',
          session: '২০২৬',
          religion: 'ইসলাম',
          mobile: '01711111111',
          isStipend: true,
          stipendStatus: 'Active',
        },
        {
          id: 'STD-2',
          studentUid: '2606002',
          name: 'নুসরাত জাহান',
          roll: '02',
          grade: '6th',
          section: 'A',
          branch: 'A',
          group: 'সাধারণ',
          session: '২০২৬',
          religion: 'ইসলাম',
          mobile: '01722222222',
        },
      ],
      true,
    );
  });

  it('archives a student on issueStudentTC without deleting data or changing studentUid', () => {
    const res = studentService.issueStudentTC('STD-1', {
      tcDate: '2026-08-15',
      tcReason: 'অভিভাবকের বদলি',
      tcRefNo: 'TC-2026-014',
      tcDestinationSchool: 'চট্টগ্রাম সরকারি উচ্চ বিদ্যালয়',
      tcCertificateId: 'CERT-TC-001',
      issuedBy: 'প্রধান শিক্ষক',
    });

    expect(res.success).toBe(true);
    expect(res.student?.status).toBe('tc_issued');
    expect(res.student?.studentUid).toBe('2606001');
    expect(res.student?.roll).toBe('01');
    expect(res.student?.tcDate).toBe('2026-08-15');
    expect(res.student?.tcCertificateId).toBe('CERT-TC-001');
    expect(res.student?.stipendStatus).toBe('Suspended');
    expect(res.student?.isStipend).toBe(false);

    // Zero data loss: getAllStudents keeps both records
    expect(studentService.getAllStudents()).toHaveLength(2);
    expect(studentService.getActiveStudents().map((s) => s.id)).toEqual(['STD-2']);
    expect(studentService.getTcStudents().map((s) => s.id)).toEqual(['STD-1']);

    // Subsequent update/save of another student must NOT drop the TC student
    studentService.updateStudent({
      ...studentService.getAllStudents().find((s) => s.id === 'STD-2')!,
      name: 'নুসরাত জাহান (আপডেটেড)',
    });
    expect(studentService.getAllStudents()).toHaveLength(2);
    expect(studentService.getTcStudents()).toHaveLength(1);
  });

  it('excludes TC students by default from getStudentsByFilter and includes when opted in', () => {
    studentService.issueStudentTC('STD-1', {
      tcDate: '2026-08-15',
      tcReason: 'অন্য বিদ্যালয়ে ভর্তি',
    });

    const activeFiltered = studentService.getStudentsByFilter('6th', 'A', 'সাধারণ');
    expect(activeFiltered.map((s) => s.id)).toEqual(['STD-2']);

    const withTc = studentService.getStudentsByFilter('6th', 'A', 'সাধারণ', undefined, {
      includeTc: true,
    });
    expect(withTc.map((s) => s.id)).toEqual(['STD-1', 'STD-2']);
  });

  it('excludes TC students from roll call on/after tcDate while preserving earlier historical attendance', () => {
    // Save attendance BEFORE TC date
    attendanceService.saveAttendance({
      date: '2026-08-10',
      grade: '6th',
      branch: 'A',
      skipCloudSync: true,
      silentAudit: true,
      records: [
        { id: 'STD-1', roll: '01', name: 'আব্দুল্লাহ আল মামুন', grade: '6th', branch: 'A', guardian: '', mobile: '01711111111', status: 'Present' },
        { id: 'STD-2', roll: '02', name: 'নুসরাত জাহান', grade: '6th', branch: 'A', guardian: '', mobile: '01722222222', status: 'Present' },
      ],
    });

    // Save draft attendance ON TC date
    attendanceService.saveAttendance({
      date: '2026-08-15',
      grade: '6th',
      branch: 'A',
      skipCloudSync: true,
      silentAudit: true,
      records: [
        { id: 'STD-1', roll: '01', name: 'আব্দুল্লাহ আল মামুন', grade: '6th', branch: 'A', guardian: '', mobile: '01711111111', status: 'Absent' },
        { id: 'STD-2', roll: '02', name: 'নুসরাত জাহান', grade: '6th', branch: 'A', guardian: '', mobile: '01722222222', status: 'Present' },
      ],
    });

    studentService.issueStudentTC('STD-1', { tcDate: '2026-08-15' });

    // Past date (before TC): still preserved!
    expect(attendanceService.getAttendance('2026-08-10', '6th', 'A').map((r) => r.id)).toEqual([
      'STD-1',
      'STD-2',
    ]);

    // On TC date: excluded!
    expect(attendanceService.getAttendance('2026-08-15', '6th', 'A').map((r) => r.id)).toEqual([
      'STD-2',
    ]);

    // Future fresh date (after TC): excluded!
    expect(attendanceService.getAttendance('2026-08-20', '6th', 'A').map((r) => r.id)).toEqual([
      'STD-2',
    ]);

    // QR scan rejects TC student cleanly
    const qrRes = attendanceService.recordQrCheckIn('STD-1', {
      date: '2026-08-20',
      fallbackGrade: '6th',
      fallbackBranch: 'A',
    });
    expect(qrRes.success).toBe(false);
    expect(qrRes.message).toContain('টিসি');
  });

  it('excludes TC students from mobile teacher mark entry roster', () => {
    studentService.issueStudentTC('STD-1', { tcDate: '2026-08-15' });

    const { rows } = loadMobileMarkRows({
      exam: 'Annual Examination 2026',
      grade: '6th',
      branch: 'A',
      group: 'science',
      subject: 'বাংলা ১ম পত্র',
    });

    expect(rows.map((r) => r.id)).toEqual(['STD-2']);
  });

  it('frees the roll number for new admission after TC and supports safe reinstate', () => {
    studentService.issueStudentTC('STD-1', { tcDate: '2026-08-15' });

    const validation = studentService.validateStudent({
      name: 'নতুন শিক্ষার্থী',
      roll: '01',
      grade: '6th',
      section: 'A',
      session: '২০২৬',
    });
    expect(validation.isValid).toBe(true);

    // Reinstate restores STD-1 into active roll call & mark entry
    const reinstate = studentService.reinstateStudentFromTC('STD-1', 'টিসি বাতিল করে পুনঃভর্তি');
    expect(reinstate.success).toBe(true);
    expect(reinstate.student?.status).toBe('active');
    expect(reinstate.student?.tcReinstatedReason).toBe('টিসি বাতিল করে পুনঃভর্তি');
    expect(studentService.getStudentsByFilter('6th', 'A', 'সাধারণ').map((s) => s.id)).toEqual([
      'STD-1',
      'STD-2',
    ]);
  });

  it('includes all TC metadata keys inside supabaseSyncService ALLOWED_STUDENT_KEYS', () => {
    const syncSource = readFileSync(
      resolve(__dirname, '../src/services/supabaseSyncService.ts'),
      'utf8',
    );
    for (const key of [
      'status',
      'tcDate',
      'tcCertificateId',
      'tcRefNo',
      'tcReason',
      'tcDestinationSchool',
      'tcIssuedBy',
      'tcIssuedAt',
      'tcReinstatedAt',
      'tcReinstatedReason',
    ]) {
      expect(syncSource).toContain(`'${key}'`);
    }
  });
});

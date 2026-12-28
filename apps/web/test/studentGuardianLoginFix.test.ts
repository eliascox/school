import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  normalizeBdMobile11,
  verifyStudentPortalPasscode,
} from '../src/lib/studentPortalUtils';

describe('Student & Guardian Login Fix', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('normalizeBdMobile11', () => {
    it('prepends missing leading zero on 10-digit Excel-imported BD mobile numbers', () => {
      expect(normalizeBdMobile11('1711223344')).toBe('01711223344');
      expect(normalizeBdMobile11(1812345678)).toBe('01812345678');
    });

    it('normalizes +880, 880, dashes, spaces, and Bengali digits', () => {
      expect(normalizeBdMobile11('+880 1711-223344')).toBe('01711223344');
      expect(normalizeBdMobile11('8801911223344')).toBe('01911223344');
      expect(normalizeBdMobile11('০১৭১১-২২৩৩৪৪')).toBe('01711223344');
    });
  });

  describe('verifyStudentPortalPasscode', () => {
    it('matches last 4 digits (English or Bengali) against Excel 10-digit stored mobile', () => {
      const student = { id: 'S1', roll: '1', mobile: '1711224821' };
      expect(verifyStudentPortalPasscode(student, '4821').verified).toBe(true);
      expect(verifyStudentPortalPasscode(student, '৪৮২১').verified).toBe(true);
      expect(verifyStudentPortalPasscode(student, '01711224821').verified).toBe(true);
      expect(verifyStudentPortalPasscode(student, '9999').verified).toBe(false);
    });

    it('checks fallback phone fields (guardianPhone, fatherPhone, motherPhone, phone) when primary mobile is placeholder or empty', () => {
      const student = {
        id: 'S2',
        roll: '2',
        mobile: '01800000000',
        fatherPhone: '01755667788',
        motherPhone: '01899887766',
      };
      expect(verifyStudentPortalPasscode(student, '7788').verified).toBe(true);
      expect(verifyStudentPortalPasscode(student, '7766').verified).toBe(true);
      expect(verifyStudentPortalPasscode(student, '0000').verified).toBe(false);
    });

    it('matches BD date-of-birth formats (DD/MM/YYYY, DD-MM-YYYY) as well as ISO YYYY-MM-DD', () => {
      const studentIso = { id: 'S3', roll: '3', dob: '2012-05-14' };
      expect(verifyStudentPortalPasscode(studentIso, '2012-05-14').verified).toBe(true);
      expect(verifyStudentPortalPasscode(studentIso, '14/05/2012').verified).toBe(true);
      expect(verifyStudentPortalPasscode(studentIso, '14-05-2012').verified).toBe(true);

      const studentBd = { id: 'S4', roll: '4', dob: '14/05/2012' };
      expect(verifyStudentPortalPasscode(studentBd, '2012-05-14').verified).toBe(true);
      expect(verifyStudentPortalPasscode(studentBd, '১৪/০৫/২০১২').verified).toBe(true);
    });

    it('keeps placeholder-only records rejected with no_verifier_on_record', () => {
      const student = { id: 'S5', roll: '5', mobile: '01800000000' };
      const res = verifyStudentPortalPasscode(student, '0000');
      expect(res.verified).toBe(false);
      expect(res.reason).toBe('no_verifier_on_record');
    });
  });

  describe('POST /api/public/student-portal multi-candidate matching', () => {
    it('finds the matching student when two sections share the same grade and roll', async () => {
      vi.resetModules();

      const secAStudent = {
        id: 'STD-6A-1',
        name: 'Section A Student',
        roll: '01',
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        mobile: '01711111111',
        status: 'active',
      };
      const secBStudent = {
        id: 'STD-6B-1',
        name: 'Section B Student',
        roll: '01',
        grade: '6th',
        section: 'B',
        group: 'সাধারণ',
        mobile: '01822229876',
        status: 'active',
      };

      vi.doMock('@/lib/webApiSecurity', () => ({
        buildCorsHeaders: () => ({}),
      }));
      vi.doMock('@/lib/publicApiGuard', () => ({
        enforcePublicRateLimit: () => ({ allowed: true, retryAfterSec: 0 }),
        expandBilingualExamTokens: () => [],
        getPublicClientIp: () => '127.0.0.1',
        isMarkStorageKeyCompatibleWithStudent: () => false,
        maskPublicPhone: (p: string) => p.slice(0, 3) + '****' + p.slice(-4),
      }));
      vi.doMock('@/lib/firebaseServerAdmin', () => ({
        isServiceAccountConfigured: () => true,
        getFirestoreDocumentAdmin: vi.fn().mockResolvedValue(null),
        listFirestoreCollectionAdmin: vi.fn().mockResolvedValue([]),
      }));
      vi.doMock('@/lib/supabaseServerAdmin', async (importOriginal) => {
        const actual = await importOriginal<typeof import('../src/lib/supabaseServerAdmin')>();
        return {
          ...actual,
          isSupabaseAdminConfigured: () => true,
          findStudentCandidatesForPortalAdmin: vi.fn().mockResolvedValue([secAStudent, secBStudent]),
          listAttendanceRecordsByGradeAdmin: vi.fn().mockResolvedValue([]),
          listCohortStudentsAdmin: vi.fn().mockResolvedValue([secBStudent]),
          listExamMarksByGradeAdmin: vi.fn().mockResolvedValue([]),
          listStudentFeeBundleAdmin: vi.fn().mockResolvedValue({
            invoices: [],
            ledgers: [],
            transactions: [],
          }),
          listStudentCertificatesAdmin: vi.fn().mockResolvedValue([]),
          listClassRoutinesByGradeAdmin: vi.fn().mockResolvedValue([]),
        };
      });

      const { POST } = await import('../src/lib/apiHandlers/publicStudentPortalHandler');
      const req = new Request('http://localhost/api/public/student-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grade: '6th',
          roll: '০১',
          passcode: '৯৮৭৬',
        }),
      });

      const res = await POST(req as any);
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.student.id).toBe('STD-6B-1');
    });

    it('returns 401 when no candidate matches the guardian passcode', async () => {
      vi.resetModules();

      vi.doMock('@/lib/webApiSecurity', () => ({
        buildCorsHeaders: () => ({}),
      }));
      vi.doMock('@/lib/publicApiGuard', () => ({
        enforcePublicRateLimit: () => ({ allowed: true, retryAfterSec: 0 }),
        expandBilingualExamTokens: () => [],
        getPublicClientIp: () => '127.0.0.1',
        isMarkStorageKeyCompatibleWithStudent: () => false,
        maskPublicPhone: (p: string) => p,
      }));
      vi.doMock('@/lib/firebaseServerAdmin', () => ({
        isServiceAccountConfigured: () => true,
        getFirestoreDocumentAdmin: vi.fn().mockResolvedValue(null),
        listFirestoreCollectionAdmin: vi.fn().mockResolvedValue([]),
      }));
      vi.doMock('@/lib/supabaseServerAdmin', async (importOriginal) => {
        const actual = await importOriginal<typeof import('../src/lib/supabaseServerAdmin')>();
        return {
          ...actual,
          isSupabaseAdminConfigured: () => true,
          findStudentCandidatesForPortalAdmin: vi.fn().mockResolvedValue([
            {
              id: 'STD-6A-1',
              name: 'Section A Student',
              roll: '1',
              grade: '6th',
              mobile: '01711111111',
            },
          ]),
        };
      });

      const { POST } = await import('../src/lib/apiHandlers/publicStudentPortalHandler');
      const req = new Request('http://localhost/api/public/student-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grade: '6th',
          roll: '1',
          passcode: '9999',
        }),
      });

      const res = await POST(req as any);
      expect(res.status).toBe(401);
    });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildTableRowForUpsert } from '../src/lib/supabaseServerAdmin';
import { hasBengaliDigits } from '../src/components/teacher/teacherUtils';
import { hashPassword } from '../src/lib/passwordUtils';

describe('Teacher Login & RBAC Fix', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('buildTableRowForUpsert — teachers password_hash protection', () => {
    it('omits password_hash and blank data.passwordHash when passwordHash is empty and clearPasswordHash is not set', () => {
      const row = buildTableRowForUpsert('teachers', 'TCH-1001', {
        name: 'মোঃ আব্দুর রহিম',
        phone: '01711-223344',
        passwordHash: '',
      });

      expect('password_hash' in row).toBe(false);
      expect((row.data as Record<string, unknown>).passwordHash).toBeUndefined();
      expect(row.mobile_norm).toBe('01711223344');
    });

    it('preserves non-empty password_hash when provided', () => {
      const row = buildTableRowForUpsert('teachers', 'TCH-1002', {
        name: 'মোছাঃ ফাতেমা',
        phone: '+8801811223344',
        passwordHash: 'pbkdf2:100000:salt:hash',
      });

      expect(row.password_hash).toBe('pbkdf2:100000:salt:hash');
      expect((row.data as Record<string, unknown>).passwordHash).toBe('pbkdf2:100000:salt:hash');
      expect(row.mobile_norm).toBe('01811223344');
    });

    it('allows explicit clearing only when clearPasswordHash is true and strips internal flag', () => {
      const row = buildTableRowForUpsert('teachers', 'TCH-1003', {
        name: 'স্টাফ সদস্য',
        phone: '',
        passwordHash: '',
        clearPasswordHash: true,
      });

      expect(row.password_hash).toBe('');
      expect((row.data as Record<string, unknown>).clearPasswordHash).toBeUndefined();
    });

    it('strips empty passwordHash while normalizing Bengali phone digits', () => {
      const row = buildTableRowForUpsert('teachers', 'TCH-1004', {
        name: 'করিম স্যার',
        phone: '০১৭১১-৫৫৬৬৭৭',
      });

      expect('password_hash' in row).toBe(false);
      expect(row.mobile_norm).toBe('01711556677');
    });
  });

  describe('hasBengaliDigits helper', () => {
    it('detects Bengali digits in password strings without mutating input', () => {
      expect(hasBengaliDigits('১২৩৪৫৬')).toBe(true);
      expect(hasBengaliDigits('abc১২')).toBe(true);
      expect(hasBengaliDigits('123456')).toBe(false);
      expect(hasBengaliDigits('School@2026')).toBe(false);
      expect(hasBengaliDigits('')).toBe(false);
    });
  });

  describe('POST /api/auth/teacher-password route', () => {
    it('blocks a teacher from changing another teacher password with 403', async () => {
      vi.resetModules();
      vi.doMock('@/lib/webApiSecurity', () => ({
        buildCorsHeaders: () => ({}),
        verifyFirebaseTokenViaRest: vi.fn().mockResolvedValue({
          valid: true,
          isStaff: true,
          isAdmin: false,
          isSuperAdmin: false,
          isAccounts: false,
          role: 'teacher',
          uid: 'teacher_TCH-1',
          teacherId: 'TCH-1',
        }),
      }));
      vi.doMock('@/lib/firebaseServerAdmin', () => ({
        isServiceAccountConfigured: () => true,
        getFirestoreDocumentAdmin: vi.fn().mockResolvedValue(null),
        patchFirestoreDocumentAdmin: vi.fn().mockResolvedValue(true),
      }));

      const { POST } = await import('../src/app/api/auth/teacher-password/route');
      const req = new Request('http://localhost/api/auth/teacher-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        body: JSON.stringify({
          targetTeacherId: 'TCH-999',
          currentPassword: 'oldpassword',
          newPassword: 'newpassword123',
        }),
      });

      const res = await POST(req as any);
      expect(res.status).toBe(403);
    });

    it('rejects wrong currentPassword with 401 when teacher changes own password', async () => {
      vi.resetModules();
      const realHash = await hashPassword('CorrectPass123');
      const patchMock = vi.fn().mockResolvedValue(true);

      vi.doMock('@/lib/webApiSecurity', () => ({
        buildCorsHeaders: () => ({}),
        verifyFirebaseTokenViaRest: vi.fn().mockResolvedValue({
          valid: true,
          isStaff: true,
          isAdmin: false,
          isSuperAdmin: false,
          isAccounts: false,
          role: 'teacher',
          uid: 'teacher_TCH-1',
          teacherId: 'TCH-1',
        }),
      }));
      vi.doMock('@/lib/firebaseServerAdmin', () => ({
        isServiceAccountConfigured: () => true,
        getFirestoreDocumentAdmin: vi.fn().mockResolvedValue({
          id: 'TCH-1',
          passwordHash: realHash,
        }),
        patchFirestoreDocumentAdmin: patchMock,
      }));

      const { POST } = await import('../src/app/api/auth/teacher-password/route');
      const req = new Request('http://localhost/api/auth/teacher-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        body: JSON.stringify({
          currentPassword: 'WrongPassword',
          newPassword: 'NewPassword456',
        }),
      });

      const res = await POST(req as any);
      expect(res.status).toBe(401);
      expect(patchMock).not.toHaveBeenCalled();
    });

    it('updates own password with PBKDF2 hash and clears legacy password and mustChangePassword', async () => {
      vi.resetModules();
      const realHash = await hashPassword('TempPass123');
      const patchMock = vi.fn().mockResolvedValue(true);

      vi.doMock('@/lib/webApiSecurity', () => ({
        buildCorsHeaders: () => ({}),
        verifyFirebaseTokenViaRest: vi.fn().mockResolvedValue({
          valid: true,
          isStaff: true,
          isAdmin: false,
          isSuperAdmin: false,
          isAccounts: false,
          role: 'teacher',
          uid: 'teacher_TCH-1',
          teacherId: 'TCH-1',
        }),
      }));
      vi.doMock('@/lib/firebaseServerAdmin', () => ({
        isServiceAccountConfigured: () => true,
        getFirestoreDocumentAdmin: vi.fn().mockResolvedValue({
          id: 'TCH-1',
          passwordHash: realHash,
          mustChangePassword: true,
        }),
        patchFirestoreDocumentAdmin: patchMock,
      }));

      const { POST } = await import('../src/app/api/auth/teacher-password/route');
      const req = new Request('http://localhost/api/auth/teacher-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        body: JSON.stringify({
          currentPassword: 'TempPass123',
          newPassword: 'StrongNewPass789',
        }),
      });

      const res = await POST(req as any);
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.mustChangePassword).toBe(false);
      expect(patchMock).toHaveBeenCalledTimes(1);
      const [, docId, payload] = patchMock.mock.calls[0];
      expect(docId).toBe('TCH-1');
      expect(String(payload.passwordHash).startsWith('pbkdf2:')).toBe(true);
      expect(payload.password).toBe('');
      expect(payload.mustChangePassword).toBe(false);
    });

    it('returns 500 if cloud persistence fails', async () => {
      vi.resetModules();
      const realHash = await hashPassword('TempPass123');

      vi.doMock('@/lib/webApiSecurity', () => ({
        buildCorsHeaders: () => ({}),
        verifyFirebaseTokenViaRest: vi.fn().mockResolvedValue({
          valid: true,
          isStaff: true,
          isAdmin: false,
          isSuperAdmin: false,
          isAccounts: false,
          role: 'teacher',
          uid: 'teacher_TCH-1',
          teacherId: 'TCH-1',
        }),
      }));
      vi.doMock('@/lib/firebaseServerAdmin', () => ({
        isServiceAccountConfigured: () => true,
        getFirestoreDocumentAdmin: vi.fn().mockResolvedValue({
          id: 'TCH-1',
          passwordHash: realHash,
        }),
        patchFirestoreDocumentAdmin: vi.fn().mockResolvedValue(false),
      }));

      const { POST } = await import('../src/app/api/auth/teacher-password/route');
      const req = new Request('http://localhost/api/auth/teacher-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        body: JSON.stringify({
          currentPassword: 'TempPass123',
          newPassword: 'StrongNewPass789',
        }),
      });

      const res = await POST(req as any);
      expect(res.status).toBe(500);
    });
  });

  describe('staff-login & teacher-login legacy password + mustChangePassword', () => {
    it('accepts legacy plaintext password, upgrades to PBKDF2, returns mustChangePassword, and never leaks passwordHash', async () => {
      vi.resetModules();
      const patchMock = vi.fn().mockResolvedValue(true);

      vi.doMock('@/lib/webApiSecurity', () => ({
        buildCorsHeaders: () => ({}),
      }));
      vi.doMock('@/lib/smsGatewayServer', () => ({
        checkOtpRequestRateLimit: () => ({ allowed: true }),
        normalizeBdPhone: (v: string) => {
          const ascii = String(v || '').replace(/[০-৯]/g, (d) =>
            String('০১২৩৪৫৬৭৮৯'.indexOf(d))
          );
          const digits = ascii.replace(/\D/g, '');
          return digits.length >= 11 ? digits.slice(-11) : digits;
        },
      }));
      vi.doMock('@/lib/cloudRefreshCookie', () => ({
        cloudRefreshSetCookieHeader: () => 'sms_refresh=ok; HttpOnly',
        createCloudRefreshCookieValue: () => 'refresh-val',
      }));
      vi.doMock('@/lib/supabaseAuthBridge', () => ({
        mintSupabaseSessionTokenForIdentity: vi.fn().mockResolvedValue('supa-token'),
      }));
      vi.doMock('@/lib/supabaseServerAdmin', () => ({
        isSupabaseAdminConfigured: () => true,
        findStaffAccountForLoginAdmin: vi.fn().mockResolvedValue(null),
        findTeacherForLoginAdmin: vi.fn().mockResolvedValue({
          id: 'TCH-50',
          name: 'Legacy Teacher',
          phone: '01711223344',
          password: 'LegacyPassword1',
          mustChangePassword: true,
          status: 'active',
        }),
      }));
      vi.doMock('@/lib/firebaseServerAdmin', () => ({
        isServiceAccountConfigured: () => true,
        listFirestoreCollectionAdmin: vi.fn().mockResolvedValue([]),
        patchFirestoreDocumentAdmin: patchMock,
        createFirebaseCustomTokenAdmin: vi.fn().mockReturnValue('fb-token'),
      }));

      const { POST } = await import('../src/app/api/auth/staff-login/route');
      const req = new Request('http://localhost/api/auth/staff-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: '০১৭১১-২২৩৩৪৪',
          password: 'LegacyPassword1',
        }),
      });

      const res = await POST(req as any);
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.user.mustChangePassword).toBe(true);
      expect(data.user.passwordHash).toBeUndefined();
      expect(data.user.password).toBeUndefined();
      expect(patchMock).toHaveBeenCalledTimes(1);
      const [, docId, patchPayload] = patchMock.mock.calls[0];
      expect(docId).toBe('TCH-50');
      expect(String(patchPayload.passwordHash).startsWith('pbkdf2:')).toBe(true);
      expect(patchPayload.password).toBe('');
    });
  });

  describe('workspaceBootstrapHandler — teacher own sanitized profile', () => {
    it('returns only the logged-in teacher own profile without passwordHash or password', async () => {
      vi.resetModules();

      vi.doMock('@/lib/webApiSecurity', () => ({
        buildCorsHeaders: () => ({}),
        verifyFirebaseTokenViaRest: vi.fn().mockResolvedValue({
          valid: true,
          isStaff: true,
          isAdmin: false,
          isSuperAdmin: false,
          isAccounts: false,
          role: 'teacher',
          uid: 'teacher_TCH-2',
          teacherId: 'TCH-2',
        }),
      }));
      vi.doMock('@/lib/supabaseServerAdmin', () => ({
        isSupabaseAdminConfigured: () => false,
        getWorkspaceWatermarksAdmin: vi.fn().mockResolvedValue(null),
      }));
      vi.doMock('@/lib/firebaseServerAdmin', () => ({
        isServiceAccountConfigured: () => true,
        getFirestoreDocumentAdmin: vi.fn().mockImplementation(async (col: string, id: string) => {
          if (col === 'teachers' && id === 'TCH-2') {
            return {
              id: 'TCH-2',
              name: 'Teacher Two',
              designation: 'Assistant Teacher',
              photoUrl: 'https://example.com/photo.jpg',
              signatureUrl: 'https://example.com/sig.png',
              passwordHash: 'pbkdf2:secret',
              password: 'secret',
            };
          }
          return null;
        }),
        listFirestoreCollectionAdmin: vi.fn().mockResolvedValue([]),
      }));

      const { GET } = await import('../src/lib/apiHandlers/workspaceBootstrapHandler');
      const req = {
        headers: { get: () => null },
        nextUrl: { searchParams: new URLSearchParams() },
      } as any;

      const res = await GET(req);
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.data.teachers).toHaveLength(1);
      expect(data.data.teachers[0].id).toBe('TCH-2');
      expect(data.data.teachers[0].photoUrl).toBe('https://example.com/photo.jpg');
      expect(data.data.teachers[0].passwordHash).toBeUndefined();
      expect(data.data.teachers[0].password).toBeUndefined();
    });
  });
});

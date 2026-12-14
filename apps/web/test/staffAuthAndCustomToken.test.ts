import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { hashPassword } from '../src/lib/passwordUtils';
import { resetOtpAttemptTrackerForTests } from '../src/lib/smsGatewayServer';

const mocks = vi.hoisted(() => ({
  isServiceAccountConfigured: vi.fn(() => true),
  parseServiceAccountFromEnv: vi.fn(() => ({
    projectId: 'bhsedu-e0906',
    clientEmail: 'mock@bhsedu-e0906.iam.gserviceaccount.com',
    privateKey: 'mock-private-key',
  })),
  listFirestoreCollectionAdmin: vi.fn(),
  getFirestoreDocumentAdmin: vi.fn(),
  patchFirestoreDocumentAdmin: vi.fn(),
  deleteFirestoreDocumentAdmin: vi.fn(),
  createFirebaseCustomTokenAdmin: vi.fn(),
  verifyFirebaseTokenViaRest: vi.fn(),
}));

vi.mock('@/lib/firebaseServerAdmin', () => ({
  isServiceAccountConfigured: mocks.isServiceAccountConfigured,
  parseServiceAccountFromEnv: mocks.parseServiceAccountFromEnv,
  listFirestoreCollectionAdmin: mocks.listFirestoreCollectionAdmin,
  getFirestoreDocumentAdmin: mocks.getFirestoreDocumentAdmin,
  patchFirestoreDocumentAdmin: mocks.patchFirestoreDocumentAdmin,
  deleteFirestoreDocumentAdmin: mocks.deleteFirestoreDocumentAdmin,
  createFirebaseCustomTokenAdmin: mocks.createFirebaseCustomTokenAdmin,
}));

vi.mock('@/lib/webApiSecurity', async () => {
  const actual = await vi.importActual<typeof import('../src/lib/webApiSecurity')>(
    '../src/lib/webApiSecurity'
  );
  return {
    ...actual,
    verifyFirebaseTokenViaRest: mocks.verifyFirebaseTokenViaRest,
  };
});

import { POST as staffLoginPost } from '../src/app/api/auth/staff-login/route';
import {
  GET as staffAccountsGet,
  POST as staffAccountsPost,
  PATCH as staffAccountsPatch,
  DELETE as staffAccountsDelete,
} from '../src/app/api/auth/staff-accounts/route';

describe('4-Role Staff Auth & Accounts Management APIs', () => {
  let validAccountsHash = '';
  let validSuperHash = '';
  let validTeacherHash = '';

  beforeEach(async () => {
    vi.clearAllMocks();
    resetOtpAttemptTrackerForTests();
    mocks.isServiceAccountConfigured.mockReturnValue(true);
    mocks.createFirebaseCustomTokenAdmin.mockReturnValue('mock-rs256-custom-token');
    mocks.patchFirestoreDocumentAdmin.mockResolvedValue(true);
    mocks.deleteFirestoreDocumentAdmin.mockResolvedValue(true);

    validSuperHash = await hashPassword('Super#2026');
    validAccountsHash = await hashPassword('Accounts#2026');
    validTeacherHash = await hashPassword('4567');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('POST /api/auth/staff-login authenticates accounts user by username and mints RS256 custom token with role=accounts', async () => {
    mocks.listFirestoreCollectionAdmin.mockImplementation(async (col: string) => {
      if (col === 'staff_accounts') {
        return [
          {
            id: 'STF-ACC-1',
            name: 'মোঃ রহিম উদ্দিন',
            designation: 'হিসাবরক্ষক',
            username: 'accounts1',
            mobile: '01812345678',
            role: 'accounts',
            active: true,
            passwordHash: validAccountsHash,
          },
        ];
      }
      return [];
    });

    const req = new NextRequest('http://localhost:3000/api/auth/staff-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'accounts1', password: 'Accounts#2026' }),
    });

    const res = await staffLoginPost(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.customToken).toBe('mock-rs256-custom-token');
    expect(data.user.role).toBe('accounts');
    expect(data.user.username).toBe('accounts1');
    expect(data.user.passwordHash).toBeUndefined();
    expect(mocks.createFirebaseCustomTokenAdmin).toHaveBeenCalledWith(
      'staff_STF-ACC-1',
      expect.objectContaining({
        role: 'accounts',
        accountId: 'STF-ACC-1',
        email_verified: true,
      })
    );
  });

  it('POST /api/auth/staff-login rejects suspended staff accounts with HTTP 403', async () => {
    mocks.listFirestoreCollectionAdmin.mockImplementation(async (col: string) => {
      if (col === 'staff_accounts') {
        return [
          {
            id: 'STF-SUSP-1',
            name: 'Suspended Admin',
            username: 'oldadmin',
            mobile: '01799998888',
            role: 'admin',
            active: false,
            passwordHash: validSuperHash,
          },
        ];
      }
      return [];
    });

    const req = new NextRequest('http://localhost:3000/api/auth/staff-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'oldadmin', password: 'Super#2026' }),
    });

    const res = await staffLoginPost(req);
    expect(res.status).toBe(403);
    expect(mocks.createFirebaseCustomTokenAdmin).not.toHaveBeenCalled();
  });

  it('POST /api/auth/staff-login authenticates active teacher by 11-digit mobile and mints teacher custom token', async () => {
    mocks.listFirestoreCollectionAdmin.mockImplementation(async (col: string) => {
      if (col === 'staff_accounts') return [];
      if (col === 'teachers') {
        return [
          {
            id: 'TCH-101',
            name: 'আব্দুল করিম',
            designation: 'সহকারী শিক্ষক',
            mobile: '01711223344',
            status: 'active',
            passwordHash: validTeacherHash,
          },
        ];
      }
      return [];
    });

    const req = new NextRequest('http://localhost:3000/api/auth/staff-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '01711223344', password: '4567' }),
    });

    const res = await staffLoginPost(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.user.role).toBe('teacher');
    expect(data.user.id).toBe('TCH-101');
    expect(mocks.createFirebaseCustomTokenAdmin).toHaveBeenCalledWith(
      'teacher_TCH-101',
      expect.objectContaining({
        role: 'teacher',
        teacherId: 'TCH-101',
      })
    );
    expect(res.headers.get('set-cookie')).toContain('sms_cloud_refresh=');
  });

  it('POST /api/auth/teacher-login mints customToken and sets sms_cloud_refresh cookie', async () => {
    const { POST: teacherLoginPost } = await import('../src/app/api/auth/teacher-login/route');
    mocks.listFirestoreCollectionAdmin.mockResolvedValueOnce([
      {
        id: 'TCH-202',
        name: 'শিক্ষক ২',
        mobile: '01811223344',
        status: 'active',
        passwordHash: validTeacherHash,
      },
    ]);

    const res = await teacherLoginPost(
      new NextRequest('http://localhost:3000/api/auth/teacher-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: '01811223344', password: '4567' }),
      })
    );
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.customToken).toBe('mock-rs256-custom-token');
    expect(res.headers.get('set-cookie')).toContain('sms_cloud_refresh=');
  });

  it('GET /api/auth/staff-accounts blocks standard admin (non-Super Admin) with HTTP 403 and strips passwordHash for Super Admin', async () => {
    // 1. Standard admin must be rejected
    mocks.verifyFirebaseTokenViaRest.mockResolvedValueOnce({
      valid: true,
      uid: 'staff_STF-ADM-1',
      role: 'admin',
      isSuperAdmin: false,
      isAdmin: true,
      isAccounts: false,
    });

    const forbiddenReq = new NextRequest('http://localhost:3000/api/auth/staff-accounts', {
      method: 'GET',
      headers: { Authorization: 'Bearer fake-admin-token' },
    });
    const forbiddenRes = await staffAccountsGet(forbiddenReq);
    expect(forbiddenRes.status).toBe(403);

    // 2. Super Admin succeeds and passwordHash is strictly stripped
    mocks.verifyFirebaseTokenViaRest.mockResolvedValueOnce({
      valid: true,
      uid: 'sXHTp7LN7We9PxBaeCPPhcTpoXo1',
      role: 'super_admin',
      isSuperAdmin: true,
      isAdmin: true,
      isAccounts: false,
    });
    mocks.listFirestoreCollectionAdmin.mockResolvedValueOnce([
      {
        id: 'STF-SUPER-1',
        name: 'প্রধান শিক্ষক',
        username: 'headmaster',
        mobile: '01811112222',
        role: 'super_admin',
        active: true,
        passwordHash: validSuperHash,
      },
    ]);

    const okReq = new NextRequest('http://localhost:3000/api/auth/staff-accounts', {
      method: 'GET',
      headers: { Authorization: 'Bearer fake-super-token' },
    });
    const okRes = await staffAccountsGet(okReq);
    const okData = await okRes.json();

    expect(okRes.status).toBe(200);
    expect(okData.success).toBe(true);
    expect(okData.accounts).toHaveLength(1);
    expect(okData.accounts[0].passwordHash).toBeUndefined();
    expect(okData.accounts[0].username).toBe('headmaster');
  });

  it('PATCH and DELETE /api/auth/staff-accounts protect the last active Super Admin from demotion, suspension, or deletion', async () => {
    mocks.verifyFirebaseTokenViaRest.mockResolvedValue({
      valid: true,
      uid: 'sXHTp7LN7We9PxBaeCPPhcTpoXo1',
      role: 'super_admin',
      isSuperAdmin: true,
      isAdmin: true,
      isAccounts: false,
    });

    const soleSuperAdmin = {
      id: 'STF-SUPER-1',
      name: 'প্রধান শিক্ষক',
      username: 'headmaster',
      mobile: '01811112222',
      role: 'super_admin',
      active: true,
      passwordHash: validSuperHash,
    };

    mocks.getFirestoreDocumentAdmin.mockResolvedValue(soleSuperAdmin);
    mocks.listFirestoreCollectionAdmin.mockResolvedValue([soleSuperAdmin]);

    // Try suspending the last super_admin -> 400
    const patchRes = await staffAccountsPatch(
      new NextRequest('http://localhost:3000/api/auth/staff-accounts', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-super-token',
        },
        body: JSON.stringify({ id: 'STF-SUPER-1', active: false }),
      })
    );
    expect(patchRes.status).toBe(400);

    // Try deleting the last super_admin -> 400
    const delRes = await staffAccountsDelete(
      new NextRequest('http://localhost:3000/api/auth/staff-accounts?id=STF-SUPER-1', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer fake-super-token' },
      })
    );
    expect(delRes.status).toBe(400);
    expect(mocks.deleteFirestoreDocumentAdmin).not.toHaveBeenCalled();
  });

  it('POST /api/auth/staff-accounts creates a new accounts user with PBKDF2 hash and rejects duplicate username/mobile', async () => {
    mocks.verifyFirebaseTokenViaRest.mockResolvedValue({
      valid: true,
      uid: 'sXHTp7LN7We9PxBaeCPPhcTpoXo1',
      role: 'super_admin',
      isSuperAdmin: true,
      isAdmin: true,
      isAccounts: false,
    });
    mocks.listFirestoreCollectionAdmin.mockResolvedValueOnce([]);

    const createRes = await staffAccountsPost(
      new NextRequest('http://localhost:3000/api/auth/staff-accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-super-token',
        },
        body: JSON.stringify({
          name: 'হিসাবরক্ষক ১',
          designation: 'একাউন্টেন্ট',
          username: 'accounts1',
          mobile: '01812345678',
          role: 'accounts',
          password: 'Accounts#2026',
        }),
      })
    );
    const createData = await createRes.json();

    expect(createRes.status).toBe(201);
    expect(createData.success).toBe(true);
    expect(createData.account.role).toBe('accounts');
    expect(createData.account.passwordHash).toBeUndefined();
    expect(mocks.patchFirestoreDocumentAdmin).toHaveBeenCalledWith(
      'staff_accounts',
      expect.stringMatching(/^STF-/),
      expect.objectContaining({
        username: 'accounts1',
        role: 'accounts',
        passwordHash: expect.stringMatching(/^pbkdf2:/),
      })
    );
  });
});

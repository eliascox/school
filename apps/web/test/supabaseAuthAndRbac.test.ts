import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  decodeSupabaseSessionCustomToken,
  encodeSupabaseSessionCustomToken,
  mintSupabaseSessionTokenForIdentity,
  verifySupabaseBearerToken,
} from '../src/lib/supabaseAuthBridge';
import {
  createCloudRefreshCookieValue,
  verifyCloudRefreshCookieValue,
} from '../src/lib/cloudRefreshCookie';

describe('Supabase 4-Role Auth Bridge & JWT app_metadata Security', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXT_PUBLIC_SUPABASE_URL: 'https://jwwtfpshjngmdlhyfbyd.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_vZ5P2JjlEdwLsh1p4iiLlA_3jQ70SKr',
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_unit_test_service_role_key_999',
    };
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.FIREBASE_CLIENT_EMAIL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('encodes and decodes Supabase session tokens cleanly for client setSession handoff', () => {
    const token = encodeSupabaseSessionCustomToken({
      access_token: 'eyJ.access.123',
      refresh_token: 'refresh_abc_456',
    });
    expect(token.startsWith('sbsession:')).toBe(true);
    const decoded = decodeSupabaseSessionCustomToken(token);
    expect(decoded).toEqual({
      access_token: 'eyJ.access.123',
      refresh_token: 'refresh_abc_456',
    });
    expect(decodeSupabaseSessionCustomToken('invalid-token')).toBeNull();
  });

  it('authorizes roles strictly from user.app_metadata and blocks user_metadata privilege escalation', async () => {
    const mockAdminClient = {
      auth: {
        getUser: vi.fn(),
      },
    };

    // 1. Spoofing attempt via user_metadata MUST be rejected
    mockAdminClient.auth.getUser.mockResolvedValueOnce({
      data: {
        user: {
          id: 'usr-attacker-1',
          email: 'student@example.com',
          app_metadata: {},
          user_metadata: { role: 'super_admin', isAdmin: true },
        },
      },
      error: null,
    });

    const spoofRes = await verifySupabaseBearerToken(
      'Bearer valid_jwt_token_with_spoofed_user_metadata_12345',
      mockAdminClient as never
    );
    expect(spoofRes.valid).toBe(false);
    expect(spoofRes.isSuperAdmin).toBe(false);
    expect(spoofRes.isAdmin).toBe(false);
    expect(spoofRes.isStaff).toBe(false);
    expect(spoofRes.role).toBe('unauthorized');

    // 2. Legitimate Teacher in app_metadata succeeds with scoped teacher privileges
    mockAdminClient.auth.getUser.mockResolvedValueOnce({
      data: {
        user: {
          id: 'usr-tch-102',
          email: 'teacher_tch-102@auth.baraitalihs.internal',
          app_metadata: { role: 'teacher', teacherId: 'TCH-102' },
          user_metadata: {},
        },
      },
      error: null,
    });

    const teacherRes = await verifySupabaseBearerToken(
      'Bearer valid_teacher_supabase_jwt_token_123456789',
      mockAdminClient as never
    );
    expect(teacherRes.valid).toBe(true);
    expect(teacherRes.role).toBe('teacher');
    expect(teacherRes.teacherId).toBe('TCH-102');
    expect(teacherRes.isStaff).toBe(true);
    expect(teacherRes.isAdmin).toBe(false);

    // 3. Legitimate Super Admin in app_metadata gets full privileges
    mockAdminClient.auth.getUser.mockResolvedValueOnce({
      data: {
        user: {
          id: 'usr-super-1',
          email: 'admin@baraitalihs.edu.bd',
          app_metadata: { role: 'super_admin', accountId: 'STF-ROOT' },
          user_metadata: {},
        },
      },
      error: null,
    });

    const superRes = await verifySupabaseBearerToken(
      'Bearer valid_super_admin_supabase_jwt_token_123456789',
      mockAdminClient as never
    );
    expect(superRes.valid).toBe(true);
    expect(superRes.isSuperAdmin).toBe(true);
    expect(superRes.isAdmin).toBe(true);
    expect(superRes.isStaff).toBe(true);
  });

  it('mints a verified Supabase session token with server-controlled app_metadata claims', async () => {
    const mockAdminClient = {
      auth: {
        admin: {
          listUsers: vi.fn().mockResolvedValue({ data: { users: [] }, error: null }),
          createUser: vi.fn().mockResolvedValue({
            data: { user: { id: 'uuid-staff-1', email: 'staff_stf-1@auth.baraitalihs.internal' } },
            error: null,
          }),
          updateUserById: vi.fn(),
          generateLink: vi.fn().mockResolvedValue({
            data: { properties: { hashed_token: 'hashed_magic_otp_999' } },
            error: null,
          }),
        },
      },
    };
    const mockPublicClient = {
      auth: {
        verifyOtp: vi.fn().mockResolvedValue({
          data: {
            session: {
              access_token: 'sb_jwt_access_for_stf_1',
              refresh_token: 'sb_refresh_for_stf_1',
            },
          },
          error: null,
        }),
      },
    };

    const minted = await mintSupabaseSessionTokenForIdentity(
      'staff_STF-1',
      { role: 'accounts', accountId: 'STF-1' },
      {
        adminClient: mockAdminClient as never,
        publicClient: mockPublicClient as never,
      }
    );

    expect(minted).toBeTruthy();
    expect(mockAdminClient.auth.admin.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'staff_stf-1@auth.baraitalihs.internal',
        email_confirm: true,
        app_metadata: expect.objectContaining({
          role: 'accounts',
          accountId: 'STF-1',
        }),
      })
    );
    const decoded = decodeSupabaseSessionCustomToken(minted!);
    expect(decoded?.access_token).toBe('sb_jwt_access_for_stf_1');
    expect(decoded?.refresh_token).toBe('sb_refresh_for_stf_1');
  });

  it('signs and verifies httpOnly cloud refresh cookies using Supabase secret without Firebase env', () => {
    const cookieVal = createCloudRefreshCookieValue({
      kind: 'staff',
      id: 'STF-ADMIN-1',
      role: 'super_admin',
    });
    expect(cookieVal).toBeTruthy();
    const verified = verifyCloudRefreshCookieValue(cookieVal);
    expect(verified).toMatchObject({
      kind: 'staff',
      id: 'STF-ADMIN-1',
      role: 'super_admin',
    });
  });
});

import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import { hashPassword, verifyPassword } from '@/lib/passwordUtils';
import {
  createFirebaseCustomTokenAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
  patchFirestoreDocumentAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  findStaffAccountForLoginAdmin,
  findTeacherForLoginAdmin,
  isSupabaseAdminConfigured,
} from '@/lib/supabaseServerAdmin';
import { mintSupabaseSessionTokenForIdentity } from '@/lib/supabaseAuthBridge';
import { checkOtpRequestRateLimit, normalizeBdPhone } from '@/lib/smsGatewayServer';
import type { SessionRole } from '@/lib/routeAccess';
import {
  cloudRefreshSetCookieHeader,
  createCloudRefreshCookieValue,
} from '@/lib/cloudRefreshCookie';

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || '127.0.0.1';
}

function normalizeStaffRole(raw: unknown): SessionRole {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'super_admin') return 'super_admin';
  if (val === 'admin') return 'admin';
  if (val === 'accounts') return 'accounts';
  return 'teacher';
}

export async function OPTIONS(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, error: 'অবৈধ JSON রিকোয়েস্ট।' },
      { status: 400, headers: cors }
    );
  }

  const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
  const password = typeof body.password === 'string' ? body.password.trim() : '';

  if (!identifier || !password) {
    return NextResponse.json(
      { success: false, error: 'অনুগ্রহ করে ইউজারনেম বা মোবাইল নম্বর এবং পাসওয়ার্ড দিন।' },
      { status: 400, headers: cors }
    );
  }

  const ip = getClientIp(req);
  const limit = checkOtpRequestRateLimit(
    `stafflogin:${ip}:${identifier.toLowerCase()}`,
    12,
    10 * 60 * 1000
  );
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, error: 'অতিরিক্ত ভুল লগইন চেষ্টা। কিছুক্ষণ পর পুনরায় চেষ্টা করুন।' },
      { status: 429, headers: cors }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      {
        success: false,
        code: 'SERVICE_ACCOUNT_UNCONFIGURED',
        error: 'ক্লাউড রোল লগইন সার্ভিস কনফিগার করা নেই।',
      },
      { status: 503, headers: cors }
    );
  }

  const inputDigits = normalizeBdPhone(identifier);
  const lowerId = identifier.toLowerCase();

  // 1. Check staff_accounts table via indexed SQL when Supabase is active
  let matchedStaff: (Record<string, unknown> & { id: string }) | null | undefined =
    isSupabaseAdminConfigured()
      ? await findStaffAccountForLoginAdmin({
          rawId: identifier,
          lowerId,
          mobileNorm: inputDigits,
        })
      : undefined;

  if (matchedStaff === undefined) {
    const staffList = await listFirestoreCollectionAdmin('staff_accounts');
    matchedStaff = staffList.find((acc) => {
      const username = String(acc.username || '').trim().toLowerCase();
      const mobile = normalizeBdPhone(String(acc.mobile || ''));
      const email = String(acc.email || '').trim().toLowerCase();
      const id = String(acc.id || '').trim().toLowerCase();
      return (
        (username && username === lowerId) ||
        (inputDigits.length >= 10 && mobile === inputDigits) ||
        (email && email === lowerId) ||
        (id && id === lowerId)
      );
    });
  }

  if (matchedStaff) {
    const status = String(matchedStaff.status || 'active').toLowerCase();
    const isActive = matchedStaff.active !== false && status === 'active';
    if (!isActive) {
      return NextResponse.json(
        {
          success: false,
          error: 'আপনার অ্যাকাউন্টটি বর্তমানে স্থগিত/নিষ্ক্রিয় আছে। সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
        },
        { status: 403, headers: cors }
      );
    }

    const storedHash = String(matchedStaff.passwordHash || '');
    if (!storedHash) {
      return NextResponse.json(
        {
          success: false,
          error: 'এই অ্যাকাউন্টে এখনো পাসওয়ার্ড সেট করা হয়নি। সুপার অ্যাডমিন বা SMS OTP-র মাধ্যমে পাসওয়ার্ড সেট করুন।',
        },
        { status: 401, headers: cors }
      );
    }

    const verification = await verifyPassword(password, storedHash);
    if (!verification.valid) {
      return NextResponse.json(
        { success: false, error: 'ভুল ইউজারনেম/মোবাইল অথবা পাসওয়ার্ড!' },
        { status: 401, headers: cors }
      );
    }

    if (verification.needsRehash) {
      const upgradedHash = await hashPassword(password);
      await patchFirestoreDocumentAdmin('staff_accounts', matchedStaff.id, {
        passwordHash: upgradedHash,
        updatedAt: new Date(),
      }).catch(() => {});
    }

    const role = normalizeStaffRole(matchedStaff.role);
    const identityUid = `staff_${matchedStaff.id}`;
    const tokenClaims = {
      role,
      accountId: matchedStaff.id,
      email_verified: true,
    };
    const customToken = isSupabaseAdminConfigured()
      ? await mintSupabaseSessionTokenForIdentity(identityUid, tokenClaims)
      : createFirebaseCustomTokenAdmin(identityUid, tokenClaims);

    await patchFirestoreDocumentAdmin('staff_accounts', matchedStaff.id, {
      lastLoginAt: new Date().toISOString(),
    }).catch(() => {});

    const staffRefresh = createCloudRefreshCookieValue({
      kind: 'staff',
      id: String(matchedStaff.id),
      role,
    });
    return NextResponse.json(
      {
        success: true,
        customToken,
        user: {
          id: matchedStaff.id,
          role,
          name: String(matchedStaff.name || matchedStaff.username || 'স্টাফ'),
          username: String(matchedStaff.username || ''),
          mobile: String(matchedStaff.mobile || ''),
          email: String(matchedStaff.email || ''),
          designation: String(matchedStaff.designation || ''),
          status: 'active',
        },
      },
      {
        status: 200,
        headers: staffRefresh
          ? { ...cors, 'Set-Cookie': cloudRefreshSetCookieHeader(staffRefresh) }
          : cors,
      }
    );
  }

  // 2. Check teachers table via indexed SQL when Supabase is active
  let matchedTeacher: (Record<string, unknown> & { id: string }) | null | undefined =
    isSupabaseAdminConfigured()
      ? await findTeacherForLoginAdmin({
          rawId: identifier,
          lowerId,
          mobileNorm: inputDigits,
        })
      : undefined;

  if (matchedTeacher === undefined && !isSupabaseAdminConfigured()) {
    const teachers = await listFirestoreCollectionAdmin('teachers');
    matchedTeacher = teachers.find((t) => {
      const tMobile = normalizeBdPhone(String(t.mobile || ''));
      const tPhone = normalizeBdPhone(String(t.phone || ''));
      const tId = String(t.id || '').toLowerCase();
      const tEmail = String(t.email || '').toLowerCase();
      return (
        (inputDigits.length >= 10 && (tMobile === inputDigits || tPhone === inputDigits)) ||
        (tId && tId === lowerId) ||
        (tEmail && tEmail === lowerId)
      );
    });
  }

  if (!matchedTeacher) {
    return NextResponse.json(
      { success: false, error: 'ভুল ইউজারনেম/মোবাইল অথবা পাসওয়ার্ড!' },
      { status: 401, headers: cors }
    );
  }

  const tStatus = String(matchedTeacher.status || 'active').toLowerCase();
  if (tStatus === 'inactive' || tStatus === 'disabled' || tStatus === 'suspended') {
    return NextResponse.json(
      { success: false, error: 'আপনার শিক্ষক অ্যাকাউন্টটি নিষ্ক্রিয় রয়েছে। প্রধান শিক্ষকের সাথে যোগাযোগ করুন।' },
      { status: 403, headers: cors }
    );
  }

  const teacherHash = String(matchedTeacher.passwordHash || matchedTeacher.password || '').trim();
  if (!teacherHash) {
    return NextResponse.json(
      {
        success: false,
        error:
          matchedTeacher.staffCategory === 'staff'
            ? 'এই কর্মচারীর অ্যাকাউন্টে পোর্টাল লগইন অ্যাক্সেস চালু নেই।'
            : 'আপনার শিক্ষক অ্যাকাউন্টে এখনো পিন/পাসওয়ার্ড সেট করা হয়নি। নিচের "নতুন পিন সেট / পাসওয়ার্ড ভুলে গেছেন?" বাটন থেকে SMS OTP-র মাধ্যমে পিন সেট করুন।',
      },
      { status: 401, headers: cors }
    );
  }

  const teacherCheck = await verifyPassword(password, teacherHash);
  if (!teacherCheck.valid) {
    return NextResponse.json(
      { success: false, error: 'পাসওয়ার্ডটি ভুল হয়েছে! প্রয়োজনে SMS OTP দিয়ে রিসেট করুন।' },
      { status: 401, headers: cors }
    );
  }

  if (teacherCheck.needsRehash || Boolean(matchedTeacher.password)) {
    const upgradedHash = await hashPassword(password);
    await patchFirestoreDocumentAdmin('teachers', matchedTeacher.id, {
      passwordHash: upgradedHash,
      password: '',
      updatedAt: new Date(),
    }).catch(() => {});
  }

  const teacherUid = `teacher_${matchedTeacher.id}`;
  const teacherClaims = {
    role: 'teacher',
    teacherId: matchedTeacher.id,
    email_verified: true,
  };
  const teacherCustomToken = isSupabaseAdminConfigured()
    ? await mintSupabaseSessionTokenForIdentity(teacherUid, teacherClaims)
    : createFirebaseCustomTokenAdmin(teacherUid, teacherClaims);

  const teacherRefresh = createCloudRefreshCookieValue({
    kind: 'teacher',
    id: String(matchedTeacher.id),
    role: 'teacher',
  });
  return NextResponse.json(
    {
      success: true,
      customToken: teacherCustomToken,
      user: {
        id: matchedTeacher.id,
        role: 'teacher' as SessionRole,
        teacherId: matchedTeacher.id,
        name: String(matchedTeacher.name || 'শিক্ষক'),
        username: String(matchedTeacher.id || ''),
        mobile: String(matchedTeacher.mobile || matchedTeacher.phone || ''),
        email: String(matchedTeacher.email || ''),
        designation: String(matchedTeacher.designation || 'সহকারী শিক্ষক'),
        subject: String(matchedTeacher.subject || ''),
        isClassTeacherOf: matchedTeacher.isClassTeacherOf
          ? String(matchedTeacher.isClassTeacherOf)
          : undefined,
        mustChangePassword: Boolean(matchedTeacher.mustChangePassword),
        status: 'active',
      },
    },
    {
      status: 200,
      headers: teacherRefresh
        ? { ...cors, 'Set-Cookie': cloudRefreshSetCookieHeader(teacherRefresh) }
        : cors,
    }
  );
}

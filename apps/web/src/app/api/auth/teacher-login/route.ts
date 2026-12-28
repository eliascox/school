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
  findTeacherForLoginAdmin,
  isSupabaseAdminConfigured,
} from '@/lib/supabaseServerAdmin';
import { mintSupabaseSessionTokenForIdentity } from '@/lib/supabaseAuthBridge';
import { checkOtpRequestRateLimit, normalizeBdPhone } from '@/lib/smsGatewayServer';
import {
  cloudRefreshSetCookieHeader,
  createCloudRefreshCookieValue,
} from '@/lib/cloudRefreshCookie';

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || '127.0.0.1';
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
      { success: false, error: 'মোবাইল নম্বর / শিক্ষক আইডি এবং পাসওয়ার্ড দিন।' },
      { status: 400, headers: cors }
    );
  }

  const ip = getClientIp(req);
  const limit = checkOtpRequestRateLimit(`tlogin:${ip}:${identifier.toLowerCase()}`, 12, 10 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, error: 'অতিরিক্ত ভুল লগইন চেষ্টা। কিছুক্ষণ পর পুনরায় চেষ্টা করুন।' },
      { status: 429, headers: cors }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'ক্লাউড শিক্ষক লগইন সার্ভিস কনফিগার করা নেই।' },
      { status: 503, headers: cors }
    );
  }

  const inputDigits = normalizeBdPhone(identifier);
  const lowerId = identifier.toLowerCase();

  let found: (Record<string, unknown> & { id: string }) | null | undefined =
    isSupabaseAdminConfigured()
      ? await findTeacherForLoginAdmin({
          rawId: identifier,
          lowerId,
          mobileNorm: inputDigits,
        })
      : undefined;

  if (found === undefined && !isSupabaseAdminConfigured()) {
    const teachers = await listFirestoreCollectionAdmin('teachers');
    found = teachers.find((t) => {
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

  if (!found) {
    return NextResponse.json(
      { success: false, error: 'সঠিক নিবন্ধিত মোবাইল নম্বর বা পাসওয়ার্ড দিন।' },
      { status: 401, headers: cors }
    );
  }

  const status = String(found.status || 'active').toLowerCase();
  if (status === 'inactive' || status === 'disabled' || status === 'suspended') {
    return NextResponse.json(
      { success: false, error: 'আপনার শিক্ষক অ্যাকাউন্টটি নিষ্ক্রিয় রয়েছে। প্রধান শিক্ষকের সাথে যোগাযোগ করুন।' },
      { status: 403, headers: cors }
    );
  }

  const storedHash = String(found.passwordHash || found.password || '').trim();
  if (!storedHash) {
    return NextResponse.json(
      {
        success: false,
        error:
          found.staffCategory === 'staff'
            ? 'এই কর্মচারীর অ্যাকাউন্টে পোর্টাল লগইন অ্যাক্সেস চালু নেই।'
            : 'আপনার অ্যাকাউন্টে এখনো পিন/পাসওয়ার্ড সেট করা হয়নি। নিচের "নতুন পিন সেট / পাসওয়ার্ড ভুলে গেছেন?" বাটনে চাপ দিয়ে SMS OTP-র মাধ্যমে পিন সেট করুন।',
      },
      { status: 401, headers: cors }
    );
  }

  const verification = await verifyPassword(password, storedHash);
  if (!verification.valid) {
    return NextResponse.json(
      { success: false, error: 'পাসওয়ার্ডটি ভুল হয়েছে! প্রয়োজনে SMS OTP দিয়ে রিসেট করুন।' },
      { status: 401, headers: cors }
    );
  }

  if (verification.needsRehash || Boolean(found.password)) {
    const upgradedHash = await hashPassword(password);
    await patchFirestoreDocumentAdmin('teachers', found.id, {
      passwordHash: upgradedHash,
      password: '',
      updatedAt: new Date(),
    }).catch(() => {});
  }

  const teacherUid = `teacher_${found.id}`;
  const teacherClaims = {
    role: 'teacher',
    teacherId: found.id,
    email_verified: true,
  };
  const customToken = isSupabaseAdminConfigured()
    ? await mintSupabaseSessionTokenForIdentity(teacherUid, teacherClaims)
    : createFirebaseCustomTokenAdmin(teacherUid, teacherClaims);
  const teacherRefresh = createCloudRefreshCookieValue({
    kind: 'teacher',
    id: String(found.id),
    role: 'teacher',
  });

  return NextResponse.json(
    {
      success: true,
      customToken,
      teacher: {
        id: found.id,
        name: String(found.name || 'শিক্ষক'),
        designation: String(found.designation || ''),
        subject: String(found.subject || ''),
        qualification: String(found.qualification || ''),
        mobile: String(found.mobile || found.phone || ''),
        phone: String(found.phone || found.mobile || ''),
        email: String(found.email || ''),
        isClassTeacherOf: found.isClassTeacherOf ? String(found.isClassTeacherOf) : undefined,
        mustChangePassword: Boolean(found.mustChangePassword),
        status: String(found.status || 'active'),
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

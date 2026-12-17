import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  createFirebaseCustomTokenAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
} from '@/lib/firebaseServerAdmin';
import { getDocumentAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseServerAdmin';
import { mintSupabaseSessionTokenForIdentity } from '@/lib/supabaseAuthBridge';
import {
  cloudRefreshClearCookieHeader,
  cloudRefreshSetCookieHeader,
  createCloudRefreshCookieValue,
  readCloudRefreshCookie,
  verifyCloudRefreshCookieValue,
} from '@/lib/cloudRefreshCookie';
import type { SessionRole } from '@/lib/routeAccess';

/**
 * Silent cloud re-connect.
 * POST: if the browser holds a valid httpOnly refresh cookie (issued at
 * password-verified login) and the account is still active, mint a fresh
 * Firebase custom token so the client can signInWithCustomToken without
 * asking for the password again. Rotates the cookie (sliding expiry).
 * DELETE: clear the cookie (explicit logout).
 */
export async function OPTIONS(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function DELETE(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  return NextResponse.json(
    { success: true },
    { status: 200, headers: { ...cors, 'Set-Cookie': cloudRefreshClearCookieHeader() } }
  );
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const fail = (status: number, error: string, clear = false) =>
    NextResponse.json(
      { success: false, error },
      {
        status,
        headers: clear
          ? { ...cors, 'Set-Cookie': cloudRefreshClearCookieHeader() }
          : cors,
      }
    );

  if (!isServiceAccountConfigured()) {
    return fail(503, 'ক্লাউড সার্ভিস কনফিগার করা নেই।');
  }

  const payload = verifyCloudRefreshCookieValue(
    readCloudRefreshCookie(req.headers.get('cookie'))
  );
  if (!payload) {
    return fail(401, 'স্বয়ংক্রিয় ক্লাউড সংযোগের মেয়াদ শেষ। অনুগ্রহ করে আবার লগইন করুন।', true);
  }

  try {
    if (payload.kind === 'staff') {
      let acc: (Record<string, unknown> & { id: string }) | null | undefined;
      if (isSupabaseAdminConfigured()) {
        const direct = await getDocumentAdmin('staff_accounts', payload.id);
        acc = direct ? { ...direct, id: String(direct.id || payload.id) } : null;
      } else {
        const staffList = await listFirestoreCollectionAdmin('staff_accounts');
        acc = staffList.find(
          (a) => String(a.id || '').trim().toLowerCase() === payload.id.toLowerCase()
        );
      }
      const status = String(acc?.status || 'active').toLowerCase();
      if (!acc || acc.active === false || status !== 'active') {
        return fail(403, 'অ্যাকাউন্টটি সক্রিয় নেই।', true);
      }
      const role = (['super_admin', 'admin', 'accounts'].includes(String(acc.role))
        ? String(acc.role)
        : 'teacher') as SessionRole;
      const tokenClaims = {
        role,
        accountId: acc.id,
        email_verified: true,
      };
      const customToken = isSupabaseAdminConfigured()
        ? await mintSupabaseSessionTokenForIdentity(`staff_${acc.id}`, tokenClaims)
        : createFirebaseCustomTokenAdmin(`staff_${acc.id}`, tokenClaims);
      if (!customToken) return fail(503, 'ক্লাউড টোকেন তৈরি করা যায়নি।');
      const rotated = createCloudRefreshCookieValue({
        kind: 'staff',
        id: String(acc.id),
        role,
      });
      return NextResponse.json(
        {
          success: true,
          customToken,
          user: { id: acc.id, role, name: String(acc.name || acc.username || 'স্টাফ') },
        },
        {
          status: 200,
          headers: rotated
            ? { ...cors, 'Set-Cookie': cloudRefreshSetCookieHeader(rotated) }
            : cors,
        }
      );
    }

    let teacher: (Record<string, unknown> & { id: string }) | null | undefined;
    if (isSupabaseAdminConfigured()) {
      const direct = await getDocumentAdmin('teachers', payload.id);
      teacher = direct ? { ...direct, id: String(direct.id || payload.id) } : null;
    } else {
      const teachers = await listFirestoreCollectionAdmin('teachers');
      teacher = teachers.find(
        (t) => String(t.id || '').trim().toLowerCase() === payload.id.toLowerCase()
      );
    }
    const tStatus = String(teacher?.status || 'active').toLowerCase();
    if (!teacher || ['inactive', 'disabled', 'suspended'].includes(tStatus)) {
      return fail(403, 'অ্যাকাউন্টটি সক্রিয় নেই।', true);
    }
    const tClaims = {
      role: 'teacher',
      teacherId: teacher.id,
      email_verified: true,
    };
    const customToken = isSupabaseAdminConfigured()
      ? await mintSupabaseSessionTokenForIdentity(`teacher_${teacher.id}`, tClaims)
      : createFirebaseCustomTokenAdmin(`teacher_${teacher.id}`, tClaims);
    if (!customToken) return fail(503, 'ক্লাউড টোকেন তৈরি করা যায়নি।');
    const rotated = createCloudRefreshCookieValue({
      kind: 'teacher',
      id: String(teacher.id),
      role: 'teacher',
    });
    return NextResponse.json(
      {
        success: true,
        customToken,
        user: { id: teacher.id, role: 'teacher', name: String(teacher.name || 'শিক্ষক') },
      },
      {
        status: 200,
        headers: rotated
          ? { ...cors, 'Set-Cookie': cloudRefreshSetCookieHeader(rotated) }
          : cors,
      }
    );
  } catch {
    return fail(503, 'ক্লাউড সংযোগ সাময়িকভাবে ব্যর্থ।');
  }
}

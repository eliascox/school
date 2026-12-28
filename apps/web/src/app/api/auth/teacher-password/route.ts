import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, verifyFirebaseTokenViaRest } from '@/lib/webApiSecurity';
import { hashPassword, verifyPassword } from '@/lib/passwordUtils';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  patchFirestoreDocumentAdmin,
} from '@/lib/firebaseServerAdmin';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

function resolveAuthenticatedTeacherId(verified: {
  teacherId?: string;
  uid?: string;
}): string {
  const claimId = String(verified.teacherId || '').trim();
  if (claimId) return claimId;
  const uid = String(verified.uid || '').trim();
  if (uid.startsWith('teacher_')) return uid.slice('teacher_'.length).trim();
  return uid;
}

/**
 * POST /api/auth/teacher-password
 * Dedicated server endpoint for self-service teacher password change (and admin reset).
 * Solves the 403 block where role === 'teacher' cannot write to the `teachers` collection
 * via /api/workspace/mutate, ensuring password changes always persist in Cloud Supabase.
 */
export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const verified = await verifyFirebaseTokenViaRest(req.headers.get('authorization'));
  if (!verified.valid || !verified.isStaff) {
    return NextResponse.json(
      { success: false, error: verified.error || 'অননুমোদিত রিকোয়েস্ট। পুনরায় লগইন করুন।' },
      { status: 401, headers: cors }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'ক্লাউড ডাটাবেজ কনফিগার করা নেই।' },
      { status: 503, headers: cors }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, error: 'অবৈধ JSON রিকোয়েস্ট।' },
      { status: 400, headers: cors }
    );
  }

  const newPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : '';
  const currentPassword =
    typeof body.currentPassword === 'string' ? body.currentPassword.trim() : '';
  const requestedTargetId =
    typeof body.targetTeacherId === 'string' ? body.targetTeacherId.trim() : '';

  if (newPassword.length < 6) {
    return NextResponse.json(
      { success: false, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে!' },
      { status: 400, headers: cors }
    );
  }

  const isAdmin = Boolean(verified.isAdmin || verified.isSuperAdmin);
  const isTeacher = Boolean(verified.role === 'teacher' && !isAdmin);

  if (!isAdmin && !isTeacher) {
    return NextResponse.json(
      { success: false, error: 'এই অ্যাকাউন্ট থেকে শিক্ষক পাসওয়ার্ড পরিবর্তনের অনুমতি নেই।' },
      { status: 403, headers: cors }
    );
  }

  const ownTeacherId = resolveAuthenticatedTeacherId(verified);
  const targetTeacherId = isAdmin ? requestedTargetId || ownTeacherId : ownTeacherId;

  if (!targetTeacherId) {
    return NextResponse.json(
      { success: false, error: 'শিক্ষক আইডি শনাক্ত করা যায়নি।' },
      { status: 400, headers: cors }
    );
  }

  // Strictly prevent teachers from changing another teacher's password
  if (isTeacher && requestedTargetId && requestedTargetId !== ownTeacherId) {
    return NextResponse.json(
      { success: false, error: 'আপনি কেবল নিজের পাসওয়ার্ড পরিবর্তন করতে পারবেন।' },
      { status: 403, headers: cors }
    );
  }

  const teacherDoc = await getFirestoreDocumentAdmin('teachers', targetTeacherId);
  if (!teacherDoc) {
    return NextResponse.json(
      { success: false, error: 'শিক্ষকের অ্যাকাউন্ট ক্লাউডে পাওয়া যায়নি।' },
      { status: 404, headers: cors }
    );
  }

  if (isTeacher) {
    const storedCredential = String(teacherDoc.passwordHash || teacherDoc.password || '').trim();
    if (storedCredential) {
      if (!currentPassword) {
        return NextResponse.json(
          { success: false, error: 'বর্তমান / অস্থায়ী পাসওয়ার্ডটি প্রদান করুন!' },
          { status: 400, headers: cors }
        );
      }
      const check = await verifyPassword(currentPassword, storedCredential);
      if (!check.valid) {
        return NextResponse.json(
          { success: false, error: 'বর্তমান পাসওয়ার্ডটি সঠিক নয়!' },
          { status: 401, headers: cors }
        );
      }
    }
  }

  const upgradedHash = await hashPassword(newPassword);
  const nextMustChange = isAdmin && requestedTargetId && requestedTargetId !== ownTeacherId;

  const saved = await patchFirestoreDocumentAdmin('teachers', targetTeacherId, {
    passwordHash: upgradedHash,
    password: '',
    mustChangePassword: nextMustChange,
    updatedAt: new Date(),
  });

  if (!saved) {
    return NextResponse.json(
      {
        success: false,
        error: 'ক্লাউডে পাসওয়ার্ড সংরক্ষণ করা যায়নি। কিছুক্ষণ পর পুনরায় চেষ্টা করুন।',
      },
      { status: 500, headers: cors }
    );
  }

  return NextResponse.json(
    {
      success: true,
      mustChangePassword: nextMustChange,
      message: nextMustChange
        ? 'শিক্ষকের পাসওয়ার্ড ক্লাউডে সফলভাবে রিসেট হয়েছে!'
        : 'আপনার পাসওয়ার্ড ক্লাউডে সফলভাবে পরিবর্তিত হয়েছে!',
    },
    { status: 200, headers: cors }
  );
}

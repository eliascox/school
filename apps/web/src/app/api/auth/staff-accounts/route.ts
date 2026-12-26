import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, verifyFirebaseTokenViaRest } from '@/lib/webApiSecurity';
import { hashPassword } from '@/lib/passwordUtils';
import {
  deleteFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
  patchFirestoreDocumentAdmin,
} from '@/lib/firebaseServerAdmin';
import { normalizeBdPhone } from '@/lib/smsGatewayServer';
import { normalizePermissionList } from '@/lib/granularRbac';

type ManagedStaffRole = 'super_admin' | 'admin' | 'accounts';

const ALLOWED_MANAGED_ROLES = new Set<ManagedStaffRole>(['super_admin', 'admin', 'accounts']);

function isDocActive(doc: Record<string, unknown>): boolean {
  return doc.active !== false && String(doc.status || 'active').toLowerCase() === 'active';
}

function sanitizeAccountForClient(doc: Record<string, unknown> & { id: string }) {
  const active = isDocActive(doc);
  return {
    id: doc.id,
    name: String(doc.name || ''),
    username: String(doc.username || ''),
    mobile: String(doc.mobile || ''),
    email: String(doc.email || ''),
    designation: String(doc.designation || ''),
    role: String(doc.role || 'admin') as ManagedStaffRole,
    active,
    status: (active ? 'active' : 'suspended') as 'active' | 'suspended',
    ...(Array.isArray(doc.permissions)
      ? { permissions: normalizePermissionList(doc.permissions) }
      : {}),
    createdAt: String(doc.createdAt || ''),
    updatedAt: String(doc.updatedAt || ''),
    lastLoginAt: doc.lastLoginAt ? String(doc.lastLoginAt) : undefined,
  };
}

async function requireSuperAdmin(
  req: NextRequest
): Promise<{ ok: boolean; status: 200 | 401 | 403; uid?: string }> {
  const verified = await verifyFirebaseTokenViaRest(req.headers.get('authorization'));
  if (!verified.valid) {
    return { ok: false, status: 401 };
  }
  if (!verified.isSuperAdmin) {
    return { ok: false, status: 403 };
  }
  return { ok: true, status: 200, uid: verified.uid };
}

export async function OPTIONS(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: 'শুধুমাত্র সুপার অ্যাডমিন ইউজার তালিকা দেখতে পারবেন।' },
      { status: auth.status, headers: cors }
    );
  }
  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Firebase Service Account কনফিগার করা নেই।' },
      { status: 503, headers: cors }
    );
  }

  const docs = await listFirestoreCollectionAdmin('staff_accounts');
  return NextResponse.json(
    {
      success: true,
      accounts: docs.map(sanitizeAccountForClient),
    },
    { status: 200, headers: cors }
  );
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: 'শুধুমাত্র সুপার অ্যাডমিন নতুন ইউজার তৈরি করতে পারবেন।' },
      { status: auth.status, headers: cors }
    );
  }
  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Firebase Service Account কনফিগার করা নেই।' },
      { status: 503, headers: cors }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: 'অবৈধ JSON রিকোয়েস্ট।' }, { status: 400, headers: cors });
  }

  const name = String(body.name || '').trim();
  const username = String(body.username || '').trim().toLowerCase().replace(/\s+/g, '');
  const mobile = normalizeBdPhone(String(body.mobile || ''));
  const email = String(body.email || '').trim().toLowerCase();
  const designation = String(body.designation || '').trim();
  const role = String(body.role || 'admin').trim() as ManagedStaffRole;
  const password = String(body.password || '').trim();
  const permissions = normalizePermissionList(body.permissions);

  if (!name || !username || username.length < 3) {
    return NextResponse.json(
      { success: false, error: 'নাম এবং কমপক্ষে ৩ অক্ষরের ইউজারনেম দিন।' },
      { status: 400, headers: cors }
    );
  }
  if (!ALLOWED_MANAGED_ROLES.has(role)) {
    return NextResponse.json(
      { success: false, error: 'অবৈধ রোল নির্বাচন (super_admin, admin বা accounts দিন)।' },
      { status: 400, headers: cors }
    );
  }
  if (password.length < 6) {
    return NextResponse.json(
      { success: false, error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' },
      { status: 400, headers: cors }
    );
  }

  const existing = await listFirestoreCollectionAdmin('staff_accounts');
  const duplicate = existing.find((acc) => {
    const u = String(acc.username || '').toLowerCase();
    const m = normalizeBdPhone(String(acc.mobile || ''));
    return u === username || (mobile.length === 11 && m === mobile);
  });
  if (duplicate) {
    return NextResponse.json(
      { success: false, error: 'এই ইউজারনেম অথবা মোবাইল নম্বর দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে।' },
      { status: 409, headers: cors }
    );
  }

  const id = `STF-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
  const passwordHash = await hashPassword(password);
  const nowIso = new Date().toISOString();

  const saved = await patchFirestoreDocumentAdmin('staff_accounts', id, {
    id,
    name,
    username,
    mobile,
    email,
    designation,
    role,
    active: true,
    status: 'active',
    ...(permissions ? { permissions } : {}),
    passwordHash,
    createdBy: auth.uid || 'super_admin',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  if (!saved) {
    return NextResponse.json(
      { success: false, error: 'ক্লাউডে ইউজার সংরক্ষণ করা যায়নি।' },
      { status: 500, headers: cors }
    );
  }

  return NextResponse.json(
    {
      success: true,
      account: sanitizeAccountForClient({
        id,
        name,
        username,
        mobile,
        email,
        designation,
        role,
        status: 'active',
        ...(permissions ? { permissions } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      }),
    },
    { status: 201, headers: cors }
  );
}

export async function PATCH(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: 'শুধুমাত্র সুপার অ্যাডমিন ইউজার আপডেট করতে পারবেন।' },
      { status: auth.status, headers: cors }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: 'অবৈধ JSON।' }, { status: 400, headers: cors });
  }

  const id = String(body.id || '').trim();
  if (!id) {
    return NextResponse.json({ success: false, error: 'ইউজার আইডি আবশ্যক।' }, { status: 400, headers: cors });
  }

  const existing = await listFirestoreCollectionAdmin('staff_accounts');
  const target = existing.find((a) => a.id === id);
  if (!target) {
    return NextResponse.json({ success: false, error: 'ইউজার খুঁজে পাওয়া যায়নি।' }, { status: 404, headers: cors });
  }

  const nextRole = body.role ? (String(body.role) as ManagedStaffRole) : (String(target.role) as ManagedStaffRole);
  const currentActive = isDocActive(target);
  const nextActive =
    typeof body.active === 'boolean'
      ? body.active
      : body.status === 'suspended'
        ? false
        : body.status === 'active'
          ? true
          : currentActive;
  const nextStatus = nextActive ? 'active' : 'suspended';

  if (!ALLOWED_MANAGED_ROLES.has(nextRole)) {
    return NextResponse.json({ success: false, error: 'অবৈধ রোল।' }, { status: 400, headers: cors });
  }

  // Prevent locking out the last active Super Admin account
  const activeSuperAdmins = existing.filter(
    (a) => String(a.role) === 'super_admin' && isDocActive(a)
  );
  const targetIsActiveSuper = String(target.role) === 'super_admin' && currentActive;
  if (
    targetIsActiveSuper &&
    activeSuperAdmins.length <= 1 &&
    (nextRole !== 'super_admin' || !nextActive)
  ) {
    return NextResponse.json(
      { success: false, error: 'সর্বশেষ সক্রিয় সুপার অ্যাডমিন অ্যাকাউন্টটি নিষ্ক্রিয় বা রোল পরিবর্তন করা যাবে না।' },
      { status: 400, headers: cors }
    );
  }

  const patch: Record<string, unknown> = {
    role: nextRole,
    active: nextActive,
    status: nextStatus,
    updatedAt: new Date().toISOString(),
  };
  if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
  if (typeof body.username === 'string' && body.username.trim().length >= 3) {
    patch.username = body.username.trim().toLowerCase().replace(/\s+/g, '');
  }
  if (typeof body.mobile === 'string') patch.mobile = normalizeBdPhone(body.mobile);
  if (typeof body.email === 'string') patch.email = body.email.trim().toLowerCase();
  if (typeof body.designation === 'string') patch.designation = body.designation.trim();
  if (Array.isArray(body.permissions)) {
    patch.permissions = normalizePermissionList(body.permissions) || [];
  }
  const rawNewPass =
    typeof body.newPassword === 'string' && body.newPassword.trim()
      ? body.newPassword.trim()
      : typeof body.password === 'string' && body.password.trim()
        ? body.password.trim()
        : '';
  if (rawNewPass) {
    if (rawNewPass.length < 6) {
      return NextResponse.json(
        { success: false, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' },
        { status: 400, headers: cors }
      );
    }
    patch.passwordHash = await hashPassword(rawNewPass);
  }

  const ok = await patchFirestoreDocumentAdmin('staff_accounts', id, patch);
  if (!ok) {
    return NextResponse.json({ success: false, error: 'ইউজার আপডেট ব্যর্থ হয়েছে।' }, { status: 500, headers: cors });
  }

  return NextResponse.json(
    { success: true, account: sanitizeAccountForClient({ ...target, ...patch, id }) },
    { status: 200, headers: cors }
  );
}

export async function DELETE(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: 'শুধুমাত্র সুপার অ্যাডমিন ইউজার মুছতে পারবেন।' },
      { status: auth.status, headers: cors }
    );
  }

  const id = req.nextUrl.searchParams.get('id')?.trim() || '';
  if (!id) {
    return NextResponse.json({ success: false, error: 'ইউজার আইডি দিন।' }, { status: 400, headers: cors });
  }

  const existing = await listFirestoreCollectionAdmin('staff_accounts');
  const target = existing.find((a) => a.id === id);
  if (!target) {
    return NextResponse.json({ success: false, error: 'ইউজার পাওয়া যায়নি।' }, { status: 404, headers: cors });
  }

  const activeSuperAdmins = existing.filter(
    (a) => String(a.role) === 'super_admin' && isDocActive(a)
  );
  if (String(target.role) === 'super_admin' && isDocActive(target) && activeSuperAdmins.length <= 1) {
    return NextResponse.json(
      { success: false, error: 'সর্বশেষ সক্রিয় সুপার অ্যাডমিন মুছে ফেলা যাবে না।' },
      { status: 400, headers: cors }
    );
  }

  await deleteFirestoreDocumentAdmin('staff_accounts', id);
  return NextResponse.json({ success: true }, { status: 200, headers: cors });
}

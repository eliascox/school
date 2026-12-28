import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders, verifyFirebaseTokenViaRest } from '@/lib/webApiSecurity';
import {
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
  patchFirestoreDocumentAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  normalizePemEnvValue,
  signOfflineLicense,
} from '@/lib/offlineLicenseSigner';

const LICENSE_AUDIT_CATEGORY = 'DESKTOP_LICENSE';

async function requireSuperAdmin(
  req: NextRequest,
): Promise<{ ok: boolean; status: 200 | 401 | 403; uid?: string }> {
  const verified = await verifyFirebaseTokenViaRest(req.headers.get('authorization'));
  if (!verified.valid) return { ok: false, status: 401 };
  if (!verified.isSuperAdmin) return { ok: false, status: 403 };
  return { ok: true, status: 200, uid: verified.uid };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: 'শুধুমাত্র সুপার অ্যাডমিন লাইসেন্স রেজিস্টার দেখতে পারবেন।' },
      { status: auth.status, headers: cors },
    );
  }

  const keyConfigured = Boolean(normalizePemEnvValue(process.env.SCHOOLPRO_LICENSE_PRIVATE_KEY_PEM));

  let licenses: Array<Record<string, unknown>> = [];
  if (isServiceAccountConfigured()) {
    try {
      const docs = await listFirestoreCollectionAdmin('audit_logs');
      licenses = docs
        .filter((d) => String(d.category || '') === LICENSE_AUDIT_CATEGORY)
        .map((d) => ({
          id: d.id,
          licenseId: String(d.licenseId || d.id),
          schoolId: String(d.schoolId || ''),
          schoolName: String(d.schoolName || ''),
          deviceFingerprint: String(d.deviceFingerprint || ''),
          plan: String(d.plan || 'pro'),
          issuedAt: String(d.issuedAt || ''),
          expiresAt: String(d.expiresAt || ''),
          maxStudents: Number(d.maxStudents) || 0,
          compactKey: String(d.compactKey || ''),
          fileName: String(d.fileName || ''),
          issuedBy: String(d.performedBy || ''),
          createdAt: String(d.timestamp || d.createdAt || ''),
        }))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, 100);
    } catch {
      // Non-fatal read error
    }
  }

  return NextResponse.json(
    { success: true, keyConfigured, licenses },
    { status: 200, headers: cors },
  );
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const auth = await requireSuperAdmin(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: 'শুধুমাত্র সুপার অ্যাডমিন লাইসেন্স ইস্যু করতে পারবেন।' },
      { status: auth.status, headers: cors },
    );
  }

  const privateKeyPem = normalizePemEnvValue(process.env.SCHOOLPRO_LICENSE_PRIVATE_KEY_PEM);
  if (!privateKeyPem) {
    return NextResponse.json(
      {
        success: false,
        code: 'KEY_NOT_CONFIGURED',
        error:
          'Vercel Environment Variables-এ SCHOOLPRO_LICENSE_PRIVATE_KEY_PEM সেট করা নেই। আপনার .license-keys/license-private.priv.pem ফাইলের মানটি Vercel-এ যুক্ত করে পুনরায় ডিপ্লয় করুন।',
      },
      { status: 503, headers: cors },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, error: 'অবৈধ JSON রিকোয়েস্ট।' },
      { status: 400, headers: cors },
    );
  }

  try {
    const result = signOfflineLicense(
      {
        schoolId: String(body.schoolId || ''),
        schoolName: String(body.schoolName || ''),
        deviceFingerprint: String(body.deviceFingerprint || ''),
        plan: String(body.plan || 'pro'),
        days: Number(body.days || 365),
        expiresAt: body.expiresAt ? String(body.expiresAt) : undefined,
        maxStudents: Number(body.maxStudents || 0),
        modules: Array.isArray(body.modules) ? body.modules.map(String) : ['all'],
      },
      privateKeyPem,
    );

    const record = {
      id: result.licenseId,
      licenseId: result.licenseId,
      action: 'ISSUE_DESKTOP_LICENSE',
      category: LICENSE_AUDIT_CATEGORY,
      status: 'SUCCESS',
      performedBy: auth.uid || 'super_admin',
      timestamp: new Date().toISOString(),
      details: `${result.envelope.payload.schoolName} (${result.envelope.payload.schoolId}) — ডিভাইস: ${result.envelope.payload.deviceFingerprint}, মেয়াদ: ${result.envelope.payload.expiresAt}`,
      schoolId: result.envelope.payload.schoolId,
      schoolName: result.envelope.payload.schoolName,
      deviceFingerprint: result.envelope.payload.deviceFingerprint,
      plan: result.envelope.payload.plan,
      issuedAt: result.envelope.payload.issuedAt,
      expiresAt: result.envelope.payload.expiresAt,
      maxStudents: result.envelope.payload.maxStudents,
      compactKey: result.compactKey,
      fileName: result.fileName,
    };

    if (isServiceAccountConfigured()) {
      await patchFirestoreDocumentAdmin('audit_logs', result.licenseId, record).catch(() => {});
    }

    return NextResponse.json(
      {
        success: true,
        ...result,
        record,
      },
      { status: 201, headers: cors },
    );
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'লাইসেন্স সাইন করতে সমস্যা হয়েছে।',
      },
      { status: 400, headers: cors },
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  enforcePublicRateLimit,
  getPublicClientIp,
  maskPublicPhone,
} from '@/lib/publicApiGuard';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  findOnlineApplicationsByQueryAdmin,
  isSupabaseAdminConfigured,
} from '@/lib/supabaseServerAdmin';

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

function normalizeMobile(raw: unknown): string {
  const digits = String(raw ?? '')
    .replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d)
    .replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) return digits.slice(2);
  return digits;
}

function sanitizeApplication(app: Record<string, unknown>): Record<string, unknown> {
  return {
    id: app.id || app.appId,
    appId: app.appId || app.id,
    name: app.studentName || app.name || '',
    studentName: app.studentName || app.name || '',
    nameEn: app.studentNameEn || app.nameEn || '',
    grade: app.appliedClass || app.grade || '',
    appliedClass: app.appliedClass || app.grade || '',
    section: app.section || app.branch || 'A',
    branch: app.branch || app.section || 'A',
    group: app.group || 'সাধারণ',
    optionalSubject: app.optionalSubject || '',
    roll: app.roll || '',
    fatherName: app.fatherName || app.guardian || '',
    motherName: app.motherName || '',
    mobile: maskPublicPhone(app.mobile || app.phone || ''),
    appliedAt: app.appliedAt || '',
    status: app.status || 'pending',
    adminRemarks: app.adminRemarks || '',
    photo: '',
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const clientIp = getPublicClientIp(req);
  const rate = enforcePublicRateLimit(`pub:adm-track:${clientIp}`, 20, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'অতিরিক্ত অনুসন্ধান অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পর পুনরায় চেষ্টা করুন।',
      },
      {
        status: 429,
        headers: { ...cors, 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Admission tracking service unavailable.' },
      { status: 503, headers: cors }
    );
  }

  try {
    const body = (await req.json()) as { query?: string };
    const rawQuery = String(body.query || '').trim();
    if (!rawQuery || rawQuery.length < 4) {
      return NextResponse.json(
        { success: false, error: 'সঠিক আবেদন আইডি বা ১১ ডিজিটের মোবাইল নম্বর দিন।' },
        { status: 400, headers: cors }
      );
    }

    const qLower = rawQuery.toLowerCase();
    const qDigits = normalizeMobile(rawQuery);
    const matches: Array<Record<string, unknown>> = [];

    if (isSupabaseAdminConfigured()) {
      const sqlApps = await findOnlineApplicationsByQueryAdmin({
        rawQuery,
        appIdLower: qLower,
        mobileNorm: qDigits,
      });
      for (const app of sqlApps) {
        matches.push(sanitizeApplication(app));
      }
    } else {
      // 1. Direct document lookup if it looks like an App ID
      if (qLower.startsWith('app-')) {
        const direct = await getFirestoreDocumentAdmin('online_applications', rawQuery);
        if (direct) {
          matches.push(sanitizeApplication({ ...direct, id: rawQuery }));
        }
      }

      // 2. Collection scan fallback for mocked unit tests
      if (matches.length === 0) {
        const allApps = await listFirestoreCollectionAdmin('online_applications');
        for (const app of allApps) {
          const appIdLower = String(app.appId || app.id || '').trim().toLowerCase();
          const appMobile = normalizeMobile(app.mobile || app.phone);
          if (
            (appIdLower && appIdLower === qLower) ||
            (qDigits.length === 11 && appMobile === qDigits)
          ) {
            matches.push(sanitizeApplication(app));
          }
        }
      }
    }

    return NextResponse.json(
      {
        success: true,
        matches,
      },
      { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Failed to track application' },
      { status: 500, headers: cors }
    );
  }
}

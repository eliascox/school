import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  enforcePublicRateLimit,
  getPublicClientIp,
} from '@/lib/publicApiGuard';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
} from '@/lib/firebaseServerAdmin';
import {
  isSupabaseAdminConfigured,
  setDocumentAdmin,
} from '@/lib/supabaseServerAdmin';
import {
  type QrJoinSubmissionInput,
  validateQrJoinSubmission,
} from '@/lib/studentPortalUtils';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req.headers.get('origin')),
  });
}

export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      {
        success: true,
        schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
        joinEnabled: true,
        requiresKey: false,
      },
      { status: 200, headers: cors },
    );
  }

  const settingsDoc = await getFirestoreDocumentAdmin('settings', 'general').catch(() => null);
  const joinEnabled = settingsDoc?.regQrEnabled !== false;
  const expectedKey = String(settingsDoc?.regQrKey || '').trim();

  return NextResponse.json(
    {
      success: true,
      schoolName: String(settingsDoc?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়'),
      address: String(settingsDoc?.address || ''),
      eiin: String(settingsDoc?.eiinNumber || settingsDoc?.eiin || ''),
      joinEnabled,
      requiresKey: expectedKey.length > 0,
    },
    { status: 200, headers: cors },
  );
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const clientIp = getPublicClientIp(req);
  const rate = enforcePublicRateLimit(`pub:qr-join:${clientIp}`, 8, 15 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'অতিরিক্ত আবেদন পাঠানো হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।',
      },
      {
        status: 429,
        headers: { ...cors, 'Retry-After': String(rate.retryAfterSec) },
      },
    );
  }

  try {
    const body = (await req.json()) as QrJoinSubmissionInput;

    let joinEnabled = true;
    let expectedQrKey = '';
    if (isServiceAccountConfigured()) {
      const settingsDoc = await getFirestoreDocumentAdmin('settings', 'general').catch(() => null);
      if (settingsDoc) {
        joinEnabled = settingsDoc.regQrEnabled !== false;
        expectedQrKey = String(settingsDoc.regQrKey || '').trim();
      }
    }

    const validation = validateQrJoinSubmission(body, {
      joinEnabled,
      expectedQrKey,
    });

    if (!validation.valid || !validation.record) {
      return NextResponse.json(
        { success: false, error: validation.error || 'অবৈধ তথ্য।' },
        { status: 400, headers: cors },
      );
    }

    const record = validation.record;
    const appId = String(record.appId);

    // Strictly queue in `online_applications` with status='pending' — NEVER directly in `students`!
    if (isSupabaseAdminConfigured()) {
      await setDocumentAdmin('online_applications', appId, record);
    }

    return NextResponse.json(
      {
        success: true,
        appId,
        status: 'pending',
        record,
        message: 'আপনার তথ্য সফলভাবে অ্যাডমিন অনুমোদন তালিকায় জমা হয়েছে।',
      },
      { status: 200, headers: cors },
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'ফরম জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' },
      { status: 500, headers: cors },
    );
  }
}

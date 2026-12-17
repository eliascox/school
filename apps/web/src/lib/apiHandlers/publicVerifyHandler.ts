import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  enforcePublicRateLimit,
  getPublicClientIp,
  sanitizeVerifiedCertificate,
  sanitizeVerifiedReceipt,
} from '@/lib/publicApiGuard';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  findVerificationRecordAdmin,
  isSupabaseAdminConfigured,
} from '@/lib/supabaseServerAdmin';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const clientIp = getPublicClientIp(req);
  const rate = enforcePublicRateLimit(`pub:verify:${clientIp}`, 30, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'Too many verification requests. Please try again shortly.',
      },
      {
        status: 429,
        headers: { ...cors, 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  const code = (req.nextUrl.searchParams.get('code') || '').trim();
  const typeHint = (req.nextUrl.searchParams.get('type') || '').trim().toLowerCase();

  if (!code || code.length < 3 || code.length > 160) {
    return NextResponse.json(
      { success: false, error: 'Valid verification code is required.' },
      { status: 400, headers: cors }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Cloud verification service unavailable.' },
      { status: 503, headers: cors }
    );
  }

  try {
    const codeLower = code.toLowerCase();
    const safeDocId = code.replace(/\//g, '_');
    const looksLikeReceipt =
      typeHint === 'receipt' ||
      codeLower.startsWith('rec-') ||
      codeLower.startsWith('trx-') ||
      codeLower.startsWith('pg-');

    if (isSupabaseAdminConfigured()) {
      const found = await findVerificationRecordAdmin({
        code,
        codeLower,
        looksLikeReceipt,
      });
      if (found) {
        return NextResponse.json(
          {
            success: true,
            kind: found.kind,
            record:
              found.kind === 'receipt'
                ? sanitizeVerifiedReceipt(found.record)
                : sanitizeVerifiedCertificate(found.record),
          },
          { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
        );
      }
      return NextResponse.json(
        {
          success: false,
          found: false,
          error: 'No verified record found for this code.',
        },
        { status: 404, headers: cors }
      );
    }
    // 1. Check Fee Receipt if receipt-like (legacy/mock fallback)
    if (looksLikeReceipt) {
      const directTx = await getFirestoreDocumentAdmin('fee_payment_transactions', safeDocId);
      if (directTx) {
        return NextResponse.json(
          {
            success: true,
            kind: 'receipt',
            record: sanitizeVerifiedReceipt({ ...directTx, id: directTx.id || safeDocId }),
          },
          { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
        );
      }
      const allTx = await listFirestoreCollectionAdmin('fee_payment_transactions');
      const matchedTx = allTx.find(
        (tx) =>
          String(tx.id || '').toLowerCase() === codeLower ||
          String(tx.receiptId || '').toLowerCase() === codeLower ||
          String(tx.trxId || '').toLowerCase() === codeLower
      );
      if (matchedTx) {
        return NextResponse.json(
          { success: true, kind: 'receipt', record: sanitizeVerifiedReceipt(matchedTx) },
          { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
        );
      }
    }

    // 2. Direct Certificate ID lookup
    const directCert = await getFirestoreDocumentAdmin('certificates', safeDocId);
    if (directCert) {
      return NextResponse.json(
        {
          success: true,
          kind: 'certificate',
          record: sanitizeVerifiedCertificate({ ...directCert, id: directCert.id || safeDocId }),
        },
        { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
      );
    }

    // 3. Case-insensitive lookup by ID, verificationCode, or refNo across certificates & ssc_testimonials
    const [rawCerts, rawTestimonials] = await Promise.all([
      listFirestoreCollectionAdmin('certificates'),
      listFirestoreCollectionAdmin('ssc_testimonials'),
    ]);
    const allCerts = Array.isArray(rawCerts) ? rawCerts : [];
    const allTestimonials = Array.isArray(rawTestimonials) ? rawTestimonials : [];

    const matchedCert = [...allCerts, ...allTestimonials].find(
      (c) =>
        String(c.id || '').toLowerCase() === codeLower ||
        String(c.verificationCode || '').toLowerCase() === codeLower ||
        String(c.refNo || '').toLowerCase() === codeLower
    );
    if (matchedCert) {
      return NextResponse.json(
        { success: true, kind: 'certificate', record: sanitizeVerifiedCertificate(matchedCert) },
        { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
      );
    }

    // 4. Fallback check in fee_payment_transactions
    if (!looksLikeReceipt) {
      const allTx = await listFirestoreCollectionAdmin('fee_payment_transactions');
      const matchedTx = allTx.find(
        (tx) =>
          String(tx.id || '').toLowerCase() === codeLower ||
          String(tx.receiptId || '').toLowerCase() === codeLower ||
          String(tx.trxId || '').toLowerCase() === codeLower
      );
      if (matchedTx) {
        return NextResponse.json(
          { success: true, kind: 'receipt', record: sanitizeVerifiedReceipt(matchedTx) },
          { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
        );
      }
    }

    return NextResponse.json(
      { success: false, found: false, error: 'Record not found' },
      { status: 404, headers: cors }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Verification lookup failed' },
      { status: 500, headers: cors }
    );
  }
}

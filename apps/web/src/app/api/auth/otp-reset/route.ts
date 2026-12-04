import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import { hashPassword } from '@/lib/passwordUtils';
import {
  isServiceAccountConfigured,
  patchFirestoreDocumentAdmin,
  updateFirebaseAuthPasswordAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  buildLiveSmsTargetUrl,
  checkAndConsumeFirestoreChallenge,
  checkOtpRequestRateLimit,
  createSealedOtpChallenge,
  dispatchOutboundGatewayRequest,
  generateSixDigitOtp,
  loadPreEnteredDirectoryFromFirestore,
  loadServerSmsGatewayConfig,
  maskBdPhone,
  matchPreEnteredRecipient,
  normalizeBdPhone,
  recordOtpChallengeInFirestore,
  resolveOtpSigningSecret,
  verifySealedOtpChallenge,
  type OtpResetRole,
} from '@/lib/smsGatewayServer';

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || '127.0.0.1';
}

function isWeakAdminPassword(cleanPass: string): boolean {
  const lower = cleanPass.toLowerCase();
  return (
    /^(.)\1+$/.test(cleanPass) ||
    '0123456789'.includes(cleanPass) ||
    '9876543210'.includes(cleanPass) ||
    lower === 'password' ||
    lower === 'qwerty' ||
    (lower.startsWith('admin') && cleanPass.length <= 8)
  );
}

function isGatewayDeliveryFailureText(text: string): boolean {
  const lower = (text || '').trim().toLowerCase();
  if (!lower) return true;
  return (
    lower.includes('invalid api') ||
    lower.includes('invalid key') ||
    lower.includes('insufficient balance') ||
    lower.includes('unauthorized') ||
    lower.includes('ip not allowed') ||
    lower.includes('ip blocked') ||
    lower.includes('"response_code":1002') ||
    lower.includes('"response_code":1005') ||
    lower.includes('"response_code":1007') ||
    lower.includes('"response_code":1015')
  );
}

export async function OPTIONS(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const gateway = await loadServerSmsGatewayConfig();
  const saReady = isServiceAccountConfigured();
  return NextResponse.json(
    {
      gatewayConfigured: Boolean(gateway),
      provider: gateway?.provider || null,
      viaRelay: Boolean(gateway?.outboundProxyUrl),
      serviceAccountConfigured: saReady,
      adminSmsResetSupported: Boolean(gateway && saReady),
      staffSmsResetSupported: Boolean(gateway && saReady),
      teacherSmsResetSupported: Boolean(gateway && saReady),
      isVercel: Boolean(process.env.VERCEL),
    },
    { status: 200, headers: cors }
  );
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

  const action = body.action === 'verify_reset' ? 'verify_reset' : 'request';
  const rawRole = typeof body.role === 'string' ? body.role.trim().toLowerCase() : 'teacher';
  const role: OtpResetRole =
    rawRole === 'admin'
      ? 'admin'
      : rawRole === 'staff' || rawRole === 'super_admin' || rawRole === 'accounts'
        ? 'staff'
        : 'teacher';
  const cleanPhone = normalizeBdPhone(typeof body.phone === 'string' ? body.phone : '');
  const clientIp = getClientIp(req);

  if (!cleanPhone || cleanPhone.length < 11) {
    return NextResponse.json(
      { success: false, error: 'অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 018XXXXXXXX)।' },
      { status: 400, headers: cors }
    );
  }

  // Always load live SMS gateway config (never permits demo_mode or auto-PIN)
  const gateway = await loadServerSmsGatewayConfig();
  if (!gateway) {
    return NextResponse.json(
      {
        success: false,
        error:
          'লাইভ SMS গেটওয়ে কনফিগার করা নেই। সিস্টেম অটো-পিন দেয় না—অনুগ্রহ করে অ্যাডমিন ড্যাশবোর্ডে আসল SMS গেটওয়ে সেট করুন।',
      },
      { status: 503, headers: cors }
    );
  }

  const signingSecret = resolveOtpSigningSecret(gateway.apiKey);

  if (action === 'request') {
    const ipLimit = checkOtpRequestRateLimit(`otp:ip:${clientIp}`, 10, 15 * 60 * 1000);
    const phoneLimit = checkOtpRequestRateLimit(`otp:phone:${role}:${cleanPhone}`, 5, 15 * 60 * 1000);
    if (!ipLimit.allowed || !phoneLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'অতিরিক্ত OTP অনুরোধ পাঠানো হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর পুনরায় চেষ্টা করুন।',
        },
        { status: 429, headers: cors }
      );
    }

    if (!isServiceAccountConfigured()) {
      return NextResponse.json(
        {
          success: false,
          error:
            'সার্ভারে Firebase Service Account কনফিগার করা নেই (FIREBASE_SERVICE_ACCOUNT_JSON)। Vercel Env-এ যুক্ত করলে নিবন্ধিত শিক্ষক ও অ্যাডমিনের SMS OTP রিসেট সচল হবে।',
        },
        { status: 503, headers: cors }
      );
    }

    const directory = await loadPreEnteredDirectoryFromFirestore(gateway);
    const matched = matchPreEnteredRecipient({
      role,
      phone: cleanPhone,
      teachers: directory.teachers,
      staffAccounts: directory.staffAccounts,
      adminRecoveryPhone: directory.adminRecoveryPhone,
      adminUid: directory.adminUid,
    });

    if (!matched.allowed || !matched.targetId) {
      return NextResponse.json(
        { success: false, error: matched.error || 'এই মোবাইল নম্বরটি অনুমোদিত নয়।' },
        { status: 403, headers: cors }
      );
    }

    const otp = generateSixDigitOtp();
    const rawBrand = (gateway.brandName || directory.schoolName || 'SchoolPro')
      .replace(/[^\x20-\x7E]/g, '')
      .trim() || 'SchoolPro';
    let otpMessage = `Your ${rawBrand} OTP is ${otp}`;
    if (otpMessage.length > 70) {
      const overhead = `Your  OTP is ${otp}`.length;
      otpMessage = `Your ${rawBrand.slice(0, Math.max(4, 70 - overhead)).trim()} OTP is ${otp}`;
    }

    let targetUrl: string;
    try {
      targetUrl = buildLiveSmsTargetUrl(gateway, cleanPhone, otpMessage, true);
    } catch {
      return NextResponse.json(
        { success: false, error: 'SMS গেটওয়ের কনফিগারেশন অসম্পূর্ণ।' },
        { status: 500, headers: cors }
      );
    }

    let dispatchRes: { ok: boolean; status: number; text: string; viaRelay: boolean };
    try {
      dispatchRes = await dispatchOutboundGatewayRequest(targetUrl, {
        outboundProxyUrl: gateway.outboundProxyUrl,
        outboundProxySecret: gateway.outboundProxySecret,
      });
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: 'SMS গেটওয়ে সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        },
        { status: 502, headers: cors }
      );
    }

    if (!dispatchRes.ok || isGatewayDeliveryFailureText(dispatchRes.text)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'SMS গেটওয়ে OTP পাঠাতে ব্যর্থ হয়েছে। অনুগ্রহ করে গেটওয়ের API Key, ব্যালেন্স এবং IP অনুমোদন যাচাই করুন।',
        },
        { status: 502, headers: cors }
      );
    }

    const sealed = createSealedOtpChallenge({
      role,
      targetId: matched.targetId,
      phone: cleanPhone,
      otp,
      signingSecret,
    });
    const recorded = await recordOtpChallengeInFirestore(sealed.nonce, sealed.expiresAt);
    if (!recorded) {
      return NextResponse.json(
        {
          success: false,
          error: 'সার্ভার OTP চ্যালেঞ্জ ক্লাউডে সংরক্ষণ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
        },
        { status: 503, headers: cors }
      );
    }

    const maskedPhone = maskBdPhone(cleanPhone);
    return NextResponse.json(
      {
        success: true,
        maskedPhone,
        recipientName: matched.recipientName,
        challengeToken: sealed.token,
        expiresInSec: 300,
        message:
          role === 'admin'
            ? `অ্যাডমিনের নিবন্ধিত মোবাইল নম্বরে (${maskedPhone}) SMS গেটওয়ের মাধ্যমে ৬ ডিজিটের OTP পাঠানো হয়েছে।`
            : `${matched.recipientName}-এর নিবন্ধিত মোবাইল নম্বরে (${maskedPhone}) SMS গেটওয়ের মাধ্যমে ৬ ডিজিটের OTP পাঠানো হয়েছে।`,
      },
      { status: 200, headers: cors }
    );
  }

  // ─── ACTION: verify_reset ───────────────────────────────────────────────────
  const enteredOtp = normalizeBdPhone(typeof body.otp === 'string' ? body.otp : '');
  const challengeToken = typeof body.challengeToken === 'string' ? body.challengeToken : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : '';

  if (!enteredOtp || enteredOtp.length !== 6) {
    return NextResponse.json(
      { success: false, error: 'অনুগ্রহ করে মোবাইলের SMS থেকে প্রাপ্ত ৬ ডিজিটের OTP কোড দিন।' },
      { status: 400, headers: cors }
    );
  }

  const isPrivilegedRole = role === 'admin' || role === 'staff';
  const minPassLen = isPrivilegedRole ? 6 : 4;
  if (!newPassword || newPassword.length < minPassLen) {
    return NextResponse.json(
      {
        success: false,
        error: isPrivilegedRole
          ? 'অ্যাডমিন / স্টাফ পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'
          : 'নতুন পিন / পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।',
      },
      { status: 400, headers: cors }
    );
  }

  if (isPrivilegedRole && isWeakAdminPassword(newPassword)) {
    return NextResponse.json(
      {
        success: false,
        error: 'অনুগ্রহ করে আরও শক্তিশালী পাসওয়ার্ড দিন (সহজ বা ধারাবাহিক সংখ্যা নয়)।',
      },
      { status: 400, headers: cors }
    );
  }

  const verify = verifySealedOtpChallenge({
    token: challengeToken,
    role,
    phone: cleanPhone,
    enteredOtp,
    signingSecret,
  });

  if (verify.nonce) {
    const fsGuard = await checkAndConsumeFirestoreChallenge(verify.nonce, verify.valid);
    if (!fsGuard.allowed) {
      return NextResponse.json(
        { success: false, error: fsGuard.error || 'OTP সেশন বাতিল হয়েছে।' },
        { status: 400, headers: cors }
      );
    }
  }

  if (!verify.valid || !verify.targetId) {
    return NextResponse.json(
      { success: false, error: verify.error || 'OTP যাচাই ব্যর্থ হয়েছে।' },
      { status: 400, headers: cors }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      {
        success: false,
        error: 'সার্ভারে Firebase Service Account কনফিগার না থাকায় ক্লাউড পাসওয়ার্ড আপডেট করা যায়নি।',
      },
      { status: 503, headers: cors }
    );
  }

  if (role === 'admin') {
    const updateRes = await updateFirebaseAuthPasswordAdmin(verify.targetId, newPassword);
    if (!updateRes.ok) {
      return NextResponse.json(
        {
          success: false,
          error: 'অ্যাডমিন ক্লাউড পাসওয়ার্ড আপডেট করতে সমস্যা হয়েছে। অনুগ্রহ করে পরে চেষ্টা করুন।',
        },
        { status: 502, headers: cors }
      );
    }

    return NextResponse.json(
      {
        success: true,
        loginId: updateRes.email,
        message: 'অভিনন্দন! অ্যাডমিন পাসওয়ার্ড সফলভাবে রিসেট হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।',
      },
      { status: 200, headers: cors }
    );
  }

  if (role === 'staff') {
    const secureHash = await hashPassword(newPassword);
    const patchedStaff = await patchFirestoreDocumentAdmin('staff_accounts', verify.targetId, {
      passwordHash: secureHash,
      mustChangePassword: false,
      updatedAt: new Date().toISOString(),
    });
    if (!patchedStaff) {
      return NextResponse.json(
        { success: false, error: 'স্টাফ অ্যাকাউন্টের নতুন পাসওয়ার্ড ক্লাউডে সংরক্ষণ করতে ব্যর্থ হয়েছে।' },
        { status: 502, headers: cors }
      );
    }

    return NextResponse.json(
      {
        success: true,
        accountId: verify.targetId,
        loginId: cleanPhone,
        message: 'অভিনন্দন! আপনার স্টাফ অ্যাকাউন্টের নতুন পাসওয়ার্ড সফলভাবে সেট হয়েছে। এখন লগইন করুন।',
      },
      { status: 200, headers: cors }
    );
  }

  // Teacher password/PIN PBKDF2 update directly in Cloud Firestore `teachers/{id}`
  const secureHash = await hashPassword(newPassword);
  const patched = await patchFirestoreDocumentAdmin('teachers', verify.targetId, {
    passwordHash: secureHash,
    mustChangePassword: false,
    updatedAt: new Date(),
  });
  if (!patched) {
    return NextResponse.json(
      { success: false, error: 'শিক্ষকের নতুন পিন ক্লাউডে সংরক্ষণ করতে ব্যর্থ হয়েছে।' },
      { status: 502, headers: cors }
    );
  }

  return NextResponse.json(
    {
      success: true,
      teacherId: verify.targetId,
      loginId: cleanPhone,
      message: 'অভিনন্দন! আপনার নতুন পিন / পাসওয়ার্ড সফলভাবে সেট হয়েছে। এখন লগইন করুন।',
    },
    { status: 200, headers: cors }
  );
}

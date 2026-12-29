import { NextRequest, NextResponse } from 'next/server';
import {
  buildCorsHeaders,
  verifyFirebaseTokenViaRest,
} from '@/lib/webApiSecurity';
import {
  isServiceAccountConfigured,
  patchFirestoreDocumentAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  detectServerOutboundIp,
  isSafeOutboundProxyUrl,
  loadServerSmsGatewayConfig,
  normalizeBdPhone,
  sanitizeVoicePresets,
  writeLocalSmsVault,
  type LiveSmsProvider,
  type ServerSmsGatewayConfig,
} from '@/lib/smsGatewayServer';

const ALLOWED_LIVE_PROVIDERS = new Set<LiveSmsProvider>([
  'bulksmsdhaka',
  'bulksmsbd',
  'greenweb',
  'custom_api',
]);

function maskApiKey(key: string): string {
  const clean = (key || '').trim();
  if (!clean) return '';
  if (clean.length <= 6) return '******';
  return `${clean.slice(0, 3)}****${clean.slice(-3)}`;
}

async function requireAdminBearer(req: NextRequest): Promise<{ ok: boolean; uid?: string }> {
  const verified = await verifyFirebaseTokenViaRest(req.headers.get('authorization'));
  if (!verified.valid || !verified.isAdmin) {
    return { ok: false };
  }
  return { ok: true, uid: verified.uid };
}

export async function OPTIONS(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const authCheck = await requireAdminBearer(req);
  if (!authCheck.ok) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Admin Firebase authentication required.' },
      { status: 401, headers: cors }
    );
  }

  const config = await loadServerSmsGatewayConfig();
  const checkIp = req.nextUrl.searchParams.get('checkIp') === '1';
  const ipInfo = checkIp
    ? await detectServerOutboundIp({
        outboundProxyUrl: config?.outboundProxyUrl,
        outboundProxySecret: config?.outboundProxySecret,
      })
    : null;

  const hasApiKey = Boolean(config?.apiKey);
  const relayActive = Boolean(config?.outboundProxyUrl);

  return NextResponse.json(
    {
      success: true,
      configured: Boolean(config),
      source: config?.source || null,
      provider: config?.provider || null,
      hasApiKey,
      maskedApiKey: config ? maskApiKey(config.apiKey) : '',
      senderId: config?.senderId || '',
      brandName: config?.brandName || '',
      customApiUrl: config?.customApiUrl || '',
      outboundProxyUrl: config?.outboundProxyUrl || '',
      hasOutboundProxySecret: Boolean(config?.outboundProxySecret),
      relayActive,
      adminRecoveryPhone: config?.adminRecoveryPhone || '',
      defaultAbsentVoiceCode: config?.defaultAbsentVoiceCode || '',
      voicePresets: config?.voicePresets || [],
      serviceAccountConfigured: isServiceAccountConfigured(),
      isVercel: Boolean(process.env.VERCEL),
      outboundIp: ipInfo?.ip ?? null,
      outboundIpInfo: ipInfo,
      config: config
        ? {
            provider: config.provider,
            senderId: config.senderId,
            brandName: config.brandName || '',
            customApiUrl: config.customApiUrl || '',
            outboundProxyUrl: config.outboundProxyUrl || '',
            adminRecoveryPhone: config.adminRecoveryPhone || '',
            defaultAbsentVoiceCode: config.defaultAbsentVoiceCode || '',
            voicePresets: config.voicePresets || [],
            hasApiKey,
            maskedApiKey: maskApiKey(config.apiKey),
            hasOutboundProxySecret: Boolean(config.outboundProxySecret),
          }
        : null,
    },
    { status: 200, headers: cors }
  );
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const authCheck = await requireAdminBearer(req);
  if (!authCheck.ok) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Admin Firebase authentication required.' },
      { status: 401, headers: cors }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON payload' },
      { status: 400, headers: cors }
    );
  }

  const provider = String(body.provider || '').trim() as LiveSmsProvider;
  if (!ALLOWED_LIVE_PROVIDERS.has(provider)) {
    return NextResponse.json(
      {
        success: false,
        error:
          'ডেমো মোড সার্ভার গেটওয়ে হিসেবে সংরক্ষণ করা যাবে না। অনুগ্রহ করে লাইভ SMS প্রোভাইডার নির্বাচন করুন।',
      },
      { status: 400, headers: cors }
    );
  }

  const existingConfig = await loadServerSmsGatewayConfig().catch(() => null);
  const incomingApiKey = String(body.apiKey || '').trim();
  const resolvedApiKey =
    incomingApiKey && incomingApiKey !== 'SERVER_MANAGED'
      ? incomingApiKey
      : existingConfig && existingConfig.provider === provider
        ? existingConfig.apiKey
        : '';

  const customApiUrl = String(body.customApiUrl || body.customEndpointUrl || '').trim();
  if (provider !== 'custom_api' && !resolvedApiKey) {
    return NextResponse.json(
      { success: false, error: 'SMS Gateway API Key আবশ্যক।' },
      { status: 400, headers: cors }
    );
  }
  if (provider === 'custom_api' && !customApiUrl) {
    return NextResponse.json(
      { success: false, error: 'Custom SMS API URL আবশ্যক।' },
      { status: 400, headers: cors }
    );
  }

  const outboundProxyUrl = String(body.outboundProxyUrl || '').trim();
  if (outboundProxyUrl && !isSafeOutboundProxyUrl(outboundProxyUrl)) {
    return NextResponse.json(
      {
        success: false,
        error: 'নিরাপত্তা ত্রুটি: Outbound Fixed-IP Relay URL অবশ্যই পাবলিক HTTPS হতে হবে।',
      },
      { status: 400, headers: cors }
    );
  }

  const incomingRelaySecret = String(body.outboundProxySecret || '').trim();
  const resolvedRelaySecret =
    incomingRelaySecret ||
    (outboundProxyUrl && existingConfig?.outboundProxySecret
      ? existingConfig.outboundProxySecret
      : '');

  const voicePresets =
    body.voicePresets !== undefined
      ? sanitizeVoicePresets(body.voicePresets)
      : existingConfig?.voicePresets || [];

  const defaultAbsentVoiceCode =
    body.defaultAbsentVoiceCode !== undefined
      ? String(body.defaultAbsentVoiceCode || '').trim().slice(0, 64)
      : existingConfig?.defaultAbsentVoiceCode || '';

  const normalizedConfig: ServerSmsGatewayConfig = {
    provider,
    apiKey: resolvedApiKey,
    senderId: String(body.senderId || (provider === 'bulksmsdhaka' ? '1234' : '')).trim(),
    brandName: String(body.brandName || 'Boraitoli HS').trim(),
    customApiUrl: customApiUrl || undefined,
    outboundProxyUrl: outboundProxyUrl || undefined,
    outboundProxySecret: resolvedRelaySecret || undefined,
    adminRecoveryPhone: normalizeBdPhone(String(body.adminRecoveryPhone || '')) || undefined,
    adminUid: authCheck.uid,
    defaultAbsentVoiceCode: defaultAbsentVoiceCode || undefined,
    voicePresets,
  };

  let persistedCloud = false;
  if (isServiceAccountConfigured()) {
    persistedCloud = await patchFirestoreDocumentAdmin('sms_gateway', 'config', {
      provider: normalizedConfig.provider,
      apiKey: normalizedConfig.apiKey,
      senderId: normalizedConfig.senderId,
      brandName: normalizedConfig.brandName || '',
      customApiUrl: normalizedConfig.customApiUrl || '',
      outboundProxyUrl: normalizedConfig.outboundProxyUrl || '',
      outboundProxySecret: normalizedConfig.outboundProxySecret || '',
      adminRecoveryPhone: normalizedConfig.adminRecoveryPhone || '',
      adminUid: normalizedConfig.adminUid || '',
      defaultAbsentVoiceCode: normalizedConfig.defaultAbsentVoiceCode || '',
      voicePresets: normalizedConfig.voicePresets || [],
      updatedAt: new Date(),
    });
  }

  const persistedLocalVault = writeLocalSmsVault(normalizedConfig);

  return NextResponse.json(
    {
      success: true,
      persistedCloud,
      persistedLocalVault,
      maskedApiKey: maskApiKey(normalizedConfig.apiKey),
      voicePresets: normalizedConfig.voicePresets || [],
      defaultAbsentVoiceCode: normalizedConfig.defaultAbsentVoiceCode || '',
      message: 'সার্ভার SMS ও ভয়েস গেটওয়ে কনফিগারেশন ক্লাউড ভল্টে সংরক্ষিত হয়েছে।',
    },
    { status: 200, headers: cors }
  );
}

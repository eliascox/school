import { NextRequest, NextResponse } from 'next/server';
import { authorizeSmsProxyRequest, buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  chunkVoiceNumbers,
  dispatchOutboundGatewayRequest,
  evaluateSmsGatewayDelivery,
  isBangladeshVoiceQuietHours,
  loadServerSmsGatewayConfig,
  normalizeBdPhone,
  parseLiveBalanceResponse,
  validateBdVoiceNumbers,
  type LiveSmsProvider,
  type ServerSmsGatewayConfig,
} from '@/lib/smsGatewayServer';

const ALLOWED_SMS_PROXY_HOSTS = new Set([
  'bulksmsdhaka.net',
  'www.bulksmsdhaka.net',
  'bulksmsbd.net',
  'www.bulksmsbd.net',
  'portal.bulksmsbd.com',
  'api.greenweb.com.bd',
]);

const MAX_TARGET_URL_LENGTH = 4096;
const BULK_SMS_V2_CHUNK_SIZE = 1000;

function isPrivateOrUnsafeHost(hostnameInput: string): boolean {
  const host = hostnameInput.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  if (
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:192.168.') ||
    host.startsWith('::ffff:169.254.')
  ) {
    return true;
  }

  return false;
}

function validateAndEnrichTargetUrl(
  rawUrl: string,
  serverConfig?: ServerSmsGatewayConfig | null,
): { ok: true; targetUrl: string } | { ok: false; status: number; error: string; ssrfBlocked?: boolean } {
  if (!rawUrl || rawUrl.length > MAX_TARGET_URL_LENGTH) {
    return { ok: false, status: 400, error: 'Missing or oversized target URL' };
  }

  let urlObj: URL;
  try {
    urlObj = new URL(rawUrl);
  } catch {
    return { ok: false, status: 400, error: 'Invalid URL format' };
  }

  if (urlObj.protocol !== 'https:' && urlObj.protocol !== 'http:') {
    return {
      ok: false,
      status: 400,
      error: 'Security Violation: Only HTTP/HTTPS gateway URLs are permitted.',
      ssrfBlocked: true,
    };
  }

  const hostname = urlObj.hostname.toLowerCase();
  if (isPrivateOrUnsafeHost(hostname)) {
    return {
      ok: false,
      status: 400,
      error: 'Security Violation: Private or loopback SSRF targets are strictly disallowed.',
      ssrfBlocked: true,
    };
  }

  if (!ALLOWED_SMS_PROXY_HOSTS.has(hostname)) {
    return { ok: false, status: 403, error: 'Forbidden SMS gateway hostname' };
  }

  const serverKey = serverConfig?.apiKey || '';
  if (hostname.endsWith('bulksmsbd.net')) {
    const existing = urlObj.searchParams.get('api_key');
    const resolved =
      (serverConfig?.provider === 'bulksmsbd' && serverKey) || process.env.BULKSMSBD_API_KEY || '';
    if ((!existing || existing === 'SERVER_MANAGED') && resolved) {
      urlObj.searchParams.set('api_key', resolved);
    }
  }
  if (hostname.endsWith('bulksmsdhaka.net')) {
    const existing = urlObj.searchParams.get('apikey');
    const resolved =
      (serverConfig?.provider === 'bulksmsdhaka' && serverKey) ||
      process.env.BULKSMSDHAKA_API_KEY ||
      '';
    if ((!existing || existing === 'SERVER_MANAGED') && resolved) {
      urlObj.searchParams.set('apikey', resolved);
    }
  }
  if (hostname.endsWith('greenweb.com.bd')) {
    const existing = urlObj.searchParams.get('token');
    const resolved =
      (serverConfig?.provider === 'greenweb' && serverKey) || process.env.GREENWEB_TOKEN || '';
    if ((!existing || existing === 'SERVER_MANAGED') && resolved) {
      urlObj.searchParams.set('token', resolved);
    }
  }

  return { ok: true, targetUrl: urlObj.toString() };
}

function resolveEffectiveGateway(
  body: Record<string, unknown>,
  serverConfig: ServerSmsGatewayConfig | null,
): {
  provider: LiveSmsProvider;
  apiKey: string;
  senderId: string;
  customApiUrl: string;
  relay: { outboundProxyUrl?: string; outboundProxySecret?: string };
} {
  const rawProvider = String(body.provider || serverConfig?.provider || 'bulksmsdhaka')
    .trim()
    .toLowerCase();
  const provider: LiveSmsProvider =
    rawProvider === 'bulksmsbd' || rawProvider === 'greenweb' || rawProvider === 'custom_api'
      ? rawProvider
      : 'bulksmsdhaka';

  const bodyKey = String(body.apiKey || '').trim();
  const envKey =
    provider === 'bulksmsdhaka'
      ? (process.env.BULKSMSDHAKA_API_KEY || process.env.SMS_API_KEY || '').trim()
      : provider === 'bulksmsbd'
        ? (process.env.BULKSMSBD_API_KEY || process.env.SMS_API_KEY || '').trim()
        : provider === 'greenweb'
          ? (process.env.GREENWEB_TOKEN || process.env.SMS_API_KEY || '').trim()
          : (process.env.SMS_API_KEY || '').trim();

  const serverMatchingKey =
    serverConfig && serverConfig.provider === provider ? serverConfig.apiKey : '';

  const apiKey =
    bodyKey && bodyKey !== 'SERVER_MANAGED'
      ? bodyKey
      : serverMatchingKey || envKey || serverConfig?.apiKey || '';

  const bodySender = String(body.senderId || body.callerID || '').trim();
  const senderId =
    bodySender ||
    (serverConfig?.provider === provider ? serverConfig.senderId : '') ||
    (provider === 'bulksmsdhaka' ? '1234' : '');

  const customApiUrl =
    String(body.customApiUrl || '').trim() ||
    serverConfig?.customApiUrl ||
    (process.env.SMS_CUSTOM_API_URL || '').trim();

  const relay = {
    outboundProxyUrl:
      String(body.outboundProxyUrl || '').trim() ||
      serverConfig?.outboundProxyUrl ||
      process.env.SMS_OUTBOUND_PROXY_URL,
    outboundProxySecret:
      String(body.outboundProxySecret || '').trim() ||
      serverConfig?.outboundProxySecret ||
      process.env.SMS_OUTBOUND_PROXY_SECRET,
  };

  return { provider, apiKey, senderId, customApiUrl, relay };
}

async function handleStructuredBalance(
  body: Record<string, unknown>,
  serverConfig: ServerSmsGatewayConfig | null,
  cors: Record<string, string>,
): Promise<NextResponse> {
  const gw = resolveEffectiveGateway(body, serverConfig);
  if (gw.provider !== 'custom_api' && !gw.apiKey) {
    return NextResponse.json(
      {
        success: false,
        provider: gw.provider,
        errorCode: 'MISSING_API_KEY',
        error:
          'সার্ভারে SMS গেটওয়ের API Key সংরক্ষিত নেই। অ্যাক্টিভ গেটওয়ে সেটিংসে API Key সংরক্ষণ করুন।',
      },
      { status: 400, headers: cors },
    );
  }

  if (gw.provider === 'bulksmsdhaka') {
    // Primary: BulkSMSDhaka v2 Bearer Balance API
    const v2Res = await dispatchOutboundGatewayRequest(
      'https://bulksmsdhaka.net/api/v2/balance',
      gw.relay,
      fetch,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${gw.apiKey}`,
          Accept: 'application/json',
        },
      },
    );
    const parsedV2 = parseLiveBalanceResponse('bulksmsdhaka', v2Res.text);
    if (v2Res.ok && parsedV2.ok && parsedV2.balance !== undefined) {
      return NextResponse.json(
        {
          success: true,
          provider: 'bulksmsdhaka',
          apiVersion: 'v2',
          balance: parsedV2.balance,
          currency: parsedV2.currency || 'BDT',
          viaRelay: v2Res.viaRelay,
          checkedAt: new Date().toISOString(),
        },
        { status: 200, headers: cors },
      );
    }

    // If v2 explicitly reports IP or Auth failure, surface immediately; otherwise fallback to v1 /api/getBalance
    if (
      parsedV2.errorCode === 'IP_NOT_WHITELISTED' ||
      parsedV2.errorCode === 'IP_BLOCKED' ||
      parsedV2.errorCode === 'UNAUTHORIZED_IP'
    ) {
      return NextResponse.json(
        {
          success: false,
          provider: 'bulksmsdhaka',
          viaRelay: v2Res.viaRelay,
          errorCode: parsedV2.errorCode,
          error: parsedV2.errorBn,
          raw: parsedV2.raw,
        },
        { status: 502, headers: cors },
      );
    }

    const v1Url = `https://bulksmsdhaka.net/api/getBalance?apikey=${encodeURIComponent(gw.apiKey)}`;
    const v1Res = await dispatchOutboundGatewayRequest(v1Url, gw.relay);
    const parsedV1 = parseLiveBalanceResponse('bulksmsdhaka', v1Res.text);
    if (v1Res.ok && parsedV1.ok && parsedV1.balance !== undefined) {
      return NextResponse.json(
        {
          success: true,
          provider: 'bulksmsdhaka',
          apiVersion: 'v1',
          balance: parsedV1.balance,
          currency: parsedV1.currency || 'BDT',
          viaRelay: v1Res.viaRelay,
          checkedAt: new Date().toISOString(),
        },
        { status: 200, headers: cors },
      );
    }

    return NextResponse.json(
      {
        success: false,
        provider: 'bulksmsdhaka',
        viaRelay: v1Res.viaRelay,
        errorCode: parsedV2.errorCode || parsedV1.errorCode || 'BALANCE_FAILED',
        error:
          parsedV2.errorBn ||
          parsedV1.errorBn ||
          'BulkSMSDhaka ব্যালেন্স যাচাই করা যায়নি। API Key ও IP Whitelist যাচাই করুন।',
        raw: parsedV1.raw || parsedV2.raw,
      },
      { status: 502, headers: cors },
    );
  }

  if (gw.provider === 'bulksmsbd') {
    const url = `https://bulksmsbd.net/api/getBalanceApi?api_key=${encodeURIComponent(gw.apiKey)}`;
    const res = await dispatchOutboundGatewayRequest(url, gw.relay);
    const parsed = parseLiveBalanceResponse('bulksmsbd', res.text);
    return NextResponse.json(
      parsed.ok
        ? {
            success: true,
            provider: 'bulksmsbd',
            balance: parsed.balance,
            currency: parsed.currency || 'BDT',
            viaRelay: res.viaRelay,
            checkedAt: new Date().toISOString(),
          }
        : {
            success: false,
            provider: 'bulksmsbd',
            viaRelay: res.viaRelay,
            errorCode: parsed.errorCode,
            error: parsed.errorBn,
            raw: parsed.raw,
          },
      { status: parsed.ok ? 200 : 502, headers: cors },
    );
  }

  if (gw.provider === 'greenweb') {
    const url = `https://api.greenweb.com.bd/g_api.php?token=${encodeURIComponent(gw.apiKey)}&balance`;
    const res = await dispatchOutboundGatewayRequest(url, gw.relay);
    const parsed = parseLiveBalanceResponse('greenweb', res.text);
    return NextResponse.json(
      parsed.ok
        ? {
            success: true,
            provider: 'greenweb',
            balance: parsed.balance,
            currency: parsed.currency || 'BDT',
            viaRelay: res.viaRelay,
            checkedAt: new Date().toISOString(),
          }
        : {
            success: false,
            provider: 'greenweb',
            viaRelay: res.viaRelay,
            errorCode: parsed.errorCode,
            error: parsed.errorBn,
            raw: parsed.raw,
          },
      { status: parsed.ok ? 200 : 502, headers: cors },
    );
  }

  return NextResponse.json(
    {
      success: false,
      provider: gw.provider,
      error: 'কাস্টম API-র জন্য স্বয়ংক্রিয় ব্যালেন্স এন্ডপয়েন্ট সংযুক্ত নয়।',
    },
    { status: 400, headers: cors },
  );
}

async function handleStructuredSmsDispatch(
  action: 'sms_send' | 'sms_bulk' | 'sms_dynamic' | 'sms_otp',
  body: Record<string, unknown>,
  serverConfig: ServerSmsGatewayConfig | null,
  cors: Record<string, string>,
): Promise<NextResponse> {
  const gw = resolveEffectiveGateway(body, serverConfig);
  if (gw.provider !== 'custom_api' && !gw.apiKey) {
    return NextResponse.json(
      {
        success: false,
        errorCode: 'MISSING_API_KEY',
        error: 'সার্ভারে SMS গেটওয়ের API Key সংরক্ষিত নেই। অ্যাক্টিভ গেটওয়ে সেটিংসে API Key দিন।',
      },
      { status: 400, headers: cors },
    );
  }

  // ── BULKSMSDHAKA v2 JSON POST (Bearer Authorization, NO key in URL!) ──
  if (gw.provider === 'bulksmsdhaka') {
    const senderId = gw.senderId || '1234';

    if (action === 'sms_otp') {
      const cleanNumber = normalizeBdPhone(String(body.to || body.number || ''));
      const message = String(body.message || '').trim();
      if (!/^01[3-9]\d{8}$/.test(cleanNumber) || !message) {
        return NextResponse.json(
          { success: false, error: 'বৈধ ১১ ডিজিটের মোবাইল নম্বর এবং OTP বার্তা দিন।' },
          { status: 400, headers: cors },
        );
      }
      const otpUrl = `https://bulksmsdhaka.net/api/otpsend?apikey=${encodeURIComponent(gw.apiKey)}&callerID=${encodeURIComponent(senderId)}&number=${encodeURIComponent(cleanNumber)}&message=${encodeURIComponent(message)}`;
      const res = await dispatchOutboundGatewayRequest(otpUrl, gw.relay);
      const assessed = evaluateSmsGatewayDelivery('bulksmsdhaka', res.ok, res.status, res.text);
      return NextResponse.json(
        {
          success: assessed.delivered,
          provider: 'bulksmsdhaka',
          viaRelay: res.viaRelay,
          message: assessed.userMessageBn,
          error: assessed.delivered ? undefined : assessed.userMessageBn,
          errorCode: assessed.errorCode,
          gatewayResponse: res.text.slice(0, 300),
        },
        { status: assessed.delivered ? 200 : 502, headers: cors },
      );
    }

    if (action === 'sms_send') {
      const cleanNumber = normalizeBdPhone(String(body.to || body.number || ''));
      const message = String(body.message || '').trim();
      if (!/^01[3-9]\d{8}$/.test(cleanNumber) || !message) {
        return NextResponse.json(
          { success: false, error: 'বৈধ ১১ ডিজিটের মোবাইল নম্বর এবং বার্তা আবশ্যক।' },
          { status: 400, headers: cors },
        );
      }

      const res = await dispatchOutboundGatewayRequest(
        'https://bulksmsdhaka.net/api/v2/sms/send',
        gw.relay,
        fetch,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${gw.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sender_id: senderId,
            to: cleanNumber,
            message,
          }),
        },
      );
      const assessed = evaluateSmsGatewayDelivery('bulksmsdhaka', res.ok, res.status, res.text);
      let data: Record<string, unknown> | undefined;
      try {
        const parsed = JSON.parse(res.text) as { data?: Record<string, unknown> };
        data = parsed.data;
      } catch {
        data = undefined;
      }
      return NextResponse.json(
        {
          success: assessed.delivered,
          provider: 'bulksmsdhaka',
          apiVersion: 'v2',
          viaRelay: res.viaRelay,
          data,
          message: assessed.userMessageBn,
          error: assessed.delivered ? undefined : assessed.userMessageBn,
          errorCode: assessed.errorCode,
          gatewayResponse: res.text.slice(0, 300),
        },
        { status: assessed.delivered ? 200 : 502, headers: cors },
      );
    }

    if (action === 'sms_bulk') {
      const rawTo = Array.isArray(body.to) ? body.to : String(body.to || '').split(',');
      const validated = validateBdVoiceNumbers(rawTo as string[]);
      const message = String(body.message || '').trim();
      if (validated.valid.length === 0 || !message) {
        return NextResponse.json(
          { success: false, error: 'অন্তত ১টি বৈধ বাংলাদেশি মোবাইল নম্বর এবং বার্তা আবশ্যক।' },
          { status: 400, headers: cors },
        );
      }

      let totalAccepted = 0;
      let totalCost = 0;
      const batches: Array<Record<string, unknown>> = [];
      let lastError: string | undefined;
      let lastErrorCode: string | undefined;

      for (let i = 0; i < validated.valid.length; i += BULK_SMS_V2_CHUNK_SIZE) {
        const chunk = validated.valid.slice(i, i + BULK_SMS_V2_CHUNK_SIZE);
        const res = await dispatchOutboundGatewayRequest(
          'https://bulksmsdhaka.net/api/v2/sms/bulk',
          gw.relay,
          fetch,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${gw.apiKey}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              sender_id: senderId,
              message,
              to: chunk,
            }),
            timeoutMs: 25_000,
          },
        );
        const assessed = evaluateSmsGatewayDelivery('bulksmsdhaka', res.ok, res.status, res.text);
        let parsedData: Record<string, unknown> | null = null;
        try {
          parsedData = (JSON.parse(res.text) as { data?: Record<string, unknown> }).data || null;
        } catch {
          parsedData = null;
        }
        if (assessed.delivered) {
          totalAccepted += Number(parsedData?.accepted ?? chunk.length);
          totalCost += Number(parsedData?.cost ?? 0);
        } else {
          lastError = assessed.userMessageBn;
          lastErrorCode = assessed.errorCode;
        }
        batches.push({
          count: chunk.length,
          delivered: assessed.delivered,
          batchId: parsedData?.batch_id,
          cost: parsedData?.cost,
          error: assessed.delivered ? undefined : assessed.userMessageBn,
        });
      }

      return NextResponse.json(
        {
          success: totalAccepted > 0,
          provider: 'bulksmsdhaka',
          apiVersion: 'v2',
          totalAccepted,
          totalFailed: Math.max(0, validated.valid.length - totalAccepted),
          totalCost: Math.round(totalCost * 100) / 100,
          batches,
          error: totalAccepted === 0 ? lastError : undefined,
          errorCode: totalAccepted === 0 ? lastErrorCode : undefined,
        },
        { status: totalAccepted > 0 ? 200 : 502, headers: cors },
      );
    }

    if (action === 'sms_dynamic') {
      const rawMessages = Array.isArray(body.messages) ? body.messages : [];
      const cleanMessages: Array<{ to: string; message: string }> = [];
      for (const item of rawMessages) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const to = normalizeBdPhone(String(rec.to || rec.mobile || ''));
        const message = String(rec.message || rec.text || '').trim();
        if (/^01[3-9]\d{8}$/.test(to) && message) {
          cleanMessages.push({ to, message });
        }
      }
      if (cleanMessages.length === 0) {
        return NextResponse.json(
          { success: false, error: 'পাঠানোর মতো কোনো বৈধ প্রাপক বা বার্তা পাওয়া যায়নি।' },
          { status: 400, headers: cors },
        );
      }

      let totalAccepted = 0;
      let totalCost = 0;
      const batches: Array<Record<string, unknown>> = [];
      let lastError: string | undefined;
      let lastErrorCode: string | undefined;

      for (let i = 0; i < cleanMessages.length; i += BULK_SMS_V2_CHUNK_SIZE) {
        const chunk = cleanMessages.slice(i, i + BULK_SMS_V2_CHUNK_SIZE);
        const res = await dispatchOutboundGatewayRequest(
          'https://bulksmsdhaka.net/api/v2/sms/dynamic',
          gw.relay,
          fetch,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${gw.apiKey}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              sender_id: senderId,
              messages: chunk,
            }),
            timeoutMs: 25_000,
          },
        );
        const assessed = evaluateSmsGatewayDelivery('bulksmsdhaka', res.ok, res.status, res.text);
        let parsedData: Record<string, unknown> | null = null;
        try {
          parsedData = (JSON.parse(res.text) as { data?: Record<string, unknown> }).data || null;
        } catch {
          parsedData = null;
        }
        if (assessed.delivered) {
          totalAccepted += Number(parsedData?.accepted ?? chunk.length);
          totalCost += Number(parsedData?.cost ?? 0);
        } else {
          lastError = assessed.userMessageBn;
          lastErrorCode = assessed.errorCode;
        }
        batches.push({
          count: chunk.length,
          delivered: assessed.delivered,
          batchId: parsedData?.batch_id,
          cost: parsedData?.cost,
          error: assessed.delivered ? undefined : assessed.userMessageBn,
        });
      }

      return NextResponse.json(
        {
          success: totalAccepted > 0,
          provider: 'bulksmsdhaka',
          apiVersion: 'v2',
          totalAccepted,
          totalFailed: Math.max(0, cleanMessages.length - totalAccepted),
          totalCost: Math.round(totalCost * 100) / 100,
          batches,
          error: totalAccepted === 0 ? lastError : undefined,
          errorCode: totalAccepted === 0 ? lastErrorCode : undefined,
        },
        { status: totalAccepted > 0 ? 200 : 502, headers: cors },
      );
    }
  }

  // ── OTHER PROVIDERS (BulkSMSBD, GreenWeb, Custom API) ──
  const cleanNumber = normalizeBdPhone(String(body.to || body.number || ''));
  const message = String(body.message || '').trim();
  if (!/^01[3-9]\d{8}$/.test(cleanNumber) || !message) {
    return NextResponse.json(
      { success: false, error: 'বৈধ মোবাইল নম্বর ও বার্তা আবশ্যক।' },
      { status: 400, headers: cors },
    );
  }

  let targetUrl = '';
  if (gw.provider === 'bulksmsbd') {
    const typeParam = /[\u0980-\u09FF]/.test(message) ? 'unicode' : 'text';
    targetUrl = `https://bulksmsbd.net/api/smsapi?api_key=${encodeURIComponent(gw.apiKey)}&type=${typeParam}&number=${encodeURIComponent(`88${cleanNumber}`)}&senderid=${encodeURIComponent(gw.senderId)}&message=${encodeURIComponent(message)}`;
  } else if (gw.provider === 'greenweb') {
    targetUrl = `https://api.greenweb.com.bd/api.php?token=${encodeURIComponent(gw.apiKey)}&to=${encodeURIComponent(cleanNumber)}&message=${encodeURIComponent(message)}`;
  } else if (gw.provider === 'custom_api' && gw.customApiUrl) {
    targetUrl = gw.customApiUrl
      .replace(/\{number\}/gi, encodeURIComponent(`88${cleanNumber}`))
      .replace(/\{phone\}/gi, encodeURIComponent(cleanNumber))
      .replace(/\{message\}/gi, encodeURIComponent(message))
      .replace(/\{apikey\}/gi, encodeURIComponent(gw.apiKey))
      .replace(/\{senderid\}/gi, encodeURIComponent(gw.senderId));
  } else {
    return NextResponse.json(
      { success: false, error: 'অসমর্থিত SMS প্রোভাইডার।' },
      { status: 400, headers: cors },
    );
  }

  const res = await dispatchOutboundGatewayRequest(targetUrl, gw.relay);
  const assessed = evaluateSmsGatewayDelivery(gw.provider, res.ok, res.status, res.text);
  return NextResponse.json(
    {
      success: assessed.delivered,
      provider: gw.provider,
      viaRelay: res.viaRelay,
      message: assessed.userMessageBn,
      error: assessed.delivered ? undefined : assessed.userMessageBn,
      errorCode: assessed.errorCode,
      gatewayResponse: res.text.slice(0, 300),
    },
    { status: assessed.delivered ? 200 : 502, headers: cors },
  );
}

async function handleVoiceSend(
  body: Record<string, unknown>,
  serverConfig: ServerSmsGatewayConfig | null,
  cors: Record<string, string>,
): Promise<NextResponse> {
  const gw = resolveEffectiveGateway({ ...body, provider: 'bulksmsdhaka' }, serverConfig);
  if (!gw.apiKey) {
    return NextResponse.json(
      {
        success: false,
        errorCode: 'MISSING_API_KEY',
        error:
          'BulkSMSDhaka API Key পাওয়া যায়নি। অ্যাক্টিভ গেটওয়ে সেটিংসে API Key সংরক্ষণ করুন।',
      },
      { status: 400, headers: cors },
    );
  }

  const voiceCode = String(
    body.voicecode || body.voiceCode || serverConfig?.defaultAbsentVoiceCode || '',
  ).trim();
  if (!voiceCode) {
    return NextResponse.json(
      {
        success: false,
        errorCode: 'MISSING_VOICECODE',
        error:
          'ভয়েস কোড (voicecode) দেওয়া হয়নি। BulkSMSDhaka Audio Library থেকে অনুমোদিত ভয়েস কোড সেট করুন।',
      },
      { status: 400, headers: cors },
    );
  }

  if (body.bypassQuietHoursCheck !== true && isBangladeshVoiceQuietHours()) {
    return NextResponse.json(
      {
        success: false,
        errorCode: '1021',
        error:
          'বাংলাদেশ সময় রাত ১০:০০টা থেকে সকাল ৮:০০টার মধ্যে BulkSMSDhaka ভয়েস কল পাঠানো নিষিদ্ধ (কোড 1021)। সকাল ৮:০০টার পর পুনরায় চেষ্টা করুন।',
      },
      { status: 400, headers: cors },
    );
  }

  const rawNumbers = (body.numbers ?? body.number ?? []) as string[] | string;
  const validated = validateBdVoiceNumbers(rawNumbers);
  if (validated.valid.length === 0) {
    return NextResponse.json(
      {
        success: false,
        errorCode: 'NO_VALID_NUMBERS',
        error: 'কোনো বৈধ ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর (01[3-9]XXXXXXXX) পাওয়া যায়নি।',
        invalidCount: validated.invalidCount,
      },
      { status: 400, headers: cors },
    );
  }

  const title =
    String(body.title || '').trim().slice(0, 120) ||
    `BHS Voice Alert ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;

  const chunks = chunkVoiceNumbers(validated.valid, 500);
  const campaignIds: string[] = [];
  const batches: Array<{
    batchIndex: number;
    count: number;
    delivered: boolean;
    campaignId?: string;
    error?: string;
    errorCode?: string;
    raw?: string;
  }> = [];
  let totalAccepted = 0;
  let lastError: string | undefined;
  let lastErrorCode: string | undefined;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const batchTitle = chunks.length > 1 ? `${title} (${i + 1}/${chunks.length})` : title;
    const res = await dispatchOutboundGatewayRequest(
      'https://bulksmsdhaka.net/api/v1/voice',
      gw.relay,
      fetch,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          apikey: gw.apiKey,
          voicecode: voiceCode,
          numbers: chunk,
          title: batchTitle,
        }),
        timeoutMs: 25_000,
      },
    );

    const assessed = evaluateSmsGatewayDelivery('bulksmsdhaka', res.ok, res.status, res.text);
    let campaignId: string | undefined;
    try {
      const parsed = JSON.parse(res.text) as Record<string, unknown>;
      const dataObj =
        parsed.data && typeof parsed.data === 'object'
          ? (parsed.data as Record<string, unknown>)
          : null;
      const cid = parsed.campaign_id ?? parsed.campaignId ?? dataObj?.campaign_id ?? parsed.id;
      if (cid !== undefined && cid !== null && String(cid).trim()) {
        campaignId = String(cid).trim();
        campaignIds.push(campaignId);
      }
    } catch {
      // Non-JSON upstream response
    }

    if (assessed.delivered) {
      totalAccepted += chunk.length;
    } else {
      lastError = assessed.userMessageBn;
      lastErrorCode = assessed.errorCode;
    }

    batches.push({
      batchIndex: i + 1,
      count: chunk.length,
      delivered: assessed.delivered,
      campaignId,
      error: assessed.delivered ? undefined : assessed.userMessageBn,
      errorCode: assessed.errorCode,
      raw: res.text.slice(0, 240),
    });
  }

  return NextResponse.json(
    {
      success: totalAccepted > 0,
      provider: 'bulksmsdhaka',
      voiceCode,
      title,
      batchCount: chunks.length,
      totalAccepted,
      totalFailed: Math.max(0, validated.valid.length - totalAccepted),
      duplicateCount: validated.duplicateCount,
      invalidCount: validated.invalidCount,
      campaignIds,
      batches,
      error: totalAccepted === 0 ? lastError : undefined,
      errorCode: totalAccepted === 0 ? lastErrorCode : undefined,
    },
    { status: totalAccepted > 0 ? 200 : 502, headers: cors },
  );
}

async function handleVoiceStatus(
  body: Record<string, unknown>,
  serverConfig: ServerSmsGatewayConfig | null,
  cors: Record<string, string>,
): Promise<NextResponse> {
  const gw = resolveEffectiveGateway({ ...body, provider: 'bulksmsdhaka' }, serverConfig);
  const campaignId = String(body.campaignId || body.campaign_id || '').trim();
  if (!gw.apiKey || !campaignId) {
    return NextResponse.json(
      { success: false, error: 'API Key এবং Campaign ID আবশ্যক।' },
      { status: 400, headers: cors },
    );
  }

  const url = `https://bulksmsdhaka.net/api/v1/getvoicestatus?apikey=${encodeURIComponent(gw.apiKey)}&campaign_id=${encodeURIComponent(campaignId)}`;
  const res = await dispatchOutboundGatewayRequest(url, gw.relay);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(res.text);
  } catch {
    parsed = null;
  }
  return NextResponse.json(
    {
      success: res.ok,
      campaignId,
      statusData: parsed,
      raw: res.text.slice(0, 400),
    },
    { status: res.ok ? 200 : 502, headers: cors },
  );
}

async function forwardLegacyUrlRequest(
  targetUrl: string,
  serverConfig: ServerSmsGatewayConfig | null,
  corsHeaders: Record<string, string>,
): Promise<NextResponse> {
  const validated = validateAndEnrichTargetUrl(targetUrl, serverConfig);
  if (!validated.ok) {
    return NextResponse.json(
      { success: false, error: validated.error },
      {
        status: validated.status,
        headers: {
          ...corsHeaders,
          ...(validated.ssrfBlocked ? { 'X-SSRF-Protection': 'BLOCKED' } : {}),
        },
      },
    );
  }

  try {
    const dispatchRes = await dispatchOutboundGatewayRequest(validated.targetUrl, {
      outboundProxyUrl: serverConfig?.outboundProxyUrl || process.env.SMS_OUTBOUND_PROXY_URL,
      outboundProxySecret:
        serverConfig?.outboundProxySecret || process.env.SMS_OUTBOUND_PROXY_SECRET,
    });
    return new NextResponse(dispatchRes.text, {
      status: dispatchRes.status,
      headers: {
        ...corsHeaders,
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return NextResponse.json(
      {
        success: false,
        error: isAbort ? 'SMS gateway request timed out' : 'SMS gateway proxy request failed',
      },
      { status: isAbort ? 504 : 502, headers: corsHeaders },
    );
  }
}

export async function OPTIONS(request: NextRequest) {
  const cors = buildCorsHeaders(request.headers.get('origin'));
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function GET(request: NextRequest) {
  const cors = buildCorsHeaders(request.headers.get('origin'));
  const authResult = await authorizeSmsProxyRequest({
    method: 'GET',
    configuredSecret: process.env.SMS_PROXY_SECRET || '',
    providedSecret: request.headers.get('x-sms-proxy-secret'),
    authHeader: request.headers.get('authorization'),
  });
  return NextResponse.json(
    { success: false, error: authResult.error },
    { status: authResult.status, headers: cors },
  );
}

export async function POST(request: NextRequest) {
  const cors = buildCorsHeaders(request.headers.get('origin'));
  const authResult = await authorizeSmsProxyRequest({
    method: 'POST',
    configuredSecret: process.env.SMS_PROXY_SECRET || '',
    providedSecret: request.headers.get('x-sms-proxy-secret'),
    authHeader: request.headers.get('authorization'),
  });
  if (!authResult.authorized) {
    return NextResponse.json(
      { success: false, error: authResult.error },
      { status: authResult.status, headers: cors },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON payload' },
      { status: 400, headers: cors },
    );
  }

  const serverConfig = await loadServerSmsGatewayConfig().catch(() => null);
  const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';

  try {
    if (action === 'balance') {
      return await handleStructuredBalance(body, serverConfig, cors);
    }
    if (
      action === 'sms_send' ||
      action === 'sms_bulk' ||
      action === 'sms_dynamic' ||
      action === 'sms_otp'
    ) {
      return await handleStructuredSmsDispatch(action, body, serverConfig, cors);
    }
    if (action === 'voice_send') {
      return await handleVoiceSend(body, serverConfig, cors);
    }
    if (action === 'voice_status') {
      return await handleVoiceStatus(body, serverConfig, cors);
    }

    // Legacy URL passthrough (backward-compatible)
    const rawUrl = typeof body.url === 'string' ? body.url : '';
    if (rawUrl) {
      return await forwardLegacyUrlRequest(rawUrl, serverConfig, cors);
    }

    // Legacy structured fallback (`action: 'send'` or `'otp'`)
    if (action === 'send' || action === 'otp' || body.provider) {
      return await handleStructuredSmsDispatch(
        action === 'otp' ? 'sms_otp' : 'sms_send',
        body,
        serverConfig,
        cors,
      );
    }

    return NextResponse.json(
      { success: false, error: 'Missing SMS/Voice action or target URL' },
      { status: 400, headers: cors },
    );
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return NextResponse.json(
      {
        success: false,
        error: isAbort
          ? 'গেটওয়ে সার্ভারে সংযোগ টাইমআউট হয়েছে।'
          : err instanceof Error
            ? err.message
            : 'SMS/Voice গেটওয়ে অনুরোধ ব্যর্থ হয়েছে।',
      },
      { status: isAbort ? 504 : 502, headers: cors },
    );
  }
}

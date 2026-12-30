import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
} from '@/lib/firebaseServerAdmin';
import {
  buildDynamicWebAppManifest,
  normalizeAppBrandingConfig,
  parseDataUrlImage,
  type AppBrandingIconConfig,
} from '@/lib/appBrandingIconUtils';

const BRANDING_CACHE_TTL_MS = 5 * 60_000;

let cachedBrandingSnapshot: {
  atMs: number;
  schoolName: string;
  schoolLogo: string;
  branding: AppBrandingIconConfig;
} | null = null;

export function invalidatePublicBrandingCache(): void {
  cachedBrandingSnapshot = null;
}

async function loadPublicBrandingSnapshot(): Promise<{
  schoolName: string;
  schoolLogo: string;
  branding: AppBrandingIconConfig;
}> {
  const now = Date.now();
  if (cachedBrandingSnapshot && now - cachedBrandingSnapshot.atMs < BRANDING_CACHE_TTL_MS) {
    return cachedBrandingSnapshot;
  }

  let schoolName = 'বরইতলী উচ্চ বিদ্যালয়';
  let schoolLogo = '';
  let branding = normalizeAppBrandingConfig(null);

  if (isServiceAccountConfigured()) {
    try {
      const readOpts = {
        cacheTtlMs: BRANDING_CACHE_TTL_MS,
        staleOnError: true,
      };
      const [settingsDoc, brandingDoc] = await Promise.all([
        getFirestoreDocumentAdmin('settings', 'general', readOpts).catch(() => null),
        getFirestoreDocumentAdmin('workspace_config', 'app_branding', readOpts).catch(
          () => null
        ),
      ]);

      if (settingsDoc && typeof settingsDoc === 'object') {
        const s = settingsDoc as Record<string, unknown>;
        if (typeof s.schoolName === 'string' && s.schoolName.trim()) {
          schoolName = s.schoolName.trim();
        }
        if (typeof s.schoolLogo === 'string' && s.schoolLogo.trim()) {
          schoolLogo = s.schoolLogo.trim();
        }
      }

      if (brandingDoc && typeof brandingDoc === 'object') {
        branding = normalizeAppBrandingConfig(
          brandingDoc as Partial<AppBrandingIconConfig>
        );
      }
    } catch {
      // Fall back cleanly to static defaults
    }
  }

  cachedBrandingSnapshot = {
    atMs: now,
    schoolName,
    schoolLogo,
    branding,
  };
  return cachedBrandingSnapshot;
}

function readStaticFallbackIcon(size: number, purpose: string): Uint8Array {
  const candidates =
    purpose === 'maskable'
      ? ['icons/icon-maskable-512x512.png', 'icons/icon-512x512.png', 'logo.png']
      : size >= 512
        ? ['icons/icon-512x512.png', 'logo.png']
        : ['icons/icon-192x192.png', 'logo.png'];

  for (const rel of candidates) {
    try {
      const fullPath = path.join(process.cwd(), 'public', rel);
      if (fs.existsSync(fullPath)) {
        const buf = fs.readFileSync(fullPath);
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      }
    } catch {}
  }

  // 1x1 transparent PNG emergency fallback
  const fallback = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
  );
  return new Uint8Array(fallback.buffer, fallback.byteOffset, fallback.byteLength);
}

export async function handleOptions(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req.headers.get('origin')),
  });
}

/**
 * GET /api/public/manifest
 * Dynamically serves PWA Web App Manifest using the school's real name & logo app icons.
 */
export async function handleGetManifest(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const snap = await loadPublicBrandingSnapshot();

  const hasCustomIcon =
    snap.branding.useLogoAsAppIcon &&
    Boolean(
      snap.branding.icon192Png ||
        snap.branding.icon512Png ||
        snap.schoolLogo
    );

  const manifest = buildDynamicWebAppManifest({
    schoolName: snap.schoolName,
    appShortName: snap.branding.appShortName,
    useCustomIcon: hasCustomIcon,
    versionTag: snap.branding.updatedAt || undefined,
  });

  return new NextResponse(JSON.stringify(manifest), {
    status: 200,
    headers: {
      ...cors,
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, max-age=120, stale-while-revalidate=86400',
    },
  });
}

/**
 * GET /api/public/app-icon?size=64|180|192|512&purpose=any|maskable
 * Dynamically serves the School Logo as Browser Favicon, Apple Touch Icon, and PWA App Icon.
 */
export async function handleGetAppIcon(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const url = new URL(req.url);
  const size = Number(url.searchParams.get('size') || 192);
  const purpose = (url.searchParams.get('purpose') || 'any').toLowerCase();

  const snap = await loadPublicBrandingSnapshot();
  const isFaviconSize = size <= 64;
  const enabled = isFaviconSize
    ? snap.branding.useLogoAsFavicon
    : snap.branding.useLogoAsAppIcon;

  let candidateSrc = '';
  if (enabled) {
    if (purpose === 'maskable' && snap.branding.maskable512Png) {
      candidateSrc = snap.branding.maskable512Png;
    } else if (size <= 64 && snap.branding.favicon64Png) {
      candidateSrc = snap.branding.favicon64Png;
    } else if (size === 180 && snap.branding.apple180Png) {
      candidateSrc = snap.branding.apple180Png;
    } else if (size >= 512 && snap.branding.icon512Png) {
      candidateSrc = snap.branding.icon512Png;
    } else if (snap.branding.icon192Png) {
      candidateSrc = snap.branding.icon192Png;
    } else if (snap.schoolLogo) {
      candidateSrc = snap.schoolLogo;
    }
  }

  // 1. Data URL image (base64 PNG/JPEG/WebP/SVG)
  if (candidateSrc.startsWith('data:image/')) {
    const parsed = parseDataUrlImage(candidateSrc);
    if (parsed) {
      return new NextResponse(Buffer.from(parsed.buffer), {
        status: 200,
        headers: {
          ...cors,
          'Content-Type': parsed.mimeType,
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=120, stale-while-revalidate=86400',
        },
      });
    }
  }

  // 2. Remote HTTPS URL (e.g. Supabase Storage public asset)
  if (/^https?:\/\//i.test(candidateSrc)) {
    try {
      const upstream = await fetch(candidateSrc);
      if (upstream.ok) {
        const ct = upstream.headers.get('content-type') || 'image/png';
        if (ct.startsWith('image/')) {
          const arr = await upstream.arrayBuffer();
          return new NextResponse(arr, {
            status: 200,
            headers: {
              ...cors,
              'Content-Type': ct,
              'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
            },
          });
        }
      }
    } catch {}
  }

  // 3. Static local path (e.g. '/logo.png') or default fallback
  const fallbackBytes = readStaticFallbackIcon(size, purpose);
  return new NextResponse(Buffer.from(fallbackBytes), {
    status: 200,
    headers: {
      ...cors,
      'Content-Type': 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=120, stale-while-revalidate=86400',
    },
  });
}

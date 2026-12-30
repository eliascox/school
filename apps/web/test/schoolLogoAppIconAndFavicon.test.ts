import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';

const store: Record<string, string> = {};
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
    },
    get length() {
      return Object.keys(store).length;
    },
    key: (i: number) => Object.keys(store)[i] ?? null,
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'window', {
  value: { dispatchEvent: () => true },
  configurable: true,
});

import {
  buildDynamicWebAppManifest,
  computeLogoFingerprint,
  getAppBrandingConfig,
  parseDataUrlImage,
  saveAppBrandingConfig,
  wrapPngBytesAsIco,
} from '../src/lib/appBrandingIconUtils';
import * as publicEndpointRoute from '../src/app/api/public/[endpoint]/route';

// Minimal valid 1x1 transparent PNG base64
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_BASE64}`;

describe('School Logo as App Icon & Favicon (Utilities, .ICO Builder & Public Endpoints)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('parses valid image data URLs safely and rejects non-image or malformed payloads', () => {
    const parsed = parseDataUrlImage(TINY_PNG_DATA_URL);
    expect(parsed).not.toBeNull();
    expect(parsed?.mimeType).toBe('image/png');
    // PNG magic header: 89 50 4E 47
    expect(parsed?.buffer[0]).toBe(0x89);
    expect(parsed?.buffer[1]).toBe(0x50);
    expect(parsed?.buffer[2]).toBe(0x4e);
    expect(parsed?.buffer[3]).toBe(0x47);

    expect(parseDataUrlImage('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
    expect(parseDataUrlImage('javascript:alert(1)')).toBeNull();
    expect(parseDataUrlImage('')).toBeNull();
  });

  it('wraps PNG bytes into a valid Windows & Browser .ICO binary file', () => {
    const parsed = parseDataUrlImage(TINY_PNG_DATA_URL)!;
    const ico = wrapPngBytesAsIco(parsed.buffer, 64, 64);

    // ICONDIR header (6 bytes): Reserved=0, Type=1 (ICO), Count=1
    expect(ico[0]).toBe(0);
    expect(ico[1]).toBe(0);
    expect(ico[2]).toBe(1);
    expect(ico[3]).toBe(0);
    expect(ico[4]).toBe(1);
    expect(ico[5]).toBe(0);

    // ICONDIRENTRY (16 bytes): width=64, height=64, offset=22
    expect(ico[6]).toBe(64);
    expect(ico[7]).toBe(64);
    const offset = ico[18] | (ico[19] << 8) | (ico[20] << 16) | (ico[21] << 24);
    expect(offset).toBe(22);
    expect(ico.length).toBe(22 + parsed.buffer.length);
    // Embedded PNG starts at byte 22
    expect(ico[22]).toBe(0x89);
    expect(ico[23]).toBe(0x50);
  });

  it('persists app branding icon config and generates dynamic PWA manifest pointing to /api/public/app-icon', () => {
    const saved = saveAppBrandingConfig({
      ...getAppBrandingConfig(),
      useLogoAsFavicon: true,
      useLogoAsAppIcon: true,
      backgroundStyle: 'white',
      shape: 'rounded',
      paddingPct: 12,
      appShortName: 'বরইতলী অ্যাপ',
      sourceLogoHash: computeLogoFingerprint(TINY_PNG_DATA_URL),
    });

    expect(getAppBrandingConfig().appShortName).toBe('বরইতলী অ্যাপ');
    expect(saved.paddingPct).toBe(12);

    const manifest = buildDynamicWebAppManifest({
      schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
      appShortName: saved.appShortName,
      useCustomIcon: true,
      versionTag: '12345',
    });

    expect(manifest.id).toBe('/mobile-app/');
    expect(manifest.start_url).toBe('/mobile-app/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.short_name).toBe('বরইতলী অ্যাপ');
    expect(manifest.name).toContain('বরইতলী উচ্চ বিদ্যালয়');
    expect(
      manifest.icons.some(
        (i) =>
          i.src.startsWith('/api/public/app-icon?size=192') && i.purpose === 'any'
      )
    ).toBe(true);
    expect(
      manifest.icons.some(
        (i) =>
          i.src.startsWith('/api/public/app-icon?size=512') &&
          i.purpose === 'maskable'
      )
    ).toBe(true);
  });

  it('serves GET /api/public/manifest and GET /api/public/app-icon through existing [endpoint] catch-all route', async () => {
    const manifestReq = new NextRequest('http://localhost:3000/api/public/manifest');
    const manifestRes = await publicEndpointRoute.GET(manifestReq, {
      params: Promise.resolve({ endpoint: 'manifest' }),
    });
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers.get('content-type')).toContain('manifest+json');
    const manifestJson = await manifestRes.json();
    expect(manifestJson.start_url).toBe('/mobile-app/');
    expect(Array.isArray(manifestJson.icons)).toBe(true);

    const iconReq = new NextRequest('http://localhost:3000/api/public/app-icon?size=192');
    const iconRes = await publicEndpointRoute.GET(iconReq, {
      params: Promise.resolve({ endpoint: 'app-icon' }),
    });
    expect(iconRes.status).toBe(200);
    expect(iconRes.headers.get('content-type')).toMatch(/^image\//);
    const buf = new Uint8Array(await iconRes.arrayBuffer());
    expect(buf.byteLength).toBeGreaterThan(20);
  });
});

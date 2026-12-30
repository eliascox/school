export type IconBackgroundStyle =
  | 'white'
  | 'school_green'
  | 'dark_navy'
  | 'transparent';

export type IconShapeStyle = 'rounded' | 'circle' | 'square';

export interface AppBrandingIconConfig {
  useLogoAsFavicon: boolean;
  useLogoAsAppIcon: boolean;
  backgroundStyle: IconBackgroundStyle;
  shape: IconShapeStyle;
  paddingPct: number;
  appShortName: string;
  favicon64Png?: string;
  apple180Png?: string;
  icon192Png?: string;
  icon512Png?: string;
  maskable512Png?: string;
  sourceLogoHash?: string;
  updatedAt: number;
}

export const APP_BRANDING_STORAGE_KEY = 'sms_app_branding_config_v1';
export const APP_BRANDING_UPDATED_EVENT = 'sms_app_branding_updated';

export const DEFAULT_APP_BRANDING_CONFIG: AppBrandingIconConfig = {
  useLogoAsFavicon: true,
  useLogoAsAppIcon: true,
  backgroundStyle: 'white',
  shape: 'rounded',
  paddingPct: 10,
  appShortName: 'BHS APP',
  updatedAt: 0,
};

export const ICON_BACKGROUND_COLOR_MAP: Record<IconBackgroundStyle, string> = {
  white: '#FFFFFF',
  school_green: '#0B5D3B',
  dark_navy: '#0F172A',
  transparent: 'transparent',
};

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

export function computeLogoFingerprint(
  logoSrc: string,
  cfg?: Partial<
    Pick<AppBrandingIconConfig, 'backgroundStyle' | 'shape' | 'paddingPct'>
  >
): string {
  const clean = (logoSrc || '').trim();
  if (!clean) return '';
  const stylePart = cfg
    ? `|${cfg.backgroundStyle || 'white'}|${cfg.shape || 'rounded'}|${cfg.paddingPct ?? 10}`
    : '';
  const combined = `${clean.length}:${clean.slice(0, 64)}:${clean.slice(-64)}${stylePart}`;
  let h = 2166136261;
  for (let i = 0; i < combined.length; i++) {
    h ^= combined.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

/**
 * Safely decodes a `data:image/...;base64,...` string into its MIME type and binary bytes.
 * Rejects non-image MIME types and malformed payloads.
 */
export function parseDataUrlImage(
  dataUrl?: string | null
): { mimeType: string; buffer: Uint8Array } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const match = /^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(trimmed);
  if (!match) return null;

  const mimeType = match[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) return null;

  const base64Clean = match[2].replace(/\s+/g, '');
  if (!base64Clean) return null;

  try {
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(base64Clean, 'base64');
      if (buf.byteLength === 0) return null;
      return {
        mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
        buffer: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      };
    }
    if (typeof atob === 'function') {
      const binStr = atob(base64Clean);
      if (!binStr.length) return null;
      const out = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        out[i] = binStr.charCodeAt(i);
      }
      return {
        mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
        buffer: out,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Wraps PNG binary bytes into a standard Windows & Web `.ico` container (PNG-in-ICO format).
 * Supported natively by Chrome, Edge, Firefox, Safari, and Windows Desktop `.exe` icons.
 */
export function wrapPngBytesAsIco(
  pngBytes: Uint8Array,
  width: number = 64,
  height: number = 64
): Uint8Array {
  const headerSize = 6 + 16; // ICONDIR (6) + 1 ICONDIRENTRY (16) = 22 bytes
  const out = new Uint8Array(headerSize + pngBytes.byteLength);
  const view = new DataView(out.buffer);

  // ICONDIR
  view.setUint16(0, 0, true); // Reserved = 0
  view.setUint16(2, 1, true); // Type = 1 (ICO)
  view.setUint16(4, 1, true); // Count = 1 image

  // ICONDIRENTRY
  out[6] = width >= 256 ? 0 : Math.max(1, width);
  out[7] = height >= 256 ? 0 : Math.max(1, height);
  out[8] = 0; // Color palette count (0 = truecolor)
  out[9] = 0; // Reserved
  view.setUint16(10, 1, true); // Color planes = 1
  view.setUint16(12, 32, true); // Bits per pixel = 32 (RGBA)
  view.setUint32(14, pngBytes.byteLength, true); // Image size in bytes
  view.setUint32(18, headerSize, true); // Offset of PNG data (22)

  out.set(pngBytes, headerSize);
  return out;
}

export function normalizeAppBrandingConfig(
  raw?: Partial<AppBrandingIconConfig> | null
): AppBrandingIconConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_APP_BRANDING_CONFIG };
  }
  const bg: IconBackgroundStyle =
    raw.backgroundStyle === 'school_green' ||
    raw.backgroundStyle === 'dark_navy' ||
    raw.backgroundStyle === 'transparent'
      ? raw.backgroundStyle
      : 'white';
  const shape: IconShapeStyle =
    raw.shape === 'circle' || raw.shape === 'square' ? raw.shape : 'rounded';
  const paddingPct = Math.max(0, Math.min(28, Number(raw.paddingPct ?? 10)));

  return {
    useLogoAsFavicon: raw.useLogoAsFavicon !== false,
    useLogoAsAppIcon: raw.useLogoAsAppIcon !== false,
    backgroundStyle: bg,
    shape,
    paddingPct: Number.isNaN(paddingPct) ? 10 : paddingPct,
    appShortName: (raw.appShortName || '').trim() || 'BHS APP',
    favicon64Png: typeof raw.favicon64Png === 'string' ? raw.favicon64Png : undefined,
    apple180Png: typeof raw.apple180Png === 'string' ? raw.apple180Png : undefined,
    icon192Png: typeof raw.icon192Png === 'string' ? raw.icon192Png : undefined,
    icon512Png: typeof raw.icon512Png === 'string' ? raw.icon512Png : undefined,
    maskable512Png:
      typeof raw.maskable512Png === 'string' ? raw.maskable512Png : undefined,
    sourceLogoHash:
      typeof raw.sourceLogoHash === 'string' ? raw.sourceLogoHash : undefined,
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

export function getAppBrandingConfig(): AppBrandingIconConfig {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_APP_BRANDING_CONFIG };
  }
  try {
    const raw = localStorage.getItem(APP_BRANDING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_BRANDING_CONFIG };
    return normalizeAppBrandingConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APP_BRANDING_CONFIG };
  }
}

export function saveAppBrandingConfig(
  next: Partial<AppBrandingIconConfig>,
  options?: { syncCloud?: boolean }
): AppBrandingIconConfig {
  const current = getAppBrandingConfig();
  const merged = normalizeAppBrandingConfig({
    ...current,
    ...next,
    updatedAt: Date.now(),
  });

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(APP_BRANDING_STORAGE_KEY, JSON.stringify(merged));
    } catch {}
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(APP_BRANDING_UPDATED_EVENT));
    if (options?.syncCloud !== false) {
      import('@/services/firebaseSyncService')
        .then(({ firebaseSyncService }) => {
          if (typeof (firebaseSyncService as any).syncAppBrandingToCloud === 'function') {
            void (firebaseSyncService as any).syncAppBrandingToCloud().catch(() => {});
          }
        })
        .catch(() => {});
    }
  }

  return merged;
}

export function buildDynamicWebAppManifest(params: {
  schoolName?: string;
  appShortName?: string;
  useCustomIcon?: boolean;
  versionTag?: string | number;
}) {
  const cleanSchool = (params.schoolName || '').trim() || 'বরইতলী উচ্চ বিদ্যালয়';
  const shortName = (params.appShortName || '').trim() || 'BHS APP';
  const vQuery = params.versionTag ? `&v=${encodeURIComponent(String(params.versionTag))}` : '';

  const icon192 = params.useCustomIcon
    ? `/api/public/app-icon?size=192${vQuery}`
    : '/icons/icon-192x192.png';
  const icon512 = params.useCustomIcon
    ? `/api/public/app-icon?size=512${vQuery}`
    : '/icons/icon-512x512.png';
  const iconMaskable = params.useCustomIcon
    ? `/api/public/app-icon?size=512&purpose=maskable${vQuery}`
    : '/icons/icon-maskable-512x512.png';

  return {
    id: '/mobile-app/',
    name: `${shortName} - ${cleanSchool}`,
    short_name: shortName,
    description: `${cleanSchool} — শিক্ষকদের দ্রুত নম্বর এন্ট্রি, দৈনিক হাজিরা, অনুপস্থিত শিক্ষার্থী কল, ছুটির আবেদন ও অভিভাবক পোর্টাল`,
    start_url: '/mobile-app/',
    scope: '/',
    display: 'standalone',
    background_color: '#064E3B',
    theme_color: '#0B5D3B',
    orientation: 'portrait-primary',
    lang: 'bn',
    dir: 'ltr',
    icons: [
      {
        src: icon192,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: icon512,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: iconMaskable,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: 'শিক্ষক মোবাইল অ্যাপ',
        short_name: 'রোল কল',
        description: 'দ্রুত রোল কল, নম্বর এন্ট্রি, অনুপস্থিত কল ও ছুটির আবেদন',
        url: '/mobile-app/',
        icons: [{ src: icon192, sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'অভিভাবক ও শিক্ষার্থী পোর্টাল',
        short_name: 'অভিভাবক',
        description: 'উপস্থিতি, ফলাফল, ফি ও নোটিশ দেখুন',
        url: '/student/',
        icons: [{ src: icon192, sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'অনলাইন ফলাফল',
        short_name: 'ফলাফল',
        description: 'পরীক্ষার মার্কশিট ও গ্রেডশিট',
        url: '/result/',
        icons: [{ src: icon192, sizes: '192x192', type: 'image/png' }],
      },
    ],
    categories: ['education', 'productivity'],
  };
}

/**
 * Browser-side HTML5 Canvas generator: transforms any uploaded School Logo
 * into centered, aspect-ratio-preserved, crisp square PNG data URLs for:
 * - Browser Favicon (`64x64`)
 * - Apple Touch Icon (`180x180`)
 * - PWA App Icon (`192x192` & `512x512`)
 * - Android Adaptive Maskable App Icon (`512x512` with guaranteed safe-zone padding)
 */
export async function renderLogoToSquareIconDataUrls(
  logoSrc: string,
  config: Partial<AppBrandingIconConfig>
): Promise<{
  favicon64Png: string;
  apple180Png: string;
  icon192Png: string;
  icon512Png: string;
  maskable512Png: string;
}> {
  if (typeof document === 'undefined' || !logoSrc) {
    throw new Error('লোগো প্রসেস করার জন্য ব্রাউজার ক্যানভাস ও লোগো প্রয়োজন।');
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('স্কুল লোগো ইমেজ লোড করা যায়নি।'));
    el.src = logoSrc;
  });

  const bgStyle: IconBackgroundStyle = config.backgroundStyle || 'white';
  const shape: IconShapeStyle = config.shape || 'rounded';
  const userPadPct = Math.max(0, Math.min(28, Number(config.paddingPct ?? 10)));

  const drawSingleSize = (
    size: number,
    options?: { forceFullSquareBg?: boolean; minPadPct?: number; qualityScale?: number }
  ): string => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return logoSrc;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const bgHex =
      options?.forceFullSquareBg && bgStyle === 'transparent'
        ? '#FFFFFF'
        : ICON_BACKGROUND_COLOR_MAP[bgStyle];

    ctx.save();
    if (!options?.forceFullSquareBg) {
      if (shape === 'circle') {
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
      } else if (shape === 'rounded') {
        const r = Math.round(size * 0.22);
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.lineTo(size - r, 0);
        ctx.quadraticCurveTo(size, 0, size, r);
        ctx.lineTo(size, size - r);
        ctx.quadraticCurveTo(size, size, size - r, size);
        ctx.lineTo(r, size);
        ctx.quadraticCurveTo(0, size, 0, size - r);
        ctx.lineTo(0, r);
        ctx.quadraticCurveTo(0, 0, r, 0);
        ctx.closePath();
        ctx.clip();
      }
    }

    if (bgHex !== 'transparent') {
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, size, size);
    }

    const effectivePadPct = Math.max(userPadPct, options?.minPadPct ?? 0);
    const padPx = (size * effectivePadPct) / 100;
    const avail = Math.max(8, size - padPx * 2);

    const natW = img.naturalWidth || img.width || size;
    const natH = img.naturalHeight || img.height || size;
    const scale = Math.min(avail / natW, avail / natH);
    const drawW = natW * scale;
    const drawH = natH * scale;
    const dx = (size - drawW) / 2;
    const dy = (size - drawH) / 2;

    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();

    return canvas.toDataURL('image/png');
  };

  return {
    favicon64Png: drawSingleSize(64),
    apple180Png: drawSingleSize(180, { forceFullSquareBg: true, minPadPct: 8 }),
    icon192Png: drawSingleSize(192),
    icon512Png: drawSingleSize(512),
    // Android Maskable Adaptive Icons require full-bleed background + ~18% safe-zone inset
    maskable512Png: drawSingleSize(512, { forceFullSquareBg: true, minPadPct: 18 }),
  };
}

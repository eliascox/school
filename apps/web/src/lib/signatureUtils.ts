/**
 * Teacher signature helpers.
 *
 * - Uploaded scans/photos: near-white paper background is turned transparent,
 *   the ink is trimmed to its bounding box and exported as a compact PNG.
 * - Hand-drawn (canvas pad) signatures: trimmed and exported the same way.
 *
 * Output is always a `data:image/png;base64,...` string small enough for
 * localStorage + Firestore (`signatureUrl`, rules cap 200,000 chars).
 */

export const SIGNATURE_MAX_WIDTH = 480;
export const SIGNATURE_MAX_HEIGHT = 160;
export const SIGNATURE_MAX_DATA_URL_LENGTH = 180_000;

/** Pixels lighter than this (0-255 luminance) are treated as paper background. */
export const SIGNATURE_BG_LUMINANCE = 215;
/** Pixels darker than this keep full opacity; between this and BG they fade smoothly. */
export const SIGNATURE_INK_LUMINANCE = 150;

export interface OpaqueBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Alpha (0-255) for a pixel so that paper becomes transparent and ink stays solid. */
export function computeSignatureAlpha(r: number, g: number, b: number, a = 255): number {
  if (a === 0) return 0;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum >= SIGNATURE_BG_LUMINANCE) return 0;
  if (lum <= SIGNATURE_INK_LUMINANCE) return a;
  const ratio = (SIGNATURE_BG_LUMINANCE - lum) / (SIGNATURE_BG_LUMINANCE - SIGNATURE_INK_LUMINANCE);
  return Math.round(a * ratio);
}

/**
 * Makes the background of RGBA pixel data transparent in place
 * (keeps original ink colour so blue/black pen signatures look natural).
 */
export function knockOutSignatureBackground(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    data[i + 3] = computeSignatureAlpha(data[i], data[i + 1], data[i + 2], data[i + 3]);
  }
}

/**
 * Bounding box of all pixels whose alpha exceeds `alphaThreshold`, expanded by `padding`
 * and clamped to the image. Returns null when the image is blank.
 */
export function findOpaqueBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 16,
  padding = 6,
): OpaqueBounds | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0 || maxY < 0) return null;
  const x = Math.max(0, minX - padding);
  const y = Math.max(0, minY - padding);
  const right = Math.min(width - 1, maxX + padding);
  const bottom = Math.min(height - 1, maxY + padding);
  return { x, y, width: right - x + 1, height: bottom - y + 1 };
}

/** Scale (<= 1) that fits `w x h` inside the max signature box. */
export function fitSignatureScale(
  w: number,
  h: number,
  maxW = SIGNATURE_MAX_WIDTH,
  maxH = SIGNATURE_MAX_HEIGHT,
): number {
  if (w <= 0 || h <= 0) return 1;
  return Math.min(1, maxW / w, maxH / h);
}

export function isSignatureDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(value);
}

// ─── Browser-only helpers ──────────────────────────────────────────────

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('ছবিটি পড়া যায়নি'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইলটি পড়া যায়নি'));
    reader.readAsDataURL(file);
  });
}

/** Crops the opaque area of a canvas, fits it into the signature box and exports PNG. */
export function exportTrimmedSignature(source: HTMLCanvasElement): string {
  const ctx = source.getContext('2d');
  if (!ctx) return '';
  const { width, height } = source;
  const imageData = ctx.getImageData(0, 0, width, height);
  const bounds = findOpaqueBounds(imageData.data, width, height);
  if (!bounds) return '';

  let scale = fitSignatureScale(bounds.width, bounds.height);
  for (let attempt = 0; attempt < 5; attempt++) {
    const outW = Math.max(1, Math.round(bounds.width * scale));
    const outH = Math.max(1, Math.round(bounds.height * scale));
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const outCtx = out.getContext('2d');
    if (!outCtx) return '';
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(source, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, outW, outH);
    const dataUrl = out.toDataURL('image/png');
    if (dataUrl.length <= SIGNATURE_MAX_DATA_URL_LENGTH) return dataUrl;
    scale *= 0.75;
  }
  return '';
}

/**
 * Converts an uploaded signature scan/photo into a trimmed transparent PNG.
 * Throws a Bengali error message when the image is blank or unreadable.
 */
export async function processSignatureFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('শুধু ছবি ফাইল (PNG/JPG) আপলোড করুন');
  }
  const src = await readFileAsDataUrl(file);
  const img = await loadImage(src);
  // Work on a moderately sized copy for speed, then trim + fit
  const workScale = Math.min(1, 1400 / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * workScale));
  const h = Math.max(1, Math.round(img.height * workScale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('ব্রাউজারে ছবি প্রসেস করা যায়নি');
  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  knockOutSignatureBackground(imageData.data);
  ctx.putImageData(imageData, 0, 0);
  const result = exportTrimmedSignature(canvas);
  if (!result) {
    throw new Error('ছবিতে কোনো স্বাক্ষর পাওয়া যায়নি — সাদা কাগজে গাঢ় কালিতে করা স্বাক্ষরের ছবি দিন');
  }
  return result;
}

import { describe, it, expect } from 'vitest';
import {
  computeSignatureAlpha,
  findOpaqueBounds,
  fitSignatureScale,
  isSignatureDataUrl,
  knockOutSignatureBackground,
  SIGNATURE_MAX_HEIGHT,
  SIGNATURE_MAX_WIDTH,
} from '@/lib/signatureUtils';

describe('Teacher Signature Processing Helpers', () => {
  it('turns white/near-white paper transparent while keeping dark ink opaque', () => {
    expect(computeSignatureAlpha(255, 255, 255)).toBe(0);
    expect(computeSignatureAlpha(235, 235, 230)).toBe(0);
    expect(computeSignatureAlpha(15, 42, 92)).toBe(255);
    expect(computeSignatureAlpha(0, 0, 0)).toBe(255);
    expect(computeSignatureAlpha(0, 0, 0, 0)).toBe(0);

    const pixels = new Uint8ClampedArray([
      250, 250, 250, 255, // paper -> alpha 0
      20, 40, 100, 255,   // dark blue ink -> alpha 255
    ]);
    knockOutSignatureBackground(pixels);
    expect(pixels[3]).toBe(0);
    expect(pixels[7]).toBe(255);
  });

  it('finds tight opaque bounding box with padding and returns null for blank images', () => {
    const blank = new Uint8ClampedArray(10 * 10 * 4);
    expect(findOpaqueBounds(blank, 10, 10)).toBeNull();

    const img = new Uint8ClampedArray(40 * 40 * 4);
    // Ink dot at (15, 20) and (25, 25)
    img[(20 * 40 + 15) * 4 + 3] = 255;
    img[(25 * 40 + 25) * 4 + 3] = 255;
    expect(findOpaqueBounds(img, 40, 40, 16, 4)).toEqual({
      x: 11,
      y: 16,
      width: 19,
      height: 14,
    });
  });

  it('scales oversized signatures cleanly inside max dimensions without upscaling tiny ones', () => {
    expect(fitSignatureScale(240, 80)).toBe(1);
    const scale = fitSignatureScale(960, 640);
    expect(Math.round(960 * scale)).toBeLessThanOrEqual(SIGNATURE_MAX_WIDTH);
    expect(Math.round(640 * scale)).toBeLessThanOrEqual(SIGNATURE_MAX_HEIGHT);
  });

  it('validates supported signature data URLs', () => {
    expect(isSignatureDataUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isSignatureDataUrl('data:image/jpeg;base64,/9j/4AAQ')).toBe(true);
    expect(isSignatureDataUrl('https://example.com/sig.png')).toBe(false);
    expect(isSignatureDataUrl('')).toBe(false);
  });
});

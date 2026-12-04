/**
 * Optional Deterministic QR Identity Cross-Check Utilities for Personalized Batch OMR Sheets
 *
 * Uses the project's pre-installed `qrcode` (synchronous matrix creation for exact-mm vector SVG)
 * and `jsqr` (explicit `{ inversionAttempts: 'dontInvert' }` per Context7 /cozmo/jsqr docs
 * to avoid ~50% inverted-pass overhead and module-level default mutation).
 *
 * Format: SMR1|<grade>|<groupCode>|<subjectCode>|<roll>|<questionCount>
 * Example: SMR1|9th|science|136|027|25
 */

import QRCode from 'qrcode';
import jsQR from 'jsqr';
import type { RgbaImageBuffer } from './omrVisionEngine';
import { toAsciiDigits } from './omrTemplates';

export type OmrQrGrade = '6th' | '7th' | '8th' | '9th' | '10th';
export type OmrQrGroupBn = 'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা';

export interface OmrSheetQrIdentity {
  grade: OmrQrGrade;
  group: OmrQrGroupBn;
  subjectCode: string;
  roll: string;
  questionCount: number;
}

const VALID_GRADES = new Set<string>(['6th', '7th', '8th', '9th', '10th']);

function groupToQrCode(groupRaw?: string): 'general' | 'science' | 'humanities' | 'commerce' {
  const g = String(groupRaw || '').toLowerCase();
  if (g.includes('বিজ্ঞান') || g.includes('science')) return 'science';
  if (g.includes('মানবিক') || g.includes('humanities')) return 'humanities';
  if (g.includes('ব্যবসা') || g.includes('commerce') || g.includes('business')) return 'commerce';
  return 'general';
}

function qrCodeToGroupBn(code: string): OmrQrGroupBn {
  if (code === 'science') return 'বিজ্ঞান';
  if (code === 'humanities') return 'মানবিক';
  if (code === 'commerce') return 'ব্যবসায় শিক্ষা';
  return 'সাধারণ';
}

export function encodeOmrSheetQrPayload(identity: {
  grade: string;
  group?: string;
  subjectCode?: string;
  roll: string;
  questionCount: number;
}): string {
  const grade = VALID_GRADES.has(identity.grade) ? identity.grade : '9th';
  const groupCode = groupToQrCode(identity.group);
  const subDigits = toAsciiDigits(identity.subjectCode || '').replace(/\D/g, '').slice(-3);
  const subjectCode = subDigits ? subDigits.padStart(3, '0') : '000';
  const rollDigits = toAsciiDigits(identity.roll || '').replace(/\D/g, '') || '0';
  const qCount = Math.max(10, Math.min(100, Math.round(identity.questionCount || 30)));
  return `SMR1|${grade}|${groupCode}|${subjectCode}|${rollDigits}|${qCount}`;
}

export function parseOmrSheetQrPayload(raw: string | null | undefined): OmrSheetQrIdentity | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('SMR1|')) return null;
  const parts = trimmed.split('|');
  if (parts.length !== 6) return null;

  const [, gradeRaw, groupCode, subCode, roll, qStr] = parts;
  if (!VALID_GRADES.has(gradeRaw)) return null;
  const qCount = parseInt(qStr, 10);
  if (!Number.isFinite(qCount) || qCount < 10 || qCount > 100) return null;
  if (!/^\d{1,6}$/.test(roll)) return null;
  if (!/^\d{3}$/.test(subCode)) return null;

  return {
    grade: gradeRaw as OmrQrGrade,
    group: qrCodeToGroupBn(groupCode),
    subjectCode: subCode,
    roll,
    questionCount: qCount,
  };
}

/**
 * Synchronously renders a crisp exact-millimeter vector SVG QR badge with white quiet-zone.
 */
export function renderOmrQrSvgFragment(
  payload: string,
  rect: { xMm: number; yMm: number; sizeMm: number },
): string {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const moduleCount = qr.modules.size;
  const quiet = 2;
  const totalModules = moduleCount + quiet * 2;
  const cell = rect.sizeMm / totalModules;

  const pathParts: string[] = [];
  for (let r = 0; r < moduleCount; r++) {
    for (let c = 0; c < moduleCount; c++) {
      if (qr.modules.get(r, c)) {
        const px = rect.xMm + (c + quiet) * cell;
        const py = rect.yMm + (r + quiet) * cell;
        pathParts.push(`M${px.toFixed(3)},${py.toFixed(3)}h${cell.toFixed(3)}v${cell.toFixed(3)}h-${cell.toFixed(3)}z`);
      }
    }
  }

  return [
    `<g data-omr-qr="true">`,
    `<rect x="${rect.xMm.toFixed(2)}" y="${rect.yMm.toFixed(2)}" width="${rect.sizeMm.toFixed(2)}" height="${rect.sizeMm.toFixed(2)}" rx="0.8" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.22" />`,
    `<path d="${pathParts.join('')}" fill="#0f172a" />`,
    `</g>`,
  ].join('');
}

/**
 * Decodes an OMR sheet QR payload from an RGBA pixel buffer using jsQR
 * with explicit `{ inversionAttempts: 'dontInvert' }`.
 */
export function decodeOmrQrFromBuffer(buf: RgbaImageBuffer): OmrSheetQrIdentity | null {
  if (!buf.data || buf.width < 24 || buf.height < 24) return null;
  try {
    const res = jsQR(buf.data, buf.width, buf.height, { inversionAttempts: 'dontInvert' });
    if (!res?.data) return null;
    return parseOmrSheetQrPayload(res.data);
  } catch {
    return null;
  }
}

/**
 * Crops the top-right header band of a perspective-warped OMR buffer (where
 * personalized batch sheets optionally place the compact identity QR) and decodes it.
 */
export function decodeOmrHeaderQrFromWarpedBuffer(
  warped: RgbaImageBuffer,
): OmrSheetQrIdentity | null {
  const { data, width, height } = warped;
  if (width < 200 || height < 200) return null;

  const x0 = Math.max(0, Math.floor(width * 0.68));
  const y0 = 0;
  const x1 = width;
  const y1 = Math.min(height, Math.ceil(height * 0.24));
  const roiW = x1 - x0;
  const roiH = y1 - y0;
  if (roiW < 32 || roiH < 32) return null;

  const roiData = new Uint8ClampedArray(roiW * roiH * 4);
  for (let y = 0; y < roiH; y++) {
    const srcStart = ((y0 + y) * width + x0) * 4;
    roiData.set(data.subarray(srcStart, srcStart + roiW * 4), y * roiW * 4);
  }

  return decodeOmrQrFromBuffer({ data: roiData, width: roiW, height: roiH });
}

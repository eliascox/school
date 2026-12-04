import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('OMR BMad Reliability, Context7 PDF/QR, and WCAG 2.1 AA UI Standards', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('omrAudioFeedback reuses a single AudioContext across repeated scans (zero AudioContext leak)', async () => {
    const { playOmrFeedbackBeep, resetOmrAudioContextForTests } = await import(
      '@/lib/omr/omrAudioFeedback'
    );
    resetOmrAudioContextForTests();

    let ctorCalls = 0;
    const startMock = vi.fn();
    const stopMock = vi.fn();
    class MockAudioContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      constructor() {
        ctorCalls++;
      }
      resume = vi.fn(async () => {});
      createOscillator() {
        return {
          type: 'sine',
          frequency: { value: 0 },
          connect: vi.fn(),
          start: startMock,
          stop: stopMock,
        };
      }
      createGain() {
        return {
          connect: vi.fn(),
          gain: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
        };
      }
    }

    vi.stubGlobal('window', { AudioContext: MockAudioContext });
    playOmrFeedbackBeep('success');
    playOmrFeedbackBeep('warn');
    playOmrFeedbackBeep('error');
    playOmrFeedbackBeep('success');
    playOmrFeedbackBeep('success');

    expect(ctorCalls).toBe(1);
    expect(startMock).toHaveBeenCalledTimes(5);
    expect(stopMock).toHaveBeenCalledTimes(5);

    resetOmrAudioContextForTests();
    vi.unstubAllGlobals();
  });

  it('omrQrUtils encodes, parses, renders crisp SVG matrix, and decodes QR payload with jsQR dontInvert', async () => {
    const {
      encodeOmrSheetQrPayload,
      parseOmrSheetQrPayload,
      renderOmrQrSvgFragment,
      decodeOmrQrFromBuffer,
    } = await import('@/lib/omr/omrQrUtils');

    const payload = encodeOmrSheetQrPayload({
      grade: '9th',
      group: 'বিজ্ঞান',
      subjectCode: '136',
      roll: '027',
      questionCount: 25,
    });
    expect(payload).toBe('SMR1|9th|science|136|027|25');

    const parsed = parseOmrSheetQrPayload(payload);
    expect(parsed).toEqual({
      grade: '9th',
      group: 'বিজ্ঞান',
      subjectCode: '136',
      roll: '027',
      questionCount: 25,
    });
    expect(parseOmrSheetQrPayload('RANDOM_INVALID_QR')).toBeNull();

    const svgFrag = renderOmrQrSvgFragment(payload, { xMm: 150, yMm: 10, sizeMm: 14 });
    expect(svgFrag).toContain('data-omr-qr="true"');
    expect(svgFrag).toContain('<path');

    // Render QR modules onto a clean RGBA pixel buffer and verify jsQR decodes it cleanly
    const QRCode = await import('qrcode');
    const qrObj = QRCode.create(payload, { errorCorrectionLevel: 'M' });
    const size = qrObj.modules.size;
    const quiet = 4;
    const scale = 6;
    const dim = (size + quiet * 2) * scale;
    const data = new Uint8ClampedArray(dim * dim * 4);
    data.fill(255);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (qrObj.modules.get(r, c)) {
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              const px = (c + quiet) * scale + dx;
              const py = (r + quiet) * scale + dy;
              const off = (py * dim + px) * 4;
              data[off] = 0;
              data[off + 1] = 0;
              data[off + 2] = 0;
              data[off + 3] = 255;
            }
          }
        }
      }
    }

    const decoded = decodeOmrQrFromBuffer({ data, width: dim, height: dim });
    expect(decoded).toEqual(parsed);
  });

  it('omrPdfBatchLoader exposes processPdfPagesSequentially with page.cleanup() and loadingTask.destroy()', () => {
    const loaderSrc = fs.readFileSync(
      path.join(SRC_DIR, 'lib', 'omr', 'omrPdfBatchLoader.ts'),
      'utf8',
    );
    expect(loaderSrc).toContain('export async function processPdfPagesSequentially');
    expect(loaderSrc).toContain('page.cleanup()');
    expect(loaderSrc).toContain('loadingTask.destroy()');
  });

  it('enforces BMad 4-stage accessible workflow, drag-drop diagnostics, delete confirmation, and WCAG dialog across OMR UI', () => {
    const pageSrc = fs.readFileSync(
      path.join(SRC_DIR, 'app', 'dashboard', 'exam', 'omr', 'page.tsx'),
      'utf8',
    );
    expect(pageSrc).toContain('role="tablist"');
    expect(pageSrc).toContain('role="tab"');
    expect(pageSrc).toContain('aria-selected=');
    expect(pageSrc).toContain('aria-expanded=');

    const scannerSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'omr', 'OmrScannerTab.tsx'),
      'utf8',
    );
    expect(scannerSrc).toContain('processPdfPagesSequentially');
    expect(scannerSrc).toContain('playOmrFeedbackBeep');
    expect(scannerSrc).toContain('onDrop=');
    expect(scannerSrc).toContain('confirmDialog');
    expect(scannerSrc).not.toContain('new AudioCtx()');

    const resultsSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'omr', 'OmrResultsSyncTab.tsx'),
      'utf8',
    );
    expect(resultsSrc).toContain('role="tablist"');
    expect(resultsSrc).toContain('tabular-nums');
    expect(resultsSrc).toContain('confirmDialog');

    const verifySrc = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'omr', 'OmrVerifyModal.tsx'),
      'utf8',
    );
    expect(verifySrc).toContain('useAccessibleModal');
    expect(verifySrc).toContain('role="dialog"');
    expect(verifySrc).toContain('aria-modal="true"');
    expect(verifySrc).toContain('min-w-[44px] min-h-[44px]');

    const studioSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'omr', 'OmrSheetStudioTab.tsx'),
      'utf8',
    );
    expect(studioSrc).toContain('embedIdentityQr');
  });
});

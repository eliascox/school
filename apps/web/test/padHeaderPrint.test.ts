import { describe, it, expect } from 'vitest';
import {
  buildPadHeaderPrintHtml,
  resolvePadHeaderDisplayMode,
} from '../src/lib/padUtils';
import { DEFAULT_PAD_HEADER_FIELDS } from '../src/services/settingsService';

describe('padHeaderPrint utilities', () => {
  it('resolves display modes consistently for uploaded pads and digital fallback', () => {
    expect(resolvePadHeaderDisplayMode(true, 'pad_header_boxes')).toEqual({
      showHeaderBoxes: true,
      showInlineMeta: false,
    });
    expect(resolvePadHeaderDisplayMode(true, undefined)).toEqual({
      showHeaderBoxes: true,
      showInlineMeta: false,
    });
    expect(resolvePadHeaderDisplayMode(true, 'inline_below')).toEqual({
      showHeaderBoxes: false,
      showInlineMeta: true,
    });
    expect(resolvePadHeaderDisplayMode(true, 'hide_ref_date')).toEqual({
      showHeaderBoxes: false,
      showInlineMeta: false,
    });
    expect(resolvePadHeaderDisplayMode(false, 'pad_header_boxes')).toEqual({
      showHeaderBoxes: false,
      showInlineMeta: true,
    });
    expect(resolvePadHeaderDisplayMode(false, 'hide_ref_date')).toEqual({
      showHeaderBoxes: false,
      showInlineMeta: false,
    });
  });

  it('builds mm-calibrated header box HTML with Bangla date digits and stripped ref prefix', () => {
    const html = buildPadHeaderPrintHtml(
      DEFAULT_PAD_HEADER_FIELDS,
      'স্মারক নং: ব.উ.বি/নোটিশ/২০২৬/০১',
      '১৯ অক্টোবর ২০২৬',
      'bn',
    );
    expect(html).toContain('ব.উ.বি/নোটিশ/২০২৬/০১');
    expect(html).not.toContain('স্মারক নং:');
    expect(html).toContain('>১৯<');
    expect(html).toContain('>১০<');
    expect(html).toContain('>২০২৬<');
    expect(html).toContain(`top:${DEFAULT_PAD_HEADER_FIELDS.refTopMm}mm`);
    expect(html).toContain(`left:${DEFAULT_PAD_HEADER_FIELDS.dateLeftMm}mm`);
  });

  it('parses ISO dates and escapes HTML entities safely in print overlay', () => {
    const html = buildPadHeaderPrintHtml(
      DEFAULT_PAD_HEADER_FIELDS,
      'REF-<script>alert(1)</script>',
      '2026-11-28',
      'bn',
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('>২৮<');
    expect(html).toContain('>১১<');
    expect(html).toContain('>২০২৬<');
  });
});

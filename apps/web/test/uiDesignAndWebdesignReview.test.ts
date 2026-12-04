import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('Enterprise UI-Design & Webdesign-Review Standards (Landing Page & Dashboard)', () => {
  it('defines semantic brand & spacing design tokens and balanced heading typography in globals.css', () => {
    const css = fs.readFileSync(path.join(SRC_DIR, 'app', 'globals.css'), 'utf8');
    expect(css).toContain('--brand-primary:');
    expect(css).toContain('--brand-accent:');
    expect(css).toContain('--spacing-section-desktop:');
    expect(css).toContain('text-wrap: balance');
  });

  it('delivers all 5 above-the-fold conversion elements and 44x44px touch targets in PublicHero, PublicNoticeTicker, and PublicFooter', () => {
    const hero = fs.readFileSync(path.join(SRC_DIR, 'components', 'public', 'PublicHero.tsx'), 'utf8');
    expect(hero).toContain('<h1');
    expect(hero).toContain("'/admission'");
    expect(hero).toContain('অনলাইন ভর্তি আবেদন করুন');
    expect(hero).toContain("'/result'");
    expect(hero).toContain('primaryCta');
    expect(hero).toContain('EIIN');
    expect(hero).not.toContain('min-h-[36px]');
    expect(hero).not.toContain('min-w-[32px]');

    const ticker = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicNoticeTicker.tsx'),
      'utf8'
    );
    expect(ticker).not.toContain('min-h-[36px]');
    expect(ticker).toContain('min-h-[44px]');

    const footer = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicFooter.tsx'),
      'utf8'
    );
    expect(footer).not.toContain('min-h-[40px]');
    expect(footer).toContain('min-h-[44px]');
  });
});

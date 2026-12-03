import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), 'src', rel), 'utf8');

describe('Next.js 16 + Firebase 13 UI Wiring Contracts', () => {
  it('mounts FirebaseAuthProvider inside Server Component RootLayout', () => {
    const layout = readSrc('app/layout.tsx');
    expect(layout).not.toMatch(/^['"]use client['"]/m);
    expect(layout).toContain('FirebaseAuthProvider');
  });

  it('consumes useFirebaseAuth in FirebaseCloudSyncPanel and SecuritySettingsTab', () => {
    const cloudPanel = readSrc('components/dashboard/FirebaseCloudSyncPanel.tsx');
    expect(cloudPanel).toContain('useFirebaseAuth');

    const securityTab = readSrc('components/settings/SecurityAndAppearanceTabs.tsx');
    expect(securityTab).toContain('useFirebaseAuth');
    expect(securityTab).toContain('changePassword');
  });

  it('consumes useFirebaseAuth in LoginPage, DashboardLayout, and MobileAppLoginView for settled auth state', () => {
    const loginPage = readSrc('app/login/page.tsx');
    expect(loginPage).toContain('useFirebaseAuth');

    const dashLayout = readSrc('app/dashboard/layout.tsx');
    expect(dashLayout).toContain('useFirebaseAuth');

    const mobileLogin = readSrc('components/mobile-app/MobileAppLoginView.tsx');
    expect(mobileLogin).toContain('useFirebaseAuth');
  });
});

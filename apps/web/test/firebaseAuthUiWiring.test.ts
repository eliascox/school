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
    expect(securityTab).toContain('syncVerifiedAdminOfflinePasswordHash');
  });

  it('consumes useFirebaseAuth in LoginPage, DashboardLayout, and MobileAppLoginView with race guards', () => {
    const loginPage = readSrc('app/login/page.tsx');
    expect(loginPage).toContain('useFirebaseAuth');
    expect(loginPage).toContain('shouldAutoResumeLoginPage');

    const dashLayout = readSrc('app/dashboard/layout.tsx');
    expect(dashLayout).toContain('useFirebaseAuth');
    expect(dashLayout).toContain('shouldPauseDashboardGuardForCloudRestore');

    const mobileLogin = readSrc('components/mobile-app/MobileAppLoginView.tsx');
    expect(mobileLogin).toContain('useFirebaseAuth');

    const syncSvc = readSrc('services/firebaseSyncService.ts');
    expect(syncSvc).toContain('toAuthorizedCloudAdminMeta');
  });

  it('keeps firestore.rules and storage.rules admin & staff guards aligned', () => {
    const repoRoot = path.resolve(process.cwd(), '..', '..');
    const firestoreRules = fs.readFileSync(path.join(repoRoot, 'firestore.rules'), 'utf8');
    const storageRules = fs.readFileSync(path.join(repoRoot, 'storage.rules'), 'utf8');

    for (const rulesText of [firestoreRules, storageRules]) {
      expect(rulesText).toContain("request.auth.uid == 'sXHTp7LN7We9PxBaeCPPhcTpoXo1'");
      expect(rulesText).toContain('isEmailVerifiedWhenPresent()');
      expect(rulesText).toContain('isAuthenticated()');
      expect(rulesText).toContain("('role' in request.auth.token)");
      expect(rulesText).toContain('request.auth.token.role is string');
      expect(rulesText).toContain('return isAdmin() || isTeacher();');
    }

    expect(storageRules).toContain('isValidPublicApplicationUpload(appId, fileName)');
    expect(storageRules).toContain("^APP-[A-Za-z0-9_-]{4,64}$");

    const gitignore = fs.readFileSync(path.join(repoRoot, '.gitignore'), 'utf8');
    expect(gitignore).toContain('*.db');
    expect(gitignore).toContain('*.db-wal');
    expect(gitignore).toContain('*.db-shm');
    expect(gitignore).toContain('.keys/');
  });
});

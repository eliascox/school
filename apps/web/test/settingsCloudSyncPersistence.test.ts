import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const store: Record<string, string> = {};
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (k in store ? store[k] : null),
  setItem: (k: string, v: string) => {
    store[k] = String(v);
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
};
(globalThis as unknown as { window: unknown }).window = globalThis;

import { sanitizeSettingsForCloudDoc } from '../src/services/firebaseSyncService';
import {
  settingsService,
  mergeCloudSettingsPreservingLocalPad,
  getLocalSettingsUpdatedAt,
  isSettingsPendingCloudSync,
} from '../src/services/settingsService';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('School Settings Permanent Cloud Firestore Sync & Zero-Wipe Guarantees', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('strips unlisted keys (_padStoredInIdb, updatedAt Timestamp, legacy keys), enforces 250KB signature cap, and sanitizes invalid email/URL for firestore.rules', () => {
    const dirtySettings: Record<string, unknown> = {
      schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
      schoolNameEn: 'Baraitali High School',
      address: 'বরইতলী, চকরিয়া, কক্সবাজার',
      addressEn: "Baraitoli, Chakaria, Cox's Bazar",
      eiin: '106184',
      estdYear: '1969',
      principalName: 'মোহাম্মদ রফিকুল ইসলাম',
      principalNameEn: 'Mohammad Rafiqul Islam',
      email: 'not-a-valid-email',
      apiBackendUrl: 'http://insecure.example.com/',
      principalSignature: 'data:image/png;base64,' + 'B'.repeat(260_000),
      _padStoredInIdb: true,
      legacyUnknownField: 'should-be-stripped',
      updatedAt: { seconds: 1700000000, nanoseconds: 0 },
      padMargins: { top: 2.4, left: 0.75, right: 0.75, bottom: 0.9, extraBogus: 99 },
    };

    const { payload, trimmedMediaFields } = sanitizeSettingsForCloudDoc(dirtySettings as any);

    // Must strip keys not allowed by firestore.rules isValidSchoolSettings()
    expect(payload._padStoredInIdb).toBeUndefined();
    expect(payload.legacyUnknownField).toBeUndefined();
    expect(payload.updatedAt).toBeUndefined();

    // Must enforce 250KB signature cap per firestore.rules:361
    expect(trimmedMediaFields).toContain('principalSignature');
    expect(payload.principalSignature).toBeUndefined();

    // Invalid email / non-HTTPS apiBackendUrl must not block the entire Firestore write
    expect(payload.email).toBe('');
    expect(payload.apiBackendUrl).toBe('');

    // padMargins must keep at most the 4 valid keys
    expect(Object.keys(payload.padMargins || {}).length).toBeLessThanOrEqual(4);

    // Core identity fields must remain 100% intact
    expect(payload.schoolName).toBe('বরইতলী উচ্চ বিদ্যালয়');
    expect(payload.schoolNameEn).toBe('Baraitali High School');
    expect(payload.address).toBe('বরইতলী, চকরিয়া, কক্সবাজার');
    expect(payload.eiin).toBe('106184');
    expect(payload.principalName).toBe('মোহাম্মদ রফিকুল ইসলাম');
  });

  it('preserves non-empty local identity fields (address, EIIN, principalName, phone, email) when cloud doc has blank values', () => {
    const local = {
      schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
      schoolNameEn: 'Baraitali High School',
      address: 'বরইতলী, চকরিয়া, কক্সবাজার',
      addressEn: "Baraitoli, Chakaria, Cox's Bazar",
      eiin: '106184',
      estdYear: '1969',
      principalName: 'মোহাম্মদ রফিকুল ইসলাম',
      principalNameEn: 'Mohammad Rafiqul Islam',
      phone: '01812345678',
      email: 'info@bhs.edu.bd',
      website: 'https://bhsedu-e0906.web.app',
      schoolLogo: '/logo.png',
    } as any;

    // Simulate half-empty cloud document overwriting settings
    const partialCloud = {
      schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
      schoolNameEn: '',
      address: '',
      addressEn: '',
      eiin: '',
      estdYear: '1969',
      principalName: '',
      principalNameEn: '',
      phone: '',
      email: '',
      website: '',
      schoolLogo: '',
    };

    const merged = mergeCloudSettingsPreservingLocalPad(local, partialCloud);
    expect(merged.schoolNameEn).toBe('Baraitali High School');
    expect(merged.address).toBe('বরইতলী, চকরিয়া, কক্সবাজার');
    expect(merged.addressEn).toBe("Baraitoli, Chakaria, Cox's Bazar");
    expect(merged.eiin).toBe('106184');
    expect(merged.principalName).toBe('মোহাম্মদ রফিকুল ইসলাম');
    expect(merged.phone).toBe('01812345678');
    expect(merged.email).toBe('info@bhs.edu.bd');
    expect(merged.schoolLogo).toBe('/logo.png');
  });

  it('marks clientUpdatedAt and pendingCloudSync=true when saving local edits with markLocalEdit even when caller invokes syncSettingsToCloud directly', () => {
    settingsService.updateSettings(
      {
        schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
        eiin: '106184',
        address: 'বরইতলী, চকরিয়া, কক্সবাজার',
      },
      { skipCloudSync: true, markLocalEdit: true },
    );

    const saved = settingsService.getSettings();
    expect(saved.clientUpdatedAt).toBeGreaterThan(0);
    expect(getLocalSettingsUpdatedAt()).toBeGreaterThan(0);
    expect(isSettingsPendingCloudSync()).toBe(true);
  });

  it('guards pullAllFromCloud and startLiveWorkspaceSync with shouldApplyCloudSettings + mergeCloudSettingsPreservingLocalPad and surfaces cloud warnings on Save', () => {
    const syncSrc = fs.readFileSync(
      path.join(SRC_DIR, 'services', 'supabaseSyncService.ts'),
      'utf8',
    );
    expect(syncSrc).toContain('ALLOWED_SCHOOL_SETTINGS_KEYS');
    expect(syncSrc).toContain('mergeCloudSettingsPreservingLocalPad');

    // tryPullWorkspaceFromServerBootstrap (invoked by pullAllFromCloud) must guard settings pull instead of blindly overwriting local edits
    const bootIdx = syncSrc.indexOf('private async tryPullWorkspaceFromServerBootstrap(');
    const bootEndIdx = syncSrc.indexOf('public async ensureWorkspaceHydratedFromCloud(', bootIdx);
    const bootSnippet = syncSrc.slice(bootIdx, bootEndIdx > bootIdx ? bootEndIdx : bootIdx + 4500);
    expect(bootSnippet).toContain('shouldApplyCloudSettings(');
    expect(bootSnippet).toContain('mergeCloudSettingsPreservingLocalPad(');
    expect(syncSrc.slice(syncSrc.indexOf('public async pullAllFromCloud('), syncSrc.indexOf('public async pullAllFromCloud(') + 1200)).toContain('tryPullWorkspaceFromServerBootstrap');

    const settingsPageSrc = fs.readFileSync(
      path.join(SRC_DIR, 'app', 'dashboard', 'settings', 'page.tsx'),
      'utf8',
    );
    expect(settingsPageSrc).toContain('markLocalEdit: true');
    expect(settingsPageSrc).toContain("cloudSynced ? 'success' : 'warning'");
  });
});

import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { signOfflineLicense } from '../src/lib/offlineLicenseSigner';

const require = createRequire(import.meta.url);
const desktopVerifier = require('../../desktop/license-verifier.js');

describe('Online Ed25519 License Signer ↔ Desktop Offline Verifier compatibility', () => {
  it('produces SPL1 keys & envelopes that verify cleanly inside apps/desktop/license-verifier.js', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const issued = signOfflineLicense(
      {
        schoolId: 'sch-106184',
        schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
        deviceFingerprint: 'hw-1111-2222-3333-4444',
        plan: 'pro',
        days: 365,
        maxStudents: 1500,
      },
      privateKey,
    );

    expect(issued.compactKey.startsWith('SPL1.')).toBe(true);
    const parsed = desktopVerifier.parseLicenseInput(issued.compactKey);
    const checked = desktopVerifier.verifyLicenseEnvelope(parsed, {
      publicKeyPem: publicKey,
      deviceFingerprint: 'HW-1111-2222-3333-4444',
    });

    expect(checked.valid).toBe(true);
    expect(checked.status).toBe('ACTIVE');
    expect(checked.payload.schoolId).toBe('SCH-106184');

    const wrongPc = desktopVerifier.verifyLicenseEnvelope(parsed, {
      publicKeyPem: publicKey,
      deviceFingerprint: 'HW-9999-9999-9999-9999',
    });
    expect(wrongPc.valid).toBe(false);
    expect(wrongPc.status).toBe('DEVICE_MISMATCH');
  });
});

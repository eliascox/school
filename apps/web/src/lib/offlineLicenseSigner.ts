import crypto from 'node:crypto';

export interface OfflineLicensePayload {
  schoolId: string;
  schoolName: string;
  deviceFingerprint: string;
  plan: string;
  issuedAt: string;
  expiresAt: string;
  maxStudents: number;
  modules: string[];
}

export interface SignedLicenseEnvelope {
  payload: OfflineLicensePayload;
  signature: string;
}

export interface IssueOfflineLicenseResult {
  licenseId: string;
  envelope: SignedLicenseEnvelope;
  compactKey: string;
  fileName: string;
}

/**
 * Exact canonical format shared with `apps/desktop/license-verifier.js`
 * and `scripts/generate-license.mjs`.
 */
export function canonicalizeLicensePayload(payload: OfflineLicensePayload): string {
  return JSON.stringify({
    schoolId: String(payload.schoolId || '').trim(),
    schoolName: String(payload.schoolName || '').trim(),
    deviceFingerprint: String(payload.deviceFingerprint || '*').trim().toUpperCase(),
    plan: String(payload.plan || 'standard').trim().toLowerCase(),
    issuedAt: String(payload.issuedAt || '').trim(),
    expiresAt: String(payload.expiresAt || '').trim(),
    maxStudents: Number(payload.maxStudents) || 0,
    modules: Array.isArray(payload.modules) ? [...payload.modules].map(String).sort() : ['all'],
  });
}

export function normalizePemEnvValue(raw?: string | null): string {
  if (!raw) return '';
  return String(raw).trim().replace(/^['"]|['"]$/g, '').replace(/\\n/g, '\n').trim();
}

export function encodeCompactLicenseKey(envelope: SignedLicenseEnvelope): string {
  return (
    'SPL1.' +
    Buffer.from(JSON.stringify(envelope), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '')
  );
}

export function signOfflineLicense(
  input: {
    schoolId: string;
    schoolName: string;
    deviceFingerprint: string;
    plan?: string;
    days?: number;
    expiresAt?: string;
    maxStudents?: number;
    modules?: string[];
  },
  privateKeyPem: string,
): IssueOfflineLicenseResult {
  const cleanPem = normalizePemEnvValue(privateKeyPem);
  if (!cleanPem || !cleanPem.includes('PRIVATE KEY')) {
    throw new Error('বৈধ Ed25519 Private Key কনফিগার করা নেই।');
  }

  const schoolId = String(input.schoolId || '').trim().toUpperCase();
  const schoolName = String(input.schoolName || '').trim();
  const deviceFingerprint = String(input.deviceFingerprint || '').trim().toUpperCase();

  if (!schoolId) throw new Error('স্কুল আইডি (EIIN/Code) প্রদান করুন।');
  if (!schoolName) throw new Error('স্কুলের নাম প্রদান করুন।');
  if (!deviceFingerprint) {
    throw new Error('ডিভাইস ফিঙ্গারপ্রিন্ট (HW-XXXX-XXXX-XXXX-XXXX অথবা *) প্রদান করুন।');
  }

  const issuedAt = new Date().toISOString().slice(0, 10);
  const days = Math.max(1, Math.min(3650, Number(input.days) || 365));
  const expiresAt = input.expiresAt && /^\d{4}-\d{2}-\d{2}$/.test(input.expiresAt.trim())
    ? input.expiresAt.trim()
    : new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const payload: OfflineLicensePayload = {
    schoolId,
    schoolName,
    deviceFingerprint,
    plan: String(input.plan || 'pro').trim().toLowerCase(),
    issuedAt,
    expiresAt,
    maxStudents: Math.max(0, Number(input.maxStudents) || 0),
    modules:
      Array.isArray(input.modules) && input.modules.length > 0
        ? input.modules.map((m) => String(m).trim()).filter(Boolean)
        : ['all'],
  };

  const canonical = canonicalizeLicensePayload(payload);
  const signature = crypto
    .sign(null, Buffer.from(canonical, 'utf8'), cleanPem)
    .toString('base64');

  const envelope: SignedLicenseEnvelope = { payload, signature };
  const compactKey = encodeCompactLicenseKey(envelope);
  const safeSchool = schoolId.replace(/[^A-Z0-9_-]/g, '');
  const fileName = `${safeSchool}-${expiresAt}.splicense`;
  const licenseId = `LIC-${safeSchool}-${Date.now().toString(36).toUpperCase()}`;

  return { licenseId, envelope, compactKey, fileName };
}

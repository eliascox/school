const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let app = null;
try {
  const electron = require('electron');
  app = electron.app;
} catch {
  app = {
    getPath: () => path.resolve(process.env.APPDATA || process.cwd(), 'SchoolPro'),
  };
}

const LICENSE_FILE = 'school_license.splicense';
const EXPIRING_SOON_DAYS = 14;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function getLicensePath() {
  const userDir = app.getPath('userData');
  fs.mkdirSync(userDir, { recursive: true });
  return path.join(userDir, LICENSE_FILE);
}

/**
 * Loads ONLY the Ed25519 PUBLIC key (private key must never ship inside the .exe).
 */
function loadConfiguredPublicKeyPem(overridePublicKeyPem = null) {
  if (overridePublicKeyPem && String(overridePublicKeyPem).trim()) {
    return String(overridePublicKeyPem).trim();
  }
  if (process.env.SCHOOLPRO_LICENSE_PUBLIC_KEY_PEM) {
    return process.env.SCHOOLPRO_LICENSE_PUBLIC_KEY_PEM.replace(/\\n/g, '\n').trim();
  }
  const bundledPath = path.join(__dirname, 'keys', 'license-public.pem');
  if (fs.existsSync(bundledPath)) {
    return fs.readFileSync(bundledPath, 'utf8').trim();
  }
  return null;
}

/**
 * Canonical string representation used for Ed25519 signing & verification.
 */
function canonicalizeLicensePayload(payload) {
  const clean = {
    schoolId: String(payload.schoolId || '').trim(),
    schoolName: String(payload.schoolName || '').trim(),
    deviceFingerprint: String(payload.deviceFingerprint || '*').trim().toUpperCase(),
    plan: String(payload.plan || 'standard').trim().toLowerCase(),
    issuedAt: String(payload.issuedAt || '').trim(),
    expiresAt: String(payload.expiresAt || '').trim(),
    maxStudents: Number(payload.maxStudents) || 0,
    modules: Array.isArray(payload.modules) ? [...payload.modules].map(String).sort() : ['all'],
  };
  return JSON.stringify(clean);
}

/**
 * Verifies a signed `.splicense` envelope or base64 license key completely offline.
 * Fails closed on missing/bad signature, wrong device fingerprint, expired date, or clock tampering.
 */
function verifyLicenseEnvelope(envelope, options = {}) {
  const publicKeyPem = loadConfiguredPublicKeyPem(options.publicKeyPem);
  const currentFingerprint = String(options.deviceFingerprint || '').trim().toUpperCase();
  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const isClockTampered = Boolean(options.isClockTampered);

  if (isClockTampered) {
    return {
      valid: false,
      status: 'CLOCK_TAMPERED',
      readOnly: true,
      message: 'পিসির ঘড়ি পেছনে নেওয়া হয়েছে! সঠিক তারিখ ও সময় সেট করে পুনরায় যাচাই করুন।',
    };
  }

  if (!envelope || typeof envelope !== 'object') {
    return {
      valid: false,
      status: 'UNLICENSED',
      readOnly: true,
      message: 'কোনো বৈধ অফলাইন লাইসেন্স ইনস্টল করা নেই।',
    };
  }

  const payload = envelope.payload;
  const signatureBase64 = String(envelope.signature || '').trim();
  if (!payload || !signatureBase64) {
    return {
      valid: false,
      status: 'INVALID_FORMAT',
      readOnly: true,
      message: 'লাইসেন্স ফাইলের ফরম্যাট সঠিক নয়।',
    };
  }

  if (!publicKeyPem) {
    return {
      valid: false,
      status: 'PUBLIC_KEY_MISSING',
      readOnly: true,
      message: 'লাইসেন্স ভেরিফিকেশন পাবলিক কী কনফিগার করা হয়নি।',
    };
  }

  // 1. Verify Ed25519 digital signature (fail-closed)
  try {
    const canonical = canonicalizeLicensePayload(payload);
    const sigBuf = Buffer.from(signatureBase64, 'base64');
    const isSigOk = crypto.verify(null, Buffer.from(canonical, 'utf8'), publicKeyPem, sigBuf);
    if (!isSigOk) {
      return {
        valid: false,
        status: 'INVALID_SIGNATURE',
        readOnly: true,
        message: 'জাল বা পরিবর্তিত লাইসেন্স কী শনাক্ত হয়েছে! অনুমোদিত লাইসেন্স প্রদান করুন।',
      };
    }
  } catch (err) {
    return {
      valid: false,
      status: 'INVALID_SIGNATURE',
      readOnly: true,
      message: `সিগনেচার যাচাই ব্যর্থ: ${err.message}`,
    };
  }

  // 2. Verify hardware fingerprint lock (fail-closed if fingerprint missing unless wildcard '*')
  const licensedFp = String(payload.deviceFingerprint || '').trim().toUpperCase();
  if (licensedFp && licensedFp !== '*') {
    if (!currentFingerprint || licensedFp !== currentFingerprint) {
      return {
        valid: false,
        status: 'DEVICE_MISMATCH',
        readOnly: true,
        payload,
        message: `এই লাইসেন্সটি অন্য একটি পিসির (${licensedFp}) জন্য নিবন্ধিত। এই পিসির আইডি: ${currentFingerprint || 'অজানা'}`,
      };
    }
  }

  // 3. Check expiry date (never deletes data; switches to safe read-only / export / backup mode)
  const expiresMs = Date.parse(payload.expiresAt);
  if (!Number.isFinite(expiresMs)) {
    return {
      valid: false,
      status: 'INVALID_EXPIRY',
      readOnly: true,
      payload,
      message: 'লাইসেন্সের মেয়াদের তারিখ সঠিক নয়।',
    };
  }

  const remainingMs = expiresMs - nowMs;
  const daysRemaining = Math.ceil(remainingMs / ONE_DAY_MS);

  if (remainingMs < 0) {
    return {
      valid: false,
      status: 'EXPIRED_READ_ONLY',
      readOnly: true,
      daysRemaining: 0,
      payload,
      message: `লাইসেন্সের মেয়াদ শেষ হয়েছে (${payload.expiresAt})। আপনার সকল ডাটা সম্পূর্ণ নিরাপদ আছে — শুধু দেখা, ব্যাকআপ ও নবায়ন চালু থাকবে।`,
    };
  }

  if (daysRemaining <= EXPIRING_SOON_DAYS) {
    return {
      valid: true,
      status: 'EXPIRING_SOON',
      readOnly: false,
      daysRemaining,
      payload,
      message: `লাইসেন্সের মেয়াদ আর ${daysRemaining} দিন বাকি আছে (${payload.expiresAt})।`,
    };
  }

  return {
    valid: true,
    status: 'ACTIVE',
    readOnly: false,
    daysRemaining,
    payload,
    message: `লাইসেন্স সক্রিয় আছে (${daysRemaining} দিন বাকি)।`,
  };
}

/**
 * Parses either raw JSON `.splicense` text or a `SPL1.<base64url>` single-line license key.
 */
function parseLicenseInput(rawInput) {
  const clean = String(rawInput || '').trim();
  if (!clean) throw new Error('লাইসেন্স কী বা ফাইল খালি।');
  if (clean.startsWith('{')) {
    return JSON.parse(clean);
  }
  if (clean.startsWith('SPL1.')) {
    const b64 = clean.slice(5).replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(b64, 'base64').toString('utf8');
    return JSON.parse(json);
  }
  throw new Error('অসমর্থিত লাইসেন্স ফরম্যাট (JSON বা SPL1. কী দিন)।');
}

function loadSavedLicenseStatus(options = {}) {
  const licPath = getLicensePath();
  if (!fs.existsSync(licPath)) {
    return verifyLicenseEnvelope(null, options);
  }
  try {
    const raw = fs.readFileSync(licPath, 'utf8');
    const envelope = parseLicenseInput(raw);
    return verifyLicenseEnvelope(envelope, options);
  } catch (err) {
    return {
      valid: false,
      status: 'INVALID_FORMAT',
      readOnly: true,
      message: `সংরক্ষিত লাইসেন্স ফাইল পড়া যায়নি: ${err.message}`,
    };
  }
}

function installLicense(rawInput, options = {}) {
  let envelope;
  try {
    envelope = typeof rawInput === 'string' ? parseLicenseInput(rawInput) : rawInput;
  } catch (err) {
    return { valid: false, status: 'INVALID_FORMAT', readOnly: true, message: err.message };
  }

  const verification = verifyLicenseEnvelope(envelope, options);
  if (!verification.valid) {
    return verification;
  }

  const licPath = getLicensePath();
  fs.mkdirSync(path.dirname(licPath), { recursive: true });
  fs.writeFileSync(licPath, JSON.stringify(envelope, null, 2), 'utf8');
  return verification;
}

module.exports = {
  canonicalizeLicensePayload,
  loadConfiguredPublicKeyPem,
  parseLicenseInput,
  verifyLicenseEnvelope,
  loadSavedLicenseStatus,
  installLicense,
  getLicensePath,
};

#!/usr/bin/env node
/**
 * SchoolPro Offline Ed25519 License Keygen & Signer CLI
 *
 * 1) Generate a new Ed25519 keypair (run ONCE — keep private key strictly offline!):
 *    node scripts/generate-license.mjs init-keys
 *    → Creates `.license-keys/license-private.priv.pem` (gitignored!)
 *    → Creates `apps/desktop/keys/license-public.pem` (safe to commit & bundle in .exe!)
 *
 * 2) Issue / renew a hardware-locked `.splicense` file + `SPL1.` key:
 *    node scripts/generate-license.mjs issue ^
 *      --schoolId SCH-106184 ^
 *      --schoolName "বরইতলী উচ্চ বিদ্যালয়" ^
 *      --device HW-A1B2-C3D4-E5F6-7890 ^
 *      --plan pro ^
 *      --days 365 ^
 *      --out ./SCH-106184.splicense
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const privateKeyPath = path.join(repoRoot, '.license-keys', 'license-private.priv.pem');
const publicKeyPath = path.join(repoRoot, 'apps', 'desktop', 'keys', 'license-public.pem');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = 'true';
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

function canonicalizeLicensePayload(payload) {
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

const command = process.argv[2];
const args = parseArgs(process.argv.slice(3));

if (command === 'init-keys') {
  if (fs.existsSync(privateKeyPath) && args.force !== 'true') {
    console.error(`Private key already exists at ${privateKeyPath}. Pass --force to overwrite.`);
    process.exit(1);
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  fs.mkdirSync(path.dirname(privateKeyPath), { recursive: true });
  fs.mkdirSync(path.dirname(publicKeyPath), { recursive: true });
  fs.writeFileSync(privateKeyPath, privateKey, { encoding: 'utf8', mode: 0o600 });
  fs.writeFileSync(publicKeyPath, publicKey, 'utf8');
  console.log('✔ Ed25519 keypair generated successfully!');
  console.log(`  PRIVATE (KEEP SECRET / NEVER COMMIT): ${privateKeyPath}`);
  console.log(`  PUBLIC  (bundled inside .exe):        ${publicKeyPath}`);
  process.exit(0);
}

if (command === 'issue') {
  if (!fs.existsSync(privateKeyPath)) {
    console.error(`Private key missing: ${privateKeyPath}\nRun: node scripts/generate-license.mjs init-keys`);
    process.exit(1);
  }
  const schoolId = args.schoolId || 'SCH-106184';
  const schoolName = args.schoolName || 'SchoolPro Institution';
  const deviceFingerprint = (args.device || '*').toUpperCase();
  const plan = args.plan || 'pro';
  const days = Number(args.days || 365);
  const maxStudents = Number(args.maxStudents || 0);
  const modules = args.modules ? args.modules.split(',').map((m) => m.trim()).filter(Boolean) : ['all'];

  const issuedAt = new Date().toISOString().slice(0, 10);
  const expiresDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const expiresAt = args.expiresAt || expiresDate.toISOString().slice(0, 10);

  const payload = {
    schoolId,
    schoolName,
    deviceFingerprint,
    plan,
    issuedAt,
    expiresAt,
    maxStudents,
    modules,
  };

  const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
  const canonical = canonicalizeLicensePayload(payload);
  const signature = crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKey).toString('base64');
  const envelope = { payload, signature };
  const compactKey =
    'SPL1.' +
    Buffer.from(JSON.stringify(envelope), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

  const outPath = args.out
    ? path.resolve(process.cwd(), args.out)
    : path.join(repoRoot, '.license-keys', `${schoolId}-${expiresAt}.splicense`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(envelope, null, 2), 'utf8');

  console.log('✔ Offline license signed successfully!');
  console.log(`  File:    ${outPath}`);
  console.log(`  School:  ${schoolName} (${schoolId})`);
  console.log(`  Device:  ${deviceFingerprint}`);
  console.log(`  Expires: ${expiresAt} (${days} days)`);
  console.log(`\nSingle-line Key (paste into Desktop Settings → License):\n${compactKey}\n`);
  process.exit(0);
}

console.log(`Usage:
  node scripts/generate-license.mjs init-keys
  node scripts/generate-license.mjs issue --schoolId SCH-106184 --schoolName "School" --device HW-XXXX --plan pro --days 365 --out ./license.splicense`);

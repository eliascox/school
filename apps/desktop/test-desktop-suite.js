const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

// Isolate all desktop modules into a temporary userData directory during tests
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schoolpro-desktop-test-'));
process.env.APPDATA = tempDir;

const { startLocalServer, resolveStaticFile, getMimeType } = require('./local-server');
const {
  saveDriveBackupConfig,
  mirrorBackupToGoogleDrive,
  listDriveMirrorBackups,
} = require('./google-drive-backup');
const { createBackup, verifyBackup, restoreBackup } = require('./backup-manager');
const {
  canonicalizeLicensePayload,
  verifyLicenseEnvelope,
  installLicense,
  parseLicenseInput,
} = require('./license-verifier');
const { downloadAndVerifyUpdate } = require('./auto-updater');

async function runTests() {
  console.log('=== SchoolPro Desktop Suite (Offline Server, Google Drive Mirror, License & Updater) ===\n');

  // 1. Local HTTP Server tests
  const staticRoot = path.join(tempDir, 'web-out');
  fs.mkdirSync(path.join(staticRoot, 'dashboard'), { recursive: true });
  fs.writeFileSync(path.join(staticRoot, 'index.html'), '<h1>Home</h1>');
  fs.writeFileSync(path.join(staticRoot, '404.html'), '<h1>Not Found</h1>');
  fs.writeFileSync(path.join(staticRoot, 'dashboard', 'index.html'), '<h1>Dashboard</h1>');
  assert.strictEqual(getMimeType('font.woff2'), 'font/woff2');
  assert.strictEqual(resolveStaticFile(staticRoot, '/../secret.txt'), null, 'Path traversal must be blocked');
  assert.strictEqual(resolveStaticFile(staticRoot, '/dashboard/'), path.join(staticRoot, 'dashboard', 'index.html'));

  const srv = await startLocalServer(staticRoot);
  const body = await new Promise((resolve, reject) => {
    http.get(`${srv.url}/dashboard/`, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, data }));
    }).on('error', reject);
  });
  const missingBody = await new Promise((resolve, reject) => {
    http.get(`${srv.url}/does-not-exist/`, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, data }));
    }).on('error', reject);
  });
  await srv.close();
  assert.strictEqual(body.status, 200);
  assert.ok(body.data.includes('Dashboard'));
  assert.strictEqual(missingBody.status, 404, '404.html must return HTTP 404 status');
  console.log('✔ [1/4] local-server.js passed (MIME, trailingSlash, 404 status, traversal guard)');

  // 2. Google Drive Folder Mirror + Encrypted Backup tests
  const fakeDriveDir = path.join(tempDir, 'FakeGoogleDrive', 'SchoolPro Backups');
  saveDriveBackupConfig({ enabled: true, targetFolder: fakeDriveDir, retentionCount: 5 });

  const backupRes = createBackup({
    schoolId: 'SCH-106184',
    password: 'StrongPassword#2026',
    isAutomated: true,
    webStorageData: {
      sms_students: JSON.stringify([{ id: 'S1', name: 'রাফি' }, { id: 'S2', name: 'নুসরাত' }]),
    },
  });
  assert.strictEqual(backupRes.success, true);
  assert.strictEqual(backupRes.recordCounts.students, 2);
  assert.strictEqual(backupRes.driveMirror.success, true, 'Backup must auto-mirror to Google Drive folder');
  const mirrored = listDriveMirrorBackups();
  assert.strictEqual(mirrored.length, 1);

  const validCheck = verifyBackup(mirrored[0].filePath, 'StrongPassword#2026');
  assert.strictEqual(validCheck.isValid, true);
  const wrongPw = verifyBackup(mirrored[0].filePath, 'WrongPassword');
  assert.strictEqual(wrongPw.isValid, false);
  const restored = restoreBackup(mirrored[0].filePath, 'StrongPassword#2026');
  assert.strictEqual(restored.success, true);
  console.log('✔ [2/4] backup-manager.js + google-drive-backup.js passed (AES-256 + auto-mirror + restore)');

  // 3. Offline Ed25519 Hardware-Locked License Verifier tests
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const signPayload = (payload) => ({
    payload,
    signature: crypto.sign(null, Buffer.from(canonicalizeLicensePayload(payload), 'utf8'), privateKey).toString('base64'),
  });

  const futureDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const pastDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const validEnv = signPayload({
    schoolId: 'SCH-106184',
    schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
    deviceFingerprint: 'HW-1111-2222-3333-4444',
    plan: 'pro',
    issuedAt: '2026-12-28',
    expiresAt: futureDate,
    maxStudents: 2000,
    modules: ['all'],
  });

  assert.strictEqual(
    verifyLicenseEnvelope(validEnv, { publicKeyPem: publicKey, deviceFingerprint: 'HW-1111-2222-3333-4444' }).status,
    'ACTIVE',
  );
  assert.strictEqual(
    verifyLicenseEnvelope(validEnv, { publicKeyPem: publicKey, deviceFingerprint: 'HW-9999-9999-9999-9999' }).status,
    'DEVICE_MISMATCH',
  );
  assert.strictEqual(
    verifyLicenseEnvelope(validEnv, { publicKeyPem: publicKey, deviceFingerprint: '' }).status,
    'DEVICE_MISMATCH',
    'Missing device fingerprint must fail closed for hardware-locked licenses',
  );
  assert.strictEqual(
    verifyLicenseEnvelope(validEnv, { publicKeyPem: publicKey, deviceFingerprint: 'HW-1111-2222-3333-4444', isClockTampered: true }).status,
    'CLOCK_TAMPERED',
  );

  const forgedEnv = { ...validEnv, payload: { ...validEnv.payload, plan: 'enterprise' } };
  assert.strictEqual(
    verifyLicenseEnvelope(forgedEnv, { publicKeyPem: publicKey, deviceFingerprint: 'HW-1111-2222-3333-4444' }).status,
    'INVALID_SIGNATURE',
  );

  const expiredEnv = signPayload({ ...validEnv.payload, expiresAt: pastDate });
  const expCheck = verifyLicenseEnvelope(expiredEnv, { publicKeyPem: publicKey, deviceFingerprint: 'HW-1111-2222-3333-4444' });
  assert.strictEqual(expCheck.status, 'EXPIRED_READ_ONLY');
  assert.strictEqual(expCheck.readOnly, true);

  // Test compact SPL1. key parsing & install
  const compact = 'SPL1.' + Buffer.from(JSON.stringify(validEnv)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  assert.strictEqual(parseLicenseInput(compact).payload.schoolId, 'SCH-106184');
  assert.strictEqual(
    installLicense(compact, { publicKeyPem: publicKey, deviceFingerprint: 'HW-1111-2222-3333-4444' }).valid,
    true,
  );
  console.log('✔ [3/4] license-verifier.js passed (Ed25519, hardware lock, clock tamper, expired read-only)');

  // 4. Auto-Updater fail-closed integrity check (missing signature + redirect + bad SHA-256)
  const updSrv = http.createServer((req, res) => {
    if (req.url === '/redirect.exe') {
      res.writeHead(302, { Location: '/update.exe' });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.end('SIGNED_BINARY_CONTENT');
  });
  await new Promise((resolve) => updSrv.listen(0, '127.0.0.1', resolve));
  const updPort = updSrv.address().port;
  const goodSha = crypto.createHash('sha256').update('SIGNED_BINARY_CONTENT').digest('hex').toUpperCase();
  const goodSig = crypto.sign(null, Buffer.from(goodSha.toLowerCase(), 'utf8'), privateKey).toString('base64');

  // 4a. Bad SHA-256 rejected
  let rejectedBadSha = false;
  try {
    await downloadAndVerifyUpdate(
      { version: '1.1.0', downloadUrl: `http://127.0.0.1:${updPort}/update.exe`, sha256: '0'.repeat(64), signature: goodSig },
      publicKey,
    );
  } catch {
    rejectedBadSha = true;
  }
  assert.strictEqual(rejectedBadSha, true, 'Auto-updater must reject tampered SHA-256 package');

  // 4b. Missing signature rejected (fail-closed)
  let rejectedNoSig = false;
  try {
    await downloadAndVerifyUpdate(
      { version: '1.1.0', downloadUrl: `http://127.0.0.1:${updPort}/update.exe`, sha256: goodSha },
      publicKey,
    );
  } catch {
    rejectedNoSig = true;
  }
  assert.strictEqual(rejectedNoSig, true, 'Auto-updater must reject unsigned package');

  // 4c. 302 Redirect + valid SHA-256 + valid Ed25519 signature PASSES
  const validUpd = await downloadAndVerifyUpdate(
    { version: '1.1.0', downloadUrl: `http://127.0.0.1:${updPort}/redirect.exe`, sha256: goodSha, signature: goodSig },
    publicKey,
  );
  assert.strictEqual(validUpd.verified, true);
  updSrv.close();
  console.log('✔ [4/4] auto-updater.js passed (302 redirect + fail-closed SHA-256 & Ed25519 signature)');

  // Cleanup temp dir (SQLite WAL handle may stay open briefly on Windows until process exit)
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // non-fatal temp cleanup on Windows
  }
  console.log('\n🎉 ALL 4/4 DESKTOP SUITES PASSED!');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('❌ DESKTOP SUITE FAILED:', err);
  process.exit(1);
});

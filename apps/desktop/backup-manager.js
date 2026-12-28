const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const { exportSnapshotSync, restoreSnapshotSync, getDbPath } = require('./sync-db');
const { mirrorBackupToGoogleDrive } = require('./google-drive-backup');

let app = null;
try {
  const electron = require('electron');
  app = electron.app;
} catch (e) {
  app = {
    getPath: () => path.resolve(process.env.APPDATA || process.cwd(), 'SchoolPro')
  };
}

const MAGIC_BYTES = Buffer.from('SPBK'); // SchoolPro Backup Magic
const MAX_BACKUP_RETENTION = 7; // Keep last 7 backups
// Portable recovery secret so un-passworded Google Drive backups can be restored even if the old PC dies.
// Admins should still set a custom backup password for maximum confidentiality.
const DEFAULT_SECRET = process.env.SCHOOLPRO_BACKUP_KEY || 'SCHOOLPRO-PORTABLE-BACKUP-KEY-V1';

function getBackupDirectory() {
  const backupDir = path.join(app.getPath('userData'), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  return backupDir;
}

function deriveKey(password, salt) {
  const secret = password && password.trim() ? password.trim() : DEFAULT_SECRET;
  return crypto.pbkdf2Sync(secret, salt, 100000, 32, 'sha256');
}

/**
 * 1. Create Encrypted & Compressed Backup Archive (.spbackup)
 */
function createBackup({ schoolId = 'SCH-DEFAULT', password = null, webStorageData = {}, isAutomated = false }) {
  try {
    const backupDir = getBackupDirectory();
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `SchoolPro_Backup_${schoolId}_${timestamp}${isAutomated ? '_auto' : ''}.spbackup`;
    const targetFilePath = path.join(backupDir, fileName);

    // Read local entitlement if available
    let entitlement = null;
    const entitlementPath = path.join(app.getPath('userData'), 'school_entitlement.json');
    if (fs.existsSync(entitlementPath)) {
      try {
        entitlement = JSON.parse(fs.readFileSync(entitlementPath, 'utf8'));
      } catch (err) {}
    }

    // Read local sync database content safely (works with node:sqlite OR JSON fallback inside userData)
    let sqliteData = { sync_queue: [], cached_entities: [], cached_data: [] };
    try {
      sqliteData = exportSnapshotSync();
    } catch (err) {
      console.warn('[BackupManager] Could not read local sync dump:', err.message);
    }

    const studentCount = Array.isArray(webStorageData.students)
      ? webStorageData.students.length
      : (() => {
          try {
            const parsed = JSON.parse(webStorageData.sms_students || '[]');
            return Array.isArray(parsed) ? parsed.length : 0;
          } catch {
            return 0;
          }
        })();

    const recordCounts = {
      students: studentCount,
      feeCollections: (webStorageData.fee_collections && webStorageData.fee_collections.length) || 0,
      examMarks: (webStorageData.exam_marks && webStorageData.exam_marks.length) || 0,
      storageKeys: Object.keys(webStorageData || {}).length,
      syncMutations: sqliteData.sync_queue.length || 0,
      cachedEntities: sqliteData.cached_entities.length || 0,
    };

    const payload = {
      schemaVersion: 1,
      schoolId,
      createdAt: new Date().toISOString(),
      isAutomated,
      recordCounts,
      entitlement,
      sqliteData,
      webStorageData,
    };

    // 1. Gzip compression
    const rawBuffer = Buffer.from(JSON.stringify(payload), 'utf8');
    const compressedBuffer = zlib.gzipSync(rawBuffer);
    const payloadSha256 = crypto.createHash('sha256').update(compressedBuffer).digest('hex');

    // 2. Encryption (AES-256-GCM)
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12); // Standard 12-byte IV for GCM
    const key = deriveKey(password, salt);

    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encryptedBuffer = Buffer.concat([cipher.update(compressedBuffer), cipher.final()]);
    const authTag = cipher.getAuthTag();

    // 3. Assemble Header
    const header = {
      version: 1,
      saltHex: salt.toString('hex'),
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
      payloadSha256,
      createdAt: payload.createdAt,
      schoolId,
      isAutomated,
      recordCounts,
      isPasswordProtected: Boolean(password && password.trim()),
    };

    const headerBuffer = Buffer.from(JSON.stringify(header), 'utf8');
    const headerLenBuffer = Buffer.alloc(4);
    headerLenBuffer.writeUInt32BE(headerBuffer.length, 0);

    // Full archive format: [4 bytes MAGIC] + [4 bytes HEADER_LEN] + [HEADER_JSON] + [ENCRYPTED_DATA]
    const finalArchive = Buffer.concat([MAGIC_BYTES, headerLenBuffer, headerBuffer, encryptedBuffer]);
    fs.writeFileSync(targetFilePath, finalArchive);

    // 4. Prune older backups
    pruneOldBackups(backupDir);

    // 5. Auto-mirror encrypted archive into Google Drive for Desktop folder (when enabled)
    let driveMirror = null;
    try {
      driveMirror = mirrorBackupToGoogleDrive(targetFilePath);
    } catch (err) {
      driveMirror = { success: false, status: 'error', error: err.message };
    }

    console.log(`[BackupManager] Backup created successfully: ${fileName} (${(finalArchive.length / 1024).toFixed(1)} KB)`);

    return {
      success: true,
      fileName,
      filePath: targetFilePath,
      sizeBytes: finalArchive.length,
      createdAt: payload.createdAt,
      recordCounts,
      isAutomated,
      driveMirror,
    };
  } catch (err) {
    console.error('[BackupManager] Failed to create backup:', err.message);
    return {
      success: false,
      error: err.message,
    };
  }
}

/**
 * 2. Prune old backups exceeding retention limit
 */
function pruneOldBackups(backupDir) {
  try {
    const files = fs.readdirSync(backupDir)
      .filter(f => f.endsWith('.spbackup') && !f.includes('pre_restore_safety'))
      .map(f => {
        const fullPath = path.join(backupDir, f);
        return {
          name: f,
          path: fullPath,
          time: fs.statSync(fullPath).mtimeMs,
        };
      })
      .sort((a, b) => b.time - a.time);

    if (files.length > MAX_BACKUP_RETENTION) {
      const toDelete = files.slice(MAX_BACKUP_RETENTION);
      for (const item of toDelete) {
        fs.unlinkSync(item.path);
        console.log(`[BackupManager] Pruned old backup: ${item.name}`);
      }
    }
  } catch (e) {
    console.warn('[BackupManager] Could not prune backups:', e.message);
  }
}

/**
 * 3. List Local Backups
 */
function listBackups() {
  try {
    const backupDir = getBackupDirectory();
    const files = fs.readdirSync(backupDir).filter(f => f.endsWith('.spbackup'));

    const list = [];
    for (const f of files) {
      const fullPath = path.join(backupDir, f);
      try {
        const fd = fs.openSync(fullPath, 'r');
        const magic = Buffer.alloc(4);
        fs.readSync(fd, magic, 0, 4, 0);

        if (!magic.equals(MAGIC_BYTES)) {
          fs.closeSync(fd);
          continue;
        }

        const lenBuf = Buffer.alloc(4);
        fs.readSync(fd, lenBuf, 0, 4, 4);
        const headerLen = lenBuf.readUInt32BE(0);

        const headerBuf = Buffer.alloc(headerLen);
        fs.readSync(fd, headerBuf, 0, headerLen, 8);
        fs.closeSync(fd);

        const header = JSON.parse(headerBuf.toString('utf8'));
        const stats = fs.statSync(fullPath);

        list.push({
          fileName: f,
          filePath: fullPath,
          sizeBytes: stats.size,
          createdAt: header.createdAt,
          schoolId: header.schoolId,
          isAutomated: header.isAutomated || false,
          recordCounts: header.recordCounts || {},
          isPasswordProtected: header.isPasswordProtected || false,
        });
      } catch (err) {
        console.warn(`[BackupManager] Skipped reading ${f}:`, err.message);
      }
    }

    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (err) {
    console.error('[BackupManager] Failed to list backups:', err.message);
    return [];
  }
}

/**
 * 4. Verify Backup Archive Integrity
 */
function verifyBackup(filePath, password = null) {
  try {
    if (!fs.existsSync(filePath)) {
      return { isValid: false, error: 'ব্যাকআপ ফাইলটি খুঁজে পাওয়া যায়নি।' };
    }

    const buffer = fs.readFileSync(filePath);
    if (buffer.length < 8) {
      return { isValid: false, error: 'ব্যাকআপ ফাইলটি ক্ষতিগ্রস্ত।' };
    }

    const magic = buffer.subarray(0, 4);
    if (!magic.equals(MAGIC_BYTES)) {
      return { isValid: false, error: 'ফাইলটি সঠিক SchoolPro ব্যাকআপ ফাইল নয়।' };
    }

    const headerLen = buffer.readUInt32BE(4);
    if (buffer.length < 8 + headerLen) {
      return { isValid: false, error: 'ব্যাকআপ হেডার ক্ষতিগ্রস্ত।' };
    }

    const header = JSON.parse(buffer.subarray(8, 8 + headerLen).toString('utf8'));
    const encryptedData = buffer.subarray(8 + headerLen);

    const salt = Buffer.from(header.saltHex, 'hex');
    const iv = Buffer.from(header.ivHex, 'hex');
    const authTag = Buffer.from(header.authTagHex, 'hex');

    const key = deriveKey(password, salt);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);

    let compressed;
    try {
      compressed = Buffer.concat([decipher.update(encryptedData), decipher.final()]);
    } catch (e) {
      return {
        isValid: false,
        error: 'পাসওয়ার্ড ভুল হয়েছে অথবা ব্যাকআপ ফাইলটির অখণ্ডতা (Integrity) নষ্ট হয়েছে।',
      };
    }

    const computedSha = crypto.createHash('sha256').update(compressed).digest('hex');
    if (computedSha !== header.payloadSha256) {
      return { isValid: false, error: 'SHA-256 চেকসাম অমিল! ফাইলটি পরিবর্তিত হয়েছে।' };
    }

    const uncompressed = zlib.gunzipSync(compressed);
    const payload = JSON.parse(uncompressed.toString('utf8'));

    return {
      isValid: true,
      header,
      recordCounts: payload.recordCounts || {},
      payload,
    };
  } catch (err) {
    return {
      isValid: false,
      error: `যাচাইকরণ ব্যর্থ: ${err.message}`,
    };
  }
}

/**
 * 5. Disaster Recovery: Safe One-Click Restore
 */
function restoreBackup(filePath, password = null) {
  try {
    const verification = verifyBackup(filePath, password);
    if (!verification.isValid) {
      return {
        success: false,
        error: verification.error,
      };
    }

    const payload = verification.payload;
    const backupDir = getBackupDirectory();

    // 1. Create Emergency Pre-Restore Safety Snapshot of Current Data
    try {
      const dbPath = getDbPath();
      if (fs.existsSync(dbPath)) {
        fs.copyFileSync(dbPath, path.join(backupDir, `safety_offline_sync_${Date.now()}.db`));
      }
    } catch (e) {}

    // 2. Restore local sync database safely
    if (payload.sqliteData) {
      try {
        restoreSnapshotSync(payload.sqliteData);
        console.log('[BackupManager] Restored local sync database successfully.');
      } catch (err) {
        console.error('[BackupManager] Failed to restore local sync data:', err.message);
      }
    }

    // 3. Restore Entitlement File
    if (payload.entitlement) {
      try {
        const entitlementPath = path.join(app.getPath('userData'), 'school_entitlement.json');
        fs.writeFileSync(entitlementPath, JSON.stringify(payload.entitlement, null, 2), 'utf8');
      } catch (err) {}
    }

    return {
      success: true,
      restoredPayload: payload,
      recordCounts: payload.recordCounts,
      restoredAt: new Date().toISOString(),
      schoolId: payload.schoolId,
    };
  } catch (err) {
    return {
      success: false,
      error: `রিস্টোর ব্যর্থ: ${err.message}`,
    };
  }
}

/**
 * 6. Automated Backup Watchdog
 */
let scheduledBackupTimer = null;

function initScheduledBackupWatchdog(getWebDataFn = () => ({})) {
  const checkAndRunBackup = () => {
    try {
      const backups = listBackups();
      const lastAutoBackup = backups.find(b => b.isAutomated);
      const now = Date.now();
      const ONE_DAY_MS = 24 * 60 * 60 * 1000;

      if (!lastAutoBackup || (now - new Date(lastAutoBackup.createdAt).getTime()) > ONE_DAY_MS) {
        console.log('[BackupManager] Running scheduled 24h automated backup...');
        const webData = getWebDataFn();
        createBackup({
          schoolId: lastAutoBackup ? lastAutoBackup.schoolId : 'SCH-AUTO',
          isAutomated: true,
          webStorageData: webData,
        });
      }
    } catch (e) {
      console.warn('[BackupManager] Scheduled backup check failed:', e.message);
    }
  };

  // Run on startup after 30 seconds
  setTimeout(checkAndRunBackup, 30000);

  // Check every 4 hours
  scheduledBackupTimer = setInterval(checkAndRunBackup, 4 * 60 * 60 * 1000);
  if (scheduledBackupTimer.unref) {
    scheduledBackupTimer.unref();
  }
}

module.exports = {
  createBackup,
  listBackups,
  verifyBackup,
  restoreBackup,
  initScheduledBackupWatchdog,
  getBackupDirectory,
};

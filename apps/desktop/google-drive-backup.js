const fs = require('fs');
const path = require('path');
const os = require('os');

let app = null;
try {
  const electron = require('electron');
  app = electron.app;
} catch {
  app = {
    getPath: () => path.resolve(process.env.APPDATA || process.cwd(), 'SchoolPro'),
  };
}

const CONFIG_FILE = 'gdrive_backup_config.json';
const DEFAULT_SUBFOLDER = 'SchoolPro Backups';
const MAX_MIRROR_RETENTION = 30;

function getConfigPath() {
  const userDir = app.getPath('userData');
  fs.mkdirSync(userDir, { recursive: true });
  return path.join(userDir, CONFIG_FILE);
}

/**
 * Automatically probes standard Google Drive for Desktop mount paths on Windows/macOS/Linux.
 */
function detectGoogleDriveFolders() {
  const candidates = [];
  const home = os.homedir();

  if (process.platform === 'win32') {
    for (const letter of ['G', 'H', 'I', 'J', 'D', 'E', 'F']) {
      candidates.push(`${letter}:\\My Drive`);
      candidates.push(`${letter}:\\আমার ড্রাইভ`);
    }
    candidates.push(path.join(home, 'Google Drive'));
    candidates.push(path.join(home, 'My Drive'));
  } else if (process.platform === 'darwin') {
    candidates.push(path.join(home, 'Library', 'CloudStorage'));
    candidates.push(path.join(home, 'Google Drive'));
  } else {
    candidates.push(path.join(home, 'Google Drive'));
  }

  const detected = [];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        if (process.platform === 'darwin' && dir.endsWith('CloudStorage')) {
          const entries = fs.readdirSync(dir).filter((e) => e.startsWith('GoogleDrive-'));
          for (const e of entries) {
            const inner = path.join(dir, e, 'My Drive');
            if (fs.existsSync(inner)) detected.push(inner);
          }
          continue;
        }
        detected.push(dir);
      }
    } catch {
      // Ignore permission/unmounted drive errors
    }
  }
  return Array.from(new Set(detected));
}

function getDriveBackupConfig() {
  const cfgPath = getConfigPath();
  let stored = {};
  if (fs.existsSync(cfgPath)) {
    try {
      stored = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) || {};
    } catch {
      stored = {};
    }
  }

  const detectedFolders = detectGoogleDriveFolders();
  const autoTarget = detectedFolders[0]
    ? path.join(detectedFolders[0], DEFAULT_SUBFOLDER)
    : '';

  return {
    enabled: stored.enabled !== false,
    targetFolder: stored.targetFolder || autoTarget,
    isAutoDetected: !stored.targetFolder && Boolean(autoTarget),
    detectedFolders,
    retentionCount: Number(stored.retentionCount) > 0 ? Number(stored.retentionCount) : MAX_MIRROR_RETENTION,
    lastMirrorAt: stored.lastMirrorAt || null,
    lastFileName: stored.lastFileName || null,
    lastStatus: stored.lastStatus || 'idle', // 'idle' | 'synced' | 'folder_missing' | 'error'
    lastError: stored.lastError || null,
  };
}

function saveDriveBackupConfig(patch = {}) {
  const cfgPath = getConfigPath();
  let current = {};
  if (fs.existsSync(cfgPath)) {
    try {
      current = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) || {};
    } catch {
      current = {};
    }
  }

  const next = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(next, null, 2), 'utf8');
  return getDriveBackupConfig();
}

function pruneMirrorFolder(targetFolder, retentionCount = MAX_MIRROR_RETENTION) {
  try {
    const files = fs
      .readdirSync(targetFolder)
      .filter((f) => f.endsWith('.spbackup') && !f.includes('pre_restore_safety'))
      .map((f) => {
        const fullPath = path.join(targetFolder, f);
        return { name: f, path: fullPath, time: fs.statSync(fullPath).mtimeMs };
      })
      .sort((a, b) => b.time - a.time);

    if (files.length > retentionCount) {
      for (const old of files.slice(retentionCount)) {
        fs.unlinkSync(old.path);
      }
    }
  } catch {
    // Non-fatal pruning warning
  }
}

/**
 * Mirrors an encrypted `.spbackup` archive into the configured Google Drive Desktop folder.
 * Works 100% offline; Google Drive for Desktop uploads it automatically whenever online.
 */
function mirrorBackupToGoogleDrive(sourceFilePath) {
  const cfg = getDriveBackupConfig();
  if (!cfg.enabled) {
    return { success: false, skipped: true, status: 'disabled', message: 'Google Drive অটো-মিরর বন্ধ আছে।' };
  }

  if (!sourceFilePath || !fs.existsSync(sourceFilePath)) {
    return { success: false, status: 'error', error: 'সোর্স ব্যাকআপ ফাইলটি পাওয়া যায়নি।' };
  }

  if (!cfg.targetFolder) {
    saveDriveBackupConfig({
      lastStatus: 'folder_missing',
      lastError: 'Google Drive ফোল্ডার পাওয়া যায়নি। অনুগ্রহ করে সেটিংস থেকে ফোল্ডার নির্বাচন করুন।',
    });
    return {
      success: false,
      status: 'folder_missing',
      error: 'Google Drive ফোল্ডার নির্বাচন করা হয়নি (Google Drive for Desktop ইনস্টল করুন বা ফোল্ডার বাছাই করুন)।',
    };
  }

  try {
    fs.mkdirSync(cfg.targetFolder, { recursive: true });
    const fileName = path.basename(sourceFilePath);
    const destPath = path.join(cfg.targetFolder, fileName);
    fs.copyFileSync(sourceFilePath, destPath);
    pruneMirrorFolder(cfg.targetFolder, cfg.retentionCount);

    const nowIso = new Date().toISOString();
    saveDriveBackupConfig({
      lastMirrorAt: nowIso,
      lastFileName: fileName,
      lastStatus: 'synced',
      lastError: null,
    });

    return {
      success: true,
      status: 'synced',
      fileName,
      destPath,
      mirroredAt: nowIso,
      message: `ব্যাকআপ Google Drive ফোল্ডারে কপি হয়েছে (${fileName})। ইন্টারনেট থাকলেই ক্লাউডে সিঙ্ক হবে।`,
    };
  } catch (err) {
    saveDriveBackupConfig({
      lastStatus: 'error',
      lastError: err.message,
    });
    return {
      success: false,
      status: 'error',
      error: err.message,
    };
  }
}

function listDriveMirrorBackups() {
  const cfg = getDriveBackupConfig();
  if (!cfg.targetFolder || !fs.existsSync(cfg.targetFolder)) return [];
  try {
    return fs
      .readdirSync(cfg.targetFolder)
      .filter((f) => f.endsWith('.spbackup'))
      .map((f) => {
        const fullPath = path.join(cfg.targetFolder, f);
        const st = fs.statSync(fullPath);
        return {
          fileName: f,
          filePath: fullPath,
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
        };
      })
      .sort((a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime());
  } catch {
    return [];
  }
}

module.exports = {
  detectGoogleDriveFolders,
  getDriveBackupConfig,
  saveDriveBackupConfig,
  mirrorBackupToGoogleDrive,
  listDriveMirrorBackups,
};

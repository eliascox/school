const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { enqueueSyncMutation, getPendingSyncBatch, getCachedData, cacheData } = require('./sync-db');
const { startAutoSync } = require('./sync-service');
const { generateHardwareFingerprint } = require('./hardware-fingerprint');
const {
  checkForUpdates,
  downloadAndVerifyUpdate,
  applyUpdateAndRestart,
  getElectronUpdater,
  initNativeAutoUpdater,
} = require('./auto-updater');
const { initClockIntegrity, verifyAndResetClock, getClockStatus } = require('./clock-watchdog');
const {
  createBackup,
  listBackups,
  verifyBackup,
  restoreBackup,
  getBackupDirectory,
} = require('./backup-manager');
const {
  getDriveBackupConfig,
  saveDriveBackupConfig,
  mirrorBackupToGoogleDrive,
  listDriveMirrorBackups,
} = require('./google-drive-backup');
const { loadSavedLicenseStatus, installLicense } = require('./license-verifier');
const { startLocalServer } = require('./local-server');

let mainWindow = null;
let localServerHandle = null;
let quitBackupDone = false;

// Ensure only ONE SchoolPro Desktop instance runs at a time
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getStaticWebDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'web-out');
  }
  return path.join(__dirname, '../web/out');
}

async function createWindow() {
  const iconPath = path.join(__dirname, 'build', 'icon.ico');
  const win = new BrowserWindow({
    width: 1366,
    height: 868,
    minWidth: 1024,
    minHeight: 700,
    title: 'SchoolPro — অফলাইন স্কুল ম্যানেজমেন্ট সিস্টেম',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow = win;
  win.on('closed', () => {
    mainWindow = null;
  });

  // Open external links (https://...) in the user's default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
      return { action: 'allow' };
    }
    shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });

  // Load via internal loopback HTTP server (far more reliable than file://)
  let startUrl = process.env.ELECTRON_START_URL;
  if (!startUrl) {
    try {
      const staticDir = getStaticWebDir();
      localServerHandle = await startLocalServer(staticDir);
      startUrl = `${localServerHandle.url}/dashboard/`;
    } catch (err) {
      console.warn('[Main] Local HTTP server fallback to file://:', err.message);
      startUrl = `file://${path.join(getStaticWebDir(), 'index.html')}`;
    }
  }

  await win.loadURL(startUrl);
  win.setMenuBarVisibility(false);
}

/**
 * Pulls live localStorage keys (`sms_*`) from the active renderer window so automated
 * backups inside `.spbackup` contain 100% of school records (not empty objects).
 */
async function collectRendererWebData() {
  if (!mainWindow || mainWindow.isDestroyed()) return {};
  try {
    return await mainWindow.webContents.executeJavaScript(
      `(() => {
        try {
          const out = {};
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && (k.startsWith('sms_') || k.startsWith('school_'))) {
              out[k] = localStorage.getItem(k);
            }
          }
          return out;
        } catch {
          return {};
        }
      })()`,
      true,
    );
  } catch {
    return {};
  }
}

async function runFullAutomatedBackup(reason = 'scheduled') {
  try {
    const webStorageData = await collectRendererWebData();
    const schoolId = (() => {
      try {
        const s = JSON.parse(webStorageData.sms_school_settings || '{}');
        return s.eiin || 'SCH-AUTO';
      } catch {
        return 'SCH-AUTO';
      }
    })();
    return createBackup({
      schoolId,
      isAutomated: true,
      webStorageData,
      reason,
    });
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function getHardwareFpSafe() {
  try {
    return generateHardwareFingerprint().fingerprint;
  } catch {
    return 'HW-FALLBACK-0000-0000';
  }
}

if (gotLock) {
  app.whenReady().then(async () => {
    await createWindow();

    // 1. Hardware Fingerprint & Offline License Verification IPC
    ipcMain.handle('get-hardware-info', async () => {
      try {
        return generateHardwareFingerprint();
      } catch {
        return {
          fingerprint: 'HW-FALLBACK-0000-0000',
          rawHash: '0000',
          deviceName: 'Unknown-PC',
          platform: process.platform,
          cpuModel: 'Unknown-CPU',
        };
      }
    });

    ipcMain.handle('get-offline-license-status', async () => {
      const clock = getClockStatus();
      return loadSavedLicenseStatus({
        deviceFingerprint: getHardwareFpSafe(),
        isClockTampered: clock.isClockTampered,
      });
    });

    ipcMain.handle('install-offline-license', async (_event, rawInput) => {
      const clock = getClockStatus();
      return installLicense(rawInput, {
        deviceFingerprint: getHardwareFpSafe(),
        isClockTampered: clock.isClockTampered,
      });
    });

    ipcMain.handle('pick-and-install-license-file', async () => {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'অফলাইন লাইসেন্স ফাইল (.splicense) নির্বাচন করুন',
        filters: [{ name: 'SchoolPro License', extensions: ['splicense', 'json', 'txt'] }],
        properties: ['openFile'],
      });
      if (res.canceled || !res.filePaths[0]) return { canceled: true };
      const raw = fs.readFileSync(res.filePaths[0], 'utf8');
      const clock = getClockStatus();
      return installLicense(raw, {
        deviceFingerprint: getHardwareFpSafe(),
        isClockTampered: clock.isClockTampered,
      });
    });

    // Legacy Entitlement Storage IPC
    const getLicenseFilePath = () => path.join(app.getPath('userData'), 'school_entitlement.json');
    ipcMain.handle('save-license-file', async (_event, data) => {
      try {
        const filePath = getLicenseFilePath();
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
        return { success: true };
      } catch (err) {
        return { success: false, error: err.message };
      }
    });
    ipcMain.handle('load-license-file', async () => {
      try {
        const filePath = getLicenseFilePath();
        if (!fs.existsSync(filePath)) return null;
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
      } catch {
        return null;
      }
    });

    // 2. Offline Two-Way Sync Engine IPC
    ipcMain.handle('enqueue-sync-mutation', async (_event, item) => enqueueSyncMutation(item));
    ipcMain.handle('get-pending-sync-batch', async (_event, limit) => getPendingSyncBatch(limit));
    ipcMain.handle('get-cached-data', async (_event, key) => getCachedData(key));
    ipcMain.handle('set-cached-data', async (_event, { key, value }) => cacheData(key, value));
    ipcMain.on('start-two-way-sync', (_event, config) => startAutoSync(config));
    ipcMain.on('start-sync-engine', (_event, token) =>
      startAutoSync({ schoolId: 'SCH-106184', deviceFingerprint: getHardwareFpSafe(), token }),
    );

    // 3. Auto-Update IPC (electron-updater + GitHub Releases)
    ipcMain.handle('get-app-version', async () => app.getVersion());
    ipcMain.handle('check-for-updates', async (_event, cfg = {}) => {
      const updater = getElectronUpdater();
      if (updater && app.isPackaged) {
        try {
          const result = await updater.checkForUpdates();
          return {
            success: true,
            hasUpdate: Boolean(result?.updateInfo?.version && result.updateInfo.version !== app.getVersion()),
            version: result?.updateInfo?.version || app.getVersion(),
          };
        } catch (err) {
          return { success: false, hasUpdate: false, message: err?.message || 'ইন্টারনেট সংযোগ নেই।' };
        }
      }
      return checkForUpdates(cfg.currentVersion || app.getVersion(), cfg.schoolId || 'SCH-DEFAULT');
    });

    ipcMain.handle('download-update', async (_event, cfg = {}) => {
      const updater = getElectronUpdater();
      if (updater && app.isPackaged && !cfg.manifest) {
        try {
          await updater.downloadUpdate();
          return { success: true };
        } catch (err) {
          return { success: false, error: err?.message || 'ডাউনলোড ব্যর্থ হয়েছে।' };
        }
      }
      return downloadAndVerifyUpdate(cfg.manifest, cfg.publicKeyPem);
    });

    ipcMain.handle('apply-update', async (_event, filePath) => {
      // Take an emergency safety backup before restarting to install an update
      await runFullAutomatedBackup('pre_update');
      applyUpdateAndRestart(filePath);
    });

    initNativeAutoUpdater(() => mainWindow);

    // 4. Clock-Tampering & Security Watchdog IPC
    initClockIntegrity((lastKnownUtc, currentUtc) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('clock-tampered', { lastKnownUtc, currentUtc });
      }
    });
    ipcMain.handle('verify-and-reset-clock', async () => verifyAndResetClock());
    ipcMain.handle('get-clock-status', async () => getClockStatus());

    // 5. Encrypted Backup & Google Drive Desktop Mirror IPC
    ipcMain.handle('create-local-backup', async (_event, options = {}) => {
      const webData =
        options.webStorageData && Object.keys(options.webStorageData).length > 0
          ? options.webStorageData
          : await collectRendererWebData();
      return createBackup({ ...options, webStorageData: webData });
    });
    ipcMain.handle('list-local-backups', async () => listBackups());
    ipcMain.handle('verify-backup-archive', async (_event, { filePath, password }) =>
      verifyBackup(filePath, password),
    );
    ipcMain.handle('restore-local-backup', async (_event, { filePath, password }) =>
      restoreBackup(filePath, password),
    );
    ipcMain.handle('get-backup-directory', async () => getBackupDirectory());
    ipcMain.handle('get-user-data-path', async () => app.getPath('userData'));
    ipcMain.handle('open-local-folder', async (_event, targetPath) => {
      const dir = targetPath && fs.existsSync(targetPath) ? targetPath : getBackupDirectory();
      await shell.openPath(dir);
      return { success: true, path: dir };
    });

    ipcMain.handle('get-gdrive-backup-config', async () => ({
      ...getDriveBackupConfig(),
      mirroredFiles: listDriveMirrorBackups().slice(0, 10),
    }));
    ipcMain.handle('save-gdrive-backup-config', async (_event, patch) =>
      saveDriveBackupConfig(patch),
    );
    ipcMain.handle('pick-gdrive-folder', async () => {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Google Drive ব্যাকআপ ফোল্ডার নির্বাচন করুন (যেমন: G:\\My Drive\\SchoolPro Backups)',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths[0]) return { canceled: true };
      const updated = saveDriveBackupConfig({ targetFolder: res.filePaths[0], enabled: true });
      return { canceled: false, config: updated };
    });
    ipcMain.handle('mirror-latest-to-gdrive', async () => {
      const list = listBackups();
      if (!list[0]) {
        const fresh = await runFullAutomatedBackup('manual_mirror');
        return fresh;
      }
      return mirrorBackupToGoogleDrive(list[0].filePath);
    });

    // 24h automated full backup + Google Drive mirror (30s after startup & every 4h check)
    const checkAndRunFullBackup = async () => {
      const backups = listBackups();
      const lastAuto = backups.find((b) => b.isAutomated);
      const ONE_DAY_MS = 24 * 60 * 60 * 1000;
      if (!lastAuto || Date.now() - new Date(lastAuto.createdAt).getTime() > ONE_DAY_MS) {
        await runFullAutomatedBackup('scheduled_24h');
      }
    };
    setTimeout(checkAndRunFullBackup, 30000);
    const autoBackupTimer = setInterval(checkAndRunFullBackup, 4 * 60 * 60 * 1000);
    if (autoBackupTimer.unref) autoBackupTimer.unref();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', async (e) => {
    if (!quitBackupDone && mainWindow && !mainWindow.isDestroyed()) {
      const list = listBackups();
      const lastBackup = list[0];
      const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
      if (!lastBackup || Date.now() - new Date(lastBackup.createdAt).getTime() > SIX_HOURS_MS) {
        e.preventDefault();
        quitBackupDone = true;
        await runFullAutomatedBackup('before_quit');
        app.quit();
        return;
      }
    }
    if (localServerHandle) {
      localServerHandle.close().catch(() => {});
      localServerHandle = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

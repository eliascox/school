const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
let app = null;
try {
  const electron = require('electron');
  app = electron.app;
} catch (e) {
  app = {
    getPath: () => path.resolve(process.env.APPDATA || process.cwd(), 'SchoolPro'),
    quit: () => process.exit(0)
  };
}
const { spawn } = require('child_process');

const API_BASE_URL = process.env.API_URL || 'https://baraitalihs.vercel.app';

let autoUpdaterInstance = null;
function getElectronUpdater() {
  if (autoUpdaterInstance) return autoUpdaterInstance;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdaterInstance = autoUpdater;
    return autoUpdater;
  } catch {
    return null;
  }
}

const GITHUB_RELEASES_API = process.env.SCHOOLPRO_UPDATE_MANIFEST_URL || 'https://api.github.com/repos/eliascox/school/releases/latest';

function isNewerVersion(remoteVer, localVer) {
  const toParts = (v) => String(v || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const a = toParts(remoteVer);
  const b = toParts(localVer);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return false;
}

/**
 * 1. Check for Software Updates via configured manifest URL or GitHub Releases API
 * (replaces dead `/api/v1/updates/check`). Note: private GitHub repos return 404 without auth.
 */
async function checkForUpdates(currentVersion = '1.0.0') {
  try {
    const parsedUrl = new URL(GITHUB_RELEASES_API);
    const client = parsedUrl.protocol === 'https:' ? https : http;

    return await new Promise((resolve) => {
      const req = client.request(
        {
          hostname: parsedUrl.hostname,
          port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
          path: `${parsedUrl.pathname}${parsedUrl.search}`,
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': `SchoolPro-Desktop/${currentVersion}`,
          },
          timeout: 10000,
        },
        (res) => {
          let rawData = '';
          res.on('data', (chunk) => (rawData += chunk));
          res.on('end', () => {
            if (res.statusCode === 404) {
              return resolve({
                success: false,
                hasUpdate: false,
                message: 'আপডেট রিলিজ পাওয়া যায়নি (রিপোজিটরি Private হলে পাবলিক রিলিজ URL বা manifest ব্যবহার করুন)।',
              });
            }
            if (res.statusCode !== 200) {
              return resolve({
                success: false,
                hasUpdate: false,
                message: `আপডেট সার্ভার HTTP ${res.statusCode} রিটার্ন করেছে।`,
              });
            }
            try {
              const data = JSON.parse(rawData);
              const remoteVersion = String(data.version || data.tag_name || '').replace(/^v/i, '').trim();
              if (!remoteVersion) {
                return resolve({ success: false, hasUpdate: false, message: 'ভার্সন তথ্য পাওয়া যায়নি।' });
              }
              const exeAsset = Array.isArray(data.assets)
                ? data.assets.find((a) => String(a.name || '').toLowerCase().endsWith('.exe'))
                : null;
              return resolve({
                success: true,
                hasUpdate: isNewerVersion(remoteVersion, currentVersion),
                version: remoteVersion,
                downloadUrl: data.downloadUrl || exeAsset?.browser_download_url || '',
                sha256: data.sha256 || '',
                signature: data.signature || '',
                releaseNotes: data.releaseNotes || data.body || '',
              });
            } catch {
              return resolve({ success: false, hasUpdate: false, message: 'আপডেট ম্যানিফেস্ট পার্স করা যায়নি।' });
            }
          });
        },
      );

      req.on('timeout', () => {
        req.destroy();
        resolve({ success: false, hasUpdate: false, message: 'আপডেট সার্ভার টাইমআউট হয়েছে।' });
      });
      req.on('error', (err) => {
        resolve({ success: false, hasUpdate: false, message: err.message });
      });
      req.end();
    });
  } catch (err) {
    return { success: false, hasUpdate: false, message: err.message };
  }
}

/**
 * 2. Download and Cryptographically Verify Update Package
 * Checks SHA-256 Checksum and Ed25519 Digital Signature
 */
async function downloadAndVerifyUpdate(manifest, publicKeyPem, onProgress = null) {
  const downloadDir = path.join(app.getPath('userData'), 'updates');
  fs.mkdirSync(downloadDir, { recursive: true });

  const version = manifest.version || manifest.versionNumber || 'latest';
  const targetFileName = `SchoolPro-Update-${version}.exe`;
  const targetFilePath = path.join(downloadDir, targetFileName);

  console.log(`[AutoUpdater] Initiating download of ${version} from ${manifest.downloadUrl}...`);

  return new Promise((resolve, reject) => {
    if (!manifest.downloadUrl || !/^https?:\/\//i.test(manifest.downloadUrl)) {
      return reject(new Error('বৈধ HTTP/HTTPS ডাউনলোড URL পাওয়া যায়নি।'));
    }

    const expectedSha256 = (manifest.sha256 || manifest.packageSha256 || '').toUpperCase();
    if (!expectedSha256) {
      return reject(new Error('আপডেট ম্যানিফেস্টে SHA-256 চেকসাম অনুপস্থিত (নিরাপত্তার স্বার্থে বাতিল)।'));
    }

    const safeUnlink = () => {
      try {
        if (fs.existsSync(targetFilePath)) fs.unlinkSync(targetFilePath);
      } catch {
        // ignore
      }
    };

    const doDownload = (downloadUrl, redirectsLeft = 5) => {
      const client = downloadUrl.startsWith('https') ? https : http;
      const req = client.get(downloadUrl, (response) => {
        // Follow 301/302/307/308 redirects (required for GitHub Releases!)
        if ([301, 302, 307, 308].includes(response.statusCode) && response.headers.location) {
          response.resume();
          if (redirectsLeft <= 0) {
            return reject(new Error('অতিরিক্ত HTTP রিডাইরেক্ট হয়েছে।'));
          }
          const nextUrl = new URL(response.headers.location, downloadUrl).toString();
          return doDownload(nextUrl, redirectsLeft - 1);
        }

        if (response.statusCode !== 200) {
          response.resume();
          safeUnlink();
          return reject(new Error(`Download failed with HTTP ${response.statusCode}`));
        }

        const fileStream = fs.createWriteStream(targetFilePath);
        const hash = crypto.createHash('sha256');
        const totalBytes = parseInt(response.headers['content-length'] || '0', 10);
        let downloadedBytes = 0;

        response.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          hash.update(chunk);
          if (onProgress && totalBytes > 0) {
            onProgress(Math.round((downloadedBytes / totalBytes) * 100));
          }
        });

        response.pipe(fileStream);

        fileStream.on('error', (err) => {
          safeUnlink();
          reject(err);
        });

        fileStream.on('finish', () => {
          fileStream.close(() => {
            const actualSha256 = hash.digest('hex').toUpperCase();

            // Integrity Check 1: SHA-256 (fail-closed)
            if (actualSha256 !== expectedSha256) {
              safeUnlink();
              return reject(new Error('SHA-256 integrity check failed. The package may be corrupted or tampered.'));
            }

            // Integrity Check 2: Ed25519 Asymmetric Signature (strictly fail-closed!)
            const signature = manifest.signature || manifest.signatureBase64;
            if (!signature) {
              safeUnlink();
              return reject(new Error('আপডেট ম্যানিফেস্টে Ed25519 ডিজিটাল সিগনেচার অনুপস্থিত (fail-closed)।'));
            }
            if (!publicKeyPem) {
              safeUnlink();
              return reject(new Error('Ed25519 পাবলিক কী অনুপস্থিত — আপডেট যাচাই করা সম্ভব নয়!'));
            }
            try {
              const signatureBuffer = Buffer.from(signature, 'base64');
              const isSignatureValid = crypto.verify(
                null,
                Buffer.from(actualSha256.toLowerCase(), 'utf8'),
                publicKeyPem,
                signatureBuffer,
              );
              if (!isSignatureValid) {
                safeUnlink();
                return reject(new Error('Ed25519 digital signature verification failed. Untrusted release authority!'));
              }
            } catch (sigErr) {
              safeUnlink();
              return reject(new Error(`Ed25519 signature verification failed closed: ${sigErr.message}`));
            }

            resolve({
              success: true,
              filePath: targetFilePath,
              verified: true,
              sha256: actualSha256,
            });
          });
        });
      });

      req.on('error', (err) => {
        safeUnlink();
        reject(err);
      });
    };

    doDownload(manifest.downloadUrl);
  });
}

/**
 * 3. Apply Update and Restart
 * Launches the Inno Setup installer with silent flag or user prompt, then closes the current app
 */
function applyUpdateAndRestart(installerPath) {
  console.log(`[AutoUpdater] Launching update installer: ${installerPath}`);
  const updater = getElectronUpdater();
  if (!installerPath && updater) {
    updater.quitAndInstall(false, true);
    return;
  }

  // NSIS silent update flag (`/S`) compatible with electron-builder NSIS installers
  const child = spawn(installerPath, ['/S'], {
    detached: true,
    stdio: 'ignore',
  });

  child.unref();

  // Gracefully quit current application
  app.quit();
}

/**
 * Wires electron-updater events cleanly to the renderer window (GitHub Releases `eliascox/school`).
 * Never throws or blocks when the PC is offline.
 */
function initNativeAutoUpdater(getMainWindow) {
  const updater = getElectronUpdater();
  if (!updater || !app.isPackaged) {
    return { active: false, reason: 'Updates are checked only in packaged desktop builds.' };
  }

  const sendStatus = (payload) => {
    const win = getMainWindow?.();
    if (win && !win.isDestroyed()) {
      win.webContents.send('update-status', payload);
    }
  };

  updater.on('checking-for-update', () => sendStatus({ state: 'checking' }));
  updater.on('update-available', (info) => sendStatus({ state: 'available', version: info?.version, releaseNotes: info?.releaseNotes }));
  updater.on('update-not-available', (info) => sendStatus({ state: 'up_to_date', version: info?.version }));
  updater.on('download-progress', (progress) => sendStatus({ state: 'downloading', percent: Math.round(progress?.percent || 0) }));
  updater.on('update-downloaded', (info) => sendStatus({ state: 'downloaded', version: info?.version }));
  updater.on('error', (err) => sendStatus({ state: 'offline_or_error', message: err?.message || 'অফলাইন বা সার্ভার পাওয়া যায়নি।' }));

  const safeCheck = () => {
    updater.checkForUpdates().catch(() => {});
  };

  // Silent check 15s after launch and every 6 hours
  setTimeout(safeCheck, 15000);
  const timer = setInterval(safeCheck, 6 * 60 * 60 * 1000);
  if (timer.unref) timer.unref();

  return { active: true };
}

module.exports = {
  checkForUpdates,
  downloadAndVerifyUpdate,
  applyUpdateAndRestart,
  getElectronUpdater,
  initNativeAutoUpdater,
};

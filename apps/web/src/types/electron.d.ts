export interface ElectronHardwareInfo {
  fingerprint: string;
  rawHash: string;
  deviceName: string;
  platform: string;
  cpuModel: string;
}

export interface OfflineLicenseStatus {
  valid: boolean;
  status:
    | 'ACTIVE'
    | 'EXPIRING_SOON'
    | 'EXPIRED_READ_ONLY'
    | 'CLOCK_TAMPERED'
    | 'UNLICENSED'
    | 'INVALID_FORMAT'
    | 'PUBLIC_KEY_MISSING'
    | 'INVALID_SIGNATURE'
    | 'DEVICE_MISMATCH'
    | 'INVALID_EXPIRY';
  readOnly: boolean;
  daysRemaining?: number;
  message: string;
  payload?: {
    schoolId: string;
    schoolName: string;
    deviceFingerprint: string;
    plan: string;
    issuedAt: string;
    expiresAt: string;
    maxStudents?: number;
    modules?: string[];
  };
  canceled?: boolean;
}

export interface GoogleDriveBackupConfig {
  enabled: boolean;
  targetFolder: string;
  isAutoDetected: boolean;
  detectedFolders: string[];
  retentionCount: number;
  lastMirrorAt: string | null;
  lastFileName: string | null;
  lastStatus: 'idle' | 'synced' | 'folder_missing' | 'error';
  lastError: string | null;
  mirroredFiles?: Array<{
    fileName: string;
    filePath: string;
    sizeBytes: number;
    modifiedAt: string;
  }>;
}

export interface DesktopUpdateStatusEvent {
  state: 'checking' | 'available' | 'up_to_date' | 'downloading' | 'downloaded' | 'offline_or_error';
  version?: string;
  percent?: number;
  message?: string;
  releaseNotes?: unknown;
}

export interface ElectronAPI {
  isDesktop?: boolean;
  getAppVersion?: () => Promise<string>;
  getUserDataPath?: () => Promise<string>;
  openLocalFolder?: (targetPath?: string) => Promise<{ success: boolean; path: string }>;

  // Hardware Fingerprint & Offline Ed25519 License Bridge
  getHardwareFingerprint: () => Promise<ElectronHardwareInfo>;
  getOfflineLicenseStatus?: () => Promise<OfflineLicenseStatus>;
  installOfflineLicense?: (rawInput: string) => Promise<OfflineLicenseStatus>;
  pickAndInstallLicenseFile?: () => Promise<OfflineLicenseStatus>;
  saveLicenseFile: (data: any) => Promise<{ success: boolean; error?: string }>;
  loadLicenseFile: () => Promise<any>;

  // Two-Way Sync Engine Bridge
  enqueueSyncMutation: (item: any) => Promise<any>;
  getPendingSyncBatch: (limit?: number) => Promise<any[]>;
  startTwoWaySync: (config: { schoolId: string; deviceFingerprint: string; token?: string }) => void;

  // Auto-Update Bridge
  checkForUpdates: (config: { currentVersion: string; schoolId: string }) => Promise<any>;
  downloadUpdate: (config: { manifest?: any; publicKeyPem?: string }) => Promise<any>;
  applyUpdate: (filePath?: string) => Promise<void>;
  onUpdateStatus?: (callback: (data: DesktopUpdateStatusEvent) => void) => () => void;

  // Clock-Tampering & Security Watchdog Bridge
  verifyAndResetClock?: () => Promise<{ success: boolean; isTampered: boolean; message: string }>;
  getClockStatus?: () => Promise<{ isClockTampered: boolean; lastKnownUtc: number; currentUtc: number }>;
  onClockTampered?: (callback: (data: { lastKnownUtc: number; currentUtc: number }) => void) => () => void;

  // Backup, Disaster Recovery & Google Drive Desktop Mirror Bridge
  createLocalBackup?: (options: { schoolId?: string; password?: string; webStorageData?: any; isAutomated?: boolean }) => Promise<any>;
  listLocalBackups?: () => Promise<any[]>;
  verifyBackupArchive?: (filePath: string, password?: string) => Promise<any>;
  restoreLocalBackup?: (filePath: string, password?: string) => Promise<any>;
  getBackupDirectory?: () => Promise<string>;
  getGoogleDriveBackupConfig?: () => Promise<GoogleDriveBackupConfig>;
  saveGoogleDriveBackupConfig?: (patch: Partial<GoogleDriveBackupConfig>) => Promise<GoogleDriveBackupConfig>;
  pickGoogleDriveFolder?: () => Promise<{ canceled: boolean; config?: GoogleDriveBackupConfig }>;
  mirrorLatestToGoogleDrive?: () => Promise<any>;

  // Local Key-Value Storage
  getCachedData: (key: string) => Promise<any>;
  setCachedData: (key: string, value: any) => Promise<any>;

  // Legacy fallback
  queueOfflineAction: (endpoint: string, method: string, payload: any) => Promise<any>;
  startSyncEngine: (token: string) => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

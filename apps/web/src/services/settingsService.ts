export type CustomPngBorder = {
  id: string;
  name: string;
  url: string;
};

export type PadHeaderStyle = 'classic' | 'modern' | 'minimal' | 'dual_logo' | 'simple_clean';

export interface CommitteeMember {
  id: string;
  name: string;
  role: string;
  joiningDate?: string;
  tenure?: string;
  phone?: string;
  email?: string;
  photo?: string;
  badgeColor?: string;
  facebook?: string;
  linkedin?: string;
  bio?: string;
  order?: number;
}

// ─── NO HARDCODED COMMITTEE MEMBERS ────────────────────────────────────────
// All committee members must be added via Settings → Managing Committee panel.
export const DEFAULT_COMMITTEE_MEMBERS: CommitteeMember[] = [];

export type PadMargins = {
  top: number;    // inches, e.g. 1.2
  left: number;   // inches, default 1.4
  right: number;  // inches, default 0.5
  bottom: number; // inches, default 0.5
};

export interface AutoPadDesignConfig {
  titleText?: string;
  titleTextEn?: string;
  titleColor: string;
  titleSizePx: number;
  addressLine?: string;
  addressLineEn?: string;
  schoolCode?: string;
  eiinText?: string;
  estdText?: string;
  emailText?: string;
  phoneText?: string;
  refLabel: string;
  refLabelEn?: string;
  dateLabel: string;
  dateLabelEn?: string;
  showDateBoxes: boolean;
  refDateFillMode: 'auto' | 'manual_blank';
  showLogo: boolean;
  logoSizeMm: number;
  logoLeftMm: number;
  logoTopMm: number;
  showDoubleRule: boolean;
  ruleFullBleed: boolean;
  showWatermark: boolean;
  watermarkSizeMm: number;
  watermarkOpacity: number;
}

export const DEFAULT_AUTO_PAD_CONFIG: AutoPadDesignConfig = {
  titleText: '',
  titleTextEn: '',
  titleColor: '#0E5CAD',
  titleSizePx: 26,
  addressLine: '',
  addressLineEn: '',
  schoolCode: '',
  eiinText: '',
  estdText: '',
  emailText: '',
  phoneText: '',
  refLabel: 'সূত্র:',
  refLabelEn: 'Ref:',
  dateLabel: 'তারিখ:',
  dateLabelEn: 'Date:',
  showDateBoxes: true,
  refDateFillMode: 'auto',
  showLogo: true,
  logoSizeMm: 23,
  logoLeftMm: 28,
  logoTopMm: 10,
  showDoubleRule: true,
  ruleFullBleed: true,
  showWatermark: true,
  watermarkSizeMm: 112,
  watermarkOpacity: 0.07,
};

export type SchoolSettings = {
  schoolName: string;
  schoolNameEn?: string;
  schoolLogo: string;
  schoolPhoto?: string;
  customBorderPng?: string;
  customBorders?: CustomPngBorder[];
  selectedBorderId?: string;
  address: string;
  addressEn?: string;
  schoolCode?: string;
  eiin: string;
  estdYear: string;
  principalName: string;
  principalNameEn?: string;
  principalTitle: string;
  principalTitleEn?: string;
  classTeacherTitle: string;
  classTeacherTitleEn?: string;
  guardianTitle: string;
  guardianTitleEn?: string;
  clientUpdatedAt?: number;
  showWatermark: boolean;
  watermarkText: string;
  watermarkOpacity: number;
  phone: string;
  email: string;
  website: string;
  apiBackendUrl?: string;
  showClassSelection: boolean;
  showSectionSelection: boolean;
  showRollInput: boolean;
  language?: 'bn' | 'en';
  theme?: 'light' | 'dark';
  onlineAdmissionEnabled?: boolean;

  // 📜 Official School Pad Template (Auto Vector, Uploaded PDF/Image, or Pre-printed)
  uploadedPadTemplateUrl?: string;
  uploadedPadTemplateUrlEn?: string;
  uploadedPadType?: 'image' | 'pdf';
  uploadedPadFileName?: string;
  uploadedPadFileSize?: number;
  uploadedPadUpdatedAt?: number;
  activePadMode?: 'auto' | 'uploaded' | 'preprinted';
  autoPadConfig?: Partial<AutoPadDesignConfig>;
  padMargins?: PadMargins;
  padHeaderFields?: PadHeaderFieldsConfig;
  padFontSize?: number;
  padLineHeight?: number;
  padSignatureGap?: number;
  padRefPrefix?: string;
  principalSignature?: string; // ✍️ Optional transparent PNG/WebP signature for auto-stamping on Pad Notices & Certificates

  // 👥 Managing Committee Members
  committeeMembers?: CommitteeMember[];
};

export interface PadHeaderFieldsConfig {
  placement: 'pad_header_boxes' | 'inline_below' | 'hide_ref_date';
  refTopMm: number;
  refLeftMm: number;
  dateTopMm: number;
  dateLeftMm: number;
  dayWidthMm: number;
  monthWidthMm: number;
  yearWidthMm: number;
  boxHeightMm: number;
  boxGapMm: number;
  fontSizePx: number;
}

export const DEFAULT_PAD_HEADER_FIELDS: PadHeaderFieldsConfig = {
  placement: 'pad_header_boxes',
  refTopMm: 46.8,
  refLeftMm: 46.5,
  dateTopMm: 46.7,
  dateLeftMm: 171.0,
  dayWidthMm: 9.3,
  monthWidthMm: 9.5,
  yearWidthMm: 14.0,
  boxHeightMm: 7.2,
  boxGapMm: 0.2,
  fontSizePx: 12.5,
};

export const DEFAULT_PAD_MARGINS: PadMargins = {
  top: 2.4,     // Starts cleanly below the pad's সূত্র: & তারিখ: [][][] header bar
  left: 0.75,   // 0.75 inches left margin
  right: 0.75,  // 0.75 inches right margin
  bottom: 0.9,  // 0.9 inches bottom space for footer
};

const DEFAULT_SETTINGS: SchoolSettings = {
  schoolName: '',  // ← Set in Settings → এখানে প্রতিষ্ঠানের নাম দিন
  schoolNameEn: '',
  schoolLogo: '',  // ← Empty by default; dynamically falls back to institutional crest or uploaded logo
  schoolPhoto: '/school-campus.jpg',
  customBorderPng: '',
  customBorders: [],
  selectedBorderId: '',
  address: '',  // ← Set in Settings
  addressEn: '',
  eiin: '',  // ← Set in Settings
  estdYear: '',  // ← Set in Settings (loaded dynamically from Cloud Firestore)
  principalName: '',  // ← Set in Settings
  principalNameEn: '',
  principalTitle: 'প্রধান শিক্ষক',
  principalTitleEn: 'Headmaster',
  classTeacherTitle: 'শ্রেণি শিক্ষকের স্বাক্ষর',
  guardianTitle: 'অভিভাবকের স্বাক্ষর',
  showWatermark: true,
  watermarkText: '',  // ← Synced from schoolName
  watermarkOpacity: 0.03,
  phone: '',  // ← Set in Settings
  email: '',  // ← Set in Settings
  website: '',  // ← Set in Settings
  showClassSelection: true,
  showSectionSelection: true,
  showRollInput: true,
  language: 'bn',
  onlineAdmissionEnabled: true,

  // 📜 Default School Pad Values
  schoolCode: '',
  uploadedPadTemplateUrl: '',
  uploadedPadType: 'image',
  uploadedPadFileName: '',
  uploadedPadFileSize: 0,
  activePadMode: 'auto',
  autoPadConfig: DEFAULT_AUTO_PAD_CONFIG,
  padMargins: DEFAULT_PAD_MARGINS,
  padHeaderFields: DEFAULT_PAD_HEADER_FIELDS,
  padFontSize: 14,
  padLineHeight: 2.1,
  padSignatureGap: 2.5,
  padRefPrefix: 'স্মারক নং: ব.উ.বি/',
  principalSignature: '',
  committeeMembers: DEFAULT_COMMITTEE_MEMBERS,
};

const STORAGE_KEY = 'sms_school_settings';
const STORAGE_KEY_LOGO = 'sms_school_logo_master';
const STORAGE_KEY_PAD = 'sms_school_pad_master';
const SETTINGS_LOCAL_UPDATED_AT_KEY = 'sms_settings_local_updated_at';
const SETTINGS_PENDING_CLOUD_SYNC_KEY = 'sms_settings_pending_cloud_sync';
const IDB_NAME = 'sms_persistent_vault';
const IDB_STORE = 'app_state';

export function extractSettingsTimestampMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (val && typeof val === 'object') {
    const anyVal = val as { toMillis?: () => number; seconds?: number };
    if (typeof anyVal.toMillis === 'function') {
      const ms = anyVal.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof anyVal.seconds === 'number' && Number.isFinite(anyVal.seconds)) {
      return anyVal.seconds * 1000;
    }
  }
  if (typeof val === 'string' && val.trim()) {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function getLocalSettingsUpdatedAt(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(SETTINGS_LOCAL_UPDATED_AT_KEY);
    const num = Number(raw || 0);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function isSettingsPendingCloudSync(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(SETTINGS_PENDING_CLOUD_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

export function markSettingsPendingCloudSync(pending: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (pending) {
      localStorage.setItem(SETTINGS_PENDING_CLOUD_SYNC_KEY, '1');
    } else {
      localStorage.removeItem(SETTINGS_PENDING_CLOUD_SYNC_KEY);
    }
  } catch {
    // Ignore storage restriction
  }
}

/**
 * Prevents stale Cloud Firestore settings snapshots from overwriting newer local edits.
 */
export function shouldApplyCloudSettings(
  local: Partial<SchoolSettings> | null | undefined,
  cloud: (Partial<SchoolSettings> & { updatedAt?: unknown }) | null | undefined,
  localUpdatedAtMs: number = getLocalSettingsUpdatedAt(),
  pendingSync: boolean = isSettingsPendingCloudSync(),
): boolean {
  if (!cloud || (!cloud.schoolName && !cloud.schoolLogo && !cloud.schoolNameEn && !cloud.principalName)) {
    return false;
  }
  const hasMeaningfulLocal = Boolean(
    local?.schoolName?.trim() ||
    local?.schoolNameEn?.trim() ||
    local?.schoolLogo?.trim() ||
    local?.principalName?.trim()
  );
  if (!hasMeaningfulLocal) return true;
  if (pendingSync) return false;

  const cloudTs = Math.max(
    extractSettingsTimestampMs(cloud.clientUpdatedAt),
    extractSettingsTimestampMs((cloud as any).updatedAt),
  );
  if (localUpdatedAtMs > 0 && cloudTs > 0 && localUpdatedAtMs >= cloudTs) {
    return false;
  }
  if (localUpdatedAtMs > 0 && cloudTs === 0) {
    return false;
  }
  return true;
}

type PadVaultEntry = {
  url: string;
  padType?: 'image' | 'pdf';
  fileName?: string;
  fileSize?: number;
  updatedAt?: number;
};

let inMemoryPadVault: PadVaultEntry | null = null;

function persistSettingsSafely(next: SchoolSettings): void {
  if (typeof window === 'undefined') return;

  // Always persist to IndexedDB vault first (survives localStorage quota limits)
  if (next.uploadedPadTemplateUrl) {
    inMemoryPadVault = {
      url: next.uploadedPadTemplateUrl,
      padType: next.uploadedPadType,
      fileName: next.uploadedPadFileName,
      fileSize: next.uploadedPadFileSize,
      updatedAt: next.uploadedPadUpdatedAt,
    };
    idbSet(STORAGE_KEY_PAD, inMemoryPadVault);
  } else {
    inMemoryPadVault = null;
    idbSet(STORAGE_KEY_PAD, null);
  }
  if (next.schoolLogo) {
    idbSet(STORAGE_KEY_LOGO, next.schoolLogo);
  }
  idbSet(STORAGE_KEY, next);

  // Save to localStorage; if the large pad base64 hits QuotaExceededError, keep the pad in IDB
  // and persist all remaining settings + pad metadata cleanly in localStorage.
  try {
    const serialized = JSON.stringify(next);
    localStorage.setItem(STORAGE_KEY, serialized);
    cachedSettingsRaw = serialized;
  } catch (quotaErr) {
    try {
      const compact: SchoolSettings & { _padStoredInIdb?: boolean } = {
        ...next,
        uploadedPadTemplateUrl: '',
        _padStoredInIdb: Boolean(next.uploadedPadTemplateUrl),
      };
      const compactSerialized = JSON.stringify(compact);
      localStorage.setItem(STORAGE_KEY, compactSerialized);
      cachedSettingsRaw = compactSerialized;
    } catch (e) {
      console.error('Failed to save settings to localStorage (kept in IndexedDB vault)', quotaErr, e);
    }
  }

  if (next.schoolLogo) {
    try {
      localStorage.setItem(STORAGE_KEY_LOGO, next.schoolLogo);
      cachedMasterLogoRaw = next.schoolLogo;
    } catch {}
  }
}

export function mergeCloudSettingsPreservingLocalPad(
  local: SchoolSettings,
  cloud: Partial<SchoolSettings>,
): SchoolSettings {
  const cloudHasPad = Boolean(cloud.uploadedPadTemplateUrl && cloud.uploadedPadTemplateUrl.trim());
  const localHasPad = Boolean(local.uploadedPadTemplateUrl && local.uploadedPadTemplateUrl.trim());
  const localPadTs = Number(local.uploadedPadUpdatedAt || 0);
  const cloudPadTs = Number(cloud.uploadedPadUpdatedAt || 0);
  const keepLocalPad = localHasPad && (!cloudHasPad || localPadTs > cloudPadTs);

  const pickNonEmpty = (cloudVal?: string, localVal?: string, fallback: string = ''): string => {
    if (typeof cloudVal === 'string' && cloudVal.trim()) return cloudVal;
    if (typeof localVal === 'string' && localVal.trim()) return localVal;
    return fallback;
  };

  const mergedCommittee =
    Array.isArray(cloud.committeeMembers) && cloud.committeeMembers.length > 0
      ? cloud.committeeMembers
      : Array.isArray(local.committeeMembers) && local.committeeMembers.length > 0
        ? local.committeeMembers
        : DEFAULT_COMMITTEE_MEMBERS;

  return {
    ...DEFAULT_SETTINGS,
    ...local,
    ...cloud,
    schoolName: pickNonEmpty(cloud.schoolName, local.schoolName),
    schoolNameEn: pickNonEmpty(cloud.schoolNameEn, local.schoolNameEn),
    schoolLogo: pickNonEmpty(cloud.schoolLogo, local.schoolLogo),
    address: pickNonEmpty(cloud.address, local.address),
    addressEn: pickNonEmpty(cloud.addressEn, local.addressEn),
    eiin: pickNonEmpty(cloud.eiin, local.eiin),
    estdYear: pickNonEmpty(cloud.estdYear, local.estdYear, DEFAULT_SETTINGS.estdYear),
    principalName: pickNonEmpty(cloud.principalName, local.principalName),
    principalNameEn: pickNonEmpty(cloud.principalNameEn, local.principalNameEn),
    principalTitle: pickNonEmpty(cloud.principalTitle, local.principalTitle, DEFAULT_SETTINGS.principalTitle),
    principalTitleEn: pickNonEmpty(cloud.principalTitleEn, local.principalTitleEn, DEFAULT_SETTINGS.principalTitleEn || 'Headmaster'),
    phone: pickNonEmpty(cloud.phone, local.phone),
    email: pickNonEmpty(cloud.email, local.email),
    website: pickNonEmpty(cloud.website, local.website),
    apiBackendUrl: pickNonEmpty(cloud.apiBackendUrl, local.apiBackendUrl),
    principalSignature: pickNonEmpty(cloud.principalSignature, local.principalSignature),
    committeeMembers: mergedCommittee,
    ...(keepLocalPad
      ? {
          uploadedPadTemplateUrl: local.uploadedPadTemplateUrl,
          uploadedPadType: local.uploadedPadType,
          uploadedPadFileName: local.uploadedPadFileName,
          uploadedPadFileSize: local.uploadedPadFileSize,
          uploadedPadUpdatedAt: local.uploadedPadUpdatedAt,
          activePadMode: local.activePadMode || 'uploaded',
        }
      : {}),
  };
}

// ─── INDEXEDDB PERSISTENCE VAULT (SURVIVES BROWSER CACHE CLEAR) ───
const openIdb = (): Promise<IDBDatabase | null> => {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const idbGet = async (key: string): Promise<any> => {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const idbSet = async (key: string, val: any): Promise<void> => {
  const db = await openIdb();
  if (!db) return;
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    store.put(val, key);
  } catch {}
};

const getInitialSettings = (): SchoolSettings => {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const storedMasterLogo = localStorage.getItem(STORAGE_KEY_LOGO);
    if (stored) {
      const parsed = JSON.parse(stored);
      const margins = parsed.padMargins || {};
      const isLegacyUnconfiguredDefault =
        !margins.top ||
        (margins.top === 1.2 && margins.left === 1.4) ||
        (margins.top === 3.0 &&
          margins.left === 0.8 &&
          margins.right === 0.8 &&
          margins.bottom === 1.0 &&
          !parsed.padHeaderFields);
      const effectiveLogo = parsed.schoolLogo || storedMasterLogo || '';
      const effectivePadUrl =
        parsed.uploadedPadTemplateUrl ||
        (parsed._padStoredInIdb && inMemoryPadVault?.url ? inMemoryPadVault.url : '') ||
        '';
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        schoolLogo: effectiveLogo,
        uploadedPadTemplateUrl: effectivePadUrl,
        uploadedPadType: parsed.uploadedPadType || inMemoryPadVault?.padType || 'image',
        uploadedPadFileName: parsed.uploadedPadFileName || inMemoryPadVault?.fileName || '',
        uploadedPadFileSize: parsed.uploadedPadFileSize || inMemoryPadVault?.fileSize || 0,
        committeeMembers: parsed.committeeMembers && parsed.committeeMembers.length > 0
          ? parsed.committeeMembers
          : DEFAULT_COMMITTEE_MEMBERS,
        padMargins: isLegacyUnconfiguredDefault
          ? { ...DEFAULT_PAD_MARGINS }
          : {
              ...DEFAULT_PAD_MARGINS,
              ...margins
            },
        padHeaderFields: {
          ...DEFAULT_PAD_HEADER_FIELDS,
          ...(parsed.padHeaderFields || {}),
        },
      };
    } else if (storedMasterLogo) {
      return {
        ...DEFAULT_SETTINGS,
        schoolLogo: storedMasterLogo,
      };
    }
  } catch (e) {
    console.error('Failed to load settings from localStorage', e);
  }
  return DEFAULT_SETTINGS;
};

let cachedSettingsRaw: string | null | undefined = undefined;
let cachedMasterLogoRaw: string | null | undefined = undefined;
let currentSettings: SchoolSettings = getInitialSettings();
const listeners: ((settings: SchoolSettings) => void)[] = [];

if (typeof window !== 'undefined') {
  try {
    cachedSettingsRaw = localStorage.getItem(STORAGE_KEY);
    cachedMasterLogoRaw = localStorage.getItem(STORAGE_KEY_LOGO);
  } catch {}
}

// Re-hydrate from persistent IndexedDB vault (recovers logo AND large uploaded school pads)
if (typeof window !== 'undefined') {
  Promise.all([idbGet(STORAGE_KEY), idbGet(STORAGE_KEY_LOGO), idbGet(STORAGE_KEY_PAD)]).then(
    ([idbSettings, idbLogo, idbPad]) => {
      let changed = false;
      if (idbSettings && (!currentSettings.schoolName || !currentSettings.schoolLogo)) {
        currentSettings = {
          ...DEFAULT_SETTINGS,
          ...currentSettings,
          ...idbSettings,
        };
        changed = true;
      }
      if (idbLogo && !currentSettings.schoolLogo) {
        currentSettings = { ...currentSettings, schoolLogo: idbLogo };
        changed = true;
      }

      const idbPadEntry: PadVaultEntry | null =
        idbPad && typeof idbPad === 'object' && idbPad.url
          ? (idbPad as PadVaultEntry)
          : idbSettings?.uploadedPadTemplateUrl
          ? {
              url: idbSettings.uploadedPadTemplateUrl,
              padType: idbSettings.uploadedPadType,
              fileName: idbSettings.uploadedPadFileName,
              fileSize: idbSettings.uploadedPadFileSize,
            }
          : null;

      if (idbPadEntry?.url && !currentSettings.uploadedPadTemplateUrl) {
        inMemoryPadVault = idbPadEntry;
        currentSettings = {
          ...currentSettings,
          uploadedPadTemplateUrl: idbPadEntry.url,
          uploadedPadType: idbPadEntry.padType || currentSettings.uploadedPadType || 'image',
          uploadedPadFileName: idbPadEntry.fileName || currentSettings.uploadedPadFileName || '',
          uploadedPadFileSize: idbPadEntry.fileSize || currentSettings.uploadedPadFileSize || 0,
          uploadedPadUpdatedAt: idbPadEntry.updatedAt || currentSettings.uploadedPadUpdatedAt,
          activePadMode: currentSettings.activePadMode || 'uploaded',
        };
        changed = true;
      }

      if (changed) {
        persistSettingsSafely(currentSettings);
        listeners.forEach((fn) => fn(currentSettings));
      }
    },
  ).catch(() => {});

  // ☁️ Deferred Cloud Firestore Sync (never blocks initial route hydration or /login pages)
  const pathnameNow = typeof window.location !== 'undefined' ? window.location.pathname || '' : '';
  const isAuthPage = pathnameNow.startsWith('/login') || pathnameNow.startsWith('/teacher-login');
  if (!isAuthPage) {
    setTimeout(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      import('./firebaseSyncService').then(({ firebaseSyncService }) => {
        // 1. Fetch latest settings from Cloud Firestore (no 403 student count aggregation)
        firebaseSyncService.fetchLandingPageCloudData({ includeStudentCount: false }).then((cloudData) => {
          if (cloudData.settings && shouldApplyCloudSettings(currentSettings, cloudData.settings)) {
            const nextMerged = mergeCloudSettingsPreservingLocalPad(currentSettings, cloudData.settings);
            const prevClean = JSON.stringify({ ...(currentSettings as any), updatedAt: undefined });
            const nextClean = JSON.stringify({ ...(nextMerged as any), updatedAt: undefined });
            if (prevClean !== nextClean) {
              currentSettings = nextMerged;
              persistSettingsSafely(currentSettings);
              listeners.forEach((fn) => fn(currentSettings));
            }
          } else if (
            isSettingsPendingCloudSync() ||
            (currentSettings.schoolLogo && !cloudData.settings?.schoolLogo)
          ) {
            // Local edits are newer or pending cloud sync — push local truth cleanly to Cloud Firestore
            firebaseSyncService.syncSettingsToCloud(currentSettings).catch((err) => {
              console.warn('[SettingsService] Pending cloud sync warning:', err);
            });
          }
        }).catch(() => {});

        // 2. Real-time onSnapshot subscription for live multi-PC syncing
        firebaseSyncService.subscribeLandingPageCloud((cloudUpdate) => {
          if (cloudUpdate.settings && shouldApplyCloudSettings(currentSettings, cloudUpdate.settings)) {
            const nextSettings = mergeCloudSettingsPreservingLocalPad(currentSettings, cloudUpdate.settings);
            const prevSerialized = JSON.stringify({ ...(currentSettings as any), updatedAt: undefined });
            const nextSerialized = JSON.stringify({ ...(nextSettings as any), updatedAt: undefined });
            if (prevSerialized === nextSerialized) return;
            currentSettings = nextSettings;
            persistSettingsSafely(currentSettings);
            listeners.forEach((fn) => fn(currentSettings));
          }
        });
      }).catch(() => {});
    }, 1500);
  }
}

export const settingsService = {
  getSettings: (): SchoolSettings => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const rawLogo = localStorage.getItem(STORAGE_KEY_LOGO);
        if (raw !== cachedSettingsRaw || rawLogo !== cachedMasterLogoRaw) {
          currentSettings = getInitialSettings();
          cachedSettingsRaw = raw;
          cachedMasterLogoRaw = rawLogo;
        }
      } catch {
        currentSettings = getInitialSettings();
      }
    }
    return currentSettings;
  },
  updateSettings: (
    newSettings: Partial<SchoolSettings>,
    options?: { skipCloudSync?: boolean; markLocalEdit?: boolean },
  ) => {
    const baseSettings = settingsService.getSettings();
    const padChanged =
      newSettings.uploadedPadTemplateUrl !== undefined &&
      newSettings.uploadedPadTemplateUrl !== baseSettings.uploadedPadTemplateUrl;
    const isLocalEdit = !options?.skipCloudSync || Boolean(options?.markLocalEdit);
    const now = Date.now();
    const nextSettings: SchoolSettings = {
      ...baseSettings,
      ...newSettings,
      ...(isLocalEdit ? { clientUpdatedAt: now } : {}),
      ...(padChanged
        ? {
            uploadedPadUpdatedAt:
              newSettings.uploadedPadUpdatedAt ?? now,
          }
        : {}),
      padMargins: {
        ...DEFAULT_PAD_MARGINS,
        ...(baseSettings.padMargins || {}),
        ...(newSettings.padMargins || {})
      },
      padHeaderFields: {
        ...DEFAULT_PAD_HEADER_FIELDS,
        ...(baseSettings.padHeaderFields || {}),
        ...(newSettings.padHeaderFields || {})
      }
    };
    const prevClean = JSON.stringify({ ...(baseSettings as any), updatedAt: undefined, clientUpdatedAt: undefined });
    const nextClean = JSON.stringify({ ...(nextSettings as any), updatedAt: undefined, clientUpdatedAt: undefined });
    if (prevClean === nextClean && options?.skipCloudSync && !options?.markLocalEdit) {
      return;
    }
    currentSettings = nextSettings;
    if (typeof window !== 'undefined') {
      persistSettingsSafely(currentSettings);
      try {
        if (!isLocalEdit) {
          const cloudTs = Math.max(
            extractSettingsTimestampMs(newSettings.clientUpdatedAt),
            extractSettingsTimestampMs((newSettings as any).updatedAt),
            now,
          );
          localStorage.setItem(SETTINGS_LOCAL_UPDATED_AT_KEY, String(cloudTs));
          markSettingsPendingCloudSync(false);
        } else {
          localStorage.setItem(SETTINGS_LOCAL_UPDATED_AT_KEY, String(now));
          markSettingsPendingCloudSync(true);
        }
      } catch {}

      // ⚡ Auto-sync with Google Cloud Firestore (skipped when hydrating from cloud to prevent echo loops)
      if (!options?.skipCloudSync) {
        try {
          import('./firebaseSyncService').then(({ firebaseSyncService }) => {
            firebaseSyncService.syncSettingsToCloud(currentSettings).catch(() => {});
          }).catch(() => {});
        } catch (e) {}
      }
    }
    listeners.forEach((fn) => fn(currentSettings));
  },
  subscribe: (fn: (settings: SchoolSettings) => void) => {
    listeners.push(fn);
    fn(currentSettings);
    return () => {
      const idx = listeners.indexOf(fn);
      if (idx > -1) listeners.splice(idx, 1);
    };
  },
};

const BN_DIGIT_CHARS = '০১২৩৪৫৬৭৮৯';

function toAsciiDigitsLocal(input: string): string {
  return input.replace(/[০-৯]/g, (d) => String(BN_DIGIT_CHARS.indexOf(d)));
}

const BN_TO_EN_PHRASE_MAP: Array<[RegExp, string]> = [
  [/বরইতলী\s*উচ্চ\s*বিদ্যাল[য়য়]/g, 'Baraitali High School'],
  [/ব[ড়ড়]াইতলী\s*উচ্চ\s*বিদ্যাল[য়য়]/g, 'Baraitali High School'],
  [/উচ্চ\s*মাধ্যমিক\s*বিদ্যাল[য়য়]/g, 'Higher Secondary School'],
  [/উচ্চ\s*বিদ্যাল[য়য়]/g, 'High School'],
  [/মাধ্যমিক\s*বিদ্যাল[য়য়]/g, 'Secondary School'],
  [/বালিকা\s*বিদ্যাল[য়য়]/g, 'Girls School'],
  [/আদর্শ\s*বিদ্যাল[য়য়]/g, 'Model School'],
  [/মডেল\s*স্কুল/g, 'Model School'],
  [/স্কুল\s*অ্যান্ড\s*কলেজ|স্কুল\s*এন্ড\s*কলেজ/g, 'School & College'],
  [/কলেজ/g, 'College'],
  [/মাদ্রাসা|মাদরাসা/g, 'Madrasah'],
  [/সরকারি/g, 'Govt.'],
  [/বেসরকারি/g, 'Non-Govt.'],
  [/বিদ্যাল[য়য়]/g, 'School'],
  [/ডাকঘর\s*[:ঃ-]?\s*/g, 'P.O.: '],
  [/পোস্ট\s*[:ঃ-]?\s*|পোঃ\s*/g, 'P.O.: '],
  [/গ্রাম\s*[:ঃ-]?\s*/g, 'Vill.: '],
  [/উপজেলা\s*[:ঃ-]?\s*/g, 'Upazila: '],
  [/থানা\s*[:ঃ-]?\s*/g, 'P.S.: '],
  [/জেলা\s*[:ঃ-]?\s*/g, 'Dist.: '],
  [/সড়ক|সড়ক/g, 'Road'],
  [/ওয়ার্ড|ওয়ার্ড/g, 'Ward'],
  [/ইউনিয়ন|ইউনিয়ন/g, 'Union'],
  [/পৌরসভা/g, 'Municipality'],
  [/বরইতলী|ব[ড়ড়]াইতলী/g, 'Baraitali'],
  [/চকরি[য়য়]া/g, 'Chakaria'],
  [/কক্সবাজার/g, "Cox's Bazar"],
  [/চট্টগ্রাম/g, 'Chattogram'],
  [/ঢাকা/g, 'Dhaka'],
  [/রাজশাহী/g, 'Rajshahi'],
  [/খুলনা/g, 'Khulna'],
  [/সিলেট/g, 'Sylhet'],
  [/বরিশাল/g, 'Barishal'],
  [/রংপুর/g, 'Rangpur'],
  [/ময়মনসিংহ|ময়মনসিংহ/g, 'Mymensingh'],
  [/কুমিল্লা/g, 'Cumilla'],
  [/বাংলাদেশ/g, 'Bangladesh'],
  [/মোহাম্মদ|মুহাম্মদ/g, 'Mohammad'],
  [/মোঃ|মো\./g, 'Md.'],
  [/রফিকুল/g, 'Rafiqul'],
  [/ইসলাম/g, 'Islam'],
  [/দিদারুল/g, 'Didarul'],
  [/কবির/g, 'Kabir'],
  [/আবদুল|আব্দুল/g, 'Abdul'],
  [/করিম/g, 'Karim'],
  [/রহমান/g, 'Rahman'],
  [/হোসেন/g, 'Hossain'],
  [/আহমেদ|আহমদ/g, 'Ahmed'],
  [/উদ্দিন|উদ্দীন/g, 'Uddin'],
  [/আলম/g, 'Alam'],
  [/প্রধান\s*শিক্ষক\s*\(ভারপ্রাপ্ত\)/g, 'Headmaster (Acting)'],
  [/ভারপ্রাপ্ত\s*প্রধান\s*শিক্ষক/g, 'Acting Headmaster'],
  [/সহকারী\s*প্রধান\s*শিক্ষক/g, 'Assistant Headmaster'],
  [/প্রধান\s*শিক্ষক/g, 'Headmaster'],
  [/অধ্যক্ষ/g, 'Principal'],
  [/সহকারী\s*শিক্ষক/g, 'Assistant Teacher'],
  [/শ্রেণি\s*শিক্ষকের\s*স্বাক্ষর|শ্রেণি\s*শিক্ষক/g, 'Class Teacher'],
  [/অভিভাবকের\s*স্বাক্ষর|অভিভাবক/g, 'Guardian'],
  [/খ্রি\.|খ্রিঃ|খ্রি:/g, ''],
  [/।/g, ''],
];

const BN_CONSONANTS: Record<string, string> = {
  ক: 'k', খ: 'kh', গ: 'g', ঘ: 'gh', ঙ: 'ng',
  চ: 'ch', ছ: 'chh', জ: 'j', ঝ: 'jh', ঞ: 'n',
  ট: 't', ঠ: 'th', ড: 'd', ঢ: 'dh', ণ: 'n',
  ত: 't', থ: 'th', দ: 'd', ধ: 'dh', ন: 'n',
  প: 'p', ফ: 'f', ব: 'b', ভ: 'bh', ম: 'm',
  য: 'j', র: 'r', ল: 'l', শ: 'sh', ষ: 'sh', স: 's', হ: 'h',
  ড়: 'r', ঢ়: 'rh', য়: 'y', ৎ: 't',
};

const BN_INDEPENDENT_VOWELS: Record<string, string> = {
  অ: 'a', আ: 'a', ই: 'i', ঈ: 'ee', উ: 'u', ঊ: 'oo', ঋ: 'ri',
  এ: 'e', ঐ: 'oi', ও: 'o', ঔ: 'ou',
};

const BN_VOWEL_SIGNS: Record<string, string> = {
  'া': 'a', 'ি': 'i', 'ী': 'ee', 'ু': 'u', 'ূ': 'oo', 'ৃ': 'ri',
  'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou',
};

function phoneticTransliterateRemainingBn(input: string): string {
  if (!/[\u0980-\u09FF]/.test(input)) return input;
  return input.replace(/[\u0980-\u09FF]+/g, (word) => {
    let out = '';
    const chars = Array.from(word);
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const next = chars[i + 1];
      if (BN_INDEPENDENT_VOWELS[ch]) {
        out += BN_INDEPENDENT_VOWELS[ch];
      } else if (BN_CONSONANTS[ch]) {
        out += BN_CONSONANTS[ch];
        if (next === '্') {
          i++; // Virama suppresses inherent vowel
        } else if (next && BN_VOWEL_SIGNS[next]) {
          out += BN_VOWEL_SIGNS[next];
          i++;
        } else if (i < chars.length - 1) {
          out += 'a';
        }
      } else if (BN_VOWEL_SIGNS[ch]) {
        out += BN_VOWEL_SIGNS[ch];
      } else if (ch === 'ং') {
        out += 'ng';
      } else if (ch === 'ঁ' || ch === 'ঃ' || ch === '্') {
        // skip
      }
    }
    if (!out) return '';
    return out.charAt(0).toUpperCase() + out.slice(1);
  });
}

/**
 * Converts institutional Bengali names/addresses/titles into clean English text
 * when explicit `*En` settings fields are not yet populated, ensuring 0 residual Bengali glyphs in EN mode.
 */
export function transliterateBnInstitutionTextToEn(raw?: string | null, fallback = ''): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return fallback;
  let working = toAsciiDigitsLocal(trimmed);
  for (const [pattern, replacement] of BN_TO_EN_PHRASE_MAP) {
    working = working.replace(pattern, replacement);
  }
  working = phoneticTransliterateRemainingBn(working)
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return working || fallback;
}

/**
 * Resolves the English display name of the school from settings without leaving Bengali text in EN mode.
 */
export const getEnglishSchoolName = (
  settings?: Partial<SchoolSettings> | null,
  fallback: string = 'Smart School Management'
): string => {
  if (settings?.schoolNameEn?.trim() && !/[\u0980-\u09FF]/.test(settings.schoolNameEn)) {
    return settings.schoolNameEn.trim();
  }
  const bn = settings?.schoolName?.trim() || '';
  if (!bn) return fallback;
  if (bn.includes('বরইতলী') || bn.includes('বড়াইতলী') || bn.includes('বড়াইতলী')) {
    return 'Baraitali High School';
  }
  return transliterateBnInstitutionTextToEn(bn, fallback);
};

/**
 * Resolves the English display address of the school from settings without leaving Bengali text in EN mode.
 */
export const getEnglishAddress = (
  settings?: Partial<SchoolSettings> | null,
  fallback: string = ''
): string => {
  if (settings?.addressEn?.trim() && !/[\u0980-\u09FF]/.test(settings.addressEn)) {
    return settings.addressEn.trim();
  }
  const bn = settings?.address?.trim() || '';
  if (!bn) return fallback;
  if (
    (bn.includes('বরইতলী') || bn.includes('বড়াইতলী')) &&
    (bn.includes('চকরিয়া') || bn.includes('চকরিয়া') || bn.includes('কক্সবাজার')) &&
    !bn.includes('ডাকঘর') &&
    !bn.includes('গ্রাম')
  ) {
    return "Baraitali, Chakaria, Cox's Bazar";
  }
  return transliterateBnInstitutionTextToEn(bn, fallback);
};

export const getEnglishPrincipalNameFromSettings = (
  settings?: Partial<SchoolSettings> | null,
  fallback: string = 'Headmaster'
): string => {
  if (settings?.principalNameEn?.trim() && !/[\u0980-\u09FF]/.test(settings.principalNameEn)) {
    return settings.principalNameEn.trim();
  }
  const bn = settings?.principalName?.trim() || '';
  if (!bn) return fallback;
  return transliterateBnInstitutionTextToEn(bn, fallback);
};

export const getEnglishPrincipalTitleFromSettings = (
  settings?: Partial<SchoolSettings> | null,
  fallback: string = 'Headmaster'
): string => {
  if (settings?.principalTitleEn?.trim() && !/[\u0980-\u09FF]/.test(settings.principalTitleEn)) {
    return settings.principalTitleEn.trim();
  }
  const bn = settings?.principalTitle?.trim() || '';
  if (!bn || bn === 'প্রধান শিক্ষক') return fallback;
  if (bn.includes('অধ্যক্ষ')) return 'Principal';
  return transliterateBnInstitutionTextToEn(bn, fallback);
};

/**
 * Derives short institutional crest initials dynamically from configured school name.
 */
export const getSchoolInitials = (
  settings?: Partial<SchoolSettings> | null,
  fallback: string = 'SMS'
): string => {
  const en = getEnglishSchoolName(settings, '');
  if (!en) return fallback;
  const words = en.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
  }
  return en.slice(0, 3).toUpperCase();
};

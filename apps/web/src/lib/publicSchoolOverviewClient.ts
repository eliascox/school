import { buildApiUrl } from '@/lib/apiOrigin';
import type { SchoolSettings } from '@/services/settingsService';
import type { LandingPageConfig } from '@/services/landingPageService';
import type { TeacherAccount } from '@/services/teacherAuthService';
import type { Notice } from '@/services/noticeService';
import type { AutoSyncedBestStudent } from '@/lib/bestStudentsUtils';

export interface PublicSchoolOverviewData {
  settings?: SchoolSettings;
  landingConfig?: LandingPageConfig;
  teachers?: TeacherAccount[];
  totalStudents?: number;
  notices?: Notice[];
  bestStudents?: AutoSyncedBestStudent[];
}

/**
 * Lightweight Server-First public school overview fetcher (~1.5 KB instead of ~550 KB Firebase Firestore SDK).
 * Calls `GET /api/public/school-data` directly and only dynamically falls back to `firebaseSyncService`
 * if the server API is unreachable (e.g. offline static export host without API routes).
 */
export async function fetchPublicSchoolOverviewClient(
  settingsBackendUrl?: string
): Promise<PublicSchoolOverviewData | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 7000) : null;

  try {
    const apiUrl = buildApiUrl('/api/public/school-data', { settingsBackendUrl });
    const res = await fetch(apiUrl, {
      signal: controller?.signal,
    });
    if (res.ok) {
      const payload = (await res.json()) as {
        success?: boolean;
        settings?: SchoolSettings | null;
        landingConfig?: LandingPageConfig | null;
        teachers?: TeacherAccount[];
        totalStudents?: number;
        notices?: Notice[];
        classes?: unknown[];
        bestStudents?: AutoSyncedBestStudent[];
      };
      if (payload?.success) {
        if (Array.isArray(payload.classes) && payload.classes.length > 0) {
          try {
            localStorage.setItem('sms_academic_classes', JSON.stringify(payload.classes));
          } catch {}
        }
        return {
          ...(payload.settings ? { settings: payload.settings } : {}),
          ...(payload.landingConfig ? { landingConfig: payload.landingConfig } : {}),
          ...(Array.isArray(payload.teachers) ? { teachers: payload.teachers } : {}),
          ...(typeof payload.totalStudents === 'number'
            ? { totalStudents: payload.totalStudents }
            : {}),
          ...(Array.isArray(payload.notices) ? { notices: payload.notices } : {}),
          ...(Array.isArray(payload.bestStudents) ? { bestStudents: payload.bestStudents } : {}),
        };
      }
    }
  } catch {
    // Fall through to lazy Firestore client fallback
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }

  try {
    const { firebaseSyncService } = await import('@/services/firebaseSyncService');
    return await firebaseSyncService.fetchLandingPageCloudData();
  } catch {
    return null;
  }
}

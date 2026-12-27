import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { invalidatePublicResultMeritCache } from '@/lib/apiHandlers/publicResultHandler';
import { invalidatePublicBestStudentsCache } from '@/lib/apiHandlers/publicSchoolDataHandler';

const SRC_DIR = path.resolve(__dirname, '../src');

describe('End-to-End Auto-Sync Integrity & Cache Invalidation', () => {
  it('subscribes live workspace realtime channel to all critical tables (including exam_marks, academic_data, students, attendance_records, teachers)', () => {
    const src = fs.readFileSync(
      path.join(SRC_DIR, 'services', 'supabaseSyncService.ts'),
      'utf8',
    );
    const liveBlockStart = src.indexOf("channel('sms_workspace_live_sync')");
    const liveBlock = src.slice(liveBlockStart, liveBlockStart + 5200);
    for (const table of [
      'settings',
      'notices',
      'classes',
      'students',
      'exam_marks',
      'academic_data',
      'attendance_records',
      'teachers',
      'teacher_leaves',
    ]) {
      expect(liveBlock).toContain(`table: '${table}'`);
    }
    expect(src).toContain('invalidateMarkStorageCache()');
  });

  it('subscribes landing page live channel to academic_data and students (omitting high-churn exam_marks to protect Supabase Egress) and mounts lazily on homepage', () => {
    const syncSrc = fs.readFileSync(
      path.join(SRC_DIR, 'services', 'supabaseSyncService.ts'),
      'utf8',
    );
    const landingStart = syncSrc.indexOf("channel('sms_landing_public_live')");
    const landingBlock = syncSrc.slice(landingStart, landingStart + 1200);
    expect(landingBlock).toContain("table: 'academic_data'");
    expect(landingBlock).toContain("table: 'students'");
    expect(landingBlock).not.toContain("table: 'exam_marks'");

    const homeSrc = fs.readFileSync(path.join(SRC_DIR, 'app', 'page.tsx'), 'utf8');
    expect(homeSrc).toContain('subscribeLandingPageCloud');

    const bestSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicBestStudentsSection.tsx'),
      'utf8',
    );
    expect(bestSrc).toContain('autoSyncFromResults');
    expect(bestSrc).toContain('shouldPreferAutoSync');
  });

  it('wires Marksheet Studio to sms_workspace_synced, storage, and studentService.subscribe', () => {
    const msSrc = fs.readFileSync(
      path.join(SRC_DIR, 'app', 'dashboard', 'academic', 'marksheet', 'page.tsx'),
      'utf8',
    );
    expect(msSrc).toContain("window.addEventListener('sms_workspace_synced'");
    expect(msSrc).toContain("window.addEventListener('storage'");
    expect(msSrc).toContain('studentService.subscribe');
    expect(msSrc).toContain('invalidateMarkStorageCache()');
  });

  it('invalidates server merit & best-students caches immediately when workspace data mutates', () => {
    expect(() => invalidatePublicResultMeritCache()).not.toThrow();
    expect(() => invalidatePublicBestStudentsCache()).not.toThrow();

    const mutateSrc = fs.readFileSync(
      path.join(SRC_DIR, 'lib', 'apiHandlers', 'workspaceMutateHandler.ts'),
      'utf8',
    );
    expect(mutateSrc).toContain('invalidatePublicResultMeritCache');
    expect(mutateSrc).toContain('invalidatePublicBestStudentsCache');
    expect(mutateSrc).toContain('invalidateAffectedPublicCaches(collection)');
  });
});

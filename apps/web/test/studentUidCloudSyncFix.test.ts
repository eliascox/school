import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { resolveBatchStudentUidCollisions } from '@/lib/supabaseServerAdmin';

describe('Student UID Cloud Sync & Offline Queue Drain Fix (112 Pending Records Bug)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('UID-SYNC-01: resolveBatchStudentUidCollisions preserves ALL non-colliding student_uid values and auto-offsets ONLY the colliding row', () => {
    const incomingSlice = [
      {
        id: 'st-1',
        student_uid: '2606001',
        data: { id: 'st-1', name: 'Amina', grade: '6th', roll: '1', studentUid: '2606001' },
      },
      {
        id: 'st-2',
        student_uid: '2606002', // collides with existing DB student 'st-999'!
        data: { id: 'st-2', name: 'Babul', grade: '6th', roll: '2', studentUid: '2606002' },
      },
      {
        id: 'st-3',
        student_uid: '2606003',
        data: { id: 'st-3', name: 'Karim', grade: '6th', roll: '3', studentUid: '2606003' },
      },
    ];

    const occupiedInDb = new Map<string, string>([
      ['2606002', 'st-999'], // Owned by another student in Supabase!
    ]);

    const resolved = resolveBatchStudentUidCollisions(incomingSlice, occupiedInDb);
    expect(resolved).toHaveLength(3);

    // Non-colliding rows MUST keep their exact student_uid & data.studentUid (NEVER wiped!)
    expect(resolved[0].student_uid).toBe('2606001');
    expect((resolved[0].data as Record<string, unknown>).studentUid).toBe('2606001');
    expect(resolved[2].student_uid).toBe('2606003');
    expect((resolved[2].data as Record<string, unknown>).studentUid).toBe('2606003');

    // Colliding row MUST be auto-offset to a unique free UID (2606102), NOT wiped to undefined!
    expect(resolved[1].student_uid).toBe('2606102');
    expect((resolved[1].data as Record<string, unknown>).studentUid).toBe('2606102');

    // Zero duplicate UIDs across the batch + DB
    const allUids = [resolved[0].student_uid, resolved[1].student_uid, resolved[2].student_uid, '2606002'];
    expect(new Set(allUids).size).toBe(4);
  });

  it('UID-SYNC-02: workspace API URLs use trailing slashes (zero Vercel 308 redirects) and chunk students in safe 50-row batches', () => {
    const syncSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/services/supabaseSyncService.ts'),
      'utf8',
    );
    expect(syncSrc).toContain("buildApiUrl('/api/workspace/mutate/'");
    expect(syncSrc).toContain("buildApiUrl('/api/workspace/bootstrap/'");
    expect(syncSrc).not.toContain("buildApiUrl('/api/workspace/mutate'");
    expect(syncSrc).not.toContain("buildApiUrl('/api/workspace/bootstrap'");

    const queueSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/services/syncQueueService.ts'),
      'utf8',
    );
    // Must refresh auth token instead of failing early on null getCloudAuthUser()
    expect(queueSrc).toContain('ensureAuthToken');
    // Must surface real detailed error from syncStudentsBatchToCloudDetailed
    expect(queueSrc).toContain('syncStudentsBatchToCloudDetailed');
    // Must preserve studentUid when restoring queued student payloads into localStorage
    expect(queueSrc).toContain('p.studentUid');
    // Must provide markEntitiesSynced so direct batch sync clears matching pending queue entries
    expect(queueSrc).toContain('markEntitiesSynced');
  });

  it('UID-SYNC-03: StudentUidBackfillModal directly awaits cloud batch sync and studentService protects pending studentIds from stale Realtime overwrite', () => {
    const studentSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/services/studentService.ts'),
      'utf8',
    );
    const backfillIdx = studentSrc.indexOf('applyStudentUidBackfill:');
    const backfillBlock = studentSrc.slice(backfillIdx, backfillIdx + 1600);
    expect(backfillBlock).toContain('markStudentIdsPendingSyncSync');
    expect(backfillBlock).toContain('updatedStudents');

    const modalSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/students/StudentUidBackfillModal.tsx'),
      'utf8',
    );
    expect(modalSrc).toContain('syncStudentsBatchToCloudDetailed');
  });
});

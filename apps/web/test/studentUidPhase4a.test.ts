import { describe, expect, it } from 'vitest';
import {
  buildStudentUidBackfillPlan,
  extractGradeTwoDigits,
  extractSessionTwoDigits,
  formatStudentUid,
  generateNextStudentUid,
  isValidStudentUid,
  normalizeStudentUid,
} from '@/lib/studentUidUtils';

describe('Phase 4A Permanent Unique Student ID (`YYCCRRR` — e.g. 2606001)', () => {
  it('formats and normalizes Bangla/English digits cleanly', () => {
    expect(extractSessionTwoDigits('২০২৬')).toBe('26');
    expect(extractGradeTwoDigits('6th')).toBe('06');
    expect(extractGradeTwoDigits('নবম শ্রেণি')).toBe('09');
    expect(extractGradeTwoDigits('10th')).toBe('10');
    expect(formatStudentUid('২০২৬', '6th', '01')).toBe('2606001');
    expect(formatStudentUid('2026', '7th', '12')).toBe('2607012');
    expect(formatStudentUid('2026', '10th', '5')).toBe('2610005');
    expect(normalizeStudentUid('২৬০৬০০১')).toBe('2606001');
    expect(isValidStudentUid('2606001')).toBe(true);
    expect(isValidStudentUid('12')).toBe(false);
  });

  it('resolves cross-section/group roll collisions without duplicates while preserving existing UIDs', () => {
    const roster = [
      { id: 's1', name: 'Amina', grade: '6th', section: 'A', roll: '01', session: '2026' },
      { id: 's2', name: 'Babul', grade: '6th', section: 'B', roll: '01', session: '2026' },
      { id: 's3', name: 'Karim', grade: '9th', group: 'বিজ্ঞান', roll: '01', session: '2026' },
      { id: 's4', name: 'Salma', grade: '9th', group: 'মানবিক', roll: '01', session: '2026' },
      { id: 's5', name: 'Rafi', grade: '9th', group: 'ব্যবসায় শিক্ষা', roll: '01', session: '2026' },
      // Already assigned permanent ID from 2026 even though now promoted to 7th roll 04
      { id: 's6', name: 'Nadia', grade: '7th', section: 'A', roll: '04', session: '2027', studentUid: '2606007' },
    ];

    const plan = buildStudentUidBackfillPlan(roster, { defaultSessionYear: '2026' });
    expect(plan.totalStudents).toBe(6);
    expect(plan.alreadyAssignedCount).toBe(1);
    expect(plan.newlyAssignedCount).toBe(5);
    expect(plan.collisionResolvedCount).toBe(3);

    const byId = new Map(plan.assignments.map((a) => [a.id, a]));
    expect(byId.get('s1')?.assignedUid).toBe('2606001');
    expect(byId.get('s2')?.assignedUid).toBe('2606101');
    expect(byId.get('s3')?.assignedUid).toBe('2609001');
    expect(byId.get('s4')?.assignedUid).toBe('2609101');
    expect(byId.get('s5')?.assignedUid).toBe('2609201');
    expect(byId.get('s6')?.assignedUid).toBe('2606007'); // kept immutable!
    expect(byId.get('s6')?.keptExisting).toBe(true);

    const allUids = plan.assignments.map((a) => a.assignedUid);
    expect(new Set(allUids).size).toBe(allUids.length);
  });

  it('generates collision-free next UID for newly admitted students', () => {
    const uid = generateNextStudentUid({
      session: '2026',
      grade: '6th',
      roll: '1',
      existingUids: ['2606001', '2606101'],
    });
    expect(uid).toBe('2606201');
  });
});

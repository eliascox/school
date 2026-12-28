import { describe, it, expect, beforeEach } from 'vitest';

const store: Record<string, string> = {};
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = v;
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => {
    for (const k of Object.keys(store)) delete store[k];
  },
  get length() {
    return Object.keys(store).length;
  },
  key: (i: number) => Object.keys(store)[i] ?? null,
};
(globalThis as unknown as { window: unknown }).window = {
  ...globalThis,
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

import {
  detectTargetClassCollision,
  computeNextSequentialRoll,
  computeNinthGradeGroupSplitPlan,
  computeLatePromotionRollMap,
  type StudentPromotionItem,
} from '@/lib/promotionUtils';
import { studentService } from '@/services/studentService';

describe('2027 flexible promotion, 9th group split & shared N+1 admission auto-roll', () => {
  beforeEach(() => {
    localStorage.clear();
    studentService.invalidateCache();
  });

  it('does NOT block 8th -> 9th (2027) when 9th -> 10th (2027) main promotion is done and failed 2026 students remain deferred', () => {
    const allStudentsBefore9thPromotion = [
      { id: '9-pass-1', grade: '9th', group: 'বিজ্ঞান', session: '২০২৬', roll: '01' },
      { id: '9-fail-1', grade: '9th', group: 'মানবিক', session: '২০২৬', roll: '15' },
      { id: '9-fail-2', grade: '9th', group: 'মানবিক', session: '২০২৬', roll: '18' },
    ];

    // Before 9th -> 10th main promotion has run, 9th has 3 active 2026 students -> blocks 8th -> 9th
    const blocked = detectTargetClassCollision(
      allStudentsBefore9thPromotion,
      '8th',
      '9th',
      '২০২৬',
      '২০২৭',
    );
    expect(blocked.hasCollision).toBe(true);
    expect(blocked.blockingCount).toBe(3);
    expect(blocked.isTargetMainPromotionCompleted).toBe(false);

    // After 9-pass-1 promotes to 10th (2027) and 2 failed students remain in 9th (2026):
    const allStudentsAfter9thMainPromotion = [
      {
        id: '9-pass-1',
        grade: '10th',
        prevGrade: '9th',
        group: 'বিজ্ঞান',
        session: '২০২৭',
        roll: '01',
      },
      { id: '9-fail-1', grade: '9th', group: 'মানবিক', session: '২০২৬', roll: '15' },
      { id: '9-fail-2', grade: '9th', group: 'মানবিক', session: '২০২৬', roll: '18' },
    ];

    const unblockedByCohort = detectTargetClassCollision(
      allStudentsAfter9thMainPromotion,
      '8th',
      '9th',
      '২০২৬',
      '২০২৭',
    );
    expect(unblockedByCohort.hasCollision).toBe(false);
    expect(unblockedByCohort.blockingCount).toBe(0);
    expect(unblockedByCohort.deferredSourceSessionCount).toBe(2);
    expect(unblockedByCohort.isTargetMainPromotionCompleted).toBe(true);

    // Also unblocked if history/admin explicitly marks 9th completed or forceDeferRemaining is set
    const unblockedByExplicitDefer = detectTargetClassCollision(
      [
        { id: '9-fail-1', grade: '9th', group: 'মানবিক', session: '২০২৬', roll: '15' },
      ],
      '8th',
      '9th',
      '২০২৬',
      '২০২৭',
      { forceDeferRemaining: true },
    );
    expect(unblockedByExplicitDefer.hasCollision).toBe(false);
    expect(unblockedByExplicitDefer.deferredSourceSessionCount).toBe(1);
  });

  it('assigns shared first-come-first-served roll 42 then 43 across new admissions and late/repeater promotions after 41 promoted students', () => {
    // Seed 41 students in 6th (2027, Section A) + 5 unpromoted failed students in 6th (2026, Section A)
    for (let i = 1; i <= 41; i++) {
      studentService.addStudent({
        id: `S27-6-${i}`,
        name: `Promoted Student ${i}`,
        grade: '6th',
        section: 'A',
        group: 'সাধারণ',
        session: '২০২৭',
        roll: String(i).padStart(2, '0'),
      });
    }
    const failed2026 = studentService.addStudent({
      id: 'S26-6-FAIL-09',
      studentUid: '2606009',
      name: 'অকৃতকার্য শিক্ষার্থী',
      grade: '6th',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
      roll: '09',
    });

    // Case A: External student from another school admits FIRST -> gets 42; failed student re-admits NEXT -> gets 43
    const nextForAdmissionFirst = computeNextSequentialRoll(studentService.getAllStudents(), {
      grade: '6th',
      session: '২০২৭',
      section: 'A',
    });
    expect(nextForAdmissionFirst.maxRoll).toBe(41);
    expect(nextForAdmissionFirst.nextRollFormatted).toBe('42');

    const externalStudent = studentService.addStudent({
      id: 'EXT-27-6-NEW',
      name: 'নতুন ভর্তি শিক্ষার্থী (অন্য বিদ্যালয়)',
      grade: '6th',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৭',
      roll: nextForAdmissionFirst.nextRollFormatted,
    });
    expect(externalStudent.roll).toBe('42');

    const nextForFailedAfterAdmission = computeNextSequentialRoll(
      studentService.getAllStudents(),
      { grade: '6th', session: '২০২৭', section: 'A' },
    );
    expect(nextForFailedAfterAdmission.nextRollFormatted).toBe('43');

    const repeatRes = studentService.reAdmitStudentsInSameClass(
      [failed2026.id],
      '২০২৭',
      { [failed2026.id]: nextForFailedAfterAdmission.nextRollFormatted },
      {
        promotionType: 'repeat_same_class',
        promotionReason: '২০২৭ শিক্ষাবর্ষে ৬ষ্ঠ শ্রেণিতে পুনঃভর্তি নিশ্চিত',
      },
    );
    expect(repeatRes.success).toBe(true);
    const updatedFailed = studentService.getAllStudents().find((s) => s.id === failed2026.id)!;
    expect(updatedFailed.session).toBe('২০২৭');
    expect(updatedFailed.grade).toBe('6th');
    expect(updatedFailed.roll).toBe('43');
    expect(updatedFailed.studentUid).toBe('2606009'); // Permanent UID strictly preserved!

    // Undo repeat re-admission and remove external student to test reverse order (Case B: failed first -> 42, external second -> 43)
    studentService.rollbackPromotionBatch(repeatRes.rollbackSnapshots);
    studentService.deleteStudent(externalStudent.id);

    const nextWhenFailedComesFirst = computeNextSequentialRoll(studentService.getAllStudents(), {
      grade: '6th',
      session: '২০২৭',
      section: 'A',
    });
    expect(nextWhenFailedComesFirst.nextRollFormatted).toBe('42');

    studentService.reAdmitStudentsInSameClass([failed2026.id], '২০২৭', {
      [failed2026.id]: nextWhenFailedComesFirst.nextRollFormatted,
    });
    const nextForExternalSecond = computeNextSequentialRoll(studentService.getAllStudents(), {
      grade: '6th',
      session: '২০২৭',
      section: 'A',
    });
    expect(nextForExternalSecond.nextRollFormatted).toBe('43');
  });

  it('supports 8th -> 9th promotion into temporary সাধারণ group and later department split with immutable studentUid and rollback', () => {
    const s1 = studentService.addStudent({
      id: 'ST-8-01',
      studentUid: '2608001',
      name: 'Merit 1',
      grade: '8th',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
      roll: '04',
    });
    const s2 = studentService.addStudent({
      id: 'ST-8-02',
      studentUid: '2608002',
      name: 'Merit 2',
      grade: '8th',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
      roll: '01',
    });
    const s3 = studentService.addStudent({
      id: 'ST-8-03',
      studentUid: '2608003',
      name: 'Merit 3',
      grade: '8th',
      section: 'A',
      group: 'সাধারণ',
      session: '২০২৬',
      roll: '09',
    });

    // Step 1: Promote all 3 from 8th -> 9th (2027) in temporary 'সাধারণ' group
    studentService.promoteStudents(
      [s1.id, s2.id, s3.id],
      '9th',
      '২০২৭',
      'সাধারণ',
      { [s1.id]: '01', [s2.id]: '02', [s3.id]: '03' },
    );

    const ninthGeneral = studentService
      .getAllStudents()
      .filter((s) => s.grade === '9th' && s.session === '২০২৭' && s.group === 'সাধারণ');
    expect(ninthGeneral).toHaveLength(3);

    // Step 2: Compute department split plan (s1 & s3 -> বিজ্ঞান => 01, 02; s2 -> মানবিক => 01)
    const plan = computeNinthGradeGroupSplitPlan(
      ninthGeneral,
      {
        [s1.id]: { targetGroup: 'বিজ্ঞান', optionalSubject: 'উচ্চতর গণিত' },
        [s2.id]: { targetGroup: 'মানবিক', optionalSubject: 'কৃষি শিক্ষা' },
        [s3.id]: { targetGroup: 'বিজ্ঞান', optionalSubject: 'কৃষি শিক্ষা' },
      },
      studentService.getAllStudents(),
      '২০২৭',
      'group_sequential',
    );

    const p1 = plan.find((p) => p.studentId === s1.id)!;
    const p2 = plan.find((p) => p.studentId === s2.id)!;
    const p3 = plan.find((p) => p.studentId === s3.id)!;
    expect(p1.newGroup).toBe('বিজ্ঞান');
    expect(p1.newRoll).toBe('01');
    expect(p3.newGroup).toBe('বিজ্ঞান');
    expect(p3.newRoll).toBe('02');
    expect(p2.newGroup).toBe('মানবিক');
    expect(p2.newRoll).toBe('01');
    expect(plan.every((p) => !p.hasConflict)).toBe(true);

    // Step 3: Commit department split & verify permanent studentUid is untouched
    const splitRes = studentService.assignDepartmentSplitBatch(
      plan.map((p) => ({
        studentId: p.studentId,
        newGroup: p.newGroup,
        newRoll: p.newRoll,
        newSection: p.newSection,
        optionalSubject: p.optionalSubject,
      })),
      '২০২৭',
    );
    expect(splitRes.success).toBe(true);

    const afterSplit1 = studentService.getAllStudents().find((s) => s.id === s1.id)!;
    const afterSplit3 = studentService.getAllStudents().find((s) => s.id === s3.id)!;
    expect(afterSplit1.group).toBe('বিজ্ঞান');
    expect(afterSplit1.roll).toBe('01');
    expect(afterSplit1.optionalSubject).toBe('উচ্চতর গণিত');
    expect(afterSplit1.studentUid).toBe('2608001');
    expect(afterSplit3.group).toBe('বিজ্ঞান');
    expect(afterSplit3.roll).toBe('02');
    expect(afterSplit3.studentUid).toBe('2608003');

    // Step 4: Undo rollback restores 'সাধারণ' group and original 9th general rolls 01..03
    const undo = studentService.rollbackPromotionBatch(splitRes.rollbackSnapshots);
    expect(undo.success).toBe(true);
    const reverted3 = studentService.getAllStudents().find((s) => s.id === s3.id)!;
    expect(reverted3.group).toBe('সাধারণ');
    expect(reverted3.roll).toBe('03');
  });

  it('keeps validateStudent session-aware and isolates blank-session unpromoted students from 2027 filters', () => {
    // Legacy student in 7th with blank session (unpromoted 2026) and roll 01
    localStorage.setItem(
      'sms_students',
      JSON.stringify([
        {
          id: 'LEGACY-7-01',
          studentUid: '2607001',
          name: 'Legacy Unpromoted 7th',
          grade: '7th',
          section: 'A',
          group: 'সাধারণ',
          session: '',
          roll: '01',
        },
        {
          id: 'S6-PASS-01',
          studentUid: '2606001',
          name: '6th Passer',
          grade: '6th',
          section: 'A',
          group: 'সাধারণ',
          session: '২০২৬',
          roll: '01',
        },
      ]),
    );
    studentService.invalidateCache();

    // Validate roll 01 in 7th for 2027 -> MUST be valid because LEGACY-7-01 is 2026, not 2027!
    const valid2027 = studentService.validateStudent({
      name: 'New 2027 7th Student',
      grade: '7th',
      section: 'A',
      session: '২০২৭',
      roll: '01',
    });
    expect(valid2027.isValid).toBe(true);

    // Promote S6-PASS-01 -> 7th (2027) roll 01; LEGACY-7-01 gets stamped with '২০২৬' so 2027 filter never leaks it
    studentService.promoteStudents(['S6-PASS-01'], '7th', '২০২৭', undefined, {
      'S6-PASS-01': '01',
    });

    const seventh2027 = studentService.getStudentsByFilter('7th', 'A', undefined, '২০২৭');
    expect(seventh2027).toHaveLength(1);
    expect(seventh2027[0].id).toBe('S6-PASS-01');

    // Now adding a SECOND roll 01 in 7th (2027) IS rejected as duplicate!
    const duplicateIn2027 = studentService.validateStudent({
      name: 'Duplicate 2027 Student',
      grade: '7th',
      section: 'A',
      session: '২০২৭',
      roll: '01',
    });
    expect(duplicateIn2027.isValid).toBe(false);
  });

  it('supports late 9th -> 10th (2027) promotion at roll K+1 when uncertain failed 9th student confirms admission later', () => {
    const existing10th2027 = Array.from({ length: 18 }, (_, i) => ({
      id: `10-hum-${i + 1}`,
      grade: '10th',
      group: 'মানবিক',
      session: '২০২৭',
      roll: String(i + 1).padStart(2, '0'),
    }));
    const lateNinthFailed: StudentPromotionItem[] = [
      {
        id: '9-hum-fail-later',
        roll: '27',
        name: 'বিলম্বিত ৯ম মানবিক শিক্ষার্থী',
        grade: '9th',
        section: 'A',
        group: 'মানবিক',
        session: '২০২৬',
        gpa: '0.00',
        status: 'Fail',
        hasMarks: true,
        failedCount: 2,
        totalObtained: 340,
        selected: true,
      },
    ];

    const rollMap = computeLatePromotionRollMap(
      existing10th2027,
      lateNinthFailed,
      '10th',
      '২০২৭',
    );
    expect(rollMap['9-hum-fail-later']).toBe('19');
  });
});

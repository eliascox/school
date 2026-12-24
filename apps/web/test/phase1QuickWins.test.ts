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
  deduplicateSmsRecipientsByPhone,
  normalizeBdPhoneKey,
} from '@/services/smsService';
import { isExamEffectivelyPublished } from '@/services/examService';
import {
  copyExamRoutineToGrade,
  generateAutoFilledExamRoutine,
  getStoredExamRoutine,
} from '@/lib/examRoutineUtils';

describe('Phase 1 Quick Wins', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('deduplicates sibling SMS recipients across +880, 880, and Bangla digits', () => {
    expect(normalizeBdPhoneKey('+8801812-345678')).toBe('01812345678');
    expect(normalizeBdPhoneKey('০১৮১২৩৪৫৬৭৮')).toBe('01812345678');

    const res = deduplicateSmsRecipientsByPhone([
      { name: 'আরিফ', mobile: '01812345678' },
      { name: 'সাদিয়া', mobile: '+8801812-345678' },
      { name: 'রাফি', mobile: '8801711000001' },
      { name: 'তানিয়া', mobile: '০১৮১২৩৪৫৬৭৮' },
    ]);

    expect(res.uniqueRecipients).toHaveLength(2);
    expect(res.duplicateCount).toBe(2);
    expect(res.mergedPhones).toEqual(['01812345678']);
    expect(res.uniqueRecipients[0].name).toBe('আরিফ, সাদিয়া, তানিয়া');
  });

  it('evaluates scheduled result publication timestamps accurately', () => {
    const now = Date.parse('2026-12-24T12:00:00.000Z');
    expect(isExamEffectivelyPublished(null, now)).toBe(false);
    expect(isExamEffectivelyPublished({ isPublished: true }, now)).toBe(true);
    expect(
      isExamEffectivelyPublished(
        { isPublished: false, publishScheduledAt: '2026-12-24T11:59:59.000Z' },
        now,
      ),
    ).toBe(true);
    expect(
      isExamEffectivelyPublished(
        { isPublished: false, publishScheduledAt: '2026-12-24T12:05:00.000Z' },
        now,
      ),
    ).toBe(false);
    expect(
      isExamEffectivelyPublished(
        { isPublished: false, publishScheduledAt: 'invalid-date' },
        now,
      ),
    ).toBe(false);
  });

  it('auto-fills exam routine skipping Friday/Saturday weekends and copies cleanly to another grade', () => {
    // 2026-12-03 is Thursday -> next valid exam after skipping Fri (Dec 4) & Sat (Dec 5) is Sunday (Dec 6)
    const entries = generateAutoFilledExamRoutine({
      subjects: [
        { name: 'বাংলা ১ম', code: '101' },
        { name: 'ইংরেজি ১ম', code: '107' },
        { name: 'গণিত', code: '109' },
      ],
      startDate: '2026-12-03',
      startTime: '10:00',
      endTime: '13:00',
      skipWeekdays: [5, 6],
      gapDays: 0,
    });

    expect(entries).toHaveLength(3);
    expect(entries[0].examDate).toBe('2026-12-03');
    expect(entries[0].dayLabelBn).toBe('বৃহস্পতিবার');
    expect(entries[1].examDate).toBe('2026-12-06');
    expect(entries[1].dayLabelBn).toBe('রবিবার');
    expect(entries[2].examDate).toBe('2026-12-07');
    expect(entries[2].dayLabelBn).toBe('সোমবার');

    copyExamRoutineToGrade('বার্ষিক পরীক্ষা ২০২৬', entries, '7th');
    const copied = getStoredExamRoutine('বার্ষিক পরীক্ষা ২০২৬', '7th');
    expect(copied).toHaveLength(3);
    expect(copied[1].examDate).toBe('2026-12-06');
  });
});

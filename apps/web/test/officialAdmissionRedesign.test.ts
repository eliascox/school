import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  splitBirthRegDigits,
  resolveAdmissionSessionLabel,
  resolveAdmissionGradeCode,
  resolveAdmissionGroupCode,
  resolveAdmissionGenderCode,
  resolveAdmissionAddressFields,
} from '@/lib/admissionUtils';
import {
  ALLOWED_PUBLIC_APPLICATION_KEYS,
  ALLOWED_STUDENT_KEYS,
} from '@/services/supabaseSyncService';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('Official Admission Form & Public Portal Redesign Helpers', () => {
  it('splits Bangla/English 17-digit birth registration numbers into exact character boxes', () => {
    const blankBoxes = splitBirthRegDigits('');
    expect(blankBoxes).toHaveLength(17);
    expect(blankBoxes.every((d) => d === '')).toBe(true);

    const bnBoxes = splitBirthRegDigits('২০১২-১৫১২৩৪৫৬৭৮৯০১');
    expect(bnBoxes).toHaveLength(17);
    expect(bnBoxes.join('')).toBe('20121512345678901');

    const partialBoxes = splitBirthRegDigits('201312345');
    expect(partialBoxes).toHaveLength(17);
    expect(partialBoxes.slice(0, 9).join('')).toBe('201312345');
    expect(partialBoxes.slice(9).every((d) => d === '')).toBe(true);
  });

  it('normalizes grade, group, gender, and academic session for A4 checkbox rendering', () => {
    expect(resolveAdmissionGradeCode('6th')).toBe('6th');
    expect(resolveAdmissionGradeCode('৯ম শ্রেণি')).toBe('9th');
    expect(resolveAdmissionGradeCode('Class 10')).toBe('10th');
    expect(resolveAdmissionGradeCode('')).toBe('');

    expect(resolveAdmissionGroupCode('বিজ্ঞান')).toBe('science');
    expect(resolveAdmissionGroupCode('ব্যবসায় শিক্ষা')).toBe('business');
    expect(resolveAdmissionGroupCode('ব্যবসায় শিক্ষা')).toBe('business');
    expect(resolveAdmissionGroupCode('Humanities')).toBe('humanities');
    expect(resolveAdmissionGroupCode('সাধারণ')).toBe('general');

    expect(resolveAdmissionGenderCode('পুরুষ')).toBe('male');
    expect(resolveAdmissionGenderCode('ছেলে')).toBe('male');
    expect(resolveAdmissionGenderCode('Female')).toBe('female');
    expect(resolveAdmissionGenderCode('নারী')).toBe('female');

    expect(resolveAdmissionSessionLabel('২০২৭', false)).toBe('২০২৭');
    expect(resolveAdmissionSessionLabel('২০২৭', true)).toBe('2027');
    expect(resolveAdmissionSessionLabel('2026-2027', false)).toBe('২০২৬-২০২৭');
  });

  it('extracts structured present and permanent address fields cleanly and stays blank in blank mode', () => {
    const blank = resolveAdmissionAddressFields(undefined, true);
    expect(blank.present).toEqual({ village: '', postOffice: '', upazila: '', district: '' });
    expect(blank.permanent).toEqual({ village: '', postOffice: '', upazila: '', district: '' });

    const filled = resolveAdmissionAddressFields(
      {
        village: 'পূর্ব বরইতলী',
        postOffice: 'বরইতলী-4741',
        upazila: 'চকরিয়া',
        district: 'কক্সবাজার',
        permanentAddress: 'পহরাচাঁদা, বরইতলী-4741, চকরিয়া, কক্সবাজার',
      },
      false
    );
    expect(filled.present.village).toBe('পূর্ব বরইতলী');
    expect(filled.present.postOffice).toBe('বরইতলী-4741');
    expect(filled.permanent.village).toBe('পহরাচাঁদা');
    expect(filled.permanent.upazila).toBe('চকরিয়া');
  });

  it('includes extended admission metadata keys in Supabase sync allowlists', () => {
    for (const key of [
      'admissionType',
      'fatherNameEn',
      'motherNameEn',
      'fatherMobile',
      'motherMobile',
      'guardianRelation',
      'prevClass',
      'prevRoll',
    ]) {
      expect(ALLOWED_PUBLIC_APPLICATION_KEYS.has(key)).toBe(true);
    }
    for (const key of ['admissionType', 'fatherMobile', 'motherMobile', 'guardianRelation', 'prevClass', 'prevRoll']) {
      expect(ALLOWED_STUDENT_KEYS.has(key)).toBe(true);
    }
  });

  it('delivers a unique single-page A4 OfficialAdmissionForm layout with Emerald stationery identity', () => {
    const formSrc = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'OfficialAdmissionForm.tsx'),
      'utf8'
    );
    expect(formSrc).toContain('splitBirthRegDigits');
    expect(formSrc).toContain('#0B5D3B');
    // Ensure we do NOT copy ExamAssist navy+yellow clone styling
    expect(formSrc).not.toContain('#12307e');
    expect(formSrc).not.toContain('#ffc83d');
    // Form title pill positioned below school name, prominent class checkboxes, separate full-width addresses, no new/old clutter
    expect(formSrc).toContain('oaf-form-title-pill');
    expect(formSrc).toContain('oaf-choice-lg');
    expect(formSrc).toContain('oaf-addr-stack');
    expect(formSrc).not.toContain('নতুন ভর্তি');
    expect(formSrc).toContain('oaf-page');
    expect(formSrc).toContain('oaf-frame');
    expect(formSrc).toContain('oaf-digits');
    expect(formSrc).toContain('oaf-digit-gap');
    expect(formSrc).toContain('oaf-dual-footer-panel');
    // 4 signature slots
    expect(formSrc).toContain('শিক্ষার্থীর স্বাক্ষর');
    expect(formSrc).toContain('অভিভাবকের স্বাক্ষর');
    expect(formSrc).toContain('শ্রেণি শিক্ষক');
    expect(formSrc).toContain('প্রধান শিক্ষক (স্বাক্ষর ও সীল)');
  });

  it('delivers a 4-step Online Admission Wizard with Review Table, Auto-Draft persistence, and custom ProSelect dropdowns', () => {
    const publicSrc = fs.readFileSync(
      path.join(SRC_DIR, 'app', 'admission', 'page.tsx'),
      'utf8'
    );
    expect(publicSrc).toContain('ADMISSION_DRAFT_STORAGE_KEY');
    expect(publicSrc).toContain('ReviewGroupCard');
    expect(publicSrc).toContain('AddressFieldsGroup');
    expect(publicSrc).toContain('showBlankFormModal');
    expect(publicSrc).toContain('fatherNameEn');
    expect(publicSrc).toContain('motherNameEn');
    expect(publicSrc).toContain('admission-step-1');
    expect(publicSrc).toContain('admission-step-4');
    expect(publicSrc).toContain('CLASS_OPTIONS');
    expect(publicSrc).toContain('max-w-6xl');
    expect(publicSrc).toContain('lg:grid-cols-[285px_1fr]');
    expect(publicSrc).toContain('ProSelect');
    expect(publicSrc).toContain('role="combobox"');
    expect(publicSrc).toContain('ChevronDown');
    expect(publicSrc).toContain('পরবর্তী ধাপ');
    expect(publicSrc).toContain('সব তথ্য যাচাই ও চূড়ান্ত জমা');
    expect(publicSrc).toContain('key="wizard-next-step"');
    expect(publicSrc).toContain('key="wizard-final-submit"');
    expect(publicSrc).not.toContain('পছন্দসই শাখা');
    expect(publicSrc).not.toContain('vibrant-gradient-text');
    expect(publicSrc).not.toContain('#12307e');
  });
});

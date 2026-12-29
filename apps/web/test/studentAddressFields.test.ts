import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STUDENT_ADDRESS_BN,
  DEFAULT_STUDENT_ADDRESS_EN,
  applyAddressDefaultsKeepingVillage,
  buildAddressPatch,
  createDefaultAddressParts,
  extractStudentAddressState,
  formatLabeledAddress,
  formatStructuredAddress,
  parseStructuredAddress,
  resolveDisplayAddress,
  syncUntouchedAddressDefaultsForLang,
} from '@/lib/addressUtils';
import {
  computeAdmissionStepCompletion,
  validatePublicAdmissionFields,
} from '@/lib/admissionUtils';
import {
  mapStudentToCertificateDraft,
  parseAddressParts,
} from '@/lib/certificateEngine';
import {
  ALLOWED_PUBLIC_APPLICATION_KEYS,
  ALLOWED_STUDENT_KEYS,
} from '@/services/supabaseSyncService';
import type { Student } from '@/services/studentService';

describe('Structured Student Address Fields (Village, Post Office, Upazila, District)', () => {
  it('provides exact editable defaults for both Bengali and English modes', () => {
    expect(DEFAULT_STUDENT_ADDRESS_BN).toEqual({
      village: '',
      postOffice: 'বরইতলী-4741',
      upazila: 'চকরিয়া',
      district: 'কক্সবাজার',
    });

    expect(DEFAULT_STUDENT_ADDRESS_EN).toEqual({
      village: '',
      postOffice: 'Baraitali-4741',
      upazila: 'Chakaria',
      district: "Cox's Bazar",
    });

    // Returns fresh mutable copies so forms can freely edit every field
    const bnCopy = createDefaultAddressParts('bn');
    const enCopy = createDefaultAddressParts('en');
    bnCopy.postOffice = 'হারবাং-4742';
    enCopy.district = 'Chattogram';
    expect(DEFAULT_STUDENT_ADDRESS_BN.postOffice).toBe('বরইতলী-4741');
    expect(DEFAULT_STUDENT_ADDRESS_EN.district).toBe("Cox's Bazar");
  });

  it('adapts untouched defaults on language switch while preserving custom user edits', () => {
    const untouchedBn = {
      village: 'পূর্ব বরইতলী',
      postOffice: 'বরইতলী-4741',
      upazila: 'চকরিয়া',
      district: 'কক্সবাজার',
    };
    expect(syncUntouchedAddressDefaultsForLang(untouchedBn, 'en')).toEqual({
      village: 'পূর্ব বরইতলী',
      postOffice: 'Baraitali-4741',
      upazila: 'Chakaria',
      district: "Cox's Bazar",
    });

    const customEdited = {
      village: 'মগনামা',
      postOffice: 'মগনামা-4750',
      upazila: 'পেকুয়া',
      district: 'কক্সবাজার',
    };
    expect(syncUntouchedAddressDefaultsForLang(customEdited, 'en')).toEqual({
      village: 'মগনামা',
      postOffice: 'মগনামা-4750',
      upazila: 'পেকুয়া',
      district: "Cox's Bazar",
    });

    expect(
      applyAddressDefaultsKeepingVillage({ ...customEdited }, 'bn')
    ).toEqual({
      village: 'মগনামা',
      postOffice: 'বরইতলী-4741',
      upazila: 'চকরিয়া',
      district: 'কক্সবাজার',
    });
  });

  it('builds consistent structured + legacy address patches and round-trips with certificateEngine.parseAddressParts', () => {
    const present = {
      village: 'পহরাচাঁদা',
      postOffice: 'বরইতলী-4741',
      upazila: 'চকরিয়া',
      district: 'কক্সবাজার',
    };
    const permanent = {
      village: 'মগনামা',
      postOffice: 'মগনামা-4750',
      upazila: 'পেকুয়া',
      district: 'কক্সবাজার',
    };

    const samePatch = buildAddressPatch(present, permanent, true);
    expect(samePatch.currentAddress).toBe('পহরাচাঁদা, বরইতলী-4741, চকরিয়া, কক্সবাজার');
    expect(samePatch.permanentAddress).toBe(samePatch.currentAddress);
    expect(samePatch.permanentVillage).toBe('পহরাচাঁদা');
    expect(samePatch.permanentPostOffice).toBe('বরইতলী-4741');

    const diffPatch = buildAddressPatch(present, permanent, false);
    expect(diffPatch.currentAddress).toBe('পহরাচাঁদা, বরইতলী-4741, চকরিয়া, কক্সবাজার');
    expect(diffPatch.permanentAddress).toBe('মগনামা, মগনামা-4750, পেকুয়া, কক্সবাজার');
    expect(diffPatch.permanentUpazila).toBe('পেকুয়া');

    // Verify certificateEngine.parseAddressParts cleanly recovers all 4 parts
    const parsed = parseAddressParts(diffPatch.permanentAddress);
    expect(parsed).toEqual({
      village: 'মগনামা',
      postOffice: 'মগনামা-4750',
      upazila: 'পেকুয়া',
      district: 'কক্সবাজার',
    });
  });

  it('hydrates legacy students safely without corrupting non-Chakaria custom addresses', () => {
    // 1. Blank legacy record gets editable defaults
    const emptyState = extractStudentAddressState(
      { currentAddress: '', permanentAddress: '' },
      { lang: 'bn', applyDefaultsWhenEmpty: true }
    );
    expect(emptyState.present).toEqual(DEFAULT_STUDENT_ADDRESS_BN);
    expect(emptyState.isSameAddress).toBe(true);

    // 2. 3-part Chakaria legacy record fills default post office
    const chakariaLegacy = extractStudentAddressState(
      { currentAddress: 'পূর্ব বরইতলী, চকরিয়া, কক্সবাজার' },
      { lang: 'bn', applyDefaultsWhenEmpty: true }
    );
    expect(chakariaLegacy.present).toEqual({
      village: 'পূর্ব বরইতলী',
      postOffice: 'বরইতলী-4741',
      upazila: 'চকরিয়া',
      district: 'কক্সবাজার',
    });

    // 3. 3-part non-Chakaria legacy record does NOT inject Baraitali post office
    const otherUpazila = extractStudentAddressState(
      { currentAddress: 'মগনামা, পেকুয়া, কক্সবাজার' },
      { lang: 'bn', applyDefaultsWhenEmpty: true }
    );
    expect(otherUpazila.present).toEqual({
      village: 'মগনামা',
      postOffice: '',
      upazila: 'পেকুয়া',
      district: 'কক্সবাজার',
    });

    // 4. 4-part legacy record preserves all 4 parts verbatim
    const fourParts = parseStructuredAddress('West Baraitali, Harbang-4742, Chakaria, Cox\'s Bazar');
    expect(fourParts).toEqual({
      village: 'West Baraitali',
      postOffice: 'Harbang-4742',
      upazila: 'Chakaria',
      district: "Cox's Bazar",
    });

    // 5. Labeled legacy string parses cleanly
    const labeled = parseStructuredAddress(
      'গ্রাম: মধ্য বরইতলী, ডাকঘর: বরইতলী-4741, উপজেলা: চকরিয়া, জেলা: কক্সবাজার'
    );
    expect(labeled).toEqual({
      village: 'মধ্য বরইতলী',
      postOffice: 'বরইতলী-4741',
      upazila: 'চকরিয়া',
      district: 'কক্সবাজার',
    });
  });

  it('requires village in online admission validation even when default postOffice/upazila/district are pre-filled', () => {
    const baseInput = {
      selectedClass: '6th',
      fullName: 'আরিফুল ইসলাম',
      mobile: '01812345678',
      birthRegNo: '20131234567890123',
      dob: '2013-05-10',
      fatherName: 'করিম উদ্দিন',
      motherName: 'রহিমা বেগম',
      currentAddress: formatStructuredAddress(DEFAULT_STUDENT_ADDRESS_BN),
      declaredCorrect: true,
    };

    // Missing present village must fail validation
    const missingPresent = validatePublicAdmissionFields({
      ...baseInput,
      presentVillage: '',
      permanentVillage: '',
      isSameAddress: true,
    });
    expect(missingPresent.valid).toBe(false);
    expect(missingPresent.scrollSectionId).toBe('admission-step-4');

    // Step completion must NOT mark step 4 done when only defaults are filled
    const stepBefore = computeAdmissionStepCompletion({
      selectedClass: '6th',
      section: 'A',
      fullName: baseInput.fullName,
      mobile: baseInput.mobile,
      dob: baseInput.dob,
      birthRegNo: baseInput.birthRegNo,
      fatherName: baseInput.fatherName,
      motherName: baseInput.motherName,
      currentAddress: baseInput.currentAddress,
      presentVillage: '',
    });
    expect(stepBefore.step4Address).toBe(false);

    // Different permanent address with empty permanent village must fail
    const missingPerm = validatePublicAdmissionFields({
      ...baseInput,
      presentVillage: 'পূর্ব বরইতলী',
      permanentVillage: '',
      isSameAddress: false,
    });
    expect(missingPerm.valid).toBe(false);

    // Valid when village is entered
    const ok = validatePublicAdmissionFields({
      ...baseInput,
      presentVillage: 'পূর্ব বরইতলী',
      permanentVillage: 'পূর্ব বরইতলী',
      isSameAddress: true,
    });
    expect(ok.valid).toBe(true);
  });

  it('includes all 8 structured address fields in Supabase sync allowlists', () => {
    const keys = [
      'village',
      'postOffice',
      'upazila',
      'district',
      'permanentVillage',
      'permanentPostOffice',
      'permanentUpazila',
      'permanentDistrict',
    ];
    for (const k of keys) {
      expect(ALLOWED_STUDENT_KEYS.has(k)).toBe(true);
      expect(ALLOWED_PUBLIC_APPLICATION_KEYS.has(k)).toBe(true);
    }
  });

  it('prefers structured fields in certificate drafts and labeled display formatting', () => {
    const student: Student = {
      id: 'STD-ADDR-1',
      name: 'তানভীর আহমেদ',
      roll: '01',
      grade: '10th',
      section: 'A',
      group: 'বিজ্ঞান',
      village: 'পূর্ব বরইতলী',
      postOffice: 'বরইতলী-4741',
      upazila: 'চকরিয়া',
      district: 'কক্সবাজার',
      permanentVillage: 'পহরাচাঁদা',
      permanentPostOffice: 'বরইতলী-4741',
      permanentUpazila: 'চকরিয়া',
      permanentDistrict: 'কক্সবাজার',
      currentAddress: 'পূর্ব বরইতলী, বরইতলী-4741, চকরিয়া, কক্সবাজার',
      permanentAddress: 'পহরাচাঁদা, বরইতলী-4741, চকরিয়া, কক্সবাজার',
    };

    const draft = mapStudentToCertificateDraft(student);
    expect(draft.village).toBe('পহরাচাঁদা');
    expect(draft.postOffice).toBe('বরইতলী-4741');
    expect(draft.upazila).toBe('চকরিয়া');
    expect(draft.district).toBe('কক্সবাজার');

    expect(resolveDisplayAddress(student, 'present', 'bn')).toBe(
      'গ্রাম: পূর্ব বরইতলী, ডাকঘর: বরইতলী-4741, উপজেলা: চকরিয়া, জেলা: কক্সবাজার'
    );
    expect(formatLabeledAddress(DEFAULT_STUDENT_ADDRESS_EN, 'en')).toBe(
      "Post Office: Baraitali-4741, Upazila: Chakaria, District: Cox's Bazar"
    );
  });
});

'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  UserPlus,
  CheckCircle2,
  RefreshCw,
  Printer,
  X,
  Send,
  Camera,
  AlertCircle,
  RotateCcw,
  Lock,
  Search,
  ClipboardCheck,
  FileText,
} from 'lucide-react';
import QRCode from 'qrcode';
import { showToast } from '@/components/ui/ToastProvider';
import { studentService } from '@/services/studentService';
import {
  settingsService,
  SchoolSettings,
  getEnglishAddress,
  getEnglishSchoolName,
} from '@/services/settingsService';
import { curriculumService } from '@/services/curriculumService';
import { languageService, AppLanguage } from '@/services/languageService';
import { smsService } from '@/services/smsService';
import { buildApiUrl } from '@/lib/apiOrigin';
import OfficialAdmissionForm, { AdmissionFormData } from '@/components/OfficialAdmissionForm';
import AddressFieldsGroup from '@/components/AddressFieldsGroup';
import {
  StructuredAddressParts,
  buildAddressPatch,
  createDefaultAddressParts,
  formatStructuredAddress,
  syncUntouchedAddressDefaultsForLang,
} from '@/lib/addressUtils';
import { autoCropAndCompressStudentPhoto } from '@/lib/imageUtils';
import { triggerProfessionalPrint } from '@/lib/printPdfUtils';
import {
  normalizeNumericField,
  validatePublicAdmissionFields,
  computeAdmissionStepCompletion,
  OnlineApplicationRecord,
} from '@/lib/admissionUtils';
import { toBanglaDigits } from '@/lib/resultPortalUtils';
import { findSubmittedAdmissionApplications } from '@/lib/publicLandingUtils';
import { PublicPortalHeader, PublicPortalFooter } from '@/components/public/PublicPortalShell';

const CLASS_OPTIONS: Array<{ value: string; bn: string; shortBn: string; en: string }> = [
  { value: '6th', bn: '৬ষ্ঠ শ্রেণি', shortBn: '৬ষ্ঠ', en: 'Class 6' },
  { value: '7th', bn: '৭ম শ্রেণি', shortBn: '৭ম', en: 'Class 7' },
  { value: '8th', bn: '৮ম শ্রেণি', shortBn: '৮ম', en: 'Class 8' },
  { value: '9th', bn: '৯ম শ্রেণি', shortBn: '৯ম', en: 'Class 9' },
  { value: '10th', bn: '১০ম শ্রেণি', shortBn: '১০ম', en: 'Class 10' },
];

const CLASS_DISPLAY_MAP: Record<string, { bn: string; en: string }> = {
  '6th': { bn: '৬ষ্ঠ শ্রেণি', en: 'Class 6' },
  '7th': { bn: '৭ম শ্রেণি', en: 'Class 7' },
  '8th': { bn: '৮ম শ্রেণি', en: 'Class 8' },
  '9th': { bn: '৯ম শ্রেণি', en: 'Class 9' },
  '10th': { bn: '১০ম শ্রেণি', en: 'Class 10' },
};

function FormSectionHeading({
  step,
  title,
  hint,
  done = false,
}: {
  step: string;
  title: string;
  hint?: string;
  done?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 mb-5">
      <div className="flex items-center gap-3 min-w-0">
        <span
          aria-hidden="true"
          className={`w-7 h-7 rounded-full text-xs font-extrabold inline-flex items-center justify-center shrink-0 border transition ${
            done
              ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
              : 'bg-emerald-50 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
          }`}
        >
          {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : step}
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
            {title}
          </h2>
          {hint && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{hint}</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PublicOnlineAdmissionPage() {
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [lang, setLang] = useState<AppLanguage>('bn');

  const isBn = lang === 'bn';
  const currentYear = new Date().getFullYear();
  const defaultSessionYear = currentYear >= 2026 ? '২০২৭' : toBanglaDigits(currentYear);

  // ── Form State ──
  const [admissionType, setAdmissionType] = useState<'new' | 'old'>('new');
  const [fullName, setFullName] = useState('');
  const [fullNameEn, setFullNameEn] = useState('');
  const [selectedClass, setSelectedClass] = useState('6th');
  const [section, setSection] = useState('A');
  const [group, setGroup] = useState<'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা'>('সাধারণ');
  const [optionalSubjectOptions, setOptionalSubjectOptions] = useState<
    { code: string; name: string; category: string }[]
  >([]);
  const [optionalSubject, setOptionalSubject] = useState<string>('কৃষি শিক্ষা');

  const [mobile, setMobile] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<'পুরুষ' | 'নারী' | 'অন্যান্য'>('পুরুষ');
  const [religion, setReligion] = useState<'ইসলাম' | 'হিন্দু' | 'খ্রিস্টান' | 'বৌদ্ধ' | 'অন্যান্য'>('ইসলাম');
  const [bloodGroup, setBloodGroup] = useState<string>('');
  const [birthRegNo, setBirthRegNo] = useState('');
  const [photo, setPhoto] = useState<string>('');
  const [isStipend, setIsStipend] = useState(false);
  const [stipendCategory, setStipendCategory] = useState('সাধারণ উপবৃত্তি');

  const [fatherName, setFatherName] = useState('');
  const [fatherNameEn, setFatherNameEn] = useState('');
  const [fatherMobile, setFatherMobile] = useState('');
  const [fatherNid, setFatherNid] = useState('');
  const [fatherOcc, setFatherOcc] = useState('');

  const [motherName, setMotherName] = useState('');
  const [motherNameEn, setMotherNameEn] = useState('');
  const [motherMobile, setMotherMobile] = useState('');
  const [motherNid, setMotherNid] = useState('');
  const [motherOcc, setMotherOcc] = useState('');

  const [prevSchoolName, setPrevSchoolName] = useState('');
  const [prevClass, setPrevClass] = useState('');
  const [prevRoll, setPrevRoll] = useState('');
  const [prevGpa, setPrevGpa] = useState('');

  const [presentAddress, setPresentAddress] = useState<StructuredAddressParts>(() =>
    createDefaultAddressParts('bn')
  );
  const [permanentAddress, setPermanentAddress] = useState<StructuredAddressParts>(() =>
    createDefaultAddressParts('bn')
  );
  const [isSameAddress, setIsSameAddress] = useState<boolean>(true);
  const [declaredCorrect, setDeclaredCorrect] = useState<boolean>(true);

  useEffect(() => {
    const currentSettings = settingsService.getSettings();
    const initialLang =
      languageService.getLanguage() || (currentSettings.language as AppLanguage) || 'bn';

    const hydrateTimer = window.setTimeout(() => {
      setSchoolSettings(currentSettings);
      setLang(initialLang);
      if (initialLang !== 'bn') {
        setPresentAddress((prev) => syncUntouchedAddressDefaultsForLang(prev, initialLang));
        setPermanentAddress((prev) => syncUntouchedAddressDefaultsForLang(prev, initialLang));
      }
    }, 0);

    const unsub = settingsService.subscribe((s) => {
      setSchoolSettings(s);
    });
    const unsubLang = languageService.subscribe((nextLang) => {
      setLang(nextLang);
      setPresentAddress((prev) => syncUntouchedAddressDefaultsForLang(prev, nextLang));
      setPermanentAddress((prev) => syncUntouchedAddressDefaultsForLang(prev, nextLang));
    });

    import('@/services/firebaseSyncService')
      .then(({ firebaseSyncService }) =>
        firebaseSyncService.fetchLandingPageCloudData().then((data) => {
          if (data.settings) setSchoolSettings(data.settings);
        })
      )
      .catch(() => {});

    return () => {
      window.clearTimeout(hydrateTimer);
      unsub();
      unsubLang();
    };
  }, []);

  // Portal Navigation & Blank Form Modal State
  const [portalTab, setPortalTab] = useState<'apply' | 'track'>('apply');
  const [showBlankFormModal, setShowBlankFormModal] = useState<boolean>(false);
  const [trackQuery, setTrackQuery] = useState<string>('');
  const [trackedResults, setTrackedResults] = useState<OnlineApplicationRecord[]>([]);
  const [hasTracked, setHasTracked] = useState<boolean>(false);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [applicationRecord, setApplicationRecord] = useState<AdmissionFormData | null>(null);
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [errorNotice, setErrorNotice] = useState<string>('');

  const [smsDeliveryStatus, setSmsDeliveryStatus] = useState<{
    sent: boolean;
    recipientMobile: string;
    messageText: string;
    timestamp: string;
    isResending?: boolean;
  } | null>(null);

  const isHigherClass = selectedClass === '9th' || selectedClass === '10th';

  const handleSelectClass = (nextClass: string) => {
    setSelectedClass(nextClass);
    if (nextClass !== '9th' && nextClass !== '10th') {
      setGroup('সাধারণ');
    }
  };

  useEffect(() => {
    const updateOptions = () => {
      const opts = curriculumService.getOptionalSubjects(selectedClass, group);
      setOptionalSubjectOptions(opts);
      if (opts.length > 0) {
        setOptionalSubject((prev) => {
          const matched = opts.find(
            (o) => o.name === prev || prev.includes(o.name) || o.name.includes(prev)
          );
          return matched ? matched.name : opts[0].name;
        });
      }
    };

    updateOptions();
    const unsub = curriculumService.subscribe(updateOptions);
    return () => unsub();
  }, [selectedClass, group]);

  useEffect(() => {
    if (applicationRecord?.appId) {
      QRCode.toDataURL(applicationRecord.appId, {
        margin: 1,
        width: 120,
        color: { dark: '#0B5D3B', light: '#ffffff' },
      })
        .then((url) => setQrCodeUrl(url))
        .catch(() => {});
    }
  }, [applicationRecord]);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast(isBn ? 'ছবির সাইজ সর্বোচ্চ ৫MB হতে পারবে।' : 'Photo size cannot exceed 5MB.', 'warning');
      return;
    }
    const compressed = await autoCropAndCompressStudentPhoto(file, 300, 360, 0.85);
    setPhoto(compressed);
  };

  const handleLangChange = (nextLang: AppLanguage) => {
    setLang(nextLang);
    languageService.setLanguage(nextLang);
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorNotice('');

    const addressPatch = buildAddressPatch(presentAddress, permanentAddress, isSameAddress);

    const validation = validatePublicAdmissionFields({
      selectedClass,
      fullName,
      mobile,
      birthRegNo,
      dob,
      fatherName,
      motherName,
      currentAddress: addressPatch.currentAddress,
      presentVillage: presentAddress.village,
      permanentVillage: permanentAddress.village,
      isSameAddress,
      declaredCorrect,
    });

    if (!validation.valid) {
      setErrorNotice(validation.errorMessage || 'অনুগ্রহ করে সকল আবশ্যক তথ্য পূরণ করুন।');
      if (validation.scrollSectionId) {
        document.getElementById(validation.scrollSectionId)?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }
      return;
    }

    setIsSubmitting(true);
    const cleanPhone = normalizeNumericField(mobile);
    const cleanBirthReg = normalizeNumericField(birthRegNo);
    const suffix = String(Date.now() % 9000 + 1000).slice(0, 4);
    const autoAppId = `APP-${currentYear}-${suffix}`;

    const studentData = {
      id: autoAppId,
      appId: autoAppId,
      admissionType,
      session: defaultSessionYear,
      name: fullName.trim(),
      nameEn: fullNameEn.trim(),
      grade: selectedClass,
      section,
      branch: section,
      roll: 'অপেক্ষমাণ',
      group,
      optionalSubject: isHigherClass
        ? group === 'বিজ্ঞান'
          ? 'উচ্চতর গণিত'
          : optionalSubject
        : '',
      dob,
      gender,
      religion,
      bloodGroup,
      fatherName: fatherName.trim(),
      fatherNameEn: fatherNameEn.trim(),
      fatherMobile: normalizeNumericField(fatherMobile) || fatherMobile.trim(),
      fatherNid: fatherNid.trim(),
      fatherOcc: fatherOcc.trim(),
      fatherOccupation: fatherOcc.trim(),
      motherName: motherName.trim(),
      motherNameEn: motherNameEn.trim(),
      motherMobile: normalizeNumericField(motherMobile) || motherMobile.trim(),
      motherNid: motherNid.trim(),
      motherOcc: motherOcc.trim(),
      motherOccupation: motherOcc.trim(),
      guardian: fatherName.trim() || motherName.trim() || 'অভিভাবক',
      guardianRelation: fatherName.trim() ? 'পিতা' : motherName.trim() ? 'মাতা' : '',
      mobile: cleanPhone,
      birthRegNo: cleanBirthReg,
      prevSchoolName: prevSchoolName.trim(),
      prevClass: prevClass.trim(),
      prevRoll: prevRoll.trim(),
      prevGpa: prevGpa.trim(),
      ...addressPatch,
      photo,
      appliedAt: new Date().toISOString(),
      status: 'pending',
      isStipend,
      stipendCategory: isStipend ? stipendCategory : undefined,
    };

    setApplicationRecord({
      ...studentData,
      appId: autoAppId,
      nameEn: fullNameEn.trim(),
      fatherOccupation: fatherOcc.trim(),
      motherOccupation: motherOcc.trim(),
    });

    if (typeof window !== 'undefined') {
      const storedApps = localStorage.getItem('sms_online_applications');
      let appList: unknown[] = [];
      if (storedApps) {
        try {
          const parsed = JSON.parse(storedApps);
          if (Array.isArray(parsed)) appList = parsed;
        } catch {
          appList = [];
        }
      }
      appList.unshift(studentData);
      localStorage.setItem('sms_online_applications', JSON.stringify(appList));
      import('@/services/firebaseSyncService')
        .then(({ firebaseSyncService }) => {
          firebaseSyncService
            .syncOnlineApplicationToCloud({
              ...studentData,
              studentName: studentData.name,
              studentNameEn: studentData.nameEn,
              appliedClass: studentData.grade,
              status: 'pending',
            })
            .catch(() => {});
        })
        .catch(() => {});
    }

    try {
      const currentSchoolName = schoolSettings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়';
      const smsRes = await smsService.sendAdmissionConfirmationSMS({
        name: studentData.name,
        appId: autoAppId,
        grade: studentData.grade,
        mobile: studentData.mobile,
        schoolName: currentSchoolName,
      });

      setSmsDeliveryStatus({
        sent: smsRes.success,
        recipientMobile: studentData.mobile,
        messageText: smsRes.message,
        timestamp: new Date().toLocaleTimeString('bn-BD', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }),
      });
    } catch {
      setSmsDeliveryStatus({
        sent: false,
        recipientMobile: studentData.mobile,
        messageText: 'এসএমএস গেটওয়ে সাময়িক অফলাইনে থাকায় বার্তা পাঠানো সম্ভব হয়নি।',
        timestamp: new Date().toLocaleTimeString('bn-BD', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }),
      });
    }

    setIsSubmitting(false);
    setIsSubmitted(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleResendSMS = async () => {
    if (!applicationRecord?.mobile) return;
    if (smsDeliveryStatus) {
      setSmsDeliveryStatus({ ...smsDeliveryStatus, isResending: true });
    }

    try {
      const currentSchoolName = schoolSettings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়';
      const res = await smsService.sendAdmissionConfirmationSMS({
        name: applicationRecord.name || '',
        appId: applicationRecord.appId || '',
        grade: applicationRecord.grade || '',
        mobile: applicationRecord.mobile,
        schoolName: currentSchoolName,
      });

      setSmsDeliveryStatus({
        sent: res.success,
        recipientMobile: applicationRecord.mobile,
        messageText: res.message,
        timestamp: new Date().toLocaleTimeString('bn-BD', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }),
        isResending: false,
      });
    } catch {
      setSmsDeliveryStatus((prev) => (prev ? { ...prev, isResending: false } : null));
    }
  };

  const handleResetForm = () => {
    setAdmissionType('new');
    setFullName('');
    setFullNameEn('');
    setSelectedClass('6th');
    setSection('A');
    setGroup('সাধারণ');
    setMobile('');
    setDob('');
    setGender('পুরুষ');
    setReligion('ইসলাম');
    setBloodGroup('');
    setBirthRegNo('');
    setFatherName('');
    setFatherNameEn('');
    setFatherMobile('');
    setFatherNid('');
    setFatherOcc('');
    setMotherName('');
    setMotherNameEn('');
    setMotherMobile('');
    setMotherNid('');
    setMotherOcc('');
    setPresentAddress(createDefaultAddressParts(lang));
    setPermanentAddress(createDefaultAddressParts(lang));
    setIsSameAddress(true);
    setPhoto('');
    setPrevSchoolName('');
    setPrevClass('');
    setPrevRoll('');
    setPrevGpa('');
    setIsStipend(false);
    setStipendCategory('সাধারণ উপবৃত্তি');
    setIsSubmitted(false);
    setApplicationRecord(null);
    setErrorNotice('');
    setSmsDeliveryStatus(null);
  };

  const handleTrackSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = trackQuery.trim();
    if (!q) return;

    let storedApps: OnlineApplicationRecord[] = [];
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('sms_online_applications');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) storedApps = parsed;
        }
      } catch {
        storedApps = [];
      }
    }

    let cloudApps: OnlineApplicationRecord[] = [];
    try {
      const trackUrl = buildApiUrl('/api/public/admission-track', {
        settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
      });
      const res = await fetch(trackUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      if (res.ok) {
        const payload = await res.json();
        if (payload?.success && Array.isArray(payload.matches)) {
          cloudApps = payload.matches;
        }
      }
    } catch {
      // Offline fallback — use localStorage below
    }

    const studentApps: OnlineApplicationRecord[] = studentService
      .getAllStudents()
      .filter((s) => Boolean((s as { appId?: string }).appId || String(s.id || '').startsWith('APP-')))
      .map((s) => ({
        ...(s as unknown as OnlineApplicationRecord),
        appId: (s as { appId?: string }).appId || s.id,
      }));

    const dedupMap = new Map<string, OnlineApplicationRecord>();
    [...cloudApps, ...storedApps, ...studentApps].forEach((rec) => {
      const key = (rec.appId || rec.id || `${rec.name}-${rec.mobile}`).toLowerCase();
      if (!dedupMap.has(key)) dedupMap.set(key, rec);
    });

    const matches = findSubmittedAdmissionApplications(Array.from(dedupMap.values()), q);
    setTrackedResults(matches);
    setHasTracked(true);
  };

  const handleOpenTrackedSlip = (rec: OnlineApplicationRecord) => {
    setApplicationRecord({
      ...rec,
      fatherOccupation: rec.fatherOccupation || rec.fatherOcc,
      motherOccupation: rec.motherOccupation || rec.motherOcc,
      appId: rec.appId || rec.id || `APP-${currentYear}`,
    } as AdmissionFormData);
    setIsSubmitted(true);
    setSmsDeliveryStatus(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePrintSlip = () => {
    triggerProfessionalPrint([
      schoolSettings?.schoolName || 'SchoolPro',
      'Online_Admission',
      applicationRecord?.appId,
      applicationRecord?.name,
    ]);
  };

  const handlePrintBlank = () => {
    triggerProfessionalPrint([
      schoolSettings?.schoolName || 'SchoolPro',
      'Blank_Admission_Form',
      defaultSessionYear,
    ]);
  };

  const composedCurrentAddress = useMemo(
    () => formatStructuredAddress(presentAddress),
    [presentAddress]
  );

  const stepStatus = useMemo(
    () =>
      computeAdmissionStepCompletion({
        selectedClass,
        section,
        fullName,
        mobile,
        dob,
        birthRegNo,
        fatherName,
        motherName,
        currentAddress: composedCurrentAddress,
        presentVillage: presentAddress.village,
      }),
    [
      selectedClass,
      section,
      fullName,
      mobile,
      dob,
      birthRegNo,
      fatherName,
      motherName,
      composedCurrentAddress,
      presentAddress.village,
    ]
  );

  const schoolName = isBn
    ? schoolSettings?.schoolName?.trim() || 'বরইতলী উচ্চ বিদ্যালয়'
    : getEnglishSchoolName(schoolSettings, 'Baraitali High School');
  const schoolAddress = isBn
    ? schoolSettings?.address?.trim() || 'বরইতলী, চকরিয়া, কক্সবাজার'
    : getEnglishAddress(schoolSettings, "Baraitali, Chakaria, Cox's Bazar");
  const birthRegDigitCount = normalizeNumericField(birthRegNo).length;

  const inputClass =
    'w-full h-11 px-3.5 bg-slate-50/70 dark:bg-slate-950 hover:bg-white dark:hover:bg-slate-900 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 rounded-xl text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 outline-none transition';
  const selectClass = `${inputClass} cursor-pointer`;
  const labelClass =
    'block text-xs sm:text-[13px] font-bold text-slate-700 dark:text-slate-300 mb-1.5';

  // ── IF ONLINE ADMISSION IS SUSPENDED ──
  if (schoolSettings && schoolSettings.onlineAdmissionEnabled === false) {
    return (
      <div className="min-h-screen bg-[#F7F9F8] dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 flex flex-col">
        <PublicPortalHeader
          activePortal="admission"
          settings={schoolSettings}
          lang={lang}
          onLangChange={handleLangChange}
          maxWidthClass="max-w-6xl"
        />

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 max-w-lg w-full mx-auto px-4 py-16 flex items-center justify-center"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 shadow-xs text-center space-y-4 w-full">
            <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-xl mx-auto flex items-center justify-center">
              <Lock size={22} aria-hidden="true" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
              {isBn ? 'অনলাইন ভর্তি আবেদন বর্তমানে বন্ধ রয়েছে' : 'Online Admission Currently Closed'}
            </h1>
            <p className="text-slate-600 dark:text-slate-400 text-xs sm:text-sm leading-relaxed">
              {isBn
                ? 'নতুন অনলাইন ভর্তি কার্যক্রম বর্তমানে স্থগিত রয়েছে। ভর্তিসংক্রান্ত তথ্যের জন্য সরাসরি বিদ্যালয় অফিসে যোগাযোগ করুন।'
                : 'Online admission is currently closed. Please contact the school office for details.'}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                href="/"
                className="min-h-[44px] inline-flex items-center px-5 py-2.5 bg-[#0B5D3B] hover:bg-[#08492e] text-white font-bold text-xs rounded-xl transition"
              >
                {isBn ? 'মূল ওয়েবসাইটে ফিরে যান' : 'Back to Home'}
              </Link>
              <Link
                href="/result"
                className="min-h-[44px] inline-flex items-center px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl border border-slate-200 dark:border-slate-700 transition"
              >
                {isBn ? 'অনলাইন ফলাফল দেখুন' : 'View Results'}
              </Link>
            </div>
          </div>
        </main>

        <PublicPortalFooter settings={schoolSettings} lang={lang} maxWidthClass="max-w-6xl" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F9F8] dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 flex flex-col selection:bg-[#0B5D3B] selection:text-white print:bg-white print:text-black print:block print:min-h-0 print:p-0 print:m-0">
      <PublicPortalHeader
        activePortal="admission"
        settings={schoolSettings}
        lang={lang}
        onLangChange={handleLangChange}
        maxWidthClass="max-w-6xl"
      />

      {/* ── CLEAN EDITORIAL PAGE HEADER (Minimal, High-Contrast, Zero Heavy Banners) ── */}
      {!showBlankFormModal && (
        <section className="bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 print:hidden">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-7 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#0B5D3B] dark:text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-[#0B5D3B] dark:bg-emerald-400" />
                <span>
                  {isBn
                    ? `শিক্ষাবর্ষ ${defaultSessionYear} • ${schoolName}`
                    : `Session ${normalizeNumericField(defaultSessionYear)} • ${schoolName}`}
                </span>
              </div>
              <h1 className="text-2xl sm:text-[26px] font-black tracking-tight text-slate-900 dark:text-white leading-tight">
                {isBn ? 'অনলাইন ভর্তি আবেদন' : 'Online Student Admission'}
              </h1>
              <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400">
                {schoolAddress} —{' '}
                {isBn
                  ? 'সহজ ধাপে আবেদন সম্পন্ন করে তাৎক্ষণিক A4 ফরম ও SMS সংগ্রহ করুন।'
                  : 'Complete your application in minutes and download your official A4 form.'}
              </p>
            </div>

            {!isSubmitted && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div
                  role="tablist"
                  aria-label={isBn ? 'ভর্তি পোর্টাল ট্যাব' : 'Admission portal tabs'}
                  className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700"
                >
                  <button
                    id="admission-tab-apply"
                    type="button"
                    role="tab"
                    aria-selected={portalTab === 'apply'}
                    aria-controls="admission-panel-apply"
                    tabIndex={portalTab === 'apply' ? 0 : -1}
                    onClick={() => setPortalTab('apply')}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      portalTab === 'apply'
                        ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isBn ? 'নতুন আবেদন' : 'Apply'}</span>
                  </button>
                  <button
                    id="admission-tab-track"
                    type="button"
                    role="tab"
                    aria-selected={portalTab === 'track'}
                    aria-controls="admission-panel-track"
                    tabIndex={portalTab === 'track' ? 0 : -1}
                    onClick={() => setPortalTab('track')}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      portalTab === 'track'
                        ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                    }`}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isBn ? 'আবেদন যাচাই' : 'Track'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowBlankFormModal(true)}
                  className="min-h-[44px] sm:min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-50/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 transition cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" aria-hidden="true" />
                  <span>{isBn ? 'ফাঁকা A4 ফরম' : 'Blank A4 Form'}</span>
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 print:p-0 print:m-0 print:max-w-none print:w-full"
      >
        {showBlankFormModal ? (
          <OfficialAdmissionForm
            isBlank={true}
            data={{ session: defaultSessionYear }}
            settings={schoolSettings}
            onPrint={handlePrintBlank}
            onClose={() => setShowBlankFormModal(false)}
          />
        ) : !isSubmitted && portalTab === 'track' ? (
          /* ═══════════════════════════════════════════════════════════ */
          /* 🔎 APPLICATION TRACKER                                      */
          /* ═══════════════════════════════════════════════════════════ */
          <div
            role="tabpanel"
            id="admission-panel-track"
            aria-labelledby="admission-tab-track"
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-2xs p-6 sm:p-8 space-y-5 print:hidden"
          >
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'জমাকৃত আবেদন যাচাই ও A4 ফরম ডাউনলোড' : 'Verify Application & Print A4 Form'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {isBn
                  ? 'আবেদন আইডি (APP-2026-...) অথবা অভিভাবকের ১১ ডিজিটের মোবাইল নম্বর লিখে খুঁজুন।'
                  : 'Enter your Application ID or 11-digit guardian mobile number.'}
              </p>
            </div>

            <form onSubmit={handleTrackSearch} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <label htmlFor="admission-track-query" className="sr-only">
                  {isBn ? 'আবেদন আইডি বা মোবাইল নম্বর' : 'Application ID or Mobile Number'}
                </label>
                <Search
                  aria-hidden="true"
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <input
                  id="admission-track-query"
                  type="text"
                  required
                  aria-required="true"
                  value={trackQuery}
                  onChange={(e) => setTrackQuery(e.target.value)}
                  placeholder="APP-2026-1234 / 018XXXXXXXX"
                  className={`${inputClass} pl-10 font-mono`}
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-6 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition cursor-pointer shrink-0"
              >
                <Search className="w-4 h-4" />
                <span>{isBn ? 'খুঁজুন' : 'Search'}</span>
              </button>
            </form>

            {hasTracked && trackedResults.length === 0 && (
              <div className="p-5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-center space-y-1">
                <AlertCircle className="w-5 h-5 text-amber-600 mx-auto" />
                <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  {isBn ? 'কোনো আবেদন খুঁজে পাওয়া যায়নি' : 'No application found'}
                </p>
                <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
                  {isBn
                    ? 'সঠিক আবেদন আইডি বা মোবাইল নম্বর দিয়ে পুনরায় চেষ্টা করুন।'
                    : 'Please check the Application ID or mobile number and try again.'}
                </p>
              </div>
            )}

            {trackedResults.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {trackedResults.map((rec, idx) => {
                  const clsObj = CLASS_DISPLAY_MAP[rec.grade || ''];
                  const clsLabel = clsObj ? (isBn ? clsObj.bn : clsObj.en) : rec.grade;
                  return (
                    <div
                      key={rec.appId || rec.id || idx}
                      className="p-4 bg-slate-50/60 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-300">
                            {rec.appId || rec.id}
                          </span>
                          <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                            • {isBn ? 'গৃহীত' : 'Received'}
                          </span>
                        </div>
                        <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                          {rec.name}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {clsLabel}
                          {rec.fatherName ? ` • ${isBn ? 'পিতা:' : 'Father:'} ${rec.fatherName}` : ''}
                          {rec.mobile ? ` • ${rec.mobile}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenTrackedSlip(rec)}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-bold transition cursor-pointer shrink-0"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{isBn ? 'A4 ফরম প্রিন্ট' : 'Print A4 Form'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : isSubmitted && applicationRecord ? (
          /* ═══════════════════════════════════════════════════════════ */
          /* ✅ SUCCESS SUMMARY + OFFICIAL A4 FORM                       */
          /* ═══════════════════════════════════════════════════════════ */
          <div className="space-y-5 print:space-y-0">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-300 dark:border-emerald-800 p-5 sm:p-6 shadow-2xs space-y-4 print:hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 size={22} />
                  </div>
                  <div className="space-y-0.5">
                    <span className="font-mono text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-300">
                      {isBn ? 'আবেদন আইডি:' : 'Application ID:'} {applicationRecord.appId}
                    </span>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      {isBn
                        ? 'ভর্তি আবেদন সফলভাবে সম্পন্ন হয়েছে'
                        : 'Application Submitted Successfully'}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {applicationRecord.name} •{' '}
                      {CLASS_DISPLAY_MAP[applicationRecord.grade || '']?.[isBn ? 'bn' : 'en'] ||
                        applicationRecord.grade}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handlePrintSlip}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Printer size={15} />
                    <span>{isBn ? 'A4 ফরম প্রিন্ট / PDF' : 'Print / Save PDF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <UserPlus size={15} />
                    <span>{isBn ? 'নতুন আবেদন' : 'New Application'}</span>
                  </button>
                </div>
              </div>

              {smsDeliveryStatus && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <Send size={14} className="text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
                    <span>
                      <strong>{smsDeliveryStatus.recipientMobile}</strong> —{' '}
                      {smsDeliveryStatus.sent
                        ? isBn
                          ? `নিশ্চিতকরণ SMS পাঠানো হয়েছে (${smsDeliveryStatus.timestamp})`
                          : `Confirmation SMS sent (${smsDeliveryStatus.timestamp})`
                        : smsDeliveryStatus.messageText}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleResendSMS}
                    disabled={smsDeliveryStatus.isResending}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[#0B5D3B] dark:text-emerald-300 font-bold text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      size={12}
                      className={smsDeliveryStatus.isResending ? 'animate-spin' : ''}
                    />
                    <span>{isBn ? 'পুনরায় SMS' : 'Resend SMS'}</span>
                  </button>
                </div>
              )}
            </div>

            <OfficialAdmissionForm
              data={{
                ...applicationRecord,
                qrCodeUrl,
              }}
              settings={schoolSettings}
              onPrint={handlePrintSlip}
              onClose={handleResetForm}
            />
          </div>
        ) : (
          /* ═══════════════════════════════════════════════════════════ */
          /* 📝 BESPOKE UNIFIED EDITORIAL ADMISSION SHEET                */
          /* ═══════════════════════════════════════════════════════════ */
          <form
            id="admission-panel-apply"
            role="tabpanel"
            aria-labelledby="admission-tab-apply"
            onSubmit={handleSubmitApplication}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-sm overflow-hidden print:hidden"
          >
            {/* Minimal Top Step Navigator Strip */}
            <div className="px-5 sm:px-8 py-3.5 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-bold">
                {[
                  { id: 'admission-step-1', num: isBn ? '০১' : '01', label: isBn ? 'ভর্তি' : 'Class', done: stepStatus.step1Academic },
                  { id: 'admission-step-2', num: isBn ? '০২' : '02', label: isBn ? 'শিক্ষার্থী' : 'Student', done: stepStatus.step2Personal },
                  { id: 'admission-step-3', num: isBn ? '০৩' : '03', label: isBn ? 'অভিভাবক' : 'Parents', done: stepStatus.step3Parents },
                  { id: 'admission-step-4', num: isBn ? '০৪' : '04', label: isBn ? 'ঠিকানা' : 'Address', done: stepStatus.step4Address },
                ].map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() =>
                      document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                    className={`inline-flex items-center gap-1.5 py-1 transition cursor-pointer ${
                      s.done
                        ? 'text-[#0B5D3B] dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {s.done ? (
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <span className="font-mono text-[11px] opacity-75">{s.num}</span>
                    )}
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span className="text-rose-500 font-bold">*</span>{' '}
                {isBn ? 'আবশ্যক তথ্য' : 'Required fields'}
              </span>
            </div>

            {errorNotice && (
              <div
                role="alert"
                aria-live="assertive"
                className="mx-5 sm:mx-8 mt-5 p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200 rounded-xl text-xs sm:text-sm font-bold flex items-start gap-2.5"
              >
                <AlertCircle size={18} aria-hidden="true" className="text-rose-600 shrink-0 mt-0.5" />
                <span>{errorNotice}</span>
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {/* ── STEP 01: ADMISSION & CLASS ── */}
              <section id="admission-step-1" className="scroll-mt-24 p-5 sm:p-8 space-y-5">
                <FormSectionHeading
                  step={isBn ? '০১' : '01'}
                  title={isBn ? 'ভর্তির শ্রেণি ও ধরন' : 'Admission Type & Class'}
                  done={stepStatus.step1Academic}
                />

                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                  {/* Segmented Admission Type Toggle */}
                  <div className="md:col-span-5">
                    <span className={labelClass}>
                      {isBn ? 'ভর্তির ধরন' : 'Admission Type'}{' '}
                      <span className="text-rose-500">*</span>
                    </span>
                    <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
                      {(
                        [
                          { val: 'new', bn: 'নতুন ভর্তি', en: 'New Admission' },
                          { val: 'old', bn: 'পুরাতন শিক্ষার্থী', en: 'Re-admission' },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.val}
                          type="button"
                          onClick={() => setAdmissionType(t.val)}
                          className={`min-h-[38px] rounded-lg text-xs font-bold transition cursor-pointer ${
                            admissionType === t.val
                              ? 'bg-[#0B5D3B] text-white shadow-2xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                          }`}
                        >
                          {isBn ? t.bn : t.en}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Quick One-Tap Class Selector Pills */}
                  <div className="md:col-span-7">
                    <span className={labelClass}>
                      {isBn ? 'ভর্তিচ্ছু শ্রেণি' : 'Select Class'}{' '}
                      <span className="text-rose-500">*</span>
                    </span>
                    <div className="grid grid-cols-5 gap-2">
                      {CLASS_OPTIONS.map((cls) => {
                        const active = selectedClass === cls.value;
                        return (
                          <button
                            key={cls.value}
                            type="button"
                            onClick={() => handleSelectClass(cls.value)}
                            className={`min-h-[44px] rounded-xl text-xs sm:text-[13px] font-bold border transition cursor-pointer ${
                              active
                                ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-2xs'
                                : 'bg-slate-50/70 dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#0B5D3B]/50'
                            }`}
                          >
                            {isBn ? cls.shortBn : cls.en.replace('Class ', '')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="adm-section" className={labelClass}>
                      {isBn ? 'পছন্দসই শাখা' : 'Preferred Section'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <select
                      id="adm-section"
                      value={section}
                      onChange={(e) => setSection(e.target.value)}
                      className={selectClass}
                    >
                      <option value="A">{isBn ? 'শাখা ক (A)' : 'Section A'}</option>
                      <option value="B">{isBn ? 'শাখা খ (B)' : 'Section B'}</option>
                      <option value="C">{isBn ? 'শাখা গ (C)' : 'Section C'}</option>
                    </select>
                  </div>

                  {isHigherClass && (
                    <>
                      <div>
                        <label htmlFor="adm-group" className={labelClass}>
                          {isBn ? 'বিভাগ / গ্রুপ' : 'Academic Group'}
                        </label>
                        <select
                          id="adm-group"
                          value={group}
                          onChange={(e) =>
                            setGroup(
                              e.target.value as
                                | 'সাধারণ'
                                | 'বিজ্ঞান'
                                | 'মানবিক'
                                | 'ব্যবসায় শিক্ষা'
                            )
                          }
                          className={selectClass}
                        >
                          <option value="সাধারণ">{isBn ? 'সাধারণ' : 'General'}</option>
                          <option value="বিজ্ঞান">{isBn ? 'বিজ্ঞান (Science)' : 'Science'}</option>
                          <option value="মানবিক">{isBn ? 'মানবিক (Humanities)' : 'Humanities'}</option>
                          <option value="ব্যবসায় শিক্ষা">
                            {isBn ? 'ব্যবসায় শিক্ষা (Business)' : 'Business Studies'}
                          </option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="adm-optional" className={labelClass}>
                          {isBn ? '৪র্থ / ঐচ্ছিক বিষয়' : '4th / Optional Subject'}
                        </label>
                        <select
                          id="adm-optional"
                          value={optionalSubject}
                          onChange={(e) => setOptionalSubject(e.target.value)}
                          className={selectClass}
                        >
                          {optionalSubjectOptions.map((opt) => (
                            <option key={opt.code || opt.name} value={opt.name}>
                              {opt.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label
                    htmlFor="admissionIsStipend"
                    className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      id="admissionIsStipend"
                      checked={isStipend}
                      onChange={(e) => setIsStipend(e.target.checked)}
                      className="w-4 h-4 accent-[#0B5D3B] rounded cursor-pointer"
                    />
                    <span>
                      {isBn ? 'শিক্ষার্থী উপবৃত্তি সুবিধাভোগী' : 'Stipend beneficiary'}
                    </span>
                  </label>

                  {isStipend && (
                    <select
                      value={stipendCategory}
                      onChange={(e) => setStipendCategory(e.target.value)}
                      aria-label={isBn ? 'উপবৃত্তি ক্যাটাগরি' : 'Stipend category'}
                      className="h-9 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none"
                    >
                      <option value="সাধারণ উপবৃত্তি">সাধারণ উপবৃত্তি</option>
                      <option value="মেধাভিত্তিক উপবৃত্তি">মেধাভিত্তিক উপবৃত্তি</option>
                      <option value="বিশেষ সহায়তা">বিশেষ সহায়তা</option>
                    </select>
                  )}
                </div>
              </section>

              {/* ── STEP 02: STUDENT DETAILS ── */}
              <section id="admission-step-2" className="scroll-mt-24 p-5 sm:p-8 space-y-4">
                <FormSectionHeading
                  step={isBn ? '০২' : '02'}
                  title={isBn ? 'শিক্ষার্থীর ব্যক্তিগত তথ্য' : 'Student Particulars'}
                  done={stepStatus.step2Personal}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="adm-name-bn" className={labelClass}>
                      {isBn ? 'শিক্ষার্থীর নাম (বাংলায়)' : 'Full Name (Bangla)'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="adm-name-bn"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={isBn ? 'যেমন: মোঃ আরমান হোসেন' : 'Full name in Bangla'}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="adm-name-en" className={labelClass}>
                      {isBn ? 'নাম (ইংরেজিতে বড় অক্ষরে)' : 'Full Name (English, Block Letters)'}
                    </label>
                    <input
                      id="adm-name-en"
                      type="text"
                      value={fullNameEn}
                      onChange={(e) => setFullNameEn(e.target.value.toUpperCase())}
                      placeholder="MD. ARMAN HOSSAIN"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label htmlFor="adm-dob" className={labelClass}>
                      {isBn ? 'জন্ম তারিখ' : 'Date of Birth'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="adm-dob"
                      type="date"
                      required
                      value={dob}
                      onChange={(e) => setDob(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="adm-breg"
                        className="text-xs sm:text-[13px] font-bold text-slate-700 dark:text-slate-300"
                      >
                        {isBn ? 'জন্ম নিবন্ধন নং' : 'Birth Reg. No.'}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <span
                        className={`text-[11px] font-mono font-bold ${
                          birthRegDigitCount >= 17
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {isBn ? `${toBanglaDigits(birthRegDigitCount)}/১৭` : `${birthRegDigitCount}/17`}
                      </span>
                    </div>
                    <input
                      id="adm-breg"
                      type="text"
                      required
                      value={birthRegNo}
                      onChange={(e) => setBirthRegNo(e.target.value)}
                      placeholder={isBn ? '১৭ সংখ্যার নম্বর' : '17-digit number'}
                      className={`${inputClass} font-mono`}
                    />
                  </div>

                  <div>
                    <span className={labelClass}>
                      {isBn ? 'লিঙ্গ' : 'Gender'} <span className="text-rose-500">*</span>
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 p-1 h-11 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
                      {(
                        [
                          { val: 'পুরুষ', bn: 'ছাত্র', en: 'Male' },
                          { val: 'নারী', bn: 'ছাত্রী', en: 'Female' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={() => setGender(opt.val)}
                          className={`rounded-lg text-xs font-bold transition cursor-pointer ${
                            gender === opt.val
                              ? 'bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 shadow-2xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {isBn ? opt.bn : opt.en}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="adm-religion" className={labelClass}>
                      {isBn ? 'ধর্ম' : 'Religion'} <span className="text-rose-500">*</span>
                    </label>
                    <select
                      id="adm-religion"
                      value={religion}
                      onChange={(e) =>
                        setReligion(
                          e.target.value as
                            | 'ইসলাম'
                            | 'হিন্দু'
                            | 'খ্রিস্টান'
                            | 'বৌদ্ধ'
                            | 'অন্যান্য'
                        )
                      }
                      className={selectClass}
                    >
                      <option value="ইসলাম">{isBn ? 'ইসলাম' : 'Islam'}</option>
                      <option value="হিন্দু">{isBn ? 'হিন্দু' : 'Hinduism'}</option>
                      <option value="বৌদ্ধ">{isBn ? 'বৌদ্ধ' : 'Buddhism'}</option>
                      <option value="খ্রিস্টান">{isBn ? 'খ্রিস্টান' : 'Christianity'}</option>
                      <option value="অন্যান্য">{isBn ? 'অন্যান্য' : 'Other'}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
                  <div>
                    <label htmlFor="adm-blood" className={labelClass}>
                      {isBn ? 'রক্তের গ্রুপ' : 'Blood Group'}
                    </label>
                    <select
                      id="adm-blood"
                      value={bloodGroup}
                      onChange={(e) => setBloodGroup(e.target.value)}
                      className={selectClass}
                    >
                      <option value="">{isBn ? 'নির্বাচন করুন' : 'Select'}</option>
                      {['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-2">
                    <label htmlFor="adm-mobile" className={labelClass}>
                      {isBn ? 'অভিভাবকের সচল মোবাইল নম্বর' : 'Guardian Mobile Number'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="adm-mobile"
                      type="tel"
                      required
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className={`${inputClass} font-mono`}
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {isBn
                        ? 'এই নম্বরে নিশ্চিতকরণ SMS ও আবেদন আইডি পাঠানো হবে।'
                        : 'Confirmation SMS and Application ID will be sent here.'}
                    </p>
                  </div>

                  <div>
                    <span className={labelClass}>
                      {isBn ? 'পাসপোর্ট ছবি' : 'Passport Photo'}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <label className="relative flex-1 h-11 px-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#0B5D3B] bg-slate-50/70 dark:bg-slate-950 flex items-center justify-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoChange}
                          className="sr-only"
                        />
                        <Camera size={15} className="text-[#0B5D3B] dark:text-emerald-400" />
                        <span className="truncate">
                          {photo
                            ? isBn
                              ? 'পরিবর্তন'
                              : 'Change'
                            : isBn
                            ? 'ছবি আপলোড'
                            : 'Upload'}
                        </span>
                      </label>

                      {photo && (
                        <div className="relative w-11 h-11 rounded-xl overflow-hidden border border-slate-300 shrink-0">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={photo} alt="Student" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setPhoto('')}
                            aria-label={isBn ? 'ছবি মুছুন' : 'Remove photo'}
                            className="absolute top-0 right-0 w-4 h-4 bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X size={10} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </section>

              {/* ── STEP 03: PARENTS INFORMATION ── */}
              <section id="admission-step-3" className="scroll-mt-24 p-5 sm:p-8 space-y-5">
                <FormSectionHeading
                  step={isBn ? '০৩' : '03'}
                  title={isBn ? 'পিতা ও মাতার বিবরণী' : "Parents' Information"}
                  done={stepStatus.step3Parents}
                />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Father Column */}
                  <div className="space-y-3.5">
                    <h3 className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 pb-2 border-b border-slate-100 dark:border-slate-800">
                      {isBn ? 'পিতার তথ্য' : "Father's Details"}
                    </h3>
                    <div>
                      <label htmlFor="adm-father-bn" className={labelClass}>
                        {isBn ? 'পিতার নাম (বাংলায়)' : "Father's Name (Bangla)"}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        id="adm-father-bn"
                        type="text"
                        required
                        value={fatherName}
                        onChange={(e) => setFatherName(e.target.value)}
                        placeholder={isBn ? 'পিতার পূর্ণ নাম' : "Father's full name"}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="adm-father-en" className={labelClass}>
                        {isBn ? 'পিতার নাম (English)' : "Father's Name (English)"}
                      </label>
                      <input
                        id="adm-father-en"
                        type="text"
                        value={fatherNameEn}
                        onChange={(e) => setFatherNameEn(e.target.value.toUpperCase())}
                        placeholder="FATHER'S NAME"
                        className={inputClass}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="adm-father-mob" className={labelClass}>
                          {isBn ? 'মোবাইল' : 'Mobile'}
                        </label>
                        <input
                          id="adm-father-mob"
                          type="tel"
                          value={fatherMobile}
                          onChange={(e) => setFatherMobile(e.target.value)}
                          placeholder="01XXXXXXXXX"
                          className={`${inputClass} font-mono`}
                        />
                      </div>
                      <div>
                        <label htmlFor="adm-father-occ" className={labelClass}>
                          {isBn ? 'পেশা' : 'Occupation'}
                        </label>
                        <input
                          id="adm-father-occ"
                          type="text"
                          value={fatherOcc}
                          onChange={(e) => setFatherOcc(e.target.value)}
                          placeholder={isBn ? 'ব্যবসা / চাকরি' : 'Occupation'}
                          className={inputClass}
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="adm-father-nid" className={labelClass}>
                        {isBn ? 'পিতার এনআইডি নং' : "Father's NID No."}
                      </label>
                      <input
                        id="adm-father-nid"
                        type="text"
                        value={fatherNid}
                        onChange={(e) => setFatherNid(e.target.value)}
                        placeholder={isBn ? 'জাতীয় পরিচয়পত্র নম্বর' : 'NID number'}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                  </div>

                  {/* Mother Column */}
                  <div className="space-y-3.5 md:pl-6 md:border-l md:border-slate-100 dark:md:border-slate-800">
                    <h3 className="text-xs font-extrabold text-[#0B5D3B] dark:text-emerald-400 pb-2 border-b border-slate-100 dark:border-slate-800">
                      {isBn ? 'মাতার তথ্য' : "Mother's Details"}
                    </h3>
                    <div>
                      <label htmlFor="adm-mother-bn" className={labelClass}>
                        {isBn ? 'মাতার নাম (বাংলায়)' : "Mother's Name (Bangla)"}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        id="adm-mother-bn"
                        type="text"
                        required
                        value={motherName}
                        onChange={(e) => setMotherName(e.target.value)}
                        placeholder={isBn ? 'মাতার পূর্ণ নাম' : "Mother's full name"}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="adm-mother-en" className={labelClass}>
                        {isBn ? 'মাতার নাম (English)' : "Mother's Name (English)"}
                      </label>
                      <input
                        id="adm-mother-en"
                        type="text"
                        value={motherNameEn}
                        onChange={(e) => setMotherNameEn(e.target.value.toUpperCase())}
                        placeholder="MOTHER'S NAME"
                        className={inputClass}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="adm-mother-mob" className={labelClass}>
                          {isBn ? 'মোবাইল' : 'Mobile'}
                        </label>
                        <input
                          id="adm-mother-mob"
                          type="tel"
                          value={motherMobile}
                          onChange={(e) => setMotherMobile(e.target.value)}
                          placeholder="01XXXXXXXXX"
                          className={`${inputClass} font-mono`}
                        />
                      </div>
                      <div>
                        <label htmlFor="adm-mother-occ" className={labelClass}>
                          {isBn ? 'পেশা' : 'Occupation'}
                        </label>
                        <input
                          id="adm-mother-occ"
                          type="text"
                          value={motherOcc}
                          onChange={(e) => setMotherOcc(e.target.value)}
                          placeholder={isBn ? 'গৃহিণী / শিক্ষিকা' : 'Occupation'}
                          className={inputClass}
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="adm-mother-nid" className={labelClass}>
                        {isBn ? 'মাতার এনআইডি নং' : "Mother's NID No."}
                      </label>
                      <input
                        id="adm-mother-nid"
                        type="text"
                        value={motherNid}
                        onChange={(e) => setMotherNid(e.target.value)}
                        placeholder={isBn ? 'জাতীয় পরিচয়পত্র নম্বর' : 'NID number'}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* ── STEP 04: STRUCTURED ADDRESS ── */}
              <section id="admission-step-4" className="scroll-mt-24 p-5 sm:p-8">
                <FormSectionHeading
                  step={isBn ? '০৪' : '04'}
                  title={isBn ? 'বর্তমান ও স্থায়ী ঠিকানা' : 'Residential Address'}
                  done={stepStatus.step4Address}
                />
                <AddressFieldsGroup
                  present={presentAddress}
                  permanent={permanentAddress}
                  isSameAddress={isSameAddress}
                  onChangePresent={setPresentAddress}
                  onChangePermanent={setPermanentAddress}
                  onToggleSameAddress={setIsSameAddress}
                  lang={lang}
                  requiredPresentVillage={true}
                  requiredPermanentVillage={!isSameAddress}
                  idPrefix="public-adm"
                />
              </section>

              {/* ── STEP 05: PREVIOUS INSTITUTION ── */}
              <section className="p-5 sm:p-8">
                <FormSectionHeading
                  step={isBn ? '০৫' : '05'}
                  title={isBn ? 'পূর্ববর্তী শিক্ষা প্রতিষ্ঠান' : 'Previous School'}
                  hint={isBn ? 'প্রযোজ্য ক্ষেত্রে পূরণ করুন (ঐচ্ছিক)' : 'Optional — fill if applicable'}
                />
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-6">
                    <label htmlFor="adm-prev-school" className={labelClass}>
                      {isBn ? 'বিদ্যালয়ের নাম' : 'School Name'}
                    </label>
                    <input
                      id="adm-prev-school"
                      type="text"
                      value={prevSchoolName}
                      onChange={(e) => setPrevSchoolName(e.target.value)}
                      placeholder={isBn ? 'পূর্বে অধ্যয়নকৃত বিদ্যালয়ের নাম' : 'Previous school name'}
                      className={inputClass}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label htmlFor="adm-prev-class" className={labelClass}>
                      {isBn ? 'শ্রেণি / ফলাফল' : 'Class / GPA'}
                    </label>
                    <input
                      id="adm-prev-class"
                      type="text"
                      value={prevGpa || prevClass}
                      onChange={(e) => {
                        setPrevGpa(e.target.value);
                        setPrevClass('');
                      }}
                      placeholder={isBn ? 'যেমন: ৫ম / GPA 5.00' : 'e.g. Class 5 / GPA 5.00'}
                      className={inputClass}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label htmlFor="adm-prev-roll" className={labelClass}>
                      {isBn ? 'পূর্বের রোল' : 'Previous Roll'}
                    </label>
                    <input
                      id="adm-prev-roll"
                      type="text"
                      value={prevRoll}
                      onChange={(e) => setPrevRoll(e.target.value)}
                      placeholder={isBn ? 'রোল নম্বর' : 'Roll no.'}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </div>
              </section>

              {/* ── DECLARATION & SUBMIT FOOTER ── */}
              <section className="p-5 sm:p-8 bg-slate-50/60 dark:bg-slate-900/60 space-y-4">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-800 dark:text-slate-200">
                    {isBn ? 'ভর্তির দিন সাথে আনতে হবে:' : 'Bring on admission day:'}
                  </strong>{' '}
                  {isBn
                    ? 'জন্ম নিবন্ধন সনদের কপি, ছাড়পত্র (TC), পিতা-মাতার এনআইডি কপি এবং ২ কপি পাসপোর্ট ছবি।'
                    : "Birth certificate copy, TC (if applicable), Parents' NID copies & 2 passport photos."}
                </p>

                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={declaredCorrect}
                    onChange={(e) => setDeclaredCorrect(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#0B5D3B] cursor-pointer mt-0.5 shrink-0"
                  />
                  <span className="text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-200">
                    {isBn
                      ? 'আমি অঙ্গীকার করছি যে উপরে প্রদত্ত সকল তথ্য সম্পূর্ণ সত্য ও সঠিক।'
                      : 'I declare that all information provided above is true and accurate.'}
                  </span>
                </label>

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center gap-1.5 transition cursor-pointer order-2 sm:order-1"
                  >
                    <RotateCcw size={14} />
                    <span>{isBn ? 'ফরম রিসেট' : 'Reset Form'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmitting || !declaredCorrect}
                    className="w-full sm:w-auto min-h-[44px] px-7 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white font-extrabold text-sm shadow-sm transition active:scale-[0.98] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 order-1 sm:order-2"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw size={16} className="animate-spin" />
                        <span>{isBn ? 'জমা দেওয়া হচ্ছে...' : 'Submitting...'}</span>
                      </>
                    ) : (
                      <span>{isBn ? 'ভর্তি আবেদন জমা দিন' : 'Submit Admission Application'}</span>
                    )}
                  </button>
                </div>
              </section>
            </div>
          </form>
        )}
      </main>

      <PublicPortalFooter settings={schoolSettings} lang={lang} maxWidthClass="max-w-6xl" />
    </div>
  );
}

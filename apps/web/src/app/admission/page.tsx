'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  ChevronDown,
  Phone,
  ShieldCheck,
  Check,
  User,
  Users,
  MapPin,
  GraduationCap,
  School,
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
import { normalizeRollDigits, toBanglaDigits } from '@/lib/resultPortalUtils';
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

interface ProSelectOption {
  value: string;
  label: string;
}

function ProSelect({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  placeholder,
  compact = false,
}: {
  id?: string;
  value: string;
  options: ProSelectOption[];
  onChange: (nextValue: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const listId = `${id || 'select'}-listbox`;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const selected = options.find((opt) => opt.value === value);
  const displayLabel = selected?.label || placeholder || options[0]?.label || '';
  const isPlaceholder = !selected || (!selected.value && Boolean(placeholder));

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) {
              setOpen(true);
              return;
            }
            const idx = Math.max(0, options.findIndex((o) => o.value === value));
            const nextIdx =
              e.key === 'ArrowDown'
                ? (idx + 1) % options.length
                : (idx - 1 + options.length) % options.length;
            if (options[nextIdx]) onChange(options[nextIdx].value);
          }
        }}
        className={`w-full ${
          compact ? 'h-8.5 text-xs' : 'h-9.5 text-[13px]'
        } pl-3.5 pr-2 flex items-center justify-between gap-2 bg-white dark:bg-slate-950 border ${
          open
            ? 'border-[#155b56] ring-2 ring-[#2ca59d]/20'
            : 'border-slate-400/75 dark:border-slate-700 hover:border-[#155b56]'
        } rounded-full font-medium text-left outline-none transition cursor-pointer shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)]`}
      >
        <span
          className={`truncate ${
            isPlaceholder
              ? 'text-slate-400 dark:text-slate-500'
              : 'text-slate-900 dark:text-white'
          }`}
        >
          {displayLabel}
        </span>
        <span
          aria-hidden="true"
          className={`w-5.5 h-5.5 rounded-full flex items-center justify-center shrink-0 transition-all ${
            open
              ? 'bg-[#155b56] text-white rotate-180'
              : 'bg-[#e6f4f2] dark:bg-slate-800 text-[#155b56] dark:text-emerald-400'
          }`}
        >
          <ChevronDown className="w-3.5 h-3.5 stroke-[2.4]" />
        </span>
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 z-50 max-h-56 overflow-auto rounded-xl bg-white dark:bg-slate-900 border border-[#9fd0c8] dark:border-slate-700 shadow-lg shadow-slate-900/10 py-1"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <li key={`${opt.value}-${opt.label}`} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-3.5 py-2 text-left text-[13px] flex items-center justify-between gap-2 transition cursor-pointer ${
                    active
                      ? 'bg-[#e8f6f4] dark:bg-emerald-950/60 text-[#155b56] dark:text-emerald-300 font-bold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {active && (
                    <Check className="w-3.5 h-3.5 text-[#155b56] dark:text-emerald-400 shrink-0 stroke-[2.5]" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Floating Pill-Legend Fieldset Box matching the user's reference style */
function PillFieldset({
  id,
  title,
  icon,
  done = false,
  children,
}: {
  id?: string;
  title: string;
  icon: React.ReactNode;
  done?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-24 relative rounded-2xl border-[1.5px] border-[#8ec7be] dark:border-emerald-800/70 bg-[#f2faf9] dark:bg-slate-900/90 px-4 sm:px-5 pt-7 pb-5 shadow-[0_2px_10px_-4px_rgba(21,91,86,0.08)]"
    >
      <div className="absolute -top-4 left-4 inline-flex items-center gap-2 pl-1 pr-4 py-1 rounded-full bg-gradient-to-r from-[#175c6e] to-[#14584f] text-white shadow-sm">
        <span
          aria-hidden="true"
          className={`w-6.5 h-6.5 rounded-full flex items-center justify-center shrink-0 ${
            done ? 'bg-emerald-500 text-white' : 'bg-[#2fb3ab] text-white'
          }`}
        >
          {done ? <Check className="w-3.5 h-3.5 stroke-[2.8]" /> : icon}
        </span>
        <h2 className="text-xs sm:text-[13px] font-extrabold tracking-wide whitespace-nowrap">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

export default function PublicOnlineAdmissionPage() {
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings | null>(null);
  const [lang, setLang] = useState<AppLanguage>('bn');

  const isBn = lang === 'bn';
  const currentYear = new Date().getFullYear();
  const defaultSessionYear = currentYear >= 2026 ? '২০২৭' : toBanglaDigits(currentYear);

  // ── Form State ──
  const [fullName, setFullName] = useState('');
  const [fullNameEn, setFullNameEn] = useState('');
  const [selectedClass, setSelectedClass] = useState('6th');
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
    const suffix = String((new Date().getTime() % 9000) + 1000).slice(0, 4);
    const autoAppId = `APP-${currentYear}-${suffix}`;

    const studentData = {
      id: autoAppId,
      appId: autoAppId,
      session: defaultSessionYear,
      name: fullName.trim(),
      nameEn: fullNameEn.trim(),
      grade: selectedClass,
      section: 'A',
      branch: 'A',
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
    setFullName('');
    setFullNameEn('');
    setSelectedClass('6th');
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
        section: 'A',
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
  const schoolPhone = schoolSettings?.phone?.trim() || '01309-106184';
  const birthRegDigitCount = normalizeNumericField(birthRegNo).length;
  const selectedClassLabel =
    CLASS_DISPLAY_MAP[selectedClass]?.[isBn ? 'bn' : 'en'] || selectedClass;
  const progressPercent = Math.round((stepStatus.completedCount / 4) * 100);

  // Signature Pill Inputs & Inline Labels matching the user's uploaded style
  const pillInputClass =
    'flex-1 min-w-0 h-9.5 px-3.5 bg-white dark:bg-slate-950 border border-slate-400/75 dark:border-slate-700 hover:border-[#155b56] focus:border-[#155b56] focus:ring-2 focus:ring-[#2ca59d]/20 rounded-full text-[13px] font-medium text-slate-900 dark:text-white placeholder:text-slate-400 outline-none transition shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)]';
  const inlineFieldRow = 'flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5';
  const inlineLabel =
    'text-[12.5px] font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0';

  // ── IF ONLINE ADMISSION IS SUSPENDED ──
  if (schoolSettings && schoolSettings.onlineAdmissionEnabled === false) {
    return (
      <div className="min-h-screen bg-[#eaf4f5] dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 flex flex-col">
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
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-[#8ec7be] dark:border-slate-800 shadow-xs text-center space-y-4 w-full">
            <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-full mx-auto flex items-center justify-center">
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
                className="min-h-[40px] inline-flex items-center px-5 py-2 bg-[#155b56] hover:bg-[#0f4642] text-white font-bold text-xs rounded-full transition"
              >
                {isBn ? 'মূল ওয়েবসাইটে ফিরে যান' : 'Back to Home'}
              </Link>
              <Link
                href="/result"
                className="min-h-[40px] inline-flex items-center px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-full border border-slate-200 dark:border-slate-700 transition"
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
    <div className="min-h-screen bg-[#eaf4f5] dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 flex flex-col selection:bg-[#155b56] selection:text-white print:bg-white print:text-black print:block print:min-h-0 print:p-0 print:m-0">
      <PublicPortalHeader
        activePortal="admission"
        settings={schoolSettings}
        lang={lang}
        onLangChange={handleLangChange}
        maxWidthClass="max-w-6xl"
      />

      {/* ── FULL SITE-WIDTH PAGE HEADER ── */}
      {!showBlankFormModal && (
        <section className="bg-white/95 dark:bg-slate-900 border-b border-[#b9dcd6] dark:border-slate-800 print:hidden">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-bold text-[#155b56] dark:text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-[#2fb3ab]" />
                <span>
                  {isBn
                    ? `ভর্তি শিক্ষাবর্ষ ${defaultSessionYear}`
                    : `Admission Session ${normalizeNumericField(defaultSessionYear)}`}
                </span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span className="truncate text-slate-500 dark:text-slate-400">{schoolName}</span>
              </div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white mt-0.5">
                {isBn ? 'অনলাইন ভর্তি আবেদন' : 'Online Student Admission'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {schoolAddress} —{' '}
                {isBn
                  ? 'সঠিক তথ্য পূরণ করে অনলাইনে আবেদন জমা দিন ও তাৎক্ষণিক A4 কপি সংগ্রহ করুন।'
                  : 'Complete your admission application and download your official A4 form.'}
              </p>
            </div>

            {!isSubmitted && (
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <div
                  role="tablist"
                  aria-label={isBn ? 'ভর্তি পোর্টাল ট্যাব' : 'Admission portal tabs'}
                  className="inline-flex items-center p-1 rounded-full bg-[#e8f4f3] dark:bg-slate-800 border border-[#b4dad3] dark:border-slate-700"
                >
                  <button
                    id="admission-tab-apply"
                    type="button"
                    role="tab"
                    aria-selected={portalTab === 'apply'}
                    aria-controls="admission-panel-apply"
                    tabIndex={portalTab === 'apply' ? 0 : -1}
                    onClick={() => setPortalTab('apply')}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 px-4 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
                      portalTab === 'apply'
                        ? 'bg-[#155b56] text-white shadow-2xs'
                        : 'text-slate-700 dark:text-slate-300 hover:text-[#155b56]'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isBn ? 'আবেদন ফরম' : 'Apply'}</span>
                  </button>
                  <button
                    id="admission-tab-track"
                    type="button"
                    role="tab"
                    aria-selected={portalTab === 'track'}
                    aria-controls="admission-panel-track"
                    tabIndex={portalTab === 'track' ? 0 : -1}
                    onClick={() => setPortalTab('track')}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 px-4 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
                      portalTab === 'track'
                        ? 'bg-[#155b56] text-white shadow-2xs'
                        : 'text-slate-700 dark:text-slate-300 hover:text-[#155b56]'
                    }`}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isBn ? 'আবেদন যাচাই' : 'Verify / Track'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowBlankFormModal(true)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white dark:bg-slate-900 hover:bg-[#e8f6f4] dark:hover:bg-slate-800 border border-[#8ec7be] dark:border-slate-700 text-xs font-bold text-[#155b56] dark:text-emerald-300 shadow-2xs transition cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isBn ? 'ফাঁকা A4 ফরম' : 'Blank A4 Form'}</span>
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── FULL SITE-WIDTH WORKSPACE (max-w-6xl, 12-Col Grid) ── */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 print:p-0 print:m-0 print:max-w-none print:w-full"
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
            className="pt-3 print:hidden"
          >
            <PillFieldset
              title={isBn ? 'আবেদন যাচাই ও A4 ফরম ডাউনলোড' : 'Verify Application & Print A4 Form'}
              icon={<Search className="w-3.5 h-3.5" />}
            >
              <div className="space-y-4">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {isBn
                    ? 'আবেদন আইডি (APP-2026-...) অথবা অভিভাবকের ১১ ডিজিটের মোবাইল নম্বর লিখে খুঁজুন।'
                    : 'Search using your Application ID or guardian mobile number.'}
                </p>

                <form onSubmit={handleTrackSearch} className="flex flex-col sm:flex-row gap-3 max-w-2xl">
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
                      className={`${pillInputClass} w-full pl-10 font-mono`}
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-9.5 px-6 rounded-full bg-[#155b56] hover:bg-[#0f4642] text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{isBn ? 'আবেদন খুঁজুন' : 'Search'}</span>
                  </button>
                </form>

                {hasTracked && trackedResults.length === 0 && (
                  <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-center space-y-1 max-w-2xl">
                    <AlertCircle className="w-5 h-5 text-amber-600 mx-auto" />
                    <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      {isBn ? 'কোনো আবেদন খুঁজে পাওয়া যায়নি' : 'No application found'}
                    </p>
                  </div>
                )}

                {trackedResults.length > 0 && (
                  <div className="space-y-2.5 max-w-3xl">
                    {trackedResults.map((rec, idx) => {
                      const clsObj = CLASS_DISPLAY_MAP[rec.grade || ''];
                      const clsLabel = clsObj ? (isBn ? clsObj.bn : clsObj.en) : rec.grade;
                      return (
                        <div
                          key={rec.appId || rec.id || idx}
                          className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-[#b4dad3] dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-extrabold text-[#155b56] dark:text-emerald-300">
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
                            className="h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-full bg-[#155b56] hover:bg-[#0f4642] text-white text-xs font-bold transition cursor-pointer shrink-0"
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
            </PillFieldset>
          </div>
        ) : isSubmitted && applicationRecord ? (
          /* ═══════════════════════════════════════════════════════════ */
          /* ✅ SUCCESS SUMMARY + OFFICIAL A4 FORM                       */
          /* ═══════════════════════════════════════════════════════════ */
          <div className="space-y-5 print:space-y-0">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border-[1.5px] border-[#8ec7be] dark:border-emerald-800 p-5 shadow-xs space-y-4 print:hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#e6f6f3] dark:bg-emerald-950/70 border border-[#9fd0c8] text-[#155b56] dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 size={20} />
                  </div>
                  <div className="space-y-0.5">
                    <span className="font-mono text-xs font-extrabold text-[#155b56] dark:text-emerald-300">
                      {isBn ? 'আবেদন আইডি:' : 'Application ID:'} {applicationRecord.appId}
                    </span>
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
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
                    className="h-9.5 px-5 rounded-full bg-[#155b56] hover:bg-[#0f4642] text-white font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Printer size={14} />
                    <span>{isBn ? 'A4 ফরম প্রিন্ট / PDF' : 'Print / Save PDF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="h-9.5 px-4 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <UserPlus size={14} />
                    <span>{isBn ? 'নতুন আবেদন' : 'New Application'}</span>
                  </button>
                </div>
              </div>

              {smsDeliveryStatus && (
                <div className="p-3 rounded-xl bg-[#f2faf9] dark:bg-slate-800/60 border border-[#b4dad3] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <Send size={13} className="text-[#155b56] dark:text-emerald-400 shrink-0" />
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
                    className="px-3 py-1 rounded-full bg-white dark:bg-slate-900 border border-[#9fd0c8] text-[#155b56] dark:text-emerald-300 font-bold text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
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
          /* 📝 FULL-WIDTH 12-COL PILL-LEGEND FIELDSET ADMISSION FORM    */
          /* ═══════════════════════════════════════════════════════════ */
          <div
            id="admission-panel-apply"
            role="tabpanel"
            aria-labelledby="admission-tab-apply"
            className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:hidden"
          >
            {/* ── LEFT 8 COLUMNS: FLOATING PILL-LEGEND MINT-TEAL FIELDSETS ── */}
            <form onSubmit={handleSubmitApplication} className="lg:col-span-8 space-y-7 pt-2">
              {errorNotice && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200 rounded-2xl text-xs font-bold flex items-start gap-2"
                >
                  <AlertCircle size={16} aria-hidden="true" className="text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorNotice}</span>
                </div>
              )}

              {/* ── FIELDSET 1: CLASS SELECTION ── */}
              <PillFieldset
                id="admission-step-1"
                title={isBn ? 'ভর্তিচ্ছু শ্রেণি নির্বাচন' : 'Class & Course Details'}
                icon={<GraduationCap className="w-3.5 h-3.5" />}
                done={stepStatus.step1Academic}
              >
                <div className="space-y-3.5">
                  <div className={inlineFieldRow}>
                    <span className={`${inlineLabel} sm:w-[110px]`}>
                      {isBn ? 'ভর্তিচ্ছু শ্রেণি:' : 'Select Class:'}{' '}
                      <span className="text-rose-500">*</span>
                    </span>
                    <div className="flex-1 grid grid-cols-5 gap-2">
                      {CLASS_OPTIONS.map((cls) => {
                        const active = selectedClass === cls.value;
                        return (
                          <button
                            key={cls.value}
                            type="button"
                            onClick={() => handleSelectClass(cls.value)}
                            className={`h-9 rounded-full text-xs sm:text-[13px] font-bold border transition cursor-pointer ${
                              active
                                ? 'bg-[#155b56] text-white border-[#155b56] shadow-xs'
                                : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-400/70 dark:border-slate-700 hover:border-[#155b56]'
                            }`}
                          >
                            {isBn ? cls.shortBn : cls.en.replace('Class ', '')}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {isHigherClass && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className={inlineFieldRow}>
                        <label htmlFor="adm-group" className={`${inlineLabel} sm:w-[110px]`}>
                          {isBn ? 'বিভাগ / গ্রুপ:' : 'Group:'}
                        </label>
                        <ProSelect
                          id="adm-group"
                          value={group}
                          onChange={(val) =>
                            setGroup(
                              val as 'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা'
                            )
                          }
                          options={[
                            { value: 'সাধারণ', label: isBn ? 'সাধারণ' : 'General' },
                            { value: 'বিজ্ঞান', label: isBn ? 'বিজ্ঞান (Science)' : 'Science' },
                            { value: 'মানবিক', label: isBn ? 'মানবিক (Humanities)' : 'Humanities' },
                            {
                              value: 'ব্যবসায় শিক্ষা',
                              label: isBn ? 'ব্যবসায় শিক্ষা (Business)' : 'Business Studies',
                            },
                          ]}
                        />
                      </div>

                      <div className={inlineFieldRow}>
                        <label htmlFor="adm-optional" className={`${inlineLabel} sm:w-[95px]`}>
                          {isBn ? '৪র্থ বিষয়:' : 'Optional:'}
                        </label>
                        <ProSelect
                          id="adm-optional"
                          value={optionalSubject}
                          onChange={(val) => setOptionalSubject(val)}
                          options={optionalSubjectOptions.map((opt) => ({
                            value: opt.name,
                            label: opt.name,
                          }))}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-[#d4ebe7] dark:border-slate-800">
                    <label
                      htmlFor="admissionIsStipend"
                      className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        id="admissionIsStipend"
                        checked={isStipend}
                        onChange={(e) => setIsStipend(e.target.checked)}
                        className="w-4 h-4 accent-[#155b56] rounded cursor-pointer"
                      />
                      <span>
                        {isBn ? 'শিক্ষার্থী উপবৃত্তি সুবিধাভোগী' : 'Stipend beneficiary'}
                      </span>
                    </label>

                    {isStipend && (
                      <div className="w-48">
                        <ProSelect
                          value={stipendCategory}
                          onChange={(val) => setStipendCategory(val)}
                          ariaLabel={isBn ? 'উপবৃত্তি ক্যাটাগরি' : 'Stipend category'}
                          compact
                          options={[
                            { value: 'সাধারণ উপবৃত্তি', label: 'সাধারণ উপবৃত্তি' },
                            { value: 'মেধাভিত্তিক উপবৃত্তি', label: 'মেধাভিত্তিক উপবৃত্তি' },
                            { value: 'বিশেষ সহায়তা', label: 'বিশেষ সহায়তা' },
                          ]}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </PillFieldset>

              {/* ── FIELDSET 2: PERSONAL DETAILS (Inline Labels + White Pill Inputs + Gender Radios) ── */}
              <PillFieldset
                id="admission-step-2"
                title={isBn ? 'শিক্ষার্থীর ব্যক্তিগত তথ্য' : 'Personal Details'}
                icon={<User className="w-3.5 h-3.5" />}
                done={stepStatus.step2Personal}
              >
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                    <div className="sm:col-span-9 space-y-3">
                      <div className={inlineFieldRow}>
                        <label htmlFor="adm-name-bn" className={`${inlineLabel} sm:w-[115px]`}>
                          {isBn ? 'শিক্ষার্থীর নাম:' : "Student's Name:"}{' '}
                          <span className="text-rose-500">*</span>
                        </label>
                        <input
                          id="adm-name-bn"
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder={isBn ? 'সম্পূর্ণ নাম বাংলায়' : 'Full name in Bangla'}
                          className={pillInputClass}
                        />
                      </div>

                      <div className={inlineFieldRow}>
                        <label htmlFor="adm-name-en" className={`${inlineLabel} sm:w-[115px]`}>
                          {isBn ? 'নাম (English):' : 'Name (EN):'}
                        </label>
                        <input
                          id="adm-name-en"
                          type="text"
                          value={fullNameEn}
                          onChange={(e) => setFullNameEn(e.target.value.toUpperCase())}
                          placeholder="MD. ARMAN HOSSAIN"
                          className={pillInputClass}
                        />
                      </div>

                      <div className={inlineFieldRow}>
                        <label htmlFor="adm-breg" className={`${inlineLabel} sm:w-[115px]`}>
                          {isBn ? 'জন্ম নিবন্ধন:' : 'Birth Reg.:'}{' '}
                          <span className="text-rose-500">*</span>
                        </label>
                        <div className="flex-1 flex items-center gap-2 min-w-0">
                          <input
                            id="adm-breg"
                            type="text"
                            required
                            value={birthRegNo}
                            onChange={(e) => setBirthRegNo(e.target.value)}
                            placeholder={isBn ? '১৭ সংখ্যার জন্ম নিবন্ধন নম্বর' : '17-digit number'}
                            className={`${pillInputClass} font-mono`}
                          />
                          <span
                            className={`text-[11px] font-mono font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                              birthRegDigitCount >= 17
                                ? 'bg-emerald-100 text-[#155b56]'
                                : 'bg-white text-slate-500 border border-slate-300'
                            }`}
                          >
                            {isBn ? `${toBanglaDigits(birthRegDigitCount)}/১৭` : `${birthRegDigitCount}/17`}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Compact Passport Photo Frame */}
                    <div className="sm:col-span-3 flex flex-col items-center">
                      <div className="relative w-24 h-[108px] rounded-xl border-2 border-dashed border-[#8ec7be] dark:border-slate-700 hover:border-[#155b56] bg-white dark:bg-slate-950 flex flex-col items-center justify-center overflow-hidden transition group shadow-2xs">
                        <label className="w-full h-full flex flex-col items-center justify-center cursor-pointer p-2 text-center">
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handlePhotoChange}
                            className="sr-only"
                          />
                          {photo ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={photo} alt="Student" className="w-full h-full object-cover" />
                          ) : (
                            <>
                              <span className="w-8 h-8 rounded-full bg-[#e6f5f3] text-[#155b56] flex items-center justify-center mb-1 group-hover:bg-[#155b56] group-hover:text-white transition">
                                <Camera size={15} />
                              </span>
                              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 leading-tight">
                                {isBn ? 'পাসপোর্ট ছবি' : 'Photo'}
                              </span>
                              <span className="text-[9.5px] text-slate-400">300×360</span>
                            </>
                          )}
                        </label>
                        {photo && (
                          <button
                            type="button"
                            onClick={() => setPhoto('')}
                            aria-label={isBn ? 'ছবি মুছুন' : 'Remove photo'}
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-rose-600/90 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X size={11} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Birth Date + Inline Gender Radios */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center pt-1">
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-dob" className={`${inlineLabel} sm:w-[115px]`}>
                        {isBn ? 'জন্ম তারিখ:' : 'Birth Date:'}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        id="adm-dob"
                        type="date"
                        required
                        value={dob}
                        onChange={(e) => setDob(e.target.value)}
                        className={pillInputClass}
                      />
                    </div>

                    <div className="flex items-center gap-3 sm:pl-2">
                      <span className={inlineLabel}>
                        {isBn ? 'লিঙ্গ:' : 'Gender:'} <span className="text-rose-500">*</span>
                      </span>
                      <div className="flex items-center gap-4">
                        {(
                          [
                            { val: 'পুরুষ', bn: 'ছাত্র', en: 'Male' },
                            { val: 'নারী', bn: 'ছাত্রী', en: 'Female' },
                          ] as const
                        ).map((opt) => (
                          <label
                            key={opt.val}
                            className="inline-flex items-center gap-1.5 text-[13px] font-bold text-slate-800 dark:text-slate-200 cursor-pointer select-none"
                          >
                            <input
                              type="radio"
                              name="student-gender"
                              value={opt.val}
                              checked={gender === opt.val}
                              onChange={() => setGender(opt.val)}
                              className="w-4 h-4 accent-[#155b56] cursor-pointer"
                            />
                            <span>{isBn ? opt.bn : opt.en}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Religion + Blood Group + Guardian Mobile */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-religion" className={`${inlineLabel} sm:w-[115px]`}>
                        {isBn ? 'ধর্ম:' : 'Religion:'} <span className="text-rose-500">*</span>
                      </label>
                      <ProSelect
                        id="adm-religion"
                        value={religion}
                        onChange={(val) =>
                          setReligion(
                            val as 'ইসলাম' | 'হিন্দু' | 'খ্রিস্টান' | 'বৌদ্ধ' | 'অন্যান্য'
                          )
                        }
                        options={[
                          { value: 'ইসলাম', label: isBn ? 'ইসলাম' : 'Islam' },
                          { value: 'হিন্দু', label: isBn ? 'হিন্দু' : 'Hinduism' },
                          { value: 'বৌদ্ধ', label: isBn ? 'বৌদ্ধ' : 'Buddhism' },
                          { value: 'খ্রিস্টান', label: isBn ? 'খ্রিস্টান' : 'Christianity' },
                          { value: 'অন্যান্য', label: isBn ? 'অন্যান্য' : 'Other' },
                        ]}
                      />
                    </div>

                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-blood" className={`${inlineLabel} sm:w-[95px]`}>
                        {isBn ? 'রক্তের গ্রুপ:' : 'Blood Group:'}
                      </label>
                      <ProSelect
                        id="adm-blood"
                        value={bloodGroup}
                        onChange={(val) => setBloodGroup(val)}
                        placeholder={isBn ? 'বাছুন' : 'Select'}
                        options={[
                          { value: '', label: isBn ? 'বাছুন' : 'Select' },
                          ...['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => ({
                            value: bg,
                            label: bg,
                          })),
                        ]}
                      />
                    </div>
                  </div>

                  <div className={inlineFieldRow}>
                    <label htmlFor="adm-mobile" className={`${inlineLabel} sm:w-[115px]`}>
                      {isBn ? 'মোবাইল নম্বর:' : 'Phone Number:'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex-1 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0">
                      <input
                        id="adm-mobile"
                        type="tel"
                        required
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className={`${pillInputClass} font-mono`}
                      />
                      <span className="text-[11px] font-semibold text-[#155b56] dark:text-emerald-400 whitespace-nowrap">
                        {isBn ? '• এই নম্বরে নিশ্চিতকরণ SMS যাবে' : '• Confirmation SMS sent here'}
                      </span>
                    </div>
                  </div>
                </div>
              </PillFieldset>

              {/* ── FIELDSET 3: PARENTS INFORMATION ── */}
              <PillFieldset
                id="admission-step-3"
                title={isBn ? 'পিতা ও মাতার তথ্য' : "Parents' Details"}
                icon={<Users className="w-3.5 h-3.5" />}
                done={stepStatus.step3Parents}
              >
                <div className="space-y-3.5">
                  {/* Father */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-father-bn" className={`${inlineLabel} sm:w-[95px]`}>
                        {isBn ? 'পিতার নাম:' : "Father's Name:"}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        id="adm-father-bn"
                        type="text"
                        required
                        value={fatherName}
                        onChange={(e) => setFatherName(e.target.value)}
                        placeholder={isBn ? 'বাংলায় লিখুন' : 'In Bangla'}
                        className={pillInputClass}
                      />
                    </div>
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-father-en" className={`${inlineLabel} sm:w-[82px]`}>
                        {isBn ? 'ইংরেজিতে:' : 'In English:'}
                      </label>
                      <input
                        id="adm-father-en"
                        type="text"
                        value={fatherNameEn}
                        onChange={(e) => setFatherNameEn(e.target.value.toUpperCase())}
                        placeholder="FATHER'S NAME"
                        className={pillInputClass}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-father-mob" className={inlineLabel}>
                        {isBn ? 'মোবাইল:' : 'Mobile:'}
                      </label>
                      <input
                        id="adm-father-mob"
                        type="tel"
                        value={fatherMobile}
                        onChange={(e) => setFatherMobile(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className={`${pillInputClass} font-mono`}
                      />
                    </div>
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-father-occ" className={inlineLabel}>
                        {isBn ? 'পেশা:' : 'Job:'}
                      </label>
                      <input
                        id="adm-father-occ"
                        type="text"
                        value={fatherOcc}
                        onChange={(e) => setFatherOcc(e.target.value)}
                        placeholder={isBn ? 'ব্যবসা / চাকরি' : 'Occupation'}
                        className={pillInputClass}
                      />
                    </div>
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-father-nid" className={inlineLabel}>
                        {isBn ? 'এনআইডি:' : 'NID:'}
                      </label>
                      <input
                        id="adm-father-nid"
                        type="text"
                        value={fatherNid}
                        onChange={(e) => setFatherNid(e.target.value)}
                        placeholder={isBn ? 'এনআইডি নং' : 'NID no.'}
                        className={`${pillInputClass} font-mono`}
                      />
                    </div>
                  </div>

                  <div className="border-t border-[#cde6e1] dark:border-slate-800 my-1" />

                  {/* Mother */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-mother-bn" className={`${inlineLabel} sm:w-[95px]`}>
                        {isBn ? 'মাতার নাম:' : "Mother's Name:"}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        id="adm-mother-bn"
                        type="text"
                        required
                        value={motherName}
                        onChange={(e) => setMotherName(e.target.value)}
                        placeholder={isBn ? 'বাংলায় লিখুন' : 'In Bangla'}
                        className={pillInputClass}
                      />
                    </div>
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-mother-en" className={`${inlineLabel} sm:w-[82px]`}>
                        {isBn ? 'ইংরেজিতে:' : 'In English:'}
                      </label>
                      <input
                        id="adm-mother-en"
                        type="text"
                        value={motherNameEn}
                        onChange={(e) => setMotherNameEn(e.target.value.toUpperCase())}
                        placeholder="MOTHER'S NAME"
                        className={pillInputClass}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-mother-mob" className={inlineLabel}>
                        {isBn ? 'মোবাইল:' : 'Mobile:'}
                      </label>
                      <input
                        id="adm-mother-mob"
                        type="tel"
                        value={motherMobile}
                        onChange={(e) => setMotherMobile(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className={`${pillInputClass} font-mono`}
                      />
                    </div>
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-mother-occ" className={inlineLabel}>
                        {isBn ? 'পেশা:' : 'Job:'}
                      </label>
                      <input
                        id="adm-mother-occ"
                        type="text"
                        value={motherOcc}
                        onChange={(e) => setMotherOcc(e.target.value)}
                        placeholder={isBn ? 'গৃহিণী / শিক্ষিকা' : 'Occupation'}
                        className={pillInputClass}
                      />
                    </div>
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-mother-nid" className={inlineLabel}>
                        {isBn ? 'এনআইডি:' : 'NID:'}
                      </label>
                      <input
                        id="adm-mother-nid"
                        type="text"
                        value={motherNid}
                        onChange={(e) => setMotherNid(e.target.value)}
                        placeholder={isBn ? 'এনআইডি নং' : 'NID no.'}
                        className={`${pillInputClass} font-mono`}
                      />
                    </div>
                  </div>
                </div>
              </PillFieldset>

              {/* ── FIELDSET 4: ADDRESS INFORMATION (Warm Amber Circular Icons + Present/Permanent Pill Rows) ── */}
              <PillFieldset
                id="admission-step-4"
                title={isBn ? 'ঠিকানা বিবরণী' : 'Address Information'}
                icon={<MapPin className="w-3.5 h-3.5" />}
                done={stepStatus.step4Address}
              >
                <AddressFieldsGroup
                  present={presentAddress}
                  permanent={permanentAddress}
                  isSameAddress={isSameAddress}
                  onChangePresent={setPresentAddress}
                  onChangePermanent={setPermanentAddress}
                  onToggleSameAddress={setIsSameAddress}
                  lang={lang}
                  variant="pill"
                  requiredPresentVillage={true}
                  requiredPermanentVillage={!isSameAddress}
                  idPrefix="public-adm"
                />
              </PillFieldset>

              {/* ── FIELDSET 5: PREVIOUS INSTITUTION (OPTIONAL) ── */}
              <PillFieldset
                title={
                  isBn
                    ? 'পূর্ববর্তী শিক্ষা প্রতিষ্ঠান (ঐচ্ছিক)'
                    : 'Previous School (Optional)'
                }
                icon={<School className="w-3.5 h-3.5" />}
              >
                <div className="space-y-3">
                  <div className={inlineFieldRow}>
                    <label htmlFor="adm-prev-school" className={`${inlineLabel} sm:w-[115px]`}>
                      {isBn ? 'বিদ্যালয়ের নাম:' : 'School Name:'}
                    </label>
                    <input
                      id="adm-prev-school"
                      type="text"
                      value={prevSchoolName}
                      onChange={(e) => setPrevSchoolName(e.target.value)}
                      placeholder={isBn ? 'পূর্বে অধ্যয়নকৃত বিদ্যালয়ের নাম' : 'Previous school name'}
                      className={pillInputClass}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-prev-class" className={`${inlineLabel} sm:w-[115px]`}>
                        {isBn ? 'শ্রেণি / জিপিএ:' : 'Class / GPA:'}
                      </label>
                      <input
                        id="adm-prev-class"
                        type="text"
                        value={prevGpa}
                        onChange={(e) => setPrevGpa(e.target.value)}
                        placeholder={isBn ? 'যেমন: ৫ম / GPA 5.00' : 'e.g. Class 5 / GPA 5.00'}
                        className={pillInputClass}
                      />
                    </div>
                    <div className={inlineFieldRow}>
                      <label htmlFor="adm-prev-roll" className={`${inlineLabel} sm:w-[82px]`}>
                        {isBn ? 'পূর্বের রোল:' : 'Prev. Roll:'}
                      </label>
                      <input
                        id="adm-prev-roll"
                        type="text"
                        value={prevRoll}
                        onChange={(e) => setPrevRoll(e.target.value)}
                        placeholder={isBn ? 'রোল নম্বর' : 'Roll'}
                        className={`${pillInputClass} font-mono`}
                      />
                    </div>
                  </div>
                </div>
              </PillFieldset>

              {/* ── DECLARATION & SUBMIT BAR ── */}
              <div className="rounded-2xl border-[1.5px] border-[#8ec7be] dark:border-emerald-800/70 bg-white dark:bg-slate-900 px-5 py-4 shadow-xs space-y-3.5">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={declaredCorrect}
                    onChange={(e) => setDeclaredCorrect(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#155b56] cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isBn
                      ? 'আমি অঙ্গীকার করছি যে উপরে প্রদত্ত সকল তথ্য সম্পূর্ণ সত্য ও সঠিক।'
                      : 'I declare that all information provided above is true and accurate.'}
                  </span>
                </label>

                <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="w-full sm:w-auto h-10 px-5 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition cursor-pointer order-2 sm:order-1"
                  >
                    <RotateCcw size={13} />
                    <span>{isBn ? 'ফরম রিসেট' : 'Reset'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmitting || !declaredCorrect}
                    className="w-full sm:w-auto h-10 px-8 rounded-full bg-gradient-to-r from-[#175c6e] to-[#14584f] hover:from-[#124b5a] hover:to-[#0f453e] text-white font-extrabold text-[13px] shadow-md shadow-teal-950/15 transition active:scale-[0.98] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 order-1 sm:order-2"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw size={15} className="animate-spin" />
                        <span>{isBn ? 'জমা দেওয়া হচ্ছে...' : 'Submitting...'}</span>
                      </>
                    ) : (
                      <span>{isBn ? 'ভর্তি আবেদন জমা দিন' : 'Submit Application'}</span>
                    )}
                  </button>
                </div>
              </div>
            </form>

            {/* ── RIGHT 4 COLUMNS: MATCHING STICKY SUMMARY & GUIDE RAIL ── */}
            <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24 pt-2">
              {/* Card 1: Live Application Summary */}
              <div className="rounded-2xl border-[1.5px] border-[#8ec7be] dark:border-emerald-800/70 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
                <div className="px-4 py-3 bg-gradient-to-r from-[#175c6e] to-[#14584f] text-white flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold tracking-wide">
                    {isBn ? 'আবেদনের সারসংক্ষেপ' : 'Application Summary'}
                  </span>
                  <span className="text-[11px] font-bold bg-white/15 px-2.5 py-0.5 rounded-full">
                    {isBn ? `${toBanglaDigits(progressPercent)}%` : `${progressPercent}%`}
                  </span>
                </div>

                <div className="p-4 space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-14 rounded-xl border border-[#b4dad3] dark:border-slate-700 bg-[#f2faf9] dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                      {photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={photo} alt="Preview" className="w-full h-full object-cover" />
                      ) : (
                        <User className="w-5 h-5 text-[#2fb3ab]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {fullName.trim() || (isBn ? 'শিক্ষার্থীর নাম' : 'Student Name')}
                      </p>
                      <p className="text-xs font-bold text-[#155b56] dark:text-emerald-400">
                        {selectedClassLabel}
                        {isHigherClass ? ` • ${group}` : ''}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {mobile.trim() || (isBn ? 'অভিভাবকের মোবাইল' : 'Guardian Mobile')}
                      </p>
                    </div>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-[#e3f2f0] dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#175c6e] to-[#2fb3ab] transition-all duration-300"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>

                  <ul className="space-y-2 text-xs">
                    {[
                      { id: 'admission-step-1', label: isBn ? 'ভর্তিচ্ছু শ্রেণি নির্বাচন' : 'Class Selection', done: stepStatus.step1Academic },
                      { id: 'admission-step-2', label: isBn ? 'শিক্ষার্থীর ব্যক্তিগত তথ্য' : 'Personal Details', done: stepStatus.step2Personal },
                      { id: 'admission-step-3', label: isBn ? 'পিতা ও মাতার তথ্য' : "Parents' Details", done: stepStatus.step3Parents },
                      { id: 'admission-step-4', label: isBn ? 'ঠিকানা বিবরণী' : 'Address Information', done: stepStatus.step4Address },
                    ].map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() =>
                            document.getElementById(item.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }
                          className="w-full flex items-center justify-between gap-2 text-left py-0.5 hover:text-[#155b56] transition cursor-pointer"
                        >
                          <span
                            className={`font-semibold ${
                              item.done
                                ? 'text-slate-800 dark:text-slate-200'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {item.label}
                          </span>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                              item.done
                                ? 'bg-[#e1f5f2] dark:bg-emerald-950 text-[#155b56] dark:text-emerald-400'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                            }`}
                          >
                            <Check className="w-3 h-3 stroke-[2.6]" />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Card 2: Required Documents */}
              <div className="rounded-2xl border-[1.5px] border-[#8ec7be] dark:border-emerald-800/70 bg-[#f2faf9] dark:bg-slate-900 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#155b56] dark:text-emerald-300">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>{isBn ? 'ভর্তির সময় প্রয়োজনীয় কাগজপত্র' : 'Required Documents'}</span>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {[
                    isBn ? '১৭ ডিজিটের ডিজিটাল জন্ম নিবন্ধন কপি' : '17-digit Birth Certificate copy',
                    isBn ? 'পূর্ববর্তী বিদ্যালয়ের ছাড়পত্র (TC, প্রযোজ্য ক্ষেত্রে)' : 'Transfer Certificate (TC, if applicable)',
                    isBn ? 'পিতা ও মাতার জাতীয় পরিচয়পত্রের কপি' : "Father's & Mother's NID copies",
                    isBn ? 'সদ্য তোলা ২ কপি পাসপোর্ট সাইজ রঙিন ছবি' : '2 recent passport-size color photos',
                  ].map((doc, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                      <span>{doc}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Card 3: Quick Blank Print & Helpdesk */}
              <div className="rounded-2xl border-[1.5px] border-[#8ec7be] dark:border-emerald-800/70 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {isBn ? 'হাতে লিখে ফরম জমা দিতে চান?' : 'Prefer a paper form?'}
                  </p>
                  <p className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {isBn
                      ? 'এখান থেকেই অফিশিয়াল এক-পাতার ফাঁকা A4 ভর্তি ফরম প্রিন্ট বা PDF ডাউনলোড করতে পারবেন।'
                      : 'Print or download the official single-page blank A4 admission form.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBlankFormModal(true)}
                  className="w-full h-9.5 rounded-full bg-[#e6f5f3] hover:bg-[#d5eee9] dark:bg-emerald-950/60 text-[#155b56] dark:text-emerald-300 border border-[#8ec7be] dark:border-emerald-800 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isBn ? 'ফাঁকা A4 ফরম প্রিন্ট করুন' : 'Print Blank A4 Form'}</span>
                </button>

                {schoolPhone && (
                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-[#155b56]" />
                      {isBn ? 'ভর্তি সহায়তা:' : 'Helpdesk:'}
                    </span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                      {isBn ? toBanglaDigits(schoolPhone) : normalizeRollDigits(schoolPhone)}
                    </span>
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </main>

      <PublicPortalFooter settings={schoolSettings} lang={lang} maxWidthClass="max-w-6xl" />
    </div>
  );
}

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
  ArrowLeft,
  ArrowRight,
  Pencil,
  Sparkles,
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
  formatLabeledAddress,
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

export const ADMISSION_DRAFT_STORAGE_KEY = 'sms_online_admission_draft_v1';

const CLASS_OPTIONS: Array<{ value: string; bn: string; shortBn: string; en: string }> = [
  { value: '6th', bn: '৬ষ্ঠ শ্রেণি', shortBn: '৬ষ্ঠ', en: 'Class 6' },
  { value: '7th', bn: '৭ম শ্রেণি', shortBn: '৭ম', en: 'Class 7' },
  { value: '8th', bn: '৮ম শ্রেণি', shortBn: '৮ম', en: 'Class 8' },
  { value: '9th', bn: '৯ম শ্রেণি', shortBn: '৯ম', en: 'Class 9' },
  { value: '10th', bn: '১০ম শ্রেণি', shortBn: '১০ম', en: 'Class 10' },
];

const GROUP_OPTIONS: Array<{
  value: 'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা';
  bn: string;
  en: string;
}> = [
  { value: 'সাধারণ', bn: 'সাধারণ', en: 'General' },
  { value: 'বিজ্ঞান', bn: 'বিজ্ঞান', en: 'Science' },
  { value: 'মানবিক', bn: 'মানবিক', en: 'Humanities' },
  { value: 'ব্যবসায় শিক্ষা', bn: 'ব্যবসায় শিক্ষা', en: 'Business Studies' },
];

const CLASS_DISPLAY_MAP: Record<string, { bn: string; en: string }> = {
  '6th': { bn: '৬ষ্ঠ শ্রেণি', en: 'Class 6' },
  '7th': { bn: '৭ম শ্রেণি', en: 'Class 7' },
  '8th': { bn: '৮ম শ্রেণি', en: 'Class 8' },
  '9th': { bn: '৯ম শ্রেণি', en: 'Class 9' },
  '10th': { bn: '১০ম শ্রেণি', en: 'Class 10' },
};

interface AdmissionDraftPayload {
  wizardStep?: number;
  selectedClass?: string;
  group?: 'সাধারণ' | 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা';
  optionalSubject?: string;
  isStipend?: boolean;
  stipendCategory?: string;
  fullName?: string;
  fullNameEn?: string;
  mobile?: string;
  dob?: string;
  gender?: 'পুরুষ' | 'নারী' | 'অন্যান্য';
  religion?: 'ইসলাম' | 'হিন্দু' | 'খ্রিস্টান' | 'বৌদ্ধ' | 'অন্যান্য';
  bloodGroup?: string;
  birthRegNo?: string;
  photo?: string;
  fatherName?: string;
  fatherNameEn?: string;
  fatherMobile?: string;
  fatherNid?: string;
  fatherOcc?: string;
  motherName?: string;
  motherNameEn?: string;
  motherMobile?: string;
  motherNid?: string;
  motherOcc?: string;
  presentAddress?: StructuredAddressParts;
  permanentAddress?: StructuredAddressParts;
  isSameAddress?: boolean;
  prevSchoolName?: string;
  prevRoll?: string;
  prevGpa?: string;
}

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
    <div ref={containerRef} className="relative">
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
          compact ? 'h-9 text-xs' : 'h-11 text-[13.5px]'
        } px-3.5 flex items-center justify-between gap-2 bg-[#fbfdff] dark:bg-slate-950 border ${
          open
            ? 'border-[#0f8a5f] ring-3 ring-[#0f8a5f]/15 bg-white dark:bg-slate-900'
            : 'border-[#d8e3ec] dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600'
        } rounded-[11px] font-medium text-left outline-none transition cursor-pointer`}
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
          className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-all ${
            open
              ? 'bg-[#0B5D3B] text-white rotate-180'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
          }`}
        >
          <ChevronDown className="w-3.5 h-3.5 stroke-[2.3]" />
        </span>
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 z-50 max-h-56 overflow-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl shadow-slate-900/10 py-1"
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
                      ? 'bg-[#eaf9f3] dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 font-bold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {active && (
                    <Check className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400 shrink-0 stroke-[2.5]" />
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

function ReviewGroupCard({
  title,
  editLabel,
  onEdit,
  rows,
}: {
  title: string;
  editLabel: string;
  onEdit: () => void;
  rows: Array<{ label: string; value?: string | null; mono?: boolean }>;
}) {
  return (
    <div className="border border-[#dce6ef] dark:border-slate-800 rounded-[14px] overflow-hidden bg-white dark:bg-slate-900">
      <div className="bg-[#f2f8f6] dark:bg-slate-800/70 px-4 py-2.5 flex items-center justify-between gap-2">
        <h3 className="text-[13.5px] font-extrabold text-slate-800 dark:text-slate-100">
          {title}
        </h3>
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-50 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-[#0B5D3B] dark:text-emerald-300 transition cursor-pointer"
        >
          <Pencil className="w-3 h-3" />
          <span>{editLabel}</span>
        </button>
      </div>
      <div className="divide-y divide-[#edf1f5] dark:divide-slate-800">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-start justify-between gap-4 px-4 py-2.5 text-[13px]"
          >
            <span className="text-slate-500 dark:text-slate-400 shrink-0">{row.label}</span>
            <strong
              className={`text-right font-semibold text-slate-900 dark:text-slate-100 break-words ${
                row.mono ? 'font-mono' : ''
              }`}
            >
              {row.value && row.value.trim() ? row.value : '—'}
            </strong>
          </div>
        ))}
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

  // ── 4-Step Wizard & Auto-Draft State ──
  const [wizardStep, setWizardStep] = useState<number>(0);
  const [draftHydrated, setDraftHydrated] = useState<boolean>(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string>('');
  const panelTopRef = useRef<HTMLDivElement>(null);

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

  // Hydrate Settings, Language, and Saved Auto-Draft on Mount
  useEffect(() => {
    const currentSettings = settingsService.getSettings();
    const initialLang =
      languageService.getLanguage() || (currentSettings.language as AppLanguage) || 'bn';

    let parsedDraft: AdmissionDraftPayload | null = null;
    try {
      const rawDraft = localStorage.getItem(ADMISSION_DRAFT_STORAGE_KEY);
      if (rawDraft) {
        parsedDraft = JSON.parse(rawDraft) as AdmissionDraftPayload;
      }
    } catch {
      parsedDraft = null;
    }

    const hydrateTimer = window.setTimeout(() => {
      setSchoolSettings(currentSettings);
      setLang(initialLang);

      if (parsedDraft) {
        if (typeof parsedDraft.wizardStep === 'number') {
          setWizardStep(Math.min(3, Math.max(0, parsedDraft.wizardStep)));
        }
        if (parsedDraft.selectedClass) setSelectedClass(parsedDraft.selectedClass);
        if (parsedDraft.group) setGroup(parsedDraft.group);
        if (parsedDraft.optionalSubject) setOptionalSubject(parsedDraft.optionalSubject);
        if (typeof parsedDraft.isStipend === 'boolean') setIsStipend(parsedDraft.isStipend);
        if (parsedDraft.stipendCategory) setStipendCategory(parsedDraft.stipendCategory);
        if (parsedDraft.fullName) setFullName(parsedDraft.fullName);
        if (parsedDraft.fullNameEn) setFullNameEn(parsedDraft.fullNameEn);
        if (parsedDraft.mobile) setMobile(parsedDraft.mobile);
        if (parsedDraft.dob) setDob(parsedDraft.dob);
        if (parsedDraft.gender) setGender(parsedDraft.gender);
        if (parsedDraft.religion) setReligion(parsedDraft.religion);
        if (parsedDraft.bloodGroup !== undefined) setBloodGroup(parsedDraft.bloodGroup);
        if (parsedDraft.birthRegNo) setBirthRegNo(parsedDraft.birthRegNo);
        if (parsedDraft.photo) setPhoto(parsedDraft.photo);
        if (parsedDraft.fatherName) setFatherName(parsedDraft.fatherName);
        if (parsedDraft.fatherNameEn) setFatherNameEn(parsedDraft.fatherNameEn);
        if (parsedDraft.fatherMobile) setFatherMobile(parsedDraft.fatherMobile);
        if (parsedDraft.fatherNid) setFatherNid(parsedDraft.fatherNid);
        if (parsedDraft.fatherOcc) setFatherOcc(parsedDraft.fatherOcc);
        if (parsedDraft.motherName) setMotherName(parsedDraft.motherName);
        if (parsedDraft.motherNameEn) setMotherNameEn(parsedDraft.motherNameEn);
        if (parsedDraft.motherMobile) setMotherMobile(parsedDraft.motherMobile);
        if (parsedDraft.motherNid) setMotherNid(parsedDraft.motherNid);
        if (parsedDraft.motherOcc) setMotherOcc(parsedDraft.motherOcc);
        if (parsedDraft.presentAddress) setPresentAddress(parsedDraft.presentAddress);
        if (parsedDraft.permanentAddress) setPermanentAddress(parsedDraft.permanentAddress);
        if (typeof parsedDraft.isSameAddress === 'boolean') {
          setIsSameAddress(parsedDraft.isSameAddress);
        }
        if (parsedDraft.prevSchoolName) setPrevSchoolName(parsedDraft.prevSchoolName);
        if (parsedDraft.prevRoll) setPrevRoll(parsedDraft.prevRoll);
        if (parsedDraft.prevGpa) setPrevGpa(parsedDraft.prevGpa);
      } else if (initialLang !== 'bn') {
        setPresentAddress((prev) => syncUntouchedAddressDefaultsForLang(prev, initialLang));
        setPermanentAddress((prev) => syncUntouchedAddressDefaultsForLang(prev, initialLang));
      }

      setDraftHydrated(true);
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

  // Auto-save Draft to localStorage as the user types
  useEffect(() => {
    if (!draftHydrated || isSubmitted) return;
    const hasMeaningfulInput = Boolean(
      fullName.trim() ||
        fullNameEn.trim() ||
        mobile.trim() ||
        dob ||
        birthRegNo.trim() ||
        fatherName.trim() ||
        motherName.trim() ||
        presentAddress.village.trim() ||
        prevSchoolName.trim() ||
        photo
    );
    if (!hasMeaningfulInput) return;

    const draft: AdmissionDraftPayload = {
      wizardStep,
      selectedClass,
      group,
      optionalSubject,
      isStipend,
      stipendCategory,
      fullName,
      fullNameEn,
      mobile,
      dob,
      gender,
      religion,
      bloodGroup,
      birthRegNo,
      photo,
      fatherName,
      fatherNameEn,
      fatherMobile,
      fatherNid,
      fatherOcc,
      motherName,
      motherNameEn,
      motherMobile,
      motherNid,
      motherOcc,
      presentAddress,
      permanentAddress,
      isSameAddress,
      prevSchoolName,
      prevRoll,
      prevGpa,
    };

    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(ADMISSION_DRAFT_STORAGE_KEY, JSON.stringify(draft));
        setDraftSavedAt(
          new Date().toLocaleTimeString(isBn ? 'bn-BD' : 'en-GB', {
            hour: '2-digit',
            minute: '2-digit',
          })
        );
      } catch {
        // Fallback without photo if localStorage quota is tight
        try {
          localStorage.setItem(
            ADMISSION_DRAFT_STORAGE_KEY,
            JSON.stringify({ ...draft, photo: '' })
          );
        } catch {}
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [
    draftHydrated,
    isSubmitted,
    isBn,
    wizardStep,
    selectedClass,
    group,
    optionalSubject,
    isStipend,
    stipendCategory,
    fullName,
    fullNameEn,
    mobile,
    dob,
    gender,
    religion,
    bloodGroup,
    birthRegNo,
    photo,
    fatherName,
    fatherNameEn,
    fatherMobile,
    fatherNid,
    fatherOcc,
    motherName,
    motherNameEn,
    motherMobile,
    motherNid,
    motherOcc,
    presentAddress,
    permanentAddress,
    isSameAddress,
    prevSchoolName,
    prevRoll,
    prevGpa,
  ]);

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
      showToast(
        isBn ? 'ছবির সাইজ সর্বোচ্চ ৫MB হতে পারবে।' : 'Photo size cannot exceed 5MB.',
        'warning'
      );
      return;
    }
    const compressed = await autoCropAndCompressStudentPhoto(file, 300, 360, 0.85);
    setPhoto(compressed);
  };

  const handleLangChange = (nextLang: AppLanguage) => {
    setLang(nextLang);
    languageService.setLanguage(nextLang);
  };

  const scrollPanelToTop = () => {
    if (panelTopRef.current) {
      panelTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Per-Step Validation before advancing
  const validateWizardStep = (targetStep: number): boolean => {
    setErrorNotice('');
    if (targetStep === 0) {
      if (!selectedClass) {
        setErrorNotice(isBn ? 'অনুগ্রহ করে ভর্তির শ্রেণি নির্বাচন করুন।' : 'Please select a class.');
        return false;
      }
      if (!fullName.trim()) {
        setErrorNotice(
          isBn ? 'শিক্ষার্থীর পূর্ণ নাম (বাংলায়) লিখুন।' : "Please enter student's full name in Bangla."
        );
        return false;
      }
      if (!dob) {
        setErrorNotice(
          isBn ? 'শিক্ষার্থীর জন্ম তারিখ নির্বাচন করুন।' : "Please select student's date of birth."
        );
        return false;
      }
      const cleanBreg = normalizeNumericField(birthRegNo);
      if (cleanBreg.length < 17) {
        setErrorNotice(
          isBn
            ? '১৭ ডিজিটের ডিজিটাল জন্ম নিবন্ধন নম্বর সঠিকভাবে লিখুন।'
            : 'Please enter a valid 17-digit Birth Registration Number.'
        );
        return false;
      }
      const cleanPhone = normalizeNumericField(mobile);
      if (!/^01[0-9]{9}$/.test(cleanPhone)) {
        setErrorNotice(
          isBn
            ? 'অভিভাবকের সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)।'
            : 'Please enter a valid 11-digit mobile number (01XXXXXXXXX).'
        );
        return false;
      }
      return true;
    }

    if (targetStep === 1) {
      if (!fatherName.trim() || !motherName.trim()) {
        setErrorNotice(
          isBn
            ? 'পিতার নাম এবং মাতার নাম উভয়ই পূরণ করুন।'
            : "Please enter both Father's Name and Mother's Name."
        );
        return false;
      }
      return true;
    }

    if (targetStep === 2) {
      if (!presentAddress.village.trim()) {
        setErrorNotice(
          isBn
            ? 'বর্তমান ঠিকানার গ্রাম / মহল্লার নাম লিখুন।'
            : 'Please enter the village in Present Address.'
        );
        return false;
      }
      if (!isSameAddress && !permanentAddress.village.trim()) {
        setErrorNotice(
          isBn
            ? 'স্থায়ী ঠিকানার গ্রাম / মহল্লার নাম লিখুন।'
            : 'Please enter the village in Permanent Address.'
        );
        return false;
      }
      return true;
    }

    return true;
  };

  const handleNextStep = () => {
    if (wizardStep >= 3) return;
    if (!validateWizardStep(wizardStep)) return;
    setWizardStep((prev) => Math.min(3, prev + 1));
    scrollPanelToTop();
  };

  const handlePrevStep = () => {
    setErrorNotice('');
    setWizardStep((prev) => Math.max(0, prev - 1));
    scrollPanelToTop();
  };

  const handleJumpToStep = (targetIdx: number) => {
    if (targetIdx === wizardStep) return;
    if (targetIdx < wizardStep) {
      setErrorNotice('');
      setWizardStep(targetIdx);
      scrollPanelToTop();
      return;
    }
    // Validate all intermediate steps when jumping forward
    for (let s = wizardStep; s < targetIdx; s += 1) {
      if (!validateWizardStep(s)) {
        setWizardStep(s);
        return;
      }
    }
    setErrorNotice('');
    setWizardStep(targetIdx);
    scrollPanelToTop();
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (wizardStep < 3) {
      handleNextStep();
    }
  };

  const submitFinalApplication = async () => {
    if (wizardStep < 3 || isSubmitting) return;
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
      if (
        validation.scrollSectionId === 'admission-step-1' ||
        validation.scrollSectionId === 'admission-step-2'
      ) {
        setWizardStep(0);
      } else if (validation.scrollSectionId === 'admission-step-3') {
        setWizardStep(1);
      } else if (validation.scrollSectionId === 'admission-step-4' && !presentAddress.village.trim()) {
        setWizardStep(2);
      }
      scrollPanelToTop();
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
      try {
        localStorage.removeItem(ADMISSION_DRAFT_STORAGE_KEY);
      } catch {}
      setDraftSavedAt('');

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
    try {
      localStorage.removeItem(ADMISSION_DRAFT_STORAGE_KEY);
    } catch {}
    setDraftSavedAt('');
    setWizardStep(0);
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

  const wizardStepsMeta = [
    {
      id: 'admission-step-1',
      num: isBn ? '০১' : '01',
      shortTitle: isBn ? 'শ্রেণি ও শিক্ষার্থী' : 'Class & Student',
      title: isBn ? 'শ্রেণি ও শিক্ষার্থীর পরিচিতি' : 'Class & Student Particulars',
      desc: isBn
        ? 'ভর্তিচ্ছু শ্রেণি নির্বাচন করুন এবং শিক্ষার্থীর সঠিক ব্যক্তিগত তথ্য দিন।'
        : 'Select the desired class and enter accurate personal particulars.',
      done: stepStatus.step1Academic && stepStatus.step2Personal,
    },
    {
      id: 'admission-step-2',
      num: isBn ? '০২' : '02',
      shortTitle: isBn ? 'পিতা ও মাতা' : "Parents' Info",
      title: isBn ? 'পিতা ও মাতার তথ্য' : "Parents' Information",
      desc: isBn
        ? 'পিতা ও মাতার নাম, পেশা, মোবাইল নম্বর এবং জাতীয় পরিচয়পত্র নম্বর লিখুন।'
        : "Provide Father's and Mother's names, occupations, and NID details.",
      done: stepStatus.step3Parents,
    },
    {
      id: 'admission-step-3',
      num: isBn ? '০৩' : '03',
      shortTitle: isBn ? 'ঠিকানা ও বিদ্যালয়' : 'Address & School',
      title: isBn ? 'ঠিকানা ও পূর্ববর্তী শিক্ষা প্রতিষ্ঠান' : 'Address & Previous School',
      desc: isBn
        ? 'বর্তমান ও স্থায়ী ঠিকানা এবং পূর্বে অধ্যয়নকৃত বিদ্যালয়ের তথ্য প্রদান করুন।'
        : 'Confirm residential address and previous school record (if applicable).',
      done: stepStatus.step4Address,
    },
    {
      id: 'admission-step-4',
      num: isBn ? '০৪' : '04',
      shortTitle: isBn ? 'যাচাই ও জমা' : 'Review & Submit',
      title: isBn ? 'সব তথ্য যাচাই ও চূড়ান্ত জমা' : 'Review & Submit Application',
      desc: isBn
        ? 'নিচের টেবিলে সব তথ্য একবার মিলিয়ে দেখে সম্মতি দিয়ে আবেদন জমা দিন।'
        : 'Review all entered details carefully before submitting your application.',
      done: isSubmitted,
    },
  ];

  const activeStepMeta = wizardStepsMeta[wizardStep] || wizardStepsMeta[0];
  const wizardBarPercent = Math.round(((wizardStep + 1) / 4) * 100);

  // Clean sample-inspired `.field` styling
  const fieldInputClass =
    'w-full h-11 px-3.5 bg-[#fbfdff] dark:bg-slate-950 border border-[#d8e3ec] dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 focus:border-[#0f8a5f] focus:ring-3 focus:ring-[#0f8a5f]/15 focus:bg-white dark:focus:bg-slate-900 rounded-[11px] text-[13.5px] font-medium text-slate-900 dark:text-white placeholder:text-slate-400 outline-none transition';
  const fieldLabelClass =
    'block text-[13px] font-semibold text-[#31465d] dark:text-slate-300 mb-1.5';

  // ── IF ONLINE ADMISSION IS SUSPENDED ──
  if (schoolSettings && schoolSettings.onlineAdmissionEnabled === false) {
    return (
      <div className="min-h-screen bg-[#f2f7f6] dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 flex flex-col">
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
          <div className="bg-white dark:bg-slate-900 rounded-[22px] p-8 border border-[#e2eaf1] dark:border-slate-800 shadow-[0_18px_50px_rgba(8,35,62,0.08)] text-center space-y-4 w-full">
            <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-2xl mx-auto flex items-center justify-center">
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
                className="min-h-[42px] inline-flex items-center px-5 py-2 bg-[#0B5D3B] hover:bg-[#08492e] text-white font-bold text-xs rounded-[11px] transition"
              >
                {isBn ? 'মূল ওয়েবসাইটে ফিরে যান' : 'Back to Home'}
              </Link>
              <Link
                href="/result"
                className="min-h-[42px] inline-flex items-center px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-[11px] border border-slate-200 dark:border-slate-700 transition"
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
    <div className="min-h-screen bg-[#f2f7f6] bg-[radial-gradient(circle_at_10%_0%,#dff8ef_0%,transparent_30%),radial-gradient(circle_at_100%_18%,#e3effb_0%,transparent_28%)] dark:bg-slate-950 dark:bg-none font-sans text-[#12243a] dark:text-slate-100 flex flex-col selection:bg-[#0B5D3B] selection:text-white print:bg-white print:text-black print:block print:min-h-0 print:p-0 print:m-0">
      <PublicPortalHeader
        activePortal="admission"
        settings={schoolSettings}
        lang={lang}
        onLangChange={handleLangChange}
        maxWidthClass="max-w-6xl"
      />

      {/* ── ARCHITECTURAL HERO BANNER (Sample `.top` inspired, Emerald-Teal Identity) ── */}
      {!showBlankFormModal && (
        <section className="relative overflow-hidden bg-gradient-to-br from-[#062118] via-[#09422e] to-[#0f6450] text-white print:hidden">
          {/* Concentric translucent ring ornament */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-[6%] -top-56 w-[340px] h-[340px] rounded-full border border-emerald-300/25 shadow-[0_0_0_36px_rgba(110,231,183,0.06),0_0_0_76px_rgba(110,231,183,0.035)]"
          />

          <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-8 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <div className="text-[11px] font-extrabold tracking-[2px] uppercase text-[#6ee7b7]">
                {isBn
                  ? `DIGITAL ADMISSION PORTAL · ${normalizeNumericField(defaultSessionYear)}`
                  : `DIGITAL ADMISSION PORTAL · ${normalizeNumericField(defaultSessionYear)}`}
              </div>
              <h1 className="text-2xl sm:text-[32px] font-black tracking-tight text-white leading-tight">
                {isBn ? 'অনলাইন শিক্ষার্থী ভর্তি পোর্টাল' : 'Online Student Admission Portal'}
              </h1>
              <p className="text-xs sm:text-[14px] text-emerald-100/85 leading-relaxed">
                {schoolName} ({schoolAddress}) —{' '}
                {isBn
                  ? 'সহজ ৪ ধাপে তথ্য পূরণ করে একনজরে যাচাই ও জমা দিন; তথ্য অটো-ড্রাফটে সংরক্ষিত থাকবে।'
                  : 'Complete your application in 4 guided steps with auto-draft saving and instant A4 slip.'}
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border border-emerald-300/30 bg-emerald-400/10 text-emerald-100">
                  <Sparkles className="w-3 h-3 text-[#6ee7b7]" />
                  <span>
                    {isBn
                      ? `${defaultSessionYear} শিক্ষাবর্ষে ভর্তি আবেদন`
                      : `Session ${normalizeNumericField(defaultSessionYear)} Admission Open`}
                  </span>
                </span>
                {draftSavedAt && !isSubmitted && (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold bg-white/10 text-emerald-200 border border-white/15">
                    <Check className="w-3 h-3 text-[#6ee7b7]" />
                    <span>
                      {isBn ? `অটো-ড্রাফট সংরক্ষিত (${draftSavedAt})` : `Draft saved (${draftSavedAt})`}
                    </span>
                  </span>
                )}
              </div>
            </div>

            {!isSubmitted && (
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <div
                  role="tablist"
                  aria-label={isBn ? 'ভর্তি পোর্টাল ট্যাব' : 'Admission portal tabs'}
                  className="inline-flex items-center p-1 rounded-xl bg-white/10 backdrop-blur-xs border border-white/15"
                >
                  <button
                    id="admission-tab-apply"
                    type="button"
                    role="tab"
                    aria-selected={portalTab === 'apply'}
                    aria-controls="admission-panel-apply"
                    tabIndex={portalTab === 'apply' ? 0 : -1}
                    onClick={() => setPortalTab('apply')}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      portalTab === 'apply'
                        ? 'bg-white text-[#073b29] shadow-xs'
                        : 'text-emerald-100 hover:text-white'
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
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      portalTab === 'track'
                        ? 'bg-white text-[#073b29] shadow-xs'
                        : 'text-emerald-100 hover:text-white'
                    }`}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isBn ? 'আবেদন যাচাই' : 'Verify / Track'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowBlankFormModal(true)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-xs font-bold text-white transition cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#6ee7b7]" aria-hidden="true" />
                  <span>{isBn ? 'ফাঁকা A4 ফরম' : 'Blank A4 Form'}</span>
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── MAIN WORKSPACE (max-w-6xl) ── */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 print:p-0 print:m-0 print:max-w-none print:w-full"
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
            className="bg-white dark:bg-slate-900 rounded-[22px] border border-[#e2eaf1] dark:border-slate-800 shadow-[0_18px_50px_rgba(8,35,62,0.08)] p-6 sm:p-8 space-y-5 print:hidden"
          >
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'জমাকৃত আবেদন যাচাই ও A4 ফরম ডাউনলোড' : 'Verify Application & Print A4 Form'}
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 mt-1">
                {isBn
                  ? 'আবেদন আইডি (APP-2026-...) অথবা অভিভাবকের মোবাইল নম্বর লিখে খুঁজুন।'
                  : 'Search using your Application ID or guardian mobile number.'}
              </p>
            </div>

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
                  className={`${fieldInputClass} pl-10 font-mono`}
                />
              </div>
              <button
                type="submit"
                className="h-11 px-6 rounded-[11px] bg-gradient-to-r from-[#0B5D3B] to-[#118456] hover:from-[#08492e] hover:to-[#0d6e47] text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-md shadow-emerald-900/15 transition cursor-pointer shrink-0"
              >
                <Search className="w-4 h-4" />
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
                      className="p-4 rounded-xl bg-[#fbfdff] dark:bg-slate-800/60 border border-[#dce6ef] dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
                        className="h-9.5 inline-flex items-center justify-center gap-1.5 px-4 rounded-[11px] bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-bold transition cursor-pointer shrink-0"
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
          /* ✅ SUCCESS CELEBRATION CARD + OFFICIAL 1-PAGE A4 FORM       */
          /* ═══════════════════════════════════════════════════════════ */
          <div className="space-y-6 print:space-y-0">
            <div className="bg-white dark:bg-slate-900 rounded-[22px] border border-[#dce6ef] dark:border-slate-800 shadow-[0_18px_50px_rgba(8,35,62,0.08)] p-6 sm:p-8 space-y-5 print:hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-full bg-[#e0faf0] dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 size={28} />
                  </div>
                  <div className="space-y-1">
                    <span className="inline-block px-3 py-1 rounded-lg bg-[#effaf6] dark:bg-emerald-950/60 border border-dashed border-[#5bc9a3] font-mono text-sm font-extrabold text-[#0B5D3B] dark:text-emerald-300">
                      {applicationRecord.appId}
                    </span>
                    <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
                      {isBn
                        ? 'অভিনন্দন! আপনার ভর্তি আবেদন সম্পন্ন হয়েছে'
                        : 'Application Submitted Successfully!'}
                    </h2>
                    <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400">
                      {applicationRecord.name} •{' '}
                      {CLASS_DISPLAY_MAP[applicationRecord.grade || '']?.[isBn ? 'bn' : 'en'] ||
                        applicationRecord.grade}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handlePrintSlip}
                    className="h-11 px-5 rounded-[11px] bg-gradient-to-r from-[#0B5D3B] to-[#128a59] hover:from-[#08492e] hover:to-[#0e7048] text-white font-bold text-xs sm:text-sm shadow-md shadow-emerald-900/15 inline-flex items-center gap-2 transition cursor-pointer"
                  >
                    <Printer size={15} />
                    <span>{isBn ? 'A4 ফরম প্রিন্ট / PDF' : 'Print / Save PDF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="h-11 px-4 rounded-[11px] bg-[#eef3f7] hover:bg-slate-200 dark:bg-slate-800 text-[#41566c] dark:text-slate-100 font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <UserPlus size={15} />
                    <span>{isBn ? 'নতুন আবেদন' : 'New Application'}</span>
                  </button>
                </div>
              </div>

              {smsDeliveryStatus && (
                <div className="p-3.5 rounded-xl bg-[#f2f8fb] dark:bg-slate-800/60 border border-[#dce6ef] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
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
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-[#dce6ef] dark:border-slate-700 text-[#0B5D3B] dark:text-emerald-300 font-bold text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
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
          /* 🧭 CLEAN 4-STEP WIZARD + AUTO-DRAFT + REVIEW TABLE          */
          /* ═══════════════════════════════════════════════════════════ */
          <div
            id="admission-panel-apply"
            role="tabpanel"
            aria-labelledby="admission-tab-apply"
            ref={panelTopRef}
            className="grid grid-cols-1 lg:grid-cols-[285px_1fr] gap-6 items-start print:hidden"
          >
            {/* ── LEFT STICKY STEPPER SIDEBAR (Sample `.side` Layout) ── */}
            <aside className="bg-white dark:bg-slate-900 border border-[#e2eaf1] dark:border-slate-800 rounded-[22px] shadow-[0_18px_50px_rgba(8,35,62,0.08)] p-4 sm:p-5 lg:sticky lg:top-24">
              <div className="hidden lg:block mb-4">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {isBn ? 'আবেদন প্রক্রিয়া' : 'Application Steps'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isBn
                    ? 'প্রতিটি ধাপ সম্পন্ন করে এগিয়ে যান'
                    : 'Complete each step to proceed'}
                </p>
              </div>

              {/* Steps List (4-col on mobile, vertical stack on desktop) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1.5">
                {wizardStepsMeta.map((s, idx) => {
                  const isActive = idx === wizardStep;
                  const isCompleted = idx < wizardStep || (idx < 3 && s.done);
                  return (
                    <button
                      key={s.id}
                      id={s.id}
                      type="button"
                      onClick={() => handleJumpToStep(idx)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[13px] text-left text-xs sm:text-[13.5px] transition cursor-pointer ${
                        isActive
                          ? 'bg-[#eaf9f3] dark:bg-emerald-950/70 text-[#085237] dark:text-emerald-300 font-extrabold'
                          : isCompleted
                          ? 'text-[#11835c] dark:text-emerald-400 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          : 'text-slate-500 dark:text-slate-400 font-medium hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-7.5 h-7.5 rounded-[10px] text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                          isActive
                            ? 'bg-gradient-to-br from-[#0B5D3B] to-[#1bb37b] text-white shadow-2xs'
                            : isCompleted
                            ? 'bg-[#dcf8ec] dark:bg-emerald-900/60 text-[#0B5D3B] dark:text-emerald-300'
                            : 'bg-[#edf2f7] dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {idx < wizardStep ? <Check className="w-3.5 h-3.5 stroke-[2.8]" /> : s.num}
                      </span>
                      <span className="truncate">{s.shortTitle}</span>
                    </button>
                  );
                })}
              </div>

              {/* Desktop Info, Auto-Draft & Quick Blank A4 Card */}
              <div className="hidden lg:block mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="p-3.5 rounded-[13px] bg-[#f2f8f7] dark:bg-slate-800/60 text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed space-y-1.5">
                  <div className="font-extrabold text-slate-800 dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
                    <span>{isBn ? 'অটো-ড্রাফট ও নিরাপদ ক্লাউড' : 'Auto-Draft & Cloud Sync'}</span>
                  </div>
                  <p>
                    {isBn
                      ? 'আপনার লেখা তথ্য এই ব্রাউজারে স্বয়ংক্রিয়ভাবে ড্রাফটে সেভ থাকে। চূড়ান্ত জমার পর ক্লাউডে সংরক্ষিত হয়ে মোবাইলে SMS যাবে।'
                      : 'Your entries are auto-saved locally as a draft and synced to the school server with SMS confirmation upon submission.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowBlankFormModal(true)}
                  className="w-full h-9.5 rounded-[11px] bg-emerald-50/80 hover:bg-emerald-100/80 dark:bg-emerald-950/50 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isBn ? 'ফাঁকা A4 ফরম প্রিন্ট' : 'Print Blank A4 Form'}</span>
                </button>

                {schoolPhone && (
                  <div className="flex items-center justify-between text-xs px-1 pt-1 text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Phone className="w-3.5 h-3.5 text-[#0B5D3B]" />
                      {isBn ? 'সহায়তা:' : 'Helpdesk:'}
                    </span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                      {isBn ? toBanglaDigits(schoolPhone) : normalizeRollDigits(schoolPhone)}
                    </span>
                  </div>
                )}
              </div>
            </aside>

            {/* ── RIGHT FOCUSED WIZARD PANEL (Sample `.panel` Layout) ── */}
            <section className="bg-white dark:bg-slate-900 border border-[#e2eaf1] dark:border-slate-800 rounded-[22px] shadow-[0_18px_50px_rgba(8,35,62,0.08)] p-5 sm:p-8 lg:p-9">
              {/* Panel Header */}
              <div className="flex items-start justify-between gap-4 mb-5">
                <div>
                  <h2 className="text-xl sm:text-[24px] font-extrabold text-slate-900 dark:text-white tracking-tight">
                    {activeStepMeta.title}
                  </h2>
                  <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 mt-1">
                    {activeStepMeta.desc}
                  </p>
                </div>
                <span className="px-3.5 py-1.5 rounded-full bg-[#e8faf3] dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-300 text-xs font-extrabold whitespace-nowrap shrink-0">
                  {isBn
                    ? `ধাপ ${toBanglaDigits(wizardStep + 1)} / ৪`
                    : `Step ${wizardStep + 1} / 4`}
                </span>
              </div>

              {/* Sleek Animated Progress Bar */}
              <div
                role="progressbar"
                aria-valuenow={wizardBarPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={isBn ? 'ভর্তি ফরমের অগ্রগতি' : 'Admission form progress'}
                className="h-[5px] w-full rounded-full bg-[#edf2f6] dark:bg-slate-800 mb-7 overflow-hidden"
              >
                <span
                  className="block h-full rounded-full bg-gradient-to-r from-[#0B5D3B] via-[#139a63] to-[#34d399] transition-all duration-300"
                  style={{ width: `${wizardBarPercent}%` }}
                />
              </div>

              {/* Inline Validation Alert */}
              {errorNotice && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="mb-6 p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200 rounded-xl text-xs sm:text-[13px] font-bold flex items-start gap-2.5"
                >
                  <AlertCircle size={17} aria-hidden="true" className="text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorNotice}</span>
                </div>
              )}

              <form onSubmit={handleFormSubmit} noValidate>
                {/* ═════════════════════════════════════════════════════ */}
                {/* STEP 0: CLASS SELECTION & STUDENT PARTICULARS        */}
                {/* ═════════════════════════════════════════════════════ */}
                {wizardStep === 0 && (
                  <div className="space-y-6">
                    {/* Selectable Class Choice Cards */}
                    <div>
                      <span className={fieldLabelClass}>
                        {isBn ? 'ভর্তিচ্ছু শ্রেণি নির্বাচন করুন' : 'Select Desired Class'}{' '}
                        <b className="text-rose-500">*</b>
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        {CLASS_OPTIONS.map((cls) => {
                          const active = selectedClass === cls.value;
                          return (
                            <button
                              key={cls.value}
                              type="button"
                              onClick={() => handleSelectClass(cls.value)}
                              className={`py-3 px-2.5 rounded-[12px] border text-center text-[13px] transition cursor-pointer ${
                                active
                                  ? 'border-[#0f8a5f] bg-[#eaf9f3] dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-300 font-extrabold ring-2 ring-[#0f8a5f]/15'
                                  : 'border-[#dce6ef] dark:border-slate-700 bg-[#fbfdff] dark:bg-slate-950 text-slate-700 dark:text-slate-200 font-semibold hover:border-slate-400'
                              }`}
                            >
                              {isBn ? cls.bn : cls.en}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Conditional Group Choice Cards & Optional Subject for Class 9–10 */}
                    {isHigherClass && (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 p-4 rounded-2xl bg-[#f7fbfa] dark:bg-slate-800/40 border border-[#dceae5] dark:border-slate-800">
                        <div className="sm:col-span-8">
                          <span className={fieldLabelClass}>
                            {isBn ? 'শিক্ষা বিভাগ (৯ম–১০ম শ্রেণি)' : 'Academic Group'}{' '}
                            <b className="text-rose-500">*</b>
                          </span>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {GROUP_OPTIONS.map((g) => {
                              const active = group === g.value;
                              return (
                                <button
                                  key={g.value}
                                  type="button"
                                  onClick={() => setGroup(g.value)}
                                  className={`h-11 px-2 rounded-[11px] border text-xs font-bold transition cursor-pointer ${
                                    active
                                      ? 'border-[#0f8a5f] bg-white dark:bg-slate-900 text-[#0B5D3B] dark:text-emerald-300 ring-2 ring-[#0f8a5f]/15'
                                      : 'border-[#dce6ef] dark:border-slate-700 bg-white/70 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                                  }`}
                                >
                                  {isBn ? g.bn : g.en}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="sm:col-span-4">
                          <label htmlFor="adm-optional" className={fieldLabelClass}>
                            {isBn ? '৪র্থ / ঐচ্ছিক বিষয়' : 'Optional Subject'}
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

                    {/* Clean 2-Column Student Particulars Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="adm-name-bn" className={fieldLabelClass}>
                          {isBn ? 'শিক্ষার্থীর নাম (বাংলায়)' : 'Student Name (Bangla)'}{' '}
                          <b className="text-rose-500">*</b>
                        </label>
                        <input
                          id="adm-name-bn"
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder={isBn ? 'সম্পূর্ণ নাম বাংলায় লিখুন' : 'Full name in Bangla'}
                          className={fieldInputClass}
                        />
                      </div>

                      <div>
                        <label htmlFor="adm-name-en" className={fieldLabelClass}>
                          {isBn ? 'শিক্ষার্থীর নাম (ইংরেজি)' : 'Student Name (English)'}
                        </label>
                        <input
                          id="adm-name-en"
                          type="text"
                          value={fullNameEn}
                          onChange={(e) => setFullNameEn(e.target.value.toUpperCase())}
                          placeholder="FULL NAME IN CAPITAL"
                          className={fieldInputClass}
                        />
                      </div>

                      <div>
                        <label htmlFor="adm-dob" className={fieldLabelClass}>
                          {isBn ? 'জন্মতারিখ' : 'Date of Birth'}{' '}
                          <b className="text-rose-500">*</b>
                        </label>
                        <input
                          id="adm-dob"
                          type="date"
                          required
                          value={dob}
                          onChange={(e) => setDob(e.target.value)}
                          className={fieldInputClass}
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="adm-breg"
                            className="text-[13px] font-semibold text-[#31465d] dark:text-slate-300"
                          >
                            {isBn ? 'জন্মনিবন্ধন নম্বর (১৭ ডিজিট)' : 'Birth Reg. No. (17 Digits)'}{' '}
                            <b className="text-rose-500">*</b>
                          </label>
                          <span
                            className={`text-[11px] font-mono font-bold ${
                              birthRegDigitCount >= 17
                                ? 'text-[#0B5D3B] dark:text-emerald-400'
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
                          placeholder={isBn ? '১৭ সংখ্যার জন্মনিবন্ধন নম্বর' : '17-digit number'}
                          className={`${fieldInputClass} font-mono`}
                        />
                      </div>

                      <div>
                        <label htmlFor="adm-gender" className={fieldLabelClass}>
                          {isBn ? 'লিঙ্গ' : 'Gender'} <b className="text-rose-500">*</b>
                        </label>
                        <ProSelect
                          id="adm-gender"
                          value={gender}
                          onChange={(val) => setGender(val as 'পুরুষ' | 'নারী' | 'অন্যান্য')}
                          options={[
                            { value: 'পুরুষ', label: isBn ? 'ছাত্র (Male)' : 'Male' },
                            { value: 'নারী', label: isBn ? 'ছাত্রী (Female)' : 'Female' },
                            { value: 'অন্যান্য', label: isBn ? 'অন্যান্য' : 'Other' },
                          ]}
                        />
                      </div>

                      <div>
                        <label htmlFor="adm-religion" className={fieldLabelClass}>
                          {isBn ? 'ধর্ম' : 'Religion'} <b className="text-rose-500">*</b>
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

                      <div>
                        <label htmlFor="adm-blood" className={fieldLabelClass}>
                          {isBn ? 'রক্তের গ্রুপ' : 'Blood Group'}
                        </label>
                        <ProSelect
                          id="adm-blood"
                          value={bloodGroup}
                          onChange={(val) => setBloodGroup(val)}
                          placeholder={isBn ? 'নির্বাচন করুন' : 'Select'}
                          options={[
                            { value: '', label: isBn ? 'নির্বাচন করুন' : 'Select' },
                            ...['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => ({
                              value: bg,
                              label: bg,
                            })),
                          ]}
                        />
                      </div>

                      <div>
                        <label htmlFor="adm-mobile" className={fieldLabelClass}>
                          {isBn ? 'অভিভাবকের সচল মোবাইল নম্বর' : 'Guardian Mobile Number'}{' '}
                          <b className="text-rose-500">*</b>
                        </label>
                        <input
                          id="adm-mobile"
                          type="tel"
                          required
                          value={mobile}
                          onChange={(e) => setMobile(e.target.value)}
                          placeholder="01XXXXXXXXX"
                          className={`${fieldInputClass} font-mono`}
                        />
                        <small className="block text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {isBn
                            ? 'এই নম্বরে নিশ্চিতকরণ SMS ও আবেদন আইডি পাঠানো হবে।'
                            : 'Confirmation SMS & Application ID will be sent here.'}
                        </small>
                      </div>
                    </div>

                    {/* Clean Dashed Photo Upload Box + Optional Stipend */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center pt-1">
                      <div className="sm:col-span-7">
                        <span className={fieldLabelClass}>
                          {isBn
                            ? 'শিক্ষার্থীর পাসপোর্ট সাইজ ছবি (ঐচ্ছিক)'
                            : 'Passport Size Photo (Optional)'}
                        </span>
                        <div className="border-[1.5px] border-dashed border-[#a9c8be] dark:border-slate-700 rounded-[14px] p-3.5 bg-[#f7fbfa] dark:bg-slate-950 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-12 h-14 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                              {photo ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={photo} alt="Student" className="w-full h-full object-cover" />
                              ) : (
                                <User className="w-5 h-5 text-slate-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                                {photo
                                  ? isBn
                                    ? 'ছবি যুক্ত হয়েছে (অটো-ক্রপ ৩০০×৩৬০)'
                                    : 'Photo attached (300×360)'
                                  : isBn
                                  ? 'JPG বা PNG ছবি নির্বাচন করুন'
                                  : 'Choose JPG or PNG photo'}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {isBn ? 'সর্বোচ্চ ৫ MB • অটো-কমপ্রেসড' : 'Max 5 MB • Auto-compressed'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <label className="h-9 px-3.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-50 border border-[#cbd5e1] dark:border-slate-700 text-xs font-bold text-[#0B5D3B] dark:text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer transition">
                              <input
                                type="file"
                                accept="image/*"
                                onChange={handlePhotoChange}
                                className="sr-only"
                              />
                              <Camera size={14} />
                              <span>{photo ? (isBn ? 'বদলান' : 'Change') : isBn ? 'আপলোড' : 'Upload'}</span>
                            </label>
                            {photo && (
                              <button
                                type="button"
                                onClick={() => setPhoto('')}
                                aria-label={isBn ? 'ছবি মুছুন' : 'Remove photo'}
                                className="w-9 h-9 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center cursor-pointer transition"
                              >
                                <X size={15} />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="sm:col-span-5 p-3.5 rounded-[14px] bg-[#fbfdff] dark:bg-slate-950 border border-[#dce6ef] dark:border-slate-800 space-y-2.5">
                        <label
                          htmlFor="admissionIsStipend"
                          className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none"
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
                        {isStipend ? (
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
                        ) : (
                          <p className="text-[11px] text-slate-400">
                            {isBn
                              ? 'পূর্বে উপবৃত্তি পেলে টিক চিহ্ন দিন।'
                              : 'Check if receiving government stipend.'}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* ═════════════════════════════════════════════════════ */}
                {/* STEP 1: PARENTS' INFORMATION                         */}
                {/* ═════════════════════════════════════════════════════ */}
                {wizardStep === 1 && (
                  <div className="space-y-6">
                    {/* Father */}
                    <div className="space-y-4">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B5D3B] dark:text-emerald-400">
                        {isBn ? 'পিতার তথ্য' : "Father's Particulars"}
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="adm-father-bn" className={fieldLabelClass}>
                            {isBn ? 'পিতার নাম (বাংলায়)' : "Father's Name (Bangla)"}{' '}
                            <b className="text-rose-500">*</b>
                          </label>
                          <input
                            id="adm-father-bn"
                            type="text"
                            required
                            value={fatherName}
                            onChange={(e) => setFatherName(e.target.value)}
                            placeholder={isBn ? 'পিতার সম্পূর্ণ নাম' : "Father's full name"}
                            className={fieldInputClass}
                          />
                        </div>
                        <div>
                          <label htmlFor="adm-father-en" className={fieldLabelClass}>
                            {isBn ? 'পিতার নাম (ইংরেজি)' : "Father's Name (English)"}
                          </label>
                          <input
                            id="adm-father-en"
                            type="text"
                            value={fatherNameEn}
                            onChange={(e) => setFatherNameEn(e.target.value.toUpperCase())}
                            placeholder="FATHER'S NAME"
                            className={fieldInputClass}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label htmlFor="adm-father-occ" className={fieldLabelClass}>
                            {isBn ? 'পিতার পেশা' : "Father's Occupation"}
                          </label>
                          <input
                            id="adm-father-occ"
                            type="text"
                            value={fatherOcc}
                            onChange={(e) => setFatherOcc(e.target.value)}
                            placeholder={isBn ? 'ব্যবসা / চাকরি / কৃষি' : 'Occupation'}
                            className={fieldInputClass}
                          />
                        </div>
                        <div>
                          <label htmlFor="adm-father-mob" className={fieldLabelClass}>
                            {isBn ? 'পিতার মোবাইল নম্বর' : "Father's Mobile"}
                          </label>
                          <input
                            id="adm-father-mob"
                            type="tel"
                            value={fatherMobile}
                            onChange={(e) => setFatherMobile(e.target.value)}
                            placeholder="01XXXXXXXXX"
                            className={`${fieldInputClass} font-mono`}
                          />
                        </div>
                        <div>
                          <label htmlFor="adm-father-nid" className={fieldLabelClass}>
                            {isBn ? 'পিতার NID নম্বর' : "Father's NID"}
                          </label>
                          <input
                            id="adm-father-nid"
                            type="text"
                            value={fatherNid}
                            onChange={(e) => setFatherNid(e.target.value)}
                            placeholder={isBn ? 'জাতীয় পরিচয়পত্র নম্বর' : 'NID number'}
                            className={`${fieldInputClass} font-mono`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-[#edf1f5] dark:border-slate-800" />

                    {/* Mother */}
                    <div className="space-y-4">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B5D3B] dark:text-emerald-400">
                        {isBn ? 'মাতার তথ্য' : "Mother's Particulars"}
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="adm-mother-bn" className={fieldLabelClass}>
                            {isBn ? 'মাতার নাম (বাংলায়)' : "Mother's Name (Bangla)"}{' '}
                            <b className="text-rose-500">*</b>
                          </label>
                          <input
                            id="adm-mother-bn"
                            type="text"
                            required
                            value={motherName}
                            onChange={(e) => setMotherName(e.target.value)}
                            placeholder={isBn ? 'মাতার সম্পূর্ণ নাম' : "Mother's full name"}
                            className={fieldInputClass}
                          />
                        </div>
                        <div>
                          <label htmlFor="adm-mother-en" className={fieldLabelClass}>
                            {isBn ? 'মাতার নাম (ইংরেজি)' : "Mother's Name (English)"}
                          </label>
                          <input
                            id="adm-mother-en"
                            type="text"
                            value={motherNameEn}
                            onChange={(e) => setMotherNameEn(e.target.value.toUpperCase())}
                            placeholder="MOTHER'S NAME"
                            className={fieldInputClass}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label htmlFor="adm-mother-occ" className={fieldLabelClass}>
                            {isBn ? 'মাতার পেশা' : "Mother's Occupation"}
                          </label>
                          <input
                            id="adm-mother-occ"
                            type="text"
                            value={motherOcc}
                            onChange={(e) => setMotherOcc(e.target.value)}
                            placeholder={isBn ? 'গৃহিণী / শিক্ষিকা / চাকরি' : 'Occupation'}
                            className={fieldInputClass}
                          />
                        </div>
                        <div>
                          <label htmlFor="adm-mother-mob" className={fieldLabelClass}>
                            {isBn ? 'মাতার মোবাইল নম্বর' : "Mother's Mobile"}
                          </label>
                          <input
                            id="adm-mother-mob"
                            type="tel"
                            value={motherMobile}
                            onChange={(e) => setMotherMobile(e.target.value)}
                            placeholder="01XXXXXXXXX"
                            className={`${fieldInputClass} font-mono`}
                          />
                        </div>
                        <div>
                          <label htmlFor="adm-mother-nid" className={fieldLabelClass}>
                            {isBn ? 'মাতার NID নম্বর' : "Mother's NID"}
                          </label>
                          <input
                            id="adm-mother-nid"
                            type="text"
                            value={motherNid}
                            onChange={(e) => setMotherNid(e.target.value)}
                            placeholder={isBn ? 'জাতীয় পরিচয়পত্র নম্বর' : 'NID number'}
                            className={`${fieldInputClass} font-mono`}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ═════════════════════════════════════════════════════ */}
                {/* STEP 2: ADDRESS & PREVIOUS SCHOOL                    */}
                {/* ═════════════════════════════════════════════════════ */}
                {wizardStep === 2 && (
                  <div className="space-y-6">
                    <AddressFieldsGroup
                      present={presentAddress}
                      permanent={permanentAddress}
                      isSameAddress={isSameAddress}
                      onChangePresent={setPresentAddress}
                      onChangePermanent={setPermanentAddress}
                      onToggleSameAddress={setIsSameAddress}
                      lang={lang}
                      compact={true}
                      requiredPresentVillage={true}
                      requiredPermanentVillage={!isSameAddress}
                      idPrefix="public-adm"
                    />

                    <div className="border-t border-[#edf1f5] dark:border-slate-800 pt-5 space-y-3.5">
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
                          {isBn
                            ? 'পূর্ববর্তী শিক্ষা প্রতিষ্ঠানের তথ্য (ঐচ্ছিক)'
                            : 'Previous School Record (Optional)'}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {isBn
                            ? 'অন্য বিদ্যালয় থেকে আগত শিক্ষার্থীদের ক্ষেত্রে পূরণ করুন।'
                            : 'Fill if transferring from a previous institution.'}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                        <div className="sm:col-span-6">
                          <label htmlFor="adm-prev-school" className={fieldLabelClass}>
                            {isBn ? 'পূর্ববর্তী বিদ্যালয়ের নাম' : 'Previous School Name'}
                          </label>
                          <input
                            id="adm-prev-school"
                            type="text"
                            value={prevSchoolName}
                            onChange={(e) => setPrevSchoolName(e.target.value)}
                            placeholder={isBn ? 'বিদ্যালয়ের নাম লিখুন' : 'School name'}
                            className={fieldInputClass}
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label htmlFor="adm-prev-class" className={fieldLabelClass}>
                            {isBn ? 'সর্বশেষ শ্রেণি / ফলাফল (GPA)' : 'Last Class / GPA'}
                          </label>
                          <input
                            id="adm-prev-class"
                            type="text"
                            value={prevGpa}
                            onChange={(e) => setPrevGpa(e.target.value)}
                            placeholder={isBn ? 'যেমন: ৫ম / GPA 5.00' : 'e.g. Class 5 / GPA 5.00'}
                            className={fieldInputClass}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor="adm-prev-roll" className={fieldLabelClass}>
                            {isBn ? 'পূর্বের রোল' : 'Prev. Roll'}
                          </label>
                          <input
                            id="adm-prev-roll"
                            type="text"
                            value={prevRoll}
                            onChange={(e) => setPrevRoll(e.target.value)}
                            placeholder={isBn ? 'রোল' : 'Roll'}
                            className={`${fieldInputClass} font-mono`}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ═════════════════════════════════════════════════════ */}
                {/* STEP 3: REVIEW SUMMARY TABLE & CONSENT (Sample Step 6)*/}
                {/* ═════════════════════════════════════════════════════ */}
                {wizardStep === 3 && (
                  <div className="space-y-5">
                    {/* Student Header Strip */}
                    <div className="p-4 rounded-[14px] bg-[#f2f8f6] dark:bg-slate-800/60 border border-[#d6e8e1] dark:border-slate-700 flex items-center gap-3.5">
                      <div className="w-12 h-14 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                        {photo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={photo} alt="Preview" className="w-full h-full object-cover" />
                        ) : (
                          <User className="w-5 h-5 text-[#0B5D3B]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {fullName || '—'}
                          {fullNameEn ? ` (${fullNameEn})` : ''}
                        </p>
                        <p className="text-xs font-bold text-[#0B5D3B] dark:text-emerald-400 mt-0.5">
                          {selectedClassLabel}
                          {isHigherClass ? ` • ${group}` : ''} •{' '}
                          {isBn
                            ? `শিক্ষাবর্ষ ${defaultSessionYear}`
                            : `Session ${normalizeNumericField(defaultSessionYear)}`}
                        </p>
                      </div>
                    </div>

                    <ReviewGroupCard
                      title={isBn ? '১. শ্রেণি ও শিক্ষার্থীর তথ্য' : '1. Class & Student Details'}
                      editLabel={isBn ? 'সংশোধন' : 'Edit'}
                      onEdit={() => setWizardStep(0)}
                      rows={[
                        { label: isBn ? 'ভর্তিচ্ছু শ্রেণি' : 'Class', value: selectedClassLabel },
                        ...(isHigherClass
                          ? [
                              { label: isBn ? 'বিভাগ / গ্রুপ' : 'Group', value: group },
                              {
                                label: isBn ? '৪র্থ / ঐচ্ছিক বিষয়' : 'Optional Subject',
                                value: group === 'বিজ্ঞান' ? 'উচ্চতর গণিত' : optionalSubject,
                              },
                            ]
                          : []),
                        { label: isBn ? 'নাম (বাংলায়)' : 'Name (Bangla)', value: fullName },
                        { label: isBn ? 'নাম (ইংরেজি)' : 'Name (English)', value: fullNameEn },
                        { label: isBn ? 'জন্মতারিখ' : 'Date of Birth', value: dob, mono: true },
                        {
                          label: isBn ? 'জন্মনিবন্ধন নম্বর' : 'Birth Reg. No.',
                          value: birthRegNo,
                          mono: true,
                        },
                        {
                          label: isBn ? 'লিঙ্গ ও ধর্ম' : 'Gender & Religion',
                          value: `${gender} • ${religion}${bloodGroup ? ` (${bloodGroup})` : ''}`,
                        },
                        {
                          label: isBn ? 'অভিভাবকের মোবাইল' : 'Guardian Mobile',
                          value: mobile,
                          mono: true,
                        },
                        ...(isStipend
                          ? [{ label: isBn ? 'উপবৃত্তি' : 'Stipend', value: stipendCategory }]
                          : []),
                      ]}
                    />

                    <ReviewGroupCard
                      title={isBn ? '২. পিতা ও মাতার তথ্য' : "2. Parents' Details"}
                      editLabel={isBn ? 'সংশোধন' : 'Edit'}
                      onEdit={() => setWizardStep(1)}
                      rows={[
                        {
                          label: isBn ? 'পিতার নাম' : "Father's Name",
                          value: [fatherName, fatherNameEn ? `(${fatherNameEn})` : '']
                            .filter(Boolean)
                            .join(' '),
                        },
                        {
                          label: isBn ? 'পিতার পেশা ও মোবাইল' : "Father's Job & Mobile",
                          value: [fatherOcc, fatherMobile].filter(Boolean).join(' • '),
                        },
                        { label: isBn ? 'পিতার NID' : "Father's NID", value: fatherNid, mono: true },
                        {
                          label: isBn ? 'মাতার নাম' : "Mother's Name",
                          value: [motherName, motherNameEn ? `(${motherNameEn})` : '']
                            .filter(Boolean)
                            .join(' '),
                        },
                        {
                          label: isBn ? 'মাতার পেশা ও মোবাইল' : "Mother's Job & Mobile",
                          value: [motherOcc, motherMobile].filter(Boolean).join(' • '),
                        },
                        { label: isBn ? 'মাতার NID' : "Mother's NID", value: motherNid, mono: true },
                      ]}
                    />

                    <ReviewGroupCard
                      title={
                        isBn
                          ? '৩. ঠিকানা ও পূর্ববর্তী বিদ্যালয়'
                          : '3. Address & Previous School'
                      }
                      editLabel={isBn ? 'সংশোধন' : 'Edit'}
                      onEdit={() => setWizardStep(2)}
                      rows={[
                        {
                          label: isBn ? 'বর্তমান ঠিকানা' : 'Present Address',
                          value: formatLabeledAddress(presentAddress, lang),
                        },
                        {
                          label: isBn ? 'স্থায়ী ঠিকানা' : 'Permanent Address',
                          value: formatLabeledAddress(
                            isSameAddress ? presentAddress : permanentAddress,
                            lang
                          ),
                        },
                        {
                          label: isBn ? 'পূর্ববর্তী বিদ্যালয়' : 'Previous School',
                          value: [
                            prevSchoolName,
                            prevGpa ? `(${prevGpa})` : '',
                            prevRoll ? `রোল: ${prevRoll}` : '',
                          ]
                            .filter(Boolean)
                            .join(' '),
                        },
                      ]}
                    />

                    {/* Physical Enclosures Notice */}
                    <div className="p-3.5 rounded-xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      <strong className="text-slate-900 dark:text-white">
                        {isBn ? 'ভর্তির দিন অফিসে সাথে আনতে হবে:' : 'Bring on admission day:'}
                      </strong>{' '}
                      {isBn
                        ? 'জন্ম নিবন্ধন সনদের কপি, ছাড়পত্র (TC, প্রযোজ্য হলে), পিতা-মাতার এনআইডি কপি ও ২ কপি পাসপোর্ট ছবি।'
                        : "Birth certificate copy, TC (if applicable), Parents' NID copies & 2 passport photos."}
                    </div>

                    {/* Consent Checkbox */}
                    <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={declaredCorrect}
                        onChange={(e) => setDeclaredCorrect(e.target.checked)}
                        className="w-4 h-4 mt-0.5 rounded accent-[#0B5D3B] cursor-pointer shrink-0"
                      />
                      <span className="text-xs sm:text-[13px] font-semibold text-slate-800 dark:text-slate-200 leading-relaxed">
                        {isBn
                          ? 'আমি নিশ্চিত করছি যে, প্রদত্ত সকল তথ্য আমার জানা মতে সম্পূর্ণ সত্য ও সঠিক এবং বিদ্যালয়ের ভর্তি নীতিমালা মেনে চলতে সম্মত।'
                          : 'I confirm that all information provided above is true and accurate, and I agree to abide by the school admission rules.'}
                      </span>
                    </label>
                  </div>
                )}

                {/* ── WIZARD ACTION FOOTER (Sample `.actions`) ── */}
                <div className="mt-8 pt-5 border-t border-[#edf1f5] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePrevStep}
                      disabled={wizardStep === 0}
                      className="h-11 px-4 sm:px-5 rounded-[11px] bg-[#eef3f7] hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#41566c] dark:text-slate-200 font-bold text-xs sm:text-[13.5px] inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <ArrowLeft size={15} />
                      <span>{isBn ? 'পূর্ববর্তী' : 'Previous'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleResetForm}
                      title={isBn ? 'ড্রাফট ও ফরম রিসেট করুন' : 'Clear draft & reset'}
                      className="h-11 px-3 rounded-[11px] text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span className="hidden sm:inline">{isBn ? 'রিসেট' : 'Reset'}</span>
                    </button>
                  </div>

                  {wizardStep < 3 ? (
                    <button
                      key="wizard-next-step"
                      type="button"
                      onClick={handleNextStep}
                      className="h-11 px-6 rounded-[11px] bg-gradient-to-r from-[#0B5D3B] to-[#139a63] hover:from-[#08492e] hover:to-[#0f7d50] text-white font-bold text-xs sm:text-[14px] shadow-[0_8px_18px_rgba(11,93,59,0.22)] inline-flex items-center gap-2 transition active:scale-[0.98] cursor-pointer"
                    >
                      <span>{isBn ? 'পরবর্তী ধাপ' : 'Next Step'}</span>
                      <ArrowRight size={15} />
                    </button>
                  ) : (
                    <button
                      key="wizard-final-submit"
                      type="button"
                      onClick={submitFinalApplication}
                      disabled={isSubmitting || !declaredCorrect}
                      className="h-11 px-7 rounded-[11px] bg-gradient-to-r from-[#0B5D3B] to-[#139a63] hover:from-[#08492e] hover:to-[#0f7d50] text-white font-extrabold text-xs sm:text-[14px] shadow-[0_8px_18px_rgba(11,93,59,0.24)] inline-flex items-center gap-2 transition active:scale-[0.98] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {isSubmitting ? (
                        <>
                          <RefreshCw size={15} className="animate-spin" />
                          <span>{isBn ? 'জমা দেওয়া হচ্ছে...' : 'Submitting...'}</span>
                        </>
                      ) : (
                        <>
                          <span>{isBn ? 'আবেদন জমা দিন' : 'Submit Application'}</span>
                          <Check size={16} className="stroke-[2.8]" />
                        </>
                      )}
                    </button>
                  )}
                </div>
              </form>
            </section>
          </div>
        )}
      </main>

      <PublicPortalFooter settings={schoolSettings} lang={lang} maxWidthClass="max-w-6xl" />
    </div>
  );
}

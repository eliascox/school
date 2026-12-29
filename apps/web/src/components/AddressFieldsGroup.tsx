'use client';

import React from 'react';
import { MapPin, RotateCcw, Home, Mail, Building2, Navigation } from 'lucide-react';
import {
  AddressLanguage,
  StructuredAddressParts,
  applyAddressDefaultsKeepingVillage,
  formatLabeledAddress,
  getDefaultStudentAddress,
} from '@/lib/addressUtils';

interface AddressFieldsGroupProps {
  present: StructuredAddressParts;
  permanent: StructuredAddressParts;
  isSameAddress: boolean;
  onChangePresent?: (next: StructuredAddressParts) => void;
  onChangePermanent?: (next: StructuredAddressParts) => void;
  onToggleSameAddress?: (same: boolean) => void;
  onChangeAddress?: (next: {
    present: StructuredAddressParts;
    permanent: StructuredAddressParts;
    isSameAddress: boolean;
  }) => void;
  lang?: AddressLanguage;
  requiredPresentVillage?: boolean;
  requiredPermanentVillage?: boolean;
  compact?: boolean;
  idPrefix?: string;
  hideSameAddressToggle?: boolean;
  accentTone?: 'emerald' | 'amber';
  variant?: 'card' | 'pill';
}

export default function AddressFieldsGroup({
  present,
  permanent,
  isSameAddress,
  onChangePresent,
  onChangePermanent,
  onToggleSameAddress,
  onChangeAddress,
  lang = 'bn',
  requiredPresentVillage = false,
  requiredPermanentVillage = false,
  compact = false,
  idPrefix = 'addr',
  hideSameAddressToggle = false,
  accentTone = 'emerald',
  variant = 'card',
}: AddressFieldsGroupProps) {
  const isBn = lang === 'bn';
  const defaultPreview = getDefaultStudentAddress(lang);

  const focusRing =
    accentTone === 'amber'
      ? 'focus:border-amber-500 focus:ring-amber-500/20'
      : 'focus:border-[#0B5D3B] focus:ring-emerald-600/15';

  const inputClass = compact
    ? `w-full h-11 sm:h-10 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 ${focusRing} transition`
    : `w-full h-11 px-3.5 bg-slate-50/75 dark:bg-slate-950 hover:bg-white dark:hover:bg-slate-900 focus:bg-white dark:focus:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 rounded-xl text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 ${focusRing} transition`;

  const labelClass = compact
    ? 'block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1'
    : 'block text-xs sm:text-[13px] font-bold text-slate-700 dark:text-slate-300 mb-1.5';

  const gridClass = compact
    ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
    : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5';

  const emitChange = (
    nextPresent: StructuredAddressParts,
    nextPermanent: StructuredAddressParts,
    nextSame: boolean
  ) => {
    if (onChangeAddress) {
      onChangeAddress({
        present: nextPresent,
        permanent: nextSame ? { ...nextPresent } : nextPermanent,
        isSameAddress: nextSame,
      });
      return;
    }
    if (nextSame !== isSameAddress) {
      onToggleSameAddress?.(nextSame);
    }
    onChangePresent?.(nextPresent);
    onChangePermanent?.(nextSame ? { ...nextPresent } : nextPermanent);
  };

  const handleUpdatePresentField = (field: keyof StructuredAddressParts, value: string) => {
    const nextPresent = { ...present, [field]: value };
    emitChange(nextPresent, isSameAddress ? nextPresent : permanent, isSameAddress);
  };

  const handleUpdatePermanentField = (field: keyof StructuredAddressParts, value: string) => {
    const nextPermanent = { ...permanent, [field]: value };
    if (onChangeAddress) {
      onChangeAddress({ present, permanent: nextPermanent, isSameAddress });
      return;
    }
    onChangePermanent?.(nextPermanent);
  };

  const handleApplyPreset = (presetLang: AddressLanguage) => {
    const nextPresent = applyAddressDefaultsKeepingVillage(present, presetLang);
    const nextPermanent = isSameAddress
      ? nextPresent
      : applyAddressDefaultsKeepingVillage(permanent, presetLang);
    emitChange(nextPresent, nextPermanent, isSameAddress);
  };

  const presentPreview = formatLabeledAddress(present, lang);
  const permanentPreview = formatLabeledAddress(isSameAddress ? present : permanent, lang);

  if (variant === 'pill') {
    const pillInput =
      'flex-1 min-w-0 h-9 px-3.5 bg-white dark:bg-slate-950 border border-slate-400/75 dark:border-slate-700 hover:border-[#155b56] focus:border-[#155b56] focus:ring-2 focus:ring-[#2ca59d]/20 rounded-full text-[13px] font-medium text-slate-900 dark:text-white placeholder:text-slate-400 outline-none transition shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)]';
    const iconBadge =
      'w-6 h-6 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-2xs';
    const rowLabel =
      'text-[12px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap w-[68px] shrink-0';

    const renderPillRows = (
      mode: 'present' | 'permanent',
      parts: StructuredAddressParts,
      reqVillage: boolean,
      disabled: boolean
    ) => {
      const update = mode === 'present' ? handleUpdatePresentField : handleUpdatePermanentField;
      const fields: Array<{
        key: keyof StructuredAddressParts;
        label: string;
        placeholder: string;
        icon: React.ReactNode;
        required?: boolean;
      }> = [
        {
          key: 'village',
          label: isBn ? 'গ্রাম:' : 'Village:',
          placeholder: isBn ? 'গ্রামের নাম লিখুন' : 'Village / Area',
          icon: <Home className="w-3.5 h-3.5" />,
          required: reqVillage,
        },
        {
          key: 'postOffice',
          label: isBn ? 'ডাকঘর:' : 'Post:',
          placeholder: defaultPreview.postOffice,
          icon: <Mail className="w-3.5 h-3.5" />,
        },
        {
          key: 'upazila',
          label: isBn ? 'উপজেলা:' : 'Upazila:',
          placeholder: defaultPreview.upazila,
          icon: <Navigation className="w-3.5 h-3.5" />,
        },
        {
          key: 'district',
          label: isBn ? 'জেলা:' : 'District:',
          placeholder: defaultPreview.district,
          icon: <Building2 className="w-3.5 h-3.5" />,
        },
      ];

      return (
        <div className="space-y-2.5">
          {fields.map((f) => (
            <div key={`${mode}-${f.key}`} className="flex items-center gap-2">
              <span className={iconBadge} aria-hidden="true">
                {f.icon}
              </span>
              <label htmlFor={`${idPrefix}-${mode}-${f.key}`} className={rowLabel}>
                {f.label}
                {f.required && <span className="text-rose-500 ml-0.5">*</span>}
              </label>
              <input
                id={`${idPrefix}-${mode}-${f.key}`}
                type="text"
                required={f.required && !disabled}
                disabled={disabled}
                value={parts[f.key]}
                onChange={(e) => update(f.key, e.target.value)}
                placeholder={f.placeholder}
                className={`${pillInput} ${disabled ? 'opacity-60 cursor-not-allowed bg-slate-100 dark:bg-slate-900' : ''}`}
              />
            </div>
          ))}
        </div>
      );
    };

    return (
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          {!hideSameAddressToggle ? (
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-[#155b56] dark:text-emerald-400 select-none">
              <input
                id={`${idPrefix}-same-address`}
                type="checkbox"
                checked={isSameAddress}
                onChange={(e) => {
                  const checked = e.target.checked;
                  emitChange(present, checked ? { ...present } : permanent, checked);
                }}
                className="w-4 h-4 rounded accent-[#155b56] cursor-pointer"
              />
              <span>
                {isBn
                  ? 'বর্তমান ও স্থায়ী ঠিকানা একই'
                  : 'Permanent same as present'}
              </span>
            </label>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleApplyPreset('bn')}
              className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-800 hover:bg-emerald-50 border border-[#9fd0c8] dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition cursor-pointer"
            >
              <RotateCcw size={10} />
              <span>বাংলা ডিফল্ট</span>
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('en')}
              className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-800 hover:bg-emerald-50 border border-[#9fd0c8] dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition cursor-pointer"
            >
              <RotateCcw size={10} />
              <span>English</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2.5">
            <h3 className="text-center text-xs font-extrabold text-slate-800 dark:text-slate-100 pb-1 border-b border-[#c8e4df] dark:border-slate-800">
              {isBn ? 'বর্তমান ঠিকানা (Present)' : 'Present Address'}
            </h3>
            {renderPillRows('present', present, requiredPresentVillage, false)}
          </div>

          <div className="space-y-2.5 md:pl-5 md:border-l md:border-[#c8e4df] dark:md:border-slate-800">
            <h3 className="text-center text-xs font-extrabold text-slate-800 dark:text-slate-100 pb-1 border-b border-[#c8e4df] dark:border-slate-800">
              {isBn ? 'স্থায়ী ঠিকানা (Permanent)' : 'Permanent Address'}
            </h3>
            {renderPillRows(
              'permanent',
              isSameAddress ? present : permanent,
              requiredPermanentVillage,
              isSameAddress
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Present Address Card */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPin
              size={14}
              className={
                accentTone === 'amber'
                  ? 'text-amber-600 dark:text-amber-400 shrink-0'
                  : 'text-[#0B5D3B] dark:text-emerald-400 shrink-0'
              }
            />
            <span className="text-xs sm:text-[13px] font-extrabold text-slate-800 dark:text-slate-100">
              {isBn ? 'বর্তমান ঠিকানা (Present Address)' : 'Present Address'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleApplyPreset('bn')}
              title="ডাকঘর: বরইতলী-4741, উপজেলা: চকরিয়া, জেলা: কক্সবাজার"
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition cursor-pointer"
            >
              <RotateCcw size={11} />
              <span>বাংলা ডিফল্ট</span>
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('en')}
              title="Post Office: Baraitali-4741, Upazila: Chakaria, District: Cox's Bazar"
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition cursor-pointer"
            >
              <RotateCcw size={11} />
              <span>English Default</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {isBn
            ? `ডিফল্ট: ডাকঘর ${defaultPreview.postOffice}, উপজেলা ${defaultPreview.upazila}, জেলা ${defaultPreview.district} — প্রয়োজন হলে যেকোনো ঘর পরিবর্তন করে লিখতে পারবেন।`
            : `Defaults: Post Office ${defaultPreview.postOffice}, Upazila ${defaultPreview.upazila}, District ${defaultPreview.district} — all fields are freely editable.`}
        </p>

        <div className={gridClass}>
          <div>
            <label htmlFor={`${idPrefix}-present-village`} className={labelClass}>
              {isBn ? 'গ্রাম (Village)' : 'Village'}{' '}
              {requiredPresentVillage && <span className="text-rose-500">*</span>}
            </label>
            <input
              id={`${idPrefix}-present-village`}
              type="text"
              required={requiredPresentVillage}
              value={present.village}
              onChange={(e) => handleUpdatePresentField('village', e.target.value)}
              placeholder={isBn ? 'যেমন: পূর্ব বরইতলী / পহরাচাঁদা' : 'e.g. East Baraitali'}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-present-po`} className={labelClass}>
              {isBn ? 'ডাকঘর (Post Office)' : 'Post Office'}
            </label>
            <input
              id={`${idPrefix}-present-po`}
              type="text"
              value={present.postOffice}
              onChange={(e) => handleUpdatePresentField('postOffice', e.target.value)}
              placeholder={defaultPreview.postOffice}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-present-upazila`} className={labelClass}>
              {isBn ? 'উপজেলা (Upazila)' : 'Upazila'}
            </label>
            <input
              id={`${idPrefix}-present-upazila`}
              type="text"
              value={present.upazila}
              onChange={(e) => handleUpdatePresentField('upazila', e.target.value)}
              placeholder={defaultPreview.upazila}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor={`${idPrefix}-present-district`} className={labelClass}>
              {isBn ? 'জেলা (District)' : 'District'}
            </label>
            <input
              id={`${idPrefix}-present-district`}
              type="text"
              value={present.district}
              onChange={(e) => handleUpdatePresentField('district', e.target.value)}
              placeholder={defaultPreview.district}
              className={inputClass}
            />
          </div>
        </div>

        {presentPreview && (
          <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 rounded-xl px-3 py-1.5">
            <span className="text-slate-400 dark:text-slate-500 mr-1.5">
              {isBn ? 'প্রিভিউ:' : 'Preview:'}
            </span>
            <span>{presentPreview}</span>
          </div>
        )}
      </div>

      {/* Same Address Toggle */}
      {!hideSameAddressToggle && (
        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-[#0B5D3B] dark:text-emerald-400 select-none">
          <input
            id={`${idPrefix}-same-address`}
            type="checkbox"
            checked={isSameAddress}
            onChange={(e) => {
              const checked = e.target.checked;
              emitChange(present, checked ? { ...present } : permanent, checked);
            }}
            className="w-4 h-4 rounded accent-[#0B5D3B] cursor-pointer"
          />
          <span>
            {isBn
              ? 'বর্তমান ও স্থায়ী ঠিকানা একই (Same as Present Address)'
              : 'Permanent address is same as present address'}
          </span>
        </label>
      )}

      {/* Permanent Address Card (when different from Present) */}
      {!isSameAddress && (
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center gap-2">
            <MapPin
              size={14}
              className={
                accentTone === 'amber'
                  ? 'text-amber-600 dark:text-amber-400 shrink-0'
                  : 'text-[#0B5D3B] dark:text-emerald-400 shrink-0'
              }
            />
            <span className="text-xs sm:text-[13px] font-extrabold text-slate-800 dark:text-slate-100">
              {isBn ? 'স্থায়ী ঠিকানা (Permanent Address)' : 'Permanent Address'}
            </span>
          </div>

          <div className={gridClass}>
            <div>
              <label htmlFor={`${idPrefix}-permanent-village`} className={labelClass}>
                {isBn ? 'গ্রাম (Village)' : 'Village'}{' '}
                {requiredPermanentVillage && <span className="text-rose-500">*</span>}
              </label>
              <input
                id={`${idPrefix}-permanent-village`}
                type="text"
                required={requiredPermanentVillage}
                value={permanent.village}
                onChange={(e) => handleUpdatePermanentField('village', e.target.value)}
                placeholder={isBn ? 'স্থায়ী গ্রামের নাম লিখুন' : 'Permanent village'}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-permanent-po`} className={labelClass}>
                {isBn ? 'ডাকঘর (Post Office)' : 'Post Office'}
              </label>
              <input
                id={`${idPrefix}-permanent-po`}
                type="text"
                value={permanent.postOffice}
                onChange={(e) => handleUpdatePermanentField('postOffice', e.target.value)}
                placeholder={defaultPreview.postOffice}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-permanent-upazila`} className={labelClass}>
                {isBn ? 'উপজেলা (Upazila)' : 'Upazila'}
              </label>
              <input
                id={`${idPrefix}-permanent-upazila`}
                type="text"
                value={permanent.upazila}
                onChange={(e) => handleUpdatePermanentField('upazila', e.target.value)}
                placeholder={defaultPreview.upazila}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor={`${idPrefix}-permanent-district`} className={labelClass}>
                {isBn ? 'জেলা (District)' : 'District'}
              </label>
              <input
                id={`${idPrefix}-permanent-district`}
                type="text"
                value={permanent.district}
                onChange={(e) => handleUpdatePermanentField('district', e.target.value)}
                placeholder={defaultPreview.district}
                className={inputClass}
              />
            </div>
          </div>

          {permanentPreview && (
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 rounded-xl px-3 py-1.5">
              <span className="text-slate-400 dark:text-slate-500 mr-1.5">
                {isBn ? 'প্রিভিউ:' : 'Preview:'}
              </span>
              <span>{permanentPreview}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Eye,
  Layers,
  Plus,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { BenchSeatingPattern, GenderOverflowPolicy } from '@/lib/seatPlanUtils';
import { formatSeatGradeShort, toBanglaDigits } from '@/lib/seatPlanUtils';
import {
  BUILT_IN_SEAT_PLAN_PRESETS,
  QUICK_CUSTOM_FIELD_SUGGESTIONS,
  SEAT_PRINT_SURFACE_LABELS,
  type SeatPlanCustomField,
  type SeatPlanPrintSurface,
  type SeatPlanTemplateConfig,
  buildSamplePreviewBenchEntries,
  deleteSavedSeatPlanPreset,
  formatCustomFieldDisplay,
  getCustomFieldsForSurface,
  getSavedSeatPlanPresets,
  saveNamedSeatPlanPreset,
} from '@/lib/seatPlanTemplateUtils';

export interface SeatPlanSampleTemplateStudioProps {
  open: boolean;
  onClose: () => void;
  template: SeatPlanTemplateConfig;
  onApplyToSetup: (next: SeatPlanTemplateConfig, loadDemoPreview?: boolean) => void;
  availableGrades: Array<{ key: string; label: string }>;
  selectedClassKeys: string[];
  examTitle: string;
  schoolName: string;
}

const ALL_SURFACES: SeatPlanPrintSurface[] = [
  'sticker',
  'hall_map',
  'door_notice',
  'top_sheet',
  'display_board',
];

export function SeatPlanSampleTemplateStudio({
  open,
  onClose,
  template,
  onApplyToSetup,
  availableGrades,
  selectedClassKeys,
  examTitle,
  schoolName,
}: SeatPlanSampleTemplateStudioProps) {
  const [draft, setDraft] = useState<SeatPlanTemplateConfig>(template);
  const [savedPresets, setSavedPresets] = useState<SeatPlanTemplateConfig[]>([]);
  const [presetSaveName, setPresetSaveName] = useState('');
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(template);
      setSavedPresets(getSavedSeatPlanPresets());
      setSaveNotice(null);
    }
  }, [open, template]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const sampleEntries = useMemo(
    () => buildSamplePreviewBenchEntries(draft, selectedClassKeys, examTitle),
    [draft, selectedClassKeys, examTitle]
  );

  if (!open) return null;

  const bench1Entries = sampleEntries.filter((e) => e.benchNo === 1);
  const stickerFields = getCustomFieldsForSurface(draft, 'sticker');
  const headerFields = draft.customFields.filter((f) => f.enabled);

  const handleSeatsChange = (seats: 1 | 2 | 3) => {
    let nextPattern: BenchSeatingPattern = draft.benchPattern;
    if (seats === 3 && (nextPattern === 'alternate_ab' || nextPattern === 'single_a')) {
      nextPattern = 'sandwich_aba';
    } else if (seats === 2 && (nextPattern === 'sandwich_aba' || nextPattern === 'distinct_abc' || nextPattern === 'single_a')) {
      nextPattern = 'alternate_ab';
    } else if (seats === 1) {
      nextPattern = 'single_a';
    }
    setDraft((prev) => ({
      ...prev,
      seatsPerBench: seats,
      benchPattern: nextPattern,
    }));
  };

  const handleAddCustomField = (
    label: string = '',
    defaultValue: string = '',
    surfaces: SeatPlanPrintSurface[] = ['sticker', 'hall_map', 'door_notice', 'top_sheet']
  ) => {
    const newField: SeatPlanCustomField = {
      id: `cf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: label || 'নতুন ফিল্ড',
      value: defaultValue,
      enabled: true,
      surfaces,
    };
    setDraft((prev) => ({
      ...prev,
      customFields: [...prev.customFields, newField],
    }));
  };

  const handleUpdateField = (id: string, patch: Partial<SeatPlanCustomField>) => {
    setDraft((prev) => ({
      ...prev,
      customFields: prev.customFields.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    }));
  };

  const handleToggleSurface = (fieldId: string, surface: SeatPlanPrintSurface) => {
    setDraft((prev) => ({
      ...prev,
      customFields: prev.customFields.map((f) => {
        if (f.id !== fieldId) return f;
        const exists = f.surfaces.includes(surface);
        const nextSurfaces = exists
          ? f.surfaces.filter((s) => s !== surface)
          : [...f.surfaces, surface];
        return {
          ...f,
          surfaces: nextSurfaces.length > 0 ? nextSurfaces : [surface],
        };
      }),
    }));
  };

  const handleDeleteField = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      customFields: prev.customFields.filter((f) => f.id !== id),
    }));
  };

  const handleSaveAsNamedPreset = () => {
    const name = presetSaveName.trim() || `${draft.name} (কাস্টম)`;
    const nextList = saveNamedSeatPlanPreset(name, draft);
    setSavedPresets(nextList);
    setPresetSaveName('');
    setSaveNotice(`"${name}" নমুনা টেমপ্লেট হিসেবে সংরক্ষিত হয়েছে!`);
  };

  const handleDeletePreset = (id: string) => {
    setSavedPresets(deleteSavedSeatPlanPreset(id));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="seat-template-studio-title"
    >
      <div className="w-full max-w-6xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="seat-template-studio-title"
                className="text-base sm:text-lg font-black text-slate-900 dark:text-white"
              >
                আসন বিন্যাস নমুনা ও কাস্টম ফিল্ড স্টুডিও
              </h2>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                প্রতি বেঞ্চে ৩ জন (A–B–A স্যান্ডউইচ), স্মার্ট অবশিষ্ট আসন সমন্বয় এবং প্রিন্ট কাস্টম ফিল্ড দিয়ে নিজস্ব নমুনা সেটআপ তৈরি ও সংরক্ষণ করুন
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Ready-to-Use & Saved Sample Presets Bar */}
        <div className="px-5 py-3 bg-emerald-50/50 dark:bg-emerald-950/20 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
              রেডিমেড ও সংরক্ষিত নমুনা সেটআপ (১ ক্লিকে লোড করুন):
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={presetSaveName}
                onChange={(e) => setPresetSaveName(e.target.value)}
                placeholder="নমুনার নাম লিখুন (যেমন: অর্ধবার্ষিক ৩-আসন)..."
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 w-52 sm:w-64 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
              />
              <button
                type="button"
                onClick={handleSaveAsNamedPreset}
                className="px-3 py-1.5 rounded-lg bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-black flex items-center gap-1 cursor-pointer transition shrink-0"
              >
                <BookmarkPlus className="w-3.5 h-3.5" /> নমুনা সেভ করুন
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {BUILT_IN_SEAT_PLAN_PRESETS.map((preset) => {
              const active = draft.id === preset.id && draft.benchPattern === preset.benchPattern && draft.seatsPerBench === preset.seatsPerBench;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setDraft({ ...preset, customFields: [...preset.customFields] })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                    active
                      ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                  }`}
                >
                  {preset.name}
                </button>
              );
            })}

            {savedPresets.map((preset) => (
              <div
                key={preset.id}
                className="inline-flex items-center rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setDraft({ ...preset, customFields: [...preset.customFields] })}
                  className="px-2.5 py-1.5 text-xs font-bold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 cursor-pointer"
                >
                  ★ {preset.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePreset(preset.id)}
                  title="নমুনা মুছুন"
                  className="px-1.5 py-1.5 text-indigo-500 hover:text-rose-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {saveNotice && (
            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" /> {saveNotice}
            </div>
          )}
        </div>

        {/* Main Split Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left 7 Columns: Configuration */}
          <div className="lg:col-span-7 p-5 space-y-5 overflow-y-auto">
            {/* Section 1: Bench & Smart Overflow Setup */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400" />
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  ১. প্রতি বেঞ্চে বসার ধরন ও স্মার্ট অবশিষ্ট সমন্বয়
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {([3, 2, 1] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handleSeatsChange(n)}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      draft.seatsPerBench === n
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    <div className="text-xs font-black">
                      প্রতি বেঞ্চে {toBanglaDigits(n)} জন
                    </div>
                    <div
                      className={`text-[11px] font-medium mt-0.5 ${
                        draft.seatsPerBench === n ? 'text-emerald-100' : 'text-slate-500'
                      }`}
                    >
                      {n === 3
                        ? 'বাম · মাঝে · ডান (A–B–A)'
                        : n === 2
                          ? 'বাম · ডান (A–B)'
                          : 'একক আসন (A)'}
                    </div>
                  </button>
                ))}
              </div>

              {draft.seatsPerBench >= 2 && (
                <div>
                  <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                    বেঞ্চে শ্রেণি বিন্যাস পদ্ধতি
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {draft.seatsPerBench === 3 && (
                      <button
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, benchPattern: 'sandwich_aba' }))}
                        className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                          draft.benchPattern === 'sandwich_aba'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#0B5D3B] text-slate-900 dark:text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-black text-[#0B5D3B] dark:text-emerald-300">
                          স্যান্ডউইচ প্ল্যান (A – B – A) ★
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          ২ পাশে এক শ্রেণির ২ জন, মাঝখানে অন্য শ্রেণির ১ জন
                        </div>
                      </button>
                    )}

                    {draft.seatsPerBench === 3 && (
                      <button
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, benchPattern: 'distinct_abc' }))}
                        className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                          draft.benchPattern === 'distinct_abc'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#0B5D3B] text-slate-900 dark:text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-black">৩টি ভিন্ন শ্রেণি (A – B – C)</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          ৩ আসনে ৩ ভিন্ন শ্রেণি (২ শ্রেণি থাকলে স্বয়ংক্রিয় A–B–A)
                        </div>
                      </button>
                    )}

                    {draft.seatsPerBench === 2 && (
                      <button
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, benchPattern: 'alternate_ab' }))}
                        className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                          draft.benchPattern === 'alternate_ab'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#0B5D3B] text-slate-900 dark:text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-black text-[#0B5D3B] dark:text-emerald-300">
                          পাশাপাশি ভিন্ন শ্রেণি (A – B) ★
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          বামে এক শ্রেণি ও ডানে ভিন্ন শ্রেণি
                        </div>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, benchPattern: 'custom_slots' }))}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        draft.benchPattern === 'custom_slots'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#0B5D3B] text-slate-900 dark:text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="text-xs font-black">কাস্টম বেঞ্চ স্লট নমুনা</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">
                        বাম/মাঝ/ডান আসনে নির্দিষ্ট শ্রেণি বাছাই করুন
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, benchPattern: 'sequential' }))}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        draft.benchPattern === 'sequential'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#0B5D3B] text-slate-900 dark:text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="text-xs font-black">সাধারণ রোল ক্রম</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">
                        একই শ্রেণির রোল ক্রমানুসারে পরপর বসানো
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {draft.benchPattern === 'custom_slots' && (
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 space-y-2">
                  <div className="text-xs font-black text-slate-800 dark:text-slate-200">
                    কাস্টম বেঞ্চ আসন ম্যাপ ({draft.seatsPerBench === 3 ? 'বাম · মাঝে · ডান' : 'বাম · ডান'})
                  </div>
                  <div className={`grid gap-2 ${draft.seatsPerBench === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {(['L', ...(draft.seatsPerBench === 3 ? (['M'] as const) : []), ...(draft.seatsPerBench >= 2 ? (['R'] as const) : [])] as Array<'L' | 'M' | 'R'>).map(
                      (pos) => (
                        <div key={pos}>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">
                            {pos === 'L' ? 'বাম আসন (L)' : pos === 'M' ? 'মাঝের আসন (M)' : 'ডান আসন (R)'}
                          </label>
                          <select
                            value={draft.customBenchSlots?.[pos] || (pos === 'M' ? 'auto_b' : 'auto_a')}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                customBenchSlots: {
                                  ...p.customBenchSlots,
                                  [pos]: e.target.value,
                                },
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                          >
                            <option value="auto_a">স্বয়ংক্রিয় শ্রেণি A (দুই পাশে)</option>
                            <option value="auto_b">স্বয়ংক্রিয় ভিন্ন শ্রেণি B</option>
                            {availableGrades.map((g) => (
                              <option key={g.key} value={g.key}>
                                {g.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              {/* Smart Gender Overflow Policy */}
              <div className="pt-1">
                <label htmlFor="df-e6a80f-1" className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                  কক্ষে ছাত্রী বা ছাত্র কম থাকলে অবশিষ্ট আসন সমন্বয় নীতি
                </label>
                <select id="df-e6a80f-1"
                  value={draft.genderOverflowPolicy}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      genderOverflowPolicy: e.target.value as GenderOverflowPolicy,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                >
                  <option value="smart_separate_benches">
                    স্মার্ট সমন্বয় (প্রস্তাবিত): ছাত্রী/ছাত্র কম থাকলে খালি সারি ও খালি বেঞ্চে অবশিষ্টদের বসানো হবে (একই বেঞ্চে মিশবে না)
                  </option>
                  <option value="any_empty_seat">
                    সর্বোচ্চ আসন পূরণ: খালি বেঞ্চ শেষ হলে আংশিক খালি বেঞ্চের সীটেও অবশিষ্ট ছাত্র/ছাত্রী বসবে
                  </option>
                  <option value="strict">
                    কঠোর পৃথকীকরণ: সারি বা কক্ষ খালি থাকলেও অন্য লিঙ্গের পরীক্ষার্থী বসবে না
                  </option>
                </select>
              </div>
            </div>

            {/* Section 2: Custom Fields Builder */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  ২. কাস্টম ফিল্ড সংযোজন (স্টিকার, হল ম্যাপ ও হাজিরা শিট)
                </h3>
                <button
                  type="button"
                  onClick={() => handleAddCustomField('', '')}
                  className="px-3 py-1.5 rounded-lg bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-black flex items-center gap-1 cursor-pointer transition"
                >
                  <Plus className="w-3.5 h-3.5" /> কাস্টম ফিল্ড যোগ করুন
                </button>
              </div>

              {/* Quick 1-click chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500">দ্রুত যোগ করুন:</span>
                {QUICK_CUSTOM_FIELD_SUGGESTIONS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => handleAddCustomField(item.label, item.defaultValue, item.surfaces)}
                    className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer transition"
                  >
                    + {item.label}
                  </button>
                ))}
              </div>

              {draft.customFields.length === 0 ? (
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs font-semibold text-slate-500">
                  এখনো কোনো অতিরিক্ত কাস্টম ফিল্ড যুক্ত করা হয়নি। উপরের চিপস বা বাটনে ক্লিক করে কেন্দ্র কোড, বিষয় কোড বা খাতার ক্রমিক যোগ করুন।
                </div>
              ) : (
                <div className="space-y-2.5">
                  {draft.customFields.map((field) => (
                    <div
                      key={field.id}
                      className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <input
                          type="checkbox"
                          checked={field.enabled}
                          onChange={(e) => handleUpdateField(field.id, { enabled: e.target.checked })}
                          className="w-4 h-4 accent-[#0B5D3B] cursor-pointer shrink-0"
                          title="সক্রিয়/নিষ্ক্রিয়"
                        />
                        <input
                          type="text"
                          value={field.label}
                          onChange={(e) => handleUpdateField(field.id, { label: e.target.value })}
                          placeholder="ফিল্ডের নাম (যেমন: কেন্দ্র কোড)"
                          className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white w-full sm:w-40 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                        />
                        <input
                          type="text"
                          value={field.value}
                          onChange={(e) => handleUpdateField(field.id, { value: e.target.value })}
                          placeholder="মান (খালি রাখলে কলমে লেখার ফাঁকা ঘর হবে)"
                          className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 flex-1 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteField(field.id)}
                          aria-label="মুছুন"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pl-6">
                        <span className="text-[10px] font-bold text-slate-400">কোথায় দেখাবে:</span>
                        {ALL_SURFACES.map((sf) => {
                          const on = field.surfaces.includes(sf);
                          return (
                            <button
                              key={sf}
                              type="button"
                              onClick={() => handleToggleSurface(field.id, sf)}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer transition ${
                                on
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 text-[#0B5D3B] dark:text-emerald-300'
                                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                              }`}
                            >
                              {SEAT_PRINT_SURFACE_LABELS[sf]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Header / Footer / Signature Custom Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label htmlFor="df-e6a80f-2" className="block text-[11px] font-bold text-slate-500 mb-1">
                    কেন্দ্র / ভেন্যু সাব-হেডার (ঐচ্ছিক)
                  </label>
                  <input id="df-e6a80f-2"
                    type="text"
                    value={draft.venueOrCenterLabel}
                    onChange={(e) => setDraft((p) => ({ ...p, venueOrCenterLabel: e.target.value }))}
                    placeholder="যেমন: কেন্দ্র-০১ (মূল একাডেমিক ভবন)"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>
                <div>
                  <label htmlFor="df-e6a80f-3" className="block text-[11px] font-bold text-slate-500 mb-1">
                    পরীক্ষার সময় / শিফট লাইন (ঐচ্ছিক)
                  </label>
                  <input id="df-e6a80f-3"
                    type="text"
                    value={draft.examShiftOrTimeText}
                    onChange={(e) => setDraft((p) => ({ ...p, examShiftOrTimeText: e.target.value }))}
                    placeholder="যেমন: সময়: সকাল ১০:০০ – দুপুর ১:০০"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="df-e6a80f-4" className="block text-[11px] font-bold text-slate-500 mb-1">
                    ফুটার বিশেষ নির্দেশনা (ঐচ্ছিক)
                  </label>
                  <input id="df-e6a80f-4"
                    type="text"
                    value={draft.specialInstructionFooter}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, specialInstructionFooter: e.target.value }))
                    }
                    placeholder="যেমন: পরীক্ষা শুরুর ১৫ মিনিট পূর্বে নির্ধারিত আসনে বসতে হবে।"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>
                <div>
                  <label htmlFor="df-e6a80f-5" className="block text-[11px] font-bold text-slate-500 mb-1">
                    বাম স্বাক্ষরের পদবী (ডিফল্ট: পরীক্ষা নিয়ন্ত্রক)
                  </label>
                  <input id="df-e6a80f-5"
                    type="text"
                    value={draft.leftSignatureTitle}
                    onChange={(e) => setDraft((p) => ({ ...p, leftSignatureTitle: e.target.value }))}
                    placeholder="পরীক্ষা নিয়ন্ত্রক / আহ্বায়ক"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>
                <div>
                  <label htmlFor="df-e6a80f-6" className="block text-[11px] font-bold text-slate-500 mb-1">
                    ডান স্বাক্ষরের পদবী (ডিফল্ট: প্রধান শিক্ষক)
                  </label>
                  <input id="df-e6a80f-6"
                    type="text"
                    value={draft.rightSignatureTitle}
                    onChange={(e) => setDraft((p) => ({ ...p, rightSignatureTitle: e.target.value }))}
                    placeholder="প্রধান শিক্ষক / কেন্দ্র সচিব"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Standard Field Visibility Toggles */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                ৩. কার্ড ও স্টিকারে প্রদর্শিত তথ্য টগল
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    ['showSchoolLogo', 'বিদ্যালয়ের লোগো'],
                    ['showStudentName', 'শিক্ষার্থীর নাম'],
                    ['showStudentUid', 'ইউনিক আইডি (UID)'],
                    ['showGroupOrSection', 'শাখা ও বিভাগ'],
                    ['showGenderBadge', 'ছাত্র / ছাত্রী ব্যাজ'],
                    ['showBenchPositionLabel', 'আসন পাশ (বাম/মাঝ/ডান)'],
                    ['showBuildingName', 'ভবনের নাম'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(draft[key])}
                      onChange={(e) => setDraft((p) => ({ ...p, [key]: e.target.checked }))}
                      className="w-4 h-4 accent-[#0B5D3B]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Right 5 Columns: Live Sample Bench & Sticker Preview */}
          <div className="lg:col-span-5 p-5 bg-slate-50/70 dark:bg-slate-950/50 space-y-4 overflow-y-auto">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-[#0B5D3B] dark:text-emerald-400 flex items-center gap-1.5">
                <Eye className="w-4 h-4" /> লাইভ নমুনা প্রিভিউ
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-[#0B5D3B] dark:text-emerald-300 text-[11px] font-black">
                বেঞ্চে {toBanglaDigits(draft.seatsPerBench)} জন
              </span>
            </div>

            {/* Live Bench Diagram Preview */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
              <div className="flex items-center justify-between text-xs font-black text-slate-700 dark:text-slate-200">
                <span>নমুনা বেঞ্চ — বেঞ্চ ০১</span>
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {draft.seatsPerBench === 3 && draft.benchPattern === 'sandwich_aba'
                    ? 'A–B–A স্যান্ডউইচ'
                    : draft.seatsPerBench === 3 && draft.benchPattern === 'distinct_abc'
                      ? 'A–B–C ভিন্ন শ্রেণি'
                      : draft.benchPattern === 'custom_slots'
                        ? 'কাস্টম স্লট নমুনা'
                        : 'অ্যান্টি-চিট সক্রিয়'}
                </span>
              </div>

              <div
                className={`grid gap-2 ${
                  draft.seatsPerBench === 3
                    ? 'grid-cols-3'
                    : draft.seatsPerBench === 2
                      ? 'grid-cols-2'
                      : 'grid-cols-1'
                }`}
              >
                {bench1Entries.map((seat) => {
                  const isMiddle = draft.seatsPerBench === 3 && seat.seatPosition === 'M';
                  const posLabel =
                    seat.seatPosition === 'L'
                      ? 'বাম (L)'
                      : seat.seatPosition === 'M'
                        ? 'মাঝে (M)'
                        : 'ডান (R)';
                  return (
                    <div
                      key={seat.id}
                      className={`p-2.5 rounded-xl border text-center space-y-1 ${
                        isMiddle
                          ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700'
                          : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                      }`}
                    >
                      {draft.showBenchPositionLabel && (
                        <div className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400">
                          {posLabel}
                        </div>
                      )}
                      <div
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-black ${
                          isMiddle
                            ? 'bg-indigo-600 text-white'
                            : 'bg-[#0B5D3B] text-white'
                        }`}
                      >
                        {formatSeatGradeShort(seat.grade)}
                      </div>
                      <div className="text-sm font-black text-slate-900 dark:text-white">
                        রোল {toBanglaDigits(seat.roll)}
                      </div>
                      {draft.showStudentName && (
                        <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                          {seat.studentName}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 space-y-1">
                <div>
                  •{' '}
                  {draft.seatsPerBench === 3 && draft.benchPattern === 'sandwich_aba'
                    ? 'দুই পাশে একই শ্রেণি এবং মাঝখানে ভিন্ন শ্রেণি বসবে — পাশাপাশি একই শ্রেণির কেউ থাকবে না।'
                    : 'প্রতিটি বেঞ্চে পাশাপাশি ভিন্ন শ্রেণি বসানোর অ্যান্টি-চিট নিয়ম প্রযোজ্য হবে।'}
                </div>
                <div>
                  •{' '}
                  {draft.genderOverflowPolicy === 'smart_separate_benches'
                    ? 'কোনো কক্ষে ছাত্রী বা ছাত্র কম থাকলে বাকি খালি সারি ও খালি বেঞ্চে অবশিষ্টদের বসানো হবে (একই বেঞ্চে ছাত্র-ছাত্রী মিশবে না)।'
                    : draft.genderOverflowPolicy === 'any_empty_seat'
                      ? 'খালি সারি, বেঞ্চ ও অবশিষ্ট খালি সীটে পূর্ণ ধারণক্ষমতা অনুযায়ী বসানো হবে।'
                      : 'নির্ধারিত সারি ছাড়া অন্য লিঙ্গের পরীক্ষার্থী বসানো হবে না।'}
                </div>
              </div>
            </div>

            {/* Live Sticker & Print Header Sample Card */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border-2 border-slate-800 dark:border-slate-700 shadow-xs space-y-2.5">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                স্টিকার ও প্রিন্ট কার্ড নমুনা
              </div>
              <div className="text-center border-b border-slate-200 dark:border-slate-800 pb-2">
                <div className="text-xs font-black text-slate-900 dark:text-white">
                  {schoolName || 'বরইতলী উচ্চ বিদ্যালয়'}
                </div>
                <div className="text-[11px] font-bold text-[#0B5D3B] dark:text-emerald-400">
                  {examTitle || 'বার্ষিক পরীক্ষা'}
                </div>
                {(draft.venueOrCenterLabel || draft.examShiftOrTimeText) && (
                  <div className="text-[10px] font-bold text-slate-600 dark:text-slate-400 mt-0.5">
                    {[draft.venueOrCenterLabel, draft.examShiftOrTimeText]
                      .filter(Boolean)
                      .join(' • ')}
                  </div>
                )}
              </div>

              {bench1Entries[0] && (
                <div className="flex items-center justify-between gap-2 py-1">
                  <div>
                    <div className="text-[11px] font-bold text-slate-500">
                      কক্ষ ১০১ • বেঞ্চ ০১
                      {draft.showBenchPositionLabel ? ' (বাম)' : ''}
                    </div>
                    {draft.showStudentName && (
                      <div className="text-xs font-black text-slate-900 dark:text-white">
                        {bench1Entries[0].studentName}
                      </div>
                    )}
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      {formatSeatGradeShort(bench1Entries[0].grade)} শ্রেণি
                      {draft.showGroupOrSection ? ' • শাখা A' : ''}
                      {draft.showGenderBadge ? ' • ছাত্র' : ''}
                    </div>
                    {draft.showStudentUid && (
                      <div className="text-[10px] font-mono font-bold text-slate-500">
                        আইডি: ২৬০৬০০১
                      </div>
                    )}
                  </div>
                  <div className="px-3 py-1.5 rounded-xl border-2 border-slate-900 dark:border-slate-500 text-center">
                    <div className="text-[9px] font-bold uppercase text-slate-500">রোল</div>
                    <div className="text-lg font-black leading-none text-slate-900 dark:text-white">
                      ০১
                    </div>
                  </div>
                </div>
              )}

              {stickerFields.length > 0 && (
                <div className="pt-1.5 border-t border-dashed border-slate-300 dark:border-slate-700 grid grid-cols-1 gap-1">
                  {stickerFields.map((cf) => (
                    <div
                      key={cf.id}
                      className="text-[11px] font-bold text-slate-700 dark:text-slate-300"
                    >
                      {formatCustomFieldDisplay(cf)}
                    </div>
                  ))}
                </div>
              )}

              {headerFields.length > stickerFields.length && (
                <div className="text-[10px] font-semibold text-slate-400">
                  + অন্যান্য প্রিন্ট পেজে আরও{' '}
                  {toBanglaDigits(headerFields.length - stickerFields.length)}টি কাস্টম ফিল্ড যুক্ত আছে
                </div>
              )}

              {draft.specialInstructionFooter && (
                <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-400">
                  নির্দেশনা: {draft.specialInstructionFooter}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/80 flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => onApplyToSetup(draft, true)}
            className="px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-black flex items-center gap-1.5 cursor-pointer transition"
          >
            <Eye className="w-4 h-4" /> নমুনা ডেটা দিয়ে টেস্ট প্ল্যান দেখুন
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition"
            >
              বাতিল
            </button>
            <button
              type="button"
              onClick={() => onApplyToSetup(draft, false)}
              className="px-5 py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#094a2f] text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition"
            >
              <CheckCircle2 className="w-4 h-4" /> সেটআপ সংরক্ষণ ও প্রয়োগ করুন
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

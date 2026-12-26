'use client';

import React from 'react';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_SECTIONS,
  type RbacRole,
  TOTAL_PERMISSION_COUNT,
} from '@/lib/granularRbac';

interface GranularPermissionsMatrixProps {
  role: RbacRole;
  selectedPermissions: string[];
  onChange: (next: string[]) => void;
}

export function GranularPermissionsMatrix({
  role,
  selectedPermissions,
  onChange,
}: GranularPermissionsMatrixProps) {
  const isSuper = role === 'super_admin';
  const activeSet = new Set(isSuper ? DEFAULT_ROLE_PERMISSIONS.super_admin : selectedPermissions);

  const toggleKey = (key: string) => {
    if (isSuper) return;
    const next = new Set(activeSet);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(Array.from(next));
  };

  const toggleSection = (keys: string[]) => {
    if (isSuper) return;
    const allChecked = keys.every((k) => activeSet.has(k));
    const next = new Set(activeSet);
    for (const k of keys) {
      if (allChecked) next.delete(k);
      else next.add(k);
    }
    onChange(Array.from(next));
  };

  const handleResetDefault = () => {
    onChange([...(DEFAULT_ROLE_PERMISSIONS[role] || [])]);
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-black text-slate-800 dark:text-slate-100">
          <ShieldCheck className="w-4 h-4 text-[#0B5D3B]" />
          <span>
            গ্র্যানুলার পারমিশন ম্যাট্রিক্স ({activeSet.size}/{TOTAL_PERMISSION_COUNT})
          </span>
        </div>
        {!isSuper && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleResetDefault}
              className="h-7 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RotateCcw className="w-3 h-3" />
              <span>রোলের ডিফল্ট</span>
            </button>
            <button
              type="button"
              onClick={() => onChange([])}
              className="h-7 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[10.5px] font-bold cursor-pointer"
            >
              সব বন্ধ
            </button>
          </div>
        )}
      </div>

      {isSuper && (
        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          সুপার অ্যাডমিন অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে সবগুলো ({TOTAL_PERMISSION_COUNT}টি) পারমিশন রাখে।
        </p>
      )}

      <div className="max-h-60 overflow-y-auto pr-1 space-y-2.5">
        {PERMISSION_SECTIONS.map((sec) => {
          const keys = sec.items.map((i) => i.key);
          const allChecked = keys.every((k) => activeSet.has(k));
          return (
            <div
              key={sec.id}
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-slate-700 dark:text-slate-200">
                  {sec.titleBn} <span className="text-slate-400 font-semibold">({sec.titleEn})</span>
                </span>
                {!isSuper && (
                  <button
                    type="button"
                    onClick={() => toggleSection(keys)}
                    className="text-[10px] font-extrabold text-[#0B5D3B] dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    {allChecked ? 'সব বাদ' : 'সব দিন'}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {sec.items.map((item) => {
                  const checked = activeSet.has(item.key);
                  return (
                    <label
                      key={item.key}
                      className={`flex items-start gap-2 text-[11px] px-2 py-1 rounded-lg transition ${
                        isSuper
                          ? 'opacity-75 cursor-not-allowed'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isSuper}
                        onChange={() => toggleKey(item.key)}
                        className="mt-0.5 rounded border-slate-300 text-[#0B5D3B] focus:ring-[#0B5D3B]"
                      />
                      <span className="leading-tight text-slate-700 dark:text-slate-300">
                        <span className="font-bold block">{item.labelBn}</span>
                        <span className="text-[9.5px] text-slate-400">{item.labelEn}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Bell, ArrowRight, Calendar, Pause, Play } from 'lucide-react';
import { PublicNoticeViewItem, buildNoticeTickerHref } from '@/lib/publicLandingUtils';

interface PublicNoticeTickerProps {
  notices: PublicNoticeViewItem[];
}

export default function PublicNoticeTicker({ notices }: PublicNoticeTickerProps) {
  const [isPaused, setIsPaused] = useState(false);
  const publishedNotices = notices.slice(0, 6);

  if (publishedNotices.length === 0) return null;

  return (
    <section
      aria-label="সর্বশেষ নোটিশ টিকার"
      className="group bg-gradient-to-r from-[#064e3b] via-[#0B5D3B] to-[#064e3b] text-white border-b border-emerald-800/80 overflow-hidden shadow-xs relative"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 flex items-center py-2 gap-2.5 sm:gap-3">
        {/* Live Bengali Announcement Badge */}
        <div className="shrink-0 flex items-center gap-1.5 bg-[#F4B400] text-slate-950 text-[11px] font-black px-2.5 sm:px-3 py-1 rounded-full tracking-wide shadow-sm whitespace-nowrap">
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-600 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-600" />
          </span>
          <Bell className="w-3.5 h-3.5" aria-hidden="true" />
          <span>সর্বশেষ নোটিশ</span>
        </div>

        {/* Seamless Infinite Marquee (Accessible Single Track + Aria-Hidden Clone) */}
        <div className="flex-1 overflow-hidden relative notice-ticker-mask">
          <div
            data-paused={isPaused ? 'true' : 'false'}
            className="animate-marquee items-center gap-9 whitespace-nowrap text-xs sm:text-sm text-emerald-50"
          >
            {publishedNotices.map((n, idx) => (
              <Link
                key={`primary-${n.id || 'ntc'}-${idx}`}
                href={buildNoticeTickerHref(n.id)}
                className="inline-flex items-center gap-2.5 hover:text-[#F4B400] transition-colors text-left group/item pr-4 py-1.5 rounded-md cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[#F4B400] group-hover/item:scale-125 transition-transform"
                />
                <span className="font-bold">{n.title}</span>
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-50 bg-black/30 px-2 py-0.5 rounded-md border border-white/20">
                  <Calendar className="w-3 h-3 text-[#F4B400]" aria-hidden="true" />
                  {n.date}
                </span>
              </Link>
            ))}

            {/* Visual seamless loop clone — hidden from keyboard & screen readers */}
            {publishedNotices.map((n, idx) => (
              <Link
                key={`clone-${n.id || 'ntc'}-${idx}`}
                href={buildNoticeTickerHref(n.id)}
                tabIndex={-1}
                aria-hidden="true"
                className="inline-flex items-center gap-2.5 hover:text-[#F4B400] transition-colors text-left group/item pr-4 py-1.5 rounded-md cursor-pointer"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#F4B400] group-hover/item:scale-125 transition-transform" />
                <span className="font-bold">{n.title}</span>
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-50 bg-black/30 px-2 py-0.5 rounded-md border border-white/20">
                  <Calendar className="w-3 h-3 text-[#F4B400]" />
                  {n.date}
                </span>
              </Link>
            ))}
          </div>
        </div>

        {/* WCAG 2.2.2 Pause / Play Toggle + All Notices Link (44×44px Touch Targets) */}
        <div className="shrink-0 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsPaused((prev) => !prev)}
            aria-pressed={isPaused}
            aria-label={isPaused ? 'নোটিশ স্ক্রল চালু করুন' : 'নোটিশ স্ক্রল থামান'}
            title={isPaused ? 'চালু করুন' : 'থামান'}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-black/25 hover:bg-black/45 text-[#F4B400] border border-white/20 transition cursor-pointer"
          >
            {isPaused ? (
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            ) : (
              <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
            )}
          </button>

          <Link
            href="/notices"
            className="inline-flex items-center gap-1 min-h-[44px] text-xs text-[#F4B400] hover:text-amber-200 font-bold transition-all duration-200 bg-black/25 hover:bg-black/45 px-3 sm:px-3.5 py-2 rounded-xl border border-white/20 whitespace-nowrap"
          >
            <span className="hidden sm:inline">সব নোটিশ</span>
            <span className="sm:hidden">সব</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

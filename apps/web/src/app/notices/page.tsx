'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Bell,
  Calendar,
  Eye,
  FileText,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { settingsService, SchoolSettings } from '@/services/settingsService';
import { noticeService, Notice } from '@/services/noticeService';
import { firebaseSyncService } from '@/services/firebaseSyncService';
import {
  PublicNoticeViewItem,
  resolvePublicNotices,
} from '@/lib/publicLandingUtils';
import { toBanglaDigits } from '@/lib/resultPortalUtils';
import { PublicPortalFooter, PublicPortalHeader } from '@/components/public/PublicPortalShell';
import PublicNoticePadModal from '@/components/public/PublicNoticePadModal';

function PublicNoticesPortalContent() {
  const searchParams = useSearchParams();
  const deepLinkId = searchParams?.get('id') || '';
  const highlightId = searchParams?.get('highlight') || '';

  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [liveNotices, setLiveNotices] = useState<Notice[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('সকল');
  const [selectedNotice, setSelectedNotice] = useState<PublicNoticeViewItem | null>(null);
  const [handledDeepLinkId, setHandledDeepLinkId] = useState<string>('');
  const [scrolledHighlightId, setScrolledHighlightId] = useState<string>('');

  useEffect(() => {
    const syncLocal = () => {
      setSettings(settingsService.getSettings());
      setLiveNotices(noticeService.getNotices());
    };
    syncLocal();

    const applyNoticeCloud = (cloud: { settings?: SchoolSettings; notices?: Notice[] }) => {
      if (cloud.settings) {
        settingsService.updateSettings(cloud.settings, { skipCloudSync: true });
        setSettings((prev) => ({ ...(prev || {}), ...cloud.settings } as SchoolSettings));
      }
      if (Array.isArray(cloud.notices)) {
        setLiveNotices(cloud.notices);
      }
    };

    firebaseSyncService
      .fetchPublicSchoolOverviewFromServer()
      .then((serverData) => {
        if (serverData) {
          applyNoticeCloud(serverData);
          return;
        }
        return firebaseSyncService
          .fetchLandingPageCloudData()
          .then((cloud) => applyNoticeCloud(cloud));
      })
      .catch(() => {});

    const unsubCloud = firebaseSyncService.subscribeLandingPageCloud((cloud) => {
      if (cloud.settings) {
        settingsService.updateSettings(cloud.settings, { skipCloudSync: true });
        setSettings((prev) => ({ ...(prev || {}), ...cloud.settings } as SchoolSettings));
      }
      if (Array.isArray(cloud.notices)) {
        setLiveNotices(cloud.notices);
      }
    });

    const unsubSettings = settingsService.subscribe((s) => setSettings(s));
    const unsubNotices = noticeService.subscribe(() => setLiveNotices(noticeService.getNotices()));

    return () => {
      unsubCloud();
      unsubSettings();
      unsubNotices();
    };
  }, []);

  const allNotices = useMemo(() => resolvePublicNotices(liveNotices), [liveNotices]);

  // Auto-open official School Pad modal ONLY when explicit ?id=<noticeId> deep link is present
  useEffect(() => {
    if (!deepLinkId || handledDeepLinkId === deepLinkId || allNotices.length === 0) return;
    const match = allNotices.find((n) => n.id === deepLinkId);
    if (match) {
      setSelectedNotice(match);
      setHandledDeepLinkId(deepLinkId);
    }
  }, [deepLinkId, handledDeepLinkId, allNotices]);

  // Smoothly scroll highlighted notice row into view (normal table view, NO auto-popup)
  useEffect(() => {
    if (!highlightId || scrolledHighlightId === highlightId || allNotices.length === 0) return;
    if (typeof document === 'undefined') return;
    const candidates = Array.from(
      document.querySelectorAll<HTMLElement>('[data-notice-id]')
    ).filter((el) => el.getAttribute('data-notice-id') === highlightId);
    const visibleTarget = candidates.find((el) => el.offsetParent !== null) || candidates[0];
    if (visibleTarget) {
      visibleTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setScrolledHighlightId(highlightId);
    }
  }, [highlightId, scrolledHighlightId, allNotices]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(allNotices.map((n) => n.category).filter(Boolean)));
    return ['সকল', ...unique];
  }, [allNotices]);

  const filteredNotices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allNotices.filter((n) => {
      const catMatch = activeCategory === 'সকল' || n.category === activeCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.description.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q) ||
        n.remarks.toLowerCase().includes(q) ||
        (n.refNo || '').toLowerCase().includes(q)
      );
    });
  }, [allNotices, activeCategory, searchQuery]);

  const schoolName = settings?.schoolName?.trim() || 'বরইতলী উচ্চ বিদ্যালয়';

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans">
      <PublicPortalHeader activePortal="notices" settings={settings} maxWidthClass="max-w-7xl" />

      {/* Pearl-Emerald Executive Portal Hero Banner */}
      <section className="relative overflow-hidden bg-gradient-to-b from-emerald-50/90 via-white to-[#F8FAFC] dark:from-emerald-950/35 dark:via-slate-900 dark:to-slate-950 border-b border-slate-200/80 dark:border-slate-800 py-8 sm:py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-3">
          <div className="inline-flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100/90 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-extrabold">
              <Bell className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
              <span>অফিশিয়াল ডিজিটাল নোটিশ বোর্ড</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-xs font-bold shadow-2xs">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400" />
              <span>মোট {toBanglaDigits(allNotices.length)} টি বিজ্ঞপ্তি</span>
            </span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight">
            প্রাতিষ্ঠানিক <span className="text-[#0B5D3B] dark:text-emerald-400">নোটিশ ও বিজ্ঞপ্তি</span> আর্কাইভ
          </h1>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-2xl mx-auto leading-relaxed">
            সকল নোটিশ হালকা টেক্সট আকারে সংরক্ষিত — যেকোনো নোটিশের <strong>&quot;ভিউ&quot;</strong> বাটনে ক্লিক করলেই প্রতিষ্ঠানের অফিশিয়াল প্যাড ও প্রধান শিক্ষকের স্বাক্ষরসহ তাৎক্ষণিক A4 কপি দেখা ও প্রিন্ট করা যাবে।
          </p>
        </div>
      </section>

      {/* Main Content */}
      <main id="main-content" tabIndex={-1} className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-9 space-y-5">
        {/* Search & Category Filter Bar */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          {/* Category Pills */}
          <div
            role="group"
            aria-label="নোটিশ ক্যাটাগরি ফিল্টার"
            className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0 no-scrollbar"
          >
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={activeCategory === cat}
                onClick={() => setActiveCategory(cat)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer border ${
                  activeCategory === cat
                    ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div className="relative w-full lg:w-80 shrink-0">
            <label htmlFor="public-notices-search" className="sr-only">
              নোটিশ অনুসন্ধান (শিরোনাম, স্মারক বা মন্তব্য)
            </label>
            <Search aria-hidden="true" className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="public-notices-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="শিরোনাম, স্মারক বা মন্তব্য খুঁজুন..."
              className="w-full h-11 pl-10 pr-10 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-900 dark:text-white focus:bg-white dark:focus:bg-slate-900 focus:border-[#0B5D3B] transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="অনুসন্ধান মুছুন"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Desktop & Tablet 5-Column Official Table: ক্রমিক | বিবরণ | তারিখ | ভিউ | মন্তব্য */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm overflow-hidden">
          {filteredNotices.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                <FileText className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                কোনো নোটিশ পাওয়া যায়নি
              </p>
              <p className="text-xs text-slate-500">
                অন্য কোনো কীওয়ার্ড অথবা &quot;সকল&quot; ক্যাটাগরি নির্বাচন করে চেষ্টা করুন।
              </p>
            </div>
          ) : (
            <>
              {/* Desktop 5-Column Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-gradient-to-r from-[#0B5D3B] via-emerald-800 to-[#0B5D3B] text-white text-xs font-extrabold tracking-wide">
                      <th scope="col" className="py-3.5 px-4 text-center w-[74px]">ক্রমিক</th>
                      <th scope="col" className="py-3.5 px-4">বিবরণ</th>
                      <th scope="col" className="py-3.5 px-4 w-[165px] whitespace-nowrap">তারিখ</th>
                      <th scope="col" className="py-3.5 px-4 text-center w-[150px]">ভিউ</th>
                      <th scope="col" className="py-3.5 px-4 w-[220px]">মন্তব্য</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 text-sm">
                    {filteredNotices.map((notice, idx) => {
                      const isHighlighted = Boolean(highlightId && notice.id === highlightId);
                      return (
                      <tr
                        key={notice.id || idx}
                        data-notice-id={notice.id}
                        className={`group transition-colors ${
                          isHighlighted
                            ? 'bg-emerald-50/90 dark:bg-emerald-950/35 ring-1 ring-inset ring-[#0B5D3B]/35'
                            : 'hover:bg-emerald-50/45 dark:hover:bg-emerald-950/20'
                        }`}
                      >
                        {/* ১. ক্রমিক */}
                        <td className="py-4 px-4 text-center align-middle">
                          <span
                            className={`inline-flex items-center justify-center w-9 h-9 rounded-xl font-black text-xs border ${
                              notice.isUrgent
                                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {toBanglaDigits(String(idx + 1).padStart(2, '0'))}
                          </span>
                        </td>

                        {/* ২. বিবরণ */}
                        <td className="py-4 px-4 align-middle">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${
                                  notice.isUrgent
                                    ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                                    : 'bg-emerald-50 text-[#0B5D3B] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                                }`}
                              >
                                {notice.category}
                              </span>
                              {isHighlighted && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-extrabold bg-[#0B5D3B] text-[#F4B400] shadow-2xs">
                                  নির্বাচিত
                                </span>
                              )}
                              {notice.refNo && (
                                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                  স্মারক: {notice.refNo}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedNotice(notice)}
                              className="text-left font-extrabold text-slate-900 dark:text-white group-hover:text-[#0B5D3B] dark:group-hover:text-emerald-400 transition-colors leading-snug cursor-pointer"
                            >
                              {notice.title}
                            </button>
                            <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                              {notice.description}
                            </p>
                          </div>
                        </td>

                        {/* ৩. তারিখ */}
                        <td className="py-4 px-4 align-middle whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                            <Calendar className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
                            <span>{notice.date}</span>
                          </span>
                        </td>

                        {/* ৪. ভিউ (তাৎক্ষণিক স্কুল প্যাড ভিউ) */}
                        <td className="py-4 px-4 text-center align-middle">
                          <button
                            type="button"
                            onClick={() => setSelectedNotice(notice)}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-extrabold shadow-xs hover:shadow transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#F4B400]" />
                            <span>প্যাডে ভিউ</span>
                          </button>
                        </td>

                        {/* ৫. মন্তব্য */}
                        <td className="py-4 px-4 align-middle">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border ${
                              notice.isUrgent
                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <span>{notice.remarks}</span>
                          </span>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards (All 5 Fields Labeled, Zero Overflow) */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                {filteredNotices.map((notice, idx) => {
                  const isHighlighted = Boolean(highlightId && notice.id === highlightId);
                  return (
                  <div
                    key={notice.id || idx}
                    data-notice-id={notice.id}
                    className={`p-4 space-y-3 transition-colors ${
                      isHighlighted
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/35 ring-1 ring-inset ring-[#0B5D3B]/35'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-black">
                          ক্রমিক: {toBanglaDigits(String(idx + 1).padStart(2, '0'))}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {notice.category}
                        </span>
                        {isHighlighted && (
                          <span className="px-2 py-0.5 rounded-md text-[10.5px] font-extrabold bg-[#0B5D3B] text-[#F4B400]">
                            নির্বাচিত
                          </span>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
                        <Calendar className="w-3 h-3 text-[#0B5D3B]" />
                        {notice.date}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h2 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                        {notice.title}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                        {notice.description}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate">
                        মন্তব্য: {notice.remarks}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedNotice(notice)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B5D3B] hover:bg-[#08492e] text-white text-xs font-extrabold shadow-xs shrink-0 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#F4B400]" />
                        <span>প্যাডে ভিউ</span>
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Space-Saving Assurance Strip */}
        <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/70 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200">
          <span className="flex items-center gap-2 font-semibold">
            <Sparkles className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
            <span>
              স্মার্ট জিরো-স্টোরেজ প্যাড ইঞ্জিন: প্রতিটি নোটিশ প্লেইন টেক্সট থেকে তাৎক্ষণিকভাবে অফিশিয়াল স্কুল প্যাড ও প্রধান শিক্ষকের স্বাক্ষরসহ জেনারেট হয়।
            </span>
          </span>
          <Link
            href="/"
            className="font-extrabold text-[#0B5D3B] dark:text-emerald-300 hover:underline shrink-0"
          >
            ← মূল পাতায় ফিরুন
          </Link>
        </div>
      </main>

      <PublicPortalFooter settings={settings} maxWidthClass="max-w-7xl" />

      {/* On-the-Fly Official School Pad Modal */}
      <PublicNoticePadModal
        notice={selectedNotice}
        settings={settings}
        schoolNameFallback={schoolName}
        onClose={() => setSelectedNotice(null)}
      />
    </div>
  );
}

export default function PublicNoticesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-slate-500 text-sm font-bold">
          নোটিশ বোর্ড লোড হচ্ছে...
        </div>
      }
    >
      <PublicNoticesPortalContent />
    </Suspense>
  );
}

'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eye,
} from 'lucide-react';
import { SchoolSettings } from '@/services/settingsService';
import { HeroConfig } from '@/services/landingPageService';
import {
  PublicNoticeViewItem,
  getLatestHeroNotices,
  sanitizePublicImageUrl,
} from '@/lib/publicLandingUtils';
import { toBanglaDigits } from '@/lib/resultPortalUtils';

interface PublicHeroProps {
  settings?: SchoolSettings | null;
  heroConfig?: HeroConfig | null;
  notices?: PublicNoticeViewItem[];
  onSelectNotice?: (notice: PublicNoticeViewItem) => void;
}

interface SlideItem {
  id: string;
  imageUrl: string;
  title: string;
  subtitle: string;
  badge?: string;
}

const CURATED_DEFAULT_SLIDES: SlideItem[] = [
  {
    id: 'slide-1',
    imageUrl: '/school-campus.jpg',
    title: 'বরইতলী উচ্চ বিদ্যালয়',
    subtitle: 'ঐতিহ্যের ৫৫ বছর | জ্ঞান, প্রজ্ঞা ও নৈতিক মূল্যবোধের আদর্শ বিদ্যাপীঠ',
    badge: 'স্থাপিত ১৯৬৯ • ঐতিহ্যের ৫৫+ বছর',
  },
  {
    id: 'slide-2',
    imageUrl: 'https://images.unsplash.com/photo-1562774053-701939374585?auto=format&fit=crop&w=1800&q=80',
    title: 'নান্দনিক ক্যাম্পাস ও আধুনিক বিদ্যাপীঠ',
    subtitle: 'মনোরম ও কোলাহলমুক্ত পরিবেশে শিক্ষার্থীদের সৃজনশীল মেধা ও নেতৃত্বের বিকাশ',
    badge: 'সবুজ ও সুশৃঙ্খল ক্যাম্পাস',
  },
  {
    id: 'slide-3',
    imageUrl: 'https://images.unsplash.com/photo-1580582932707-520aed937b7b?auto=format&fit=crop&w=1800&q=80',
    title: 'শেখ রাসেল ডিজিটাল ল্যাব ও বিজ্ঞানাগার',
    subtitle: 'হাতে-কলমে আধুনিক বিজ্ঞান শিক্ষা ও ডিজিটাল তথ্যপ্রযুক্তির সমন্বিত প্রশিক্ষণ',
    badge: 'বিজ্ঞান ও আইসিটি ল্যাব',
  },
  {
    id: 'slide-4',
    imageUrl: 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=1800&q=80',
    title: 'ক্রীড়া, বিতর্ক ও সুস্থ সাংস্কৃতিক চর্চা',
    subtitle: 'পাঠ্যক্রমের পাশাপাশি শারীরিক ও মানসিক উৎকর্ষ সাধনে সক্রিয় সহশিক্ষা কার্যক্রম',
    badge: 'সহশিক্ষা ও ক্রীড়া উৎকর্ষ',
  },
];

export default function PublicHero({
  settings,
  heroConfig,
  notices,
  onSelectNotice,
}: PublicHeroProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [previousIndex, setPreviousIndex] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const latestThreeNotices = useMemo(() => getLatestHeroNotices(notices, 3), [notices]);

  const slides = useMemo<SlideItem[]>(() => {
    const defaultTitle = heroConfig?.title || settings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়';
    const defaultSubtitle =
      heroConfig?.subtitle || settings?.address || 'গুণগত শিক্ষা ও সুনাগরিক গড়ার আদর্শ বিদ্যাপীঠ';
    const defaultBadge = heroConfig?.badgeText || 'স্থাপিত ১৯৬৯ • ঐতিহ্যের ৫৫+ বছর';

    if (heroConfig?.slides && heroConfig.slides.length > 0) {
      const valid = heroConfig.slides.filter((s) => s && s.imageUrl && s.imageUrl.trim() !== '');
      if (valid.length > 1) {
        return valid.map((s, idx) => ({
          id: s.id || `slide-${idx}`,
          imageUrl: sanitizePublicImageUrl(s.imageUrl, '/school-campus.jpg'),
          title: s.title || defaultTitle,
          subtitle: s.subtitle || defaultSubtitle,
          badge: defaultBadge,
        }));
      }

      if (valid.length === 1) {
        const single = valid[0];
        const safeImg = sanitizePublicImageUrl(single.imageUrl, '/school-campus.jpg');
        if (safeImg !== '/school-campus.jpg') {
          const firstSlide: SlideItem = {
            id: single.id || 'custom-1',
            imageUrl: safeImg,
            title: single.title || defaultTitle,
            subtitle: single.subtitle || defaultSubtitle,
            badge: defaultBadge,
          };
          if (heroConfig.enableSlider === false) return [firstSlide];
          return [firstSlide, ...CURATED_DEFAULT_SLIDES.slice(1)];
        }
      }
    }

    const customPhoto = sanitizePublicImageUrl(heroConfig?.bgImage || settings?.schoolPhoto, '');
    if (customPhoto && customPhoto !== '/school-campus.jpg') {
      const customFirst: SlideItem = {
        id: 'custom-photo-single',
        imageUrl: customPhoto,
        title: defaultTitle,
        subtitle: defaultSubtitle,
        badge: defaultBadge,
      };
      if (heroConfig?.enableSlider === false) return [customFirst];
      return [customFirst, ...CURATED_DEFAULT_SLIDES.slice(1)];
    }

    return CURATED_DEFAULT_SLIDES.map((s, i) => ({
      ...s,
      title: i === 0 ? defaultTitle : s.title,
      subtitle: i === 0 ? defaultSubtitle : s.subtitle,
      badge: i === 0 ? defaultBadge : s.badge,
    }));
  }, [
    heroConfig?.slides,
    heroConfig?.bgImage,
    heroConfig?.title,
    heroConfig?.subtitle,
    heroConfig?.badgeText,
    heroConfig?.enableSlider,
    settings?.schoolPhoto,
    settings?.schoolName,
    settings?.address,
  ]);

  useEffect(() => {
    if (slides.length > 0 && currentIndex >= slides.length) {
      setCurrentIndex(0);
      setPreviousIndex(null);
    }
  }, [slides.length, currentIndex]);

  const goToSlide = (newIndex: number) => {
    if (newIndex === currentIndex || newIndex < 0 || newIndex >= slides.length) return;
    setPreviousIndex(currentIndex);
    setCurrentIndex(newIndex);
  };

  const handlePrev = () => goToSlide(currentIndex === 0 ? slides.length - 1 : currentIndex - 1);
  const handleNext = () => goToSlide((currentIndex + 1) % slides.length);

  useEffect(() => {
    if (slides.length <= 1 || isPaused || heroConfig?.enableSlider === false) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => {
        setPreviousIndex(prev);
        return (prev + 1) % slides.length;
      });
    }, 6000);
    return () => clearInterval(timer);
  }, [slides.length, isPaused, heroConfig?.enableSlider]);

  const activeSlide = slides[currentIndex] || slides[0];
  const rawBadge = activeSlide?.badge || heroConfig?.badgeText || '';
  const cleanBadgeText = toBanglaDigits(
    rawBadge.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\s]+/u, '').trim()
  );
  const effectiveOverlayOpacity = Math.min(
    Math.max((heroConfig?.bgOverlayOpacity ?? 18) / 100, 0.08),
    0.24
  );

  return (
    <section
      id="home"
      aria-label="ক্যাম্পাস হিরো গ্যালারি"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className="group relative w-full min-h-[540px] sm:min-h-[600px] lg:min-h-[650px] overflow-hidden bg-slate-900 select-none flex items-center pt-24 pb-16 sm:pt-28 sm:pb-20"
    >
      {/* Crossfade Photographic Slides with Guaranteed Fallback */}
      {slides.map((slide, index) => {
        const isCurrent = index === currentIndex;
        const isPrevious = index === previousIndex;
        const resolvedImg = failedImages[slide.id] ? '/school-campus.jpg' : slide.imageUrl;

        return (
          <div
            key={`${slide.id}-${index}`}
            aria-hidden={!isCurrent}
            className={`absolute inset-0 transition-opacity duration-[1100ms] ease-out ${
              isCurrent
                ? 'opacity-100 z-10'
                : isPrevious
                ? 'opacity-100 z-[5]'
                : 'opacity-0 z-0 pointer-events-none'
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolvedImg}
              alt={slide.title}
              onError={() => {
                if (!failedImages[slide.id]) {
                  setFailedImages((prev) => ({ ...prev, [slide.id]: true }));
                }
              }}
              className={`w-full h-full object-cover transition-transform duration-[7200ms] ease-out will-change-transform ${
                isCurrent ? 'scale-[1.05]' : 'scale-100'
              }`}
            />
          </div>
        );
      })}

      {/* Subtle Natural Photographic Scrim (No Heavy Card Box or Blurred Center Overlay) */}
      <div
        className="absolute inset-0 z-20 pointer-events-none bg-slate-950 transition-opacity duration-500"
        style={{ opacity: effectiveOverlayOpacity }}
      />
      <div className="absolute inset-0 z-20 pointer-events-none bg-gradient-to-b from-slate-950/35 via-slate-950/15 to-slate-950/60" />

      {/* Main Hero Grid: Left/Center Full-Bleed Typography + Right 3 Individual Glassy Notices */}
      <div className="relative z-30 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-6 items-center">
          {/* Editorial Typography (No Shadow Box) */}
          <div className="lg:col-span-7 xl:col-span-8 text-center lg:text-left text-white">
            <div key={`hero-slide-content-${currentIndex}`} className="space-y-4 sm:space-y-5">
              {cleanBadgeText && (
                <div className="animate-hero-text-1 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-950/45 border border-emerald-300/40 text-amber-200 text-xs sm:text-[13px] font-bold tracking-wide shadow-xs">
                  <Award className="w-3.5 h-3.5 text-[#F4B400] shrink-0" />
                  <span>{cleanBadgeText}</span>
                </div>
              )}

              <h1 className="animate-hero-text-2 text-3xl sm:text-5xl lg:text-[52px] xl:text-[56px] font-black tracking-tight text-white leading-[1.15] [text-shadow:0_3px_20px_rgba(0,0,0,0.68),0_1px_4px_rgba(0,0,0,0.45)]">
                {activeSlide?.title || heroConfig?.title || settings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়'}
              </h1>

              <div className="animate-hero-text-3 flex items-center justify-center lg:justify-start gap-1.5">
                <span className="w-12 h-1 rounded-full bg-[#F4B400] shadow-xs" />
                <span className="w-4 h-1 rounded-full bg-emerald-400 shadow-xs" />
              </div>

              <p className="animate-hero-text-3 text-sm sm:text-base lg:text-lg text-white/95 max-w-2xl mx-auto lg:mx-0 font-semibold leading-relaxed [text-shadow:0_2px_14px_rgba(0,0,0,0.75)]">
                {activeSlide?.subtitle ||
                  heroConfig?.subtitle ||
                  settings?.address ||
                  'গুণগত শিক্ষা ও সুনাগরিক গড়ার আদর্শ বিদ্যাপীঠ'}
              </p>
            </div>
          </div>

          {/* Right Side: Floating Header + 3 Individual Separated Frosted-Glass Notice Cards */}
          {latestThreeNotices.length > 0 && (
            <aside
              aria-label="সর্বশেষ ৩টি নোটিশ"
              className="lg:col-span-5 xl:col-span-4 w-full max-w-md mx-auto lg:ml-auto lg:mr-0 space-y-2.5"
            >
              {/* Floating Minimal Glass Header */}
              <div className="flex items-center justify-between px-1">
                <div className="inline-flex items-center gap-2 text-white [text-shadow:0_2px_10px_rgba(0,0,0,0.75)]">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F4B400] opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-[#F4B400]" />
                  </span>
                  <Bell className="w-4 h-4 text-[#F4B400]" />
                  <span className="text-sm font-black tracking-wide">নোটিশ</span>
                </div>

                <Link
                  href="/notices"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 text-[11px] font-bold text-amber-200 hover:text-white transition"
                >
                  <span>সব নোটিশ</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>

              {/* 3 Individual Separated Glassy Notice Cards */}
              <div className="space-y-2.5">
                {latestThreeNotices.map((notice, idx) => (
                  <button
                    key={notice.id || idx}
                    type="button"
                    onClick={() => onSelectNotice?.(notice)}
                    className="group/ncard w-full text-left flex items-center gap-3 p-3 rounded-2xl bg-slate-950/32 hover:bg-slate-950/50 backdrop-blur-md border border-white/25 hover:border-emerald-300/65 shadow-[0_10px_28px_-12px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-x-1 cursor-pointer"
                  >
                    {/* Left Square Index Box (Matches Sketch Layout) */}
                    <div
                      className={`w-11 h-11 rounded-xl border flex flex-col items-center justify-center shrink-0 transition-colors ${
                        notice.isUrgent
                          ? 'bg-rose-500/25 border-rose-300/45 text-amber-200'
                          : 'bg-emerald-500/25 border-emerald-300/45 text-emerald-100'
                      } group-hover/ncard:bg-[#0B5D3B]/80 group-hover/ncard:border-emerald-300/70`}
                    >
                      <span className="text-[9px] font-bold uppercase opacity-80 leading-none">
                        নং
                      </span>
                      <span className="text-sm font-black leading-tight mt-0.5">
                        {toBanglaDigits(String(idx + 1).padStart(2, '0'))}
                      </span>
                    </div>

                    {/* Notice Text & Date */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-emerald-100/90 mb-0.5">
                        <Calendar className="w-3 h-3 text-[#F4B400] shrink-0" />
                        <span className="truncate">{notice.date}</span>
                        <span className="text-white/40">•</span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold shrink-0 ${
                            notice.isUrgent
                              ? 'bg-rose-500/35 text-rose-100 border border-rose-300/30'
                              : 'bg-white/15 text-amber-200 border border-white/20'
                          }`}
                        >
                          {notice.category}
                        </span>
                      </div>
                      <p className="text-xs sm:text-[13px] font-bold text-white leading-snug line-clamp-2 [text-shadow:0_1px_6px_rgba(0,0,0,0.45)] group-hover/ncard:text-amber-100 transition-colors">
                        {notice.title}
                      </p>
                    </div>

                    {/* Quick Pad View Cue */}
                    <span
                      className="w-7 h-7 rounded-lg bg-white/12 group-hover/ncard:bg-[#F4B400] text-white/85 group-hover/ncard:text-slate-950 border border-white/20 flex items-center justify-center shrink-0 transition-all"
                      title="অফিশিয়াল প্যাডে দেখুন"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* Subtle Full-Width Auto-Slide Progress Bar at Bottom Edge */}
      {slides.length > 1 && !isPaused && heroConfig?.enableSlider !== false && (
        <div className="absolute bottom-0 left-0 right-0 z-30 h-[3px] bg-white/15 overflow-hidden pointer-events-none">
          <div
            key={`hero-timer-${currentIndex}`}
            className="h-full w-full bg-gradient-to-r from-[#F4B400] via-emerald-400 to-teal-300 animate-hero-timer"
          />
        </div>
      )}

      {/* Desktop Slider Navigation Arrows (Ultra-Discreet on Hover) */}
      {slides.length > 1 && (
        <>
          <button
            type="button"
            onClick={handlePrev}
            aria-label="পূর্ববর্তী স্লাইড"
            className="hidden 2xl:flex absolute left-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-slate-950/40 hover:bg-[#0B5D3B] text-white backdrop-blur-md border border-white/20 items-center justify-center transition-all duration-300 opacity-0 group-hover:opacity-100 hover:scale-105 cursor-pointer shadow-xl"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={handleNext}
            aria-label="পরবর্তী স্লাইড"
            className="hidden 2xl:flex absolute right-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-slate-950/40 hover:bg-[#0B5D3B] text-white backdrop-blur-md border border-white/20 items-center justify-center transition-all duration-300 opacity-0 group-hover:opacity-100 hover:scale-105 cursor-pointer shadow-xl"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </>
      )}

      {/* Slide Dots Indicator */}
      {slides.length > 1 && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-950/50 backdrop-blur-md border border-white/20 shadow-lg">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => goToSlide(i)}
              aria-label={`স্লাইড ${i + 1}`}
              className={`transition-all duration-300 cursor-pointer rounded-full ${
                i === currentIndex
                  ? 'w-7 h-2 bg-gradient-to-r from-[#F4B400] to-emerald-400'
                  : 'w-2 h-2 bg-white/45 hover:bg-white/80'
              }`}
            />
          ))}
          <span className="text-[11px] font-mono font-bold text-white/90 ml-1">
            {String(currentIndex + 1).padStart(2, '0')}/{String(slides.length).padStart(2, '0')}
          </span>
        </div>
      )}
    </section>
  );
}

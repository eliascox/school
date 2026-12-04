'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Search,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { SchoolSettings } from '@/services/settingsService';
import { HeroConfig } from '@/services/landingPageService';
import { resolvePublicHref, sanitizePublicImageUrl } from '@/lib/publicLandingUtils';
import { toBanglaDigits } from '@/lib/resultPortalUtils';

interface PublicHeroProps {
  settings?: SchoolSettings | null;
  heroConfig?: HeroConfig | null;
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
}: PublicHeroProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [previousIndex, setPreviousIndex] = useState<number | null>(null);
  const [isHoverOrFocusPaused, setIsHoverOrFocusPaused] = useState(false);
  const [isUserPaused, setIsUserPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPrefersReducedMotion(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  const isPaused = isHoverOrFocusPaused || isUserPaused || prefersReducedMotion;

  const cfgSlides = heroConfig?.slides;
  const cfgBgImage = heroConfig?.bgImage;
  const cfgTitle = heroConfig?.title;
  const cfgSubtitle = heroConfig?.subtitle;
  const cfgBadgeText = heroConfig?.badgeText;
  const cfgEnableSlider = heroConfig?.enableSlider;
  const schoolPhoto = settings?.schoolPhoto;
  const schoolName = settings?.schoolName;
  const schoolAddress = settings?.address;

  const slides = useMemo<SlideItem[]>(() => {
    const defaultTitle = cfgTitle || schoolName || 'বরইতলী উচ্চ বিদ্যালয়';
    const defaultSubtitle =
      cfgSubtitle || schoolAddress || 'গুণগত শিক্ষা ও সুনাগরিক গড়ার আদর্শ বিদ্যাপীঠ';
    const defaultBadge = cfgBadgeText || 'স্থাপিত ১৯৬৯ • ঐতিহ্যের ৫৫+ বছর';

    if (cfgSlides && cfgSlides.length > 0) {
      const valid = cfgSlides.filter((s) => s && s.imageUrl && s.imageUrl.trim() !== '');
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
          if (cfgEnableSlider === false) return [firstSlide];
          return [firstSlide, ...CURATED_DEFAULT_SLIDES.slice(1)];
        }
      }
    }

    const customPhoto = sanitizePublicImageUrl(cfgBgImage || schoolPhoto, '');
    if (customPhoto && customPhoto !== '/school-campus.jpg') {
      const customFirst: SlideItem = {
        id: 'custom-photo-single',
        imageUrl: customPhoto,
        title: defaultTitle,
        subtitle: defaultSubtitle,
        badge: defaultBadge,
      };
      if (cfgEnableSlider === false) return [customFirst];
      return [customFirst, ...CURATED_DEFAULT_SLIDES.slice(1)];
    }

    return CURATED_DEFAULT_SLIDES.map((s, i) => ({
      ...s,
      title: i === 0 ? defaultTitle : s.title,
      subtitle: i === 0 ? defaultSubtitle : s.subtitle,
      badge: i === 0 ? defaultBadge : s.badge,
    }));
  }, [
    cfgSlides,
    cfgBgImage,
    cfgTitle,
    cfgSubtitle,
    cfgBadgeText,
    cfgEnableSlider,
    schoolPhoto,
    schoolName,
    schoolAddress,
  ]);

  const activeSlideIndex =
    slides.length > 0 && currentIndex >= slides.length ? 0 : currentIndex;

  const goToSlide = (newIndex: number) => {
    if (newIndex === activeSlideIndex || newIndex < 0 || newIndex >= slides.length) return;
    setPreviousIndex(activeSlideIndex);
    setCurrentIndex(newIndex);
  };

  const handlePrev = () => goToSlide(activeSlideIndex === 0 ? slides.length - 1 : activeSlideIndex - 1);
  const handleNext = () => goToSlide((activeSlideIndex + 1) % slides.length);

  useEffect(() => {
    if (slides.length <= 1 || isPaused || heroConfig?.enableSlider === false) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => {
        const safePrev = prev >= slides.length ? 0 : prev;
        setPreviousIndex(safePrev);
        return (safePrev + 1) % slides.length;
      });
    }, 6000);
    return () => clearInterval(timer);
  }, [slides.length, isPaused, heroConfig?.enableSlider]);

  const activeSlide = slides[activeSlideIndex] || slides[0];
  const rawBadge = activeSlide?.badge || heroConfig?.badgeText || '';
  const cleanBadgeText = toBanglaDigits(
    rawBadge.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\s]+/u, '').trim()
  );
  const effectiveOverlayOpacity = Math.min(
    Math.max((heroConfig?.bgOverlayOpacity ?? 22) / 100, 0.12),
    0.32
  );
  const eiinDisplay = toBanglaDigits(settings?.eiin?.trim() || '106184');
  const estdDisplay = toBanglaDigits(settings?.estdYear?.trim() || '1969');

  return (
    <section
      id="home"
      aria-label="ক্যাম্পাস হিরো গ্যালারি"
      aria-roledescription="carousel"
      onMouseEnter={() => setIsHoverOrFocusPaused(true)}
      onMouseLeave={() => setIsHoverOrFocusPaused(false)}
      onFocusCapture={() => setIsHoverOrFocusPaused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsHoverOrFocusPaused(false);
        }
      }}
      className="group relative w-full min-h-[580px] sm:min-h-[640px] lg:min-h-[700px] overflow-hidden bg-slate-950 flex items-center pt-28 pb-24 sm:pt-32 sm:pb-28"
    >
      {/* Crossfade Photographic Slides with Guaranteed Fallback */}
      {slides.map((slide, index) => {
        const isCurrent = index === activeSlideIndex;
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
              alt={isCurrent ? slide.title : ''}
              fetchPriority={index === 0 ? 'high' : 'auto'}
              onError={() => {
                if (!failedImages[slide.id]) {
                  setFailedImages((prev) => ({ ...prev, [slide.id]: true }));
                }
              }}
              className={`w-full h-full object-cover transition-transform duration-[7200ms] ease-out will-change-transform ${
                isCurrent && !prefersReducedMotion ? 'scale-[1.05]' : 'scale-100'
              }`}
            />
          </div>
        );
      })}

      {/* Layered Architectural Scrim Ensuring WCAG AAA >= 7:1 Contrast */}
      <div
        className="absolute inset-0 z-20 pointer-events-none bg-slate-950 transition-opacity duration-500"
        style={{ opacity: effectiveOverlayOpacity }}
      />
      <div className="absolute inset-0 z-20 pointer-events-none bg-gradient-to-b from-slate-950/75 via-slate-950/50 to-slate-950/88" />
      <div className="absolute inset-0 z-20 pointer-events-none bg-[radial-gradient(ellipse_at_center,rgba(11,93,59,0.22)_0%,transparent_70%)]" />

      {/* Centered Editorial Typography + Action-Oriented CTA + Institutional Proof */}
      <div className="relative z-30 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full text-center text-white">
        <div key={`hero-slide-content-${currentIndex}`} className="space-y-5 sm:space-y-6">
          {cleanBadgeText && (
            <div className="animate-hero-text-1 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-950/65 backdrop-blur-md border border-emerald-300/40 text-amber-200 text-xs sm:text-[13px] font-bold tracking-wide shadow-sm">
              <Award className="w-3.5 h-3.5 text-[#F4B400] shrink-0" aria-hidden="true" />
              <span>{cleanBadgeText}</span>
            </div>
          )}

          <h1 className="animate-hero-text-2 text-[clamp(2rem,4.8vw,3.85rem)] font-black tracking-tight text-white leading-[1.15] [text-shadow:0_4px_26px_rgba(0,0,0,0.8),0_1px_4px_rgba(0,0,0,0.55)]">
            {activeSlide?.title || heroConfig?.title || settings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়'}
          </h1>

          <div aria-hidden="true" className="animate-hero-text-3 flex items-center justify-center gap-1.5">
            <span className="w-14 h-1 rounded-full bg-[#F4B400] shadow-xs" />
            <span className="w-4 h-1 rounded-full bg-emerald-400 shadow-xs" />
          </div>

          <p className="animate-hero-text-3 text-[clamp(1rem,1.5vw,1.18rem)] text-slate-100 max-w-[60ch] mx-auto font-semibold leading-relaxed [text-shadow:0_2px_14px_rgba(0,0,0,0.82)]">
            {activeSlide?.subtitle ||
              heroConfig?.subtitle ||
              settings?.address ||
              'গুণগত শিক্ষা ও সুনাগরিক গড়ার আদর্শ বিদ্যাপীঠ'}
          </p>

          {/* Single Primary CTA + Subordinate Result Portal Action (48px Touch Targets, CMS-Connected) */}
          <div className="animate-hero-text-3 pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 sm:gap-3.5 max-w-md sm:max-w-none mx-auto">
            {heroConfig?.primaryCta?.visible !== false && (
              <Link
                href={resolvePublicHref(heroConfig?.primaryCta?.href || '/admission', '/')}
                target={heroConfig?.primaryCta?.openNewTab ? '_blank' : undefined}
                rel={heroConfig?.primaryCta?.openNewTab ? 'noopener noreferrer' : undefined}
                className="min-h-[48px] px-6 py-3 rounded-2xl bg-[#F4B400] hover:bg-[#fbbf24] text-slate-950 font-black text-sm sm:text-[15px] shadow-[0_14px_34px_-8px_rgba(244,180,0,0.5)] hover:shadow-[0_18px_40px_-8px_rgba(244,180,0,0.65)] inline-flex items-center justify-center gap-2 transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99]"
              >
                <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{heroConfig?.primaryCta?.text?.trim() || 'অনলাইন ভর্তি আবেদন করুন'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </Link>
            )}

            {heroConfig?.secondaryCta?.visible !== false && (
              <Link
                href={resolvePublicHref(heroConfig?.secondaryCta?.href || '/result', '/')}
                target={heroConfig?.secondaryCta?.openNewTab ? '_blank' : undefined}
                rel={heroConfig?.secondaryCta?.openNewTab ? 'noopener noreferrer' : undefined}
                className="min-h-[48px] px-6 py-3 rounded-2xl bg-white/12 hover:bg-white/20 text-white border border-white/30 backdrop-blur-md font-bold text-sm sm:text-[15px] inline-flex items-center justify-center gap-2 transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99]"
              >
                <Search className="w-4 h-4 text-[#F4B400] shrink-0" aria-hidden="true" />
                <span>{heroConfig?.secondaryCta?.text?.trim() || 'পরীক্ষার ফলাফল দেখুন'}</span>
              </Link>
            )}
          </div>

          {/* Above-the-Fold Institutional Trust Proof Strip */}
          <div className="animate-hero-text-3 pt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11.5px] sm:text-xs font-semibold text-emerald-100/95">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/55 border border-white/15 backdrop-blur-xs">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>EIIN: <strong className="font-mono text-white">{eiinDisplay}</strong></span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/55 border border-white/15 backdrop-blur-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F4B400]" aria-hidden="true" />
              <span>স্থাপিত {estdDisplay} খ্রি.</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/55 border border-white/15 backdrop-blur-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              <span>শিক্ষা বোর্ড অনুমোদিত স্মার্ট ক্যাম্পাস</span>
            </span>
          </div>
        </div>
      </div>

      {/* Subtle Full-Width Auto-Slide Progress Bar at Bottom Edge */}
      {slides.length > 1 && !isPaused && heroConfig?.enableSlider !== false && (
        <div
          aria-hidden="true"
          className="absolute bottom-0 left-0 right-0 z-30 h-[3px] bg-white/15 overflow-hidden pointer-events-none"
        >
          <div
            key={`hero-timer-${activeSlideIndex}`}
            className="h-full w-full bg-gradient-to-r from-[#F4B400] via-emerald-400 to-teal-300 animate-hero-timer"
          />
        </div>
      )}

      {/* Desktop Slider Navigation Arrows (Visible on Hover & Keyboard Focus, 44×44px) */}
      {slides.length > 1 && (
        <>
          <button
            type="button"
            onClick={handlePrev}
            aria-label="পূর্ববর্তী স্লাইড"
            className="hidden lg:flex absolute left-4 top-1/2 -translate-y-1/2 z-30 w-11 h-11 rounded-full bg-slate-950/60 hover:bg-[#0B5D3B] text-white backdrop-blur-md border border-white/25 items-center justify-center transition-all duration-300 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:scale-105 cursor-pointer shadow-xl"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleNext}
            aria-label="পরবর্তী স্লাইড"
            className="hidden lg:flex absolute right-4 top-1/2 -translate-y-1/2 z-30 w-11 h-11 rounded-full bg-slate-950/60 hover:bg-[#0B5D3B] text-white backdrop-blur-md border border-white/25 items-center justify-center transition-all duration-300 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:scale-105 cursor-pointer shadow-xl"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </>
      )}

      {/* Accessible Slide Controls Bar (44×44px WCAG AA Touch Targets) */}
      {slides.length > 1 && (
        <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/25 shadow-lg">
          <button
            type="button"
            onClick={handlePrev}
            aria-label="পূর্ববর্তী স্লাইড"
            className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-white/90 hover:text-[#F4B400] hover:bg-white/10 transition cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="hidden sm:flex items-center">
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => goToSlide(i)}
                aria-label={`স্লাইড ${i + 1}`}
                aria-current={i === activeSlideIndex ? 'true' : undefined}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer rounded-full group/dot"
              >
                <span
                  className={`block transition-all duration-300 rounded-full ${
                    i === activeSlideIndex
                      ? 'w-6 h-2 bg-gradient-to-r from-[#F4B400] to-emerald-400'
                      : 'w-2 h-2 bg-white/55 group-hover/dot:bg-white'
                  }`}
                />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleNext}
            aria-label="পরবর্তী স্লাইড"
            className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-white/90 hover:text-[#F4B400] hover:bg-white/10 transition cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>

          <span className="text-[11px] font-mono font-bold text-white px-1.5" aria-live="off">
            {String(activeSlideIndex + 1).padStart(2, '0')}/{String(slides.length).padStart(2, '0')}
          </span>

          {heroConfig?.enableSlider !== false && (
            <button
              type="button"
              onClick={() => setIsUserPaused((prev) => !prev)}
              aria-pressed={isUserPaused}
              aria-label={isUserPaused ? 'স্লাইডার চালু করুন' : 'স্লাইডার থামান'}
              title={isUserPaused ? 'চালু করুন' : 'থামান'}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#F4B400] hover:bg-white/15 transition cursor-pointer"
            >
              {isUserPaused ? (
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              ) : (
                <Pause className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

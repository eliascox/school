'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
} from 'lucide-react';
import { SchoolSettings } from '@/services/settingsService';
import { HeroConfig } from '@/services/landingPageService';
import { sanitizePublicImageUrl } from '@/lib/publicLandingUtils';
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
    Math.max((heroConfig?.bgOverlayOpacity ?? 18) / 100, 0.08),
    0.24
  );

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
      className="group relative w-full min-h-[540px] sm:min-h-[600px] lg:min-h-[650px] overflow-hidden bg-slate-900 flex items-center pt-24 pb-20 sm:pt-28 sm:pb-24"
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

      {/* Balanced Photographic Scrim Ensuring WCAG AA >= 4.5:1 Contrast */}
      <div
        className="absolute inset-0 z-20 pointer-events-none bg-slate-950 transition-opacity duration-500"
        style={{ opacity: effectiveOverlayOpacity }}
      />
      <div className="absolute inset-0 z-20 pointer-events-none bg-gradient-to-b from-slate-950/50 via-slate-950/35 to-slate-950/70" />

      {/* Centered Editorial Typography (Fluid clamp() Scaling) */}
      <div className="relative z-30 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 w-full text-center text-white">
        <div key={`hero-slide-content-${currentIndex}`} className="space-y-4 sm:space-y-5">
          {cleanBadgeText && (
            <div className="animate-hero-text-1 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-950/60 border border-emerald-300/45 text-amber-200 text-xs sm:text-[13px] font-bold tracking-wide shadow-xs">
              <Award className="w-3.5 h-3.5 text-[#F4B400] shrink-0" aria-hidden="true" />
              <span>{cleanBadgeText}</span>
            </div>
          )}

          <h1 className="animate-hero-text-2 text-[clamp(1.85rem,4.5vw,3.75rem)] font-black tracking-tight text-white leading-[1.16] [text-shadow:0_3px_22px_rgba(0,0,0,0.75),0_1px_4px_rgba(0,0,0,0.5)]">
            {activeSlide?.title || heroConfig?.title || settings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়'}
          </h1>

          <div aria-hidden="true" className="animate-hero-text-3 flex items-center justify-center gap-1.5">
            <span className="w-12 h-1 rounded-full bg-[#F4B400] shadow-xs" />
            <span className="w-4 h-1 rounded-full bg-emerald-400 shadow-xs" />
          </div>

          <p className="animate-hero-text-3 text-[clamp(0.95rem,1.4vw,1.15rem)] text-white max-w-2xl mx-auto font-semibold leading-relaxed [text-shadow:0_2px_14px_rgba(0,0,0,0.8)]">
            {activeSlide?.subtitle ||
              heroConfig?.subtitle ||
              settings?.address ||
              'গুণগত শিক্ষা ও সুনাগরিক গড়ার আদর্শ বিদ্যাপীঠ'}
          </p>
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

      {/* Accessible Slide Controls Bar (Touch-Friendly Prev/Next, Pause/Play & Dots) */}
      {slides.length > 1 && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950/70 backdrop-blur-md border border-white/25 shadow-lg">
          <button
            type="button"
            onClick={handlePrev}
            aria-label="পূর্ববর্তী স্লাইড"
            className="lg:hidden min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-white/90 hover:text-[#F4B400] hover:bg-white/10 transition cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="flex items-center">
            {slides.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => goToSlide(i)}
                aria-label={`স্লাইড ${i + 1}`}
                aria-current={i === activeSlideIndex ? 'true' : undefined}
                className="min-w-[32px] min-h-[36px] flex items-center justify-center cursor-pointer rounded-full group/dot"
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
            className="lg:hidden min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-white/90 hover:text-[#F4B400] hover:bg-white/10 transition cursor-pointer"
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
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#F4B400] hover:bg-white/15 transition cursor-pointer"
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

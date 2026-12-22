'use client';

import React, { useState, useEffect, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { settingsService, SchoolSettings } from '@/services/settingsService';
import { noticeService, Notice } from '@/services/noticeService';
import { teacherAuthService, TeacherAccount } from '@/services/teacherAuthService';
import { studentService, Student } from '@/services/studentService';
import {
  landingPageService,
  LandingPageConfig,
  DEFAULT_LANDING_CONFIG,
  mergeCloudSettingsIntoLandingConfig,
} from '@/services/landingPageService';
import {
  fetchPublicSchoolOverviewClient,
  type PublicSchoolOverviewData,
} from '@/lib/publicSchoolOverviewClient';
import type { AutoSyncedBestStudent } from '@/lib/bestStudentsUtils';
import { resolvePublicNotices } from '@/lib/publicLandingUtils';

// Above-the-fold & immediate viewport components (eager for zero CLS & instant LCP)
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicNoticeTicker from '@/components/public/PublicNoticeTicker';
import PublicHero from '@/components/public/PublicHero';
import PublicStats from '@/components/public/PublicStats';
import PublicServicesSection from '@/components/public/PublicServicesSection';
import PublicFooter from '@/components/public/PublicFooter';
import {
  ScrollRevealSection,
  LandingScrollFeatures,
  RevealVariant,
} from '@/components/public/ScrollRevealSection';

// Below-the-fold sections (code-split to cut initial JS execution & main-thread TBT on mobile)
const PublicHeadmasterMessage = dynamic(() => import('@/components/public/PublicHeadmasterMessage'));
const PublicAbout = dynamic(() => import('@/components/public/PublicAbout'));
const PublicAcademicSection = dynamic(() => import('@/components/public/PublicAcademicSection'));
const PublicTeachersSection = dynamic(() => import('@/components/public/PublicTeachersSection'));
const PublicCommitteeSection = dynamic(() => import('@/components/public/PublicCommitteeSection'));
const PublicBestStudentsSection = dynamic(() => import('@/components/public/PublicBestStudentsSection'));
const PublicFacilitiesSection = dynamic(() => import('@/components/public/PublicFacilitiesSection'));
const PublicGallerySection = dynamic(() => import('@/components/public/PublicGallerySection'));
const PublicBlogSection = dynamic(() => import('@/components/public/PublicBlogSection'));
const PublicContactSection = dynamic(() => import('@/components/public/PublicContactSection'));
const PublicFaqSection = dynamic(() => import('@/components/public/PublicFaqSection'));
const PublicMobileAppSection = dynamic(() => import('@/components/public/PublicMobileAppSection'));

const SECTION_REVEAL_VARIANTS: Record<string, RevealVariant> = {
  stats: 'fade-scale',
  services: 'fade-up',
  headmaster_message: 'fade-up',
  about: 'fade-up',
  academic: 'fade-scale',
  teachers: 'fade-up',
  committee: 'fade-scale',
  achievers: 'fade-up',
  facilities: 'fade-up',
  gallery: 'fade-scale',
  blog: 'fade-up',
  contact: 'fade-up',
  faq: 'fade-up',
  mobile_app: 'fade-scale',
};

const ABOVE_FOLD_SECTIONS = new Set<string>(['stats', 'services']);

export default function PublicSchoolHomePage() {
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [landingConfig, setLandingConfig] = useState<LandingPageConfig>(DEFAULT_LANDING_CONFIG);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [teachers, setTeachers] = useState<TeacherAccount[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [totalStudents, setTotalStudents] = useState<number>(0);
  const [serverBestStudents, setServerBestStudents] = useState<AutoSyncedBestStudent[]>([]);

  useEffect(() => {
    let active = true;

    const loadData = () => {
      const currentSettings = settingsService.getSettings();
      setSettings(currentSettings);

      const currentConfig = mergeCloudSettingsIntoLandingConfig(
        landingPageService.getPublishedConfig(),
        currentSettings
      );
      setLandingConfig(currentConfig);

      const allNotices = noticeService.getNotices();
      setNotices(allNotices);

      const allTeachers = teacherAuthService.getAllTeachers();
      if (allTeachers.length > 0) {
        setTeachers(allTeachers);
      } else if (Array.isArray(currentConfig.academic?.publicTeachers) && currentConfig.academic.publicTeachers.length > 0) {
        setTeachers(
          currentConfig.academic.publicTeachers.map((t, idx) => ({
            id: t.id || `TCH-${101 + idx}`,
            name: t.name,
            designation: t.designation || 'সহকারী শিক্ষক',
            subject: t.subject || 'সাধারণ বিভাগ',
            qualification: t.qualification || '',
            mobile: '',
            email: '',
            ...(t.photo ? { photo: t.photo } : {}),
            ...(t.isClassTeacherOf ? { isClassTeacherOf: t.isClassTeacherOf } : {}),
          }))
        );
      } else {
        setTeachers([]);
      }

      const allStudents = studentService.getAllStudents();
      setStudents(allStudents);
      setTotalStudents(allStudents.length);

      try {
        if (typeof window !== 'undefined') {
          const cachedBest = localStorage.getItem('sms_public_best_students');
          if (cachedBest) {
            const parsed = JSON.parse(cachedBest);
            if (Array.isArray(parsed)) setServerBestStudents(parsed);
          }
        }
      } catch {}
    };

    loadData();

    const applyCloudData = (cloudData: PublicSchoolOverviewData) => {
      if (!active) return;
      let nextSettings: SchoolSettings | null = null;
      if (cloudData.settings) {
        settingsService.updateSettings(cloudData.settings, { skipCloudSync: true });
        nextSettings = settingsService.getSettings();
        setSettings(nextSettings);
      }

      if (cloudData.landingConfig) {
        const normalizedCloud = landingPageService.normalizeConfig(cloudData.landingConfig);
        const mergedConfig = mergeCloudSettingsIntoLandingConfig(
          normalizedCloud,
          nextSettings || settingsService.getSettings()
        );
        setLandingConfig(mergedConfig);
        try {
          if (typeof window !== 'undefined') {
            localStorage.setItem('sms_landing_published', JSON.stringify(normalizedCloud));
          }
        } catch {}
      } else if (nextSettings) {
        setLandingConfig((prev) => mergeCloudSettingsIntoLandingConfig(prev, nextSettings));
      }

      if (Array.isArray(cloudData.notices)) {
        setNotices(cloudData.notices);
        try {
          if (typeof window !== 'undefined') {
            localStorage.setItem('sms_notices', JSON.stringify(cloudData.notices));
          }
        } catch {}
      }

      if (Array.isArray(cloudData.teachers)) {
        if (cloudData.teachers.length > 0 || teacherAuthService.getAllTeachers().length === 0) {
          setTeachers(cloudData.teachers);
        }
      }

      if (typeof cloudData.totalStudents === 'number' && cloudData.totalStudents >= 0) {
        if (cloudData.totalStudents > 0 || studentService.getAllStudents().length === 0) {
          setTotalStudents(cloudData.totalStudents);
        }
      }

      if (Array.isArray(cloudData.bestStudents)) {
        setServerBestStudents(cloudData.bestStudents);
        try {
          if (typeof window !== 'undefined') {
            localStorage.setItem('sms_public_best_students', JSON.stringify(cloudData.bestStudents));
          }
        } catch {}
      }
    };

    let lastFetchedAt = 0;
    const refreshFromServer = () => {
      const now = Date.now();
      if (now - lastFetchedAt < 45_000) return;
      lastFetchedAt = now;
      fetchPublicSchoolOverviewClient(settingsService.getSettings().apiBackendUrl)
        .then((serverData) => {
          if (serverData) applyCloudData(serverData);
        })
        .catch(() => {});
    };

    refreshFromServer();

    const onVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      refreshFromServer();
    };

    const unsubSettings = settingsService.subscribe((s) => {
      setSettings(s);
      setLandingConfig((prev) => mergeCloudSettingsIntoLandingConfig(prev, s));
    });
    const unsubLanding = landingPageService.subscribePublished((cfg) => {
      setLandingConfig(mergeCloudSettingsIntoLandingConfig(cfg, settingsService.getSettings()));
    });
    const unsubNotices = noticeService.subscribe(() => setNotices(noticeService.getNotices()));
    const unsubStudents = studentService.subscribe(() => {
      const allStudents = studentService.getAllStudents();
      setStudents(allStudents);
      setTotalStudents(allStudents.length);
    });
    let unsubLandingCloud: (() => void) | null = null;
    if (typeof window !== 'undefined' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      import('@/services/firebaseSyncService')
        .then(({ firebaseSyncService }) => {
          if (!active) return;
          unsubLandingCloud = firebaseSyncService.subscribeLandingPageCloud((liveData) => {
            if (!active) return;
            applyCloudData(liveData as Parameters<typeof applyCloudData>[0]);
          });
        })
        .catch(() => {});
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', loadData);
      window.addEventListener('focus', onVisibilityOrFocus, { passive: true });
    }

    return () => {
      active = false;
      unsubSettings();
      unsubLanding();
      unsubNotices();
      unsubStudents();
      if (unsubLandingCloud) unsubLandingCloud();
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', loadData);
        window.removeEventListener('focus', onVisibilityOrFocus);
      }
    };
  }, []);

  const resolvedPublicNotices = useMemo(() => resolvePublicNotices(notices), [notices]);
  const resolvedSchoolName =
    settings?.schoolName?.trim() || landingConfig.header.schoolName || 'বরইতলী উচ্চ বিদ্যালয়';

  const renderSection = (secKey: string) => {
    switch (secKey) {
      case 'stats':
        if (landingConfig.stats && landingConfig.stats.enabled === false) return null;
        return (
          <PublicStats
            key="stats"
            totalStudents={totalStudents}
            totalTeachers={teachers.length}
            estdYear={settings?.estdYear || landingConfig.about?.foundingYear}
            statsConfig={landingConfig.stats}
            students={students}
            schoolName={resolvedSchoolName}
            settings={settings}
            schoolCode={landingConfig.footer?.schoolCode}
          />
        );
      case 'services':
        if (landingConfig.services && landingConfig.services.enabled === false) return null;
        return <PublicServicesSection key="services" servicesConfig={landingConfig.services} />;
      case 'headmaster_message':
        return (
          <PublicHeadmasterMessage
            key="headmaster_message"
            settings={settings}
            aboutConfig={landingConfig.about}
          />
        );
      case 'about':
        if (landingConfig.about && landingConfig.about.enabled === false) return null;
        return <PublicAbout key="about" settings={settings} aboutConfig={landingConfig.about} />;
      case 'academic':
        return <PublicAcademicSection key="academic" academicConfig={landingConfig.academic} />;
      case 'teachers':
        return <PublicTeachersSection key="teachers" teachers={teachers} />;
      case 'committee':
        return (
          <PublicCommitteeSection
            key="committee"
            committeeMembers={settings?.committeeMembers}
          />
        );
      case 'achievers':
        return (
          <PublicBestStudentsSection
            key="achievers"
            achieversConfig={landingConfig.achievers}
            students={students}
            serverBestStudents={serverBestStudents}
          />
        );
      case 'facilities':
        return (
          <PublicFacilitiesSection
            key="facilities"
            facilitiesConfig={landingConfig.facilities}
          />
        );
      case 'gallery':
        return <PublicGallerySection key="gallery" galleryConfig={landingConfig.gallery} />;
      case 'blog':
        return <PublicBlogSection key="blog" blogConfig={landingConfig.blog} />;
      case 'contact':
        return (
          <PublicContactSection
            key="contact"
            settings={settings}
            contactConfig={landingConfig.contact}
            footerConfig={landingConfig.footer}
          />
        );
      case 'faq':
        return <PublicFaqSection key="faq" faqConfig={landingConfig.faq} />;
      case 'mobile_app':
        if (landingConfig.mobileApp && landingConfig.mobileApp.enabled === false) return null;
        return (
          <PublicMobileAppSection
            key="mobile_app"
            appConfig={landingConfig.mobileApp}
            settings={settings}
          />
        );
      default:
        return null;
    }
  };

  const activeSections = (landingConfig.sections || [])
    .filter((s) => s.enabled)
    .sort((a, b) => a.order - b.order);

  return (
    <div className="landing-smooth-root min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans selection:bg-[#0B5D3B] selection:text-white relative overflow-x-clip">
      <LandingScrollFeatures />

      <PublicNavbar
        settings={settings}
        headerConfig={landingConfig.header}
        isOverHero={landingConfig.hero.enabled}
      />

      <main id="main-content" tabIndex={-1} className="flex-1">
        {landingConfig.hero.enabled && (
          <PublicHero
            settings={settings}
            heroConfig={landingConfig.hero}
          />
        )}

        {landingConfig.header.showNoticeTicker !== false && resolvedPublicNotices.length > 0 && (
          <PublicNoticeTicker notices={resolvedPublicNotices} />
        )}

        {activeSections.map((sec) => {
          const content = renderSection(sec.key);
          if (!content) return null;
          return (
            <ScrollRevealSection
              key={sec.key}
              sectionKey={sec.key}
              variant={SECTION_REVEAL_VARIANTS[sec.key] || 'fade-up'}
              className={ABOVE_FOLD_SECTIONS.has(sec.key) ? '' : 'cv-auto'}
            >
              {content}
            </ScrollRevealSection>
          );
        })}

        {!activeSections.some((s) => s.key === 'mobile_app') &&
          landingConfig.mobileApp?.enabled !== false && (
            <ScrollRevealSection sectionKey="mobile_app_fallback" variant="fade-scale" className="cv-auto">
              <PublicMobileAppSection
                appConfig={landingConfig.mobileApp}
                settings={settings}
              />
            </ScrollRevealSection>
          )}
      </main>

      <PublicFooter
        settings={settings}
        footerConfig={landingConfig.footer}
        contactConfig={landingConfig.contact}
        lastUpdatedAt={
          landingConfig.lastUpdatedAt || (settings as { updatedAt?: unknown } | null)?.updatedAt
        }
      />
    </div>
  );
}

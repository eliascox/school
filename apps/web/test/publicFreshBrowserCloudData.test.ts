import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const store: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => {
    for (const k of Object.keys(store)) delete store[k];
  },
};
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = {
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };
}

import {
  DEFAULT_LANDING_CONFIG,
  DEFAULT_GALLERY_CONFIG,
  buildPublicTeacherDirectory,
  buildLiveClassStats,
  mergeCloudSettingsIntoLandingConfig,
  stripLegacyDemoDataFromLandingConfig,
} from '../src/services/landingPageService';
import {
  ALLOWED_LANDING_PAGE_KEYS,
  sanitizeLandingConfigForCloudDoc,
  extractPublicDirectoryFromCloudLanding,
} from '../src/services/firebaseSyncService';
import {
  resolvePublicNotices,
  getLatestHeroNotices,
  resolvePublicContactInfo,
} from '../src/lib/publicLandingUtils';

const SRC_DIR = path.resolve(__dirname, '..', 'src');

describe('Fresh-browser public portal live cloud data & zero demo leakage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('never leaks hardcoded demo achievers, blog posts, gallery items, fake leader names, or fake student counts in defaults', () => {
    expect(DEFAULT_LANDING_CONFIG.achievers.students).toEqual([]);
    expect(DEFAULT_LANDING_CONFIG.blog.posts).toEqual([]);
    expect(DEFAULT_GALLERY_CONFIG.items).toEqual([]);
    expect(DEFAULT_LANDING_CONFIG.stats.totalStudentsOverride).toBeUndefined();
    expect(DEFAULT_LANDING_CONFIG.stats.totalTeachersOverride).toBeUndefined();
    expect(DEFAULT_LANDING_CONFIG.stats.classStats.every((c) => c.count === 0)).toBe(true);
    expect(DEFAULT_LANDING_CONFIG.about.headmaster.name).toBe('');
    expect(DEFAULT_LANDING_CONFIG.about.president?.name).toBe('');
    expect(DEFAULT_LANDING_CONFIG.contact.phone1).toBe('');
    expect(DEFAULT_LANDING_CONFIG.footer.phone1).toBe('');
  });

  it('does not inject fake demo notices by default when live cloud notices are empty', () => {
    expect(resolvePublicNotices([])).toEqual([]);
    expect(resolvePublicNotices(null)).toEqual([]);
    expect(getLatestHeroNotices([])).toEqual([]);
    // Explicit opt-in preview mode still works when requested
    expect(resolvePublicNotices([], { allowDemoFallback: true }).length).toBeGreaterThan(0);
  });

  it('does not invent placeholder phone or email in resolvePublicContactInfo when unset', () => {
    const info = resolvePublicContactInfo(
      {
        schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
        address: 'বরইতলী, চকরিয়া, কক্সবাজার',
        phone: '',
        email: '',
        eiin: '106184',
      } as any,
      {
        enabled: true,
        title: 'যোগাযোগ',
        subtitle: '',
        address: '',
        phone1: '',
        phone2: '',
        email1: '',
        email2: '',
        mapEmbedUrl: '',
        officeHours: '',
      },
      null
    );
    expect(info.phone1).toBe('');
    expect(info.email1).toBe('');
  });

  it('builds a strictly PII-free public teacher directory without credentials or private phones', () => {
    const dir = buildPublicTeacherDirectory([
      {
        id: 'TCH-01',
        name: 'জনাব নুরুল আলম',
        designation: 'সিনিয়র শিক্ষক',
        subject: 'গণিত',
        qualification: 'এম.এসসি',
        mobile: '01812000000',
        phone: '01812000000',
        email: 'private@school.edu.bd',
        password: 'plaintext-secret',
        passwordHash: 'pbkdf2$secret-hash',
        isClassTeacherOf: '10th - A',
        photo: '/teacher-1.jpg',
      },
    ]);

    expect(dir).toHaveLength(1);
    expect(dir[0]).toEqual({
      id: 'TCH-01',
      name: 'জনাব নুরুল আলম',
      designation: 'সিনিয়র শিক্ষক',
      subject: 'গণিত',
      qualification: 'এম.এসসি',
      photo: '/teacher-1.jpg',
      isClassTeacherOf: '10th - A',
    });
    expect('password' in (dir[0] as any)).toBe(false);
    expect('passwordHash' in (dir[0] as any)).toBe(false);
    expect('mobile' in (dir[0] as any)).toBe(false);
    expect('email' in (dir[0] as any)).toBe(false);
  });

  it('computes accurate live class-wise student stats and total count', () => {
    const result = buildLiveClassStats([
      { grade: '6th' },
      { grade: '6th' },
      { grade: '7th' },
      { grade: '8th' },
      { grade: '9th' },
      { grade: '10th' },
      { grade: '10th' },
      { grade: '10th' },
    ]);

    expect(result.totalStudents).toBe(8);
    expect(result.classStats.find((c) => c.id === 'stat-6')?.count).toBe(2);
    expect(result.classStats.find((c) => c.id === 'stat-7')?.count).toBe(1);
    expect(result.classStats.find((c) => c.id === 'stat-8')?.count).toBe(1);
    expect(result.classStats.find((c) => c.id === 'stat-9')?.count).toBe(1);
    expect(result.classStats.find((c) => c.id === 'stat-10')?.count).toBe(3);
  });

  it('overlays live cloud SchoolSettings cleanly onto LandingPageConfig for fresh browsers', () => {
    const merged = mergeCloudSettingsIntoLandingConfig(DEFAULT_LANDING_CONFIG, {
      schoolName: 'বরইতলী আদর্শ উচ্চ বিদ্যালয়',
      address: 'বরইতলী, চকরিয়া, কক্সবাজার',
      eiin: '106184',
      estdYear: '1969',
      principalName: 'জনাব আব্দুর রহিম',
      principalTitle: 'প্রধান শিক্ষক',
      phone: '01819-112233',
      email: 'office@baraitolihs.edu.bd',
      onlineAdmissionEnabled: false,
      committeeMembers: [
        {
          id: 'cm-1',
          name: 'জনাব মোস্তফা চৌধুরী',
          role: 'সভাপতি',
          photo: '/president.jpg',
        },
      ],
    } as any);

    expect(merged.header.schoolName).toBe('বরইতলী আদর্শ উচ্চ বিদ্যালয়');
    expect(merged.header.topbarPhone).toBe('01819-112233');
    expect(merged.contact.phone1).toBe('01819-112233');
    expect(merged.contact.email1).toBe('office@baraitolihs.edu.bd');
    expect(merged.about.headmaster.name).toBe('জনাব আব্দুর রহিম');
    expect(merged.about.president?.name).toBe('জনাব মোস্তফা চৌধুরী');
    expect(merged.hero.primaryCta.visible).toBe(false);
  });

  it('sanitizes landing_page/published payload to strict Firestore schema keys and extracts public directory on read', () => {
    const configWithLiveData = {
      ...DEFAULT_LANDING_CONFIG,
      academic: {
        ...DEFAULT_LANDING_CONFIG.academic,
        publicTeachers: buildPublicTeacherDirectory([
          {
            id: 'TCH-09',
            name: 'জনাব সাইফুল ইসলাম',
            designation: 'সহকারী শিক্ষক',
            subject: 'বিজ্ঞান',
            qualification: 'বি.এসসি',
          },
        ]),
      },
      stats: {
        ...DEFAULT_LANDING_CONFIG.stats,
        statsSource: 'live' as const,
        totalStudentsOverride: 42,
        totalTeachersOverride: 1,
      },
      disallowedExtraField: 'should-be-stripped',
    } as any;

    const sanitized = sanitizeLandingConfigForCloudDoc(configWithLiveData);
    for (const key of Object.keys(sanitized)) {
      expect(ALLOWED_LANDING_PAGE_KEYS.has(key)).toBe(true);
    }
    expect(sanitized.disallowedExtraField).toBeUndefined();
    expect(Object.keys(sanitized.academic).length).toBeLessThanOrEqual(20);
    expect(Object.keys(sanitized.stats).length).toBeLessThanOrEqual(20);

    const extracted = extractPublicDirectoryFromCloudLanding(sanitized as any);
    expect(extracted.teachers).toHaveLength(1);
    expect(extracted.teachers?.[0].name).toBe('জনাব সাইফুল ইসলাম');
    expect(extracted.totalStudents).toBe(42);
  });

  it('removes hardcoded fake demo fallbacks from public section components', () => {
    const teachersComp = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicTeachersSection.tsx'),
      'utf8'
    );
    expect(teachersComp).not.toContain('DEFAULT_SAMPLE_TEACHERS');
    expect(teachersComp).not.toContain('জনাব মোখলেসুর রহমান');

    const bestStudentsComp = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicBestStudentsSection.tsx'),
      'utf8'
    );
    expect(bestStudentsComp).not.toContain('defaultBestStudents');
    expect(bestStudentsComp).not.toContain('তানজিলা আক্তার');

    const blogComp = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicBlogSection.tsx'),
      'utf8'
    );
    expect(blogComp).not.toContain('DEFAULT_BLOG_POSTS');

    const galleryComp = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicGallerySection.tsx'),
      'utf8'
    );
    expect(galleryComp).not.toContain('DEFAULT_GALLERY_ITEMS');

    const statsComp = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicStats.tsx'),
      'utf8'
    );
    expect(statsComp).not.toContain('?? 120');
    expect(statsComp).not.toContain('|| 565');
    expect(statsComp).not.toContain('|| 25');

    const headmasterComp = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicHeadmasterMessage.tsx'),
      'utf8'
    );
    expect(headmasterComp).not.toContain('আলহাজ্ব মোস্তফা কামাল');
    expect(headmasterComp).not.toContain('মোহাম্মদ রফিকুল ইসলাম');

    const topBarComp = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicTopBar.tsx'),
      'utf8'
    );
    expect(topBarComp).not.toContain('01819-000000');

    const heroComp = fs.readFileSync(
      path.join(SRC_DIR, 'components', 'public', 'PublicHero.tsx'),
      'utf8'
    );
    expect(heroComp).not.toContain('images.unsplash.com');
    expect(heroComp).not.toContain('স্থাপিত ১৯৬৯');
  });

  it('scrubs legacy Nov-13 Firestore demo leaders, achievers, blogs, fake phones, Unsplash slides, and seed stats while keeping real admin data', () => {
    const pollutedCloudDoc: any = {
      ...DEFAULT_LANDING_CONFIG,
      hero: {
        ...DEFAULT_LANDING_CONFIG.hero,
        badgeText: '🏛️ ঐতিহ্যের ৫৫ বছর | স্থাপিত 1969',
        slides: [
          { id: 's1', title: 'Real', subtitle: 'ঐতিহ্যের ৫৫ বছর | আসল ক্যাম্পাস', imageUrl: '/school-campus.jpg' },
          { id: 's2', title: 'Stock', subtitle: 'Demo', imageUrl: 'https://images.unsplash.com/photo-1562774053-701939374585' },
        ],
      },
      stats: {
        ...DEFAULT_LANDING_CONFIG.stats,
        totalStudentsOverride: 565,
        totalTeachersOverride: 25,
      },
      about: {
        ...DEFAULT_LANDING_CONFIG.about,
        foundingYear: '1969',
        headmaster: {
          name: 'মোহাম্মদ রফিকুল ইসলাম',
          title: 'প্রধান শিক্ষক',
          photo: 'https://images.unsplash.com/photo-1544717305-2782549b5136',
          message: 'msg',
          visible: true,
        },
        president: {
          name: 'আলহাজ্ব মোস্তফা কামাল',
          title: 'সভাপতি',
          photo: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d',
          message: 'msg',
          visible: true,
        },
      },
      achievers: {
        ...DEFAULT_LANDING_CONFIG.achievers,
        students: [
          { id: 'a1', name: 'মারিয়া সুলতানা', class: '১০ম', roll: '০১', year: '২০২৫', photo: '', awardBadge: 'A+', visible: true },
          { id: 'a2', name: 'নাফিজাতুন নোফাত নাজরিয়ান', class: '৯ম', roll: '০১', year: '২০২৬', photo: '', awardBadge: 'মেধাতালিকা ১ম', visible: true },
        ],
      },
      blog: {
        ...DEFAULT_LANDING_CONFIG.blog,
        posts: [
          { id: 'b1', title: 'বার্ষিক ক্রীড়া ও সাংস্কৃতিক প্রতিযোগিতা ২০২৬ সফলভাবে সম্পন্ন', date: '', author: '', summary: '', imageUrl: '', link: '', visible: true },
          { id: 'b2', title: '২০২৬ সালের বার্ষিক পরীক্ষার সময়সূচি প্রকাশিত', date: '', author: '', summary: '', imageUrl: '', link: '', visible: true },
        ],
      },
      contact: {
        ...DEFAULT_LANDING_CONFIG.contact,
        phone1: '+৮৮০১৭১২-৩৪৫৬৭৮',
        email1: 'baraitalihighschool@gmail.com',
      },
      footer: {
        ...DEFAULT_LANDING_CONFIG.footer,
        phone1: '+৮৮০১৭১২-৩৪৫৬৭৮',
        schoolCode: '৩২০১',
        regNo: 'সি-১৯৬৯/চক',
      },
    };

    const cleaned = stripLegacyDemoDataFromLandingConfig(pollutedCloudDoc);
    expect(cleaned.hero.slides).toHaveLength(1);
    expect(cleaned.hero.badgeText).not.toContain('1969');
    expect(cleaned.stats.totalStudentsOverride).toBeUndefined();
    expect(cleaned.stats.totalTeachersOverride).toBeUndefined();
    expect(cleaned.about.foundingYear).toBe('');
    expect(cleaned.about.headmaster.name).toBe('');
    expect(cleaned.about.president?.name).toBe('');
    expect(cleaned.achievers.students.map((s) => s.name)).toEqual(['নাফিজাতুন নোফাত নাজরিয়ান']);
    expect(cleaned.blog.posts.map((p) => p.title)).toEqual(['২০২৬ সালের বার্ষিক পরীক্ষার সময়সূচি প্রকাশিত']);
    expect(cleaned.contact.phone1).toBe('');
    expect(cleaned.contact.email1).toBe('');
    expect(cleaned.footer.schoolCode).toBe('');
    expect(cleaned.footer.regNo).toBe('');
  });
});

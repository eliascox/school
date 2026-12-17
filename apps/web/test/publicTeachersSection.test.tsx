import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import PublicTeachersSection from '@/components/public/PublicTeachersSection';
import { buildPublicTeacherDirectory } from '@/services/landingPageService';
import type { TeacherAccount } from '@/services/teacherAuthService';

describe('PublicTeachersSection & Public Teacher Directory', () => {
  it('filters inactive teachers, resolves photoUrl/subjectSpecialty, and renders animated sequential carousel for 5+ teachers', () => {
    const sampleTeachers: TeacherAccount[] = [
      {
        id: 'TCH-101',
        name: 'Didarul Kabir',
        designation: 'প্রধান শিক্ষক',
        subject: 'সাধারণ',
        subjectSpecialty: 'ইংরেজি',
        qualification: 'এম.এ, বি.এড',
        mobile: '01812000001',
        email: '',
        photoUrl: 'https://example.com/t1.jpg',
        status: 'active',
      },
      {
        id: 'TCH-102',
        name: 'সাবেক শিক্ষক',
        designation: 'সহকারী শিক্ষক',
        subject: 'গণিত',
        qualification: 'বি.এসসি',
        mobile: '01812000002',
        email: '',
        status: 'inactive',
      },
      ...['৩', '৪', '৫', '৬'].map((n, idx) => ({
        id: `TCH-10${idx + 3}`,
        name: `শিক্ষক ${n}`,
        designation: 'সহকারী শিক্ষক',
        subject: 'বাংলা',
        qualification: 'এম.এ',
        mobile: `0181200000${idx + 3}`,
        email: '',
        photo: `https://example.com/t${idx + 3}.jpg`,
        status: 'active',
      })),
      {
        id: 'STF-901',
        name: 'জসিম উদ্দিন (অফিস সহকারী)',
        designation: 'অফিস সহকারী',
        subject: 'সাধারণ',
        qualification: 'এইচ.এস.সি',
        mobile: '',
        email: '',
        status: 'active',
        staffCategory: 'staff',
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(PublicTeachersSection, { teachers: sampleTeachers }),
    );

    // Excludes inactive teachers & non-teaching support staff, shows all 5 active teachers & photoUrl
    expect(html).not.toContain('সাবেক শিক্ষক');
    expect(html).not.toContain('জসিম উদ্দিন (অফিস সহকারী)');
    expect(html).toContain('৫ জন');
    expect(html).toContain('https://example.com/t1.jpg');
    expect(html).toContain('ইংরেজি');
    // Renders continuous 1-by-1 carousel controls & staggered entrance animation
    expect(html).toContain('aria-roledescription="carousel"');
    expect(html).toContain('পূর্ববর্তী শিক্ষক');
    expect(html).toContain('পরবর্তী শিক্ষক');
    expect(html).toContain('animate-teacher-enter');
  });

  it('preserves subjectSpecialty and excludes staffCategory staff in buildPublicTeacherDirectory', () => {
    const built = buildPublicTeacherDirectory([
      {
        id: 'TCH-201',
        name: 'মোঃ করিম',
        designation: 'সহকারী শিক্ষক',
        subject: 'সাধারণ',
        subjectSpecialty: 'পদার্থবিজ্ঞান',
        qualification: 'এম.এসসি',
        photoUrl: 'https://example.com/k.jpg',
        status: 'active',
        staffCategory: 'teacher',
      },
      {
        id: 'STF-202',
        name: 'রফিকুল ইসলাম',
        designation: 'নৈশপ্রহরী',
        subject: 'সাধারণ',
        status: 'active',
        staffCategory: 'staff',
      },
    ]);
    expect(built).toHaveLength(1);
    expect(built[0].subject).toBe('পদার্থবিজ্ঞান');
    expect(built[0].photo).toBe('https://example.com/k.jpg');
  });
});

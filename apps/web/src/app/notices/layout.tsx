import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'অফিশিয়াল নোটিশ বোর্ড ও বিজ্ঞপ্তি',
  description:
    'বরইতলী উচ্চ বিদ্যালয়ের (EIIN: 106184) সর্বশেষ একাডেমিক নোটিশ, পরীক্ষার সময়সূচি, ছুটির বিজ্ঞপ্তি ও জরুরি ঘোষণা।',
  alternates: {
    canonical: '/notices/',
  },
  openGraph: {
    title: 'অফিশিয়াল নোটিশ বোর্ড ও বিজ্ঞপ্তি | বরইতলী উচ্চ বিদ্যালয়',
    description:
      'বরইতলী উচ্চ বিদ্যালয়ের সকল অফিশিয়াল নোটিশ ও বিজ্ঞপ্তি অনলাইনে দেখুন এবং ডাউনলোড করুন।',
    url: 'https://baraitalihs.vercel.app/notices/',
  },
};

export default function NoticesPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'অনলাইন পরীক্ষার ফলাফল ও মার্কশিট',
  description:
    'বরইতলী উচ্চ বিদ্যালয়ের (EIIN: 106184) ৬ষ্ঠ থেকে ১০ম শ্রেণির সকল পরীক্ষার ফলাফল, নম্বরপত্র (Marksheet) ও গ্রেডশিট অনলাইনে দেখুন এবং প্রিন্ট করুন।',
  alternates: {
    canonical: '/result/',
  },
  openGraph: {
    title: 'অনলাইন পরীক্ষার ফলাফল ও মার্কশিট | বরইতলী উচ্চ বিদ্যালয়',
    description:
      'শ্রেণি, বিভাগ ও রোল নম্বর দিয়ে বরইতলী উচ্চ বিদ্যালয়ের অফিশিয়াল মার্কশিট দেখুন ও ডাউনলোড করুন।',
    url: 'https://baraitalihs.vercel.app/result/',
  },
};

export default function ResultPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

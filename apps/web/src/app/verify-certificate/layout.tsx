import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'অনলাইন সনদপত্র ও ফি রসিদ যাচাই',
  description:
    'বরইতলী উচ্চ বিদ্যালয় (EIIN: 106184) কর্তৃক প্রদত্ত এসএসসি প্রশংসাপত্র, চারিত্রিক সনদ, ছাড়পত্র (TC), প্রত্যয়নপত্র ও ফি রসিদ QR কোড বা ভেরিফিকেশন আইডি দিয়ে যাচাই করুন।',
  alternates: {
    canonical: '/verify-certificate/',
  },
  openGraph: {
    title: 'অনলাইন সনদপত্র ও রসিদ যাচাই | বরইতলী উচ্চ বিদ্যালয়',
    description:
      'বরইতলী উচ্চ বিদ্যালয়ের অফিশিয়াল ডিজিটাল সনদপত্র ও রসিদ যাচাইকরণ পোর্টাল।',
    url: 'https://baraitalihs.vercel.app/verify-certificate/',
  },
};

export default function VerifyCertificateLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

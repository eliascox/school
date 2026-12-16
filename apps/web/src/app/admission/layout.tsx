import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'অনলাইন ভর্তি আবেদন ও ট্র্যাকিং',
  description:
    'বরইতলী উচ্চ বিদ্যালয়ে (EIIN: 106184) ৬ষ্ঠ থেকে ১০ম শ্রেণিতে অনলাইনে নতুন ভর্তির আবেদন জমা দিন এবং আবেদন আইডি বা মোবাইল নম্বর দিয়ে আবেদনের অবস্থা ট্র্যাক করুন।',
  alternates: {
    canonical: '/admission/',
  },
  openGraph: {
    title: 'অনলাইন ভর্তি আবেদন ও ট্র্যাকিং | বরইতলী উচ্চ বিদ্যালয়',
    description:
      'বরইতলী উচ্চ বিদ্যালয়ে অনলাইন ভর্তি ফরম পূরণ, রসিদ ডাউনলোড ও আবেদন ট্র্যাকিং পোর্টাল।',
    url: 'https://baraitalihs.vercel.app/admission/',
  },
};

export default function AdmissionPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';

export default function TeacherLoginPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/login?role=teacher');
  }, [router]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 text-slate-700 dark:text-slate-200 font-bold text-xs">
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-800/60 shadow-md"
      >
        <Loader2 className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400 animate-spin" />
        <span>শিক্ষক লগইন প্যানেলে রিডাইরেক্ট হচ্ছে...</span>
      </div>
    </div>
  );
}

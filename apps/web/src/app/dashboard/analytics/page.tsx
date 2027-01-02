'use client';

import React, { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { buildAnalyticsRedirectHref } from '@/lib/analyticsHubUtils';

function DashboardAnalyticsRedirectInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('sms_current_session');
      if (!stored) {
        router.replace('/login');
        return;
      }
      try {
        const sess = JSON.parse(stored);
        if (!sess || !sess.role) {
          router.replace('/login');
          return;
        }
        if (sess.role === 'teacher') {
          router.replace('/dashboard/teacher-portal');
          return;
        }
      } catch {
        router.replace('/login');
        return;
      }
    }

    const legacyTab = searchParams?.get('tab') || searchParams?.get('analytics');
    router.replace(buildAnalyticsRedirectHref(legacyTab));
  }, [router, searchParams]);

  return (
    <div className="min-h-[40vh] flex flex-col items-center justify-center gap-2 p-8 text-center">
      <div className="size-8 rounded-full border-2 border-[#0B5D3B] border-t-transparent animate-spin" />
      <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
        ড্যাশবোর্ডের Analytics Hub-এ স্থানান্তর করা হচ্ছে...
      </p>
    </div>
  );
}

export default function DashboardAnalyticsRedirectPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs font-bold text-slate-500">
          অ্যানালিটিক্স লোড হচ্ছে...
        </div>
      }
    >
      <DashboardAnalyticsRedirectInner />
    </Suspense>
  );
}

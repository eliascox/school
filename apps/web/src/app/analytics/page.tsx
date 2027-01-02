'use client';

import React, { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { buildAnalyticsRedirectHref } from '@/lib/analyticsHubUtils';

function LegacyAnalyticsRedirectInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const legacyTab = searchParams?.get('tab') || searchParams?.get('analytics');
    router.replace(buildAnalyticsRedirectHref(legacyTab));
  }, [router, searchParams]);

  return (
    <div className="min-h-screen flex items-center justify-center p-8 text-xs font-bold text-slate-600 dark:text-slate-300">
      Redirecting to Dashboard Analytics Hub...
    </div>
  );
}

export default function LegacyAnalyticsRedirectPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center p-8 text-xs font-bold text-slate-500">
          Redirecting...
        </div>
      }
    >
      <LegacyAnalyticsRedirectInner />
    </Suspense>
  );
}

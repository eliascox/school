'use client';

import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import Header from '@/components/Header';
import CommandPaletteLauncher from '@/components/CommandPaletteLauncher';
import { NavIcon } from '@/components/NavIcon';
import DashboardRouteLoading from '@/app/dashboard/loading';
import { teacherAuthService, UserSession } from '@/services/teacherAuthService';
import { useFirebaseAuth } from '@/components/auth/FirebaseAuthProvider';
import { shouldPauseDashboardGuardForCloudRestore } from '@/components/auth/firebaseAuthState';
import { languageService, AppLanguage } from '@/services/languageService';
import {
  getDashboardRedirect,
  isAdminLikeRole,
  normalizePath,
  type SessionRole,
} from '@/lib/routeAccess';
import {
  getMobileBottomTabsForRole,
  isNavHrefActive,
} from '@/config/navigationConfig';
import {
  NAV_PENDING_EVENT,
  URL_QUERY_CHANGED_EVENT,
  areSessionsEqual,
  createLiveQueryLookup,
  notifyNavigationPending,
  toCanonicalRouteHref,
  trySameRouteQueryNavigation,
} from '@/lib/urlTabSync';

const SIDEBAR_COLLAPSE_KEY = 'sms_sidebar_collapsed';
const CHUNK_RELOAD_GUARD_KEY = 'sms_chunk_reload_guard_ts';
const CLOUD_RESTORE_ATTEMPTED_KEY = 'sms_cloud_restore_checked';

const LoadingScreen = () => (
  <div className="min-h-screen flex items-center justify-center font-bold text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-950">
    লোড হচ্ছে...
  </div>
);

const HeaderFallback = () => (
  <header className="h-14 lg:h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 flex items-center sticky top-0 z-40 shadow-xs print:hidden">
    <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
  </header>
);

function MobileBottomNav({
  role,
  isSidebarOpen,
  onOpenMenu,
}: {
  role: SessionRole | null | undefined;
  isSidebarOpen: boolean;
  onOpenMenu: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [lang, setLang] = useState<AppLanguage>('bn');
  const [liveSearch, setLiveSearch] = useState<string | null>(null);
  const prefetchedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setLang(languageService.getLanguage());
    return languageService.subscribe((l) => setLang(l));
  }, []);

  useEffect(() => {
    setLiveSearch(null);
  }, [pathname, searchParams]);

  useEffect(() => {
    const syncQuery = () => {
      if (typeof window !== 'undefined') {
        setLiveSearch(window.location.search);
      }
    };
    window.addEventListener(URL_QUERY_CHANGED_EVENT, syncQuery);
    window.addEventListener('popstate', syncQuery);
    return () => {
      window.removeEventListener(URL_QUERY_CHANGED_EVENT, syncQuery);
      window.removeEventListener('popstate', syncQuery);
    };
  }, []);

  const queryLookup = createLiveQueryLookup(searchParams, liveSearch);
  const tabs = getMobileBottomTabsForRole(role);

  const warmPrefetch = (href: string) => {
    const canonical = toCanonicalRouteHref(href);
    if (prefetchedRef.current.has(canonical)) return;
    prefetchedRef.current.add(canonical);
    try {
      router.prefetch(canonical);
    } catch {
      // Ignore prefetch errors safely
    }
  };

  return (
    <nav
      aria-label="Mobile Navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-1.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] flex items-center justify-around shadow-[0_-4px_16px_rgba(15,23,42,0.06)] print:hidden"
    >
      {tabs.map((tab) => {
        const label = lang === 'en' ? tab.label : tab.labelBn;
        if (tab.action === 'openMenu' || !tab.href) {
          return (
            <button
              key={tab.id}
              type="button"
              onClick={onOpenMenu}
              aria-expanded={isSidebarOpen}
              className={`flex flex-col items-center justify-center gap-0.5 min-w-[56px] min-h-[44px] py-1 px-2 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                isSidebarOpen
                  ? 'text-[#0B5D3B] dark:text-emerald-300 bg-emerald-50/90 dark:bg-emerald-500/15'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <NavIcon name={tab.icon} className="w-[18px] h-[18px]" />
              <span className="leading-tight truncate max-w-[74px]">{label}</span>
            </button>
          );
        }

        const canonicalHref = toCanonicalRouteHref(tab.href);
        const active = !isSidebarOpen && isNavHrefActive(tab.href, pathname, queryLookup);
        return (
          <Link
            key={tab.id}
            href={canonicalHref}
            prefetch={false}
            aria-current={active ? 'page' : undefined}
            onMouseEnter={() => warmPrefetch(tab.href!)}
            onTouchStart={() => warmPrefetch(tab.href!)}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              if (trySameRouteQueryNavigation(tab.href!, pathname)) {
                e.preventDefault();
                return;
              }
              if (normalizePath(tab.href!) !== normalizePath(pathname)) {
                notifyNavigationPending(canonicalHref);
              }
            }}
            className={`flex flex-col items-center justify-center gap-0.5 min-w-[56px] min-h-[44px] py-1 px-2 rounded-xl text-[11px] font-bold transition-colors ${
              active
                ? 'text-[#0B5D3B] dark:text-emerald-300 bg-emerald-50/90 dark:bg-emerald-500/15'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <NavIcon name={tab.icon} className="w-[18px] h-[18px]" />
            <span className="leading-tight truncate max-w-[74px]">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const firebaseAuth = useFirebaseAuth();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  // `undefined` = session not read yet (first client render); `null` = logged out.
  const [session, setSession] = useState<UserSession | null | undefined>(undefined);
  const [navPendingHref, setNavPendingHref] = useState<string | null>(null);
  const [cloudAuthReady, setCloudAuthReady] = useState(false);
  const [cloudConnectedEmail, setCloudConnectedEmail] = useState<string | null>(null);
  const [cloudAdminRestoreAttempted, setCloudAdminRestoreAttempted] = useState(false);
  const [cloudRestoringMsg, setCloudRestoringMsg] = useState<string | null>(null);
  const [cloudBannerDismissed, setCloudBannerDismissed] = useState(false);
  const [cloudReconnectFailed, setCloudReconnectFailed] = useState(false);
  const pathname = usePathname() || '';
  const router = useRouter();
  const pendingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore desktop sidebar collapsed preference from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_COLLAPSE_KEY);
      if (saved === 'true') setIsSidebarCollapsed(true);
    } catch {
      // Ignore storage access failures
    }
  }, []);

  // Load session once, auto-resuming a verified Firebase Cloud Admin session if local TTL expired
  useEffect(() => {
    let mounted = true;
    const initSession = async () => {
      let next = teacherAuthService.getSession();
      if (!next) {
        next = await teacherAuthService.tryRestoreVerifiedCloudAdminSession();
      } else {
        teacherAuthService.touchSession();
      }
      if (!mounted) return;
      setSession((prev) => (areSessionsEqual(prev, next) ? prev : next));
    };

    const sync = () => {
      const next = teacherAuthService.getSession();
      setSession((prev) => (areSessionsEqual(prev, next) ? prev : next));
    };

    initSession();
    window.addEventListener('storage', sync);
    return () => {
      mounted = false;
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Clear pending route indicator as soon as pathname settles
  useEffect(() => {
    setNavPendingHref(null);
    if (pendingTimeoutRef.current) {
      clearTimeout(pendingTimeoutRef.current);
      pendingTimeoutRef.current = null;
    }
  }, [pathname]);

  // Instant navigation progress indicator + stalled-route / post-deploy chunk recovery watchdog
  useEffect(() => {
    const canTriggerSafeHardRecovery = (): boolean => {
      try {
        const lastTs = Number(sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || '0');
        if (Date.now() - lastTs < 15000) return false;
        sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
        return true;
      } catch {
        return false;
      }
    };

    const handleNavPending = (e: Event) => {
      const detail = (e as CustomEvent<{ href?: string }>).detail;
      const targetHref = detail?.href;
      if (!targetHref) return;
      setNavPendingHref(targetHref);

      if (pendingTimeoutRef.current) {
        clearTimeout(pendingTimeoutRef.current);
      }
      // Failsafe: if a Next.js client transition truly hangs > 7.5s (e.g., stale Vercel chunk after deploy),
      // recover automatically via clean direct navigation instead of leaving the UI permanently stuck.
      pendingTimeoutRef.current = setTimeout(() => {
        try {
          const targetPath = normalizePath(targetHref);
          const currentPath = normalizePath(window.location.pathname);
          if (targetPath !== currentPath && canTriggerSafeHardRecovery()) {
            window.location.assign(targetHref);
          } else {
            setNavPendingHref(null);
          }
        } catch {
          setNavPendingHref(null);
        }
      }, 7500);
    };

    const handleChunkError = (event: ErrorEvent | PromiseRejectionEvent) => {
      const rawMessage =
        'reason' in event
          ? String(event.reason?.message || event.reason || '')
          : String(event.message || '');
      const isChunkError =
        rawMessage.includes('ChunkLoadError') ||
        rawMessage.includes('Loading chunk') ||
        rawMessage.includes('Failed to fetch dynamically imported module') ||
        rawMessage.includes('Importing a module script failed');
      if (isChunkError && canTriggerSafeHardRecovery()) {
        window.location.reload();
      }
    };

    window.addEventListener(NAV_PENDING_EVENT, handleNavPending);
    window.addEventListener('error', handleChunkError);
    window.addEventListener('unhandledrejection', handleChunkError);
    return () => {
      window.removeEventListener(NAV_PENDING_EVENT, handleNavPending);
      window.removeEventListener('error', handleChunkError);
      window.removeEventListener('unhandledrejection', handleChunkError);
      if (pendingTimeoutRef.current) {
        clearTimeout(pendingTimeoutRef.current);
      }
    };
  }, []);

  // ☁️ Always-On Multi-Device Real-Time Live Sync + Automatic Cross-PC Full Sync
  // 1) Starts real-time Firestore `onSnapshot` listeners across students, notices, settings,
  //    teachers, classes, leaves, marks, attendance & website landing config as soon as
  //    Firebase Cloud Auth is ready — changes on ANY PC/Mobile appear within seconds.
  // 2) Runs a fresh background pull once per browser tab so extended modules (fees, ledgers,
  //    routines, OMR, certificates, library, stipends) are always up-to-date on every PC.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    let unsubAuth: (() => void) | null = null;
    let stopLiveSync: (() => void) | null = null;

    import('@/services/firebaseSyncService')
      .then(({ firebaseSyncService }) => {
        if (!active) return;
        unsubAuth = firebaseSyncService.subscribeCloudSession((user, ready) => {
          if (!active) return;
          if (ready) setCloudAuthReady(true);
          setCloudConnectedEmail(user ? user.email || user.uid : null);

          if (!user) {
            if (stopLiveSync) {
              stopLiveSync();
              stopLiveSync = null;
            }
            return;
          }

          // Attach persistent real-time multi-device listeners
          if (!stopLiveSync) {
            stopLiveSync = firebaseSyncService.startLiveWorkspaceSync();
          }

          if (!navigator.onLine) return;
          let isFreshEmptyBrowser = false;
          try {
            const rawStudents = localStorage.getItem('sms_students');
            const hasLocalStudents = Boolean(rawStudents && rawStudents.length > 4 && rawStudents !== '[]');
            isFreshEmptyBrowser = !hasLocalStudents;
          } catch {
            return;
          }

          // Smart cooldown-gated hydration: skips completely if already synced within 6h on this device
          // (real-time `startLiveWorkspaceSync` keeps all live edits synchronized automatically).
          firebaseSyncService
            .ensureWorkspaceHydratedFromCloud({
              reason: 'dashboard-mount',
              onProgress: (p) => {
                if (active && isFreshEmptyBrowser) {
                  setCloudRestoringMsg(`${p.step} (${p.percent}%)`);
                }
              },
            })
            .then((res) => {
              if (!active) return;
              if (res.success && !res.skipped) {
                try {
                  sessionStorage.setItem(CLOUD_RESTORE_ATTEMPTED_KEY, '1');
                } catch {}
              }
            })
            .catch(() => {})
            .finally(() => {
              if (active) setCloudRestoringMsg(null);
            });
        });
      })
      .catch(() => {
        if (active) setCloudAuthReady(true);
      });

    return () => {
      active = false;
      if (stopLiveSync) stopLiveSync();
      if (unsubAuth) unsubAuth();
    };
  }, []);

  // Sync settled Next.js 16 FirebaseAuthProvider status into DashboardLayout
  useEffect(() => {
    let active = true;
    if (firebaseAuth.ready) {
      setCloudAuthReady(true);
      setCloudConnectedEmail(
        firebaseAuth.identity && firebaseAuth.identity.role !== 'unauthorized'
          ? firebaseAuth.identity.email || firebaseAuth.identity.uid
          : null
      );
      if (
        firebaseAuth.status === 'authenticated' &&
        session === null &&
        !teacherAuthService.isExplicitLogoutActive()
      ) {
        teacherAuthService
          .tryRestoreVerifiedCloudAdminSession()
          .then((restored) => {
            if (!active) return;
            if (restored) {
              setSession((prev) => (areSessionsEqual(prev, restored) ? prev : restored));
            }
          })
          .catch(() => {})
          .finally(() => {
            if (active) setCloudAdminRestoreAttempted(true);
          });
      }
    }
    return () => {
      active = false;
    };
  }, [firebaseAuth.ready, firebaseAuth.status, firebaseAuth.isAdmin, firebaseAuth.identity, session]);


  // ☁️ Silent cloud auto-reconnect: dashboard session আছে কিন্তু Firebase
  // session ছিন্ন হলে password না চেয়ে refresh cookie দিয়ে নিজে থেকে
  // আবার যুক্ত হওয়ার চেষ্টা করে। Banner শুধু সত্যিই ব্যর্থ হলে দেখায়।
  useEffect(() => {
    if (!session || !cloudAuthReady || cloudConnectedEmail) {
      if (cloudConnectedEmail) setCloudReconnectFailed(false);
      return;
    }
    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tryReconnect = async () => {
      attempts += 1;
      const ok = await teacherAuthService.ensureCloudSession().catch(() => false);
      if (!active) return;
      if (ok) {
        setCloudReconnectFailed(false);
        return;
      }
      if (attempts >= 3) {
        setCloudReconnectFailed(true);
        return;
      }
      timer = setTimeout(tryReconnect, attempts * 5000);
    };
    tryReconnect();
    const onOnline = () => {
      attempts = 0;
      setCloudReconnectFailed(false);
      tryReconnect();
    };
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [session, cloudAuthReady, cloudConnectedEmail]);

  // Central route guard — evaluated synchronously on every render/navigation so a
  // forbidden page is never painted, and allowed navigation never flashes a loader.
  const waitingForFirebaseRestore =
    session === null &&
    !teacherAuthService.isExplicitLogoutActive() &&
    shouldPauseDashboardGuardForCloudRestore({
      hasSession: false,
      firebaseStatus: firebaseAuth.status,
      firebaseIsAdmin: firebaseAuth.status === 'authenticated',
      cloudAdminRestoreAttempted,
    });
  const redirectTo =
    session === undefined || waitingForFirebaseRestore
      ? null
      : getDashboardRedirect(session, pathname);

  useEffect(() => {
    if (redirectTo) router.replace(toCanonicalRouteHref(redirectTo));
  }, [redirectTo, router]);

  const toggleSidebar = useCallback(() => setIsSidebarOpen((prev) => !prev), []);
  const closeSidebar = useCallback(() => setIsSidebarOpen(false), []);
  const toggleSidebarCollapse = useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  if (session === undefined || waitingForFirebaseRestore || redirectTo) return <LoadingScreen />;

  const isAdmin = isAdminLikeRole(session?.role);
  const normalizedPath = normalizePath(pathname);
  const isFlushSubHeaderRoute =
    normalizedPath === '/dashboard/students' ||
    normalizedPath === '/dashboard/students/bulk-import' ||
    normalizedPath === '/dashboard/academic/curriculum' ||
    normalizedPath === '/dashboard/academic/classes' ||
    normalizedPath === '/dashboard/academic/session' ||
    normalizedPath === '/dashboard/admission' ||
    normalizedPath === '/dashboard/academic/promotion' ||
    normalizedPath === '/dashboard/routine' ||
    normalizedPath === '/dashboard/teacher' ||
    normalizedPath === '/dashboard/leaves' ||
    normalizedPath === '/dashboard/teacher-portal' ||
    normalizedPath === '/dashboard/exam/omr' ||
    normalizedPath === '/dashboard/exam/rank-result' ||
    normalizedPath === '/dashboard/exam/combined-result' ||
    normalizedPath === '/dashboard/exam/attendance-sheets' ||
    normalizedPath === '/dashboard/exam/seat-plan' ||
    normalizedPath === '/dashboard/academic/marksheet';

  return (
    <div className="flex min-h-screen lg:h-screen lg:overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-200 print:h-auto print:overflow-visible print:bg-white print:p-0 print:m-0 print:block">
      {/* Instant top route transition progress bar */}
      {navPendingHref && (
        <div
          className="fixed top-0 left-0 right-0 z-[70] h-[3px] bg-emerald-600/20 overflow-hidden pointer-events-none print:hidden"
          role="progressbar"
          aria-label="পেজ লোড হচ্ছে"
        >
          <div className="h-full w-2/3 bg-gradient-to-r from-emerald-500 via-sky-500 to-emerald-400 animate-pulse rounded-r-full" />
        </div>
      )}

      {/* Sidebar (sticky full-height desktop sidebar + collapsible rail + mobile drawer) */}
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={closeSidebar}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapse}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-clip lg:h-full lg:overflow-hidden print:block print:w-full">
        <div className="sticky top-0 z-40 print:hidden">
          <Suspense fallback={<HeaderFallback />}>
            <Header onMenuToggle={toggleSidebar} isSidebarOpen={isSidebarOpen} />
          </Suspense>
          {cloudRestoringMsg && (
            <div
              role="status"
              aria-live="polite"
              className="bg-emerald-700 text-white px-4 py-1.5 text-xs font-bold flex items-center justify-center gap-2 shadow-xs"
            >
              <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-300 animate-ping" />
              <span>{cloudRestoringMsg}</span>
            </div>
          )}
          {!cloudRestoringMsg &&
            cloudAuthReady &&
            !cloudConnectedEmail &&
            cloudReconnectFailed &&
            isAdmin &&
            !cloudBannerDismissed &&
            normalizedPath !== '/dashboard/settings' && (
              <div className="bg-amber-50 dark:bg-amber-950/70 border-b border-amber-200 dark:border-amber-900/70 px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-amber-950 dark:text-amber-200">
                  Firebase ক্লাউড সাইন-ইন বিচ্ছিন্ন — অন্য পিসি/মোবাইলে ডেটা সিঙ্ক রাখতে আপনার Firebase Admin ইমেইল দিয়ে সাইন-ইন করুন।
                </p>
                <div className="flex items-center gap-2">
                  <Link
                    href="/dashboard/settings/?tab=data"
                    className="px-3 py-1 rounded-lg bg-[#0B5D3B] hover:bg-[#064e3b] text-white font-black text-[11px] transition"
                  >
                    ক্লাউড সংযুক্ত করুন
                  </Link>
                  <button
                    type="button"
                    onClick={() => setCloudBannerDismissed(true)}
                    className="px-2 py-1 rounded-lg text-amber-800 dark:text-amber-300 hover:bg-amber-200/60 font-bold text-[11px] cursor-pointer"
                    aria-label="বার্তা বন্ধ করুন"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}
        </div>
        <main
          id="main-content"
          tabIndex={-1}
          className={`flex-1 overflow-y-auto dashboard-forms-scope print:p-0 print:m-0 print:overflow-visible print:block print:w-full ${
            isFlushSubHeaderRoute
              ? 'p-0 pb-20 lg:pb-0'
              : 'p-4 pb-20 sm:p-6 sm:pb-20 lg:p-8'
          }`}
        >
          <Suspense fallback={<DashboardRouteLoading />}>{children}</Suspense>
        </main>
      </div>

      <Suspense fallback={null}>
        <MobileBottomNav
          role={session?.role}
          isSidebarOpen={isSidebarOpen}
          onOpenMenu={toggleSidebar}
        />
      </Suspense>
      <CommandPaletteLauncher />
    </div>
  );
}

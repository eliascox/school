import type { Metadata, Viewport } from "next";
import Script from "next/script";
import ClientLicenseGuard from "@/components/ClientLicenseGuard";
import DynamicBrandIconSync from "@/components/DynamicBrandIconSync";
import PrintCoordinator from "@/components/PrintCoordinator";
import { FirebaseAuthProvider } from "@/components/auth/FirebaseAuthProvider";
import { ToastProvider } from "@/components/ui/ToastProvider";
import "./globals.css";

const SITE_URL = "https://baraitalihs.vercel.app";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0B5D3B" },
    { media: "(prefers-color-scheme: dark)", color: "#064E3B" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "বরইতলী উচ্চ বিদ্যালয় | Baraitali High School (EIIN: 106184)",
    template: "%s | বরইতলী উচ্চ বিদ্যালয়",
  },
  description:
    "বরইতলী উচ্চ বিদ্যালয় (Baraitali High School, EIIN: 106184) — ১৯৬৯ সালে প্রতিষ্ঠিত বরইতলী, চকরিয়া, কক্সবাজারের ঐতিহ্যবাহী মাধ্যমিক শিক্ষা প্রতিষ্ঠান। অনলাইন ভর্তি আবেদন, পরীক্ষার ফলাফল ও মার্কশিট, নোটিশ বোর্ড এবং ডিজিটাল সনদ যাচাই পোর্টাল।",
  keywords: [
    "বরইতলী উচ্চ বিদ্যালয়",
    "Baraitali High School",
    "Boroitoli High School",
    "EIIN 106184",
    "১০৬১৮৪",
    "চকরিয়া স্কুল",
    "কক্সবাজার উচ্চ বিদ্যালয়",
    "Chakaria High School",
    "Cox's Bazar School",
    "অনলাইন পরীক্ষার ফলাফল",
    "অনলাইন ভর্তি আবেদন",
  ],
  applicationName: "বরইতলী উচ্চ বিদ্যালয়",
  manifest: "/api/public/manifest",
  alternates: {
    canonical: "/",
  },
  icons: {
    icon: [
      { url: "/api/public/app-icon?size=64", sizes: "64x64", type: "image/png" },
      { url: "/api/public/app-icon?size=192", sizes: "192x192", type: "image/png" },
    ],
    shortcut: ["/api/public/app-icon?size=64"],
    apple: [
      { url: "/api/public/app-icon?size=180", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    type: "website",
    locale: "bn_BD",
    url: `${SITE_URL}/`,
    siteName: "বরইতলী উচ্চ বিদ্যালয় | Baraitali High School",
    title: "বরইতলী উচ্চ বিদ্যালয় | Baraitali High School (EIIN: 106184)",
    description:
      "১৯৬৯ সালে প্রতিষ্ঠিত বরইতলী উচ্চ বিদ্যালয় (চকরিয়া, কক্সবাজার) — অনলাইন ভর্তি, পরীক্ষার ফলাফল, নোটিশ বোর্ড ও ডিজিটাল একাডেমিক পোর্টাল।",
    images: [
      {
        url: "/school-campus.jpg",
        width: 1280,
        height: 838,
        alt: "বরইতলী উচ্চ বিদ্যালয় ক্যাম্পাস",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "বরইতলী উচ্চ বিদ্যালয় | Baraitali High School (EIIN: 106184)",
    description:
      "বরইতলী উচ্চ বিদ্যালয় (চকরিয়া, কক্সবাজার) — অনলাইন ভর্তি আবেদন, পরীক্ষার ফলাফল ও নোটিশ বোর্ড।",
    images: ["/school-campus.jpg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "বরইতলী উচ্চ বিদ্যালয়",
  },
  formatDetection: {
    telephone: false,
    date: false,
    email: false,
    address: false,
  },
};

const SCHOOL_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "HighSchool",
  "@id": `${SITE_URL}/#organization`,
  name: "বরইতলী উচ্চ বিদ্যালয়",
  alternateName: ["Baraitali High School", "Boroitoli High School"],
  identifier: "EIIN: 106184",
  foundingDate: "1969",
  url: `${SITE_URL}/`,
  logo: `${SITE_URL}/logo.png`,
  image: `${SITE_URL}/school-campus.jpg`,
  description:
    "বরইতলী উচ্চ বিদ্যালয় (EIIN: 106184) — ১৯৬৯ সালে প্রতিষ্ঠিত বরইতলী, চকরিয়া, কক্সবাজারের মাধ্যমিক শিক্ষা প্রতিষ্ঠান।",
  address: {
    "@type": "PostalAddress",
    streetAddress: "বরইতলী",
    addressLocality: "চকরিয়া",
    addressRegion: "কক্সবাজার",
    addressCountry: "BD",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="bn"
      dir="ltr"
      suppressHydrationWarning
      className="h-full antialiased"
    >
      <head>
        <link
          rel="preload"
          href="/fonts/noto-sans-bengali-numerals.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- RootLayout applies Hind Siliguri, Noto Sans Bengali (crisp printable Bengali numerals) & Plus Jakarta Sans across all App Router routes without requiring build-time network fetch */}
        <link
          href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Noto+Sans+Bengali:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(SCHOOL_JSON_LD) }}
        />
      </head>
      <body suppressHydrationWarning className="min-h-full flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <a href="#main-content" className="skip-link print:hidden">
          মূল কনটেন্টে যান
        </a>
        <Script
          id="theme-and-pwa-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              try {
                window.addEventListener('beforeinstallprompt', function(e) {
                  e.preventDefault();
                  window.__deferredPwaPrompt = e;
                });
                var theme = localStorage.getItem('sms_theme');
                if (theme === 'dark') {
                  document.documentElement.classList.add('dark');
                  document.documentElement.classList.remove('light');
                  document.documentElement.setAttribute('data-theme', 'dark');
                  document.documentElement.style.colorScheme = 'dark';
                } else {
                  document.documentElement.classList.remove('dark');
                  document.documentElement.classList.add('light');
                  document.documentElement.setAttribute('data-theme', 'light');
                  document.documentElement.style.colorScheme = 'light';
                }
              } catch(e) {}
            `,
          }}
        />
        <FirebaseAuthProvider>
          <ToastProvider>
            <DynamicBrandIconSync />
            <PrintCoordinator />
            <ClientLicenseGuard>
              {children}
            </ClientLicenseGuard>
          </ToastProvider>
        </FirebaseAuthProvider>
        <Script
          id="sw-register"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
                  navigator.serviceWorker.getRegistrations().then(function(registrations) {
                    for (let registration of registrations) {
                      registration.unregister();
                    }
                  });
                } else {
                  window.addEventListener('load', function() {
                    var reloading = false;
                    navigator.serviceWorker.addEventListener('controllerchange', function() {
                      if (reloading) return;
                      reloading = true;
                      window.location.reload();
                    });
                    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(function(reg) {
                      if (reg.waiting) {
                        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                      }
                      reg.addEventListener('updatefound', function() {
                        var installing = reg.installing;
                        if (!installing) return;
                        installing.addEventListener('statechange', function() {
                          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                            installing.postMessage({ type: 'SKIP_WAITING' });
                          }
                        });
                      });
                      document.addEventListener('visibilitychange', function() {
                        if (document.visibilityState === 'visible') {
                          reg.update().catch(function() {});
                        }
                      });
                    }).catch(function() {});
                  });
                }
              }
            `,
          }}
        />
      </body>
    </html>
  );
}

'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  Calendar,
  ExternalLink,
  FileText,
  ArrowRight,
  Link2,
  Globe,
  GraduationCap,
  Laptop,
  MessageSquare,
  AlertCircle,
  Award,
  FileBadge2,
  Smartphone,
  Eye,
} from 'lucide-react';
import { PublicNoticeViewItem } from '@/lib/publicLandingUtils';
import PublicNoticePadModal from '@/components/public/PublicNoticePadModal';
import { settingsService } from '@/services/settingsService';

interface PublicNoticesSectionProps {
  notices: PublicNoticeViewItem[];
  selectedNotice?: PublicNoticeViewItem | null;
  onSelectNotice?: (n: PublicNoticeViewItem | null) => void;
  schoolName?: string;
}

interface ImportantLink {
  id: string;
  title: string;
  shortDesc: string;
  url: string;
  badge?: string;
}

const IMPORTANT_GOV_LINKS: ImportantLink[] = [
  {
    id: 'LNK-1',
    title: 'শিক্ষা মন্ত্রণালয়',
    shortDesc: 'মাধ্যমিক ও উচ্চ শিক্ষা বিভাগ',
    url: 'https://moedu.gov.bd',
    badge: 'মন্ত্রণালয়',
  },
  {
    id: 'LNK-2',
    title: 'বোর্ড পরীক্ষার রেজাল্ট',
    shortDesc: 'অফিশিয়াল পাবলিক পরীক্ষা ফলাফল',
    url: 'http://www.educationboardresults.gov.bd',
    badge: 'রেজাল্ট',
  },
  {
    id: 'LNK-3',
    title: 'ব্যানবেইস (BANBEIS)',
    shortDesc: 'বাংলাদেশ শিক্ষাতথ্য ও পরিসংখ্যান ব্যুরো',
    url: 'https://banbeis.gov.bd',
    badge: 'পরিসংখ্যান',
  },
  {
    id: 'LNK-4',
    title: 'মাউশি (DSHE)',
    shortDesc: 'মাধ্যমিক ও উচ্চশিক্ষা অধিদপ্তর',
    url: 'https://dshe.gov.bd',
    badge: 'অধিদপ্তর',
  },
  {
    id: 'LNK-5',
    title: 'এনসিটিবি (NCTB)',
    shortDesc: 'জাতীয় শিক্ষাক্রম ও পাঠ্যপুস্তক বোর্ড',
    url: 'https://nctb.gov.bd',
    badge: 'পাঠ্যবই',
  },
  {
    id: 'LNK-6',
    title: 'শিক্ষক বাতায়ন',
    shortDesc: 'ডিজিটাল পাঠ পরিকল্পনা ও রিসোর্স',
    url: 'https://teachers.gov.bd',
    badge: 'শিক্ষক',
  },
  {
    id: 'LNK-7',
    title: 'কিশোর বাতায়ন (Konnect)',
    shortDesc: 'শিক্ষার্থীদের জ্ঞান ও প্রতিভা বিকাশ',
    url: 'https://konnect.edu.bd',
    badge: 'শিক্ষার্থী',
  },
  {
    id: 'LNK-8',
    title: 'নায়েম (NAEM)',
    shortDesc: 'জাতীয় শিক্ষা ব্যবস্থাপনা একাডেমি',
    url: 'https://naem.gov.bd',
    badge: 'প্রশিক্ষণ',
  },
];

const OTHER_QUICK_LINKS = [
  { label: 'অনলাইন ভর্তি আবেদন', icon: GraduationCap, href: '/admission' },
  { label: 'পরীক্ষার ফলাফল', icon: Award, href: '/result' },
  { label: 'সনদ ও রসিদ যাচাই', icon: FileBadge2, href: '/verify-certificate' },
  { label: 'মোবাইল অ্যাপ পোর্টাল', icon: Smartphone, href: '/mobile-app' },
  { label: 'অ্যাডমিন / শিক্ষক লগইন', icon: Laptop, href: '/login' },
  { label: 'মতামত ও যোগাযোগ', icon: MessageSquare, href: '#contact' },
];

export default function PublicNoticesSection({
  notices,
  onSelectNotice,
  schoolName = 'বরইতলী উচ্চ বিদ্যালয়',
}: PublicNoticesSectionProps) {
  const [standaloneNoticeModal, setStandaloneNoticeModal] = useState<PublicNoticeViewItem | null>(
    null
  );
  const [activeCategory, setActiveCategory] = useState<string>('সকল');

  const openNoticeInPad = (notice: PublicNoticeViewItem) => {
    if (onSelectNotice) {
      onSelectNotice(notice);
    } else {
      setStandaloneNoticeModal(notice);
    }
  };

  const categories = useMemo(() => {
    const unique = Array.from(new Set(notices.map((n) => n.category).filter(Boolean)));
    return ['সকল', ...unique];
  }, [notices]);

  const filteredNotices = useMemo(() => {
    if (activeCategory === 'সকল') return notices;
    return notices.filter((n) => n.category === activeCategory);
  }, [notices, activeCategory]);

  return (
    <section
      id="notices"
      className="py-12 sm:py-16 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 transition-colors"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto space-y-2.5 mb-8 sm:mb-10">
          <div className="inline-flex items-center gap-2 text-[#0B5D3B] dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-3.5 py-1 rounded-full border border-emerald-200 dark:border-emerald-800 text-xs font-bold">
            <Bell className="w-3.5 h-3.5 text-[#F4B400]" />
            <span>তথ্য ও বিজ্ঞপ্তি কেন্দ্র</span>
          </div>

          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            নোটিশ বোর্ড ও গুরুত্বপূর্ণ লিঙ্ক
          </h2>

          <div className="flex items-center justify-center gap-1.5 pt-0.5">
            <span className="w-14 h-1.5 bg-[#0B5D3B] rounded-full" />
            <span className="w-3.5 h-1.5 bg-[#F4B400] rounded-full" />
          </div>

          <p className="text-slate-600 dark:text-slate-300 text-xs sm:text-sm leading-relaxed pt-1">
            বিদ্যালয়ের সর্বশেষ দাপ্তরিক ঘোষণা, পরীক্ষার বিজ্ঞপ্তি এবং জাতীয় শিক্ষা পোর্টালের জরুরি সংযোগসমূহ।
          </p>
        </div>

        {/* Two Equal-Height Executive Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 items-stretch">
          {/* Column 1: Interactive Notice Board */}
          <div className="bg-[#F8FAFC] dark:bg-slate-800/75 rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-slate-700/80 shadow-sm flex flex-col min-h-[540px] lg:h-[610px]">
            <div className="flex items-center justify-between pb-4 mb-3 border-b border-slate-200 dark:border-slate-700 shrink-0 gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[#0B5D3B] text-white flex items-center justify-center shadow-sm shrink-0">
                  <Bell className="w-5 h-5 text-[#F4B400]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white truncate">
                    ডিজিটাল নোটিশ বোর্ড
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    সর্বশেষ দাপ্তরিক ও শিক্ষামূলক বিজ্ঞপ্তি
                  </p>
                </div>
              </div>

              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-[#0B5D3B] dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>লাইভ</span>
              </span>
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-3 mb-2 no-scrollbar shrink-0">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer border ${
                    activeCategory === cat
                      ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Scrollable Notice Cards */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-3 scrollbar-thin">
              {filteredNotices.map((notice, idx) => (
                <div
                  key={notice.id || idx}
                  className="group bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 hover:border-[#0B5D3B] dark:hover:border-emerald-500 transition-all duration-200 shadow-2xs hover:shadow-md flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <Calendar className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
                        <span>{notice.date}</span>
                      </span>

                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          notice.isUrgent
                            ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                            : 'bg-emerald-50 text-[#0B5D3B] border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                        }`}
                      >
                        {notice.category}
                      </span>
                    </div>

                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 group-hover:text-[#0B5D3B] dark:group-hover:text-emerald-400 transition-colors line-clamp-2 leading-snug">
                      {notice.title}
                    </h4>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-[11px] text-slate-400 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 text-[#F4B400]" />
                      <span>দাপ্তরিক সার্কুলার</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => openNoticeInPad(notice)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:text-[#08492e] dark:text-emerald-400 dark:hover:text-emerald-300 group/btn cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>প্যাডে দেখুন</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover/btn:translate-x-1" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-4 mt-2 border-t border-slate-200 dark:border-slate-700 shrink-0">
              <Link
                href="/notices"
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs sm:text-sm font-bold text-white bg-[#0B5D3B] hover:bg-[#08492e] shadow-sm hover:shadow-md transition-all active:scale-[0.98]"
              >
                <FileText className="w-4 h-4 text-[#F4B400]" />
                <span>সকল নোটিশ পেইজে দেখুন</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          {/* Column 2: Important National Links (Mobile-Wrap Friendly) */}
          <div className="bg-[#F8FAFC] dark:bg-slate-800/75 rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-slate-700/80 shadow-sm flex flex-col min-h-[540px] lg:h-[610px]">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-200 dark:border-slate-700 shrink-0 gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[#0B5D3B] text-white flex items-center justify-center shadow-sm shrink-0">
                  <Globe className="w-5 h-5 text-[#F4B400]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white truncate">
                    গুরুত্বপূর্ণ লিঙ্ক সমূহ
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    সরকারি ও জাতীয় শিক্ষা পোর্টাল সংযোগ
                  </p>
                </div>
              </div>

              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 shrink-0">
                ৮টি পোর্টাল
              </span>
            </div>

            <div className="flex-1 overflow-y-auto pr-1 space-y-2.5 scrollbar-thin">
              {IMPORTANT_GOV_LINKS.map((link) => (
                <a
                  key={link.id}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 hover:border-[#0B5D3B] dark:hover:border-emerald-500 transition-all duration-200 shadow-2xs hover:shadow-md flex items-center justify-between gap-3"
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/80 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 flex items-center justify-center shrink-0 group-hover:bg-[#0B5D3B] group-hover:text-white transition-colors">
                      <Link2 className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 group-hover:text-[#0B5D3B] dark:group-hover:text-emerald-400 transition-colors leading-snug">
                          {link.title}
                        </h4>
                        {link.badge && (
                          <span className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded border border-slate-200 dark:border-slate-700">
                            {link.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                        {link.shortDesc}
                      </p>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold text-[#0B5D3B] dark:text-emerald-400 bg-emerald-50/90 dark:bg-emerald-950/60 group-hover:bg-[#0B5D3B] group-hover:text-white border border-emerald-200 dark:border-emerald-800 transition-all shrink-0">
                    <span className="hidden sm:inline">ভিজিট</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </span>
                </a>
              ))}
            </div>

            <div className="pt-3.5 mt-2 border-t border-slate-200 dark:border-slate-700 text-center shrink-0">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#F4B400] shrink-0" />
                <span>সকল সংযোগ অফিশিয়াল সরকারি শিক্ষা পোর্টালে নতুন ট্যাবে খুলবে</span>
              </p>
            </div>
          </div>
        </div>

        {/* Fixed Quick Links Strip (All Valid Real Routes) */}
        <div className="mt-10 bg-gradient-to-r from-emerald-50/80 via-white to-amber-50/60 dark:from-slate-800/90 dark:via-slate-800 dark:to-slate-800/90 rounded-2xl p-5 border border-slate-200/90 dark:border-slate-700/80 shadow-2xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0B5D3B]" />
              <span className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
                দ্রুত পোর্টাল শর্টকাট:
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              {OTHER_QUICK_LINKS.map((item) => {
                const IconComponent = item.icon;
                const isAnchor = item.href.startsWith('#');
                const cls =
                  'inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700 hover:border-[#0B5D3B] text-slate-700 dark:text-slate-200 hover:text-[#0B5D3B] dark:hover:text-emerald-400 text-xs font-bold shadow-2xs hover:shadow-sm hover:-translate-y-0.5 transition-all group';
                return isAnchor ? (
                  <a key={item.label} href={item.href} className={cls}>
                    <IconComponent className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400 group-hover:text-[#F4B400] transition-colors" />
                    <span>{item.label}</span>
                  </a>
                ) : (
                  <Link key={item.label} href={item.href} className={cls}>
                    <IconComponent className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-emerald-400 group-hover:text-[#F4B400] transition-colors" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Standalone Fallback Official Pad Modal (when used outside homepage root) */}
      {!onSelectNotice && standaloneNoticeModal && (
        <PublicNoticePadModal
          notice={standaloneNoticeModal}
          settings={settingsService.getSettings()}
          schoolNameFallback={schoolName}
          onClose={() => setStandaloneNoticeModal(null)}
        />
      )}
    </section>
  );
}

import React from 'react';
import {
  ShoppingBag,
  Sparkles,
  Rocket,
  Search,
  TrendingUp,
  Palette,
  BookOpen,
  PlayCircle,
  Laptop,
  Smartphone,
  Store,
  ShoppingCart,
  Boxes,
  Coins,
  BadgePercent,
  Briefcase,
  ClipboardCheck,
} from 'lucide-react';
import { KnownRoutePath } from '../../types/commerce';
import {
  getPlatformManagedProjectByRoute,
  isPlatformProjectEnabled,
  type PlatformProjectAvailabilityState,
} from '../../shared/platformProjects';

function EcommerceWebsiteIcon({
  className = '',
  strokeWidth = 2.35,
}: {
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="2.5" y="3" width="19" height="14" rx="2.5" />
      <path d="M2.5 7.5h19" />
      <path d="M8.5 11.5h7l-.6 3.5H9.1l-.6-3.5Z" />
      <path d="M10.5 11.5v-.9a1.5 1.5 0 0 1 3 0v.9" />
      <path d="M8.5 21h7" />
      <path d="M12 17v4" />
    </svg>
  );
}

export interface ShortcutItem {
  id: string;
  index: number;
  titleBn: string;
  displayLabel?: string;
  subtitleEn?: string;
  route: KnownRoutePath;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  accentColor: {
    ringBorder: string;
    gradient: string;
    border: string;
    glow: string;
  };
}

export const HOMEPAGE_SHORTCUTS: readonly ShortcutItem[] = [
  // ROW 1: 1 -> 4
  {
    id: 'all-products',
    index: 1,
    titleBn: 'সকল প্রোডাক্ট',
    subtitleEn: 'All Products',
    route: '/products',
    icon: ShoppingBag,
    accentColor: {
      ringBorder: 'border-emerald-500/85 dark:border-emerald-400/80',
      gradient: 'from-emerald-500 to-teal-600',
      border: 'border-emerald-200 dark:border-emerald-800/60',
      glow: 'group-hover:border-emerald-400',
    },
  },
  {
    id: 'new-products',
    index: 2,
    titleBn: 'নতুন প্রোডাক্ট',
    subtitleEn: 'New Arrivals',
    route: '/new-products',
    icon: Sparkles,
    accentColor: {
      ringBorder: 'border-blue-500/85 dark:border-blue-400/80',
      gradient: 'from-blue-500 to-indigo-600',
      border: 'border-blue-200 dark:border-blue-800/60',
      glow: 'group-hover:border-blue-400',
    },
  },
  {
    id: 'boosting-products',
    index: 3,
    titleBn: 'বুস্টিং প্রোডাক্ট',
    subtitleEn: 'Hot Boost',
    route: '/boosting-products',
    icon: Rocket,
    accentColor: {
      ringBorder: 'border-amber-500/90 dark:border-amber-400/80',
      gradient: 'from-amber-500 to-orange-600',
      border: 'border-amber-200 dark:border-amber-800/60',
      glow: 'group-hover:border-amber-400',
    },
  },
  {
    id: 'search-products',
    index: 4,
    titleBn: 'সার্চ প্রোডাক্ট',
    subtitleEn: 'Search & Match',
    route: '/search-products',
    icon: Search,
    accentColor: {
      ringBorder: 'border-indigo-500/85 dark:border-indigo-400/80',
      gradient: 'from-indigo-500 to-violet-600',
      border: 'border-indigo-200 dark:border-indigo-800/60',
      glow: 'group-hover:border-indigo-400',
    },
  },

  // ROW 2: 5 -> 8
  {
    id: 'top-selling',
    index: 5,
    titleBn: 'টপ সেলিং প্রোডাক্ট',
    subtitleEn: 'Top Selling',
    route: '/top-selling',
    icon: TrendingUp,
    accentColor: {
      ringBorder: 'border-rose-500/85 dark:border-rose-400/80',
      gradient: 'from-rose-500 to-pink-600',
      border: 'border-rose-200 dark:border-rose-800/60',
      glow: 'group-hover:border-rose-400',
    },
  },
  {
    id: 'customizable-pin',
    index: 6,
    titleBn: 'কাস্টমাইজ পিন প্রোডাক্ট',
    subtitleEn: 'Personalized',
    route: '/customizable-products',
    icon: Palette,
    accentColor: {
      ringBorder: 'border-purple-500/85 dark:border-purple-400/80',
      gradient: 'from-purple-500 to-fuchsia-600',
      border: 'border-purple-200 dark:border-purple-800/60',
      glow: 'group-hover:border-purple-400',
    },
  },
  {
    id: 'sales-guide',
    index: 7,
    titleBn: 'সেলস গাইড',
    subtitleEn: 'Sales Guide',
    route: '/sales-guide',
    icon: BookOpen,
    accentColor: {
      ringBorder: 'border-teal-500/85 dark:border-teal-400/80',
      gradient: 'from-teal-500 to-cyan-600',
      border: 'border-teal-200 dark:border-teal-800/60',
      glow: 'group-hover:border-teal-400',
    },
  },
  {
    id: 'learning-videos',
    index: 8,
    titleBn: 'লার্নিং ভিডিও',
    subtitleEn: 'Tutorials',
    route: '/learning-videos',
    icon: PlayCircle,
    accentColor: {
      ringBorder: 'border-red-500/85 dark:border-red-400/80',
      gradient: 'from-red-500 to-rose-600',
      border: 'border-red-200 dark:border-red-800/60',
      glow: 'group-hover:border-red-400',
    },
  },

  // ROW 3: 9 -> 12
  {
    id: 'freelancing',
    index: 9,
    titleBn: 'Digital Product',
    displayLabel: 'Digital Product',
    subtitleEn: 'ডিজিটাল প্রোডাক্ট',
    route: '/services/freelancing',
    icon: Laptop,
    accentColor: {
      ringBorder: 'border-cyan-500/85 dark:border-cyan-400/80',
      gradient: 'from-cyan-500 to-blue-600',
      border: 'border-cyan-200 dark:border-cyan-800/60',
      glow: 'group-hover:border-cyan-400',
    },
  },
  {
    id: 'mobile-recharge',
    index: 10,
    titleBn: 'Mobile Recharge',
    subtitleEn: 'মোবাইল রিচার্জ',
    route: '/services/mobile-recharge',
    icon: Smartphone,
    accentColor: {
      ringBorder: 'border-sky-500/85 dark:border-sky-400/80',
      gradient: 'from-sky-500 to-blue-600',
      border: 'border-sky-200 dark:border-sky-800/60',
      glow: 'group-hover:border-sky-400',
    },
  },
  {
    id: 'stg-regular',
    index: 11,
    titleBn: 'STG Regular',
    subtitleEn: 'রেগুলার বাজার',
    route: '/services/stg-regular',
    icon: Store,
    accentColor: {
      ringBorder: 'border-green-500/85 dark:border-green-400/80',
      gradient: 'from-green-500 to-emerald-600',
      border: 'border-emerald-200 dark:border-emerald-800/60',
      glow: 'group-hover:border-emerald-400',
    },
  },
  {
    id: 'stg-monthly-bazar',
    index: 12,
    titleBn: 'STG মাসের বাজার',
    subtitleEn: 'Monthly Bazar',
    route: '/services/stg-monthly-bazar',
    icon: ShoppingCart,
    accentColor: {
      ringBorder: 'border-lime-600/85 dark:border-lime-400/80',
      gradient: 'from-lime-600 to-emerald-600',
      border: 'border-lime-200 dark:border-lime-800/60',
      glow: 'group-hover:border-lime-400',
    },
  },

  // ROW 4: 13 -> 16
  {
    id: 'stg-wholesale',
    index: 13,
    titleBn: 'STG Wholesale',
    subtitleEn: 'হোলসেল মার্কেট',
    route: '/services/stg-wholesale',
    icon: Boxes,
    accentColor: {
      ringBorder: 'border-orange-500/85 dark:border-orange-400/80',
      gradient: 'from-orange-500 to-red-500',
      border: 'border-orange-200 dark:border-orange-800/60',
      glow: 'group-hover:border-orange-400',
    },
  },
  {
    id: 'ecommerce-website',
    index: 14,
    titleBn: 'E-commerce Website',
    subtitleEn: 'অনলাইন শপ সেটআপ',
    route: '/services/ecommerce-website',
    icon: EcommerceWebsiteIcon,
    accentColor: {
      ringBorder: 'border-violet-500/85 dark:border-violet-400/80',
      gradient: 'from-violet-500 to-purple-600',
      border: 'border-violet-200 dark:border-violet-800/60',
      glow: 'group-hover:border-violet-400',
    },
  },
  {
    id: 'passive-income',
    index: 15,
    titleBn: 'Passive Income',
    subtitleEn: 'প্যাসিভ আর্নিং',
    route: '/services/passive-income',
    icon: Coins,
    accentColor: {
      ringBorder: 'border-amber-500/90 dark:border-yellow-400/80',
      gradient: 'from-amber-500 to-orange-600',
      border: 'border-yellow-200 dark:border-yellow-800/60',
      glow: 'group-hover:border-yellow-400',
    },
  },
  {
    id: 'drive-offer',
    index: 16,
    titleBn: 'Drive Offer',
    subtitleEn: 'ড্রাইভ অফার',
    route: '/services/drive-offer',
    icon: BadgePercent,
    accentColor: {
      ringBorder: 'border-pink-500/85 dark:border-pink-400/80',
      gradient: 'from-pink-500 to-fuchsia-600',
      border: 'border-pink-200 dark:border-pink-800/60',
      glow: 'group-hover:border-pink-400',
    },
  },

  // ROW 5: 17 -> 18 (Last row: exactly 2 items, normal width, remaining 2 empty spaces)
  {
    id: 'job-post',
    index: 17,
    titleBn: 'Job Post',
    subtitleEn: 'জব সার্কুলার',
    route: '/services/job-post',
    icon: Briefcase,
    accentColor: {
      ringBorder: 'border-slate-500/85 dark:border-slate-400/80',
      gradient: 'from-slate-600 to-slate-800',
      border: 'border-slate-200 dark:border-slate-700',
      glow: 'group-hover:border-slate-400',
    },
  },
  {
    id: 'micro-job',
    index: 18,
    titleBn: 'Micro Job',
    subtitleEn: 'মাইক্রো টাস্ক',
    route: '/services/micro-job',
    icon: ClipboardCheck,
    accentColor: {
      ringBorder: 'border-emerald-600/85 dark:border-emerald-400/80',
      gradient: 'from-emerald-600 to-teal-700',
      border: 'border-emerald-200 dark:border-emerald-800/60',
      glow: 'group-hover:border-emerald-400',
    },
  },
] as const;

interface HomepageShortcutsGridProps {
  onNavigate: (route: KnownRoutePath) => void;
  projectAvailability?: PlatformProjectAvailabilityState;
}

export function HomepageShortcutsGrid({
  onNavigate,
  projectAvailability,
}: HomepageShortcutsGridProps) {
  return (
    <section
      aria-label="রিসেলার সার্ভিস ও প্রোডাক্ট অপশনস"
      className="w-full max-w-7xl mx-auto px-3 sm:px-4 py-3 sm:py-5"
    >
      {/* Section Header */}
      <div className="flex items-center justify-between mb-2.5 sm:mb-3.5">
        <div className="flex items-center gap-2">
          <div className="w-2 h-4 sm:h-5 bg-emerald-600 rounded-full" />
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight">
            রিসেলার সার্ভিস হাব ও কুইক এক্সেস
          </h2>
        </div>
        <span className="text-[11px] sm:text-xs text-slate-500 font-medium">
          ১৮টি সার্ভিস অপশন
        </span>
      </div>

      {/* 
        Fixed 4-Column Grid arranged strictly LEFT-TO-RIGHT (dir="ltr" — Horizontal Mirror of previous RTL layout)
        - Exactly 4 equal-width columns on both mobile and desktop
        - Row 1 (Left -> Right): #1, #2, #3, #4
        - Row 2 (Left -> Right): #5, #6, #7, #8
        - Row 3 (Left -> Right): #9, #10, #11, #12
        - Row 4 (Left -> Right): #13, #14, #15, #16
        - Row 5 (Left -> Right): #17 (Col 1), #18 (Col 2), leaving Col 3 and Col 4 empty on the right without stretching
      */}
      <div
        dir="ltr"
        className="grid grid-cols-4 gap-2 sm:gap-3"
      >
        {HOMEPAGE_SHORTCUTS.map((item) => {
          const Icon = item.icon;
          const displayTitle = item.displayLabel || item.titleBn;
          const managedProject = getPlatformManagedProjectByRoute(item.route);
          const isProjectOff =
            Boolean(managedProject) &&
            projectAvailability !== undefined &&
            !isPlatformProjectEnabled(projectAvailability, managedProject!.id);
          const staggerDelay = `${-(((item.index - 1) * 0.43) % 4.2).toFixed(2)}s`;
          const floatDuration = `${(3.8 + (item.index % 3) * 0.35).toFixed(2)}s`;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.route)}
              aria-label={
                isProjectOff
                  ? `${item.index}. ${displayTitle} (Coming Soon)`
                  : `${item.index}. ${displayTitle}`
              }
              className={`group relative flex flex-col items-center justify-center text-center p-2 sm:p-3 rounded-xl sm:rounded-2xl border transition-all duration-150 bg-white dark:bg-slate-900 hover:shadow-md hover:-translate-y-0.5 active:scale-95 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                isProjectOff ? 'opacity-70 border-slate-200 dark:border-slate-700' : `${item.accentColor.border} ${item.accentColor.glow}`
              }`}
            >
              {isProjectOff && (
                <span className="absolute top-1 left-1 right-1 text-center text-[8px] sm:text-[9px] font-bold uppercase tracking-wide text-amber-800 bg-amber-50 border border-amber-200 rounded px-1 py-0.5 truncate">
                  Coming Soon
                </span>
              )}

              {/* Order number badge (hidden visually per UI visibility update, data/code preserved) */}
              <span
                aria-hidden="true"
                className="hidden absolute top-1 right-1.5 sm:top-1.5 sm:right-2 text-[9px] sm:text-[10px] font-mono text-slate-400 group-hover:text-slate-600"
              >
                #{item.index}
              </span>

              {/* Circular Colorful Double-Ring Gradient Icon Badge with Gentle Staggered Floating Animation */}
              <div className={`mb-1.5 sm:mb-2 transition-transform duration-150 group-hover:scale-105 ${isProjectOff ? 'mt-3 grayscale-[40%]' : ''}`}>
                <div
                  className={`animate-shortcut-icon-float w-11 h-11 sm:w-[52px] sm:h-[52px] rounded-full p-[2.5px] border-2 bg-white dark:bg-slate-900 shadow-xs ${item.accentColor.ringBorder}`}
                  style={{
                    animationDelay: staggerDelay,
                    animationDuration: floatDuration,
                  }}
                >
                  <div
                    className={`w-full h-full rounded-full bg-gradient-to-br flex items-center justify-center shadow-inner ${item.accentColor.gradient}`}
                  >
                    <Icon
                      className="w-5 h-5 sm:w-6 sm:h-6 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.22)]"
                      strokeWidth={2.35}
                    />
                  </div>
                </div>
              </div>

              {/* Title & Subtitle (stationary) */}
              <div className="w-full px-0.5 flex flex-col items-center justify-center">
                <span
                  dir="ltr"
                  className="w-full text-[11px] sm:text-xs font-semibold text-slate-800 dark:text-slate-100 line-clamp-2 leading-tight group-hover:text-emerald-700 dark:group-hover:text-emerald-400"
                >
                  {displayTitle}
                </span>
                {item.subtitleEn && (
                  <span
                    dir="ltr"
                    className="hidden sm:block text-[9px] text-slate-400 mt-0.5 truncate max-w-full font-medium"
                  >
                    {isProjectOff ? 'শীঘ্রই আসছে' : item.subtitleEn}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

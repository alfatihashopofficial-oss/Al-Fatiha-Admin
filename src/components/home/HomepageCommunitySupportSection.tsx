import React from 'react';
import { Share2 } from 'lucide-react';
import {
  CommunityOptionId,
  CommunitySupportOptionConfig,
  CommunitySupportSettings,
} from '../../types/commerce';
import {
  getOrderedCommunityOptions,
  sanitizeExternalCommunityUrl,
} from '../../services/communitySupportService';

function TelegramBrandIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M21.93 4.42a1.25 1.25 0 0 0-1.3-.18L2.88 11.45a1.2 1.2 0 0 0 .06 2.25l4.46 1.46 1.72 5.36a1.1 1.1 0 0 0 1.85.44l2.48-2.42 4.62 3.38a1.25 1.25 0 0 0 1.96-.76l2.8-15.27a1.25 1.25 0 0 0-.9-1.47Zm-4.03 3.74-8.1 7.26a.65.65 0 0 0-.2.39l-.31 2.47-1.15-3.57 9.54-6.86a.25.25 0 0 1 .22.31Z" />
    </svg>
  );
}

function FacebookBrandIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M14.2 21.5v-8.4h2.82l.42-3.28H14.2V7.73c0-.95.26-1.6 1.63-1.6h1.74V3.2c-.3-.04-1.33-.13-2.53-.13-2.5 0-4.22 1.53-4.22 4.33v2.42H8v3.28h2.82v8.4h3.38Z" />
    </svg>
  );
}

function WhatsAppBrandIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12.04 2a9.92 9.92 0 0 0-8.57 14.9L2.2 21.6a.6.6 0 0 0 .74.73l4.84-1.26A9.93 9.93 0 1 0 12.04 2Zm5.78 13.97c-.24.68-1.42 1.3-1.97 1.38-.52.08-1.18.11-1.91-.12-.44-.14-1.01-.33-1.74-.64-3.06-1.32-5.06-4.43-5.21-4.63-.15-.2-1.24-1.65-1.24-3.15s.78-2.23 1.06-2.54c.28-.31.61-.39.82-.39h.59c.19 0 .45-.07.7.54.26.62.88 2.16.96 2.31.08.16.13.34.03.55-.11.2-.16.34-.31.52-.15.18-.32.4-.46.54-.15.15-.31.32-.13.63.18.31.8 1.32 1.72 2.14 1.18 1.05 2.18 1.38 2.49 1.53.31.16.49.13.67-.08.18-.2.78-.91.99-1.22.21-.31.42-.26.7-.15.28.1 1.81.85 2.12 1.01.31.15.52.23.59.36.08.13.08.76-.16 1.44Z" />
    </svg>
  );
}

function YouTubeBrandIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M21.58 7.19a2.75 2.75 0 0 0-1.94-1.94C17.93 4.75 12 4.75 12 4.75s-5.93 0-7.64.5a2.75 2.75 0 0 0-1.94 1.94C2 8.9 2 12 2 12s0 3.1.42 4.81a2.75 2.75 0 0 0 1.94 1.94c1.71.5 7.64.5 7.64.5s5.93 0 7.64-.5a2.75 2.75 0 0 0 1.94-1.94C22 15.1 22 12 22 12s0-3.1-.42-4.81ZM10 15.1V8.9l5.2 3.1-5.2 3.1Z" />
    </svg>
  );
}

type CommunitySocialOptionId = 'telegram' | 'facebook' | 'whatsapp' | 'youtube';

const COMMUNITY_SOCIAL_OPTION_IDS: readonly CommunitySocialOptionId[] = [
  'telegram',
  'facebook',
  'whatsapp',
  'youtube',
];

const COMMUNITY_SOCIAL_BRAND_STYLES: Record<
  CommunitySocialOptionId,
  {
    circleBg: string;
    ringHover: string;
    renderIcon: () => React.ReactNode;
  }
> = {
  telegram: {
    circleBg: 'bg-[#229ED9] shadow-[#229ED9]/30',
    ringHover: 'group-hover:ring-[#229ED9]/25',
    renderIcon: () => <TelegramBrandIcon className="w-6 h-6 sm:w-8 sm:h-8 text-white" />,
  },
  facebook: {
    circleBg: 'bg-[#1877F2] shadow-[#1877F2]/30',
    ringHover: 'group-hover:ring-[#1877F2]/25',
    renderIcon: () => <FacebookBrandIcon className="w-6 h-6 sm:w-8 sm:h-8 text-white" />,
  },
  whatsapp: {
    circleBg: 'bg-[#25D366] shadow-[#25D366]/30',
    ringHover: 'group-hover:ring-[#25D366]/25',
    renderIcon: () => <WhatsAppBrandIcon className="w-6 h-6 sm:w-8 sm:h-8 text-white" />,
  },
  youtube: {
    circleBg: 'bg-[#FF0000] shadow-red-500/30',
    ringHover: 'group-hover:ring-red-500/25',
    renderIcon: () => <YouTubeBrandIcon className="w-6 h-6 sm:w-8 sm:h-8 text-white" />,
  },
};

function isCommunitySocialOptionId(id: CommunityOptionId): id is CommunitySocialOptionId {
  return (COMMUNITY_SOCIAL_OPTION_IDS as readonly string[]).includes(id);
}

const GRID_COLS_CLASS_MAP: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
};

export interface HomepageCommunitySupportSectionProps {
  settings: CommunitySupportSettings;
  fallbackYouTubeUrl?: string;
  onShowToast?: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const HomepageCommunitySupportSection: React.FC<
  HomepageCommunitySupportSectionProps
> = ({ settings, fallbackYouTubeUrl, onShowToast }) => {
  const orderedSocialItems = getOrderedCommunityOptions(settings, false).filter(
    (item): item is CommunitySupportOptionConfig & { id: CommunitySocialOptionId } =>
      isCommunitySocialOptionId(item.id)
  );

  if (orderedSocialItems.length === 0) {
    return null;
  }

  const gridColsClass = GRID_COLS_CLASS_MAP[orderedSocialItems.length] || 'grid-cols-4';

  const renderSocialOption = (
    item: CommunitySupportOptionConfig & { id: CommunitySocialOptionId },
    idx: number
  ) => {
    const styleMeta = COMMUNITY_SOCIAL_BRAND_STYLES[item.id];
    const staggerDelay = `${-(idx * 0.65).toFixed(2)}s`;

    const rawCandidateUrl =
      item.url.trim() || (item.id === 'youtube' ? String(fallbackYouTubeUrl || '').trim() : '');
    const urlCheck = sanitizeExternalCommunityUrl(rawCandidateUrl, item.id);
    const hasValidUrl = Boolean(urlCheck.valid && urlCheck.normalized);

    const iconAndLabel = (
      <>
        <div
          className="animate-community-bob"
          style={{ animationDelay: staggerDelay }}
        >
          <div
            className={`w-12 h-12 sm:w-16 sm:h-16 rounded-full shadow-md flex items-center justify-center ring-4 ring-transparent transition-all duration-200 group-hover:-translate-y-1 group-active:scale-95 ${styleMeta.circleBg} ${styleMeta.ringHover}`}
          >
            {styleMeta.renderIcon()}
          </div>
        </div>
        <span className="mt-2 sm:mt-2.5 text-[11px] sm:text-[13px] font-bold text-slate-800 dark:text-slate-100 leading-tight sm:leading-snug text-center break-words group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
          {item.labelBn}
        </span>
      </>
    );

    return (
      <div
        key={item.id}
        className="min-w-0 flex flex-col items-center text-center"
      >
        {hasValidUrl ? (
          <a
            href={urlCheck.normalized}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${item.labelBn} (${item.labelEn})`}
            className="group w-full flex flex-col items-center focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-2xl py-1 px-0.5 sm:p-1.5"
          >
            {iconAndLabel}
          </a>
        ) : (
          <button
            type="button"
            onClick={() =>
              onShowToast?.(
                'info',
                `${item.labelBn}-এর লিংক এখনো অ্যাডমিন প্যানেল থেকে যুক্ত করা হয়নি।`
              )
            }
            aria-label={`${item.labelBn} (${item.labelEn})`}
            className="group w-full flex flex-col items-center focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-2xl py-1 px-0.5 sm:p-1.5 opacity-90"
          >
            {iconAndLabel}
          </button>
        )}
      </div>
    );
  };

  return (
    <section
      aria-label="আমাদের কমিউনিটিতে যুক্ত হোন"
      className="w-full max-w-7xl mx-auto px-3 sm:px-4 pt-1 sm:pt-2"
    >
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 shadow-xs px-4 py-4 sm:px-6 sm:py-5">
        {/* Card Header */}
        <div className="flex items-start justify-between gap-3 mb-4 sm:mb-5">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
              আমাদের কমিউনিটিতে যুক্ত হোন
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              আপডেট, সহযোগিতা ও জরুরি সাপোর্ট পেতে আমাদের সঙ্গে যুক্ত থাকুন
            </p>
          </div>
          <span
            aria-hidden="true"
            className="w-9 h-9 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center shrink-0"
          >
            <Share2 className="w-4 h-4" />
          </span>
        </div>

        {/* Equal-width responsive single-row grid for all 4 social platforms on mobile & desktop */}
        <div className={`grid ${gridColsClass} items-start gap-1.5 sm:gap-4`}>
          {orderedSocialItems.map((item, idx) => renderSocialOption(item, idx))}
        </div>
      </div>
    </section>
  );
};

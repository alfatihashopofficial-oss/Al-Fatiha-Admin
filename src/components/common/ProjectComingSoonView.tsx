import React, { useEffect, useState } from 'react';
import { ArrowLeft, Clock, Compass } from 'lucide-react';
import {
  DEFAULT_COMING_SOON_HEADING_BN,
  DEFAULT_COMING_SOON_HEADING_EN,
  DEFAULT_COMING_SOON_MESSAGE_BN,
  DEFAULT_COMING_SOON_MESSAGE_EN,
} from '../../shared/platformProjects';

const LANGUAGE_STORAGE_KEY = 'alfatiha_lang_bn_enabled';

export interface ProjectComingSoonViewProps {
  projectNameBn: string;
  projectNameEn?: string;
  headingEn?: string;
  headingBn?: string;
  messageBn?: string;
  messageEn?: string;
  defaultLanguage?: 'bn' | 'en';
  variant?: 'platform' | 'stg';
  onBackHome?: () => void;
}

export const ProjectComingSoonView: React.FC<ProjectComingSoonViewProps> = ({
  projectNameBn,
  projectNameEn,
  headingEn,
  headingBn,
  messageBn,
  messageEn,
  defaultLanguage = 'bn',
  variant = 'platform',
  onBackHome,
}) => {
  const [isBangla, setIsBangla] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved === null) return defaultLanguage !== 'en';
      return saved === 'true';
    } catch {
      return defaultLanguage !== 'en';
    }
  });

  useEffect(() => {
    const handleLanguageChange = (event: Event) => {
      const custom = event as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setIsBangla(custom.detail);
      }
    };
    window.addEventListener('alfatiha-language-change', handleLanguageChange);
    return () => {
      window.removeEventListener('alfatiha-language-change', handleLanguageChange);
    };
  }, []);

  const resolvedHeadingEn = (headingEn || '').trim() || DEFAULT_COMING_SOON_HEADING_EN;
  const resolvedHeadingBn = (headingBn || '').trim() || DEFAULT_COMING_SOON_HEADING_BN;
  const resolvedMessageBn = (messageBn || '').trim() || DEFAULT_COMING_SOON_MESSAGE_BN;
  const resolvedMessageEn = (messageEn || '').trim() || DEFAULT_COMING_SOON_MESSAGE_EN;

  const isStg = variant === 'stg';
  const primaryProjectLabel = isBangla
    ? projectNameBn
    : projectNameEn || projectNameBn;

  return (
    <section
      aria-label={`${primaryProjectLabel} — ${resolvedHeadingEn}`}
      className="relative w-full min-h-[calc(100dvh-10rem)] flex items-center justify-center px-4 py-10 sm:py-16 overflow-hidden"
    >
      {/* Subtle ambient background accent matching Al Fatiha or STG palette */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[540px] h-[320px] rounded-full blur-3xl opacity-35 motion-reduce:animate-none ${
          isStg
            ? 'bg-gradient-to-br from-[#c42100]/30 via-amber-400/25 to-transparent'
            : 'bg-gradient-to-br from-[#064E3B]/25 via-amber-400/25 to-transparent'
        }`}
      />

      <div className="relative z-10 w-full max-w-2xl mx-auto">
        <div
          className={`rounded-3xl bg-white border shadow-sm px-6 py-10 sm:px-12 sm:py-14 text-center transition-all duration-200 ${
            isStg ? 'border-orange-200/80' : 'border-slate-200/90'
          }`}
        >
          {/* Minimalist Emblem with subtle float */}
          <div className="mb-7 flex justify-center">
            <div
              className={`w-18 h-18 sm:w-20 sm:h-20 rounded-2xl flex items-center justify-center shadow-sm transition-transform duration-300 motion-reduce:transform-none ${
                isStg
                  ? 'bg-gradient-to-br from-[#c42100] to-[#ea580c] text-white'
                  : 'bg-gradient-to-br from-[#04281E] via-[#064E3B] to-[#0f766e] text-[#FFFBEB]'
              }`}
            >
              {isStg ? (
                <Clock className="w-9 h-9 sm:w-10 sm:h-10" strokeWidth={1.9} />
              ) : (
                <Compass className="w-9 h-9 sm:w-10 sm:h-10" strokeWidth={1.9} />
              )}
            </div>
          </div>

          {/* Clean Unboxed Project Identity Metadata */}
          <p className="text-xs sm:text-sm font-semibold text-slate-500 tracking-wide mb-3">
            <span>Al Fatiha Dropshipping Platform</span>
            <span aria-hidden="true" className="mx-2 text-slate-300">
              ·
            </span>
            <span className={isStg ? 'text-[#c42100]' : 'text-[#064E3B]'}>
              {primaryProjectLabel}
            </span>
          </p>

          {/* Prominent Bilingual Headings */}
          <div className="space-y-2.5 mb-6">
            <p
              className={`font-display text-sm sm:text-base font-bold tracking-[0.14em] uppercase ${
                isStg ? 'text-[#c42100]' : 'text-amber-700'
              }`}
            >
              {resolvedHeadingEn}
            </p>
            <h1
              className="font-display text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-slate-950 tracking-tight leading-tight"
              style={{ textWrap: 'balance' }}
            >
              {isBangla ? resolvedHeadingBn : resolvedHeadingEn}
            </h1>
            {!isBangla && (
              <p className="text-lg sm:text-xl font-bold text-slate-700">
                {resolvedHeadingBn}
              </p>
            )}
          </div>

          {/* Subtle hairline separator */}
          <div
            aria-hidden="true"
            className={`w-16 h-0.5 mx-auto mb-6 rounded-full ${
              isStg ? 'bg-[#c42100]/40' : 'bg-[#064E3B]/35'
            }`}
          />

          {/* Warm Supporting Message */}
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-lg mx-auto">
            {isBangla ? resolvedMessageBn : resolvedMessageEn}
          </p>

          {/* Single Clean Back Navigation Button (No unnecessary links or order history buttons) */}
          {onBackHome && (
            <div className="mt-8 pt-2 flex justify-center">
              <button
                type="button"
                onClick={onBackHome}
                className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  isStg
                    ? 'bg-[#c42100] hover:bg-[#a61b00] text-white focus-visible:outline-[#c42100]'
                    : 'bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB] focus-visible:outline-[#064E3B]'
                }`}
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>{isBangla ? 'হোম পেজে ফিরে যান' : 'Back to Home'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

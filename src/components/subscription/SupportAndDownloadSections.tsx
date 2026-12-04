/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { Download, ExternalLink, HelpCircle, MessageCircle, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  SupportDownloadSettings,
  buildWhatsAppChatUrl,
  normalizeGoogleDriveUrl,
  validateDownloadUrl,
  validateWhatsAppNumber,
} from '../../services/supportDownloadService';

interface SupportAndDownloadSectionsProps {
  settings: SupportDownloadSettings;
  isEn?: boolean;
  className?: string;
  variant?: 'embedded_card' | 'standalone_section';
}

/**
 * Modern, responsive WhatsApp Support and AI Bot Download Sections
 * Designed to render directly below the Email Support section.
 */
export const SupportAndDownloadSections: React.FC<SupportAndDownloadSectionsProps> = ({
  settings,
  isEn = false,
  className = '',
  variant = 'standalone_section',
}) => {
  // WhatsApp Link Resolution
  const { isWhatsAppValid, whatsAppUrl, displayPhone } = useMemo(() => {
    if (!settings.whatsappSupportEnabled || !settings.whatsappNumber) {
      return { isWhatsAppValid: false, whatsAppUrl: null, displayPhone: '' };
    }
    const val = validateWhatsAppNumber(settings.whatsappNumber);
    if (!val.isValid || !val.cleanDigits) {
      return { isWhatsAppValid: false, whatsAppUrl: null, displayPhone: settings.whatsappNumber };
    }
    const url = buildWhatsAppChatUrl(
      val.cleanDigits,
      isEn
        ? 'Hello, I need assistance regarding Al Fatiha Dropshipping Platform AI Agent subscription.'
        : 'আসসালামু আলাইকুম, আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম AI বট ও সাবস্ক্রিপশন সংক্রান্ত বিষয়ে সহায়তা প্রয়োজন।'
    );
    return {
      isWhatsAppValid: true,
      whatsAppUrl: url,
      displayPhone: val.displayFormatted,
    };
  }, [settings.whatsappSupportEnabled, settings.whatsappNumber, isEn]);

  // Google Drive Download Link Resolution
  const { isDownloadValid, isGoogleDrive, directDownloadUrl } = useMemo(() => {
    if (!settings.aiBotDownloadEnabled || !settings.aiBotDownloadUrl) {
      return { isDownloadValid: false, isGoogleDrive: false, directDownloadUrl: '' };
    }
    const val = validateDownloadUrl(settings.aiBotDownloadUrl);
    if (!val.isValid) {
      return { isDownloadValid: false, isGoogleDrive: false, directDownloadUrl: '' };
    }
    const direct = normalizeGoogleDriveUrl(settings.aiBotDownloadUrl);
    return {
      isDownloadValid: true,
      isGoogleDrive: val.isGoogleDrive,
      directDownloadUrl: direct,
    };
  }, [settings.aiBotDownloadEnabled, settings.aiBotDownloadUrl]);

  return (
    <div className={`space-y-4 sm:space-y-6 ${className}`}>
      {/* ==================================================================== */}
      {/* 1. WHATSAPP SUPPORT SECTION (Directly below Email Support) */}
      {/* ==================================================================== */}
      <div
        className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
          variant === 'embedded_card'
            ? 'bg-[#04281E]/90 border-emerald-500/30 p-4 sm:p-5 text-white'
            : 'bg-gradient-to-br from-emerald-50/90 via-white to-emerald-50/40 border-emerald-200 shadow-xs p-5 sm:p-6'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            {/* WhatsApp Icon Badge */}
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#25D366] text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-600/20">
              <MessageCircle className="w-6 h-6 fill-current" />
            </div>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-xs font-bold uppercase tracking-wider ${
                    variant === 'embedded_card' ? 'text-emerald-300' : 'text-[#064E3B]'
                  }`}
                >
                  {isEn ? 'WhatsApp Instant Support' : 'হোয়াটসঅ্যাপ ইনস্ট্যান্ট সাপোর্ট'}
                </span>
                {settings.whatsappSupportEnabled && isWhatsAppValid && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#25D366] animate-pulse" />
                    <span>{isEn ? 'Available' : 'সক্রিয়'}</span>
                  </span>
                )}
              </div>

              {/* Exact Bengali text requested by user */}
              <h4
                className={`font-display text-sm sm:text-base font-bold ${
                  variant === 'embedded_card' ? 'text-white' : 'text-slate-900'
                }`}
              >
                {isEn
                  ? 'Contact our official WhatsApp support for any assistance.'
                  : 'যেকোনো প্রয়োজনে আমাদের WhatsApp নম্বরে যোগাযোগ করুন।'}
              </h4>

              {settings.whatsappSupportDescription && (
                <p
                  className={`text-xs leading-relaxed max-w-xl ${
                    variant === 'embedded_card' ? 'text-emerald-100/80' : 'text-slate-600'
                  }`}
                >
                  {settings.whatsappSupportDescription}
                </p>
              )}

              {displayPhone && (
                <div
                  className={`text-[11px] font-mono font-medium ${
                    variant === 'embedded_card' ? 'text-emerald-200/90' : 'text-emerald-900'
                  }`}
                >
                  {isEn ? 'Support Number:' : 'অফিসিয়াল নম্বর:'}{' '}
                  <span className="font-bold">{displayPhone}</span>
                </div>
              )}
            </div>
          </div>

          {/* WhatsApp Action Button */}
          <div className="shrink-0 pt-2 md:pt-0">
            {settings.whatsappSupportEnabled && isWhatsAppValid && whatsAppUrl ? (
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto px-5 py-3 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] active:bg-[#1caa52] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-all transform hover:-translate-y-0.5"
              >
                <MessageCircle className="w-4 h-4 fill-current shrink-0" />
                <span>{isEn ? 'Chat on WhatsApp' : 'WhatsApp-এ যোগাযোগ করুন'}</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />
              </a>
            ) : (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                  variant === 'embedded_card'
                    ? 'bg-white/10 text-emerald-200 border border-white/10'
                    : 'bg-amber-50 border border-amber-200 text-amber-900'
                }`}
              >
                <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                <span>
                  {isEn
                    ? 'WhatsApp support number is currently not configured.'
                    : 'WhatsApp নম্বর বর্তমানে কনফিগার করা নেই।'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* 2. AI BOT DOWNLOAD SECTION (Directly below WhatsApp Support) */}
      {/* ==================================================================== */}
      <div
        className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
          variant === 'embedded_card'
            ? 'bg-[#04281E]/90 border-amber-300/30 p-4 sm:p-5 text-white'
            : 'bg-gradient-to-br from-amber-50/90 via-white to-amber-50/40 border-amber-200 shadow-xs p-5 sm:p-6'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            {/* Download Icon Badge */}
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-orange-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-orange-600/20">
              <Download className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-xs font-bold uppercase tracking-wider ${
                    variant === 'embedded_card' ? 'text-amber-300' : 'text-orange-700'
                  }`}
                >
                  {isEn ? 'Mobile & Desktop App' : 'মোবাইল ও ডেক্সটপ অ্যাপ'}
                </span>
                {settings.aiBotDownloadEnabled && isDownloadValid && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                    <CheckCircle2 className="w-3 h-3 text-orange-600" />
                    <span>{isEn ? 'Official Release' : 'অফিসিয়াল রিলিজ'}</span>
                  </span>
                )}
              </div>

              {/* Exact Bengali Title requested by user */}
              <h4
                className={`font-display text-sm sm:text-base font-bold ${
                  variant === 'embedded_card' ? 'text-white' : 'text-slate-900'
                }`}
              >
                {settings.aiBotDownloadTitle ||
                  (isEn ? 'Download AI Bot' : 'AI বটটি ডাউনলোড করুন')}
              </h4>

              {/* Exact Bengali Description requested by user */}
              <p
                className={`text-xs leading-relaxed max-w-xl ${
                  variant === 'embedded_card' ? 'text-emerald-100/80' : 'text-slate-600'
                }`}
              >
                {settings.aiBotDownloadDescription ||
                  (isEn
                    ? 'Download your AI bot and start using it on your device.'
                    : 'আপনার AI বটটি ডাউনলোড করে ব্যবহার শুরু করুন।')}
              </p>

              {isGoogleDrive && (
                <div
                  className={`text-[11px] flex items-center gap-1.5 ${
                    variant === 'embedded_card' ? 'text-emerald-200/70' : 'text-slate-500'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {isEn
                      ? 'Link hosted on Google Drive. Click download to open file preview/download page.'
                      : 'ফাইলটি গুগল ড্রাইভে সংরক্ষিত রয়েছে। ডাউনলোডে ক্লিক করলে গুগল ড্রাইভ প্রিভিউ ও ডাউনলোড পেজ ওপেন হবে।'}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Download Action Button */}
          <div className="shrink-0 pt-2 md:pt-0">
            {settings.aiBotDownloadEnabled && isDownloadValid && directDownloadUrl ? (
              <a
                href={directDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto px-5 py-3 rounded-xl bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-all transform hover:-translate-y-0.5"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>
                  {settings.aiBotDownloadButtonText ||
                    (isEn ? 'Download Now' : 'ডাউনলোড করুন')}
                </span>
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />
              </a>
            ) : (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                  variant === 'embedded_card'
                    ? 'bg-white/10 text-amber-200 border border-white/10'
                    : 'bg-slate-100 border border-slate-200 text-slate-600'
                }`}
              >
                <AlertCircle className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  {isEn
                    ? 'Download link is currently not available.'
                    : 'বর্তমানে ডাউনলোডের লিংক উপলব্ধ নেই।'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

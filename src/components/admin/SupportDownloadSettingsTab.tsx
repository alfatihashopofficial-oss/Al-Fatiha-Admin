/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  HelpCircle,
  Loader2,
  MessageCircle,
  RefreshCw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import {
  DEFAULT_SUPPORT_DOWNLOAD_SETTINGS,
  SupportDownloadSettings,
  buildWhatsAppChatUrl,
  fetchSupportDownloadSettings,
  normalizeGoogleDriveUrl,
  saveSupportDownloadSettings,
  subscribeToSupportDownloadSettings,
  validateDownloadUrl,
  validateWhatsAppNumber,
} from '../../services/supportDownloadService';

interface SupportDownloadSettingsTabProps {
  adminEmail: string;
  isAuthorizedAdmin: boolean;
  isBanglaEnabled: boolean;
  onShowGlobalToast?: (type: 'success' | 'error', message: string) => void;
}

export const SupportDownloadSettingsTab: React.FC<SupportDownloadSettingsTabProps> = ({
  adminEmail,
  isAuthorizedAdmin,
  isBanglaEnabled,
  onShowGlobalToast,
}) => {
  const isEn = !isBanglaEnabled;

  const [settings, setSettings] = useState<SupportDownloadSettings>(
    DEFAULT_SUPPORT_DOWNLOAD_SETTINGS
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Form Fields State
  const [whatsappEnabled, setWhatsappEnabled] = useState<boolean>(true);
  const [whatsappNumber, setWhatsappNumber] = useState<string>('+8801700000000');
  const [whatsappDescription, setWhatsappDescription] = useState<string>(
    'যেকোনো প্রয়োজনে আমাদের WhatsApp নম্বরে যোগাযোগ করুন।'
  );

  const [downloadEnabled, setDownloadEnabled] = useState<boolean>(true);
  const [downloadTitle, setDownloadTitle] = useState<string>('AI বটটি ডাউনলোড করুন');
  const [downloadDescription, setDownloadDescription] = useState<string>(
    'আমাদের AI বটটি আপনার ডিভাইসে ব্যবহার করার জন্য ডাউনলোড করে নিন।'
  );
  const [downloadUrl, setDownloadUrl] = useState<string>('');
  const [downloadButtonText, setDownloadButtonText] = useState<string>('ডাউনলোড করুন');

  // Load from Firestore
  useEffect(() => {
    setLoading(true);
    const unsubscribe = subscribeToSupportDownloadSettings(
      (loaded) => {
        setSettings(loaded);
        setWhatsappEnabled(loaded.whatsappSupportEnabled);
        setWhatsappNumber(loaded.whatsappNumber || '+8801700000000');
        setWhatsappDescription(
          loaded.whatsappSupportDescription ||
            'যেকোনো প্রয়োজনে আমাদের WhatsApp নম্বরে যোগাযোগ করুন।'
        );

        setDownloadEnabled(loaded.aiBotDownloadEnabled);
        setDownloadTitle(loaded.aiBotDownloadTitle || 'AI বটটি ডাউনলোড করুন');
        setDownloadDescription(
          loaded.aiBotDownloadDescription ||
            'আমাদের AI বটটি আপনার ডিভাইসে ব্যবহার করার জন্য ডাউনলোড করে নিন।'
        );
        setDownloadUrl(loaded.aiBotDownloadUrl || '');
        setDownloadButtonText(loaded.aiBotDownloadButtonText || 'ডাউনলোড করুন');
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // WhatsApp Validation Check
  const whatsAppValidation = validateWhatsAppNumber(whatsappNumber);
  const previewWhatsAppUrl = whatsAppValidation.isValid
    ? buildWhatsAppChatUrl(whatsAppValidation.cleanDigits)
    : null;

  // Download URL Validation Check
  const downloadUrlValidation = downloadUrl
    ? validateDownloadUrl(downloadUrl)
    : { isValid: false, isGoogleDrive: false };
  const normalizedDownloadPreview = downloadUrl
    ? normalizeGoogleDriveUrl(downloadUrl)
    : '';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedAdmin) {
      setStatusMessage({
        type: 'error',
        text: isEn
          ? 'You must be an authorized administrator to save these settings.'
          : 'এই সেটিংস পরিবর্তনের জন্য আপনার অ্যাডমিন অনুমতি নেই।',
      });
      return;
    }

    // Validation
    if (whatsappEnabled) {
      if (!whatsAppValidation.isValid) {
        setStatusMessage({
          type: 'error',
          text: whatsAppValidation.error || 'সঠিক WhatsApp নম্বর দিন।',
        });
        return;
      }
    }

    if (downloadEnabled && downloadUrl.trim()) {
      if (!downloadUrlValidation.isValid) {
        setStatusMessage({
          type: 'error',
          text: downloadUrlValidation.error || 'সঠিক গুগল ড্রাইভ ডাউনলোড URL দিন।',
        });
        return;
      }
    }

    setSaving(true);
    setStatusMessage(null);

    try {
      const result = await saveSupportDownloadSettings(
        {
          whatsappSupportEnabled: whatsappEnabled,
          whatsappNumber: whatsAppValidation.isValid
            ? whatsAppValidation.displayFormatted
            : whatsappNumber.trim(),
          whatsappSupportDescription: whatsappDescription.trim(),
          aiBotDownloadEnabled: downloadEnabled,
          aiBotDownloadTitle: downloadTitle.trim() || 'AI বটটি ডাউনলোড করুন',
          aiBotDownloadDescription:
            downloadDescription.trim() ||
            'আমাদের AI বটটি আপনার ডিভাইসে ব্যবহার করার জন্য ডাউনলোড করে নিন।',
          aiBotDownloadUrl: downloadUrl.trim(),
          aiBotDownloadButtonText: downloadButtonText.trim() || 'ডাউনলোড করুন',
        },
        adminEmail
      );

      if (result.ok) {
        setStatusMessage({
          type: 'success',
          text: result.messageBn,
        });
        onShowGlobalToast?.('success', result.messageBn);
      } else {
        setStatusMessage({
          type: 'error',
          text: result.messageBn,
        });
        onShowGlobalToast?.('error', result.messageBn);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage({
        type: 'error',
        text: `সেটিংস সংরক্ষণে ত্রুটি: ${msg}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefaults = () => {
    setWhatsappEnabled(true);
    setWhatsappNumber('+8801700000000');
    setWhatsappDescription('যেকোনো প্রয়োজনে আমাদের WhatsApp নম্বরে যোগাযোগ করুন।');
    setDownloadEnabled(true);
    setDownloadTitle('AI বটটি ডাউনলোড করুন');
    setDownloadDescription('আমাদের AI বটটি আপনার ডিভাইসে ব্যবহার করার জন্য ডাউনলোড করে নিন।');
    setDownloadUrl('');
    setDownloadButtonText('ডাউনলোড করুন');
  };

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="rounded-2xl bg-gradient-to-r from-[#064E3B] via-[#04281E] to-[#064E3B] p-6 text-white shadow-sm border border-emerald-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold uppercase tracking-wider mb-1">
            <ShieldCheck className="w-4 h-4" />
            <span>
              {isEn
                ? 'Support & App Download Configuration'
                : 'সাপোর্ট ও অ্যাপ ডাউনলোড কনফিগারেশন'}
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-[#FFFBEB]">
            {isEn
              ? 'Support & App Download Settings'
              : 'সাপোর্ট ও অ্যাপ ডাউনলোড সেটিংস'}
          </h2>
          <p className="text-xs sm:text-sm text-emerald-100/90 mt-1 max-w-2xl leading-relaxed">
            {isEn
              ? 'Configure the official WhatsApp support channel and AI Bot Google Drive download links. Settings update in real-time on the user subscription page.'
              : 'সাবস্ক্রিপশন স্ট্যাটাস পেজের ইমেইল সাপোর্টের নিচে প্রদর্শিত WhatsApp যোগাযোগ ও AI বট ডাউনলোড লিংক কনফিগার করুন। এখানে সংরক্ষিত সেটিংস রিয়েল-টাইমে ব্যবহারকারীদের পেজে কার্যকর হবে।'}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-center">
          <button
            type="button"
            onClick={async () => {
              setLoading(true);
              const data = await fetchSupportDownloadSettings();
              setSettings(data);
              setLoading(false);
            }}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white border border-white/20 inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Reload' : 'রিফ্রেশ'}</span>
          </button>
        </div>
      </div>

      {/* Status Messages */}
      {statusMessage && (
        <div
          className={`p-4 rounded-xl text-xs sm:text-sm flex items-start gap-3 border ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 font-medium">{statusMessage.text}</div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-xs opacity-70 hover:opacity-100 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Form */}
      <form onSubmit={handleSave} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* ================================================================ */}
          {/* A. WHATSAPP SUPPORT SETTINGS */}
          {/* ================================================================ */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#25D366] text-white flex items-center justify-center shrink-0 shadow-xs">
                  <MessageCircle className="w-5 h-5 fill-current" />
                </div>
                <div>
                  <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                    {isEn ? 'A. WhatsApp Support' : 'ক. WhatsApp সাপোর্ট সেটিংস'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {isEn
                      ? 'Configure official WhatsApp support button & number'
                      : 'অফিসিয়াল WhatsApp চ্যাট বাটন ও ফোন নম্বর কনফিগারেশন'}
                  </p>
                </div>
              </div>

              {/* Toggle Enable/Disable */}
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={whatsappEnabled}
                  onChange={(e) => setWhatsappEnabled(e.target.checked)}
                  disabled={!isAuthorizedAdmin || saving}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#25D366]" />
              </label>
            </div>

            {/* WhatsApp Number Field */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800">
                {isEn
                  ? 'WhatsApp Phone Number (with Country Code) *'
                  : 'WhatsApp নম্বর (আন্তর্জাতিক কান্ট্রি কোড সহ) *'}
              </label>
              <input
                type="tel"
                required={whatsappEnabled}
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                disabled={!isAuthorizedAdmin || saving}
                placeholder="+88017XXXXXXXX বা 017XXXXXXXX"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-mono text-slate-900 focus:outline-none ${
                  whatsappNumber && !whatsAppValidation.isValid
                    ? 'border-rose-400 bg-rose-50/30 focus:border-rose-600'
                    : 'border-slate-300 bg-white focus:border-[#064E3B]'
                }`}
              />
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">
                  {isEn
                    ? 'Accepted formats: +88017XXXXXXXX, 88017XXXXXXXX, 017XXXXXXXX'
                    : 'ফরমেট: +88017XXXXXXXX বা 017XXXXXXXX (স্বয়ংক্রিয়ভাবে +880 কান্ট্রি কোড যুক্ত হবে)'}
                </span>
                {whatsappNumber && whatsAppValidation.isValid && (
                  <span className="text-emerald-700 font-semibold flex items-center gap-1">
                    ✓ {whatsAppValidation.displayFormatted}
                  </span>
                )}
              </div>
              {whatsappNumber && !whatsAppValidation.isValid && (
                <p className="text-[11px] text-rose-600 font-medium">
                  {whatsAppValidation.error}
                </p>
              )}
            </div>

            {/* Optional Support Description */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800">
                {isEn ? 'Support Description / Note' : 'সাপোর্ট বার্তা / বিবরণ (ঐচ্ছিক)'}
              </label>
              <textarea
                rows={2}
                value={whatsappDescription}
                onChange={(e) => setWhatsappDescription(e.target.value)}
                disabled={!isAuthorizedAdmin || saving}
                placeholder="যেকোনো প্রয়োজনে আমাদের WhatsApp নম্বরে যোগাযোগ করুন।"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#064E3B]"
              />
              <span className="text-[11px] text-slate-500 block">
                {isEn
                  ? 'Bengali prompt text displayed right above the WhatsApp button.'
                  : 'বাটনের উপরে প্রদর্শিত টেক্সট (ডিফল্ট: "যেকোনো প্রয়োজনে আমাদের WhatsApp নম্বরে যোগাযোগ করুন।")'}
              </span>
            </div>

            {/* WhatsApp Live Preview Box */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                {isEn ? 'Live Preview' : 'লাইভ প্রিভিউ'}
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-white rounded-lg border border-slate-200">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-900">
                    {whatsappDescription || 'যেকোনো প্রয়োজনে আমাদের WhatsApp নম্বরে যোগাযোগ করুন।'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    {whatsAppValidation.displayFormatted || 'নম্বর যুক্ত নেই'}
                  </div>
                </div>
                {whatsappEnabled && whatsAppValidation.isValid && previewWhatsAppUrl ? (
                  <a
                    href={previewWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-lg bg-[#25D366] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#20ba5a] shrink-0"
                  >
                    <MessageCircle className="w-3.5 h-3.5 fill-current" />
                    <span>WhatsApp-এ যোগাযোগ করুন</span>
                    <ExternalLink className="w-3 h-3 opacity-80" />
                  </a>
                ) : (
                  <span className="text-xs text-amber-700 bg-amber-50 px-2.5 py-1 rounded border border-amber-200">
                    {whatsappEnabled ? 'নম্বর ইনভ্যালিড' : 'নিষ্ক্রিয়'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* ================================================================ */}
          {/* B. AI BOT DOWNLOAD SETTINGS */}
          {/* ================================================================ */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Download className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                    {isEn ? 'B. AI Bot Download' : 'খ. AI বট ডাউনলোড সেটিংস'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {isEn
                      ? 'Google Drive download link, title, & description'
                      : 'গুগল ড্রাইভ লিংক, টাইটেল ও বাটনের লেখা কনফিগারেশন'}
                  </p>
                </div>
              </div>

              {/* Toggle Enable/Disable */}
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadEnabled}
                  onChange={(e) => setDownloadEnabled(e.target.checked)}
                  disabled={!isAuthorizedAdmin || saving}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-600" />
              </label>
            </div>

            {/* Title & Button Text Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  {isEn ? 'Section Title *' : 'সেকশন টাইটেল *'}
                </label>
                <input
                  type="text"
                  required={downloadEnabled}
                  value={downloadTitle}
                  onChange={(e) => setDownloadTitle(e.target.value)}
                  disabled={!isAuthorizedAdmin || saving}
                  placeholder="AI বটটি ডাউনলোড করুন"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#064E3B]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  {isEn ? 'Button Text *' : 'বাটন টেক্সট *'}
                </label>
                <input
                  type="text"
                  required={downloadEnabled}
                  value={downloadButtonText}
                  onChange={(e) => setDownloadButtonText(e.target.value)}
                  disabled={!isAuthorizedAdmin || saving}
                  placeholder="ডাউনলোড করুন"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#064E3B]"
                />
              </div>
            </div>

            {/* Google Drive Download URL */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800">
                {isEn ? 'Google Drive Download URL *' : 'Google Drive ডাউনলোড URL *'}
              </label>
              <input
                type="url"
                value={downloadUrl}
                onChange={(e) => setDownloadUrl(e.target.value)}
                disabled={!isAuthorizedAdmin || saving}
                placeholder="https://drive.google.com/file/d/1aBcDeFgHiJkLmNoP/view"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-mono text-slate-900 focus:outline-none ${
                  downloadUrl && !downloadUrlValidation.isValid
                    ? 'border-rose-400 bg-rose-50/30 focus:border-rose-600'
                    : 'border-slate-300 bg-white focus:border-[#064E3B]'
                }`}
              />
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">
                  {isEn
                    ? 'Paste Google Drive sharing link or direct download link.'
                    : 'গুগল ড্রাইভ ফাইল শেয়ারিং লিংক বা ডিরেক্ট ডাউনলোড লিংক পেস্ট করুন।'}
                </span>
                {downloadUrl && downloadUrlValidation.isValid && (
                  <span className="text-emerald-700 font-semibold flex items-center gap-1">
                    ✓ {downloadUrlValidation.isGoogleDrive ? 'Google Drive Link' : 'Valid URL'}
                  </span>
                )}
              </div>
              {downloadUrl && !downloadUrlValidation.isValid && (
                <p className="text-[11px] text-rose-600 font-medium">
                  {downloadUrlValidation.error}
                </p>
              )}
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800">
                {isEn ? 'Download Description' : 'ডাউনলোড বিবরণী'}
              </label>
              <textarea
                rows={2}
                value={downloadDescription}
                onChange={(e) => setDownloadDescription(e.target.value)}
                disabled={!isAuthorizedAdmin || saving}
                placeholder="আমাদের AI বটটি আপনার ডিভাইসে ব্যবহার করার জন্য ডাউনলোড করে নিন।"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#064E3B]"
              />
            </div>

            {/* Download Live Preview Box */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                {isEn ? 'Live Preview' : 'লাইভ প্রিভিউ'}
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-white rounded-lg border border-slate-200">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-900">
                    {downloadTitle || 'AI বটটি ডাউনলোড করুন'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {downloadDescription || 'আমাদের AI বটটি আপনার ডিভাইসে ব্যবহার করার জন্য ডাউনলোড করে নিন।'}
                  </div>
                </div>
                {downloadEnabled && downloadUrl && downloadUrlValidation.isValid ? (
                  <a
                    href={normalizedDownloadPreview}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-lg bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-orange-700 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{downloadButtonText || 'ডাউনলোড করুন'}</span>
                    <ExternalLink className="w-3 h-3 opacity-80" />
                  </a>
                ) : (
                  <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-1 rounded border border-slate-200">
                    {downloadEnabled ? 'লিংক খালি' : 'নিষ্ক্রিয়'}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <HelpCircle className="w-4 h-4 text-slate-400 shrink-0" />
            <span>
              {isEn
                ? 'Changes are committed persistently to Firebase Firestore and load dynamically for users.'
                : 'সকল সেটিংস Firebase Firestore-এ স্থায়ীভাবে সংরক্ষিত হবে এবং কোনো কোড পরিবর্তন ছাড়াই ব্যবহারকারীদের পেজে প্রদর্শিত হবে।'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleResetToDefaults}
              disabled={!isAuthorizedAdmin || saving}
              className="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors"
            >
              {isEn ? 'Reset Defaults' : 'ডিফল্ট রিসেট'}
            </button>

            <button
              type="submit"
              disabled={!isAuthorizedAdmin || saving}
              className="px-6 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors shadow-xs"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isEn ? 'Saving to Firebase...' : 'ফায়ারবেসে সংরক্ষণ হচ্ছে...'}</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{isEn ? 'Save Settings' : 'সেটিংস সংরক্ষণ করুন'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

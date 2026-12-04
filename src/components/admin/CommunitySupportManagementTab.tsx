import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Headset,
  Loader2,
  PhoneCall,
  RefreshCw,
  Save,
  Share2,
} from 'lucide-react';
import {
  CommunityOptionId,
  CommunitySupportOptionConfig,
  CommunitySupportSettings,
} from '../../types/commerce';
import {
  DEFAULT_COMMUNITY_SUPPORT_SETTINGS,
  adminSaveCommunitySupportSettings,
  normalizeCommunitySupportItems,
  sanitizeExternalCommunityUrl,
  sanitizeSupportPhoneNumber,
  subscribeToCommunitySupportSettings,
} from '../../services/communitySupportService';

interface CommunitySupportManagementTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback: (type: 'success' | 'error', text: string) => void;
}

const OPTION_META: Record<
  CommunityOptionId,
  {
    badgeBg: string;
    placeholder: string;
    helperBn: string;
  }
> = {
  telegram: {
    badgeBg: 'bg-[#229ED9]',
    placeholder: 'https://t.me/your_channel',
    helperBn: 'টেলিগ্রাম চ্যানেল বা গ্রুপের পূর্ণ লিংক (Telegram Channel URL)',
  },
  facebook: {
    badgeBg: 'bg-[#1877F2]',
    placeholder: 'https://facebook.com/groups/your_group',
    helperBn: 'ফেসবুক গ্রুপের পূর্ণ লিংক (Facebook Group URL)',
  },
  whatsapp: {
    badgeBg: 'bg-[#25D366]',
    placeholder: 'https://chat.whatsapp.com/... অথবা +8801XXXXXXXXX',
    helperBn: 'হোয়াটসঅ্যাপ ইনভাইট লিংক বা নম্বর (WhatsApp URL / Number)',
  },
  youtube: {
    badgeBg: 'bg-[#FF0000]',
    placeholder: 'https://youtube.com/@your_channel',
    helperBn: 'ইউটিউব চ্যানেলের পূর্ণ লিংক (YouTube Channel URL)',
  },
  official_support: {
    badgeBg: 'bg-emerald-700',
    placeholder: '+8801712345678 (খালি রাখলে ভুয়া নম্বর দেখাবে না)',
    helperBn:
      'জরুরি সাপোর্টের জন্য অফিসিয়াল ফোন নম্বর (Official Support Phone Number)',
  },
};

export const CommunitySupportManagementTab: React.FC<
  CommunitySupportManagementTabProps
> = ({ isAuthorizedAdmin, onFeedback }) => {
  const [items, setItems] = useState<CommunitySupportOptionConfig[]>(
    DEFAULT_COMMUNITY_SUPPORT_SETTINGS.items
  );
  const [lastSyncedSettings, setLastSyncedSettings] =
    useState<CommunitySupportSettings>(DEFAULT_COMMUNITY_SUPPORT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeToCommunitySupportSettings(
      (loaded) => {
        setLastSyncedSettings(loaded);
        setItems(normalizeCommunitySupportItems(loaded.items));
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const handleToggleEnabled = (id: CommunityOptionId) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, enabled: !item.enabled } : item
      )
    );
  };

  const handleValueChange = (id: CommunityOptionId, nextValue: string) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (id === 'official_support') {
          return { ...item, phoneNumber: nextValue };
        }
        return { ...item, url: nextValue };
      })
    );
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    setItems((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[targetIndex];
      copy[targetIndex] = temp;
      return copy.map((item, idx) => ({
        ...item,
        order: idx + 1,
      }));
    });
  };

  const handleResetToSynced = () => {
    setItems(normalizeCommunitySupportItems(lastSyncedSettings.items));
    setStatusNotice(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedAdmin) {
      const msg = 'এই সেটিংস সংরক্ষণের জন্য অনুমোদিত অ্যাডমিন অনুমতি প্রয়োজন।';
      setStatusNotice({ type: 'error', text: msg });
      onFeedback('error', msg);
      return;
    }

    setSaving(true);
    setStatusNotice(null);

    try {
      const res = await adminSaveCommunitySupportSettings(items);
      setItems(normalizeCommunitySupportItems(res.settings.items));
      setLastSyncedSettings(res.settings);
      setStatusNotice({ type: 'success', text: res.messageBn });
      onFeedback('success', res.messageBn);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'সেটিংস সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।';
      setStatusNotice({ type: 'error', text: msg });
      onFeedback('error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
            <Share2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Community &amp; Support Management
            </h2>
            <p className="text-slate-600 mt-0.5">
              হোমপেজের ব্যানারের নিচের “আমাদের কমিউনিটিতে যুক্ত হোন” সেকশনের লিংক,
              অফিসিয়াল সাপোর্ট নম্বর, সক্রিয়/নিষ্ক্রিয় অবস্থা এবং প্রদর্শনের ক্রম
              নিয়ন্ত্রণ করুন।
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetToSynced}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>রিসেট করুন</span>
        </button>
      </div>

      {statusNotice && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2.5 font-medium ${
            statusNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {statusNotice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{statusNotice.text}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 flex items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>কমিউনিটি ও সাপোর্ট সেটিংস লোড হচ্ছে...</span>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {items.map((item, idx) => {
              const meta = OPTION_META[item.id];
              const isSupport = item.id === 'official_support';
              const value = isSupport ? item.phoneNumber : item.url;
              const validation = isSupport
                ? sanitizeSupportPhoneNumber(value)
                : sanitizeExternalCommunityUrl(value, item.id);

              return (
                <div
                  key={item.id}
                  className={`p-4 sm:p-5 transition-colors ${
                    item.enabled ? 'bg-white' : 'bg-slate-50/75'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    {/* Left: Order badge, Color indicator, Title, Enable/Disable */}
                    <div className="flex items-center gap-3 min-w-[240px]">
                      <div className="flex flex-col gap-1">
                        <button
                          type="button"
                          onClick={() => handleMove(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`${item.labelBn} উপরে নিন`}
                          className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <ArrowUp className="w-3.5 h-3.5 text-slate-700" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, 1)}
                          disabled={idx === items.length - 1}
                          aria-label={`${item.labelBn} নিচে নিন`}
                          className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <ArrowDown className="w-3.5 h-3.5 text-slate-700" />
                        </button>
                      </div>

                      <div
                        className={`w-9 h-9 rounded-full ${meta.badgeBg} text-white font-bold flex items-center justify-center shrink-0 shadow-xs`}
                      >
                        {isSupport ? (
                          <Headset className="w-4 h-4" />
                        ) : (
                          <span>#{idx + 1}</span>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">
                            {item.labelBn}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500">
                            ({item.labelEn})
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          ক্রম #{idx + 1} · {meta.helperBn}
                        </p>
                      </div>
                    </div>

                    {/* Middle: URL / Phone input */}
                    <div className="flex-1 max-w-xl">
                      <div className="relative">
                        {isSupport && (
                          <PhoneCall className="w-3.5 h-3.5 text-emerald-700 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        )}
                        <input
                          type={isSupport ? 'tel' : 'text'}
                          value={value}
                          onChange={(e) =>
                            handleValueChange(item.id, e.target.value)
                          }
                          placeholder={meta.placeholder}
                          aria-label={`${item.labelEn} input`}
                          className={`w-full ${
                            isSupport ? 'pl-8' : 'pl-3'
                          } pr-3 py-2 rounded-lg border text-xs ${
                            validation.valid
                              ? 'border-slate-200 focus:border-emerald-700'
                              : 'border-rose-400 bg-rose-50/40'
                          } focus:outline-none`}
                        />
                      </div>
                      {!validation.valid && validation.errorBn && (
                        <p className="text-[11px] text-rose-600 mt-1">
                          {validation.errorBn}
                        </p>
                      )}
                      {isSupport && (
                        <p className="text-[11px] text-slate-500 mt-1">
                          {sanitizeSupportPhoneNumber(value).telHref
                            ? `লাইভ কল লিংক: ${sanitizeSupportPhoneNumber(value).telHref}`
                            : 'নম্বর ফাঁকা থাকলে হোমপেজে Call Now বাটন নিষ্ক্রিয় থাকবে এবং কোনো ভুয়া নম্বর দেখাবে না।'}
                        </p>
                      )}
                    </div>

                    {/* Right: Enable / Disable Toggle */}
                    <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50">
                        <input
                          type="checkbox"
                          checked={item.enabled}
                          onChange={() => handleToggleEnabled(item.id)}
                          className="w-4 h-4 accent-emerald-700"
                        />
                        <span
                          className={`font-semibold ${
                            item.enabled
                              ? 'text-emerald-800'
                              : 'text-slate-500'
                          }`}
                        >
                          {item.enabled ? 'সক্রিয় (Enabled)' : 'লুকানো (Disabled)'}
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold text-xs sm:text-sm shadow-sm disabled:opacity-60 transition"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {saving
                  ? 'সংরক্ষণ করা হচ্ছে...'
                  : 'কমিউনিটি ও সাপোর্ট সেটিংস সংরক্ষণ করুন'}
              </span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

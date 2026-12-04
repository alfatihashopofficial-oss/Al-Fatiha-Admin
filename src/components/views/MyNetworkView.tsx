import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  AuthSessionState,
  KnownRoutePath,
  MyNetworkSummaryResponse,
  UserDeliveryProfile,
} from '../../types/commerce';
import { fetchMyNetworkSummary } from '../../services/referralService';

interface MyNetworkViewProps {
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  onNavigate: (path: KnownRoutePath) => void;
}

const GENERATIONS: Array<1 | 2 | 3 | 4 | 5> = [1, 2, 3, 4, 5];

function formatJoiningDateBn(isoDate: string): string {
  if (!isoDate) return '—';
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString('bn-BD', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return isoDate;
  }
}

export const MyNetworkView: React.FC<MyNetworkViewProps> = ({
  authSession,
  userProfile,
  onNavigate,
}) => {
  const isAuthenticated =
    authSession.isAuthenticated &&
    !authSession.isTemporaryDemoState &&
    !!authSession.uid;

  const [selectedGeneration, setSelectedGeneration] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [page, setPage] = useState<number>(1);
  const pageSize = 20;

  const [networkData, setNetworkData] = useState<MyNetworkSummaryResponse | null>(
    null
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  const loadNetworkData = useCallback(
    async (gen: 1 | 2 | 3 | 4 | 5, targetPage: number) => {
      if (!isAuthenticated || !authSession.uid) return;
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await fetchMyNetworkSummary({
          generation: gen,
          page: targetPage,
          pageSize,
        });
        setNetworkData(res);
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'নেটওয়ার্ক তথ্য লোড করতে সমস্যা হয়েছে।'
        );
      } finally {
        setLoading(false);
      }
    },
    [isAuthenticated, authSession.uid, userProfile]
  );

  useEffect(() => {
    void loadNetworkData(selectedGeneration, page);
  }, [loadNetworkData, selectedGeneration, page]);

  if (!isAuthenticated || !authSession.uid) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4 shadow-xs">
          <div className="w-12 h-12 rounded-xl bg-amber-100 text-orange-700 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            মাই নেটওয়ার্ক দেখতে লগইন করুন
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            আপনার ইউনিক অ্যাফিলিয়েট আইডি (Affiliate ID) এবং ৫-জেনারেশন অ্যাফিলিয়েট নেটওয়ার্ক সামারি দেখতে অনুগ্রহ করে আপনার অ্যাকাউন্টে প্রবেশ করুন।
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold cursor-pointer"
            >
              লগইন পেজে যান
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/register')}
              className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold cursor-pointer"
            >
              নতুন রেজিস্ট্রেশন করুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  const effectiveReferralCode =
    networkData?.referralCode || userProfile?.referralCode || 'AFH-----';
  const counts = networkData?.generationCounts || {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };
  const totalNetworkMembers = networkData?.totalNetworkMembers ?? 0;
  const directReferrals = networkData?.directReferrals ?? counts[1] ?? 0;
  const members = networkData?.members ?? [];
  const totalPages = networkData?.pagination?.totalPages ?? 1;

  const handleCopyCode = async () => {
    if (!effectiveReferralCode || effectiveReferralCode.includes('-')) return;
    try {
      await navigator.clipboard.writeText(effectiveReferralCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2200);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleGenerationSwitch = (gen: 1 | 2 | 3 | 4 | 5) => {
    setSelectedGeneration(gen);
    setPage(1);
  };

  return (
    <div>
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-orange-600 text-white border border-amber-300/60 flex items-center justify-center shrink-0 shadow-sm">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs text-amber-300 font-semibold">
                <span>মাই নেটওয়ার্ক · My Network · /my-network</span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight mt-0.5">
                মাই নেটওয়ার্ক ও অ্যাফিলিয়েট সিস্টেম (Affiliate System)
              </h1>
              <p className="text-xs text-emerald-100/85 mt-0.5">
                আপনার ইউনিক অ্যাফিলিয়েট আইডি (Affiliate ID) এবং Generation 1 থেকে Generation 5 পর্যন্ত নিবন্ধিত অ্যাফিলিয়েট সদস্যদের তালিকা
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            <button
              type="button"
              onClick={() => void loadNetworkData(selectedGeneration, page)}
              disabled={loading}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>রিফ্রেশ</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/reseller-dashboard')}
              className="px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>মেইন ওয়ালেট</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>হোম</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* 1. User's Unique Affiliate ID + Copy Card */}
        <div className="rounded-2xl bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border border-amber-400/50 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-400/20 border border-amber-300/40 text-amber-300 text-[11px] font-bold">
              <BadgeCheck className="w-3.5 h-3.5" />
              <span>আপনার ইউনিক অ্যাফিলিয়েট আইডি (Your Affiliate ID)</span>
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              নতুন রিসেলার রেজিস্ট্রেশনে আপনার Affiliate ID ব্যবহার করুন
            </h2>
            <p className="text-xs text-emerald-100/85 leading-relaxed max-w-xl">
              নতুন সদস্যরা রেজিস্ট্রেশন ফর্মের <strong>Affiliate ID দিন</strong> ঘরে এই আইডি লিখে নিবন্ধন করলে আপনার Generation 1 (Direct Affiliate) হিসেবে যুক্ত হবেন।
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 flex-wrap">
            <div
              data-testid="my-network-affiliate-id"
              className="px-5 py-3 rounded-xl bg-black/35 border border-amber-300/60 font-mono text-xl sm:text-2xl font-black tracking-widest text-amber-300"
            >
              {effectiveReferralCode}
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="px-4 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              {copiedCode ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#064E3B]" />
                  <span>কপি হয়েছে (Copied)</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Affiliate ID কপি করুন</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 2. Network Summary Metrics: Total Network Members, Direct Affiliates, Generation 1-5 Counts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
          <div className="col-span-2 sm:col-span-1 lg:col-span-1 rounded-2xl bg-[#064E3B] text-[#FFFBEB] border border-emerald-700 p-4 space-y-1 shadow-xs">
            <span className="text-[11px] font-semibold text-amber-300 block">
              মোট নেটওয়ার্ক সদস্য (Total Network)
            </span>
            <div className="font-mono-price text-2xl font-black text-white">
              {totalNetworkMembers}
            </div>
            <span className="text-[10px] text-emerald-200 block">
              Generation 1 – 5 সর্বমোট
            </span>
          </div>

          <div className="col-span-2 sm:col-span-1 lg:col-span-1 rounded-2xl bg-orange-50 border border-orange-200 p-4 space-y-1 shadow-xs">
            <span className="text-[11px] font-semibold text-orange-800 block">
              ডিরেক্ট অ্যাফিলিয়েট (Direct Affiliates)
            </span>
            <div className="font-mono-price text-2xl font-black text-orange-700">
              {directReferrals}
            </div>
            <span className="text-[10px] text-orange-900/75 block">
              সরাসরি আপনার Affiliate ID-তে যুক্ত
            </span>
          </div>

          {GENERATIONS.map((gen) => {
            const isSelected = selectedGeneration === gen;
            return (
              <button
                key={gen}
                type="button"
                onClick={() => handleGenerationSwitch(gen)}
                className={`rounded-2xl p-4 text-left space-y-1 border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#FFFBEB] border-amber-400 ring-2 ring-amber-400/40 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-emerald-300'
                }`}
              >
                <span className="text-[11px] font-bold text-slate-600 block">
                  Generation {gen}
                </span>
                <div className="font-mono-price text-xl font-black text-slate-900">
                  {counts[gen] ?? 0}
                </div>
                <span className="text-[10px] text-slate-500 block">
                  {gen === 1 ? 'Direct (১ম ধাপ)' : `Indirect (${gen}তম ধাপ)`}
                </span>
              </button>
            );
          })}
        </div>

        {/* 3. Selectable Generation 1 to Generation 5 Member List */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                জেনারেশন ভিত্তিক সদস্য তালিকা (Generation {selectedGeneration} Members)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                গোপনীয়তা সুরক্ষার কারণে শুধুমাত্র সদস্যের নাম, জেনারেশন নম্বর, যোগদানের তারিখ এবং অ্যাকাউন্ট স্ট্যাটাস প্রদর্শিত হয়।
              </p>
            </div>

            {/* Generation Selector Tabs */}
            <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-xl">
              {GENERATIONS.map((gen) => (
                <button
                  key={gen}
                  type="button"
                  onClick={() => handleGenerationSwitch(gen)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    selectedGeneration === gen
                      ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Gen {gen} ({counts[gen] ?? 0})
                </button>
              ))}
            </div>
          </div>

          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
              {errorMessage}
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                  <th className="py-3 px-4">সদস্যের নাম (Display Name)</th>
                  <th className="py-3 px-4">জেনারেশন (Generation)</th>
                  <th className="py-3 px-4">যোগদানের তারিখ (Joining Date)</th>
                  <th className="py-3 px-4">অ্যাকাউন্ট স্ট্যাটাস (Account Status)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={4} className="py-10 px-4 text-center text-slate-500">
                      <div className="inline-flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[#064E3B]" />
                        <span>নেটওয়ার্ক সদস্য তালিকা লোড হচ্ছে...</span>
                      </div>
                    </td>
                  </tr>
                ) : members.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 px-4 text-center text-slate-500">
                      Generation {selectedGeneration}-এ এখনো কোনো রিসেলার সদস্য যুক্ত হননি।
                    </td>
                  </tr>
                ) : (
                  members.map((member, idx) => (
                    <tr
                      key={`${member.generation}-${member.displayName}-${member.joinedAt}-${idx}`}
                      className="hover:bg-slate-50/80"
                    >
                      <td className="py-3 px-4 font-bold text-slate-900">
                        {member.displayName}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[#064E3B] font-mono font-bold text-[11px]">
                          Generation {member.generation}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {formatJoiningDateBn(member.joinedAt)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold ${
                            member.accountStatus === 'active'
                              ? 'bg-emerald-100 text-emerald-900'
                              : member.accountStatus === 'suspended'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-rose-100 text-rose-900'
                          }`}
                        >
                          {member.accountStatus === 'active'
                            ? 'সক্রিয় (Active)'
                            : member.accountStatus === 'suspended'
                              ? 'স্থগিত (Suspended)'
                              : 'ব্লকড (Blocked)'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Bounded Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
              <span>
                পৃষ্ঠা {page} / {totalPages} (মোট সদস্য: {networkData?.pagination?.totalItemsInGeneration ?? 0})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1 font-semibold cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>পূর্ববর্তী</span>
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1 font-semibold cursor-pointer"
                >
                  <span>পরবর্তী</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Privacy & Main Wallet Policy Note */}
          <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-amber-300/80 flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[#064E3B] shrink-0 mt-0.5" />
            <div>
              <strong>গোপনীয়তা ও মেইন ওয়ালেট নীতিমালা:</strong> শুধুমাত্র নিবন্ধন বা রিক্রুটমেন্টের জন্য কোনো কমিশন প্রদান করা হয় না। শুধুমাত্র অনুমোদিত ও সফলভাবে সম্পন্ন (Delivered / Verified) লেনদেনের ওপর অর্জিত অ্যাফিলিয়েট কমিশন (Affiliate Commission) সরাসরি আপনার <strong>Main Reseller Wallet</strong>-এ যুক্ত হয়।
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

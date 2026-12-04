import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  ReferralCommissionSettings,
  ReferralGenerationNumber,
} from '../../types/commerce';
import {
  DEFAULT_REFERRAL_COMMISSION_SETTINGS,
  adminUpdateAffiliateProjectSettings,
  adminUpdateReferralCommissionSettings,
  fetchAffiliateProjectSettings,
  fetchReferralCommissionSettings,
  validateReferralCommissionSettingsUpdate,
} from '../../services/referralService';
import {
  AFFILIATE_MANAGED_PROJECTS,
  AffiliateCommissionStage,
  AffiliateCommissionType,
  AffiliateProjectSettingsState,
  buildDefaultAffiliateProjectSettingsState,
} from '../../shared/affiliateConfig';

interface ReferralSettingsAdminSectionProps {
  adminUid: string;
  adminEmail: string;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

export const ReferralSettingsAdminSection: React.FC<
  ReferralSettingsAdminSectionProps
> = ({ adminUid, adminEmail, onFeedback }) => {
  const [settings, setSettings] = useState<ReferralCommissionSettings>(
    DEFAULT_REFERRAL_COMMISSION_SETTINGS
  );
  const [projectSettings, setProjectSettings] =
    useState<AffiliateProjectSettingsState>(() =>
      buildDefaultAffiliateProjectSettingsState()
    );
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [savingProjects, setSavingProjects] = useState<boolean>(false);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const [loaded, loadedProjects] = await Promise.all([
        fetchReferralCommissionSettings(),
        fetchAffiliateProjectSettings(),
      ]);
      setSettings(loaded);
      setProjectSettings(loadedProjects);
    } catch (err) {
      onFeedback(
        'error',
        err instanceof Error
          ? err.message
          : 'অ্যাফিলিয়েট কমিশন সেটিংস লোড করতে সমস্যা হয়েছে।'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const totalEnabledPercent = ([1, 2, 3, 4, 5] as ReferralGenerationNumber[]).reduce(
    (sum, gen) => {
      const item = settings.generations?.[gen];
      if (!item || !item.enabled) return sum;
      return sum + (Number(item.percentage) || 0);
    },
    0
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const check = validateReferralCommissionSettingsUpdate({
      ...settings,
      updatedByUid: adminUid || settings.updatedByUid,
      updatedByEmail: adminEmail || settings.updatedByEmail,
    });
    if (!check.ok || !check.validated) {
      onFeedback('error', check.errorBn || 'অ্যাফিলিয়েট কমিশন সেটিংস যাচাইকরণ ব্যর্থ হয়েছে।');
      return;
    }

    setSaving(true);
    try {
      const res = await adminUpdateReferralCommissionSettings(check.validated);
      setSettings(res.settings);
      onFeedback('success', res.messageBn);
    } catch (err) {
      onFeedback(
        'error',
        err instanceof Error
          ? err.message
          : 'অ্যাফিলিয়েট কমিশন সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProjectRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProjects) return;
    setSavingProjects(true);
    try {
      const res = await adminUpdateAffiliateProjectSettings(projectSettings.projects);
      setProjectSettings(res.settings);
      onFeedback('success', res.messageBn);
    } catch (err) {
      onFeedback(
        'error',
        err instanceof Error
          ? err.message
          : 'প্রজেক্ট-ভিত্তিক অ্যাফিলিয়েট কমিশন সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।'
      );
    } finally {
      setSavingProjects(false);
    }
  };

  const updateProjectRuleField = (
    projectId: string,
    patch: Partial<{
      enabled: boolean;
      stage: AffiliateCommissionStage;
      commissionType: AffiliateCommissionType;
      value: number;
    }>
  ) => {
    setProjectSettings((prev) => {
      const currentRule = prev.projects[projectId];
      if (!currentRule) return prev;
      return {
        ...prev,
        projects: {
          ...prev.projects,
          [projectId]: {
            ...currentRule,
            ...patch,
          },
        },
      };
    });
  };

  const genRows: Array<{
    gen: ReferralGenerationNumber;
    labelBn: string;
    defaultPct: number;
  }> = [
    {
      gen: 1,
      labelBn: 'Generation 1 Commission (%) — ডিরেক্ট অ্যাফিলিয়েট',
      defaultPct: 5,
    },
    {
      gen: 2,
      labelBn: 'Generation 2 Commission (%) — ২য় জেনারেশন',
      defaultPct: 3,
    },
    {
      gen: 3,
      labelBn: 'Generation 3 Commission (%) — ৩য় জেনারেশন',
      defaultPct: 2,
    },
    {
      gen: 4,
      labelBn: 'Generation 4 Commission (%) — ৪র্থ জেনারেশন',
      defaultPct: 1,
    },
    {
      gen: 5,
      labelBn: 'Generation 5 Commission (%) — ৫ম জেনারেশন',
      defaultPct: 1,
    },
  ];

  const enabledProjectCount = AFFILIATE_MANAGED_PROJECTS.filter(
    (def) => def.supported && projectSettings.projects[def.projectId]?.enabled
  ).length;

  return (
    <div className="space-y-6">
      {/* Section 1: 5-Generation Affiliate Commission Control */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#064E3B]">
              <Users className="w-4 h-4" />
              <span>Admin Panel · Affiliate Management</span>
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              অ্যাফিলিয়েট ম্যানেজমেন্ট ও ৫-জেনারেশন কমিশন কন্ট্রোল (Affiliate Commission Control)
            </h2>
            <p className="text-xs text-slate-600">
              Generation 1 থেকে Generation 5 পর্যন্ত অ্যাফিলিয়েট কমিশনের হার, সক্রিয়/নিষ্ক্রিয় নিয়ন্ত্রণ এবং কমপ্লায়েন্স গেট কনফিগারেশন।
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadSettings()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 self-start cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>রিফ্রেশ</span>
          </button>
        </div>

        {/* Compliance & Payout Safety Notice */}
        <div
          className={`p-4 rounded-xl border text-xs leading-relaxed flex items-start gap-3 ${
            settings.payoutsEnabled
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          {settings.payoutsEnabled ? (
            <CheckCircle2 className="w-5 h-5 text-[#064E3B] shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          )}
          <div className="space-y-1">
            <p className="font-bold">
              {settings.payoutsEnabled
                ? 'অ্যাফিলিয়েট কমিশন পেআউট বর্তমানে সক্রিয় (Active for Verified Completed Orders Only)'
                : 'সুরক্ষা গেট: অ্যাফিলিয়েট কমিশন পেআউট বর্তমানে নিষ্ক্রিয় (Disabled Pending Owner Approval)'}
            </p>
            <p>
              সকল অ্যাফিলিয়েট কমিশন শুধুমাত্র ভেরিফায়েড ও সম্পন্ন (Delivered/Completed) অর্ডারের পর সরাসরি স্পন্সরের Main Wallet-এ ক্রেডিট হয়। শুধুমাত্র রেজিস্ট্রেশন বা অ্যাকাউন্ট তৈরির জন্য কখনোই কোনো কমিশন প্রদান করা হয় না।
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-6">
          {/* 5 Generation Percentage Fields & Toggles */}
          <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                জেনারেশন ১ থেকে ৫ অ্যাফিলিয়েট কমিশন হার (Generation 1–5 Affiliate Percentages)
              </h3>
              <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#064E3B]">
                সক্রিয় মোট কমিশন: {totalEnabledPercent.toFixed(2)}% / সর্বোচ্চ{' '}
                {settings.maxTotalCommissionPercentage}%
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              {genRows.map((row) => {
                const genItem = settings.generations?.[row.gen] || {
                  generation: row.gen,
                  percentage: row.defaultPct,
                  enabled: true,
                };
                const isEnabled = Boolean(genItem.enabled);
                const val = Number(genItem.percentage ?? row.defaultPct);
                return (
                  <div
                    key={row.gen}
                    className={`p-4 rounded-xl border space-y-3 transition-colors ${
                      isEnabled
                        ? 'bg-white border-emerald-300 shadow-2xs'
                        : 'bg-slate-50 border-slate-200 opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-black text-[#064E3B] bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Gen {row.gen}
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isEnabled}
                          onChange={(e) =>
                            setSettings((prev) => ({
                              ...prev,
                              generations: {
                                ...prev.generations,
                                [row.gen]: {
                                  ...genItem,
                                  enabled: e.target.checked,
                                },
                              },
                            }))
                          }
                          className="rounded border-slate-300 text-[#064E3B]"
                        />
                        <span>{isEnabled ? 'সক্রিয়' : 'নিষ্ক্রিয়'}</span>
                      </label>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {row.labelBn}
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max={Math.min(settings.maxSingleGenerationPercentage, row.defaultPct)}
                          value={val}
                          onChange={(e) =>
                            setSettings((prev) => ({
                              ...prev,
                              generations: {
                                ...prev.generations,
                                [row.gen]: {
                                  ...genItem,
                                  percentage: Number(e.target.value),
                                },
                              },
                            }))
                          }
                          className="w-full pr-8 pl-3 py-2 rounded-lg border border-slate-200 font-mono text-sm font-bold text-slate-900 focus:outline-none focus:border-[#064E3B]"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-slate-500">
                          %
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">
                        ডিফল্ট: {row.defaultPct}%
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Calculation Base & Approval Gate Controls */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-900 mb-1">
                  কমিশন হিসাবের ভিত্তি (Commission Calculation Base — ডেলিভারি চার্জ ব্যতীত)
                </label>
                <select
                  value={settings.calculationBase}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      calculationBase: e.target
                        .value as ReferralCommissionSettings['calculationBase'],
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800"
                >
                  <option value="unconfirmed_pending_approval">
                    অনির্ধারিত — বিজনেস ওনার অনুমোদনের অপেক্ষায় (Payouts Disabled)
                  </option>
                  <option value="reseller_net_profit_excluding_delivery">
                    রিসেলার নিট প্রফিট (ডেলিভারি চার্জ ব্যতীত)
                  </option>
                  <option value="product_gross_margin_excluding_delivery">
                    প্রোডাক্ট গ্রস মার্জিন (ডেলিভারি চার্জ ব্যতীত)
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    একক জেনারেশন সর্বোচ্চ সীমা (%)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="5"
                    value={settings.maxSingleGenerationPercentage}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        maxSingleGenerationPercentage: Number(e.target.value) || 5,
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ৫-জেনারেশন সর্বমোট সীমা (%)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="12"
                    value={settings.maxTotalCommissionPercentage}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        maxTotalCommissionPercentage: Number(e.target.value) || 12,
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2.5 border-t md:border-t-0 md:border-l border-slate-200 pt-3 md:pt-0 md:pl-4">
              <p className="font-bold text-slate-900 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#064E3B]" />
                <span>বিজনেস ওনার অনুমোদন ও কমপ্লায়েন্স গেট</span>
              </p>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.businessOwnerApprovedCalculationBase}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      businessOwnerApprovedCalculationBase: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-[#064E3B]"
                />
                <span className="text-slate-700">
                  আমি (Business Owner) অ্যাফিলিয়েট কমিশন হিসাবের ভিত্তি পরীক্ষা ও অনুমোদন করেছি।
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.bangladeshComplianceApprovedByOwner}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      bangladeshComplianceApprovedByOwner: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-[#064E3B]"
                />
                <span className="text-slate-700">
                  বাংলাদেশ ই-কমার্স ও আইনি কমপ্লায়েন্স (শুধুমাত্র ডেলিভারিকৃত পণ্যের বিক্রয় ভিত্তিক, রিক্রুটমেন্ট ফি শূন্য) যাচাই ও অনুমোদিত।
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={settings.payoutsEnabled}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      payoutsEnabled: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-slate-300 text-[#064E3B]"
                />
                <span className="font-bold text-slate-900">
                  ডেলিভারিকৃত অর্ডারের জন্য অ্যাফিলিয়েট কমিশন পেআউট চালু করুন (Enable Affiliate Payouts)
                </span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between flex-wrap gap-3 pt-2 border-t border-slate-100">
            <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#064E3B]" />
              <span>
                সর্বশেষ আপডেট: {settings.updatedByEmail || 'System Default'} ·{' '}
                {settings.updatedAt
                  ? new Date(settings.updatedAt).toLocaleString('bn-BD')
                  : 'ডিফল্ট'}
              </span>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>৫-জেনারেশন সেটিংস সংরক্ষণ করুন</span>
            </button>
          </div>
        </form>
      </div>

      {/* Section 2: Project-Wise Affiliate Commission Settings */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#064E3B]">
              <Layers className="w-4 h-4" />
              <span>Project-Wise Affiliate Commission Engine</span>
            </div>
            <h3 className="font-display text-lg font-bold text-slate-900">
              প্রজেক্ট-ভিত্তিক অ্যাফিলিয়েট কমিশন সেটিংস (Project-Wise Affiliate Rules)
            </h3>
            <p className="text-xs text-slate-600">
              প্ল্যাটফর্মের প্রতিটি প্রকৃত প্রজেক্টের জন্য আলাদাভাবে অ্যাফিলিয়েট কমিশন চালু/বন্ধ, যাচাইযোগ্য স্টেজ, এবং নির্দিষ্ট টাকা (Fixed ৳) বা শতকরা (%) হার নির্ধারণ করুন। সকল কমিশন সরাসরি Main Wallet-এ যুক্ত হয়।
            </p>
          </div>
          <span className="font-mono text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#064E3B] self-start">
            সক্রিয় প্রজেক্ট: {enabledProjectCount} /{' '}
            {AFFILIATE_MANAGED_PROJECTS.filter((p) => p.supported).length}
          </span>
        </div>

        <form onSubmit={handleSaveProjectRules} className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {AFFILIATE_MANAGED_PROJECTS.map((def) => {
              const rule = projectSettings.projects[def.projectId] || {
                projectId: def.projectId,
                enabled: false,
                stage: def.defaultStage,
                commissionType: def.defaultCommissionType,
                value: def.defaultValue,
                updatedAt: '',
              };

              if (!def.supported) {
                return (
                  <div
                    key={def.projectId}
                    className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{def.nameBn}</p>
                        <p className="text-[11px] font-mono text-slate-500">{def.projectId}</p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Unsupported / Disabled</span>
                      </span>
                    </div>
                    <p className="text-xs text-amber-950 leading-relaxed">
                      {def.unsupportedReasonBn}
                    </p>
                  </div>
                );
              }

              return (
                <div
                  key={def.projectId}
                  className={`p-4 rounded-xl border space-y-3 transition-colors ${
                    rule.enabled
                      ? 'bg-white border-emerald-300 shadow-2xs'
                      : 'bg-slate-50/80 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{def.nameBn}</p>
                      <p className="text-[11px] text-slate-500">
                        {def.nameEn} · <span className="font-mono">{def.projectId}</span>
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(rule.enabled)}
                        onChange={(e) =>
                          updateProjectRuleField(def.projectId, {
                            enabled: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded border-slate-300 text-[#064E3B]"
                      />
                      <span className={rule.enabled ? 'text-[#064E3B]' : 'text-slate-500'}>
                        {rule.enabled ? 'চালু (ON)' : 'বন্ধ (OFF)'}
                      </span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        কমিশন স্টেজ (Verified Stage)
                      </label>
                      <select
                        value={rule.stage}
                        onChange={(e) =>
                          updateProjectRuleField(def.projectId, {
                            stage: e.target.value as AffiliateCommissionStage,
                          })
                        }
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800"
                      >
                        {def.availableStages.map((st) => (
                          <option key={st.value} value={st.value}>
                            {st.labelBn}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        কমিশনের ধরন (Type)
                      </label>
                      <select
                        value={rule.commissionType}
                        onChange={(e) =>
                          updateProjectRuleField(def.projectId, {
                            commissionType: e.target.value as AffiliateCommissionType,
                          })
                        }
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800"
                      >
                        <option value="fixed">নির্দিষ্ট টাকা (Fixed Amount ৳)</option>
                        <option value="percentage">শতকরা হার (Percentage %)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {rule.commissionType === 'fixed' ? 'পরিমাণ (৳)' : 'হার (%)'}
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max={rule.commissionType === 'percentage' ? 50 : 100000}
                          value={rule.value}
                          onChange={(e) =>
                            updateProjectRuleField(def.projectId, {
                              value: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full pr-7 pl-2.5 py-2 rounded-lg border border-slate-200 bg-white font-mono font-bold text-slate-900"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-slate-500">
                          {rule.commissionType === 'fixed' ? '৳' : '%'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between flex-wrap gap-3 pt-3 border-t border-slate-100">
            <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#064E3B]" />
              <span>
                প্রজেক্ট কমিশন আপডেট: {projectSettings.updatedByEmail || 'System Default'} ·{' '}
                {projectSettings.updatedAt
                  ? new Date(projectSettings.updatedAt).toLocaleString('bn-BD')
                  : 'ডিফল্ট'}
              </span>
            </div>

            <button
              type="submit"
              disabled={savingProjects}
              className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm cursor-pointer"
            >
              {savingProjects ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>প্রজেক্ট অ্যাফিলিয়েট কমিশন সংরক্ষণ করুন</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

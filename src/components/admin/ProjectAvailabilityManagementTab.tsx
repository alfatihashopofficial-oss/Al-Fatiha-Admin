import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Loader2,
  PauseCircle,
  Power,
  RotateCcw,
  Save,
  Search,
  Store,
  X,
} from 'lucide-react';
import {
  DEFAULT_COMING_SOON_HEADING_BN,
  DEFAULT_COMING_SOON_HEADING_EN,
  DEFAULT_COMING_SOON_MESSAGE_BN,
  DEFAULT_COMING_SOON_MESSAGE_EN,
  DEFAULT_PLATFORM_PROJECT_AVAILABILITY,
  PLATFORM_MANAGED_PROJECTS,
  PlatformManagedProjectDefinition,
  PlatformManagedProjectId,
  PlatformProjectAvailabilityState,
} from '../../shared/platformProjects';
import {
  adminUpdatePlatformProjectAvailability,
  subscribeToPlatformProjectAvailability,
} from '../../services/projectAvailabilityService';

interface ProjectAvailabilityManagementTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback: (type: 'success' | 'error', message: string) => void;
  onOpenStgManagement?: () => void;
}

type StatusFilter = 'all' | 'on' | 'off';

interface MessageDraft {
  headingEn: string;
  headingBn: string;
  messageBn: string;
  messageEn: string;
}

export const ProjectAvailabilityManagementTab: React.FC<
  ProjectAvailabilityManagementTabProps
> = ({ isAuthorizedAdmin, onFeedback, onOpenStgManagement }) => {
  const [availability, setAvailability] = useState<PlatformProjectAvailabilityState>(
    DEFAULT_PLATFORM_PROJECT_AVAILABILITY
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [savingProjectId, setSavingProjectId] =
    useState<PlatformManagedProjectId | null>(null);
  const [editingProjectId, setEditingProjectId] =
    useState<PlatformManagedProjectId | null>(null);
  const [draft, setDraft] = useState<MessageDraft>({
    headingEn: DEFAULT_COMING_SOON_HEADING_EN,
    headingBn: DEFAULT_COMING_SOON_HEADING_BN,
    messageBn: DEFAULT_COMING_SOON_MESSAGE_BN,
    messageEn: DEFAULT_COMING_SOON_MESSAGE_EN,
  });

  useEffect(() => {
    const unsub = subscribeToPlatformProjectAvailability((nextState) => {
      setAvailability(nextState);
    });
    return unsub;
  }, []);

  const summary = useMemo(() => {
    let enabledCount = 0;
    let disabledCount = 0;
    for (const def of PLATFORM_MANAGED_PROJECTS) {
      const entry = availability.projects[def.id];
      if (entry && entry.enabled === false) {
        disabledCount += 1;
      } else {
        enabledCount += 1;
      }
    }
    return {
      total: PLATFORM_MANAGED_PROJECTS.length,
      enabledCount,
      disabledCount,
    };
  }, [availability]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return PLATFORM_MANAGED_PROJECTS.filter((def) => {
      const entry = availability.projects[def.id];
      const isEnabled = entry ? entry.enabled !== false : true;
      if (statusFilter === 'on' && !isEnabled) return false;
      if (statusFilter === 'off' && isEnabled) return false;
      if (!q) return true;
      const haystack = `${def.nameBn} ${def.nameEn} ${def.route} ${def.id} ${def.descriptionBn}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [availability, searchQuery, statusFilter]);

  const handleToggleProject = async (
    def: PlatformManagedProjectDefinition,
    nextEnabled: boolean
  ) => {
    if (!isAuthorizedAdmin) {
      onFeedback('error', 'শুধুমাত্র অনুমোদিত অ্যাডমিন প্রজেক্ট স্ট্যাটাস পরিবর্তন করতে পারবেন।');
      return;
    }
    setSavingProjectId(def.id);
    try {
      const currentEntry = availability.projects[def.id];
      const updated = await adminUpdatePlatformProjectAvailability({
        projectId: def.id,
        enabled: nextEnabled,
        headingEn: currentEntry?.headingEn,
        headingBn: currentEntry?.headingBn,
        messageBn: currentEntry?.messageBn,
        messageEn: currentEntry?.messageEn,
      });
      setAvailability(updated);
      onFeedback(
        'success',
        nextEnabled
          ? `${def.nameEn} (${def.nameBn}) চালু (ON) করা হয়েছে।`
          : `${def.nameEn} (${def.nameBn}) বন্ধ (OFF) করা হয়েছে — ব্যবহারকারীরা এখন Coming Soon স্ক্রিন দেখবেন।`
      );
    } catch (err: any) {
      onFeedback(
        'error',
        err?.message || 'প্রজেক্ট অন/অফ সেটিং সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setSavingProjectId(null);
    }
  };

  const openMessageEditor = (def: PlatformManagedProjectDefinition) => {
    const entry = availability.projects[def.id];
    setEditingProjectId(def.id);
    setDraft({
      headingEn: entry?.headingEn || DEFAULT_COMING_SOON_HEADING_EN,
      headingBn: entry?.headingBn || DEFAULT_COMING_SOON_HEADING_BN,
      messageBn: entry?.messageBn || DEFAULT_COMING_SOON_MESSAGE_BN,
      messageEn: entry?.messageEn || DEFAULT_COMING_SOON_MESSAGE_EN,
    });
  };

  const handleSaveCustomMessage = async (def: PlatformManagedProjectDefinition) => {
    if (!isAuthorizedAdmin) {
      onFeedback('error', 'শুধুমাত্র অনুমোদিত অ্যাডমিন এই বার্তা পরিবর্তন করতে পারবেন।');
      return;
    }
    setSavingProjectId(def.id);
    try {
      const currentEntry = availability.projects[def.id];
      const updated = await adminUpdatePlatformProjectAvailability({
        projectId: def.id,
        enabled: currentEntry ? currentEntry.enabled !== false : true,
        headingEn: draft.headingEn,
        headingBn: draft.headingBn,
        messageBn: draft.messageBn,
        messageEn: draft.messageEn,
      });
      setAvailability(updated);
      setEditingProjectId(null);
      onFeedback('success', `${def.nameEn}-এর Coming Soon বার্তা সফলভাবে সংরক্ষিত হয়েছে।`);
    } catch (err: any) {
      onFeedback('error', err?.message || 'Coming Soon বার্তা সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingProjectId(null);
    }
  };

  const renderProjectRow = (def: PlatformManagedProjectDefinition) => {
    const entry = availability.projects[def.id];
    const isEnabled = entry ? entry.enabled !== false : true;
    const isSaving = savingProjectId === def.id;
    const isEditing = editingProjectId === def.id;

    return (
      <div
        key={def.id}
        className="rounded-2xl bg-white border border-slate-200/90 p-4 sm:p-5 transition-colors hover:border-slate-300"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h3 className="text-sm sm:text-base font-bold text-slate-950">
                {def.nameEn}
              </h3>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-sm font-semibold text-slate-700">{def.nameBn}</span>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              {def.descriptionBn}
            </p>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[11px] text-slate-500">
              <span className="font-mono text-slate-600">{def.route}</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  isEnabled ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {isEnabled ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{isEnabled ? 'চালু (ON — Live)' : 'বন্ধ (OFF — Coming Soon)'}</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                isEditing ? setEditingProjectId(null) : openMessageEditor(def)
              }
              disabled={isSaving}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              {isEditing ? (
                <>
                  <X className="w-3.5 h-3.5" />
                  <span>বন্ধ করুন</span>
                </>
              ) : (
                <>
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>মেসেজ এডিট</span>
                </>
              )}
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={isEnabled}
              aria-label={`${def.nameEn} (${def.nameBn}) ${isEnabled ? 'ON' : 'OFF'}`}
              disabled={isSaving || !isAuthorizedAdmin}
              onClick={() => void handleToggleProject(def, !isEnabled)}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                isEnabled
                  ? 'bg-[#064E3B] hover:bg-[#04281E] text-white'
                  : 'bg-amber-600 hover:bg-amber-700 text-white'
              }`}
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Power className="w-4 h-4" />
              )}
              <span>{isEnabled ? 'ON (চালু)' : 'OFF (বন্ধ)'}</span>
            </button>
          </div>
        </div>

        {/* Optional Per-Project Coming Soon Message Editor */}
        {isEditing && (
          <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  English Heading
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={draft.headingEn}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, headingEn: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-hidden focus:border-[#064E3B]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  বাংলা শিরোনাম (Bangla Heading)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={draft.headingBn}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, headingBn: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-hidden focus:border-[#064E3B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  বাংলা বার্তা (Supporting Message BN)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={draft.messageBn}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, messageBn: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-hidden focus:border-[#064E3B]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  English Message (Supporting Message EN)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={draft.messageEn}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, messageEn: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-hidden focus:border-[#064E3B]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    headingEn: DEFAULT_COMING_SOON_HEADING_EN,
                    headingBn: DEFAULT_COMING_SOON_HEADING_BN,
                    messageBn: DEFAULT_COMING_SOON_MESSAGE_BN,
                    messageEn: DEFAULT_COMING_SOON_MESSAGE_EN,
                  })
                }
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>ডিফল্ট টেক্সট</span>
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveCustomMessage(def)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>বার্তা সংরক্ষণ করুন</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const catalogProjects = filteredProjects.filter((p) => p.group === 'catalog_learning');
  const serviceProjects = filteredProjects.filter(
    (p) => p.group === 'services_marketplace'
  );

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="rounded-2xl bg-white border border-slate-200/90 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-950 tracking-tight">
              গ্লোবাল প্রজেক্ট অন/অফ কন্ট্রোল (Project ON/OFF Controls)
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 max-w-2xl leading-relaxed">
              প্রতিটি প্রজেক্ট আলাদাভাবে চালু (ON) বা বন্ধ (OFF) করুন। কোনো প্রজেক্ট OFF করলে এর ডেটা, অর্ডার বা হিস্ট্রি নষ্ট হবে না—ব্যবহারকারীরা শুধু একটি সুন্দর Coming Soon স্ক্রিন দেখবেন।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm tabular-nums shrink-0">
            <div>
              <span className="text-slate-500 block text-[11px]">মোট প্রজেক্ট</span>
              <span className="text-lg font-extrabold text-slate-900">
                {summary.total}
              </span>
            </div>
            <div className="h-8 w-px bg-slate-200" aria-hidden="true" />
            <div>
              <span className="text-emerald-700 block text-[11px] font-semibold">
                চালু (ON)
              </span>
              <span className="text-lg font-extrabold text-emerald-700">
                {summary.enabledCount}
              </span>
            </div>
            <div className="h-8 w-px bg-slate-200" aria-hidden="true" />
            <div>
              <span className="text-amber-700 block text-[11px] font-semibold">
                বন্ধ (OFF)
              </span>
              <span className="text-lg font-extrabold text-amber-700">
                {summary.disabledCount}
              </span>
            </div>
          </div>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="প্রজেক্টের নাম বা রুট দিয়ে খুঁজুন..."
              className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-[#064E3B]"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 self-start">
            {(
              [
                { id: 'all', label: `সব (${summary.total})` },
                { id: 'on', label: `চালু (${summary.enabledCount})` },
                { id: 'off', label: `বন্ধ (${summary.disabledCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors tabular-nums ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-950 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Group 1: Services & Marketplace Projects */}
      {serviceProjects.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs sm:text-sm font-bold text-slate-700 px-1">
            সার্ভিস ও মার্কেটপ্লেস প্রজেক্টসমূহ ({serviceProjects.length})
          </h3>
          <div className="grid grid-cols-1 gap-3">
            {serviceProjects.map(renderProjectRow)}
          </div>
        </div>
      )}

      {/* Group 2: Storefront & Learning Projects */}
      {catalogProjects.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs sm:text-sm font-bold text-slate-700 px-1">
            প্রোডাক্ট ক্যাটালগ ও লার্নিং প্রজেক্টসমূহ ({catalogProjects.length})
          </h3>
          <div className="grid grid-cols-1 gap-3">
            {catalogProjects.map(renderProjectRow)}
          </div>
        </div>
      )}

      {filteredProjects.length === 0 && (
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
          আপনার ফিল্টার অনুযায়ী কোনো প্রজেক্ট পাওয়া যায়নি।
        </div>
      )}

      {/* Explicit STG Separation Notice (Preserves STG's dedicated 3-section controls) */}
      <div className="rounded-2xl bg-[#FFFBEB] border border-amber-200/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-white border border-amber-200 text-[#c42100] flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <h4 className="text-sm font-bold text-slate-900">
              STG-এর তিনটি প্রজেক্ট (STG Regular, STG মাসের বাজার, STG Wholesale) আলাদাভাবে নিয়ন্ত্রিত
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              STG-এর নিজস্ব ডেডিকেটেড অন/অফ ও কাস্টম Coming Soon ব্যবস্থা সম্পূর্ণ অক্ষুণ্ণ রাখা হয়েছে। সেগুলো STG ম্যানেজমেন্ট ট্যাব থেকেই নিয়ন্ত্রণ করুন।
            </p>
          </div>
        </div>
        {onOpenStgManagement && (
          <button
            type="button"
            onClick={onOpenStgManagement}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-white border border-amber-300 hover:bg-amber-50 text-slate-900 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            STG ম্যানেজমেন্ট খুলুন
          </button>
        )}
      </div>
    </div>
  );
};

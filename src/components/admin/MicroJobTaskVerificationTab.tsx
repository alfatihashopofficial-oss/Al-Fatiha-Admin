import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  User,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatAutoApproveCountdown,
  formatPoishaAsBdt,
  type AdminMicroJobClaimSubmissionView,
  type MicroJobClaimStatus,
  type MicroJobClaimVerificationSummary,
} from '../../types/microJob';
import {
  adminApproveMicroJobClaim,
  adminRejectMicroJobClaim,
  adminResolveMicroJobClaimPayout,
  adminRunMicroJobAutoApprovalSweep,
  fetchAdminMicroJobClaims,
  fetchAdminMicroJobSystemStatus,
  type AdminMicroJobClaimFilter,
  type AdminMicroJobSystemStatus,
} from '../../services/microJobService';
import { useBanglaLanguage } from '../../hooks/useBanglaLanguage';

interface MicroJobTaskVerificationTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

function formatDateTime(iso: string | undefined, isBangla: boolean): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(isBangla ? 'bn-BD' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function getVerificationStatusMeta(
  status: MicroJobClaimStatus,
  isBangla: boolean
): {
  label: string;
  toneClass: string;
  dotClass: string;
} {
  switch (status) {
    case 'paid':
      return {
        label: isBangla ? 'অনুমোদিত ও পরিশোধিত' : 'Approved & Paid',
        toneClass: 'text-emerald-900 bg-emerald-100 border-emerald-300',
        dotClass: 'bg-emerald-600',
      };
    case 'verified_pending_payout':
      return {
        label: isBangla ? 'অনুমোদিত (পেআউট অপেক্ষমাণ)' : 'Approved (Payout Pending)',
        toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200',
        dotClass: 'bg-emerald-500',
      };
    case 'rejected':
      return {
        label: isBangla ? 'বাতিল' : 'Rejected',
        toneClass: 'text-rose-800 bg-rose-50 border-rose-200',
        dotClass: 'bg-rose-500',
      };
    case 'submitted_pending_verification':
    default:
      return {
        label: isBangla ? 'অপেক্ষমাণ' : 'Pending Verification',
        toneClass: 'text-amber-900 bg-amber-50 border-amber-200',
        dotClass: 'bg-amber-500',
      };
  }
}

export const MicroJobTaskVerificationTab: React.FC<MicroJobTaskVerificationTabProps> = ({
  isAuthorizedAdmin,
  onFeedback,
}) => {
  const isBangla = useBanglaLanguage();
  const t = useCallback((bn: string, en: string) => (isBangla ? bn : en), [isBangla]);

  const [statusFilter, setStatusFilter] = useState<AdminMicroJobClaimFilter>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [submissions, setSubmissions] = useState<AdminMicroJobClaimSubmissionView[]>([]);
  const [summary, setSummary] = useState<MicroJobClaimVerificationSummary | null>(null);
  const [systemStatus, setSystemStatus] = useState<AdminMicroJobSystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [isRunningSweep, setIsRunningSweep] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [inspectItem, setInspectItem] = useState<AdminMicroJobClaimSubmissionView | null>(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);

  const [rejectTarget, setRejectTarget] = useState<AdminMicroJobClaimSubmissionView | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadSubmissions = useCallback(
    async (forceRefresh = false) => {
      if (!isAuthorizedAdmin) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const [res, sysRes] = await Promise.all([
          fetchAdminMicroJobClaims({ status: statusFilter, forceRefresh }),
          fetchAdminMicroJobSystemStatus(),
        ]);
        if (!res.ok) {
          setErrorMsg(
            res.messageBn || t('টাস্ক প্রমাণের তালিকা লোড করা যায়নি।', 'Failed to load task proofs.')
          );
          setSubmissions([]);
          return;
        }
        setSubmissions(res.submissions);
        if (res.summary) setSummary(res.summary);
        if (sysRes.ok && sysRes.status) setSystemStatus(sysRes.status);
      } finally {
        setLoading(false);
      }
    },
    [isAuthorizedAdmin, statusFilter, t]
  );

  useEffect(() => {
    void loadSubmissions(false);
  }, [loadSubmissions]);

  const filteredSubmissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return submissions;
    return submissions.filter(
      (item) =>
        item.claimId.toLowerCase().includes(q) ||
        item.jobId.toLowerCase().includes(q) ||
        String(item.numericJobId).includes(q) ||
        item.jobTitle.toLowerCase().includes(q) ||
        item.workerName.toLowerCase().includes(q) ||
        item.workerUid.toLowerCase().includes(q) ||
        item.workerEmail.toLowerCase().includes(q) ||
        (item.walletTxnId || '').toLowerCase().includes(q) ||
        item.proofText.toLowerCase().includes(q)
    );
  }, [submissions, searchQuery]);

  const handleApprove = async (item: AdminMicroJobClaimSubmissionView) => {
    if (actionBusyId) return;
    setActionBusyId(item.claimId);
    try {
      const res = await adminApproveMicroJobClaim(item.claimId);
      if (!res.ok) {
        onFeedback('error', res.messageBn || t('প্রমাণ অনুমোদন করা যায়নি।', 'Could not approve proof.'));
        return;
      }
      onFeedback(
        'success',
        res.messageBn || t(`প্রমাণ ${item.claimId} অনুমোদিত হয়েছে।`, `Proof ${item.claimId} approved.`)
      );
      if (inspectItem && inspectItem.claimId === item.claimId && res.claim) {
        setInspectItem({ ...inspectItem, ...res.claim });
      }
      await loadSubmissions(true);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || actionBusyId) return;
    const trimmed = rejectReason.trim();
    if (trimmed.length < 3) {
      onFeedback(
        'error',
        t('বাতিল করার জন্য কমপক্ষে ৩ অক্ষরের কারণ লিখুন।', 'Enter a rejection reason (at least 3 chars).')
      );
      return;
    }

    setActionBusyId(rejectTarget.claimId);
    try {
      const res = await adminRejectMicroJobClaim(rejectTarget.claimId, trimmed);
      if (!res.ok) {
        onFeedback('error', res.messageBn || t('প্রমাণ বাতিল করা যায়নি।', 'Could not reject proof.'));
        return;
      }
      onFeedback(
        'success',
        res.messageBn || t(`প্রমাণ ${rejectTarget.claimId} বাতিল হয়েছে।`, `Proof ${rejectTarget.claimId} rejected.`)
      );
      if (inspectItem && inspectItem.claimId === rejectTarget.claimId && res.claim) {
        setInspectItem({ ...inspectItem, ...res.claim });
      }
      setRejectTarget(null);
      setRejectReason('');
      await loadSubmissions(true);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRunAutoApprovalSweep = async () => {
    if (isRunningSweep) return;
    setIsRunningSweep(true);
    try {
      const res = await adminRunMicroJobAutoApprovalSweep(100);
      if (!res.ok) {
        onFeedback(
          'error',
          res.messageBn || t('২৪ ঘণ্টার অটো-অ্যাপ্রুভাল চালানো যায়নি।', 'Failed to run 24h auto-approval sweep.')
        );
        return;
      }
      onFeedback(
        'success',
        res.messageBn ||
          t(
            `অটো-অ্যাপ্রুভাল সম্পন্ন: ${res.approvedCount ?? 0}টি অনুমোদিত।`,
            `Auto-approval sweep finished: ${res.approvedCount ?? 0} approved.`
          )
      );
      await loadSubmissions(true);
    } finally {
      setIsRunningSweep(false);
    }
  };

  const handleRetryPayout = async (item: AdminMicroJobClaimSubmissionView) => {
    if (actionBusyId) return;
    setActionBusyId(item.claimId);
    try {
      const res = await adminResolveMicroJobClaimPayout(item.claimId);
      if (!res.ok) {
        onFeedback(
          'error',
          res.messageBn || t('পেআউট রিট্রাই করা যায়নি।', 'Could not resolve payout.')
        );
        return;
      }
      onFeedback(
        'success',
        res.messageBn || t('পেআউট সফলভাবে সম্পন্ন হয়েছে।', 'Payout resolved successfully.')
      );
      if (inspectItem && inspectItem.claimId === item.claimId && res.claim) {
        setInspectItem({ ...inspectItem, ...res.claim });
      }
      await loadSubmissions(true);
    } finally {
      setActionBusyId(null);
    }
  };

  if (!isAuthorizedAdmin) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-600 mx-auto" />
        <h3 className="font-bold text-slate-900">
          {t('সুপার অ্যাডমিন অনুমোদন প্রয়োজন', 'Super Admin Authorization Required')}
        </h3>
        <p className="text-xs text-slate-600">
          {t(
            'শুধুমাত্র যাচাইকৃত সুপার অ্যাডমিনরা টাস্ক প্রমাণ রিভিউ ও পেআউট ব্যবস্থাপনা করতে পারবেন।',
            'Only verified Super Admins may review submitted task proofs and manage payouts.'
          )}
        </p>
      </div>
    );
  }

  const filterTabs: Array<{ id: AdminMicroJobClaimFilter; label: string; count?: number }> = [
    { id: 'pending', label: t('অপেক্ষমাণ', 'Pending'), count: summary?.pendingCount },
    { id: 'approved', label: t('অনুমোদিত', 'Approved'), count: summary?.approvedCount },
    { id: 'paid', label: t('পরিশোধিত', 'Paid'), count: summary?.paidCount },
    {
      id: 'payout_failed',
      label: t('পেআউট ব্যর্থ', 'Payout Failed'),
      count: summary?.payoutFailedCount,
    },
    {
      id: 'auto_approved',
      label: t('অটো-অ্যাপ্রুভড (২৪ ঘণ্টা)', 'Auto-Approved (24h)'),
      count: summary?.autoApprovedCount,
    },
    { id: 'rejected', label: t('বাতিল', 'Rejected'), count: summary?.rejectedCount },
    { id: 'all', label: t('সকল প্রমাণ', 'All'), count: summary?.totalSubmittedCount },
  ];

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-amber-600 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {t('মাইক্রো জব টাস্ক প্রমাণ ও পেআউট ভেরিফিকেশন', 'Micro Job Task Verification & Payout Oversight')}
            </h2>
          </div>
          <p className="text-xs text-slate-600">
            {t(
              'কর্মীদের জমা দেওয়া প্রমাণ, স্ক্রিনশট, ২৪ ঘণ্টার অটো-অ্যাপ্রুভাল এবং পেআউট ট্রানজেকশন পর্যবেক্ষণ করুন।',
              'Review worker proof submissions, monitor 24-hour auto-approvals, and resolve exceptional payout retries.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isRunningSweep}
            onClick={() => void handleRunAutoApprovalSweep()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 text-slate-950 text-xs font-extrabold transition-colors"
          >
            {isRunningSweep ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>{t('২৪ ঘণ্টা অটো-অ্যাপ্রুভাল চালান', 'Run 24h Auto-Approval Sweep')}</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadSubmissions(true)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-60 text-amber-300 text-xs font-bold transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('রিফ্রেশ', 'Refresh')}</span>
          </button>
        </div>
      </div>

      {/* Explicit 24-Hour Unconditional Auto-Approval Policy & Financial Risk Notice (PART 6 & 11) */}
      <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 text-xs text-amber-950 space-y-1.5">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold">
              {t(
                '২৪ ঘণ্টার শর্তহীন অটো-অ্যাপ্রুভাল নীতি ও আর্থিক ঝুঁকি সতর্কতা',
                '24-Hour Unconditional Auto-Approval Policy & Financial Risk Notice'
              )}
            </div>
            <p className="leading-relaxed">
              {t(
                'জমা দেওয়ার ২৪ ঘণ্টা পার হলে এবং আগে থেকে Approve/Reject না হয়ে থাকলে সার্ভার শর্তহীনভাবে প্রমাণটি অনুমোদন করে। এর ফলে ভুয়া বা নিম্নমানের প্রমাণও ২৪ ঘণ্টার মধ্যে রিজেক্ট না হলে অনুমোদিত হতে পারে — তাই সন্দেহজনক জব দ্রুত Pause করুন এবং সময়মতো রিভিউ করুন।',
                'Any pending submission older than 24 hours (server clock) is unconditionally auto-approved if not manually reviewed first. Unreviewed low-quality or spam proofs carry direct payout exposure if auto-payouts are enabled — review promptly or pause suspicious jobs.'
              )}
            </p>
            {systemStatus && (
              <div className="pt-1 font-semibold text-slate-900">
                {systemStatus.autoPayoutSafetyLockActive
                  ? t(
                      'বর্তমান অবস্থা: অটো-ওয়ালেট পেআউট সেফটি লক সক্রিয় রয়েছে (অনুমোদিত কাজ verified_pending_payout হিসেবে সংরক্ষিত হবে, লাইভ ওয়ালেট অটো-ক্রেডিট বন্ধ)।',
                      'Current Safety State: Live Auto-Payout Safety Lock is ACTIVE (approved claims stay verified_pending_payout until explicitly enabled in production).'
                    )
                  : t(
                      'বর্তমান অবস্থা: অটো-ওয়ালেট পেআউট সক্রিয় রয়েছে।',
                      'Current Safety State: Automatic worker wallet payouts are ENABLED.'
                    )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{t('অপেক্ষমাণ', 'Pending')}</div>
            <div className="mt-1 text-xl font-extrabold font-mono text-amber-700">
              {summary.pendingCount}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{t('অনুমোদিত', 'Approved')}</div>
            <div className="mt-1 text-xl font-extrabold font-mono text-emerald-700">
              {summary.approvedCount}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{t('পরিশোধিত', 'Paid')}</div>
            <div className="mt-1 text-xl font-extrabold font-mono text-emerald-800">
              {summary.paidCount}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{t('অটো-অ্যাপ্রুভড', 'Auto (24h)')}</div>
            <div className="mt-1 text-xl font-extrabold font-mono text-sky-700">
              {summary.autoApprovedCount}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{t('পেআউট ব্যর্থ', 'Payout Failed')}</div>
            <div className="mt-1 text-xl font-extrabold font-mono text-rose-700">
              {summary.payoutFailedCount}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{t('বাতিল', 'Rejected')}</div>
            <div className="mt-1 text-xl font-extrabold font-mono text-rose-600">
              {summary.rejectedCount}
            </div>
          </div>
        </div>
      )}

      {/* Filter Bar + Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist">
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold transition-colors inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-slate-950 text-amber-300'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                      active ? 'bg-white/15 text-amber-200' : 'bg-white text-slate-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('Claim ID, Job ID, কর্মী বা Txn খুঁজুন...', 'Search claim, job, worker, or txn...')}
            className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-amber-500"
          />
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadSubmissions(true)}
            className="font-bold underline shrink-0"
          >
            {t('আবার চেষ্টা', 'Retry')}
          </button>
        </div>
      )}

      {/* Submissions Queue */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-amber-600 mx-auto" />
          <p className="text-xs text-slate-500">{t('টাস্ক প্রমাণের তালিকা লোড হচ্ছে...', 'Loading submissions...')}</p>
        </div>
      ) : filteredSubmissions.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <FileText className="w-8 h-8 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">
            {t('কোনো টাস্ক প্রমাণ পাওয়া যায়নি', 'No submissions found')}
          </h3>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredSubmissions.map((item) => {
            const st = getVerificationStatusMeta(item.status, isBangla);
            const isBusy = actionBusyId === item.claimId;
            const isPending = item.status === 'submitted_pending_verification';
            const gallery =
              item.proofImages && item.proofImages.length > 0
                ? item.proofImages
                : item.proofImageUrl
                  ? [item.proofImageUrl]
                  : [];

            return (
              <div
                key={item.claimId}
                className="bg-white rounded-2xl border border-slate-200 hover:border-slate-300 p-4 sm:p-5 transition-colors space-y-3.5"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border font-bold ${st.toneClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${st.dotClass}`} />
                        {st.label}
                      </span>
                      {item.autoApproved && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 font-bold">
                          {t('অটো-অ্যাপ্রুভড (২৪ ঘণ্টা)', 'Auto-Approved (24h)')}
                        </span>
                      )}
                      {item.payoutStatus === 'payout_failed_retry_required' && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 font-bold">
                          {t('পেআউট রিট্রাই প্রয়োজন', 'Payout Retry Needed')}
                        </span>
                      )}
                      <span className="font-mono text-slate-800 font-semibold">
                        {item.claimId}
                      </span>
                      <span className="font-mono text-slate-600">
                        #{item.numericJobId}
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Clock className="w-3 h-3" />
                        {formatDateTime(item.submittedAt || item.updatedAt, isBangla)}
                      </span>
                    </div>

                    <h3 className="text-sm sm:text-base font-bold text-slate-900 break-words">
                      {item.jobTitle}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        {item.workerName || t('কর্মী', 'Worker')}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        UID: {item.workerUid}
                      </span>
                      {item.workerEmail && (
                        <span className="text-[11px] text-slate-500">{item.workerEmail}</span>
                      )}
                    </div>
                  </div>

                  <div className="lg:text-right shrink-0 flex lg:flex-col items-baseline lg:items-end justify-between border-t lg:border-t-0 pt-2 lg:pt-0 border-slate-100">
                    <div className="text-[11px] text-slate-500">{t('পুরস্কার', 'Reward')}</div>
                    <div className="text-lg font-extrabold font-mono text-emerald-700 tabular-nums">
                      ৳{formatPoishaAsBdt(item.rewardPerTaskPoisha)}
                    </div>
                  </div>
                </div>

                {isPending && item.autoApproveAt && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-950 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>{formatAutoApproveCountdown(item.autoApproveAt, nowMs, isBangla).label}</span>
                  </div>
                )}

                {/* Proof Content + Multi-Screenshot Gallery */}
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
                  <p className="text-xs sm:text-sm text-slate-900 whitespace-pre-wrap break-words line-clamp-3">
                    {item.proofText || '—'}
                  </p>

                  {gallery.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {gallery.map((img, i) => (
                        <button
                          key={`${item.claimId}-img-${i}`}
                          type="button"
                          onClick={() => setLightboxImageUrl(img)}
                          className="group relative w-20 h-20 rounded-lg overflow-hidden border border-slate-200 bg-white shrink-0"
                        >
                          <img
                            src={img}
                            alt={`Proof ${i + 1}`}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <span className="absolute bottom-1 right-1 p-1 rounded bg-slate-900/75 text-white">
                            <ImageIcon className="w-3 h-3" />
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    {item.jobLink && (
                      <a
                        href={item.jobLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{t('টাস্ক লিঙ্ক', 'Task Link')}</span>
                      </a>
                    )}
                    {item.proofUrl && (
                      <a
                        href={item.proofUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{t('প্রুফ লিঙ্ক', 'Proof Link')}</span>
                      </a>
                    )}
                  </div>
                </div>

                {item.walletTxnId && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold">
                      <Wallet className="w-3.5 h-3.5" />
                      <span>{t('ওয়ালেট পেআউট সম্পন্ন', 'Wallet Payout Credited')}</span>
                    </span>
                    <span className="font-mono text-[11px]">{item.walletTxnId}</span>
                  </div>
                )}

                {item.payoutError && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-900">
                    <strong>{t('পেআউট ত্রুটি:', 'Payout Error:')}</strong> {item.payoutError}
                  </div>
                )}

                {item.status === 'rejected' && item.rejectionReason && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-900">
                    <strong>{t('বাতিলের কারণ:', 'Rejection Reason:')}</strong>{' '}
                    {item.rejectionReason}
                  </div>
                )}

                {/* Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setInspectItem(item)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{t('সম্পূর্ণ বিবরণ ও অডিট', 'View Full Details')}</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.payoutStatus === 'payout_failed_retry_required' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRetryPayout(item)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        <span>{t('পেআউট পুনরায় চেষ্টা', 'Retry Payout')}</span>
                      </button>
                    )}

                    {isPending && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectReason('');
                          }}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 disabled:opacity-50 text-xs font-bold"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{t('বাতিল', 'Reject')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApprove(item)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 text-xs font-bold"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>{t('অনুমোদন', 'Approve')}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Inspect Full Details Modal */}
      {inspectItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-5"
          onClick={() => setInspectItem(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-white border-b border-slate-100 px-5 py-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-mono text-slate-500">
                  {inspectItem.claimId}
                </div>
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {inspectItem.jobTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                <div>
                  <div className="text-slate-500">{t('স্ট্যাটাস', 'Status')}</div>
                  <div className="mt-1 font-bold text-slate-900">
                    {getVerificationStatusMeta(inspectItem.status, isBangla).label}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t('পুরস্কার', 'Reward')}</div>
                  <div className="mt-1 font-mono font-extrabold text-emerald-700 text-sm">
                    ৳{formatPoishaAsBdt(inspectItem.rewardPerTaskPoisha)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t('রিভিউয়ার', 'Reviewed By')}</div>
                  <div className="mt-1 font-semibold text-slate-900">
                    {inspectItem.reviewedByRole || '—'}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <span className="text-slate-500 block">{t('কর্মীর নাম', 'Worker Name')}</span>
                  <span className="font-semibold text-slate-900">{inspectItem.workerName || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">{t('কর্মী UID', 'Worker UID')}</span>
                  <span className="font-mono text-slate-900 break-all">{inspectItem.workerUid}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">{t('জব মালিক', 'Job Owner')}</span>
                  <span className="text-slate-900">
                    {inspectItem.resellerName || '—'} ({inspectItem.resellerUid})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">{t('ওয়ালেট Txn', 'Wallet Txn ID')}</span>
                  <span className="font-mono text-slate-900">{inspectItem.walletTxnId || '—'}</span>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-3">
                <p className="text-sm text-slate-900 whitespace-pre-wrap break-words">
                  {inspectItem.proofText || '—'}
                </p>
                {((inspectItem.proofImages && inspectItem.proofImages.length > 0) ||
                  inspectItem.proofImageUrl) && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(inspectItem.proofImages?.length
                      ? inspectItem.proofImages
                      : [inspectItem.proofImageUrl]
                    ).map((src, i) => (
                      <img
                        key={`inspect-img-${i}`}
                        src={src}
                        alt={`Proof ${i + 1}`}
                        onClick={() => setLightboxImageUrl(src)}
                        className="aspect-square rounded-xl border border-slate-200 cursor-zoom-in object-cover bg-white"
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Audit Trail */}
              <div className="space-y-2">
                <h4 className="font-bold text-slate-900 text-xs uppercase">
                  {t(`অডিট হিস্ট্রি (${inspectItem.auditHistory.length})`, `Audit Trail (${inspectItem.auditHistory.length})`)}
                </h4>
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {inspectItem.auditHistory.map((entry, idx) => (
                    <div
                      key={`${entry.at}-${idx}`}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                    >
                      <div>
                        <span className="font-mono font-bold text-slate-900 uppercase text-[11px]">
                          {entry.action}
                        </span>
                        <span className="text-slate-500 ml-2">
                          {entry.actorEmail || entry.actorUid}
                        </span>
                        {entry.note && <div className="text-slate-700 mt-0.5">{entry.note}</div>}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 shrink-0">
                        {formatDateTime(entry.at, isBangla)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setRejectTarget(null)}
        >
          <form
            onSubmit={handleConfirmReject}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {t('টাস্ক প্রমাণ বাতিল করুন', 'Reject Task Proof')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">{rejectTarget.claimId}</p>
              </div>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800">
                {t('বাতিলের কারণ লিখুন *', 'Rejection Reason (visible to worker) *')}
              </label>
              <textarea
                required
                minLength={3}
                maxLength={500}
                rows={4}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t(
                  'যেমন: স্ক্রিনশট অস্পষ্ট বা নির্দেশনার সাথে মেলেনি...',
                  'e.g. Proof screenshot does not match task instructions...'
                )}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                {t('ফিরে যান', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={actionBusyId === rejectTarget.claimId || rejectReason.trim().length < 3}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>{t('নিশ্চিত বাতিল', 'Confirm Reject')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Lightbox */}
      {lightboxImageUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/90 flex items-center justify-center p-4"
          onClick={() => setLightboxImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImageUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImageUrl}
            alt="Full proof screenshot"
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};

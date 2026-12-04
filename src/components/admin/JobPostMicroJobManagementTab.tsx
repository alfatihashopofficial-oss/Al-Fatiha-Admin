import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  Eye,
  History,
  Loader2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  MICRO_JOB_COMPANY_CHARGE_PERCENT,
  calculateMicroJobBudgetBreakdown,
  formatPoishaAsBdt,
  sanitizeMicroJobHtml,
  type MicroJobAdminSummary,
  type MicroJobRecord,
  type MicroJobStatus,
} from '../../types/microJob';
import {
  adminApproveMicroJob,
  adminDeleteMicroJob,
  adminEditMicroJob,
  adminRejectMicroJob,
  adminToggleMicroJobPause,
  adminVerifyManualJobPayment,
  fetchAdminMicroJobSystemStatus,
  fetchAdminMicroJobs,
  type AdminMicroJobSystemStatus,
} from '../../services/microJobService';
import { useBanglaLanguage } from '../../hooks/useBanglaLanguage';

interface JobPostMicroJobManagementTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

type AdminFilterTab =
  | 'manual_payment_pending'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'paused'
  | 'completed'
  | 'all';

const STATUS_BADGE_MAP: Record<
  MicroJobStatus,
  { labelBn: string; labelEn: string; toneClass: string }
> = {
  pending: {
    labelBn: 'অপেক্ষমাণ',
    labelEn: 'Pending',
    toneClass: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  approved: {
    labelBn: 'সক্রিয়',
    labelEn: 'Approved',
    toneClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  rejected: {
    labelBn: 'বাতিল',
    labelEn: 'Rejected',
    toneClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  paused: {
    labelBn: 'বিরতিতে',
    labelEn: 'Paused',
    toneClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  completed: {
    labelBn: 'সম্পন্ন',
    labelEn: 'Completed',
    toneClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
};

function formatDateTime(iso: string | undefined, isBangla: boolean): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(isBangla ? 'bn-BD' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const JobPostMicroJobManagementTab: React.FC<JobPostMicroJobManagementTabProps> = ({
  isAuthorizedAdmin,
  onFeedback,
}) => {
  const isBangla = useBanglaLanguage();
  const t = useCallback((bn: string, en: string) => (isBangla ? bn : en), [isBangla]);

  const [filterTab, setFilterTab] = useState<AdminFilterTab>('pending');
  const [jobs, setJobs] = useState<MicroJobRecord[]>([]);
  const [summary, setSummary] = useState<MicroJobAdminSummary | null>(null);
  const [systemStatus, setSystemStatus] = useState<AdminMicroJobSystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  // Reject Modal state
  const [rejectTarget, setRejectTarget] = useState<MicroJobRecord | null>(null);
  const [rejectMode, setRejectMode] = useState<'job' | 'manual_payment'>('job');
  const [rejectReason, setRejectReason] = useState('');
  const [previewScreenshotUrl, setPreviewScreenshotUrl] = useState<string | null>(null);

  // Edit Modal state
  const [editTarget, setEditTarget] = useState<MicroJobRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editLink, setEditLink] = useState('');
  const [editDescriptionHtml, setEditDescriptionHtml] = useState('');
  const [editProofInstructions, setEditProofInstructions] = useState('');
  const [editBudget, setEditBudget] = useState('');
  const [editReward, setEditReward] = useState('');
  const [editLimit, setEditLimit] = useState('');
  const [editNote, setEditNote] = useState('');

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<MicroJobRecord | null>(null);

  // Audit log drawer
  const [expandedAuditJobId, setExpandedAuditJobId] = useState<string | null>(null);

  const loadAdminJobs = useCallback(
    async (forceRefresh = false) => {
      if (!isAuthorizedAdmin) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const [jobsRes, sysRes] = await Promise.all([
          fetchAdminMicroJobs({ status: 'all', forceRefresh }),
          fetchAdminMicroJobSystemStatus(),
        ]);
        if (!jobsRes.ok) {
          setErrorMsg(
            jobsRes.messageBn || t('জব পোস্ট তালিকা লোড করা যায়নি।', 'Failed to load job posts.')
          );
          return;
        }
        setJobs(jobsRes.jobs);
        setSummary(jobsRes.summary || null);
        if (sysRes.ok && sysRes.status) {
          setSystemStatus(sysRes.status);
        }
      } finally {
        setLoading(false);
      }
    },
    [isAuthorizedAdmin, t]
  );

  useEffect(() => {
    void loadAdminJobs(false);
  }, [loadAdminJobs]);

  const pendingManualPaymentCount = useMemo(
    () =>
      jobs.filter(
        (job) =>
          job.paymentMode === 'manual' &&
          job.status === 'pending' &&
          job.manualPaymentStatus !== 'approved' &&
          job.paymentStatus !== 'manual_payment_verified'
      ).length,
    [jobs]
  );

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (filterTab === 'manual_payment_pending') {
        const isPendingManual =
          job.paymentMode === 'manual' &&
          job.status === 'pending' &&
          job.manualPaymentStatus !== 'approved' &&
          job.paymentStatus !== 'manual_payment_verified';
        if (!isPendingManual) return false;
      } else if (filterTab !== 'all' && job.status !== filterTab) {
        return false;
      }
      if (!q) return true;
      return (
        job.title.toLowerCase().includes(q) ||
        job.jobId.toLowerCase().includes(q) ||
        String(job.numericJobId).includes(q) ||
        job.resellerName.toLowerCase().includes(q) ||
        job.resellerUid.toLowerCase().includes(q) ||
        job.resellerEmail.toLowerCase().includes(q) ||
        (job.paymentInvoiceId || '').toLowerCase().includes(q) ||
        (job.manualTransactionId || '').toLowerCase().includes(q)
      );
    });
  }, [jobs, filterTab, searchQuery]);

  const handleVerifyManualPaymentApprove = async (job: MicroJobRecord) => {
    if (busyJobId) return;
    setBusyJobId(job.jobId);
    try {
      const res = await adminVerifyManualJobPayment(job.jobId, 'approve');
      if (!res.ok) {
        onFeedback(
          'error',
          res.messageBn || t('ম্যানুয়াল পেমেন্ট অনুমোদন ব্যর্থ হয়েছে।', 'Failed to approve manual payment.')
        );
        return;
      }
      onFeedback(
        'success',
        res.messageBn ||
          t(
            `জব #${job.numericJobId}-এর ম্যানুয়াল পেমেন্ট অনুমোদিত হয়েছে (ধাপ ১)।`,
            `Manual payment verified for Job #${job.numericJobId} (Step 1).`
          )
      );
      await loadAdminJobs(true);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleApprove = async (job: MicroJobRecord) => {
    if (busyJobId) return;
    setBusyJobId(job.jobId);
    try {
      const res = await adminApproveMicroJob(job.jobId);
      if (!res.ok) {
        onFeedback('error', res.messageBn || t('জব অনুমোদন ব্যর্থ হয়েছে।', 'Job approval failed.'));
        return;
      }
      onFeedback(
        'success',
        res.messageBn ||
          t(`জব #${job.numericJobId} অনুমোদিত হয়েছে।`, `Job #${job.numericJobId} approved & published.`)
      );
      await loadAdminJobs(true);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || busyJobId) return;
    if (rejectReason.trim().length < 3) {
      onFeedback(
        'error',
        t('বাতিলের সুস্পষ্ট কারণ (কমপক্ষে ৩ অক্ষর) লিখুন।', 'Enter a rejection reason (at least 3 chars).')
      );
      return;
    }
    setBusyJobId(rejectTarget.jobId);
    try {
      const res =
        rejectMode === 'manual_payment'
          ? await adminVerifyManualJobPayment(rejectTarget.jobId, 'reject', rejectReason.trim())
          : await adminRejectMicroJob(rejectTarget.jobId, rejectReason.trim());
      if (!res.ok) {
        onFeedback('error', res.messageBn || t('বাতিল করা যায়নি।', 'Rejection failed.'));
        return;
      }
      onFeedback(
        'success',
        res.messageBn ||
          t(`জব #${rejectTarget.numericJobId} বাতিল করা হয়েছে।`, `Job #${rejectTarget.numericJobId} rejected.`)
      );
      setRejectTarget(null);
      setRejectReason('');
      await loadAdminJobs(true);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleTogglePause = async (job: MicroJobRecord, action: 'pause' | 'resume') => {
    if (busyJobId) return;
    setBusyJobId(job.jobId);
    try {
      const res = await adminToggleMicroJobPause(job.jobId, action);
      if (!res.ok) {
        onFeedback('error', res.messageBn || t('স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।', 'Status update failed.'));
        return;
      }
      onFeedback(
        'success',
        res.messageBn ||
          (action === 'pause'
            ? t('জবটি বিরতিতে রাখা হয়েছে।', 'Job paused.')
            : t('জবটি পুনরায় চালু হয়েছে।', 'Job resumed.'))
      );
      await loadAdminJobs(true);
    } finally {
      setBusyJobId(null);
    }
  };

  const openEditModal = (job: MicroJobRecord) => {
    setEditTarget(job);
    setEditTitle(job.title);
    setEditLink(job.jobLink);
    setEditDescriptionHtml(job.descriptionHtml);
    setEditProofInstructions(job.proofInstructions || '');
    setEditBudget(formatPoishaAsBdt(job.totalBudgetPoisha).replace(/,/g, ''));
    setEditReward(formatPoishaAsBdt(job.rewardPerTaskPoisha).replace(/,/g, ''));
    setEditLimit(String(job.jobLimit));
    setEditNote('');
  };

  const editFinancialLocked = Boolean(
    editTarget &&
      (editTarget.status === 'approved' ||
        editTarget.status === 'completed' ||
        editTarget.claimedTasksCount > 0 ||
        editTarget.completedTasksCount > 0)
  );

  const editBreakdown = useMemo(() => {
    if (!editTarget || editFinancialLocked) return null;
    return calculateMicroJobBudgetBreakdown({
      totalBudgetBdt: editBudget,
      rewardPerTaskBdt: editReward,
      jobLimit: Number(editLimit),
    });
  }, [editTarget, editFinancialLocked, editBudget, editReward, editLimit]);

  const financialTotals = useMemo(() => {
    let totalSubmittedBudgetPoisha = 0;
    let totalCompanyChargePoisha = 0;
    let paidViaZinipayCount = 0;
    for (const j of jobs) {
      totalSubmittedBudgetPoisha += j.totalBudgetPoisha || 0;
      totalCompanyChargePoisha += j.companyChargePoisha || 0;
      if (j.paymentStatus === 'paid_via_zinipay') paidViaZinipayCount += 1;
    }
    return { totalSubmittedBudgetPoisha, totalCompanyChargePoisha, paidViaZinipayCount };
  }, [jobs]);

  const handleConfirmEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || busyJobId) return;
    setBusyJobId(editTarget.jobId);
    try {
      const payload: Record<string, any> = {
        title: editTitle.trim(),
        jobLink: editLink.trim(),
        descriptionHtml: editDescriptionHtml,
        proofInstructions: editProofInstructions.trim(),
        adminNote: editNote.trim(),
      };
      if (!editFinancialLocked) {
        payload.totalBudgetBdt = editBudget;
        payload.rewardPerTaskBdt = editReward;
        payload.jobLimit = Math.trunc(Number(editLimit));
      }
      const res = await adminEditMicroJob(editTarget.jobId, payload);
      if (!res.ok) {
        onFeedback('error', res.messageBn || t('জব এডিট ব্যর্থ হয়েছে।', 'Job edit failed.'));
        return;
      }
      onFeedback('success', res.messageBn || t('জবের তথ্য আপডেট হয়েছে।', 'Job updated successfully.'));
      setEditTarget(null);
      await loadAdminJobs(true);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || busyJobId) return;
    setBusyJobId(deleteTarget.jobId);
    try {
      const res = await adminDeleteMicroJob(deleteTarget.jobId);
      if (!res.ok) {
        onFeedback('error', res.messageBn || t('জবটি ডিলিট করা যায়নি।', 'Could not delete job.'));
        return;
      }
      onFeedback('success', res.messageBn || t('জবটি ডিলিট হয়েছে।', 'Job deleted successfully.'));
      setDeleteTarget(null);
      await loadAdminJobs(true);
    } finally {
      setBusyJobId(null);
    }
  };

  if (!isAuthorizedAdmin) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-6 text-center text-sm text-rose-700">
        {t(
          'এই সেকশনটি শুধুমাত্র যাচাইকৃত সুপার অ্যাডমিনদের জন্য সংরক্ষিত।',
          'This section is restricted to verified Super Admins only.'
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-amber-600" />
            <h2 className="text-lg font-bold text-slate-900">
              {t('জব পোস্ট ও মাইক্রো জব ম্যানেজমেন্ট', 'Job Post & Micro Job Management')}
            </h2>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            {t(
              'জমাকৃত জব পোস্ট যাচাই, পেমেন্ট স্ট্যাটাস চেক, অনুমোদন, বাতিল, বিরতি ও ২% চার্জ অডিট করুন।',
              'Review reseller job posts, verify payment status, approve, reject, pause suspicious jobs, and audit the 2% fee.'
            )}
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadAdminJobs(true)}
          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-50 text-amber-300 text-xs font-bold transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('রিফ্রেশ', 'Refresh')}</span>
        </button>
      </div>

      {/* System Status Strip */}
      {systemStatus && (
        <div className="rounded-2xl bg-amber-50/70 border border-amber-200 px-4 py-3 text-xs text-slate-800 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-amber-950">
            <ShieldCheck className="w-4 h-4 text-amber-700" />
            <span>
              {systemStatus.zinipayEnabled
                ? t(
                    `ZiniPay চালু (${systemStatus.zinipayMode})`,
                    `ZiniPay Active (${systemStatus.zinipayMode})`
                  )
                : t('ZiniPay নিষ্ক্রিয় — ম্যানুয়াল অ্যাডমিন যাচাই', 'ZiniPay Off — Manual Admin Verification')}
            </span>
          </span>
          <span className="text-slate-300">|</span>
          <span className="font-semibold text-slate-700">
            {systemStatus.autoPayoutSafetyLockActive
              ? t('অটো-পেআউট সেফটি লক সক্রিয় (ওয়ালেট অটো-ক্রেডিট বন্ধ)', 'Auto-Payout Safety Lock Active (Live Payouts Disabled)')
              : t('অটো-পেআউট সক্রিয়', 'Auto-Payouts Enabled')}
          </span>
          <span className="text-slate-300">|</span>
          <span className="font-semibold text-slate-700">
            {t('২৪ ঘণ্টা অটো-অ্যাপ্রুভাল নীতি সক্রিয়', '24h Auto-Approval Policy Active')}
          </span>
        </div>
      )}

      {/* KPI Strip */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-3.5">
            <div className="text-[11px] font-semibold text-amber-900">{t('অপেক্ষমাণ জব', 'Pending Jobs')}</div>
            <div className="text-2xl font-extrabold font-mono text-amber-950 mt-1">
              {summary.pendingCount}
            </div>
          </div>
          <div className="bg-emerald-50/70 rounded-xl border border-emerald-200 p-3.5">
            <div className="text-[11px] font-semibold text-emerald-800">{t('সক্রিয় জব', 'Approved Jobs')}</div>
            <div className="text-2xl font-extrabold font-mono text-emerald-900 mt-1">
              {summary.approvedCount}
            </div>
          </div>
          <div className="bg-slate-50 rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-600">{t('বিরতিতে', 'Paused Jobs')}</div>
            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">
              {summary.pausedCount}
            </div>
          </div>
          <div className="bg-rose-50/70 rounded-xl border border-rose-200 p-3.5">
            <div className="text-[11px] font-semibold text-rose-800">{t('বাতিল জব', 'Rejected Jobs')}</div>
            <div className="text-2xl font-extrabold font-mono text-rose-900 mt-1">
              {summary.rejectedCount}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-600">{t('মোট বাজেট', 'Total Budget')}</div>
            <div className="text-lg font-extrabold font-mono text-slate-900 mt-1">
              ৳{formatPoishaAsBdt(financialTotals.totalSubmittedBudgetPoisha)}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-emerald-700">
              {t(`কোম্পানি ${MICRO_JOB_COMPANY_CHARGE_PERCENT}% চার্জ`, `Company ${MICRO_JOB_COMPANY_CHARGE_PERCENT}% Fee`)}
            </div>
            <div className="text-lg font-extrabold font-mono text-emerald-800 mt-1">
              ৳{formatPoishaAsBdt(financialTotals.totalCompanyChargePoisha)}
            </div>
          </div>
        </div>
      )}

      {/* Filter Tabs + Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              {
                id: 'manual_payment_pending',
                label: t('ম্যানুয়াল পেমেন্ট যাচাই', 'Manual Payments'),
                count: pendingManualPaymentCount,
              },
              { id: 'pending', label: t('অপেক্ষমাণ', 'Pending'), count: summary?.pendingCount ?? 0 },
              { id: 'approved', label: t('সক্রিয়', 'Approved'), count: summary?.approvedCount ?? 0 },
              { id: 'paused', label: t('বিরতিতে', 'Paused'), count: summary?.pausedCount ?? 0 },
              { id: 'completed', label: t('সম্পন্ন', 'Completed'), count: summary?.completedCount ?? 0 },
              { id: 'rejected', label: t('বাতিল', 'Rejected'), count: summary?.rejectedCount ?? 0 },
              { id: 'all', label: t('সবগুলো', 'All'), count: summary?.totalCount ?? jobs.length },
            ] as Array<{ id: AdminFilterTab; label: string; count: number }>
          ).map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 ${
                  active
                    ? 'bg-slate-950 text-amber-300 shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${
                    active ? 'bg-white/15 text-amber-200' : 'bg-white text-slate-700'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('জব আইডি, টাইটেল, রিসেলার বা ইনভয়েস খুঁজুন...', 'Search ID, title, reseller or invoice...')}
            className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-amber-500"
          />
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Jobs List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-amber-600 mx-auto" />
          <div className="text-xs text-slate-500">{t('জব পোস্ট তালিকা লোড হচ্ছে...', 'Loading job posts...')}</div>
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <Briefcase className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">
            {t('এই বিভাগে কোনো জব পোস্ট নেই', 'No job posts in this filter')}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredJobs.map((job) => {
            const statusMeta = STATUS_BADGE_MAP[job.status] || STATUS_BADGE_MAP.pending;
            const isBusy = busyJobId === job.jobId;
            const isAuditOpen = expandedAuditJobId === job.jobId;

            return (
              <div
                key={job.jobId}
                className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
              >
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row gap-4">
                    <div className="relative w-24 h-24 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 shrink-0">
                      {job.imageUrl ? (
                        <img
                          src={job.imageUrl}
                          alt={job.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <Briefcase className="w-6 h-6" />
                        </div>
                      )}
                      <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-[#22C55E] text-white font-mono font-bold text-[10px]">
                        {job.numericJobId}
                      </span>
                    </div>

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${statusMeta.toneClass}`}
                        >
                          {isBangla ? statusMeta.labelBn : statusMeta.labelEn}
                        </span>

                        {job.paymentStatus === 'paid_via_zinipay' ||
                        job.paymentStatus === 'paid_via_auto_gateway' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                            <CreditCard className="w-3 h-3" />
                            <span>{t('অটো পেমেন্ট পরিশোধিত', 'Auto Payment Verified')}</span>
                          </span>
                        ) : job.paymentStatus === 'manual_payment_verified' ||
                          job.manualPaymentStatus === 'approved' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{t('ধাপ ১: ম্যানুয়াল পেমেন্ট অনুমোদিত', 'Step 1: Manual Payment Approved')}</span>
                          </span>
                        ) : job.paymentStatus === 'manual_payment_rejected' ||
                          job.manualPaymentStatus === 'rejected' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-bold">
                            <XCircle className="w-3 h-3" />
                            <span>{t('ম্যানুয়াল পেমেন্ট বাতিল', 'Manual Payment Rejected')}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-bold">
                            <CreditCard className="w-3 h-3" />
                            <span>{t('ধাপ ১: ম্যানুয়াল পেমেন্ট যাচাই বাকি', 'Step 1: Manual Payment Pending')}</span>
                          </span>
                        )}

                        <span className="text-[11px] font-mono text-slate-500">
                          ID: {job.jobId}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <Clock className="w-3 h-3" />
                          {formatDateTime(job.createdAt, isBangla)}
                        </span>
                      </div>

                      <h3 className="text-base font-bold text-slate-900 break-words">
                        {job.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          <strong>{t('রিসেলার:', 'Reseller:')}</strong> {job.resellerName}
                        </span>
                        <span className="font-mono text-[11px]">UID: {job.resellerUid}</span>
                        {job.resellerEmail && (
                          <span className="text-[11px] text-slate-500">{job.resellerEmail}</span>
                        )}
                      </div>

                      {job.paymentInvoiceId && (
                        <div className="text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 inline-block px-2.5 py-0.5 rounded-md">
                          Invoice: {job.paymentInvoiceId}
                          {job.paymentRef ? ` · Ref: ${job.paymentRef}` : ''}
                        </div>
                      )}

                      <div>
                        <a
                          href={job.jobLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 underline break-all"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>{job.jobLink}</span>
                        </a>
                      </div>
                    </div>
                  </div>

                  {/* Financial & Task Capacity Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs">
                    <div>
                      <div className="text-[11px] text-slate-500">{t('মোট বাজেট', 'Total Budget')}</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        ৳{formatPoishaAsBdt(job.totalBudgetPoisha)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {t(`কোম্পানি চার্জ (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%)`, `Company Fee (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%)`)}
                      </div>
                      <div className="font-mono font-bold text-rose-700 mt-0.5">
                        -৳{formatPoishaAsBdt(job.companyChargePoisha)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{t('নিট বাজেট', 'Net Budget')}</div>
                      <div className="font-mono font-bold text-emerald-700 mt-0.5">
                        ৳{formatPoishaAsBdt(job.netBudgetPoisha)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{t('প্রতি কাজ', 'Per Task')}</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        ৳{formatPoishaAsBdt(job.rewardPerTaskPoisha)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{t('ক্লেইম / অনুমোদিত', 'Claimed / Verified')}</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {job.claimedTasksCount} / {job.completedTasksCount} (/{job.jobLimit})
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{t('অবশিষ্ট বাজেট', 'Remaining Budget')}</div>
                      <div className="font-mono font-bold text-sky-800 mt-0.5">
                        ৳{formatPoishaAsBdt(job.remainingBudgetPoisha)}
                      </div>
                    </div>
                  </div>

                  {/* Description */}
                  <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-500 uppercase">
                      {t('জব বর্ণনা ও নির্দেশনা', 'Job Description & Instructions')}
                    </div>
                    <div
                      className="text-xs text-slate-800 leading-relaxed max-h-40 overflow-y-auto [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                      dangerouslySetInnerHTML={{
                        __html: sanitizeMicroJobHtml(job.descriptionHtml),
                      }}
                    />
                    {job.proofInstructions && (
                      <div className="text-[11px] text-amber-900 bg-amber-50 px-2.5 py-1.5 rounded-lg mt-2">
                        <strong>{t('প্রমাণ নির্দেশনা:', 'Proof Instructions:')}</strong>{' '}
                        {job.proofInstructions}
                      </div>
                    )}
                  </div>

                  {job.rejectionReason && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                      <strong>{t('বাতিলের কারণ:', 'Rejection Reason:')}</strong>{' '}
                      {job.rejectionReason}
                    </div>
                  )}

                  {/* Step 1: Manual Payment Verification Details Card */}
                  {job.paymentMode === 'manual' && (
                    <div className="rounded-xl bg-amber-50/60 border border-amber-200 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                          <CreditCard className="w-4 h-4 text-amber-700" />
                          <span>
                            {t(
                              'ধাপ ১ — ম্যানুয়াল পেমেন্ট যাচাইয়ের তথ্য',
                              'Step 1 — Manual Payment Verification Details'
                            )}
                          </span>
                        </span>
                        <span className="text-[11px] font-mono text-slate-600">
                          {formatDateTime(job.submittedAt || job.createdAt, isBangla)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                        <div className="bg-white rounded-lg border border-amber-200/80 p-2.5">
                          <div className="text-[10px] text-slate-500">{t('মাধ্যম', 'Method')}</div>
                          <div className="font-bold uppercase text-slate-900 mt-0.5">
                            {job.manualPaymentMethod || '—'}
                          </div>
                        </div>
                        <div className="bg-white rounded-lg border border-amber-200/80 p-2.5">
                          <div className="text-[10px] text-slate-500">{t('রিসিভিং নম্বর', 'Receiving Number')}</div>
                          <div className="font-mono font-bold text-slate-900 mt-0.5">
                            {job.manualPaymentNumber || '—'}
                          </div>
                        </div>
                        <div className="bg-white rounded-lg border border-amber-200/80 p-2.5">
                          <div className="text-[10px] text-slate-500">Transaction ID</div>
                          <div className="font-mono font-extrabold text-emerald-800 mt-0.5 break-all">
                            {job.manualTransactionId || '—'}
                          </div>
                        </div>
                        <div className="bg-white rounded-lg border border-amber-200/80 p-2.5">
                          <div className="text-[10px] text-slate-500">{t('পেমেন্ট পরিমাণ', 'Amount Paid')}</div>
                          <div className="font-mono font-extrabold text-slate-900 mt-0.5">
                            ৳{formatPoishaAsBdt(job.totalBudgetPoisha)}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        {job.manualPaymentScreenshotUrl ? (
                          <button
                            type="button"
                            onClick={() => setPreviewScreenshotUrl(job.manualPaymentScreenshotUrl || null)}
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-amber-300 hover:bg-amber-100 text-xs font-bold text-slate-900 transition-colors"
                          >
                            <img
                              src={job.manualPaymentScreenshotUrl}
                              alt="Payment proof"
                              className="w-8 h-8 rounded object-cover border border-slate-200"
                            />
                            <Eye className="w-3.5 h-3.5 text-amber-700" />
                            <span>{t('পেমেন্ট স্ক্রিনশট দেখুন', 'View Payment Screenshot')}</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-rose-700 font-semibold">
                            {t('কোনো স্ক্রিনশট সংযুক্ত নেই', 'No screenshot attached')}
                          </span>
                        )}

                        {job.status === 'pending' &&
                          job.manualPaymentStatus !== 'approved' &&
                          job.paymentStatus !== 'manual_payment_verified' && (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleVerifyManualPaymentApprove(job)}
                                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{t('ধাপ ১: পেমেন্ট অনুমোদন করুন', 'Step 1: Approve Payment')}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setRejectMode('manual_payment');
                                  setRejectTarget(job);
                                  setRejectReason('');
                                }}
                                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>{t('পেমেন্ট বাতিল', 'Reject Payment')}</span>
                              </button>
                            </div>
                          )}
                      </div>
                    </div>
                  )}

                  {/* Admin Action Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      {job.status === 'pending' && (() => {
                        const needsManualPaymentStep1 =
                          job.paymentMode === 'manual' &&
                          job.manualPaymentStatus !== 'approved' &&
                          job.paymentStatus !== 'manual_payment_verified';
                        return (
                          <>
                            <button
                              type="button"
                              disabled={isBusy || needsManualPaymentStep1}
                              title={
                                needsManualPaymentStep1
                                  ? t(
                                      'প্রথমে ধাপ ১-এ ম্যানুয়াল পেমেন্ট অনুমোদন করুন',
                                      'Approve manual payment in Step 1 first'
                                    )
                                  : undefined
                              }
                              onClick={() => void handleApprove(job)}
                              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {needsManualPaymentStep1
                                  ? t('ধাপ ২: আগে পেমেন্ট যাচাই করুন', 'Step 2: Verify Payment First')
                                  : t('ধাপ ২: জব অনুমোদন ও প্রকাশ', 'Step 2: Approve & Publish')}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectMode('job');
                                setRejectTarget(job);
                                setRejectReason('');
                              }}
                              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>{t('জব বাতিল', 'Reject Job')}</span>
                            </button>
                          </>
                        );
                      })()}

                      {job.status === 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTogglePause(job, 'pause')}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>{t('বিরতি দিন', 'Pause Job')}</span>
                        </button>
                      )}

                      {job.status === 'paused' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTogglePause(job, 'resume')}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                        >
                          <PlayCircle className="w-3.5 h-3.5" />
                          <span>{t('পুনরায় চালু', 'Resume Job')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEditModal(job)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{t('এডিট', 'Edit')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setDeleteTarget(job)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('ডিলিট', 'Delete')}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedAuditJobId(isAuditOpen ? null : job.jobId)}
                      className="min-h-[38px] inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>
                        {t(
                          `অডিট হিস্ট্রি (${job.auditHistory.length})`,
                          `Audit Log (${job.auditHistory.length})`
                        )}
                      </span>
                    </button>
                  </div>

                  {isAuditOpen && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-[11px]">
                      {job.auditHistory.length === 0 ? (
                        <div className="text-slate-500">{t('কোনো অডিট রেকর্ড নেই।', 'No audit records.')}</div>
                      ) : (
                        job.auditHistory.map((entry, idx) => (
                          <div
                            key={`${entry.at}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60 last:border-0 pb-1.5 last:pb-0"
                          >
                            <div>
                              <span className="font-bold uppercase text-slate-800">
                                {entry.action}
                              </span>{' '}
                              <span className="text-slate-600">
                                ({entry.actorEmail || entry.actorUid})
                              </span>
                              {entry.note && <span className="text-slate-700"> — {entry.note}</span>}
                            </div>
                            <span className="font-mono text-slate-500">
                              {formatDateTime(entry.at, isBangla)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Payment Screenshot Lightbox Modal */}
      {previewScreenshotUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewScreenshotUrl(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full p-4 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">
                {t('ম্যানুয়াল পেমেন্ট স্ক্রিনশট', 'Manual Payment Screenshot')}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewScreenshotUrl(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[75vh] overflow-auto flex justify-center bg-slate-50 rounded-xl p-2">
              <img
                src={previewScreenshotUrl}
                alt="Manual Payment Screenshot"
                className="max-w-full max-h-[70vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setRejectTarget(null)}
        >
          <form
            onSubmit={handleConfirmReject}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-sm text-slate-900">
                {rejectMode === 'manual_payment'
                  ? t(
                      `জব #${rejectTarget.numericJobId}-এর ম্যানুয়াল পেমেন্ট বাতিল`,
                      `Reject Manual Payment (#${rejectTarget.numericJobId})`
                    )
                  : t(
                      `জব #${rejectTarget.numericJobId} বাতিল করুন`,
                      `Reject Job #${rejectTarget.numericJobId}`
                    )}
              </h3>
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
                {t('বাতিলের কারণ লিখুন *', 'Rejection reason (visible to reseller) *')}
              </label>
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={
                  rejectMode === 'manual_payment'
                    ? t(
                        'যেমন: TrxID মেলেনি বা টাকা কম পাঠানো হয়েছে...',
                        'e.g. Transaction ID not found or amount mismatch...'
                      )
                    : t(
                        'যেমন: জব লিঙ্ক সঠিক নয় বা নীতিমালা বহির্ভূত...',
                        'e.g. Invalid job link or policy violation...'
                      )
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-rose-500"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                {t('ফিরে যান', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={busyJobId === rejectTarget.jobId}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                {t('নিশ্চিত বাতিল', 'Confirm Reject')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Job Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setEditTarget(null)}
        >
          <form
            onSubmit={handleConfirmEdit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-xl space-y-3.5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-sm text-slate-900">
                {t(`জব #${editTarget.numericJobId} এডিট করুন`, `Edit Job #${editTarget.numericJobId}`)}
              </h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">{t('জব টাইটেল', 'Job Title')}</label>
              <input
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">{t('জব লিঙ্ক', 'Job Link')}</label>
              <input
                type="url"
                required
                value={editLink}
                onChange={(e) => setEditLink(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            {!editFinancialLocked ? (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700">{t('মোট বাজেট (৳)', 'Budget (৳)')}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editBudget}
                    onChange={(e) => setEditBudget(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700">{t('পুরস্কার (৳)', 'Reward (৳)')}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editReward}
                    onChange={(e) => setEditReward(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700">{t('জব লিমিট', 'Limit')}</label>
                  <input
                    type="number"
                    step="1"
                    value={editLimit}
                    onChange={(e) => setEditLimit(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900">
                {t(
                  'অনুমোদিত বা ক্লেইমকৃত জবের বাজেট, পুরস্কার ও লিমিট নিরাপত্তার কারণে লক করা হয়েছে।',
                  'Budget, reward, and limit are locked after approval or task claims.'
                )}
              </div>
            )}

            {editBreakdown && !editBreakdown.ok && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 p-2.5 rounded-xl">
                {editBreakdown.errorMessageBn}
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">{t('জব বর্ণনা', 'Job Description')}</label>
              <textarea
                rows={4}
                required
                value={editDescriptionHtml}
                onChange={(e) => setEditDescriptionHtml(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">{t('প্রমাণ নির্দেশনা', 'Proof Instructions')}</label>
              <input
                type="text"
                value={editProofInstructions}
                onChange={(e) => setEditProofInstructions(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">{t('অডিট নোট', 'Audit Note')}</label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={
                  busyJobId === editTarget.jobId || Boolean(editBreakdown && !editBreakdown.ok)
                }
                className="min-h-[40px] px-4 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-50 text-amber-300 text-xs font-bold"
              >
                {t('আপডেট সংরক্ষণ', 'Save Changes')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4"
          >
            <h3 className="font-bold text-sm text-slate-900">
              {t(`জব #${deleteTarget.numericJobId} ডিলিট নিশ্চিত করুন`, `Confirm Delete Job #${deleteTarget.numericJobId}`)}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t(
                `আপনি কি নিশ্চিতভাবে "${deleteTarget.title}" ডিলিট করতে চান? কোনো ক্লেইম বা আর্থিক রিজার্ভেশন থাকলে সার্ভার ডিলিট ব্লক করবে।`,
                `Delete "${deleteTarget.title}"? Jobs with active claims or reservations are protected by the server.`
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                {t('না, রাখুন', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={busyJobId === deleteTarget.jobId}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                {t('হ্যাঁ, ডিলিট করুন', 'Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

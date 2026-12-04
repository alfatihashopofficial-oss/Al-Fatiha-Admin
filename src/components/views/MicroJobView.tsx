import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Briefcase,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import type { AuthSessionState, KnownRoutePath, UserDeliveryProfile } from '../../types/commerce';
import {
  MICRO_JOB_MAX_PROOF_IMAGES,
  formatAutoApproveCountdown,
  formatPoishaAsBdt,
  sanitizeMicroJobHtml,
  type MicroJobImageAssetMetadata,
  type MicroJobNotificationRecord,
  type PublicMicroJobItem,
  type WorkerMicroJobHistoryItem,
} from '../../types/microJob';
import {
  claimAndSubmitMicroJobProof,
  compressMicroJobImageFile,
  deleteMicroJobStorageFiles,
  fetchMicroJobNotifications,
  fetchMyMicroJobsAndClaims,
  fetchPublicMicroJobs,
  markMicroJobNotificationRead,
  uploadMicroJobImageToStorage,
} from '../../services/microJobService';
import { useBanglaLanguage } from '../../hooks/useBanglaLanguage';

interface MicroJobViewProps {
  authSession: AuthSessionState;
  userProfile?: UserDeliveryProfile | null;
  onNavigate: (path: KnownRoutePath) => void;
  onRequireLogin: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type WorkerHistoryFilter = 'all' | 'pending' | 'approved' | 'rejected';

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

export const MicroJobView: React.FC<MicroJobViewProps> = ({
  authSession,
  userProfile,
  onNavigate,
  onRequireLogin,
  onShowToast,
}) => {
  const isBangla = useBanglaLanguage();
  const t = useCallback((bn: string, en: string) => (isBangla ? bn : en), [isBangla]);

  const isAuthenticated =
    authSession.isAuthenticated &&
    !authSession.isTemporaryDemoState &&
    Boolean(authSession.uid);

  // In-section navigation: Feed -> Task Details (Screenshot 1) / Worker History (Screenshot 3)
  const [viewMode, setViewMode] = useState<'feed' | 'details' | 'history'>('feed');

  const [jobs, setJobs] = useState<PublicMicroJobItem[]>([]);
  const [nextCursor, setNextCursor] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [myClaims, setMyClaims] = useState<WorkerMicroJobHistoryItem[]>([]);
  const [myOwnedJobIds, setMyOwnedJobIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [myErrorMsg, setMyErrorMsg] = useState<string | null>(null);
  const [myErrorCode, setMyErrorCode] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Selected job for PART 3 Task Details View
  const [selectedJob, setSelectedJob] = useState<PublicMicroJobItem | null>(null);

  // PART 4 Proof Submission Popup state (Screenshot 2)
  const [showProofModal, setShowProofModal] = useState(false);
  const [proofText, setProofText] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [proofDrafts, setProofDrafts] = useState<Array<{ previewUrl: string; file: File }>>([]);
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [isSubmittingProof, setIsSubmittingProof] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);
  const replaceIdxRef = useRef<number | null>(null);
  const proofFileInputRef = useRef<HTMLInputElement | null>(null);

  // PART 5 Worker History filter
  const [historyFilter, setHistoryFilter] = useState<WorkerHistoryFilter>('all');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // PART 9 Notifications popover
  const [notifications, setNotifications] = useState<MicroJobNotificationRecord[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [showNotifPanel, setShowNotifPanel] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadNotifications = useCallback(
    async (forceRefresh = false) => {
      if (!isAuthenticated) {
        setNotifications([]);
        setUnreadNotifCount(0);
        return;
      }
      const res = await fetchMicroJobNotifications({ forceRefresh });
      if (res.ok) {
        setNotifications(res.notifications);
        setUnreadNotifCount(res.unreadCount);
      }
    },
    [isAuthenticated]
  );

  const loadJobs = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setErrorMsg(null);
      setErrorCode(null);
      setMyErrorMsg(null);
      setMyErrorCode(null);
      try {
        const res = await fetchPublicMicroJobs({ forceRefresh });
        if (!res.ok) {
          setErrorMsg(
            res.messageBn || t('মাইক্রো জব তালিকা লোড করা যায়নি।', 'Failed to load Micro Jobs.')
          );
          setErrorCode(res.errorCode || null);
          setJobs([]);
          setNextCursor('');
          setHasMore(false);
        } else {
          setJobs(res.jobs);
          setNextCursor(res.nextCursor || '');
          setHasMore(Boolean(res.hasMore && res.nextCursor));
          setSelectedJob((prev) => {
            if (!prev) return null;
            const refreshed = res.jobs.find((j) => j.jobId === prev.jobId);
            return refreshed || prev;
          });
        }

        if (isAuthenticated) {
          const myRes = await fetchMyMicroJobsAndClaims({ forceRefresh });
          if (myRes.ok) {
            setMyClaims(myRes.claims);
            setMyOwnedJobIds(new Set(myRes.jobs.map((j) => j.jobId)));
          } else {
            setMyClaims([]);
            setMyOwnedJobIds(new Set());
            setMyErrorMsg(
              myRes.messageBn ||
                t('আপনার কাজের হিস্ট্রি লোড করা যায়নি।', 'Failed to load your work history.')
            );
            setMyErrorCode(myRes.errorCode || null);
          }
        } else {
          setMyClaims([]);
          setMyOwnedJobIds(new Set());
        }
      } finally {
        setLoading(false);
      }
    },
    [isAuthenticated, t]
  );

  const loadMoreJobs = useCallback(async () => {
    if (loadingMore || !hasMore || !nextCursor) return;
    setLoadingMore(true);
    setErrorMsg(null);
    setErrorCode(null);
    try {
      const res = await fetchPublicMicroJobs({ cursor: nextCursor });
      if (!res.ok) {
        setErrorMsg(
          res.messageBn || t('পরবর্তী মাইক্রো জব লোড করা যায়নি।', 'Failed to load more Micro Jobs.')
        );
        setErrorCode(res.errorCode || null);
        return;
      }
      setJobs((prev) => {
        const seen = new Set(prev.map((item) => item.jobId));
        const appended = res.jobs.filter((item) => !seen.has(item.jobId));
        return [...prev, ...appended];
      });
      setNextCursor(res.nextCursor || '');
      setHasMore(Boolean(res.hasMore && res.nextCursor));
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore, nextCursor, t]);

  useEffect(() => {
    void loadJobs(false);
    void loadNotifications(false);
  }, [loadJobs, loadNotifications]);

  const myClaimsByJobId = useMemo(() => {
    const map: Record<string, WorkerMicroJobHistoryItem> = {};
    for (const c of myClaims) {
      map[c.jobId] = c;
    }
    return map;
  }, [myClaims]);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter(
      (j) =>
        j.title.toLowerCase().includes(q) ||
        String(j.numericJobId).includes(q) ||
        j.jobId.toLowerCase().includes(q)
    );
  }, [jobs, searchQuery]);

  // Worker history items (exclude bare unsubmitted claims unless needed, sort newest first)
  const historyCounts = useMemo(() => {
    const submitted = myClaims.filter((c) => c.status !== 'claimed');
    return {
      all: submitted.length,
      pending: submitted.filter((c) => c.status === 'submitted_pending_verification').length,
      approved: submitted.filter(
        (c) => c.status === 'verified_pending_payout' || c.status === 'paid'
      ).length,
      rejected: submitted.filter((c) => c.status === 'rejected').length,
    };
  }, [myClaims]);

  const filteredHistory = useMemo(() => {
    const submitted = myClaims.filter((c) => c.status !== 'claimed');
    if (historyFilter === 'pending') {
      return submitted.filter((c) => c.status === 'submitted_pending_verification');
    }
    if (historyFilter === 'approved') {
      return submitted.filter(
        (c) => c.status === 'verified_pending_payout' || c.status === 'paid'
      );
    }
    if (historyFilter === 'rejected') {
      return submitted.filter((c) => c.status === 'rejected');
    }
    return submitted;
  }, [myClaims, historyFilter]);

  const openJobDetails = (job: PublicMicroJobItem) => {
    setSelectedJob(job);
    setProofError(null);
    setViewMode('details');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openProofPopup = () => {
    if (!isAuthenticated) {
      onRequireLogin();
      return;
    }
    setProofError(null);
    setShowProofModal(true);
  };

  const handleSelectProofImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setProofError(null);
    setIsCompressingImage(true);
    try {
      const replaceIdx = replaceIdxRef.current;
      replaceIdxRef.current = null;

      if (replaceIdx !== null && replaceIdx >= 0 && replaceIdx < proofDrafts.length) {
        const res = await compressMicroJobImageFile(files[0]);
        if (!res.ok || !res.dataUrl) {
          setProofError(
            res.errorBn || t('ছবিটি সঠিক ফরম্যাটে (JPG/PNG/WebP) নয়।', 'Unsupported image format or size.')
          );
          return;
        }
        setProofDrafts((prev) =>
          prev.map((item, i) => (i === replaceIdx ? { previewUrl: res.dataUrl!, file: files[0] } : item))
        );
        return;
      }

      const remainingSlots = MICRO_JOB_MAX_PROOF_IMAGES - proofDrafts.length;
      if (remainingSlots <= 0) {
        setProofError(
          t(
            `সর্বোচ্চ ${MICRO_JOB_MAX_PROOF_IMAGES}টি ছবি যুক্ত করা যাবে।`,
            `You can attach up to ${MICRO_JOB_MAX_PROOF_IMAGES} screenshots.`
          )
        );
        return;
      }

      const toProcess = files.slice(0, remainingSlots);
      const added: Array<{ previewUrl: string; file: File }> = [];
      for (const file of toProcess) {
        const res = await compressMicroJobImageFile(file);
        if (!res.ok || !res.dataUrl) {
          setProofError(
            res.errorBn || t('একটি ছবি প্রসেস করা যায়নি।', 'One of the images could not be processed.')
          );
          continue;
        }
        added.push({ previewUrl: res.dataUrl, file });
      }
      if (added.length > 0) {
        setProofDrafts((prev) => [...prev, ...added].slice(0, MICRO_JOB_MAX_PROOF_IMAGES));
      }
    } finally {
      setIsCompressingImage(false);
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob || isSubmittingProof || isCompressingImage) return;
    if (!isAuthenticated || !authSession.uid) {
      onRequireLogin();
      return;
    }
    const trimmedText = proofText.trim();
    if (trimmedText.length < 3) {
      setProofError(
        t(
          'অনুগ্রহ করে আপনার কাজ সম্পন্ন হওয়ার বিবরণ (কমপক্ষে ৩ অক্ষর) লিখুন।',
          'Please describe how you completed the task (at least 3 characters).'
        )
      );
      return;
    }

    setIsSubmittingProof(true);
    setProofError(null);
    const uploadedAssets: MicroJobImageAssetMetadata[] = [];
    try {
      const resolvedUrls: string[] = [];
      for (const draft of proofDrafts) {
        const up = await uploadMicroJobImageToStorage(draft.file, {
          scope: 'proof',
          uid: authSession.uid,
          jobId: selectedJob.jobId,
        });
        if (up.ok && up.asset) {
          uploadedAssets.push(up.asset);
          resolvedUrls.push(up.asset.url);
        } else if (up.storageUnavailable) {
          resolvedUrls.push(up.fallbackDataUrl || draft.previewUrl);
        } else {
          if (uploadedAssets.length > 0) {
            void deleteMicroJobStorageFiles(uploadedAssets.map((a) => a.storagePath));
          }
          setProofError(
            up.errorBn ||
              t(
                'স্ক্রিনশট আপলোড করা যায়নি। আপনার লেখা ও ছবি সংরক্ষিত আছে — আবার চেষ্টা করুন।',
                'Could not upload proof screenshot. Your draft is preserved so you can retry.'
              )
          );
          return;
        }
      }

      const workerName =
        userProfile?.name?.trim() ||
        authSession.displayName?.trim() ||
        authSession.email ||
        t('রিসেলার', 'Worker');

      const res = await claimAndSubmitMicroJobProof(selectedJob.jobId, {
        workerName,
        proofText: trimmedText,
        proofUrl: proofUrl.trim(),
        proofImageUrl: resolvedUrls[0] || '',
        proofImages: resolvedUrls,
        ...(uploadedAssets.length > 0 ? { proofAttachments: uploadedAssets } : {}),
      });

      if (!res.ok || !res.claim) {
        // Clean up any newly uploaded Storage files so failed submissions never leak orphans,
        // while preserving ALL local proof text & screenshot drafts for retry!
        if (uploadedAssets.length > 0) {
          void deleteMicroJobStorageFiles(uploadedAssets.map((a) => a.storagePath));
        }
        setProofError(
          res.messageBn ||
            t(
              'প্রমাণ জমা দেওয়া যায়নি। আপনার লেখা ও ছবি সংরক্ষিত আছে — আবার চেষ্টা করুন।',
              'Failed to submit proof. Your message and screenshots are preserved so you can retry.'
            )
        );
        return;
      }

      // Clear draft only after confirmed server success
      setShowProofModal(false);
      setProofText('');
      setProofUrl('');
      setProofDrafts([]);
      setProofError(null);

      onShowToast?.(
        t(
          'আপনার কাজের প্রমাণ সফলভাবে জমা হয়েছে! ২৪ ঘণ্টার মধ্যে রিভিউ না হলে স্বয়ংক্রিয়ভাবে অনুমোদিত হবে।',
          'Task proof submitted! It will auto-approve after 24 hours if not reviewed earlier.'
        ),
        'success'
      );

      await Promise.all([loadJobs(true), loadNotifications(true)]);
    } finally {
      setIsSubmittingProof(false);
    }
  };

  const handleMarkNotificationRead = async (notif: MicroJobNotificationRecord) => {
    if (notif.read) return;
    const ok = await markMicroJobNotificationRead(notif.notifId);
    if (ok) {
      setNotifications((prev) =>
        prev.map((n) => (n.notifId === notif.notifId ? { ...n, read: true } : n))
      );
      setUnreadNotifCount((prev) => Math.max(0, prev - 1));
    }
  };

  const renderClaimBadge = (claim: WorkerMicroJobHistoryItem) => {
    if (claim.status === 'paid') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
          <CheckCircle2 className="w-3 h-3" />
          <span>{t('পরিশোধিত', 'Paid')}</span>
        </span>
      );
    }
    if (claim.status === 'verified_pending_payout') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
          <CheckCircle2 className="w-3 h-3" />
          <span>{t('অনুমোদিত', 'Approved')}</span>
        </span>
      );
    }
    if (claim.status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-bold">
          <XCircle className="w-3 h-3" />
          <span>{t('বাতিল', 'Rejected')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold">
        <Clock className="w-3 h-3" />
        <span>{t('অপেক্ষমাণ', 'Pending')}</span>
      </span>
    );
  };

  const selectedClaim = selectedJob ? myClaimsByJobId[selectedJob.jobId] : undefined;
  const isOwnSelectedJob = selectedJob ? myOwnedJobIds.has(selectedJob.jobId) : false;
  const alreadySubmittedSelected = Boolean(
    selectedClaim && selectedClaim.status !== 'claimed'
  );

  return (
    <div className="min-h-[calc(100vh-140px)] bg-[#F7F8FA] pb-16 overflow-x-hidden">
      {/* Al Fatiha Yellow Header Banner */}
      <div className="bg-gradient-to-r from-[#FACC15] via-[#F5C542] to-[#EAB308] text-slate-950">
        <div className="max-w-5xl mx-auto px-3 sm:px-5 pt-4 pb-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                if (viewMode === 'details' || viewMode === 'history') {
                  setViewMode('feed');
                } else {
                  onNavigate('/');
                }
              }}
              className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 bg-white/85 hover:bg-white px-3.5 rounded-xl shadow-xs transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>
                {viewMode === 'feed'
                  ? t('হোম', 'Home')
                  : t('সব কাজ', 'All Jobs')}
              </span>
            </button>

            <div className="flex items-center gap-2">
              {viewMode === 'feed' && (
                <button
                  type="button"
                  onClick={() => void loadJobs(true)}
                  disabled={loading}
                  aria-label={t('রিফ্রেশ', 'Refresh')}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-white/85 hover:bg-white text-slate-900 shadow-xs transition-colors"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              )}

              <button
                type="button"
                onClick={() => onNavigate('/services/job-post')}
                className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 bg-slate-950 hover:bg-slate-800 px-3.5 rounded-xl shadow-xs transition-colors"
              >
                <PlusCircle className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">{t('জব পোস্ট', 'Post Job')}</span>
              </button>

              {isAuthenticated && (
                <div className="relative">
                  <button
                    type="button"
                    aria-label={t('নোটিফিকেশন', 'Notifications')}
                    onClick={() => {
                      setShowNotifPanel((prev) => !prev);
                      void loadNotifications(true);
                    }}
                    className="relative min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-white/85 hover:bg-white text-slate-900 shadow-xs transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadNotifCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                        {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                      </span>
                    )}
                  </button>

                  {showNotifPanel && (
                    <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-80 bg-white rounded-2xl border border-slate-200 shadow-xl z-40 overflow-hidden">
                      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">
                          {t('নোটিফিকেশন', 'Notifications')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowNotifPanel(false)}
                          className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                        {notifications.length === 0 ? (
                          <div className="p-5 text-center text-xs text-slate-500">
                            {t('কোনো নতুন নোটিফিকেশন নেই।', 'No notifications yet.')}
                          </div>
                        ) : (
                          notifications.slice(0, 12).map((n) => (
                            <button
                              key={n.notifId}
                              type="button"
                              onClick={() => void handleMarkNotificationRead(n)}
                              className={`w-full text-left p-3.5 transition-colors hover:bg-amber-50/50 ${
                                n.read ? 'bg-white' : 'bg-amber-50/70'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900">
                                  {isBangla ? n.titleBn : n.titleEn}
                                </span>
                                {!n.read && (
                                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0 mt-1" />
                                )}
                              </div>
                              <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                                {isBangla ? n.messageBn : n.messageEn}
                              </p>
                              <div className="text-[10px] text-slate-400 mt-1">
                                {formatDateTime(n.createdAt, isBangla)}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Top-Right History Icon matching Screenshot 3 — stays INSIDE Micro Job */}
              <button
                type="button"
                onClick={() => {
                  if (!isAuthenticated) {
                    onRequireLogin();
                    return;
                  }
                  setViewMode((prev) => (prev === 'history' ? 'feed' : 'history'));
                  void loadJobs(true);
                }}
                aria-label={t('কাজের হিস্ট্রি', 'Micro Job History')}
                className={`min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-bold shadow-xs transition-colors ${
                  viewMode === 'history'
                    ? 'bg-slate-950 text-amber-300'
                    : 'bg-white text-slate-900 hover:bg-amber-50'
                }`}
              >
                <History className="w-4 h-4 shrink-0" />
                <span>{t('হিস্ট্রি', 'History')}</span>
              </button>
            </div>
          </div>

          {viewMode === 'feed' ? (
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-950">
                  {t('মাইক্রো জব', 'Micro Jobs')}
                </h1>
                <p className="text-xs sm:text-sm text-slate-900/80 mt-0.5">
                  {t(
                    'যেকোনো কাজে ক্লিক করে নির্দেশনা দেখুন, লিঙ্কে গিয়ে কাজ করুন এবং প্রমাণ জমা দিন।',
                    'Tap any task to read instructions, open the link, and submit proof.'
                  )}
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('জব আইডি বা টাইটেল খুঁজুন...', 'Search by job ID or title...')}
                  className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-white border border-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                />
              </div>
            </div>
          ) : viewMode === 'history' ? (
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-950">
                {t('মাইক্রো জব হিস্ট্রি', 'Micro Job History')}
              </h1>
              <p className="text-xs sm:text-sm text-slate-900/80 mt-0.5">
                {t(
                  'আপনার জমা দেওয়া সব কাজের বর্তমান অবস্থা, ২৪ ঘণ্টার টাইমার এবং পেমেন্ট তথ্য দেখুন।',
                  'Track your submitted proofs, 24-hour auto-approval timer, and reward payout status.'
                )}
              </p>
            </div>
          ) : selectedJob ? (
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-600 text-white font-mono font-bold text-xs shrink-0">
                #{selectedJob.numericJobId}
              </span>
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-950 truncate">
                {selectedJob.title}
              </h1>
            </div>
          ) : null}
        </div>
      </div>

      {/* =================================================================
          VIEW MODE A: MICRO JOB FEED (3-COLUMN MOBILE GRID)
          ================================================================= */}
      {viewMode === 'feed' && (
        <div className="max-w-5xl mx-auto px-2.5 sm:px-5 pt-4">
          {errorMsg && jobs.length > 0 && (
            <div className="mb-4 rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs sm:text-sm text-rose-800 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <div className="flex-1 space-y-1">
                <div>{errorMsg}</div>
                {errorCode && (
                  <div className="text-[11px] font-mono text-rose-700/80">
                    Code: {errorCode}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {errorCode === 'UNAUTHORIZED' && (
                  <button
                    type="button"
                    onClick={onRequireLogin}
                    className="text-xs font-bold underline"
                  >
                    {t('লগইন', 'Login')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void loadJobs(true)}
                  className="text-xs font-bold underline"
                >
                  {t('আবার চেষ্টা', 'Retry')}
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-white rounded-2xl p-2 sm:p-2.5 shadow-xs border border-slate-100 animate-pulse space-y-2"
                >
                  <div className="aspect-square w-full rounded-xl bg-slate-200" />
                  <div className="h-3.5 bg-slate-200 rounded w-5/6" />
                  <div className="h-4 bg-slate-200 rounded w-2/5" />
                </div>
              ))}
            </div>
          ) : errorMsg && jobs.length === 0 ? (
            <div className="bg-white rounded-3xl border border-rose-200 p-8 sm:p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6 text-rose-600" />
              </div>
              <h2 className="text-base font-bold text-slate-900">
                {t('মাইক্রো জব লোড করা যায়নি', 'Unable to Load Micro Jobs')}
              </h2>
              <p className="text-xs sm:text-sm text-rose-800 max-w-md mx-auto leading-relaxed">
                {errorMsg}
              </p>
              {errorCode && (
                <div className="text-[11px] font-mono text-rose-700/80">
                  Code: {errorCode}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                {errorCode === 'UNAUTHORIZED' && (
                  <button
                    type="button"
                    onClick={onRequireLogin}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-5 rounded-xl bg-slate-950 hover:bg-slate-800 text-amber-300 font-bold text-xs sm:text-sm transition-colors"
                  >
                    <Lock className="w-4 h-4" />
                    <span>{t('লগইন করুন', 'Login')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void loadJobs(true)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-bold text-xs sm:text-sm transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{t('আবার চেষ্টা করুন', 'Try Again')}</span>
                </button>
              </div>
            </div>
          ) : filteredJobs.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200/80 p-8 sm:p-12 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
                <Briefcase className="w-6 h-6 text-amber-700" />
              </div>
              <h2 className="text-base font-bold text-slate-900">
                {searchQuery.trim()
                  ? t('খোঁজা শব্দের সাথে কোনো জব মেলেনি', 'No matching Micro Jobs found')
                  : t('বর্তমানে কোনো সক্রিয় মাইক্রো জব নেই', 'No active Micro Jobs right now')}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                {t(
                  'নতুন জব অনুমোদিত হলেই এখানে দেখতে পারবেন। আপনি নিজেও জব পোস্ট করতে পারেন।',
                  'Approved jobs will appear here automatically. You can also post your own job.'
                )}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/services/job-post')}
                className="min-h-[46px] inline-flex items-center gap-1.5 px-5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-bold text-xs sm:text-sm transition-colors"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{t('নতুন জব পোস্ট করুন', 'Post a Job')}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
              {filteredJobs.map((job) => {
                const userClaim = myClaimsByJobId[job.jobId];
                return (
                  <button
                    key={job.jobId}
                    type="button"
                    onClick={() => openJobDetails(job)}
                    className="group bg-white rounded-2xl p-2 sm:p-2.5 shadow-xs hover:shadow-md border border-slate-200/70 hover:border-amber-400 text-left flex flex-col transition-all active:scale-[0.98]"
                  >
                    <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-slate-100">
                      {job.imageUrl ? (
                        <img
                          src={job.imageUrl}
                          alt={job.title}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <Briefcase className="w-8 h-8" />
                        </div>
                      )}

                      <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-[#22C55E] text-white font-mono font-bold text-[10px] sm:text-xs leading-tight shadow-xs">
                        {job.numericJobId}
                      </span>

                      {userClaim && (
                        <span
                          className={`absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded text-white text-[9px] font-bold ${
                            userClaim.status === 'paid' ||
                            userClaim.status === 'verified_pending_payout'
                              ? 'bg-emerald-700/95'
                              : userClaim.status === 'rejected'
                                ? 'bg-rose-600/95'
                                : 'bg-amber-600/95'
                          }`}
                        >
                          {userClaim.status === 'paid'
                            ? t('পরিশোধিত', 'Paid')
                            : userClaim.status === 'verified_pending_payout'
                              ? t('অনুমোদিত', 'Approved')
                              : userClaim.status === 'rejected'
                                ? t('বাতিল', 'Rejected')
                                : t('জমা হয়েছে', 'Pending')}
                        </span>
                      )}
                    </div>

                    <div className="mt-2 px-0.5 flex-1 flex flex-col justify-between">
                      <h3 className="text-[12px] sm:text-sm font-semibold text-slate-900 leading-snug line-clamp-2 min-h-[2.25rem]">
                        {job.title}
                      </h3>
                      <div className="mt-1.5 flex items-baseline justify-between gap-1">
                        <span className="text-[13px] sm:text-base font-extrabold text-slate-950 font-mono tabular-nums">
                          {formatPoishaAsBdt(job.rewardPerTaskPoisha)} ৳
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono hidden sm:inline">
                          {job.remainingTasksCount}/{job.jobLimit}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {!loading && hasMore && nextCursor && (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={() => void loadMoreJobs()}
                disabled={loadingMore}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 rounded-xl bg-white hover:bg-amber-50 border border-slate-200 text-slate-900 font-bold text-xs sm:text-sm shadow-xs transition-colors disabled:opacity-60"
              >
                {loadingMore ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>
                  {loadingMore
                    ? t('লোড হচ্ছে...', 'Loading...')
                    : t('আরও জব লোড করুন', 'Load More Jobs')}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          VIEW MODE B: PART 3 TASK DETAILS PAGE (MATCHING SCREENSHOT 1)
          ================================================================= */}
      {viewMode === 'details' && selectedJob && (
        <div className="max-w-2xl mx-auto px-3 sm:px-5 pt-4">
          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden">
            {/* Large Hero Task Image */}
            <div className="relative bg-slate-100 w-full aspect-[16/10] max-h-80 overflow-hidden">
              {selectedJob.imageUrl ? (
                <img
                  src={selectedJob.imageUrl}
                  alt={selectedJob.title}
                  onClick={() => setLightboxImage(selectedJob.imageUrl)}
                  className="w-full h-full object-cover cursor-zoom-in"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-400">
                  <Briefcase className="w-12 h-12" />
                </div>
              )}
              <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-[#22C55E] text-white font-mono font-bold text-xs shadow-sm">
                #{selectedJob.numericJobId}
              </span>
              <span className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-slate-950/90 text-amber-300 font-mono font-extrabold text-sm shadow-md">
                {formatPoishaAsBdt(selectedJob.rewardPerTaskPoisha)} ৳
              </span>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              {/* Task Title & Availability Strip */}
              <div className="space-y-3">
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-950 leading-snug">
                  {selectedJob.title}
                </h2>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                    <Wallet className="w-3.5 h-3.5" />
                    <span>
                      {t(
                        `পুরস্কার: ৳${formatPoishaAsBdt(selectedJob.rewardPerTaskPoisha)}`,
                        `Reward: ৳${formatPoishaAsBdt(selectedJob.rewardPerTaskPoisha)}`
                      )}
                    </span>
                  </span>

                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 font-bold">
                    <Users className="w-3.5 h-3.5 text-amber-700" />
                    <span>
                      {t(
                        `বাকি কাজ: ${selectedJob.remainingTasksCount} / ${selectedJob.jobLimit}`,
                        `Available: ${selectedJob.remainingTasksCount} / ${selectedJob.jobLimit}`
                      )}
                    </span>
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-[#EAB308] rounded-full"
                    style={{
                      width: `${
                        selectedJob.jobLimit > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (selectedJob.claimedTasksCount / selectedJob.jobLimit) * 100
                              )
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>

              {/* Sanitized Job Description */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-2">
                <div className="text-xs font-extrabold text-slate-700">
                  {t('কাজের বিবরণ ও নিয়মাবলী', 'Task Instructions')}
                </div>
                <div
                  className="text-sm text-slate-800 leading-relaxed prose prose-sm max-w-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_img]:rounded-xl [&_img]:max-w-full"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeMicroJobHtml(selectedJob.descriptionHtml),
                  }}
                />
              </div>

              {/* Proof Instructions */}
              {selectedJob.proofInstructions && (
                <div className="rounded-2xl bg-amber-50/90 border border-amber-200 p-4 text-xs sm:text-sm text-amber-950 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <Info className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>{t('প্রমাণ জমা দেওয়ার নির্দেশনা', 'Proof Requirements')}</span>
                  </div>
                  <p className="leading-relaxed">{selectedJob.proofInstructions}</p>
                </div>
              )}

              {/* 24h Guarantee Info */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600 flex items-start gap-2">
                <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  {t(
                    'প্রমাণ জমা দেওয়ার পর ২৪ ঘণ্টার মধ্যে জব মালিক বা অ্যাডমিন রিভিউ না করলে সিস্টেম স্বয়ংক্রিয়ভাবে অনুমোদন করবে।',
                    'Once submitted, if the job owner or admin does not review within 24 hours, the server automatically approves your proof.'
                  )}
                </span>
              </div>

              {/* Existing Submitted Proof Status (Locked) */}
              {alreadySubmittedSelected && selectedClaim && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                      <span>{t('আপনার জমাকৃত প্রমাণ', 'Your Submitted Proof')}</span>
                    </span>
                    {renderClaimBadge(selectedClaim)}
                  </div>

                  {selectedClaim.status === 'submitted_pending_verification' && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span>
                        {formatAutoApproveCountdown(selectedClaim.autoApproveAt, nowMs, isBangla).label}
                      </span>
                    </div>
                  )}

                  {selectedClaim.status === 'rejected' && selectedClaim.rejectionReason && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900">
                      <strong>{t('বাতিলের কারণ:', 'Rejection Reason:')}</strong>{' '}
                      {selectedClaim.rejectionReason}
                    </div>
                  )}

                  {selectedClaim.status === 'paid' && selectedClaim.walletTxnId && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 font-semibold">
                      {t('ওয়ালেটে যুক্ত হয়েছে', 'Credited to wallet')} ·{' '}
                      <span className="font-mono">{selectedClaim.walletTxnId}</span>
                    </div>
                  )}

                  <p className="text-xs text-slate-700 whitespace-pre-wrap break-words">
                    {selectedClaim.proofText}
                  </p>
                </div>
              )}

              {isOwnSelectedJob && (
                <div className="rounded-2xl bg-slate-100 border border-slate-200 p-3.5 text-xs text-slate-700 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {t(
                      'এটি আপনার নিজের পোস্ট করা জব। নিজের জবে প্রমাণ জমা দেওয়া যাবে না।',
                      'This is your own job post. You cannot submit proof on your own job.'
                    )}
                  </span>
                </div>
              )}

              {/* PART 3 — TWO DISTINCT ACCESSIBLE ACTION BUTTONS (>= 48px, ZERO OVERLAP) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <a
                  href={selectedJob.jobLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[52px] px-5 rounded-2xl bg-white hover:bg-amber-50 border-2 border-[#EAB308] text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>{t('লিংকে যান', 'Open Link')}</span>
                </a>

                {!isAuthenticated ? (
                  <button
                    type="button"
                    onClick={onRequireLogin}
                    className="min-h-[52px] px-5 rounded-2xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-xs transition-colors"
                  >
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>{t('প্রুফ দিতে লগইন করুন', 'Login to Submit Proof')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={
                      isOwnSelectedJob ||
                      alreadySubmittedSelected ||
                      selectedJob.remainingTasksCount <= 0
                    }
                    onClick={openProofPopup}
                    className="min-h-[52px] px-5 rounded-2xl bg-[#FACC15] hover:bg-[#EAB308] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-xs transition-colors"
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    <span>
                      {alreadySubmittedSelected
                        ? t('প্রুফ জমা দেওয়া হয়েছে', 'Proof Already Submitted')
                        : selectedJob.remainingTasksCount <= 0
                          ? t('কাজ শেষ হয়েছে', 'Task Full')
                          : t('প্রুফ সাবমিট করুন', 'Submit Proof')}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          VIEW MODE C: PART 5 IN-SECTION WORKER MICRO JOB HISTORY
          ================================================================= */}
      {viewMode === 'history' && (
        <div className="max-w-2xl mx-auto px-3 sm:px-5 pt-4 space-y-4">
          {/* Filter Pills */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: t('সবগুলো', 'All'), count: historyCounts.all },
                  { id: 'pending', label: t('অপেক্ষমাণ', 'Pending'), count: historyCounts.pending },
                  {
                    id: 'approved',
                    label: t('অনুমোদিত / পরিশোধিত', 'Approved / Paid'),
                    count: historyCounts.approved,
                  },
                  { id: 'rejected', label: t('বাতিল', 'Rejected'), count: historyCounts.rejected },
                ] as Array<{ id: WorkerHistoryFilter; label: string; count: number }>
              ).map((tab) => {
                const active = historyFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHistoryFilter(tab.id)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-slate-950 text-amber-300'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                        active ? 'bg-white/15 text-amber-200' : 'bg-white text-slate-600'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadJobs(true)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('রিফ্রেশ', 'Refresh')}</span>
            </button>
          </div>

          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-amber-600 mx-auto" />
              <p className="text-xs text-slate-500">
                {t('আপনার কাজের হিস্ট্রি লোড হচ্ছে...', 'Loading your job history...')}
              </p>
            </div>
          ) : myErrorMsg ? (
            <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
              <h3 className="text-sm font-bold text-slate-900">
                {t('আপনার কাজের হিস্ট্রি লোড করা যায়নি', 'Unable to Load Work History')}
              </h3>
              <p className="text-xs text-rose-800 max-w-md mx-auto leading-relaxed">
                {myErrorMsg}
              </p>
              {myErrorCode && (
                <div className="text-[11px] font-mono text-rose-700/80">
                  Code: {myErrorCode}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2">
                {myErrorCode === 'UNAUTHORIZED' && (
                  <button
                    type="button"
                    onClick={onRequireLogin}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-950 text-amber-300 font-bold text-xs"
                  >
                    {t('লগইন করুন', 'Login')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void loadJobs(true)}
                  className="min-h-[42px] px-5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-bold text-xs"
                >
                  {t('আবার চেষ্টা করুন', 'Try Again')}
                </button>
              </div>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
              <History className="w-8 h-8 text-slate-300 mx-auto" />
              <h3 className="text-sm font-bold text-slate-900">
                {t('এই বিভাগে কোনো কাজের ইতিহাস নেই', 'No work history in this filter')}
              </h3>
              <button
                type="button"
                onClick={() => setViewMode('feed')}
                className="min-h-[44px] px-5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-bold text-xs"
              >
                {t('মাইক্রো জব দেখুন', 'Browse Micro Jobs')}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredHistory.map((item) => {
                const countdown =
                  item.status === 'submitted_pending_verification'
                    ? formatAutoApproveCountdown(item.autoApproveAt, nowMs, isBangla)
                    : null;
                const gallery =
                  item.proofImages && item.proofImages.length > 0
                    ? item.proofImages
                    : item.proofImageUrl
                      ? [item.proofImageUrl]
                      : [];

                return (
                  <div
                    key={item.claimId}
                    className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {item.jobImageUrl ? (
                          <img
                            src={item.jobImageUrl}
                            alt={item.jobTitle}
                            className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                            <Briefcase className="w-6 h-6 text-amber-700" />
                          </div>
                        )}

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {renderClaimBadge(item)}
                            {item.autoApproved && (
                              <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                                {t('২৪ ঘণ্টা অটো-অ্যাপ্রুভড', 'Auto-Approved (24h)')}
                              </span>
                            )}
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 break-words">
                            #{item.numericJobId} · {item.jobTitle}
                          </h3>
                          <div className="text-[11px] text-slate-500 space-y-0.5">
                            <div>
                              {t('জমা:', 'Submitted:')}{' '}
                              {formatDateTime(item.submittedAt || item.claimedAt, isBangla)}
                            </div>
                            {item.reviewedAt && (
                              <div>
                                {t('রিভিউ:', 'Reviewed:')} {formatDateTime(item.reviewedAt, isBangla)}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-sm font-extrabold font-mono text-emerald-700">
                          ৳{formatPoishaAsBdt(item.rewardPerTaskPoisha)}
                        </div>
                      </div>
                    </div>

                    {countdown && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-950 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <span>{countdown.label}</span>
                      </div>
                    )}

                    {/* Payment / Wallet Txn Status */}
                    {item.status === 'paid' && (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold inline-flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5" />
                          <span>{t('ওয়ালেটে টাকা যুক্ত হয়েছে', 'Reward credited to wallet')}</span>
                        </span>
                        {item.walletTxnId && (
                          <span className="font-mono text-[11px] text-emerald-800">
                            {item.walletTxnId}
                          </span>
                        )}
                      </div>
                    )}

                    {item.status === 'verified_pending_payout' && (
                      <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
                        {item.payoutStatus === 'payout_failed_retry_required'
                          ? t(
                              'কাজটি অনুমোদিত হয়েছে। পেআউট প্রক্রিয়াকরণে সাময়িক সমস্যা হয়েছে — অ্যাডমিন পুনরায় সমাধান করবেন।',
                              'Approved. Payout encountered a temporary issue and is queued for admin resolution.'
                            )
                          : t(
                              'কাজটি অনুমোদিত হয়েছে এবং পেআউট কিউতে সংরক্ষিত আছে।',
                              'Approved and queued for payout processing.'
                            )}
                      </div>
                    )}

                    {item.status === 'rejected' && item.rejectionReason && (
                      <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs text-rose-900 flex items-start gap-2">
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold">{t('বাতিলের কারণ:', 'Rejection Reason:')}</div>
                          <p className="mt-0.5">{item.rejectionReason}</p>
                        </div>
                      </div>
                    )}

                    {/* Submitted Proof Preview */}
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2 text-xs">
                      <p className="text-slate-800 whitespace-pre-wrap break-words">
                        {item.proofText}
                      </p>
                      {gallery.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {gallery.map((img, i) => (
                            <button
                              key={`${item.claimId}-himg-${i}`}
                              type="button"
                              onClick={() => setLightboxImage(img)}
                              className="w-16 h-16 rounded-lg overflow-hidden border border-slate-200 bg-white"
                            >
                              <img
                                src={img}
                                alt={`Submitted proof ${i + 1}`}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          PART 4 — PROOF SUBMISSION POPUP MODAL (MATCHING SCREENSHOT 2)
          ================================================================= */}
      {showProofModal && selectedJob && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!isSubmittingProof) setShowProofModal(false);
          }}
        >
          <form
            onSubmit={handleSubmitProof}
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            {/* Popup Header */}
            <div className="sticky top-0 z-10 bg-gradient-to-r from-[#FACC15] to-[#EAB308] px-5 py-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-slate-900/80">
                  #{selectedJob.numericJobId} · ৳{formatPoishaAsBdt(selectedJob.rewardPerTaskPoisha)}
                </div>
                <h3 className="text-base font-extrabold text-slate-950 truncate">
                  {t('কাজের প্রমাণ জমা দিন', 'Submit Task Proof')}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSubmittingProof}
                onClick={() => setShowProofModal(false)}
                className="p-2 rounded-xl bg-white/80 hover:bg-white text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {proofError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{proofError}</span>
                </div>
              )}

              {/* Multi-Screenshot Gallery Picker (up to 3 images) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-900">
                    {t('স্ক্রিনশট / ছবি সিলেক্ট করুন', 'Select Proof Screenshots')}
                  </label>
                  <span className="text-[11px] font-mono font-semibold text-slate-500">
                    {proofDrafts.length} / {MICRO_JOB_MAX_PROOF_IMAGES}
                  </span>
                </div>

                <input
                  ref={proofFileInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleSelectProofImages}
                  className="hidden"
                />

                {proofDrafts.length > 0 && (
                  <div className="grid grid-cols-3 gap-2.5">
                    {proofDrafts.map((draft, idx) => (
                      <div
                        key={`selected-proof-${idx}`}
                        className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                      >
                        <img
                          src={draft.previewUrl}
                          alt={`Selected proof ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute bottom-1 inset-x-1 flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              replaceIdxRef.current = idx;
                              proofFileInputRef.current?.click();
                            }}
                            className="p-1.5 rounded-lg bg-slate-900/80 text-white hover:bg-slate-950"
                            title={t('পরিবর্তন', 'Replace')}
                          >
                            <Upload className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setProofDrafts((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1.5 rounded-lg bg-rose-600/90 text-white hover:bg-rose-700"
                            title={t('সরান', 'Remove')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {proofDrafts.length < MICRO_JOB_MAX_PROOF_IMAGES && (
                  <button
                    type="button"
                    disabled={isCompressingImage || isSubmittingProof}
                    onClick={() => {
                      replaceIdxRef.current = null;
                      proofFileInputRef.current?.click();
                    }}
                    className="w-full min-h-[54px] px-4 rounded-2xl border-2 border-dashed border-slate-300 hover:border-amber-400 bg-[#F8F9FB] hover:bg-amber-50/50 text-slate-700 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    {isCompressingImage ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                        <span>{t('ছবি প্রসেস হচ্ছে...', 'Processing image...')}</span>
                      </>
                    ) : (
                      <>
                        <ImageIcon className="w-4 h-4 text-slate-500" />
                        <span>
                          {t(
                            'গ্যালারি থেকে ছবি সিলেক্ট করুন (সর্বোচ্চ ৩টি)',
                            'Choose Screenshots from Gallery (Max 3)'
                          )}
                        </span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Work Message Field matching Screenshot 2 */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-900">
                  {t('কাজের বিবরণ / মেসেজ', 'Work Completion Message')}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <textarea
                  required
                  minLength={3}
                  maxLength={2000}
                  rows={4}
                  value={proofText}
                  onChange={(e) => setProofText(e.target.value)}
                  placeholder={t(
                    'আপনার কাজ সম্পন্ন হওয়ার বিবরণ লিখুন',
                    'Describe how you completed the task'
                  )}
                  className="w-full px-4 py-3 rounded-2xl bg-[#F8F9FB] border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 transition-colors"
                />
              </div>

              {/* Optional Proof Link */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {t('প্রুফ লিঙ্ক (ঐচ্ছিক)', 'Proof Link (Optional)')}
                </label>
                <input
                  type="url"
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F8F9FB] border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 transition-colors"
                />
              </div>

              {/* Cancel + Submit Proof Buttons (>= 48px, Clear Spacing) */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  disabled={isSubmittingProof}
                  onClick={() => setShowProofModal(false)}
                  className="min-h-[48px] rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm transition-colors"
                >
                  {t('বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingProof || isCompressingImage}
                  className="min-h-[48px] rounded-2xl bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-xs transition-colors"
                >
                  {isSubmittingProof ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('জমা হচ্ছে...', 'Submitting...')}</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>{t('প্রুফ জমা দিন', 'Submit Proof')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/90 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 right-4 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Image preview"
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};

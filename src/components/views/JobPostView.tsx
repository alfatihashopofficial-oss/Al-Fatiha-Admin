import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Bold,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  History,
  Image as ImageIcon,
  Info,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Strikethrough,
  Trash2,
  Underline,
  Upload,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AuthSessionState,
  KnownRoutePath,
  PaymentGatewayConfig,
  UserDeliveryProfile,
} from '../../types/commerce';
import {
  MICRO_JOB_COMPANY_CHARGE_PERCENT,
  MICRO_JOB_MAX_BUDGET_BDT,
  MICRO_JOB_MIN_BUDGET_BDT,
  MICRO_JOB_MIN_REWARD_POISHA,
  MICRO_JOB_SUGGESTED_BUDGETS_BDT,
  MICRO_JOB_SUGGESTED_REWARDS_BDT,
  calculateMicroJobBudgetBreakdown,
  computeRecommendedTotalBudgetPoisha,
  formatAutoApproveCountdown,
  formatPoishaAsBdt,
  parseBdtToExactPoisha,
  poishaToBdtNumber,
  validateMicroJobLink,
  type MicroJobClaimVerificationSummary,
  type MicroJobImageAssetMetadata,
  type MicroJobManualPaymentMethod,
  type MicroJobNotificationRecord,
  type MicroJobRecord,
  type OwnerMicroJobSubmissionView,
} from '../../types/microJob';
import {
  compressMicroJobImageFile,
  createMicroJobPaymentInvoice,
  deleteMicroJobStorageFiles,
  fetchMicroJobNotifications,
  fetchMicroJobPaymentGatewayStatus,
  fetchMyMicroJobsAndClaims,
  fetchOwnerSubmittedProofs,
  generateMicroJobIdempotencyKey,
  markMicroJobNotificationRead,
  ownerApproveSubmission,
  ownerRejectSubmission,
  submitManualPaymentJobPost,
  uploadMicroJobImageToStorage,
  verifyAndSubmitPaidMicroJob,
  type OwnerSubmissionFilter,
} from '../../services/microJobService';
import { subscribeToPaymentGateways } from '../../services/orderSystemService';
import { useBanglaLanguage } from '../../hooks/useBanglaLanguage';

interface JobPostViewProps {
  authSession: AuthSessionState;
  userProfile?: UserDeliveryProfile | null;
  onNavigate: (path: KnownRoutePath) => void;
  onRequireLogin: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const PENDING_PAYMENT_DRAFT_KEY = 'alfatiha_microjob_pending_payment_draft';

interface PendingPaymentDraft {
  invoiceId: string;
  paymentRef: string;
  paymentUrl: string;
  title: string;
  jobLink: string;
  totalBudgetInput: string;
  rewardInput: string;
  jobLimitInput: string;
  imageUrl: string;
  coverImageMeta?: MicroJobImageAssetMetadata;
  descriptionHtml: string;
  proofInstructions: string;
}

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

export const JobPostView: React.FC<JobPostViewProps> = ({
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

  // In-section view switcher (NO separate route for Job Post History)
  const [viewMode, setViewMode] = useState<'form' | 'history'>('form');
  const [historyTab, setHistoryTab] = useState<'submitted_proofs' | 'my_jobs'>('submitted_proofs');

  // Form state
  const [title, setTitle] = useState('');
  const [jobLink, setJobLink] = useState('');
  const [totalBudgetInput, setTotalBudgetInput] = useState<string>('100');
  const [rewardInput, setRewardInput] = useState<string>('0.50');
  const [jobLimitInput, setJobLimitInput] = useState<string>('196');
  const [imageUrl, setImageUrl] = useState('');
  const [coverImageMeta, setCoverImageMeta] = useState<MicroJobImageAssetMetadata | null>(null);
  const [imageFileName, setImageFileName] = useState('');
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [coverUploadProgress, setCoverUploadProgress] = useState(0);
  const [coverUploadError, setCoverUploadError] = useState<string | null>(null);
  const [pendingCoverFile, setPendingCoverFile] = useState<File | null>(null);
  const coverUploadAbortRef = useRef<AbortController | null>(null);
  const coverUploadSeqRef = useRef(0);
  const [descriptionHtml, setDescriptionHtml] = useState('');
  const [descriptionPlainLen, setDescriptionPlainLen] = useState(0);
  const [proofInstructions, setProofInstructions] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateMicroJobIdempotencyKey()
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedJob, setSubmittedJob] = useState<MicroJobRecord | null>(null);

  // Payment Selection Modal (PART 1: Manual Payment & Auto Payment ONLY)
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentChoice, setPaymentChoice] = useState<'manual' | 'auto'>('manual');
  const [manualGateways, setManualGateways] = useState<PaymentGatewayConfig[]>([]);
  const [manualMethod, setManualMethod] = useState<MicroJobManualPaymentMethod>('bkash');
  const [manualTransactionId, setManualTransactionId] = useState('');
  const [manualScreenshotUrl, setManualScreenshotUrl] = useState('');
  const [manualScreenshotMeta, setManualScreenshotMeta] =
    useState<MicroJobImageAssetMetadata | null>(null);
  const [manualScreenshotName, setManualScreenshotName] = useState('');
  const [isCompressingManualScreenshot, setIsCompressingManualScreenshot] = useState(false);
  const [manualScreenshotProgress, setManualScreenshotProgress] = useState(0);
  const [manualScreenshotError, setManualScreenshotError] = useState<string | null>(null);
  const [pendingManualScreenshotFile, setPendingManualScreenshotFile] = useState<File | null>(null);
  const manualScreenshotAbortRef = useRef<AbortController | null>(null);
  const manualScreenshotSeqRef = useRef(0);
  const [copiedManualNumber, setCopiedManualNumber] = useState(false);
  const [gatewayConfig, setGatewayConfig] = useState<{
    loaded: boolean;
    enabled: boolean;
    mode: 'sandbox' | 'live';
    enabledMethods: string[];
  }>({
    loaded: false,
    enabled: false,
    mode: 'sandbox',
    enabledMethods: ['bkash', 'nagad', 'rocket', 'upay', 'card'],
  });
  const [selectedPayMethod, setSelectedPayMethod] = useState<string>('bkash');
  const [activeInvoice, setActiveInvoice] = useState<{
    invoiceId: string;
    paymentRef: string;
    paymentUrl: string;
  } | null>(null);
  const [isCreatingInvoice, setIsCreatingInvoice] = useState(false);
  const [isVerifyingPayment, setIsVerifyingPayment] = useState(false);
  const [paymentModalError, setPaymentModalError] = useState<string | null>(null);

  // Notifications popover (PART 9)
  const [notifications, setNotifications] = useState<MicroJobNotificationRecord[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [showNotifPanel, setShowNotifPanel] = useState(false);

  // Job Post History state (PART 2)
  const [myPostedJobs, setMyPostedJobs] = useState<MicroJobRecord[]>([]);
  const [ownerSubmissions, setOwnerSubmissions] = useState<OwnerMicroJobSubmissionView[]>([]);
  const [ownerSummary, setOwnerSummary] = useState<MicroJobClaimVerificationSummary | null>(null);
  const [submissionFilter, setSubmissionFilter] = useState<OwnerSubmissionFilter>('all');
  const [selectedJobIdFilter, setSelectedJobIdFilter] = useState<string>('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [ownerQueueError, setOwnerQueueError] = useState<string | null>(null);
  const [myJobsError, setMyJobsError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Full Proof Review Modal (PART 2 Tab A)
  const [inspectSubmission, setInspectSubmission] = useState<OwnerMicroJobSubmissionView | null>(
    null
  );
  const [confirmApproveStep, setConfirmApproveStep] = useState(false);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReasonInput, setRejectReasonInput] = useState('');
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);
  const [reviewModalError, setReviewModalError] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const manualScreenshotInputRef = useRef<HTMLInputElement | null>(null);
  const inlineImageInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);

  // Live 30s ticker for 24h auto-approval countdowns
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Load notifications for authenticated user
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

  useEffect(() => {
    void loadNotifications(false);
  }, [loadNotifications]);

  const resellerName =
    userProfile?.name?.trim() ||
    authSession.displayName?.trim() ||
    authSession.email ||
    t('রিসেলার', 'Reseller');

  const autoVerifiedInvoicesRef = useRef<Set<string>>(new Set());

  // Recover pending ZiniPay payment on redirect return (?zinipay_callback=success|cancel|cancelled|failed&invoice_id=...)
  // Works even when sessionStorage is empty/cleared because the draft is persisted server-side keyed by invoiceId.
  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const rawCallbackStatus = (params.get('zinipay_callback') || '').trim().toLowerCase();
    const urlInvoiceId = (params.get('invoice_id') || params.get('invoiceId') || '').trim();

    let draft: PendingPaymentDraft | null = null;
    try {
      const raw = sessionStorage.getItem(PENDING_PAYMENT_DRAFT_KEY);
      if (raw) {
        draft = JSON.parse(raw) as PendingPaymentDraft;
      }
    } catch {
      // ignore storage errors
    }

    const isRecognizedCallback =
      rawCallbackStatus === 'success' ||
      rawCallbackStatus === 'cancel' ||
      rawCallbackStatus === 'cancelled' ||
      rawCallbackStatus === 'failed';

    if (!isRecognizedCallback) return;

    const callbackInvoiceId = urlInvoiceId || draft?.invoiceId || '';
    if (!callbackInvoiceId) return;

    // Clean ZiniPay callback query params only after JobPostView consumes them
    try {
      const nextParams = new URLSearchParams(window.location.search);
      nextParams.delete('zinipay_callback');
      nextParams.delete('invoice_id');
      nextParams.delete('invoiceId');
      nextParams.delete('flow');
      const nextSearch = nextParams.toString();
      const nextUrl = nextSearch
        ? `${window.location.pathname}?${nextSearch}`
        : window.location.pathname;
      window.history.replaceState({}, '', nextUrl);
    } catch {
      // ignore history errors
    }

    if (draft && (!urlInvoiceId || draft.invoiceId === urlInvoiceId)) {
      setTitle(draft.title || '');
      setJobLink(draft.jobLink || '');
      setTotalBudgetInput(draft.totalBudgetInput || '100');
      setRewardInput(draft.rewardInput || '0.50');
      setJobLimitInput(draft.jobLimitInput || '196');
      setImageUrl(draft.imageUrl || '');
      setCoverImageMeta(draft.coverImageMeta || null);
      setDescriptionHtml(draft.descriptionHtml || '');
      setDescriptionPlainLen((draft.descriptionHtml || '').replace(/<[^>]+>/g, '').trim().length);
      setProofInstructions(draft.proofInstructions || '');
      setTermsAccepted(true);
      if (editorRef.current) {
        editorRef.current.innerHTML = draft.descriptionHtml || '';
      }
    }

    setActiveInvoice({
      invoiceId: callbackInvoiceId,
      paymentRef: draft?.paymentRef || '',
      paymentUrl: draft?.paymentUrl || '',
    });
    setPaymentChoice('auto');
    setShowPaymentModal(true);

    if (rawCallbackStatus === 'cancel' || rawCallbackStatus === 'cancelled') {
      setPaymentModalError(
        t(
          'পেমেন্ট বাতিল করা হয়েছে। আপনার তথ্য সংরক্ষিত আছে — আবার চেষ্টা করতে পারেন।',
          'Payment was cancelled. Your form details are preserved so you can try again.'
        )
      );
      return;
    }

    if (rawCallbackStatus === 'failed') {
      setPaymentModalError(
        t(
          'অটো পেমেন্ট ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন অথবা ম্যানুয়াল পেমেন্ট নির্বাচন করুন।',
          'Auto Payment failed. Please try again or choose Manual Payment.'
        )
      );
      return;
    }

    if (rawCallbackStatus === 'success') {
      if (autoVerifiedInvoicesRef.current.has(callbackInvoiceId)) return;
      autoVerifiedInvoicesRef.current.add(callbackInvoiceId);
      setPaymentModalError(null);
      setIsVerifyingPayment(true);
      verifyAndSubmitPaidMicroJob({
        invoiceId: callbackInvoiceId,
        resellerName,
      })
        .then((res) => {
          if (res.ok && res.job) {
            try {
              sessionStorage.removeItem(PENDING_PAYMENT_DRAFT_KEY);
            } catch {
              // ignore
            }
            setShowPaymentModal(false);
            setActiveInvoice(null);
            setSubmittedJob(res.job);
            onShowToast?.(
              t(
                'পেমেন্ট যাচাই সফল! আপনার জব পোস্ট অ্যাডমিন অনুমোদনের জন্য জমা হয়েছে।',
                'Payment verified! Your job post has been submitted for admin approval.'
              ),
              'success'
            );
            void loadNotifications(true);
          } else {
            setPaymentModalError(
              res.messageBn ||
                t(
                  'পেমেন্ট এখনো নিশ্চিত হয়নি। পেমেন্ট সম্পন্ন করে "পেমেন্ট যাচাই ও সাবমিট করুন" বাটনে ক্লিক করুন।',
                  'Payment is not confirmed yet. Click "Verify & Submit" once payment completes.'
                )
            );
          }
        })
        .catch(() => {
          setPaymentModalError(
            t(
              'পেমেন্ট যাচাই করতে নেটওয়ার্ক সমস্যা হয়েছে। অনুগ্রহ করে আবার যাচাই করুন।',
              'Network error verifying payment. Please retry verification.'
            )
          );
        })
        .finally(() => {
          setIsVerifyingPayment(false);
        });
    }
  }, [isAuthenticated, loadNotifications, onShowToast, resellerName, t]);

  // Load Job Post History (Both My Posted Jobs + Owner Submitted Proofs Queue)
  const loadHistoryData = useCallback(
    async (forceRefresh = false) => {
      if (!isAuthenticated) return;
      setHistoryLoading(true);
      setOwnerQueueError(null);
      setMyJobsError(null);
      try {
        const [myRes, ownerRes] = await Promise.all([
          fetchMyMicroJobsAndClaims({ forceRefresh }),
          fetchOwnerSubmittedProofs({
            status: submissionFilter,
            jobId: selectedJobIdFilter,
            forceRefresh,
          }),
        ]);
        if (myRes.ok) {
          setMyPostedJobs(myRes.jobs);
        } else {
          setMyPostedJobs([]);
          setMyJobsError(
            myRes.messageBn ||
              t('আপনার পোস্ট করা জব তালিকা লোড করা যায়নি।', 'Could not load your posted jobs.')
          );
        }
        if (ownerRes.ok) {
          setOwnerSubmissions(ownerRes.submissions);
          setOwnerSummary(ownerRes.summary || null);
        } else {
          setOwnerSubmissions([]);
          setOwnerQueueError(
            ownerRes.messageBn ||
              t('জমা দেওয়া কাজের তালিকা লোড করা যায়নি।', 'Could not load submitted proofs.')
          );
        }
      } finally {
        setHistoryLoading(false);
      }
    },
    [isAuthenticated, submissionFilter, selectedJobIdFilter, t]
  );

  useEffect(() => {
    if (viewMode === 'history' && isAuthenticated) {
      void loadHistoryData(false);
    }
  }, [viewMode, isAuthenticated, loadHistoryData]);

  // Subscribe to Admin-configured Manual Payment receiving numbers (bKash, Nagad, Rocket, Upay)
  useEffect(() => {
    const unsubscribe = subscribeToPaymentGateways((gateways) => {
      setManualGateways(gateways);
    });
    return () => unsubscribe();
  }, []);

  const enabledManualMethods = useMemo(() => {
    const supported: MicroJobManualPaymentMethod[] = ['bkash', 'nagad', 'rocket', 'upay'];
    const labels: Record<MicroJobManualPaymentMethod, { bn: string; en: string }> = {
      bkash: { bn: 'বিকাশ (bKash)', en: 'bKash' },
      nagad: { bn: 'নগদ (Nagad)', en: 'Nagad' },
      rocket: { bn: 'রকেট (Rocket)', en: 'Rocket' },
      upay: { bn: 'উপায় (Upay)', en: 'Upay' },
    };
    return supported.map((method) => {
      const matched = manualGateways.find(
        (gw) => gw.type === method && gw.enabled !== false
      );
      return {
        method,
        labelBn: labels[method].bn,
        labelEn: labels[method].en,
        accountNumber: matched?.merchantNumber?.trim() || '',
        accountType: matched?.merchantType || 'personal',
        instructionsBn:
          matched?.instructionsBn ||
          `${labels[method].en} নম্বরে ঠিক পরিমাণ টাকা Send Money / Payment করে Transaction ID ও পেমেন্ট স্ক্রিনশট জমা দিন।`,
        isConfigured: Boolean(matched?.merchantNumber?.trim()),
      };
    });
  }, [manualGateways]);

  const activeManualMethodConfig = useMemo(() => {
    return (
      enabledManualMethods.find((m) => m.method === manualMethod) ||
      enabledManualMethods.find((m) => m.isConfigured) ||
      enabledManualMethods[0]
    );
  }, [enabledManualMethods, manualMethod]);

  // Fetch Auto Payment availability when opening Payment Selection Modal
  useEffect(() => {
    if (!showPaymentModal || gatewayConfig.loaded) return;
    void fetchMicroJobPaymentGatewayStatus().then((cfg) => {
      const methods = Array.from(
        new Set([...(cfg.enabledMethods || []), 'bkash', 'nagad', 'rocket', 'upay', 'card'])
      );
      setGatewayConfig({ loaded: true, ...cfg, enabledMethods: methods });
      if (methods.length > 0) {
        setSelectedPayMethod(methods[0]);
      }
    });
  }, [showPaymentModal, gatewayConfig.loaded]);

  const breakdown = useMemo(() => {
    const parsedLimit = Number(jobLimitInput);
    return calculateMicroJobBudgetBreakdown({
      totalBudgetBdt: totalBudgetInput,
      rewardPerTaskBdt: rewardInput,
      jobLimit: Number.isFinite(parsedLimit) ? parsedLimit : 0,
    });
  }, [totalBudgetInput, rewardInput, jobLimitInput]);

  const linkValidation = useMemo(() => {
    if (!jobLink.trim()) return { ok: true, normalized: '', messageBn: undefined };
    return validateMicroJobLink(jobLink);
  }, [jobLink]);

  const handleSelectSuggestedBudget = (bdt: number) => {
    const nextBudget = String(bdt);
    setTotalBudgetInput(nextBudget);
    const preview = calculateMicroJobBudgetBreakdown({
      totalBudgetBdt: nextBudget,
      rewardPerTaskBdt: rewardInput,
      jobLimit: 1,
    });
    if (preview.maxAllowedJobLimit > 0) {
      const currentLim = Math.trunc(Number(jobLimitInput) || 0);
      if (currentLim <= 0 || currentLim > preview.maxAllowedJobLimit) {
        setJobLimitInput(String(preview.maxAllowedJobLimit));
      }
    }
  };

  const handleSelectSuggestedReward = (bdt: number) => {
    const formatted = bdt < 1 ? bdt.toFixed(2) : String(bdt);
    setRewardInput(formatted);
    const preview = calculateMicroJobBudgetBreakdown({
      totalBudgetBdt: totalBudgetInput,
      rewardPerTaskBdt: formatted,
      jobLimit: 1,
    });
    if (preview.maxAllowedJobLimit > 0) {
      setJobLimitInput(String(preview.maxAllowedJobLimit));
    }
  };

  const handleApplyMaxLimit = () => {
    if (breakdown.maxAllowedJobLimit > 0) {
      setJobLimitInput(String(breakdown.maxAllowedJobLimit));
    }
  };

  const handleAutoCalculateBudget = () => {
    const rewardPoisha = parseBdtToExactPoisha(rewardInput);
    const limitNum = Math.trunc(Number(jobLimitInput) || 0);
    if (!rewardPoisha || rewardPoisha < MICRO_JOB_MIN_REWARD_POISHA || limitNum < 1) return;
    const recommendedPoisha = computeRecommendedTotalBudgetPoisha({
      rewardPerTaskPoisha: rewardPoisha,
      jobLimit: limitNum,
    });
    setTotalBudgetInput(formatPoishaAsBdt(recommendedPoisha).replace(/,/g, ''));
  };

  useEffect(() => {
    return () => {
      coverUploadAbortRef.current?.abort();
      manualScreenshotAbortRef.current?.abort();
    };
  }, []);

  const executeCoverImageUpload = useCallback(
    async (file: File) => {
      setErrorMessage(null);
      setCoverUploadError(null);

      if (!isAuthenticated || !authSession.uid) {
        setPendingCoverFile(file);
        const msg = t(
          'ছবি আপলোড করতে অনুগ্রহ করে আগে লগইন করুন।',
          'Please sign in before uploading a cover image.'
        );
        setCoverUploadError(msg);
        onRequireLogin();
        return;
      }

      // Cancel any prior in-flight cover upload before starting a new one
      coverUploadAbortRef.current?.abort();
      const controller = new AbortController();
      coverUploadAbortRef.current = controller;
      const uploadSeq = ++coverUploadSeqRef.current;

      setPendingCoverFile(file);
      setIsCompressingImage(true);
      setCoverUploadProgress(5);

      try {
        const previousPath = coverImageMeta?.storagePath || '';
        const up = await uploadMicroJobImageToStorage(file, {
          scope: 'cover',
          uid: authSession.uid,
          signal: controller.signal,
          onProgress: (pct) => {
            if (uploadSeq === coverUploadSeqRef.current) {
              setCoverUploadProgress(pct);
            }
          },
        });

        if (uploadSeq !== coverUploadSeqRef.current) return;

        if (up.ok && up.asset?.url) {
          if (previousPath && previousPath !== up.asset.storagePath) {
            void deleteMicroJobStorageFiles([previousPath]);
          }
          setImageUrl(up.asset.url);
          setCoverImageMeta(up.asset);
          setImageFileName(file.name);
          setPendingCoverFile(null);
          setCoverUploadError(null);
          setCoverUploadProgress(100);
          return;
        }

        const errText =
          up.errorBn ||
          t(
            'ছবি Firebase Storage-এ আপলোড করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
            'Failed to upload the selected cover image to Firebase Storage. Please retry.'
          );
        setCoverUploadError(errText);
        setCoverUploadProgress(0);
      } catch (err) {
        if (uploadSeq !== coverUploadSeqRef.current) return;
        setCoverUploadError(
          err instanceof Error && err.message
            ? err.message
            : t(
                'ছবি আপলোডের সময় অপ্রত্যাশিত ত্রুটি হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
                'An unexpected error occurred while uploading the cover image. Please retry.'
              )
        );
        setCoverUploadProgress(0);
      } finally {
        if (uploadSeq === coverUploadSeqRef.current) {
          setIsCompressingImage(false);
          if (coverUploadAbortRef.current === controller) {
            coverUploadAbortRef.current = null;
          }
        }
      }
    },
    [authSession.uid, coverImageMeta?.storagePath, isAuthenticated, onRequireLogin, t]
  );

  const handlePrimaryImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await executeCoverImageUpload(file);
  };

  const handleRetryCoverImageUpload = async () => {
    if (!pendingCoverFile || isCompressingImage) return;
    await executeCoverImageUpload(pendingCoverFile);
  };

  const handleCancelCoverImageUpload = () => {
    coverUploadAbortRef.current?.abort();
    coverUploadAbortRef.current = null;
    coverUploadSeqRef.current += 1;
    setIsCompressingImage(false);
    setCoverUploadProgress(0);
    setCoverUploadError(
      t('ছবি আপলোড বাতিল করা হয়েছে। প্রয়োজন হলে পুনরায় চেষ্টা করুন।', 'Image upload canceled.')
    );
  };

  const syncEditorContent = () => {
    const el = editorRef.current;
    if (!el) return;
    setDescriptionHtml(el.innerHTML);
    setDescriptionPlainLen((el.innerText || '').trim().length);
  };

  const runEditorCommand = (command: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand(command, false);
    } catch {
      // ignore unsupported browser command
    }
    syncEditorContent();
  };

  const handleInlineEditorImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const res = await compressMicroJobImageFile(file);
    if (!res.ok || !res.dataUrl) {
      setErrorMessage(res.errorBn || t('বর্ণনার ছবি যুক্ত করা যায়নি।', 'Could not insert image.'));
      return;
    }
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const imgHtml = `<p><img src="${res.dataUrl}" alt="Job Instruction" /></p>`;
    try {
      document.execCommand('insertHTML', false, imgHtml);
    } catch {
      el.innerHTML += imgHtml;
    }
    syncEditorContent();
  };

  const resetFormForNewPost = () => {
    coverUploadAbortRef.current?.abort();
    manualScreenshotAbortRef.current?.abort();
    coverUploadSeqRef.current += 1;
    manualScreenshotSeqRef.current += 1;
    if (!submittedJob && coverImageMeta?.storagePath) {
      void deleteMicroJobStorageFiles([coverImageMeta.storagePath]);
    }
    if (!submittedJob && manualScreenshotMeta?.storagePath) {
      void deleteMicroJobStorageFiles([manualScreenshotMeta.storagePath]);
    }
    setTitle('');
    setJobLink('');
    setTotalBudgetInput('100');
    setRewardInput('0.50');
    setJobLimitInput('196');
    setImageUrl('');
    setCoverImageMeta(null);
    setImageFileName('');
    setIsCompressingImage(false);
    setCoverUploadProgress(0);
    setCoverUploadError(null);
    setPendingCoverFile(null);
    setDescriptionHtml('');
    setDescriptionPlainLen(0);
    setProofInstructions('');
    setTermsAccepted(false);
    setErrorMessage(null);
    setSubmittedJob(null);
    setActiveInvoice(null);
    setManualTransactionId('');
    setManualScreenshotUrl('');
    setManualScreenshotMeta(null);
    setManualScreenshotName('');
    setIsCompressingManualScreenshot(false);
    setManualScreenshotProgress(0);
    setManualScreenshotError(null);
    setPendingManualScreenshotFile(null);
    setCopiedManualNumber(false);
    setPaymentModalError(null);
    setShowPaymentModal(false);
    setIdempotencyKey(generateMicroJobIdempotencyKey());
    if (editorRef.current) {
      editorRef.current.innerHTML = '';
    }
    try {
      sessionStorage.removeItem(PENDING_PAYMENT_DRAFT_KEY);
    } catch {
      // ignore
    }
  };

  const getCurrentDescription = () => {
    const html = editorRef.current ? editorRef.current.innerHTML : descriptionHtml;
    const plain = editorRef.current
      ? (editorRef.current.innerText || '').trim()
      : descriptionHtml.replace(/<[^>]+>/g, '').trim();
    return { html, plain };
  };

  // Validate form and open Payment Confirmation Modal BEFORE publishing
  const handleOpenPaymentConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);

    if (!isAuthenticated) {
      onRequireLogin();
      return;
    }
    if (title.trim().length < 3) {
      setErrorMessage(
        t('জব টাইটেল কমপক্ষে ৩ অক্ষরের হতে হবে।', 'Job title must be at least 3 characters.')
      );
      return;
    }
    const linkCheck = validateMicroJobLink(jobLink);
    if (!linkCheck.ok) {
      setErrorMessage(
        t('সঠিক http:// বা https:// জব লিঙ্ক দিন।', 'Please provide a valid http:// or https:// job link.')
      );
      return;
    }
    if (!breakdown.ok) {
      setErrorMessage(
        isBangla
          ? breakdown.errorMessageBn || 'বাজেট, প্রতি কাজের রিওয়ার্ড ও জব লিমিট সঠিকভাবে পূরণ করুন।'
          : 'Please check total budget, reward per task, and job limit so total reward fits inside net budget.'
      );
      return;
    }
    if (isCompressingImage) {
      setErrorMessage(
        t(
          'ছবি আপলোড এখনো চলছে। অনুগ্রহ করে আপলোড সম্পন্ন হওয়া পর্যন্ত অপেক্ষা করুন।',
          'Image upload is still in progress. Please wait until it finishes.'
        )
      );
      return;
    }
    if (!imageUrl) {
      setErrorMessage(t('জবের জন্য একটি কভার ছবি সিলেক্ট করুন।', 'Please upload a cover image for the job.'));
      return;
    }
    const { plain } = getCurrentDescription();
    if (plain.length < 10) {
      setErrorMessage(
        t('জব বর্ণনা কমপক্ষে ১০ অক্ষরের হতে হবে।', 'Job description must be at least 10 characters.')
      );
      return;
    }
    if (!termsAccepted) {
      setErrorMessage(
        t('জব পোস্ট করার আগে Terms & Conditions-এ সম্মতি দিন।', 'Please agree to the Terms & Conditions before proceeding.')
      );
      return;
    }

    setPaymentModalError(null);
    setShowPaymentModal(true);
  };

  // Payment Option B: Auto Payment — Initiate Server-Verified Checkout (no internal brand names shown to user)
  const handleStartAutoPaymentCheckout = async () => {
    if (isCreatingInvoice) return;
    setPaymentModalError(null);
    setIsCreatingInvoice(true);
    try {
      const linkCheck = validateMicroJobLink(jobLink);
      const { html } = getCurrentDescription();
      const res = await createMicroJobPaymentInvoice({
        title: title.trim(),
        jobLink: linkCheck.normalized,
        totalBudgetBdt: totalBudgetInput,
        rewardPerTaskBdt: rewardInput,
        jobLimit: Math.trunc(Number(jobLimitInput)),
        imageUrl,
        ...(coverImageMeta ? { coverImageMeta } : {}),
        descriptionHtml: html,
        proofInstructions: proofInstructions.trim(),
        termsAccepted: true,
        resellerName,
        preferredMethod: selectedPayMethod,
      });

      if (!res.ok || !res.invoiceId || !res.paymentUrl) {
        setPaymentModalError(
          res.messageBn ||
            t(
              'অটো পেমেন্ট সেশন শুরু করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন অথবা ম্যানুয়াল পেমেন্ট ব্যবহার করুন।',
              'Could not start Auto Payment checkout. Please try again or use Manual Payment.'
            )
        );
        return;
      }

      const nextInvoice = {
        invoiceId: res.invoiceId,
        paymentRef: res.paymentRef || '',
        paymentUrl: res.paymentUrl,
      };
      setActiveInvoice(nextInvoice);

      try {
        const draft: PendingPaymentDraft = {
          ...nextInvoice,
          title: title.trim(),
          jobLink: linkCheck.normalized,
          totalBudgetInput,
          rewardInput,
          jobLimitInput,
          imageUrl,
          ...(coverImageMeta ? { coverImageMeta } : {}),
          descriptionHtml: html,
          proofInstructions: proofInstructions.trim(),
        };
        sessionStorage.setItem(PENDING_PAYMENT_DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // ignore quota errors
      }
    } finally {
      setIsCreatingInvoice(false);
    }
  };

  // Payment Option B Step 2: Server-Side Verify Auto Payment & Submit Job
  const handleVerifyAutoPaymentAndSubmit = async () => {
    if (!activeInvoice || isVerifyingPayment) return;
    setPaymentModalError(null);
    setIsVerifyingPayment(true);
    try {
      const hasLocalFormValues = title.trim().length >= 3 && jobLink.trim().length > 0;
      const payload = hasLocalFormValues
        ? (() => {
            const linkCheck = validateMicroJobLink(jobLink);
            const { html } = getCurrentDescription();
            return {
              invoiceId: activeInvoice.invoiceId,
              title: title.trim(),
              jobLink: linkCheck.normalized,
              totalBudgetBdt: totalBudgetInput,
              rewardPerTaskBdt: rewardInput,
              jobLimit: Math.trunc(Number(jobLimitInput)),
              imageUrl,
              ...(coverImageMeta ? { coverImageMeta } : {}),
              descriptionHtml: html,
              proofInstructions: proofInstructions.trim(),
              termsAccepted: true,
              resellerName,
            };
          })()
        : {
            invoiceId: activeInvoice.invoiceId,
            resellerName,
          };
      const res = await verifyAndSubmitPaidMicroJob(payload);

      if (!res.ok || !res.job) {
        setPaymentModalError(
          res.messageBn ||
            t(
              'পেমেন্ট এখনো যাচাই হয়নি। পেমেন্ট সম্পন্ন করে আবার যাচাই করুন।',
              'Payment is not verified yet. Complete checkout and verify again.'
            )
        );
        return;
      }

      try {
        sessionStorage.removeItem(PENDING_PAYMENT_DRAFT_KEY);
      } catch {
        // ignore
      }
      setShowPaymentModal(false);
      setActiveInvoice(null);
      setSubmittedJob(res.job);
      onShowToast?.(
        t(
          'অটো পেমেন্ট যাচাই সফল! আপনার জব পোস্ট অ্যাডমিন অনুমোদনের জন্য জমা হয়েছে।',
          'Auto Payment verified! Your job post has been submitted for admin approval.'
        ),
        'success'
      );
      void loadNotifications(true);
    } finally {
      setIsVerifyingPayment(false);
    }
  };

  // Copy Admin-configured Manual Receiving Number
  const handleCopyManualNumber = async (num: string) => {
    const clean = num.trim();
    if (!clean) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(clean);
      } else {
        const ta = document.createElement('textarea');
        ta.value = clean;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedManualNumber(true);
      onShowToast?.(t(`নম্বর কপি হয়েছে: ${clean}`, `Number copied: ${clean}`), 'success');
      window.setTimeout(() => setCopiedManualNumber(false), 2500);
    } catch {
      onShowToast?.(t('নম্বর কপি করা যায়নি।', 'Failed to copy number.'), 'error');
    }
  };

  // Gallery upload for Manual Payment Screenshot
  const executeManualScreenshotUpload = useCallback(
    async (file: File) => {
      setPaymentModalError(null);
      setManualScreenshotError(null);

      if (!isAuthenticated || !authSession.uid) {
        setPendingManualScreenshotFile(file);
        setManualScreenshotError(
          t('স্ক্রিনশট আপলোড করতে অনুগ্রহ করে আগে লগইন করুন।', 'Please sign in before uploading a screenshot.')
        );
        onRequireLogin();
        return;
      }

      manualScreenshotAbortRef.current?.abort();
      const controller = new AbortController();
      manualScreenshotAbortRef.current = controller;
      const uploadSeq = ++manualScreenshotSeqRef.current;

      setPendingManualScreenshotFile(file);
      setIsCompressingManualScreenshot(true);
      setManualScreenshotProgress(5);

      try {
        const previousPath = manualScreenshotMeta?.storagePath || '';
        const up = await uploadMicroJobImageToStorage(file, {
          scope: 'cover',
          uid: authSession.uid,
          signal: controller.signal,
          onProgress: (pct) => {
            if (uploadSeq === manualScreenshotSeqRef.current) {
              setManualScreenshotProgress(pct);
            }
          },
        });
        if (uploadSeq !== manualScreenshotSeqRef.current) return;

        if (up.ok && up.asset?.url) {
          if (previousPath && previousPath !== up.asset.storagePath) {
            void deleteMicroJobStorageFiles([previousPath]);
          }
          setManualScreenshotUrl(up.asset.url);
          setManualScreenshotMeta(up.asset);
          setManualScreenshotName(file.name);
          setPendingManualScreenshotFile(null);
          setManualScreenshotError(null);
          setManualScreenshotProgress(100);
          return;
        }

        const errText =
          up.errorBn ||
          t('পেমেন্ট স্ক্রিনশট আপলোড করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।', 'Could not upload payment screenshot. Please retry.');
        setManualScreenshotError(errText);
        setManualScreenshotProgress(0);
      } catch (err) {
        if (uploadSeq !== manualScreenshotSeqRef.current) return;
        setManualScreenshotError(
          err instanceof Error && err.message
            ? err.message
            : t('পেমেন্ট স্ক্রিনশট আপলোডে ত্রুটি হয়েছে। আবার চেষ্টা করুন।', 'Failed to upload screenshot. Please retry.')
        );
        setManualScreenshotProgress(0);
      } finally {
        if (uploadSeq === manualScreenshotSeqRef.current) {
          setIsCompressingManualScreenshot(false);
          if (manualScreenshotAbortRef.current === controller) {
            manualScreenshotAbortRef.current = null;
          }
        }
      }
    },
    [authSession.uid, isAuthenticated, manualScreenshotMeta?.storagePath, onRequireLogin, t]
  );

  const handleManualScreenshotChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await executeManualScreenshotUpload(file);
  };

  const handleRetryManualScreenshotUpload = async () => {
    if (!pendingManualScreenshotFile || isCompressingManualScreenshot) return;
    await executeManualScreenshotUpload(pendingManualScreenshotFile);
  };

  // Payment Option A: Manual Payment Submission (Enters Admin Manual Payment Verification Queue)
  const handleSubmitManualPayment = async () => {
    if (isSubmitting) return;
    setPaymentModalError(null);

    const receivingNumber = activeManualMethodConfig?.accountNumber || '';
    if (!receivingNumber) {
      setPaymentModalError(
        t(
          'এই পেমেন্ট মেথডের রিসিভিং নম্বর অ্যাডমিন প্যানেলে সেট করা নেই। অন্য মেথড নির্বাচন করুন।',
          'No receiving number is configured for this method yet. Please select another method.'
        )
      );
      return;
    }

    const trxId = manualTransactionId.trim();
    if (trxId.length < 4) {
      setPaymentModalError(
        t(
          'সঠিক Transaction ID লিখুন (কমপক্ষে ৪ অক্ষর)।',
          'Please enter a valid Transaction ID (at least 4 characters).'
        )
      );
      return;
    }

    if (!manualScreenshotUrl) {
      setPaymentModalError(
        t(
          'গ্যালারি থেকে পেমেন্টের স্ক্রিনশট আপলোড করুন।',
          'Please upload your payment screenshot from gallery.'
        )
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const linkCheck = validateMicroJobLink(jobLink);
      const { html } = getCurrentDescription();
      const res = await submitManualPaymentJobPost({
        title: title.trim(),
        jobLink: linkCheck.normalized,
        totalBudgetBdt: totalBudgetInput,
        rewardPerTaskBdt: rewardInput,
        jobLimit: Math.trunc(Number(jobLimitInput)),
        imageUrl,
        ...(coverImageMeta ? { coverImageMeta } : {}),
        descriptionHtml: html,
        proofInstructions: proofInstructions.trim(),
        termsAccepted: true,
        idempotencyKey,
        resellerName,
        paymentMode: 'manual',
        manualPaymentMethod: activeManualMethodConfig.method,
        manualPaymentNumber: receivingNumber,
        manualTransactionId: trxId,
        manualPaymentScreenshotUrl: manualScreenshotUrl,
      });

      if (!res.ok || !res.job) {
        setPaymentModalError(
          res.messageBn || t('ম্যানুয়াল পেমেন্ট জমা দেওয়া যায়নি।', 'Could not submit manual payment.')
        );
        return;
      }

      setShowPaymentModal(false);
      setSubmittedJob(res.job);
      setManualTransactionId('');
      setManualScreenshotUrl('');
      setManualScreenshotName('');
      onShowToast?.(
        t(
          'আপনার ম্যানুয়াল পেমেন্ট ও জব পোস্ট জমা হয়েছে। অ্যাডমিন পেমেন্ট যাচাই ও অনুমোদন করলে জবটি প্রকাশিত হবে।',
          'Manual payment & job post submitted. Admin will verify payment first, then review & publish your job.'
        ),
        'success'
      );
      void loadNotifications(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  // PART 2 Tab A: Owner Approve / Reject Proof Handlers
  const openReviewModal = (item: OwnerMicroJobSubmissionView) => {
    setInspectSubmission(item);
    setConfirmApproveStep(false);
    setShowRejectBox(false);
    setRejectReasonInput('');
    setReviewModalError(null);
  };

  const handleOwnerApprove = async (item: OwnerMicroJobSubmissionView) => {
    if (reviewBusyId) return;
    setReviewBusyId(item.claimId);
    setReviewModalError(null);
    try {
      const res = await ownerApproveSubmission(item.claimId);
      if (!res.ok) {
        setReviewModalError(
          res.messageBn || t('প্রমাণ অনুমোদন করা যায়নি।', 'Failed to approve submission.')
        );
        return;
      }
      onShowToast?.(
        t('কাজের প্রমাণ সফলভাবে অনুমোদন হয়েছে।', 'Task proof approved successfully.'),
        'success'
      );
      if (res.submission) {
        setInspectSubmission(res.submission);
      }
      setConfirmApproveStep(false);
      await loadHistoryData(true);
      void loadNotifications(true);
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleOwnerReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectSubmission || reviewBusyId) return;
    const reason = rejectReasonInput.trim();
    if (reason.length < 3) {
      setReviewModalError(
        t('বাতিলের জন্য কমপক্ষে ৩ অক্ষরের কারণ লিখুন।', 'Please provide a rejection reason (at least 3 characters).')
      );
      return;
    }
    setReviewBusyId(inspectSubmission.claimId);
    setReviewModalError(null);
    try {
      const res = await ownerRejectSubmission(inspectSubmission.claimId, reason);
      if (!res.ok) {
        setReviewModalError(
          res.messageBn || t('প্রমাণ বাতিল করা যায়নি।', 'Failed to reject submission.')
        );
        return;
      }
      onShowToast?.(
        t('কাজের প্রমাণ বাতিল করা হয়েছে এবং কর্মীকে কারণ জানানো হয়েছে।', 'Task proof rejected and worker notified.'),
        'info'
      );
      if (res.submission) {
        setInspectSubmission(res.submission);
      }
      setShowRejectBox(false);
      setRejectReasonInput('');
      await loadHistoryData(true);
      void loadNotifications(true);
    } finally {
      setReviewBusyId(null);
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

  const renderSubmissionStatusBadge = (item: OwnerMicroJobSubmissionView) => {
    if (item.status === 'paid') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
          <CheckCircle2 className="w-3 h-3" />
          <span>{t('অনুমোদিত ও পরিশোধিত', 'Approved & Paid')}</span>
        </span>
      );
    }
    if (item.status === 'verified_pending_payout') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
          <CheckCircle2 className="w-3 h-3" />
          <span>{t('অনুমোদিত', 'Approved')}</span>
        </span>
      );
    }
    if (item.status === 'rejected') {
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
        <span>{t('রিভিউ অপেক্ষমাণ', 'Pending Review')}</span>
      </span>
    );
  };

  const renderJobStatusBadge = (job: MicroJobRecord) => {
    switch (job.status) {
      case 'approved':
        return (
          <span className="px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
            {t('সক্রিয়', 'Active')}
          </span>
        );
      case 'completed':
        return (
          <span className="px-2.5 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 text-[11px] font-bold">
            {t('সম্পন্ন', 'Completed')}
          </span>
        );
      case 'paused':
        return (
          <span className="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold">
            {t('বিরতিতে', 'Paused')}
          </span>
        );
      case 'rejected':
        return (
          <span className="px-2.5 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-bold">
            {t('বাতিল', 'Rejected')}
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold">
            {t('অ্যাডমিন অনুমোদনের অপেক্ষায়', 'Pending Approval')}
          </span>
        );
    }
  };

  return (
    <div className="min-h-[calc(100vh-140px)] bg-[#F7F8FA] pb-16 overflow-x-hidden">
      {/* Al Fatiha Yellow Header Banner */}
      <div className="bg-gradient-to-r from-[#FACC15] via-[#F5C542] to-[#EAB308] text-slate-950">
        <div className="max-w-2xl mx-auto px-3.5 sm:px-5 pt-4 pb-10">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                if (viewMode === 'history') {
                  setViewMode('form');
                } else {
                  onNavigate('/');
                }
              }}
              className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 bg-white/85 hover:bg-white px-3.5 rounded-xl shadow-xs transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{viewMode === 'history' ? t('ফর্মে ফিরুন', 'Back to Form') : t('হোম', 'Home')}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('/services/micro-job')}
                className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 bg-white/85 hover:bg-white px-3 rounded-xl shadow-xs transition-colors"
              >
                <Briefcase className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="hidden sm:inline">{t('মাইক্রো জব', 'Micro Jobs')}</span>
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

              {/* Top History Icon matching Screenshot 3 — stays INSIDE Job Post */}
              <button
                type="button"
                onClick={() => {
                  if (!isAuthenticated) {
                    onRequireLogin();
                    return;
                  }
                  setViewMode((prev) => (prev === 'history' ? 'form' : 'history'));
                }}
                aria-label={t('জব পোস্ট হিস্ট্রি', 'Job Post History')}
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

          <div className="mt-4">
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950">
              {viewMode === 'history'
                ? t('জব পোস্ট হিস্ট্রি', 'Job Post History')
                : t('নতুন জব পোস্ট করুন', 'Post a Micro Job')}
            </h1>
            <p className="text-xs sm:text-sm text-slate-900/80 mt-1">
              {viewMode === 'history'
                ? t(
                    'আপনার জবে জমা দেওয়া কাজের প্রমাণ রিভিউ করুন এবং আপনার পোস্ট করা জবের অগ্রগতি দেখুন।',
                    'Review submitted worker proofs for your jobs and track your posted job campaigns.'
                  )
                : t(
                    'সঠিক বাজেট ও কাজের নির্দেশনা দিয়ে জব পোস্ট করুন। পেমেন্ট ও অ্যাডমিন অনুমোদনের পর এটি প্রকাশিত হবে।',
                    'Submit your task instructions and budget. Jobs go live after payment and admin approval.'
                  )}
            </p>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="max-w-2xl mx-auto px-3 sm:px-5 -mt-6">
        {!isAuthenticated ? (
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 sm:p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6 text-amber-600" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              {t('জব পোস্ট করতে লগইন প্রয়োজন', 'Login Required to Post a Job')}
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {t(
                'নিরাপদ জব পোস্ট, পেমেন্ট এবং জমা দেওয়া কাজের প্রমাণ রিভিউ করতে অনুগ্রহ করে লগইন করুন।',
                'Sign in to post jobs, complete payment safely, and review submitted worker proofs.'
              )}
            </p>
            <button
              type="button"
              onClick={onRequireLogin}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-bold text-sm shadow-sm transition-colors"
            >
              <span>{t('লগইন / রেজিস্টার করুন', 'Sign In / Register')}</span>
            </button>
          </div>
        ) : viewMode === 'history' ? (
          /* =================================================================
             PART 2 — IN-SECTION JOB POST HISTORY (TWO TABS: Submitted Proofs + My Posted Jobs)
             ================================================================= */
          <div className="space-y-4">
            {/* Segmented Tab Switcher */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setHistoryTab('submitted_proofs')}
                className={`min-h-[46px] rounded-xl px-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                  historyTab === 'submitted_proofs'
                    ? 'bg-[#FACC15] text-slate-950 shadow-xs'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <UserCheck className="w-4 h-4 shrink-0" />
                <span className="truncate">{t('জমা দেওয়া কাজ', 'Submitted Proofs')}</span>
                {(ownerSummary?.pendingCount ?? 0) > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-950 text-amber-300 font-mono text-[10px]">
                    {ownerSummary?.pendingCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setHistoryTab('my_jobs')}
                className={`min-h-[46px] rounded-xl px-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                  historyTab === 'my_jobs'
                    ? 'bg-[#FACC15] text-slate-950 shadow-xs'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Briefcase className="w-4 h-4 shrink-0" />
                <span className="truncate">{t('আমার পোস্ট করা জব', 'My Posted Jobs')}</span>
                <span className="px-1.5 py-0.5 rounded-md bg-white/80 text-slate-800 border border-slate-200 font-mono text-[10px]">
                  {myPostedJobs.length}
                </span>
              </button>
            </div>

            {historyTab === 'submitted_proofs' ? (
              <div className="space-y-3.5">
                {/* 24h Auto-Approval Policy Reminder */}
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    {t(
                      'কর্মীর জমা দেওয়া প্রমাণ ২৪ ঘণ্টার মধ্যে অনুমোদন বা বাতিল না করলে সিস্টেম স্বয়ংক্রিয়ভাবে সেটি অনুমোদন করবে।',
                      'Any submitted proof not reviewed within 24 hours is automatically approved by the server.'
                    )}
                  </span>
                </div>

                {/* Filters Bar */}
                <div className="bg-white rounded-2xl border border-slate-200/80 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'all', label: t('সবগুলো', 'All') },
                          { id: 'pending', label: t('অপেক্ষমাণ', 'Pending') },
                          { id: 'approved', label: t('অনুমোদিত', 'Approved') },
                          { id: 'rejected', label: t('বাতিল', 'Rejected') },
                        ] as Array<{ id: OwnerSubmissionFilter; label: string }>
                      ).map((f) => {
                        const active = submissionFilter === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setSubmissionFilter(f.id)}
                            className={`min-h-[38px] px-3 rounded-xl text-xs font-bold transition-colors ${
                              active
                                ? 'bg-slate-950 text-amber-300'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {f.label}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={historyLoading}
                      onClick={() => void loadHistoryData(true)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
                      <span>{t('রিফ্রেশ', 'Refresh')}</span>
                    </button>
                  </div>

                  {myPostedJobs.length > 0 && (
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedJobIdFilter}
                        onChange={(e) => setSelectedJobIdFilter(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:border-amber-500"
                      >
                        <option value="">{t('আমার সব জবের প্রমাণ দেখুন', 'All My Posted Jobs')}</option>
                        {myPostedJobs.map((j) => (
                          <option key={j.jobId} value={j.jobId}>
                            #{j.numericJobId} — {j.title}
                          </option>
                        ))}
                      </select>
                      {selectedJobIdFilter && (
                        <button
                          type="button"
                          onClick={() => setSelectedJobIdFilter('')}
                          className="min-h-[40px] px-3 rounded-xl bg-amber-100 text-amber-900 text-xs font-bold shrink-0"
                        >
                          {t('সব', 'Clear')}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {ownerQueueError && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>{ownerQueueError}</span>
                  </div>
                )}

                {historyLoading ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
                    <Loader2 className="w-6 h-6 animate-spin text-amber-600 mx-auto" />
                    <p className="text-xs text-slate-500">{t('তালিকা লোড হচ্ছে...', 'Loading submissions...')}</p>
                  </div>
                ) : ownerQueueError ? null : ownerSubmissions.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
                    <UserCheck className="w-8 h-8 text-slate-300 mx-auto" />
                    <h3 className="text-sm font-bold text-slate-900">
                      {t('এখনো কোনো কাজের প্রমাণ জমা হয়নি', 'No submitted proofs found')}
                    </h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      {t(
                        'কর্মীরা আপনার অনুমোদিত জবের কাজ সম্পন্ন করে প্রমাণ জমা দিলে এখানে দেখতে ও রিভিউ করতে পারবেন।',
                        'When workers submit proof for your approved jobs, they will appear here for your review.'
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {ownerSubmissions.map((item) => {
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
                              {item.jobImageUrl && (
                                <img
                                  src={item.jobImageUrl}
                                  alt={item.jobTitle}
                                  className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                                />
                              )}
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {renderSubmissionStatusBadge(item)}
                                  {item.autoApproved && (
                                    <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                                      {t('২৪ ঘণ্টা অটো-অ্যাপ্রুভড', 'Auto-Approved (24h)')}
                                    </span>
                                  )}
                                </div>
                                <h3 className="text-sm font-bold text-slate-900 truncate">
                                  #{item.numericJobId} · {item.jobTitle}
                                </h3>
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-600">
                                  <span className="font-semibold text-slate-800">
                                    {item.workerName}
                                  </span>
                                  <span className="font-mono text-slate-500">
                                    ID: {item.workerPublicId}
                                  </span>
                                  <span>{formatDateTime(item.submittedAt, isBangla)}</span>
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
                            <div
                              className={`rounded-xl px-3 py-2 text-[11px] font-semibold flex items-center gap-1.5 ${
                                countdown.expired
                                  ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                  : 'bg-amber-50 text-amber-900 border border-amber-200'
                              }`}
                            >
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>{countdown.label}</span>
                            </div>
                          )}

                          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2">
                            <p className="text-xs text-slate-800 whitespace-pre-wrap break-words line-clamp-3">
                              {item.proofText}
                            </p>
                            {gallery.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {gallery.map((img, i) => (
                                  <button
                                    key={`${item.claimId}-img-${i}`}
                                    type="button"
                                    onClick={() => setLightboxImage(img)}
                                    className="w-16 h-16 rounded-lg overflow-hidden border border-slate-200 bg-white hover:opacity-90"
                                  >
                                    <img
                                      src={img}
                                      alt={`Proof ${i + 1}`}
                                      className="w-full h-full object-cover"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {item.status === 'rejected' && item.rejectionReason && (
                            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-900">
                              <strong>{t('বাতিলের কারণ:', 'Rejection Reason:')}</strong>{' '}
                              {item.rejectionReason}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => openReviewModal(item)}
                              className="min-h-[44px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                            >
                              <Eye className="w-4 h-4" />
                              <span>
                                {item.status === 'submitted_pending_verification'
                                  ? t('প্রমাণ দেখুন ও রিভিউ করুন', 'Review Proof')
                                  : t('বিস্তারিত দেখুন', 'View Details')}
                              </span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* =================================================================
                 PART 2 — TAB B: MY POSTED JOBS
                 ================================================================= */
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600">
                    {t(`মোট পোস্ট করা জব: ${myPostedJobs.length}`, `Total Posted Jobs: ${myPostedJobs.length}`)}
                  </span>
                  <button
                    type="button"
                    disabled={historyLoading}
                    onClick={() => void loadHistoryData(true)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-white border border-slate-200 text-slate-800 text-xs font-bold"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
                    <span>{t('রিফ্রেশ', 'Refresh')}</span>
                  </button>
                </div>

                {historyLoading ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
                    <Loader2 className="w-6 h-6 animate-spin text-amber-600 mx-auto" />
                    <p className="text-xs text-slate-500">{t('আপনার জব লোড হচ্ছে...', 'Loading your jobs...')}</p>
                  </div>
                ) : myJobsError ? (
                  <div className="rounded-2xl bg-rose-50 border border-rose-200 p-5 text-center space-y-2.5">
                    <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
                    <p className="text-xs text-rose-800">{myJobsError}</p>
                    <button
                      type="button"
                      onClick={() => void loadHistoryData(true)}
                      className="min-h-[40px] px-4 rounded-xl bg-white border border-rose-200 text-rose-900 font-bold text-xs"
                    >
                      {t('আবার চেষ্টা করুন', 'Try Again')}
                    </button>
                  </div>
                ) : myPostedJobs.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                    <Briefcase className="w-8 h-8 text-slate-300 mx-auto" />
                    <h3 className="text-sm font-bold text-slate-900">
                      {t('আপনি এখনো কোনো জব পোস্ট করেননি', 'You have not posted any jobs yet')}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setViewMode('form')}
                      className="min-h-[44px] px-5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-bold text-xs"
                    >
                      {t('প্রথম জব পোস্ট করুন', 'Post Your First Job')}
                    </button>
                  </div>
                ) : (
                  myPostedJobs.map((job) => {
                    const pct =
                      job.jobLimit > 0
                        ? Math.min(100, Math.round((job.claimedTasksCount / job.jobLimit) * 100))
                        : 0;
                    return (
                      <div
                        key={job.jobId}
                        className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-3"
                      >
                        <div className="flex items-start gap-3">
                          {job.imageUrl && (
                            <img
                              src={job.imageUrl}
                              alt={job.title}
                              className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                            />
                          )}
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono font-bold text-[10px]">
                                #{job.numericJobId}
                              </span>
                              {renderJobStatusBadge(job)}
                              {(job.paymentStatus === 'paid_via_zinipay' ||
                                job.paymentStatus === 'paid_via_auto_gateway') && (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                                  {t('অটো পেমেন্ট পরিশোধিত', 'Paid via Auto Payment')}
                                </span>
                              )}
                              {job.paymentStatus === 'manual_payment_verified' && (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                                  {t('ম্যানুয়াল পেমেন্ট অনুমোদিত', 'Manual Payment Verified')}
                                </span>
                              )}
                              {job.paymentMode === 'manual' &&
                                job.manualPaymentStatus === 'pending_verification' && (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                    {t('ম্যানুয়াল পেমেন্ট যাচাই অপেক্ষমাণ', 'Manual Payment Pending')}
                                  </span>
                                )}
                            </div>
                            <h3 className="text-sm font-bold text-slate-900 break-words">
                              {job.title}
                            </h3>
                            <div className="text-[11px] text-slate-500">
                              {formatDateTime(job.createdAt, isBangla)}
                            </div>
                          </div>
                        </div>

                        {/* Real Backend Task Counters & Progress Bar */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                            <span>
                              {t(
                                `অগ্রগতি: ${job.claimedTasksCount} / ${job.jobLimit} (${pct}%)`,
                                `Progress: ${job.claimedTasksCount} / ${job.jobLimit} (${pct}%)`
                              )}
                            </span>
                            <span className="text-emerald-700">
                              {t(`অনুমোদিত: ${job.completedTasksCount}`, `Approved: ${job.completedTasksCount}`)}
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-[#EAB308] rounded-full transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        {/* Budget Summary Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs">
                          <div>
                            <div className="text-[10px] text-slate-500">{t('মোট বাজেট', 'Total Budget')}</div>
                            <div className="font-mono font-bold text-slate-900">
                              ৳{formatPoishaAsBdt(job.totalBudgetPoisha)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500">
                              {t(`চার্জ (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%)`, `Fee (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%)`)}
                            </div>
                            <div className="font-mono font-bold text-rose-700">
                              -৳{formatPoishaAsBdt(job.companyChargePoisha)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500">{t('প্রতি কাজ', 'Per Task')}</div>
                            <div className="font-mono font-bold text-emerald-700">
                              ৳{formatPoishaAsBdt(job.rewardPerTaskPoisha)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-500">{t('বাকি কাজ', 'Remaining')}</div>
                            <div className="font-mono font-bold text-slate-900">
                              {job.remainingTasksCount}
                            </div>
                          </div>
                        </div>

                        {job.status === 'rejected' && job.rejectionReason && (
                          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900">
                            <strong>{t('অ্যাডমিন বাতিলের কারণ:', 'Admin Rejection Reason:')}</strong>{' '}
                            {job.rejectionReason}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <a
                            href={job.jobLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline truncate max-w-[60%]"
                          >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{job.jobLink}</span>
                          </a>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedJobIdFilter(job.jobId);
                              setHistoryTab('submitted_proofs');
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-bold transition-colors"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>{t('জমা দেওয়া প্রমাণ দেখুন', 'View Submitted Proofs')}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        ) : submittedJob ? (
          /* =================================================================
             SUCCESS CONFIRMATION VIEW
             ================================================================= */
          <div className="bg-white rounded-3xl border border-emerald-200 shadow-sm p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-block text-[11px] font-bold text-amber-900 bg-amber-100 border border-amber-200 px-2.5 py-0.5 rounded-md">
                    #{submittedJob.numericJobId}
                  </span>
                  {submittedJob.paymentStatus === 'paid_via_zinipay' ||
                  submittedJob.paymentStatus === 'paid_via_auto_gateway' ||
                  submittedJob.paymentStatus === 'manual_payment_verified' ? (
                    <span className="inline-block text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 rounded-md">
                      {t('পেমেন্ট যাচাই সম্পন্ন', 'Payment Verified')}
                    </span>
                  ) : (
                    <span className="inline-block text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-md">
                      {t(
                        'ধাপ ১: পেমেন্ট যাচাই অপেক্ষমাণ → ধাপ ২: জব অনুমোদন',
                        'Step 1: Payment Verification Pending → Step 2: Job Review'
                      )}
                    </span>
                  )}
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  {t(
                    'আপনার জব পোস্ট সফলভাবে জমা হয়েছে!',
                    'Your job post has been submitted successfully!'
                  )}
                </h2>
                <p className="text-xs text-slate-600">
                  {t(
                    'অ্যাডমিন যাচাই ও অনুমোদন করলেই জবটি মাইক্রো জব ফিডে প্রকাশিত হবে।',
                    'Once an administrator approves your job post, it will appear live in the Micro Job feed.'
                  )}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-slate-500">{t('জব আইডি', 'Job ID')}</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5">
                  #{submittedJob.numericJobId}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('মোট বাজেট', 'Total Budget')}</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5">
                  ৳{formatPoishaAsBdt(submittedJob.totalBudgetPoisha)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">
                  {t(`কোম্পানি চার্জ (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%)`, `Platform Fee (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%)`)}
                </div>
                <div className="font-mono font-bold text-rose-700 mt-0.5">
                  -৳{formatPoishaAsBdt(submittedJob.companyChargePoisha)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('নিট বাজেট', 'Net Worker Budget')}</div>
                <div className="font-mono font-bold text-emerald-700 mt-0.5">
                  ৳{formatPoishaAsBdt(submittedJob.netBudgetPoisha)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('প্রতি কাজ', 'Reward Per Task')}</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5">
                  ৳{formatPoishaAsBdt(submittedJob.rewardPerTaskPoisha)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('জব লিমিট', 'Task Limit')}</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5">
                  {submittedJob.jobLimit}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setSubmittedJob(null);
                  setHistoryTab('my_jobs');
                  setViewMode('history');
                }}
                className="min-h-[48px] flex-1 px-4 rounded-xl bg-slate-950 hover:bg-slate-800 text-amber-300 font-bold text-sm transition-colors"
              >
                {t('জব পোস্ট হিস্ট্রি দেখুন', 'Open Job Post History')}
              </button>
              <button
                type="button"
                onClick={resetFormForNewPost}
                className="min-h-[48px] flex-1 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-bold text-sm transition-colors"
              >
                {t('আরও একটি জব পোস্ট করুন', 'Post Another Job')}
              </button>
            </div>
          </div>
        ) : (
          /* =================================================================
             PART 1 — ADD MICRO JOB FORM
             ================================================================= */
          <form
            onSubmit={handleOpenPaymentConfirmation}
            className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-5 sm:p-7 space-y-5"
          >
            {errorMessage && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs sm:text-sm text-rose-800 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* 1. Job Title */}
            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-slate-900">
                {t('জব টাইটেল', 'Job Title')} <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('আপনার জব টাইটেল লিখুন', 'Enter a clear task title')}
                className="w-full min-h-[48px] px-4 rounded-2xl bg-[#F8F9FB] border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 transition-colors"
              />
            </div>

            {/* 2. Job Link */}
            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-slate-900">
                {t('জব লিঙ্ক', 'Job Link')} <span className="text-rose-600">*</span>
              </label>
              <input
                type="url"
                required
                maxLength={500}
                value={jobLink}
                onChange={(e) => setJobLink(e.target.value)}
                placeholder={t('আপনার জব লিঙ্ক লিখুন (https://...)', 'Enter exact task URL (https://...)')}
                className={`w-full min-h-[48px] px-4 rounded-2xl bg-[#F8F9FB] border text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none transition-colors ${
                  jobLink.trim() && !linkValidation.ok
                    ? 'border-rose-400 focus:border-rose-500'
                    : 'border-slate-200 focus:border-amber-500'
                }`}
              />
              {jobLink.trim() && !linkValidation.ok && (
                <p className="text-xs text-rose-600">
                  {t('সঠিক http:// বা https:// লিঙ্ক দিন।', 'Enter a valid http:// or https:// URL.')}
                </p>
              )}
            </div>

            {/* 3. Total Job Budget */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="block text-sm font-bold text-slate-900">
                  {t(
                    `মোট জব বাজেট (সর্বনিম্ন ৳${MICRO_JOB_MIN_BUDGET_BDT} · বড় বাজেট সাপোর্টেড)`,
                    `Total Job Budget (Min ৳${MICRO_JOB_MIN_BUDGET_BDT} · Large Budgets Supported)`
                  )}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <button
                  type="button"
                  onClick={handleAutoCalculateBudget}
                  className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded-lg transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('অটো বাজেট হিসাব', 'Auto-fit Budget')}</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {MICRO_JOB_SUGGESTED_BUDGETS_BDT.map((amt) => {
                  const isSelected = Number(totalBudgetInput) === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => handleSelectSuggestedBudget(amt)}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold border transition-colors ${
                        isSelected
                          ? 'bg-slate-950 text-amber-300 border-slate-950'
                          : 'bg-[#F8F9FB] text-slate-700 border-slate-200 hover:border-amber-400'
                      }`}
                    >
                      ৳{amt.toLocaleString('en-US')}
                    </button>
                  );
                })}
              </div>
              <input
                type="number"
                required
                min={MICRO_JOB_MIN_BUDGET_BDT}
                max={MICRO_JOB_MAX_BUDGET_BDT}
                step="0.01"
                value={totalBudgetInput}
                onChange={(e) => setTotalBudgetInput(e.target.value)}
                placeholder={t('কাস্টম বাজেট লিখুন', 'Enter custom total budget')}
                className="w-full min-h-[48px] px-4 rounded-2xl bg-[#F8F9FB] border border-slate-200 text-sm font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 transition-colors"
              />
            </div>

            {/* 4. Two-Column Row: Job Limit + Reward Per Task */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 items-end">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <label className="block text-sm font-bold text-slate-900">
                    {t('জব লিমিট', 'Task Limit')} <span className="text-rose-600">*</span>
                  </label>
                  {breakdown.maxAllowedJobLimit > 0 && (
                    <button
                      type="button"
                      onClick={handleApplyMaxLimit}
                      className="text-[11px] font-bold text-emerald-700 hover:underline"
                    >
                      {t(`সর্বোচ্চ ${breakdown.maxAllowedJobLimit}`, `Max ${breakdown.maxAllowedJobLimit}`)}
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  required
                  min={1}
                  step={1}
                  value={jobLimitInput}
                  onChange={(e) => setJobLimitInput(e.target.value)}
                  placeholder={t('কাজের সংখ্যা', 'Number of tasks')}
                  className="w-full min-h-[48px] px-3.5 rounded-2xl bg-[#F8F9FB] border border-slate-200 text-sm font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-bold text-slate-900 leading-snug">
                  {t('প্রতি কাজের পুরস্কার', 'Reward Per Task')} <span className="text-rose-600">*</span>
                </label>
                <input
                  type="number"
                  required
                  min={poishaToBdtNumber(MICRO_JOB_MIN_REWARD_POISHA)}
                  step="0.01"
                  value={rewardInput}
                  onChange={(e) => setRewardInput(e.target.value)}
                  placeholder="0.50"
                  className="w-full min-h-[48px] px-3.5 rounded-2xl bg-[#F8F9FB] border border-slate-200 text-sm font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 transition-colors"
                />
              </div>
            </div>

            {/* Suggested Rewards */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-600">
                {t('দ্রুত পুরস্কার নির্বাচন (সর্বনিম্ন ৳0.50):', 'Quick reward presets (min ৳0.50):')}
              </div>
              <div className="flex flex-wrap gap-2">
                {MICRO_JOB_SUGGESTED_REWARDS_BDT.map((r) => {
                  const isSelected = Math.abs(Number(rewardInput) - r) < 0.001;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => handleSelectSuggestedReward(r)}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold border transition-colors ${
                        isSelected
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-[#F8F9FB] text-slate-700 border-slate-200 hover:border-emerald-400'
                      }`}
                    >
                      ৳{r < 1 ? r.toFixed(2) : r}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Financial Summary */}
            <div
              className={`rounded-2xl border p-4 space-y-2.5 text-xs ${
                breakdown.ok
                  ? 'bg-amber-50/60 border-amber-200'
                  : 'bg-rose-50/70 border-rose-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>{t('পেমেন্ট ও ২% চার্জ হিসাব', 'Budget & 2% Charge Breakdown')}</span>
                </span>
                <span
                  className={`font-bold px-2 py-0.5 rounded-md text-[11px] ${
                    breakdown.ok
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {breakdown.ok ? t('সঠিক', 'Valid') : t('সমন্বয় প্রয়োজন', 'Check Values')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-y-1.5 gap-x-4 pt-1 border-t border-slate-200/70">
                <span className="text-slate-600">{t('মোট জব বাজেট:', 'Total Budget:')}</span>
                <span className="text-right font-mono font-bold text-slate-900">
                  ৳{formatPoishaAsBdt(breakdown.totalBudgetPoisha)}
                </span>

                <span className="text-slate-600">
                  {t(
                    `কোম্পানি চার্জ (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%):`,
                    `Company Charge (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%):`
                  )}
                </span>
                <span className="text-right font-mono font-bold text-rose-700">
                  -৳{formatPoishaAsBdt(breakdown.companyChargePoisha)}
                </span>

                <span className="text-slate-900 font-semibold">
                  {t('কর্মীদের নিট বাজেট:', 'Net Worker Budget:')}
                </span>
                <span className="text-right font-mono font-bold text-emerald-700">
                  ৳{formatPoishaAsBdt(breakdown.netBudgetPoisha)}
                </span>

                <span className="text-slate-600">
                  {t('মোট টাস্ক পেআউট:', 'Promised Task Payout:')}
                </span>
                <span className="text-right font-mono font-bold text-slate-900">
                  ৳{formatPoishaAsBdt(breakdown.totalPromisedPayoutPoisha)}
                </span>
              </div>

              {!breakdown.ok && breakdown.errorMessageBn && (
                <div className="pt-1.5 border-t border-rose-200 text-rose-700 font-medium">
                  {isBangla
                    ? breakdown.errorMessageBn
                    : `Total promised payout exceeds net budget. Maximum allowed tasks at this reward: ${breakdown.maxAllowedJobLimit}.`}
                </div>
              )}
            </div>

            {/* 5. Cover Image Upload */}
            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-slate-900">
                {t('ছবি সিলেক্ট করুন', 'Job Cover Image')} <span className="text-rose-600">*</span>
              </label>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePrimaryImageChange}
                className="hidden"
              />

              {!imageUrl ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={isCompressingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[64px] py-4 px-4 rounded-2xl bg-[#F8F9FB] hover:bg-amber-50/60 disabled:opacity-80 border-2 border-dashed border-slate-300 hover:border-amber-400 text-slate-700 flex flex-col items-center justify-center gap-2 transition-colors"
                  >
                    {isCompressingImage ? (
                      <>
                        <div className="flex items-center gap-2.5">
                          <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
                          <span className="text-sm font-semibold">
                            {coverUploadProgress > 15
                              ? t(
                                  `ছবি আপলোড হচ্ছে... ${coverUploadProgress}%`,
                                  `Uploading image... ${coverUploadProgress}%`
                                )
                              : t('ছবি প্রসেস ও আপলোড হচ্ছে...', 'Processing & uploading image...')}
                          </span>
                        </div>
                        <div className="w-full max-w-[260px] h-1.5 rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className="h-full bg-amber-500 transition-all duration-200"
                            style={{ width: `${Math.max(8, Math.min(100, coverUploadProgress))}%` }}
                          />
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center gap-2.5">
                        <ImageIcon className="w-5 h-5 text-slate-500" />
                        <span className="text-sm font-semibold">
                          {t('গ্যালারি থেকে ছবি সিলেক্ট করুন', 'Select Image from Gallery')}
                        </span>
                      </div>
                    )}
                  </button>
                  {isCompressingImage && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleCancelCoverImageUpload}
                        className="text-xs font-bold text-rose-600 hover:text-rose-700 hover:underline"
                      >
                        {t('আপলোড বাতিল করুন', 'Cancel upload')}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-emerald-200 bg-[#F8F9FB] p-3 flex items-center gap-3.5">
                  <img
                    src={imageUrl}
                    alt="Selected job cover"
                    className="w-20 h-20 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {imageFileName || t('জব কভার ছবি যুক্ত হয়েছে', 'Cover image selected')}
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1 mt-0.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {isCompressingImage
                          ? t(
                              `নতুন ছবি আপলোড হচ্ছে... ${coverUploadProgress}%`,
                              `Uploading replacement... ${coverUploadProgress}%`
                            )
                          : t('ছবি সফলভাবে আপলোড হয়েছে', 'Image uploaded successfully')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-2.5">
                      <button
                        type="button"
                        disabled={isCompressingImage}
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-55"
                      >
                        {isCompressingImage ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>{t('পরিবর্তন', 'Replace')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isCompressingImage}
                        onClick={() => {
                          coverUploadAbortRef.current?.abort();
                          if (coverImageMeta?.storagePath) {
                            void deleteMicroJobStorageFiles([coverImageMeta.storagePath]);
                          }
                          setCoverImageMeta(null);
                          setImageUrl('');
                          setImageFileName('');
                          setPendingCoverFile(null);
                          setCoverUploadError(null);
                          setCoverUploadProgress(0);
                        }}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-55"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('মুছুন', 'Remove')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {coverUploadError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span className="font-medium leading-relaxed">{coverUploadError}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    {pendingCoverFile && (
                      <button
                        type="button"
                        disabled={isCompressingImage}
                        onClick={() => void handleRetryCoverImageUpload()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t('পুনরায় চেষ্টা করুন', 'Retry Upload')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isCompressingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-100/60 text-rose-800 text-xs font-bold transition-colors"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>{t('অন্য ছবি সিলেক্ট করুন', 'Choose Another Image')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 6. Job Description Rich Text Editor */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-bold text-slate-900">
                  {t('জব বর্ণনা', 'Job Description')} <span className="text-rose-600">*</span>
                </label>
                <span className="text-[11px] text-slate-400">
                  {descriptionPlainLen} {t('অক্ষর', 'chars')}
                </span>
              </div>

              <input
                ref={inlineImageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleInlineEditorImage}
                className="hidden"
              />

              <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white focus-within:border-amber-500 transition-colors">
                <div className="flex items-center justify-around sm:justify-start sm:gap-2 px-3 py-2 bg-[#F8F9FB] border-b border-slate-200 text-slate-600">
                  <button
                    type="button"
                    title={t('ছবি যোগ করুন', 'Insert Image')}
                    onClick={() => inlineImageInputRef.current?.click()}
                    className="p-2 rounded-lg hover:bg-slate-200/70"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Bold"
                    onClick={() => runEditorCommand('bold')}
                    className="p-2 rounded-lg hover:bg-slate-200/70"
                  >
                    <Bold className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Italic"
                    onClick={() => runEditorCommand('italic')}
                    className="p-2 rounded-lg hover:bg-slate-200/70"
                  >
                    <Italic className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Bullet List"
                    onClick={() => runEditorCommand('insertUnorderedList')}
                    className="p-2 rounded-lg hover:bg-slate-200/70"
                  >
                    <List className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Numbered List"
                    onClick={() => runEditorCommand('insertOrderedList')}
                    className="p-2 rounded-lg hover:bg-slate-200/70"
                  >
                    <ListOrdered className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Strikethrough"
                    onClick={() => runEditorCommand('strikeThrough')}
                    className="p-2 rounded-lg hover:bg-slate-200/70"
                  >
                    <Strikethrough className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Underline"
                    onClick={() => runEditorCommand('underline')}
                    className="p-2 rounded-lg hover:bg-slate-200/70"
                  >
                    <Underline className="w-4 h-4" />
                  </button>
                </div>

                <div className="relative">
                  {descriptionPlainLen === 0 && (
                    <div className="pointer-events-none absolute top-3.5 left-4 text-sm text-slate-400">
                      {t('আপনার জব বর্ণনা লিখুন', 'Write clear step-by-step task instructions')}
                    </div>
                  )}
                  <div
                    ref={editorRef}
                    contentEditable
                    suppressContentEditableWarning
                    onInput={syncEditorContent}
                    onBlur={syncEditorContent}
                    className="min-h-[160px] max-h-[340px] overflow-y-auto px-4 py-3.5 text-sm text-slate-800 focus:outline-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_img]:max-w-full [&_img]:rounded-lg [&_img]:my-2"
                  />
                </div>
              </div>
            </div>

            {/* 7. Proof Instructions */}
            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-slate-900">
                {t('কাজের প্রমাণ নির্দেশনা', 'Proof Instructions')}
              </label>
              <input
                type="text"
                maxLength={500}
                value={proofInstructions}
                onChange={(e) => setProofInstructions(e.target.value)}
                placeholder={t(
                  'যেমন: কাজ শেষে স্ক্রিনশট এবং আপনার ইউজারনেম জমা দিন',
                  'e.g. Upload a screenshot and include your username'
                )}
                className="w-full min-h-[48px] px-4 rounded-2xl bg-[#F8F9FB] border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 transition-colors"
              />
            </div>

            {/* 8. Terms & Conditions */}
            <div className="flex items-center gap-3 pt-1">
              <input
                id="job-post-terms"
                type="checkbox"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
                className="w-5 h-5 rounded-md border-slate-300 text-amber-500 focus:ring-amber-400 cursor-pointer shrink-0"
              />
              <label htmlFor="job-post-terms" className="text-sm text-slate-800 cursor-pointer select-none">
                {t('আমি সম্মত আছি — ', 'I agree with the ')}
                <button
                  type="button"
                  onClick={() => setShowTermsModal(true)}
                  className="font-bold text-amber-700 underline underline-offset-2 hover:text-amber-900"
                >
                  {t('শর্তাবলী', 'Terms & Conditions')}
                </button>
              </label>
            </div>

            {/* 9. Main Submit Button — strictly "Post Job" */}
            <button
              type="submit"
              disabled={!breakdown.ok || isCompressingImage}
              className="w-full min-h-[52px] px-6 rounded-2xl bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-55 disabled:cursor-not-allowed text-slate-950 font-extrabold text-base shadow-sm flex items-center justify-center gap-2 transition-colors"
            >
              <Briefcase className="w-5 h-5" />
              <span>Post Job</span>
            </button>
          </form>
        )}
      </div>

      {/* =================================================================
          MODAL 1: PAYMENT SELECTION MODAL (Manual Payment & Auto Payment)
          ================================================================= */}
      {showPaymentModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!isCreatingInvoice && !isVerifyingPayment && !isSubmitting) {
              setShowPaymentModal(false);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="sticky top-0 z-10 bg-amber-400/95 px-5 py-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-950">
                <CreditCard className="w-5 h-5" />
                <h3 className="font-extrabold text-base">
                  {t('পেমেন্ট মাধ্যম নির্বাচন করুন', 'Select Payment Option')}
                </h3>
              </div>
              <button
                type="button"
                disabled={isCreatingInvoice || isVerifyingPayment || isSubmitting}
                onClick={() => setShowPaymentModal(false)}
                className="p-2 rounded-xl bg-white/75 hover:bg-white text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Budget & 2% Charge Summary Box */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
                <div className="font-bold text-sm text-slate-900 truncate">{title.trim()}</div>
                <div className="grid grid-cols-2 gap-y-1.5 pt-2 border-t border-slate-200/80">
                  <span className="text-slate-600">{t('মোট প্রদেয় বাজেট:', 'Total Payable Amount:')}</span>
                  <span className="text-right font-mono font-extrabold text-slate-950 text-sm">
                    ৳{formatPoishaAsBdt(breakdown.totalBudgetPoisha)}
                  </span>
                  <span className="text-slate-600">
                    {t(
                      `কোম্পানি চার্জ (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%):`,
                      `Company Charge (${MICRO_JOB_COMPANY_CHARGE_PERCENT}%):`
                    )}
                  </span>
                  <span className="text-right font-mono font-bold text-rose-700">
                    -৳{formatPoishaAsBdt(breakdown.companyChargePoisha)}
                  </span>
                  <span className="text-slate-700 font-semibold">{t('নিট কর্মী বাজেট:', 'Net Worker Budget:')}</span>
                  <span className="text-right font-mono font-bold text-emerald-700">
                    ৳{formatPoishaAsBdt(breakdown.netBudgetPoisha)}
                  </span>
                  <span className="text-slate-600">{t('টাস্ক লিমিট × পুরস্কার:', 'Limit × Reward:')}</span>
                  <span className="text-right font-mono font-bold text-slate-900">
                    {breakdown.jobLimit} × ৳{formatPoishaAsBdt(breakdown.rewardPerTaskPoisha)}
                  </span>
                </div>
              </div>

              {/* Exactly TWO main options: Manual Payment & Auto Payment */}
              <div className="grid grid-cols-2 gap-2.5" role="tablist" aria-label="Payment Mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={paymentChoice === 'manual'}
                  onClick={() => {
                    setPaymentChoice('manual');
                    setPaymentModalError(null);
                  }}
                  className={`min-h-[48px] px-3 py-2.5 rounded-2xl border-2 text-xs sm:text-sm font-extrabold transition-all flex flex-col items-center justify-center gap-0.5 ${
                    paymentChoice === 'manual'
                      ? 'bg-slate-950 text-amber-300 border-slate-950 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-amber-400'
                  }`}
                >
                  <span>Manual Payment</span>
                  <span className="text-[10px] font-medium opacity-80">
                    {t('bKash / Nagad / Rocket / Upay', 'Send Money + TrxID')}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={paymentChoice === 'auto'}
                  onClick={() => {
                    setPaymentChoice('auto');
                    setPaymentModalError(null);
                  }}
                  className={`min-h-[48px] px-3 py-2.5 rounded-2xl border-2 text-xs sm:text-sm font-extrabold transition-all flex flex-col items-center justify-center gap-0.5 ${
                    paymentChoice === 'auto'
                      ? 'bg-slate-950 text-amber-300 border-slate-950 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-amber-400'
                  }`}
                >
                  <span>Auto Payment</span>
                  <span className="text-[10px] font-medium opacity-80">
                    {t('তাৎক্ষণিক অনলাইন চেকআউট', 'Instant Online Checkout')}
                  </span>
                </button>
              </div>

              {paymentModalError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{paymentModalError}</span>
                </div>
              )}

              {/* OPTION 1: MANUAL PAYMENT */}
              {paymentChoice === 'manual' && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-800">
                      {t('ম্যানুয়াল পেমেন্ট মাধ্যম নির্বাচন করুন', 'Choose Manual Payment Method')}
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {enabledManualMethods.map((item) => {
                        const selected = activeManualMethodConfig?.method === item.method;
                        return (
                          <button
                            key={item.method}
                            type="button"
                            onClick={() => {
                              setManualMethod(item.method);
                              setCopiedManualNumber(false);
                            }}
                            className={`min-h-[40px] px-2.5 rounded-xl text-xs font-bold border transition-colors ${
                              selected
                                ? 'bg-amber-400 text-slate-950 border-amber-500 shadow-xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-amber-300'
                            }`}
                          >
                            {item.labelEn}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Receiving Number + Working Copy Number Button */}
                  <div className="rounded-xl bg-white border border-amber-200 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500 font-semibold">
                          {activeManualMethodConfig?.labelBn} ({activeManualMethodConfig?.accountType || 'personal'})
                        </div>
                        <div className="text-base font-mono font-extrabold text-slate-950 tracking-wide mt-0.5">
                          {activeManualMethodConfig?.accountNumber ||
                            t('অ্যাডমিন প্যানেলে নম্বর সেট করা নেই', 'Not configured in Admin Panel')}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!activeManualMethodConfig?.accountNumber}
                        onClick={() =>
                          void handleCopyManualNumber(activeManualMethodConfig?.accountNumber || '')
                        }
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-40 text-amber-300 text-xs font-bold shrink-0 transition-colors"
                      >
                        {copiedManualNumber ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>{t('কপি হয়েছে', 'Copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>{t('Copy Number', 'Copy Number')}</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {activeManualMethodConfig?.instructionsBn}
                    </p>
                  </div>

                  {/* Transaction ID Input */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-800">
                      {t('Transaction ID (TrxID)', 'Transaction ID (TrxID)')}{' '}
                      <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={manualTransactionId}
                      onChange={(e) => setManualTransactionId(e.target.value)}
                      maxLength={64}
                      placeholder={t('যেমন: 9K8L7M6N5P', 'e.g. 9K8L7M6N5P')}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-300 text-sm font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  {/* Payment Screenshot Upload from Phone Gallery */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-800">
                      {t('পেমেন্ট স্ক্রিনশট আপলোড করুন', 'Upload Payment Screenshot')}{' '}
                      <span className="text-rose-600">*</span>
                    </label>
                    <input
                      ref={manualScreenshotInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleManualScreenshotChange}
                      className="hidden"
                    />
                    {!manualScreenshotUrl ? (
                      <button
                        type="button"
                        disabled={isCompressingManualScreenshot}
                        onClick={() => manualScreenshotInputRef.current?.click()}
                        className="w-full min-h-[54px] px-4 py-3 rounded-xl bg-white hover:bg-amber-50 border-2 border-dashed border-slate-300 hover:border-amber-400 text-slate-700 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                      >
                        {isCompressingManualScreenshot ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                            <span>
                              {manualScreenshotProgress > 15
                                ? t(
                                    `স্ক্রিনশট আপলোড হচ্ছে... ${manualScreenshotProgress}%`,
                                    `Uploading screenshot... ${manualScreenshotProgress}%`
                                  )
                                : t('স্ক্রিনশট প্রসেস ও আপলোড হচ্ছে...', 'Processing & uploading screenshot...')}
                            </span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-4 h-4 text-amber-700" />
                            <span>
                              {t('ফোন গ্যালারি থেকে স্ক্রিনশট নির্বাচন করুন', 'Select Screenshot from Gallery')}
                            </span>
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="rounded-xl bg-white border border-emerald-200 p-2.5 flex items-center gap-3">
                        <img
                          src={manualScreenshotUrl}
                          alt="Payment Screenshot"
                          className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {manualScreenshotName || t('স্ক্রিনশট যুক্ত হয়েছে', 'Screenshot attached')}
                          </div>
                          <div className="flex items-center gap-2 mt-1.5">
                            <button
                              type="button"
                              disabled={isCompressingManualScreenshot}
                              onClick={() => manualScreenshotInputRef.current?.click()}
                              className="text-[11px] font-bold text-amber-700 hover:underline disabled:opacity-55"
                            >
                              {t('পরিবর্তন', 'Change')}
                            </button>
                            <button
                              type="button"
                              disabled={isCompressingManualScreenshot}
                              onClick={() => {
                                manualScreenshotAbortRef.current?.abort();
                                if (manualScreenshotMeta?.storagePath) {
                                  void deleteMicroJobStorageFiles([manualScreenshotMeta.storagePath]);
                                }
                                setManualScreenshotUrl('');
                                setManualScreenshotMeta(null);
                                setManualScreenshotName('');
                                setPendingManualScreenshotFile(null);
                                setManualScreenshotError(null);
                                setManualScreenshotProgress(0);
                              }}
                              className="text-[11px] font-bold text-rose-600 hover:underline disabled:opacity-55"
                            >
                              {t('মুছুন', 'Remove')}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    {manualScreenshotError && (
                      <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5 text-[11px] text-rose-800 space-y-1.5">
                        <div className="flex items-start gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600" />
                          <span>{manualScreenshotError}</span>
                        </div>
                        {pendingManualScreenshotFile && (
                          <button
                            type="button"
                            disabled={isCompressingManualScreenshot}
                            onClick={() => void handleRetryManualScreenshotUpload()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{t('পুনরায় চেষ্টা করুন', 'Retry Upload')}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-start gap-2 text-[11px] text-slate-600 bg-white border border-slate-200 rounded-xl p-2.5">
                    <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      {t(
                        'ম্যানুয়াল পেমেন্ট অটো-অ্যাপ্রুভ হয় না। প্রথমে অ্যাডমিন আপনার পেমেন্ট যাচাই করবেন, এরপর জব পোস্ট অনুমোদন করে প্রকাশ করবেন।',
                        'Manual payment is never auto-approved. Admin verifies your payment first, then reviews and publishes your job post.'
                      )}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isSubmitting || isCompressingManualScreenshot}
                    onClick={() => void handleSubmitManualPayment()}
                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t('জমা দেওয়া হচ্ছে...', 'Submitting...')}</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {t(
                            `ম্যানুয়াল পেমেন্টসহ জমা দিন (৳${formatPoishaAsBdt(breakdown.totalBudgetPoisha)})`,
                            `Submit Manual Payment (৳${formatPoishaAsBdt(breakdown.totalBudgetPoisha)})`
                          )}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* OPTION 2: AUTO PAYMENT (Zero provider brand names shown to users) */}
              {paymentChoice === 'auto' && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50/40 p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900">
                      {t('Auto Payment — তাৎক্ষণিক অনলাইন পেমেন্ট', 'Auto Payment — Instant Online Checkout')}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[10px] font-bold text-emerald-700">
                      {t('নিরাপদ', 'Secure')}
                    </span>
                  </div>

                  {!gatewayConfig.enabled ? (
                    <div className="rounded-xl bg-white border border-amber-200 p-3.5 text-xs text-slate-700 space-y-2">
                      <p className="font-semibold text-slate-900">
                        {t(
                          'Auto Payment বর্তমানে সাময়িকভাবে নিষ্ক্রিয় রয়েছে।',
                          'Auto Payment is currently unavailable.'
                        )}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {t(
                          'অনুগ্রহ করে Manual Payment নির্বাচন করে bKash / Nagad / Rocket / Upay এর মাধ্যমে জব পোস্ট জমা দিন।',
                          'Please switch to Manual Payment to complete your job post via bKash, Nagad, Rocket, or Upay.'
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() => setPaymentChoice('manual')}
                        className="min-h-[38px] px-3.5 rounded-xl bg-slate-950 text-amber-300 text-xs font-bold"
                      >
                        {t('Manual Payment ব্যবহার করুন', 'Switch to Manual Payment')}
                      </button>
                    </div>
                  ) : !activeInvoice ? (
                    <>
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-600">
                          {t('সমর্থিত পেমেন্ট মাধ্যম:', 'Supported Payment Methods:')}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {gatewayConfig.enabledMethods.map((method) => {
                            const labelMap: Record<string, string> = {
                              bkash: 'bKash',
                              nagad: 'Nagad',
                              rocket: 'Rocket',
                              upay: 'Upay',
                              card: 'Bank / Cards',
                            };
                            return (
                              <button
                                key={method}
                                type="button"
                                onClick={() => setSelectedPayMethod(method)}
                                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold border transition-colors ${
                                  selectedPayMethod === method
                                    ? 'bg-slate-950 text-amber-300 border-slate-950'
                                    : 'bg-white text-slate-700 border-slate-200'
                                }`}
                              >
                                {labelMap[method.toLowerCase()] || method}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isCreatingInvoice}
                        onClick={() => void handleStartAutoPaymentCheckout()}
                        className="w-full min-h-[48px] px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition-colors"
                      >
                        {isCreatingInvoice ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{t('চেকআউট তৈরি হচ্ছে...', 'Preparing checkout...')}</span>
                          </>
                        ) : (
                          <>
                            <CreditCard className="w-4 h-4" />
                            <span>
                              {t(
                                `Auto Payment দিয়ে ৳${formatPoishaAsBdt(breakdown.totalBudgetPoisha)} পরিশোধ করুন`,
                                `Proceed to Auto Payment (৳${formatPoishaAsBdt(breakdown.totalBudgetPoisha)})`
                              )}
                            </span>
                          </>
                        )}
                      </button>
                    </>
                  ) : (
                    <div className="space-y-3">
                      <div className="rounded-xl bg-white border border-amber-200 p-3 text-[11px] space-y-1">
                        <div>
                          <span className="text-slate-500">Reference:</span>{' '}
                          <span className="font-mono font-bold text-slate-900">
                            {activeInvoice.paymentRef || activeInvoice.invoiceId}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {activeInvoice.paymentUrl && (
                          <a
                            href={activeInvoice.paymentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[48px] px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-900 font-bold text-xs flex items-center justify-center gap-1.5"
                          >
                            <ExternalLink className="w-4 h-4" />
                            <span>{t('পেমেন্ট পেজ ওপেন করুন', 'Open Checkout Page')}</span>
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={isVerifyingPayment}
                          onClick={() => void handleVerifyAutoPaymentAndSubmit()}
                          className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                        >
                          {isVerifyingPayment ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>{t('যাচাই হচ্ছে...', 'Verifying...')}</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              <span>{t('পেমেন্ট যাচাই ও জমা দিন', 'Verify & Submit Job')}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          MODAL 2: FULL PROOF REVIEW MODAL (PART 2 TAB A — OWNER REVIEW)
          ================================================================= */}
      {inspectSubmission && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setInspectSubmission(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="sticky top-0 z-10 bg-white border-b border-slate-100 px-5 py-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-mono text-slate-500">
                  {inspectSubmission.workerPublicId} · #{inspectSubmission.numericJobId}
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                  {inspectSubmission.jobTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectSubmission(null)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 border border-slate-200 p-3.5">
                <div>
                  <div className="text-[11px] text-slate-500">{t('কর্মী', 'Worker')}</div>
                  <div className="font-bold text-slate-900">
                    {inspectSubmission.workerName} ({inspectSubmission.workerPublicId})
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {formatDateTime(inspectSubmission.submittedAt, isBangla)}
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <div className="text-base font-extrabold font-mono text-emerald-700">
                    ৳{formatPoishaAsBdt(inspectSubmission.rewardPerTaskPoisha)}
                  </div>
                  {renderSubmissionStatusBadge(inspectSubmission)}
                </div>
              </div>

              {inspectSubmission.status === 'submitted_pending_verification' && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-amber-950 font-semibold flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    {formatAutoApproveCountdown(inspectSubmission.autoApproveAt, nowMs, isBangla).label}
                  </span>
                </div>
              )}

              {/* Proof Text */}
              <div className="space-y-1.5">
                <div className="font-bold text-slate-700">{t('কর্মীর বিবরণ', 'Worker Message')}</div>
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-sm text-slate-900 whitespace-pre-wrap break-words">
                  {inspectSubmission.proofText}
                </div>
              </div>

              {/* Optional Proof URL */}
              {inspectSubmission.proofUrl && (
                <div>
                  <a
                    href={inspectSubmission.proofUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-bold text-sky-700 hover:underline break-all"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    <span>{inspectSubmission.proofUrl}</span>
                  </a>
                </div>
              )}

              {/* Proof Screenshots */}
              {((inspectSubmission.proofImages && inspectSubmission.proofImages.length > 0) ||
                inspectSubmission.proofImageUrl) && (
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-700">
                    {t('জমাকৃত স্ক্রিনশট', 'Submitted Screenshots')}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(inspectSubmission.proofImages?.length
                      ? inspectSubmission.proofImages
                      : [inspectSubmission.proofImageUrl]
                    ).map((src, idx) => (
                      <button
                        key={`modal-proof-${idx}`}
                        type="button"
                        onClick={() => setLightboxImage(src)}
                        className="aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                      >
                        <img
                          src={src}
                          alt={`Submitted proof ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {inspectSubmission.status === 'rejected' && inspectSubmission.rejectionReason && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-rose-900">
                  <strong>{t('বাতিলের কারণ:', 'Rejection Reason:')}</strong>{' '}
                  {inspectSubmission.rejectionReason}
                </div>
              )}

              {reviewModalError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{reviewModalError}</span>
                </div>
              )}

              {/* Owner Review Controls (Pending Only) */}
              {inspectSubmission.status === 'submitted_pending_verification' && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  {confirmApproveStep ? (
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-3">
                      <p className="text-xs font-bold text-emerald-950">
                        {t(
                          `আপনি কি নিশ্চিতভাবে এই কাজটি অনুমোদন (Approve) করতে চান? অনুমোদনের পর এটি আর পরিবর্তন করা যাবে না।`,
                          `Confirm approving this proof for ৳${formatPoishaAsBdt(inspectSubmission.rewardPerTaskPoisha)}? This action cannot be undone.`
                        )}
                      </p>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setConfirmApproveStep(false)}
                          className="min-h-[44px] rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs"
                        >
                          {t('ফিরে যান', 'Cancel')}
                        </button>
                        <button
                          type="button"
                          disabled={reviewBusyId === inspectSubmission.claimId}
                          onClick={() => void handleOwnerApprove(inspectSubmission)}
                          className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                        >
                          {reviewBusyId === inspectSubmission.claimId ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          <span>{t('নিশ্চিত অনুমোদন', 'Confirm Approve')}</span>
                        </button>
                      </div>
                    </div>
                  ) : showRejectBox ? (
                    <form onSubmit={handleOwnerReject} className="space-y-3 rounded-2xl bg-rose-50/70 border border-rose-200 p-4">
                      <label className="block text-xs font-bold text-rose-950">
                        {t('বাতিলের সুস্পষ্ট কারণ লিখুন *', 'Enter rejection reason (visible to worker) *')}
                      </label>
                      <textarea
                        required
                        minLength={3}
                        maxLength={500}
                        rows={3}
                        value={rejectReasonInput}
                        onChange={(e) => setRejectReasonInput(e.target.value)}
                        placeholder={t(
                          'যেমন: স্ক্রিনশট অস্পষ্ট বা নির্দেশনা অনুযায়ী কাজ সম্পন্ন হয়নি...',
                          'e.g. Screenshot does not match the required task instructions...'
                        )}
                        className="w-full px-3 py-2.5 rounded-xl bg-white border border-rose-200 text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                      />
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setShowRejectBox(false)}
                          className="min-h-[44px] rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs"
                        >
                          {t('বাতিল', 'Cancel')}
                        </button>
                        <button
                          type="submit"
                          disabled={
                            reviewBusyId === inspectSubmission.claimId ||
                            rejectReasonInput.trim().length < 3
                          }
                          className="min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                        >
                          {reviewBusyId === inspectSubmission.claimId ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <XCircle className="w-4 h-4" />
                          )}
                          <span>{t('নিশ্চিত বাতিল', 'Confirm Reject')}</span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setShowRejectBox(true);
                          setConfirmApproveStep(false);
                        }}
                        className="min-h-[48px] rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-extrabold text-sm flex items-center justify-center gap-1.5"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>{t('বাতিল করুন', 'Reject')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmApproveStep(true);
                          setShowRejectBox(false);
                        }}
                        className="min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{t('অনুমোদন করুন', 'Approve')}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Terms Modal */}
      {showTermsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => setShowTermsModal(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-xl space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-base text-slate-900">
                {t('জব পোস্ট শর্তাবলী', 'Job Post Terms & Conditions')}
              </h3>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ul className="space-y-2.5 text-xs sm:text-sm text-slate-700 list-disc pl-5 leading-relaxed">
              <li>
                {t(
                  `প্রতিটি জব পোস্টের মোট বাজেট ন্যূনতম ৳${MICRO_JOB_MIN_BUDGET_BDT} এবং সর্বোচ্চ ৳${MICRO_JOB_MAX_BUDGET_BDT.toLocaleString('en-US')} হতে হবে।`,
                  `Each job budget must be between ৳${MICRO_JOB_MIN_BUDGET_BDT} and ৳${MICRO_JOB_MAX_BUDGET_BDT.toLocaleString('en-US')}.`
                )}
              </li>
              <li>
                {t(
                  `মোট বাজেট থেকে সরাসরি ${MICRO_JOB_COMPANY_CHARGE_PERCENT}% কোম্পানি চার্জ কর্তন করা হবে এবং অবশিষ্ট ৯৮% কর্মীদের পুরস্কারের জন্য ব্যবহৃত হবে।`,
                  `A ${MICRO_JOB_COMPANY_CHARGE_PERCENT}% platform service charge is deducted from the submitted budget; 98% funds worker rewards.`
                )}
              </li>
              <li>
                {t(
                  'প্রতিটি জব অ্যাডমিন অনুমোদনের পর মাইক্রো জব পেজে প্রকাশিত হবে।',
                  'Every job is reviewed and approved by an admin before appearing publicly.'
                )}
              </li>
              <li>
                {t(
                  'কর্মীর জমা দেওয়া প্রমাণ ২৪ ঘণ্টার মধ্যে রিভিউ না করলে সিস্টেম স্বয়ংক্রিয়ভাবে সেটি অনুমোদন করবে।',
                  'Submitted worker proofs that are not reviewed within 24 hours are automatically approved.'
                )}
              </li>
            </ul>

            <button
              type="button"
              onClick={() => {
                setTermsAccepted(true);
                setShowTermsModal(false);
              }}
              className="w-full min-h-[46px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-bold text-sm"
            >
              {t('আমি শর্তাবলীতে সম্মত', 'I Agree')}
            </button>
          </div>
        </div>
      )}

      {/* Proof Image Lightbox */}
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
            alt="Proof preview"
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};

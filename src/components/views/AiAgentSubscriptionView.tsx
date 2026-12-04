import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  FileText,
  Headphones,
  Loader2,
  Lock,
  Package,
  ShieldCheck,
  Sparkles,
  Upload,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AiAgentPaymentConfig,
  AiAgentPaymentMethod,
  AiAgentPaymentRequestRecord,
  AiAgentPlanId,
  AiAgentSubscriptionPlan,
  AiAgentUserSubscriptionRecord,
  AuthSessionState,
  KnownRoutePath,
  UserDeliveryProfile,
} from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import {
  DEFAULT_AI_AGENT_PAYMENT_CONFIG,
  DEFAULT_AI_AGENT_PLANS,
  calculatePlanSavingsBdt,
  submitAiAgentPaymentRequest,
  subscribeToAiAgentPaymentConfig,
  subscribeToAiAgentPlans,
  subscribeToUserAiAgentPayments,
  subscribeToUserAiAgentSubscription,
} from '../../services/aiAgentSubscriptionService';
import { uploadAdminImageAsset } from '../../services/adminService';
import { SmartImage } from '../common/SmartImage';
import {
  DEFAULT_SUPPORT_DOWNLOAD_SETTINGS,
  SupportDownloadSettings,
  isUserEligibleForSupportAndDownloads,
  subscribeToSupportDownloadSettings,
} from '../../services/supportDownloadService';
import { SupportAndDownloadSections } from '../subscription/SupportAndDownloadSections';

export const PENDING_AI_PLAN_STORAGE_KEY = 'alfatiha_pending_ai_plan_id';

interface AiAgentSubscriptionViewProps {
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  onNavigate: (path: KnownRoutePath) => void;
  onRequireLoginForPlan: (planId: AiAgentPlanId) => void;
}

function formatDateDisplay(iso: string, isEn: boolean): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(isEn ? 'en-US' : 'bn-BD', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso;
  }
}

function formatDateTimeDisplay(iso: string, isEn: boolean): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(isEn ? 'en-US' : 'bn-BD', {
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

export const AiAgentSubscriptionView: React.FC<AiAgentSubscriptionViewProps> = ({
  authSession,
  userProfile,
  onNavigate,
  onRequireLoginForPlan,
}) => {
  const [isBanglaEnabled, setIsBanglaEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('alfatiha_lang_bn_enabled');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const onLangEvent = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setIsBanglaEnabled(custom.detail);
      }
    };
    window.addEventListener('alfatiha-language-change', onLangEvent);
    return () =>
      window.removeEventListener('alfatiha-language-change', onLangEvent);
  }, []);

  const isEn = !isBanglaEnabled;

  const isAuthenticated =
    Boolean(authSession.isAuthenticated) &&
    !authSession.isTemporaryDemoState &&
    Boolean(authSession.uid);

  // Live Firestore Plans, Payment Config, Active Subscription & User Payment Requests
  const [plans, setPlans] = useState<AiAgentSubscriptionPlan[]>(
    DEFAULT_AI_AGENT_PLANS
  );
  const [plansLoading, setPlansLoading] = useState<boolean>(true);
  const [paymentConfig, setPaymentConfig] = useState<AiAgentPaymentConfig>(
    DEFAULT_AI_AGENT_PAYMENT_CONFIG
  );
  const [userSubscription, setUserSubscription] =
    useState<AiAgentUserSubscriptionRecord | null>(null);
  const [userPayments, setUserPayments] = useState<
    AiAgentPaymentRequestRecord[]
  >([]);
  const [userRecordsLoading, setUserRecordsLoading] = useState<boolean>(false);

  // Checkout & Payment Verification Form State
  const [selectedPlanId, setSelectedPlanId] = useState<AiAgentPlanId | null>(
    null
  );
  const [paymentMethod, setPaymentMethod] =
    useState<AiAgentPaymentMethod>('bkash');
  const [senderMobile, setSenderMobile] = useState<string>('');
  const [transactionId, setTransactionId] = useState<string>('');
  const [paymentProofUrl, setPaymentProofUrl] = useState<string>('');
  const [proofUploadProgress, setProofUploadProgress] = useState<number | null>(
    null
  );
  const [isUploadingProof, setIsUploadingProof] = useState<boolean>(false);
  const [isSubmittingPayment, setIsSubmittingPayment] =
    useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmedPaymentRecord, setConfirmedPaymentRecord] =
    useState<AiAgentPaymentRequestRecord | null>(null);
  const [copiedMerchant, setCopiedMerchant] = useState<boolean>(false);
  const [supportDownloadSettings, setSupportDownloadSettings] =
    useState<SupportDownloadSettings>(DEFAULT_SUPPORT_DOWNLOAD_SETTINGS);
  const [showUpgradePackages, setShowUpgradePackages] = useState<boolean>(false);

  // 1. Pending payment check (submitted by user, waiting for admin approval)
  const pendingPayments = useMemo(() => {
    return userPayments.filter((p) => p.status === 'pending_verification');
  }, [userPayments]);
  const hasPendingPayment = pendingPayments.length > 0;
  const latestPendingPayment = pendingPayments[0] || null;

  // 2. Active approved subscription check (only approved by admin & not expired)
  const hasApprovedActiveSubscription = useMemo(() => {
    return isUserEligibleForSupportAndDownloads({
      isAuthenticated,
      userSubscription,
      userPayments,
    });
  }, [isAuthenticated, userSubscription, userPayments]);

  // Days remaining calculation
  const daysRemaining = useMemo(() => {
    if (!userSubscription?.expiresAt) return 0;
    const exp = new Date(userSubscription.expiresAt).getTime();
    if (Number.isNaN(exp)) return 0;
    const diff = exp - Date.now();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  }, [userSubscription?.expiresAt]);

  // Quota percentages
  const creditsPercent = useMemo(() => {
    if (!userSubscription || userSubscription.totalAllocatedCredits <= 0) return 0;
    const pct =
      (userSubscription.availableCredits / userSubscription.totalAllocatedCredits) *
      100;
    return Math.min(100, Math.max(0, Math.round(pct)));
  }, [userSubscription]);

  const uploadsPercent = useMemo(() => {
    if (!userSubscription || userSubscription.productUploadLimit <= 0) return 0;
    const pct =
      (userSubscription.usedProductUploads / userSubscription.productUploadLimit) *
      100;
    return Math.min(100, Math.max(0, Math.round(pct)));
  }, [userSubscription]);

  const checkoutSectionRef = useRef<HTMLDivElement | null>(null);

  // Subscribe to Support & Download settings
  useEffect(() => {
    const unsubSupportDownload = subscribeToSupportDownloadSettings(
      (settings) => {
        setSupportDownloadSettings(settings);
      }
    );
    return () => unsubSupportDownload();
  }, []);

  // Subscribe to plans & payment config
  useEffect(() => {
    setPlansLoading(true);
    const unsubPlans = subscribeToAiAgentPlans(
      (loadedPlans) => {
        setPlans(loadedPlans);
        setPlansLoading(false);
      },
      () => {
        setPlansLoading(false);
      }
    );
    const unsubConfig = subscribeToAiAgentPaymentConfig((cfg) => {
      setPaymentConfig(cfg);
    });
    return () => {
      unsubPlans();
      unsubConfig();
    };
  }, []);

  // Subscribe to user's active subscription & payment requests when logged in
  useEffect(() => {
    if (!authSession.isAuthReady || !isAuthenticated || !authSession.uid) {
      setUserSubscription(null);
      setUserPayments([]);
      setUserRecordsLoading(false);
      return;
    }

    setUserRecordsLoading(true);
    const uid = authSession.uid;

    const unsubSub = subscribeToUserAiAgentSubscription(
      uid,
      (sub) => {
        setUserSubscription(sub);
        setUserRecordsLoading(false);
      },
      () => setUserRecordsLoading(false)
    );

    const unsubPay = subscribeToUserAiAgentPayments(
      uid,
      (list) => {
        setUserPayments(list);
      },
      () => {}
    );

    return () => {
      unsubSub();
      unsubPay();
    };
  }, [authSession.isAuthReady, isAuthenticated, authSession.uid]);

  // Pre-fill sender mobile from user profile if available
  useEffect(() => {
    if (userProfile?.mobileNumber && !senderMobile) {
      setSenderMobile(userProfile.mobileNumber);
    }
  }, [userProfile?.mobileNumber]);

  // Restore selected plan after login redirect if user clicked Upgrade Now while logged out
  useEffect(() => {
    if (!isAuthenticated) return;
    try {
      const savedPlanId = window.sessionStorage.getItem(
        PENDING_AI_PLAN_STORAGE_KEY
      ) as AiAgentPlanId | null;
      if (
        savedPlanId &&
        (savedPlanId === 'lite' ||
          savedPlanId === 'starter' ||
          savedPlanId === 'professional' ||
          savedPlanId === 'enterprise')
      ) {
        window.sessionStorage.removeItem(PENDING_AI_PLAN_STORAGE_KEY);
        setSelectedPlanId(savedPlanId);
        setConfirmedPaymentRecord(null);
        setFormError(null);
        window.setTimeout(() => {
          checkoutSectionRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        }, 180);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [isAuthenticated]);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.planId === selectedPlanId) || null,
    [plans, selectedPlanId]
  );

  // Determine if a plan is the user's actual active subscription plan
  // Strictly requires status === 'active' and non-expired
  const isUserCurrentActivePlan = (planId: AiAgentPlanId): boolean => {
    if (!isAuthenticated || !userSubscription) return false;
    return (
      userSubscription.status === 'active' &&
      userSubscription.planId === planId
    );
  };

  const handleSelectUpgradeNow = (plan: AiAgentSubscriptionPlan) => {
    setFormError(null);
    setConfirmedPaymentRecord(null);

    if (!isAuthenticated) {
      try {
        window.sessionStorage.setItem(PENDING_AI_PLAN_STORAGE_KEY, plan.planId);
      } catch {
        // Ignore storage error
      }
      onRequireLoginForPlan(plan.planId);
      return;
    }

    setSelectedPlanId(plan.planId);
    window.setTimeout(() => {
      checkoutSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 100);
  };

  const activeMerchantNumber =
    paymentMethod === 'bkash'
      ? paymentConfig.bkashMerchantNumber
      : paymentConfig.nagadMerchantNumber;

  const handleCopyMerchantNumber = async () => {
    if (!activeMerchantNumber) return;
    try {
      await navigator.clipboard.writeText(activeMerchantNumber);
      setCopiedMerchant(true);
      window.setTimeout(() => setCopiedMerchant(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleProofFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setIsUploadingProof(true);
    setProofUploadProgress(10);
    try {
      const uploadedUrl = await uploadAdminImageAsset({
        file,
        folder: 'payment_proofs',
        targetId: authSession.uid || 'user',
        onProgress: (pct: number) => setProofUploadProgress(pct),
      });
      setPaymentProofUrl(uploadedUrl);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'পেমেন্ট প্রুফ ইমেজ আপলোড করতে সমস্যা হয়েছে।'
      );
    } finally {
      setIsUploadingProof(false);
      setProofUploadProgress(null);
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan || isSubmittingPayment) return;
    setFormError(null);
    setIsSubmittingPayment(true);

    try {
      const created = await submitAiAgentPaymentRequest({
        plan: selectedPlan,
        paymentMethod,
        merchantNumberUsed: activeMerchantNumber,
        senderMobileNumber: senderMobile,
        transactionId,
        paymentProofUrl,
        userName:
          userProfile?.name ||
          authSession.displayName ||
          authSession.email?.split('@')[0] ||
          'রিসেলার সদস্য',
        userEmail: userProfile?.email || authSession.email || '',
        userMobile: userProfile?.mobileNumber || senderMobile,
      });

      setConfirmedPaymentRecord(created);
      setTransactionId('');
      setPaymentProofUrl('');
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'পেমেন্ট সাবমিট করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
      );
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] pb-16">
      {/* Top SaaS Pricing Hero Header */}
      <div className="bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-11">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-3xl">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300 tracking-wide uppercase">
                <Bot className="w-4 h-4 text-orange-400" />
                <span>
                  {isEn
                    ? 'AI Agent Automation & Reseller Scale Plans'
                    : 'এআই এজেন্ট অটোমেশন ও সাবস্ক্রিপশন প্ল্যান'}
                </span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#FFFBEB]">
                {isEn
                  ? 'Choose Your AI Agent Subscription Plan'
                  : 'আপনার ব্যবসার জন্য উপযুক্ত AI Agent প্ল্যান বেছে নিন'}
              </h1>
              <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
                {isEn
                  ? 'Scale your online shop with monthly AI Agent credits, automated product upload allocations, and priority support. Verify payments securely via bKash or Nagad.'
                  : 'অটোমেটেড ক্রেডিট, প্রোডাক্ট আপলোড লিমিট এবং প্রফেশনাল সাপোর্টের মাধ্যমে আপনার ই-কমার্স ও রিসেলিং ব্যবসাকে আরও দ্রুত এগিয়ে নিন। bKash অথবা Nagad পেমেন্ট যাচাইয়ের মাধ্যমে তাৎক্ষণিক প্ল্যান অ্যাক্টিভেশন।'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-center shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isEn ? 'Back to Home' : 'হোম পেজ'}</span>
              </button>
              {isAuthenticated && (
                <button
                  type="button"
                  onClick={() => onNavigate('/reseller-dashboard')}
                  className="px-3.5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    {isEn ? 'Reseller Dashboard' : 'রিসেলার ড্যাশবোর্ড'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Active User Subscription Summary Bar (Shown when authenticated and has a subscription record) */}
          {isAuthenticated && userSubscription && (
            <div className="mt-6 rounded-2xl bg-[#04281E]/95 border border-amber-300/50 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-amber-300 font-semibold">
                    {isEn
                      ? 'Your Subscription Status:'
                      : 'আপনার বর্তমান সাবস্ক্রিপশন স্ট্যাটাস:'}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded text-xs font-bold uppercase tracking-wide ${
                      userSubscription.status === 'active'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        : 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                    }`}
                  >
                    {userSubscription.status === 'active'
                      ? isEn
                        ? `ACTIVE · ${userSubscription.planName}`
                        : `সক্রিয় (ACTIVE) · ${userSubscription.planName}`
                      : isEn
                        ? `EXPIRED · ${userSubscription.planName}`
                        : `মেয়াদোত্তীর্ণ (EXPIRED) · ${userSubscription.planName}`}
                  </span>
                </div>
                <p className="text-xs text-emerald-100/80 font-mono tabular-nums">
                  {isEn ? 'Started:' : 'শুরু:'}{' '}
                  {formatDateDisplay(userSubscription.startedAt, isEn)} ·{' '}
                  {isEn ? 'Expires:' : 'মেয়াদ শেষ:'}{' '}
                  {formatDateDisplay(userSubscription.expiresAt, isEn)}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
                <div className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10">
                  <span className="text-emerald-200/75 block text-[11px]">
                    {isEn ? 'Available Credits' : 'উপলব্ধ ক্রেডিট'}
                  </span>
                  <span className="text-sm sm:text-base font-bold text-amber-300">
                    {userSubscription.availableCredits.toLocaleString()} /{' '}
                    {userSubscription.totalAllocatedCredits.toLocaleString()}
                  </span>
                </div>
                <div className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10">
                  <span className="text-emerald-200/75 block text-[11px]">
                    {isEn ? 'Product Upload Limit' : 'প্রোডাক্ট আপলোড লিমিট'}
                  </span>
                  <span className="text-sm sm:text-base font-bold text-white">
                    {userSubscription.usedProductUploads} /{' '}
                    {userSubscription.productUploadLimit}
                  </span>
                </div>
                <div className="col-span-2 sm:col-span-1 px-3.5 py-2 rounded-xl bg-white/5 border border-white/10">
                  <span className="text-emerald-200/75 block text-[11px]">
                    {isEn ? 'Support Tier' : 'সাপোর্ট সুবিধা (Email Support)'}
                  </span>
                  <span className="text-xs font-semibold text-emerald-200 truncate block">
                    {userSubscription.supportFeatures.join(', ')}
                  </span>
                </div>
              </div>

              {/* DIRECTLY BELOW EMAIL SUPPORT: WHATSAPP SUPPORT & AI BOT DOWNLOAD SECTIONS (ONLY FOR APPROVED ACTIVE SUBSCRIBERS) */}
              {hasApprovedActiveSubscription && (
                <div className="pt-3 border-t border-white/15 w-full">
                  <SupportAndDownloadSections
                    settings={supportDownloadSettings}
                    isEn={isEn}
                    variant="embedded_card"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-10">
        {/* STATE 2: PENDING APPROVAL STATUS BANNER (When payment submitted, awaiting admin approval) */}
        {hasPendingPayment && latestPendingPayment && !hasApprovedActiveSubscription && (
          <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-5 sm:p-6 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Clock className="w-6 h-6 animate-pulse" />
                </div>
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300">
                      {isEn ? 'Verification Pending' : 'পেমেন্ট যাচাইকরণ প্রক্রিয়াধীন'}
                    </span>
                    <span className="text-xs font-mono text-slate-500">
                      ID: {latestPendingPayment.paymentId}
                    </span>
                  </div>
                  <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">
                    {isEn
                      ? `Your ${latestPendingPayment.planName} payment is awaiting Admin Approval`
                      : `আপনার "${latestPendingPayment.planName}" প্ল্যানের পেমেন্ট অ্যাডমিন অনুমোদনের অপেক্ষায় রয়েছে`}
                  </h3>
                </div>
              </div>

              <div className="text-left sm:text-right font-mono tabular-nums shrink-0">
                <div className="text-xl font-extrabold text-[#064E3B]">
                  {formatBdtPrice(latestPendingPayment.amountBdt)}
                </div>
                <div className="text-xs text-slate-600 uppercase font-semibold">
                  {latestPendingPayment.paymentMethod} · TrxID: {latestPendingPayment.transactionId}
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-700 leading-relaxed border-t border-amber-200/80 pt-3">
              {isEn
                ? 'We have received your payment submission. An authorized administrator will verify your transaction details. Upon approval, your subscription will be activated automatically with package AI credits, product upload allocations, WhatsApp Support, and AI Bot Download access.'
                : 'আমরা আপনার পেমেন্টের তথ্য পেয়েছি। অ্যাডমিন কর্তৃক যাচাই সম্পন্ন হওয়ার সাথে সাথেই আপনার সাবস্ক্রিপশন স্বয়ংক্রিয়ভাবে সক্রিয় হবে এবং সম্পূর্ণ AI ক্রেডিট, প্রোডাক্ট আপলোড লিমিট, WhatsApp সাপোর্ট ও AI বট ডাউনলোড সুবিধা আনলক হয়ে যাবে।'}
            </p>
          </div>
        )}

        {/* STATE 3: SEPARATE, ATTRACTIVE ACTIVE SUBSCRIPTION INTERFACE (AFTER ADMIN APPROVAL) */}
        {hasApprovedActiveSubscription && userSubscription && (
          <div className="bg-white rounded-3xl border border-emerald-200/90 shadow-md p-6 sm:p-8 space-y-6">
            {/* Header: Active Badge, Plan Name, Dates & Upgrade toggle */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-5">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#064E3B] to-[#04281E] text-amber-300 flex items-center justify-center shrink-0 shadow-md">
                  <Bot className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-100 text-emerald-900 border border-emerald-300 inline-flex items-center gap-1.5 shadow-xs">
                      <span className="w-2 h-2 rounded-full bg-[#25D366] animate-pulse" />
                      <span>{isEn ? 'ACTIVE SUBSCRIPTION' : 'সক্রিয় সাবস্ক্রিপশন (ACTIVE)'}</span>
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-900 border border-amber-200 font-mono">
                      {isEn ? `${daysRemaining} Days Remaining` : `${daysRemaining} দিন মেয়াদ বাকি`}
                    </span>
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                    {userSubscription.planName}
                  </h2>
                  <p className="text-xs text-slate-500 font-mono">
                    {isEn ? 'Started:' : 'শুরু:'} {formatDateDisplay(userSubscription.startedAt, isEn)} ·{' '}
                    {isEn ? 'Expires:' : 'মেয়াদ শেষ:'} {formatDateDisplay(userSubscription.expiresAt, isEn)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowUpgradePackages(!showUpgradePackages)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-2 transition-colors shadow-xs"
                >
                  <span>
                    {showUpgradePackages
                      ? isEn
                        ? 'Hide Packages'
                        : 'প্যাকেজ লুকান'
                      : isEn
                        ? 'View / Upgrade Packages'
                        : 'প্যাকেজ দেখুন বা আপগ্রেড'}
                  </span>
                  {showUpgradePackages ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>
              </div>
            </div>

            {/* Quota Statistics Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
              {/* Metric 1: AI Agent Credits */}
              <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-50/80 via-white to-amber-50/30 border border-amber-200/90 space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    {isEn ? 'AI Agent Credits' : 'AI এজেন্ট ক্রেডিট'}
                  </span>
                  <Sparkles className="w-4 h-4 text-amber-500" />
                </div>
                <div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
                      {userSubscription.availableCredits.toLocaleString()}
                    </span>
                    <span className="text-xs text-slate-500 font-mono">
                      / {userSubscription.totalAllocatedCredits.toLocaleString()}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">
                    {isEn
                      ? `Used: ${userSubscription.usedCredits.toLocaleString()} Credits`
                      : `ব্যবহৃত: ${userSubscription.usedCredits.toLocaleString()} ক্রেডিট · অবশিষ্ট: ${userSubscription.availableCredits.toLocaleString()}`}
                  </div>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-amber-400 to-orange-500 rounded-full transition-all duration-300"
                    style={{ width: `${creditsPercent}%` }}
                  />
                </div>
              </div>

              {/* Metric 2: Product Upload Limit */}
              <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-50/80 via-white to-emerald-50/30 border border-emerald-200/90 space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    {isEn ? 'Product Upload Quota' : 'প্রোডাক্ট আপলোড কোটা'}
                  </span>
                  <Package className="w-4 h-4 text-emerald-600" />
                </div>
                <div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
                      {userSubscription.usedProductUploads}
                    </span>
                    <span className="text-xs text-slate-500 font-mono">
                      / {userSubscription.productUploadLimit}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">
                    {isEn
                      ? `Remaining: ${Math.max(
                          0,
                          userSubscription.productUploadLimit - userSubscription.usedProductUploads
                        )} Products`
                      : `ব্যবহৃত: ${userSubscription.usedProductUploads}টি · অবশিষ্ট: ${Math.max(
                          0,
                          userSubscription.productUploadLimit - userSubscription.usedProductUploads
                        )}টি প্রোডাক্ট`}
                  </div>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-[#064E3B] rounded-full transition-all duration-300"
                    style={{ width: `${uploadsPercent}%` }}
                  />
                </div>
              </div>

              {/* Metric 3: Support Benefits */}
              <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-50 via-white to-slate-50/60 border border-slate-200 space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    {isEn ? 'Support Tier' : 'অন্তর্ভুক্ত সাপোর্ট সুবিধা'}
                  </span>
                  <Headphones className="w-4 h-4 text-slate-600" />
                </div>
                <div>
                  <div className="text-base font-bold text-[#064E3B]">
                    {isEn ? 'Email Support' : 'ইমেইল সাপোর্ট (Email Support)'}
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    {userSubscription.supportFeatures.join(' · ')}
                  </div>
                </div>
                <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1.5 pt-1">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{isEn ? 'Active & Included in your plan' : 'আপনার প্যাকেজে সক্রিয়ভাবে অন্তর্ভুক্ত'}</span>
                </div>
              </div>
            </div>

            {/* IMMEDIATELY BELOW EMAIL SUPPORT: WHATSAPP SUPPORT & AI BOT DOWNLOAD */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                {isEn
                  ? 'Subscriber Dedicated Support & Application Download'
                  : 'সাবস্ক্রাইবার ডেডিকেটেড সাপোর্ট ও অ্যাপ্লিকেশন ডাউনলোড'}
              </div>

              <SupportAndDownloadSections
                settings={supportDownloadSettings}
                isEn={isEn}
                variant="standalone_section"
              />
            </div>
          </div>
        )}

        {/* PACKAGE SELECTION CARDS & CHECKOUT (Shown before purchase OR when active subscriber toggles view packages) */}
        {(!hasApprovedActiveSubscription || showUpgradePackages) && (
          <div className="space-y-10">
            {/* 1. FOUR PRICING CARDS GRID */}
            {plansLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-96 rounded-2xl bg-white border border-slate-200 p-6 animate-pulse space-y-4"
              >
                <div className="h-5 w-24 bg-slate-200 rounded" />
                <div className="h-10 w-36 bg-slate-200 rounded" />
                <div className="h-28 bg-slate-100 rounded-xl" />
                <div className="h-10 bg-slate-200 rounded-xl mt-auto" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 items-stretch">
            {plans.map((plan) => {
              const isCurrentPlan = isUserCurrentActivePlan(plan.planId);
              const isPopular = plan.isMostPopular;
              const isSelectedForCheckout = selectedPlanId === plan.planId;
              const savingsBdt = calculatePlanSavingsBdt(
                plan.originalPriceBdt,
                plan.monthlyPriceBdt
              );

              return (
                <div
                  key={plan.planId}
                  className={`relative rounded-2xl bg-white flex flex-col justify-between transition-all duration-200 ${
                    isPopular
                      ? 'border-2 border-[#064E3B] shadow-lg ring-1 ring-[#064E3B]/15'
                      : isCurrentPlan
                        ? 'border-2 border-orange-500 shadow-md'
                        : 'border border-slate-200/90 shadow-xs hover:border-slate-300 hover:shadow-md'
                  }`}
                >
                  {/* Top Badges Strip (CURRENT PLAN / MOST POPULAR) */}
                  <div className="px-6 pt-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 min-h-[26px]">
                      {isPopular ? (
                        <span className="px-2.5 py-1 rounded-md bg-[#064E3B] text-[#FFFBEB] text-[11px] font-bold tracking-wider uppercase inline-flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-amber-300" />
                          <span>MOST POPULAR</span>
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                          {plan.nameEn} Plan
                        </span>
                      )}

                      {isCurrentPlan && (
                        <span className="px-2.5 py-1 rounded-md bg-orange-600 text-white text-[11px] font-bold tracking-wider uppercase inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>CURRENT PLAN</span>
                        </span>
                      )}
                    </div>

                    {/* Plan Title */}
                    <div>
                      <h2 className="font-display text-xl font-bold text-slate-900">
                        {plan.nameEn}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {isEn
                          ? `Monthly AI Agent & Product Automation`
                          : `${plan.nameBn} · মাসিক এআই এজেন্ট প্যাকেজ`}
                      </p>
                    </div>

                    {/* Pricing Block */}
                    <div className="pt-2 pb-4 border-b border-slate-100 space-y-2">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono-price tabular-nums text-3xl sm:text-4xl font-extrabold text-[#04281E]">
                          {formatBdtPrice(plan.monthlyPriceBdt)}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          / {isEn ? 'month' : 'মাস'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-slate-400 line-through font-mono-price tabular-nums">
                          {isEn ? 'Original:' : 'মূল মূল্য:'}{' '}
                          {formatBdtPrice(plan.originalPriceBdt)}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-300/80 text-orange-800 font-mono-price tabular-nums font-bold text-[11px]">
                          {isEn ? 'Save' : 'সাশ্রয়'}{' '}
                          {formatBdtPrice(savingsBdt)}
                        </span>
                      </div>
                    </div>

                    {/* Exact Plan Metrics & Support Features */}
                    <div className="py-2 space-y-3">
                      <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        {isEn ? 'Included Plan Quotas' : 'প্ল্যানের সুবিধাসমূহ'}
                      </div>

                      <ul className="space-y-3 text-xs sm:text-sm text-slate-700">
                        {/* Credits */}
                        <li className="flex items-start gap-2.5">
                          <div className="w-5 h-5 rounded-md bg-emerald-50 border border-emerald-200 text-[#064E3B] flex items-center justify-center shrink-0 mt-0.5">
                            <Zap className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <span className="font-mono tabular-nums font-bold text-slate-900">
                              {plan.credits.toLocaleString()}
                            </span>{' '}
                            <span>{isEn ? 'Credits' : 'এআই ক্রেডিট (Credits)'}</span>
                          </div>
                        </li>

                        {/* Product Uploads */}
                        <li className="flex items-start gap-2.5">
                          <div className="w-5 h-5 rounded-md bg-emerald-50 border border-emerald-200 text-[#064E3B] flex items-center justify-center shrink-0 mt-0.5">
                            <Package className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <span className="font-mono tabular-nums font-bold text-slate-900">
                              {plan.productUploadLimit}
                            </span>{' '}
                            <span>
                              {isEn
                                ? 'Product Uploads'
                                : 'প্রোডাক্ট আপলোড (Product Uploads)'}
                            </span>
                          </div>
                        </li>

                        {/* Support Features */}
                        {plan.supportFeatures.map((supportItem, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <div className="w-5 h-5 rounded-md bg-amber-50 border border-amber-200 text-orange-700 flex items-center justify-center shrink-0 mt-0.5">
                              <Check className="w-3.5 h-3.5" />
                            </div>
                            <span className="font-semibold text-slate-800">
                              {supportItem}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Card Footer Action Button */}
                  <div className="p-6 pt-5 mt-4 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={!plan.isActive}
                      onClick={() => handleSelectUpgradeNow(plan)}
                      className={`w-full py-3 px-4 rounded-xl text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-2 ${
                        !plan.isActive
                          ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                          : isPopular
                            ? 'bg-orange-600 hover:bg-orange-700 text-white shadow-xs'
                            : isSelectedForCheckout
                              ? 'bg-[#04281E] text-[#FFFBEB]'
                              : 'bg-[#064E3B] hover:bg-[#04281E] text-white'
                      }`}
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>
                        {!plan.isActive
                          ? isEn
                            ? 'Unavailable'
                            : 'বর্তমানে বন্ধ'
                          : 'Upgrade Now'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 2. CHECKOUT & SECURE PAYMENT VERIFICATION SECTION */}
        <div ref={checkoutSectionRef} className="scroll-mt-20">
          {selectedPlan && (
            <div className="bg-white rounded-2xl border-2 border-[#064E3B] shadow-md overflow-hidden">
              <div className="bg-gradient-to-r from-[#04281E] to-[#064E3B] text-[#FFFBEB] px-5 sm:px-7 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-amber-300 uppercase tracking-wider">
                    {isEn
                      ? 'Step 2 · Subscription Checkout & Payment Verification'
                      : 'ধাপ ২ · সাবস্ক্রিপশন চেকআউট ও পেমেন্ট ভেরিফিকেশন'}
                  </div>
                  <h2 className="font-display text-lg sm:text-xl font-bold">
                    {isEn
                      ? `Upgrade to ${selectedPlan.nameEn} Plan (${formatBdtPrice(selectedPlan.monthlyPriceBdt)}/month)`
                      : `${selectedPlan.nameEn} প্ল্যানে আপগ্রেড করুন (${formatBdtPrice(selectedPlan.monthlyPriceBdt)}/মাস)`}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPlanId(null);
                    setConfirmedPaymentRecord(null);
                    setFormError(null);
                  }}
                  className="self-start sm:self-center px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-[#FFFBEB]"
                >
                  {isEn ? 'Change Plan' : 'প্ল্যান পরিবর্তন করুন'}
                </button>
              </div>

              {confirmedPaymentRecord ? (
                /* PAYMENT CONFIRMATION SCREEN (Status: Pending Verification) */
                <div className="p-6 sm:p-8 space-y-6">
                  <div className="p-5 rounded-2xl bg-amber-50/90 border border-amber-300 flex flex-col sm:flex-row items-start gap-4">
                    <div className="w-12 h-12 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0">
                      <Clock className="w-6 h-6" />
                    </div>
                    <div className="space-y-1.5">
                      <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded bg-amber-200/80 text-amber-950 text-xs font-bold uppercase">
                        <span>Pending Verification</span>
                        <span>·</span>
                        <span>যাচাইয়ের অপেক্ষায়</span>
                      </div>
                      <h3 className="font-display text-lg font-bold text-slate-900">
                        {isEn
                          ? 'Your Payment Request Has Been Submitted for Verification!'
                          : 'আপনার পেমেন্ট তথ্য সফলভাবে যাচাইয়ের জন্য জমা হয়েছে!'}
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                        {isEn
                          ? 'Your subscription will remain in Pending Verification status until an administrator verifies your Transaction ID. Once approved, your plan, credits, and product upload limit will activate automatically for 30 days.'
                          : 'অ্যাডমিন প্যানেল থেকে আপনার Transaction ID (TrxID) ও পেমেন্ট তথ্য যাচাই করার আগ পর্যন্ত এটি "Pending Verification" স্ট্যাটাসে থাকবে। অনুমোদনের সাথে সাথেই আপনার প্ল্যান, ক্রেডিট এবং প্রোডাক্ট আপলোড লিমিট ৩০ দিনের জন্য স্বয়ংক্রিয়ভাবে সক্রিয় হবে।'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">
                        {isEn ? 'Payment Reference' : 'পেমেন্ট রেফারেন্স আইডি'}
                      </span>
                      <span className="font-mono tabular-nums font-bold text-slate-900 mt-0.5 block">
                        {confirmedPaymentRecord.paymentId}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">
                        {isEn ? 'Selected Plan & Price' : 'নির্বাচিত প্ল্যান ও মূল্য'}
                      </span>
                      <span className="font-mono-price tabular-nums font-bold text-[#064E3B] mt-0.5 block">
                        {confirmedPaymentRecord.planName} ·{' '}
                        {formatBdtPrice(confirmedPaymentRecord.amountBdt)}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">
                        {isEn ? 'Method & Sender' : 'পেমেন্ট মাধ্যম ও প্রেরক নম্বর'}
                      </span>
                      <span className="font-mono tabular-nums font-bold text-slate-900 mt-0.5 block uppercase">
                        {confirmedPaymentRecord.paymentMethod} ·{' '}
                        {confirmedPaymentRecord.senderMobileNumber}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">
                        {isEn ? 'Transaction ID (TrxID)' : 'ট্রানজেকশন আইডি (TrxID)'}
                      </span>
                      <span className="font-mono tabular-nums font-bold text-orange-700 mt-0.5 block">
                        {confirmedPaymentRecord.transactionId}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmedPaymentRecord(null);
                        setSelectedPlanId(null);
                      }}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                    >
                      {isEn ? 'Close' : 'বন্ধ করুন'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/reseller-dashboard')}
                      className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold"
                    >
                      {isEn
                        ? 'Go to Reseller Dashboard'
                        : 'রিসেলার ড্যাশবোর্ডে যান'}
                    </button>
                  </div>
                </div>
              ) : (
                /* CHECKOUT FORM */
                <div className="p-5 sm:p-7 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Left 5 Cols: Selected Plan Summary & Merchant Instructions */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="p-5 rounded-2xl bg-[#FFFBEB] border border-amber-300/90 space-y-3">
                      <div className="flex items-center justify-between border-b border-amber-200 pb-3">
                        <div>
                          <span className="text-[11px] font-bold uppercase text-orange-700 tracking-wider">
                            {isEn ? 'Selected Plan' : 'নির্বাচিত প্ল্যান'}
                          </span>
                          <h3 className="font-display text-lg font-bold text-slate-900">
                            {selectedPlan.nameEn}
                          </h3>
                        </div>
                        <div className="text-right">
                          <div className="font-mono-price tabular-nums text-2xl font-extrabold text-[#064E3B]">
                            {formatBdtPrice(selectedPlan.monthlyPriceBdt)}
                          </div>
                          <div className="text-[11px] text-slate-500 line-through font-mono-price">
                            {formatBdtPrice(selectedPlan.originalPriceBdt)}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        <div className="p-2.5 rounded-xl bg-white border border-amber-200/80">
                          <span className="text-slate-500 block">
                            {isEn ? 'Monthly Credits' : 'মাসিক ক্রেডিট'}
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            {selectedPlan.credits.toLocaleString()} Credits
                          </span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-white border border-amber-200/80">
                          <span className="text-slate-500 block">
                            {isEn ? 'Product Uploads' : 'প্রোডাক্ট আপলোড লিমিট'}
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            {selectedPlan.productUploadLimit} Products
                          </span>
                        </div>
                      </div>

                      <div className="text-xs text-slate-700 space-y-1 pt-1">
                        <div className="font-semibold text-slate-900">
                          {isEn ? 'Support Included:' : 'অন্তর্ভুক্ত সাপোর্ট:'}{' '}
                          <span className="text-[#064E3B]">
                            {selectedPlan.supportFeatures.join(' · ')}
                          </span>
                        </div>
                        <div className="text-[11px] text-orange-800 font-mono-price font-semibold">
                          {isEn ? 'Total Monthly Savings:' : 'মোট মাসিক সাশ্রয়:'}{' '}
                          {formatBdtPrice(
                            calculatePlanSavingsBdt(
                              selectedPlan.originalPriceBdt,
                              selectedPlan.monthlyPriceBdt
                            )
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Official Merchant Number Box */}
                    <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">
                          {paymentMethod === 'bkash'
                            ? isEn
                              ? 'Official bKash Merchant Number'
                              : 'অফিসিয়াল bKash মার্চেন্ট নম্বর'
                            : isEn
                              ? 'Official Nagad Merchant Number'
                              : 'অফিসিয়াল Nagad মার্চেন্ট নম্বর'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[11px] font-bold uppercase">
                          {paymentMethod}
                        </span>
                      </div>

                      {activeMerchantNumber ? (
                        <div className="p-3.5 rounded-xl bg-white border border-emerald-300 flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[11px] text-slate-500 block">
                              {isEn
                                ? `Send ${formatBdtPrice(selectedPlan.monthlyPriceBdt)} to:`
                                : `${formatBdtPrice(selectedPlan.monthlyPriceBdt)} পরিশোধ করুন এই নম্বরে:`}
                            </span>
                            <span className="font-mono tabular-nums text-lg font-extrabold text-[#04281E]">
                              {activeMerchantNumber}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleCopyMerchantNumber}
                            className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#064E3B] border border-emerald-200 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>
                              {copiedMerchant
                                ? isEn
                                  ? 'Copied'
                                  : 'কপি হয়েছে'
                                : isEn
                                  ? 'Copy'
                                  : 'কপি'}
                            </span>
                          </button>
                        </div>
                      ) : (
                        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1.5">
                          <div className="font-bold flex items-center gap-1.5">
                            <AlertCircle className="w-4 h-4 text-orange-600 shrink-0" />
                            <span>
                              {isEn
                                ? `${paymentMethod.toUpperCase()} merchant number not configured yet`
                                : `অ্যাডমিন প্যানেল থেকে এখনো ${paymentMethod.toUpperCase()} মার্চেন্ট নম্বর যুক্ত করা হয়নি`}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-700 leading-relaxed">
                            {isEn
                              ? 'No fake merchant number is shown. The administrator can set the official bKash and Nagad merchant numbers from Admin Panel → AI Agent & Payments.'
                              : 'কোনো কাল্পনিক বা ফেক নম্বর এখানে দেখানো হয় না। অ্যাডমিন প্যানেলের "AI এজেন্ট ও পেমেন্ট" ট্যাব থেকে অফিসিয়াল মার্চেন্ট নম্বর সেট করা যাবে।'}
                          </p>
                        </div>
                      )}

                      <div className="text-xs text-slate-600 whitespace-pre-line leading-relaxed pt-1">
                        {isEn
                          ? paymentConfig.paymentInstructionsEn
                          : paymentConfig.paymentInstructionsBn}
                      </div>
                    </div>
                  </div>

                  {/* Right 7 Cols: Payment Verification Submission Form */}
                  <form
                    onSubmit={handlePaymentSubmit}
                    className="lg:col-span-7 space-y-4 bg-slate-50/70 rounded-2xl border border-slate-200 p-5 sm:p-6"
                  >
                    <h3 className="font-display text-base font-bold text-slate-900">
                      {isEn
                        ? 'Submit Payment Details for Verification'
                        : 'পেমেন্ট যাচাইয়ের তথ্য জমা দিন'}
                    </h3>

                    {/* 1. Payment Method Selector (bKash / Nagad) */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-2">
                        {isEn
                          ? '1. Select Payment Method *'
                          : '১. পেমেন্ট মাধ্যম নির্বাচন করুন *'}
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        {(
                          [
                            {
                              id: 'bkash',
                              title: 'bKash',
                              subBn: 'বিকাশ পেমেন্ট / সেন্ড মানি',
                              subEn: 'bKash Payment / Send Money',
                            },
                            {
                              id: 'nagad',
                              title: 'Nagad',
                              subBn: 'নগদ পেমেন্ট / সেন্ড মানি',
                              subEn: 'Nagad Payment / Send Money',
                            },
                          ] as const
                        ).map((pm) => {
                          const active = paymentMethod === pm.id;
                          return (
                            <button
                              key={pm.id}
                              type="button"
                              onClick={() => setPaymentMethod(pm.id)}
                              className={`p-3.5 rounded-xl border text-left transition-all ${
                                active
                                  ? 'bg-[#064E3B] text-[#FFFBEB] border-[#04281E] shadow-xs'
                                  : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-display text-sm font-bold">
                                  {pm.title}
                                </span>
                                {active && (
                                  <CheckCircle2 className="w-4 h-4 text-amber-300" />
                                )}
                              </div>
                              <div
                                className={`text-[11px] mt-0.5 ${
                                  active
                                    ? 'text-emerald-100/90'
                                    : 'text-slate-500'
                                }`}
                              >
                                {isEn ? pm.subEn : pm.subBn}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. Sender Mobile & Transaction ID */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          {isEn
                            ? '2. Sender Mobile Number *'
                            : '২. যে নম্বর থেকে পেমেন্ট পাঠিয়েছেন (Sender Number) *'}
                        </label>
                        <input
                          type="tel"
                          required
                          value={senderMobile}
                          onChange={(e) => setSenderMobile(e.target.value)}
                          placeholder="017XXXXXXXX"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-mono text-slate-900 focus:outline-none focus:border-[#064E3B]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          {isEn
                            ? '3. Transaction ID (TrxID) *'
                            : '৩. ট্রানজেকশন আইডি (Transaction ID / TrxID) *'}
                        </label>
                        <input
                          type="text"
                          required
                          value={transactionId}
                          onChange={(e) => setTransactionId(e.target.value)}
                          placeholder="যেমন: BKA8492XYZ"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-mono uppercase text-slate-900 focus:outline-none focus:border-[#064E3B]"
                        />
                      </div>
                    </div>

                    {/* 3. Optional Payment Proof Image Upload */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {isEn
                          ? '4. Payment Screenshot / Proof (Optional)'
                          : '৪. পেমেন্ট স্ক্রিনশট বা প্রুফ আপলোড করুন (ঐচ্ছিক)'}
                      </label>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <label className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 cursor-pointer w-fit">
                          <Upload className="w-4 h-4 text-[#064E3B]" />
                          <span>
                            {isUploadingProof
                              ? `${isEn ? 'Uploading' : 'আপলোড হচ্ছে'} (${proofUploadProgress ?? 0}%)`
                              : isEn
                                ? 'Choose Screenshot Image'
                                : 'স্ক্রিনশট নির্বাচন করুন'}
                          </span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={handleProofFileChange}
                            className="hidden"
                          />
                        </label>

                        {paymentProofUrl && (
                          <div className="flex items-center gap-2">
                            <div className="w-10 h-10 rounded-lg border border-emerald-300 overflow-hidden bg-white shrink-0">
                              <SmartImage
                                src={paymentProofUrl}
                                alt="Payment proof preview"
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <span className="text-xs font-semibold text-emerald-800">
                              ✓ স্ক্রিনশট যুক্ত হয়েছে
                            </span>
                            <button
                              type="button"
                              onClick={() => setPaymentProofUrl('')}
                              className="text-xs text-rose-600 hover:underline"
                            >
                              মুছুন
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {formError && (
                      <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2.5">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{formError}</span>
                      </div>
                    )}

                    <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-[11px] text-slate-500">
                        {isEn
                          ? 'Status will be saved as Pending Verification until approved by Admin.'
                          : 'জমা দেওয়ার পর স্ট্যাটাস "Pending Verification" হিসেবে সংরক্ষিত হবে।'}
                      </p>

                      <button
                        type="submit"
                        disabled={isSubmittingPayment || isUploadingProof}
                        className="px-6 py-3 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shrink-0"
                      >
                        {isSubmittingPayment ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>
                              {isEn ? 'Submitting...' : 'জমা হচ্ছে...'}
                            </span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>
                              {isEn
                                ? `Submit Payment (${formatBdtPrice(selectedPlan.monthlyPriceBdt)})`
                                : `পেমেন্ট যাচাইয়ের জন্য জমা দিন (${formatBdtPrice(selectedPlan.monthlyPriceBdt)})`}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    )}



        {/* 3. USER'S PAYMENT VERIFICATION HISTORY & SUBSCRIPTION LOG */}
        {isAuthenticated && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">
                  {isEn
                    ? 'Your AI Agent Payment & Verification History'
                    : 'আপনার AI Agent পেমেন্ট ও ভেরিফিকেশন হিস্ট্রি'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isEn
                    ? 'Track real-time verification status of your submitted bKash and Nagad payments'
                    : 'আপনার জমাকৃত bKash ও Nagad পেমেন্টের রিয়েল-টাইম যাচাই স্ট্যাটাস (Pending Verification / Approved / Rejected)'}
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {isEn
                  ? `Total Submissions: ${userPayments.length}`
                  : `মোট আবেদন: ${userPayments.length}টি`}
              </span>
            </div>

            {userRecordsLoading ? (
              <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />
            ) : userPayments.length === 0 ? (
              <div className="p-6 rounded-xl bg-slate-50 border border-slate-200/80 text-center text-xs text-slate-500">
                {isEn
                  ? 'You have not submitted any AI Agent subscription payments yet. Click "Upgrade Now" on any plan above to get started.'
                  : 'আপনি এখনো কোনো AI Agent প্ল্যানের পেমেন্ট জমা দেননি। উপরের যেকোনো প্ল্যানের "Upgrade Now" বাটনে ক্লিক করে শুরু করুন।'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                      <th className="py-3 px-4">
                        {isEn ? 'Reference & Date' : 'রেফারেন্স ও তারিখ'}
                      </th>
                      <th className="py-3 px-4">
                        {isEn ? 'Plan & Quotas' : 'প্ল্যান ও ক্রেডিট'}
                      </th>
                      <th className="py-3 px-4">
                        {isEn ? 'Method & TrxID' : 'মাধ্যম ও TrxID'}
                      </th>
                      <th className="py-3 px-4 text-right">
                        {isEn ? 'Amount' : 'পরিমাণ'}
                      </th>
                      <th className="py-3 px-4">
                        {isEn ? 'Verification Status' : 'ভেরিফিকেশন স্ট্যাটাস'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {userPayments.map((pay) => (
                      <tr key={pay.paymentId} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono tabular-nums">
                          <div className="font-bold text-slate-900">
                            {pay.paymentId}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {formatDateTimeDisplay(pay.createdAt, isEn)}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">
                            {pay.planName}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {pay.creditsToGrant.toLocaleString()} Credits ·{' '}
                            {pay.productUploadLimitToGrant} Uploads
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">
                          <div className="font-bold uppercase text-slate-800">
                            {pay.paymentMethod} · {pay.senderMobileNumber}
                          </div>
                          <div className="text-[11px] text-orange-700 font-semibold">
                            TrxID: {pay.transactionId}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-price tabular-nums font-bold text-[#064E3B]">
                          {formatBdtPrice(pay.amountBdt)}
                        </td>
                        <td className="py-3 px-4">
                          {pay.status === 'approved' ? (
                            <span className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px] inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approved (সক্রিয়)</span>
                            </span>
                          ) : pay.status === 'rejected' ? (
                            <div className="space-y-1">
                              <span className="px-2.5 py-1 rounded bg-rose-50 border border-rose-200 text-rose-800 font-bold text-[11px] inline-flex items-center gap-1">
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Rejected (প্রত্যাখ্যাত)</span>
                              </span>
                              {pay.rejectionReason && (
                                <div className="text-[11px] text-rose-700">
                                  কারণ: {pay.rejectionReason}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="px-2.5 py-1 rounded bg-amber-50 border border-amber-200 text-amber-900 font-bold text-[11px] inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-orange-600" />
                              <span>Pending Verification</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

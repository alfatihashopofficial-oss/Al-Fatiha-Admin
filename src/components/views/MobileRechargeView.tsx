import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Contact,
  Eye,
  EyeOff,
  Gift,
  History,
  Home,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AuthSessionState,
  KnownRoutePath,
  MobileRechargeOfferRecord,
  MobileRechargeOperatorConfig,
  MobileRechargeOperatorId,
  MobileRechargeOrderRecord,
  MobileRechargeOrderStatus,
  MobileRechargePromotionalBanner,
  MobileRechargePublicConfig,
  MobileRechargeType,
  ResellerWalletRecord,
} from '../../types/commerce';
import { subscribeToResellerWallet } from '../../services/firebaseClient';
import {
  MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN,
  UPLOADED_MOBILE_RECHARGE_BANNER_SRC,
  computeCommissionPreview,
  detectOperatorFromBdMobile,
  fetchMobileRechargePublicConfig,
  fetchMyMobileRechargeOrders,
  formatExactRechargeBdt,
  isValidBdMobileInput,
  normalizeBdMobileInput,
  submitMobileRechargeOrder,
  subscribeToMobileRechargeSettings,
  subscribeToMyMobileRechargeOrders,
  subscribeToPublishedMobileRechargeOffers,
} from '../../services/mobileRechargeService';

interface MobileRechargeViewProps {
  authSession: AuthSessionState;
  onNavigate: (path: KnownRoutePath) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', message: string) => void;
}

type ActiveRechargeTab = 'recharge' | 'offers' | 'history';

const QUICK_RECHARGE_AMOUNTS = [50, 100, 200, 500] as const;
const PRESS_HOLD_DURATION_MS = 1500;

const OPERATOR_ACCENTS: Record<
  MobileRechargeOperatorId,
  { badgeBg: string; borderActive: string; surfaceActive: string; tag: string }
> = {
  gp: {
    badgeBg: 'bg-sky-600 text-white',
    borderActive: 'border-sky-600 ring-2 ring-sky-100',
    surfaceActive: 'bg-sky-50/70',
    tag: 'GP',
  },
  robi: {
    badgeBg: 'bg-rose-600 text-white',
    borderActive: 'border-rose-600 ring-2 ring-rose-100',
    surfaceActive: 'bg-rose-50/70',
    tag: 'ROBI',
  },
  airtel: {
    badgeBg: 'bg-red-600 text-white',
    borderActive: 'border-red-600 ring-2 ring-red-100',
    surfaceActive: 'bg-red-50/70',
    tag: 'AT',
  },
  banglalink: {
    badgeBg: 'bg-orange-500 text-white',
    borderActive: 'border-orange-500 ring-2 ring-orange-100',
    surfaceActive: 'bg-orange-50/70',
    tag: 'BL',
  },
  teletalk: {
    badgeBg: 'bg-emerald-600 text-white',
    borderActive: 'border-emerald-600 ring-2 ring-emerald-100',
    surfaceActive: 'bg-emerald-50/70',
    tag: 'TT',
  },
};

const HISTORY_STATUS_META: Record<
  MobileRechargeOrderStatus,
  { labelBn: string; pillClass: string }
> = {
  pending: {
    labelBn: 'অপেক্ষমাণ',
    pillClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  processing: {
    labelBn: 'প্রক্রিয়াধীন',
    pillClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  completed: {
    labelBn: 'সফল',
    pillClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  successful: {
    labelBn: 'সফল',
    pillClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  failed: {
    labelBn: 'ব্যর্থ',
    pillClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  cancelled: {
    labelBn: 'বাতিল',
    pillClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  refunded: {
    labelBn: 'ফেরত',
    pillClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
};

const DEFAULT_FALLBACK_OPERATORS: MobileRechargeOperatorConfig[] = [
  {
    operatorId: 'gp',
    nameEn: 'Grameenphone (GP)',
    nameBn: 'গ্রামীণফোন (জিপি)',
    shortCode: 'GP',
    aliases: ['Grameenphone', 'GP'],
    enabled: true,
    availabilityStatus: 'available',
    minAmountBdt: 20,
    maxAmountBdt: null,
    supportedTypes: ['prepaid', 'postpaid'],
    apiOperatorCode: 'GP',
    apiEndpointOverride: '',
    updatedAt: '',
  },
  {
    operatorId: 'robi',
    nameEn: 'Robi',
    nameBn: 'রবি',
    shortCode: 'ROBI',
    aliases: ['Robi'],
    enabled: true,
    availabilityStatus: 'available',
    minAmountBdt: 20,
    maxAmountBdt: null,
    supportedTypes: ['prepaid', 'postpaid'],
    apiOperatorCode: 'ROBI',
    apiEndpointOverride: '',
    updatedAt: '',
  },
  {
    operatorId: 'airtel',
    nameEn: 'Airtel (Cirkel)',
    nameBn: 'এয়ারটেল (সার্কেল)',
    shortCode: 'AIRTEL',
    aliases: ['Airtel', 'Cirkel'],
    enabled: true,
    availabilityStatus: 'available',
    minAmountBdt: 20,
    maxAmountBdt: null,
    supportedTypes: ['prepaid', 'postpaid'],
    apiOperatorCode: 'AIRTEL',
    apiEndpointOverride: '',
    updatedAt: '',
  },
  {
    operatorId: 'banglalink',
    nameEn: 'Banglalink',
    nameBn: 'বাংলালিংক',
    shortCode: 'BL',
    aliases: ['Banglalink', 'BL'],
    enabled: true,
    availabilityStatus: 'available',
    minAmountBdt: 20,
    maxAmountBdt: null,
    supportedTypes: ['prepaid', 'postpaid'],
    apiOperatorCode: 'BANGLALINK',
    apiEndpointOverride: '',
    updatedAt: '',
  },
  {
    operatorId: 'teletalk',
    nameEn: 'Teletalk',
    nameBn: 'টেলিটক',
    shortCode: 'TT',
    aliases: ['Teletalk', 'TT'],
    enabled: true,
    availabilityStatus: 'available',
    minAmountBdt: 20,
    maxAmountBdt: null,
    supportedTypes: ['prepaid', 'postpaid'],
    apiOperatorCode: 'TELETALK',
    apiEndpointOverride: '',
    updatedAt: '',
  },
];

const DEFAULT_FALLBACK_BANNER: MobileRechargePromotionalBanner = {
  enabled: true,
  titleBn: 'দ্রুত ও নিরাপদ মোবাইল রিচার্জ',
  subtitleBn: 'প্রতিটি সফল রিচার্জে তাৎক্ষণিক রিসেলার ক্যাশব্যাক ও কমিশন পান',
  badgeBn: 'অফিসিয়াল রিচার্জ সেবা',
  imageUrl: UPLOADED_MOBILE_RECHARGE_BANNER_SRC,
  useGradient: false,
  updatedAt: '',
};

function createIdempotencyKey(): string {
  const rnd =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `RCH-${Date.now().toString(36)}-${rnd}`;
}

function formatDateTimeBn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const MobileRechargeView: React.FC<MobileRechargeViewProps> = ({
  authSession,
  onNavigate,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<ActiveRechargeTab>('recharge');

  const [publicConfig, setPublicConfig] = useState<MobileRechargePublicConfig | null>(null);
  const [publishedOffers, setPublishedOffers] = useState<MobileRechargeOfferRecord[]>([]);
  const [configLoading, setConfigLoading] = useState(true);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  // Form states
  const [mobileNumber, setMobileNumber] = useState('');
  const [selectedOperatorId, setSelectedOperatorId] = useState<MobileRechargeOperatorId>('gp');
  const [operatorManuallyChosen, setOperatorManuallyChosen] = useState(false);
  const [rechargeType, setRechargeType] = useState<MobileRechargeType>('prepaid');
  const [amountInput, setAmountInput] = useState('');
  const [contactHint, setContactHint] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Preview popup + Press-and-Hold state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const holdCompletedRef = useRef(false);
  const activeIdempotencyKeyRef = useRef<string>('');
  const activeIdempotencyDraftRef = useRef<string>('');

  // Success popup state
  const [successOrder, setSuccessOrder] = useState<MobileRechargeOrderRecord | null>(null);

  // History state
  const [orders, setOrders] = useState<MobileRechargeOrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [unmaskedOrderIds, setUnmaskedOrderIds] = useState<Record<string, boolean>>({});

  // Single Main Reseller Wallet state
  const [walletRecord, setWalletRecord] = useState<ResellerWalletRecord | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await fetchMobileRechargePublicConfig();
      setPublicConfig(cfg);
      if (Array.isArray(cfg.offers)) {
        setPublishedOffers(cfg.offers);
      }
      setBannerImgFailed(false);
    } catch {
      // Fallback gracefully using defaults
    } finally {
      setConfigLoading(false);
    }
  }, []);

  const loadMyOrders = useCallback(async () => {
    if (!authSession.isAuthenticated || !authSession.uid) {
      setOrders([]);
      return;
    }
    setOrdersLoading(true);
    try {
      const res = await fetchMyMobileRechargeOrders();
      if (res.orders.length > 0) {
        setOrders(res.orders);
      }
    } catch {
      // Realtime Firestore listener keeps history synced cleanly if REST fallback temporarily fails
    } finally {
      setOrdersLoading(false);
    }
  }, [authSession.isAuthenticated, authSession.uid]);

  useEffect(() => {
    void loadConfig();
    const unsubSettings = subscribeToMobileRechargeSettings((settings) => {
      if (!settings) return;
      setPublicConfig((prev) => {
        const operatorsArray = (['gp', 'robi', 'airtel', 'banglalink', 'teletalk'] as const)
          .map((id) => settings.operators?.[id])
          .filter((item): item is MobileRechargeOperatorConfig => Boolean(item));
        const isApiReady = Boolean(settings.apiConfigured && settings.apiEnabled);
        const operationMode =
          settings.operationMode === 'automatic' && isApiReady ? 'automatic' : 'manual';
        return {
          operationMode,
          isManualModeAvailable: true,
          apiConfigured: Boolean(settings.apiConfigured),
          apiEnabled: Boolean(settings.apiEnabled),
          isApiReady,
          apiMode: settings.apiMode,
          apiConnectionStatus: settings.apiConnectionStatus,
          unavailableMessageEn: prev?.unavailableMessageEn || '',
          unavailableMessageBn: prev?.unavailableMessageBn || '',
          commission: settings.commission,
          operators: operatorsArray.length > 0 ? operatorsArray : prev?.operators || [],
          banner: settings.banner || prev?.banner,
          offers: prev?.offers,
          updatedAt: settings.updatedAt,
        };
      });
    });

    const unsubOffers = subscribeToPublishedMobileRechargeOffers((items) => {
      setPublishedOffers((prev) => (items.length > 0 ? items : prev));
    });

    return () => {
      unsubSettings();
      unsubOffers();
    };
  }, [loadConfig]);

  useEffect(() => {
    if (!authSession.isAuthenticated || !authSession.uid) {
      setOrders([]);
      setWalletRecord(null);
      setWalletLoading(false);
      return;
    }
    void loadMyOrders();
    setWalletLoading(true);
    const unsubWallet = subscribeToResellerWallet(
      authSession.uid,
      (walletSnap) => {
        setWalletRecord(walletSnap);
        setWalletLoading(false);
      },
      () => {
        setWalletLoading(false);
      }
    );
    const unsubOrders = subscribeToMyMobileRechargeOrders(
      authSession.uid,
      (snapshotOrders) => {
        if (snapshotOrders.length > 0) {
          setOrders(snapshotOrders);
        }
      },
      () => {
        // REST loadMyOrders fallback already loads user's recharge orders cleanly
      }
    );
    return () => {
      unsubWallet();
      unsubOrders();
    };
  }, [authSession.isAuthenticated, authSession.uid, loadMyOrders]);

  // Only show Admin-enabled & available operators
  const allOperators = useMemo(
    () =>
      publicConfig?.operators && publicConfig.operators.length > 0
        ? publicConfig.operators
        : DEFAULT_FALLBACK_OPERATORS,
    [publicConfig]
  );

  const enabledOperators = useMemo(
    () =>
      allOperators.filter(
        (op) => op.enabled && op.availabilityStatus === 'available'
      ),
    [allOperators]
  );

  // Keep selectedOperatorId valid within enabledOperators
  useEffect(() => {
    if (enabledOperators.length === 0) return;
    if (!enabledOperators.some((op) => op.operatorId === selectedOperatorId)) {
      setSelectedOperatorId(enabledOperators[0].operatorId);
      setOperatorManuallyChosen(false);
    }
  }, [enabledOperators, selectedOperatorId]);

  const selectedOperator = useMemo(
    () => enabledOperators.find((op) => op.operatorId === selectedOperatorId) || enabledOperators[0] || null,
    [enabledOperators, selectedOperatorId]
  );

  // Keep rechargeType synced with operator supportedTypes
  useEffect(() => {
    if (selectedOperator && !selectedOperator.supportedTypes.includes(rechargeType)) {
      setRechargeType(selectedOperator.supportedTypes[0] || 'prepaid');
    }
  }, [selectedOperator, rechargeType]);

  // Soft auto-detect operator when entering 3+ digits of BD mobile number
  const handleMobileInputChange = (rawValue: string) => {
    setMobileNumber(rawValue);
    setFormError(null);
    setContactHint(null);

    const digitsOnly = normalizeBdMobileInput(rawValue);
    if (!digitsOnly) {
      setOperatorManuallyChosen(false);
      return;
    }

    if (!operatorManuallyChosen) {
      const detected = detectOperatorFromBdMobile(digitsOnly);
      if (detected && enabledOperators.some((op) => op.operatorId === detected)) {
        setSelectedOperatorId(detected);
      }
    }
  };

  // Native Browser Contact Picker API (only invoked on explicit user tap)
  const handlePickContact = async () => {
    setContactHint(null);
    const navAny = navigator as unknown as {
      contacts?: {
        select?: (
          props: string[],
          opts?: { multiple?: boolean }
        ) => Promise<Array<{ tel?: string[]; name?: string[] }>>;
      };
    };

    if (!navAny?.contacts || typeof navAny.contacts.select !== 'function') {
      const msg =
        'এই ব্রাউজারে কন্টাক্ট পিকার সমর্থিত নয়; অনুগ্রহ করে সরাসরি মোবাইল নাম্বার লিখুন।';
      setContactHint(msg);
      onShowToast?.('info', msg);
      return;
    }

    try {
      const selected = await navAny.contacts.select(['tel', 'name'], { multiple: false });
      const rawTel = selected?.[0]?.tel?.[0];
      if (!rawTel) return;
      const normalized = normalizeBdMobileInput(rawTel);
      setOperatorManuallyChosen(false);
      handleMobileInputChange(normalized);
    } catch {
      const msg = 'কন্টাক্ট নির্বাচন বাতিল করা হয়েছে বা ব্রাউজার থেকে অনুমতি পাওয়া যায়নি।';
      setContactHint(msg);
    }
  };

  const isApiReady = Boolean(publicConfig?.apiConfigured && publicConfig?.apiEnabled);
  const operationMode =
    publicConfig?.operationMode === 'automatic' && isApiReady ? 'automatic' : 'manual';
  const serviceUnavailableForAutomatic = operationMode === 'automatic' && !isApiReady;

  const minAllowedAmount = Math.max(20, Number(selectedOperator?.minAmountBdt ?? 20));
  const configuredMaxAmount =
    selectedOperator?.maxAmountBdt != null &&
    Number.isFinite(Number(selectedOperator.maxAmountBdt)) &&
    Number(selectedOperator.maxAmountBdt) > 0
      ? Number(selectedOperator.maxAmountBdt)
      : null;

  const numericAmount = Number(amountInput);
  const commissionConfig = publicConfig?.commission ?? {
    enabled: true,
    defaultPercentage: 2,
    appliesToAllEnabledOperators: true,
    appliesToNewOrdersOnly: true,
    updatedAt: '',
  };
  const commissionPreview = computeCommissionPreview(
    Number.isFinite(numericAmount) && numericAmount > 0 ? numericAmount : 0,
    commissionConfig
  );

  const normalizedMobile = normalizeBdMobileInput(mobileNumber);
  const isMobileComplete = normalizedMobile.length > 0 && isValidBdMobileInput(normalizedMobile);

  const banner: MobileRechargePromotionalBanner =
    publicConfig?.banner || DEFAULT_FALLBACK_BANNER;

  const walletBalanceBdt =
    Math.round((Number(walletRecord?.availableBalanceBdt) || 0) * 100) / 100;
  const isValidAmountEntered =
    Number.isFinite(numericAmount) && numericAmount >= minAllowedAmount;
  const deductionAmountBdt = isValidAmountEntered
    ? Math.round(numericAmount * 100) / 100
    : 0;
  const remainingAfterRechargeBdt =
    Math.round((walletBalanceBdt - deductionAmountBdt) * 100) / 100;
  const hasInsufficientWalletBalance =
    authSession.isAuthenticated &&
    isValidAmountEntered &&
    walletBalanceBdt < deductionAmountBdt;

  const navigateToDeposit = useCallback(() => {
    try {
      sessionStorage.setItem('alfatiha_reseller_dashboard_tab', 'deposit_balance');
    } catch {
      // Ignore storage failures in restricted contexts
    }
    onNavigate('/reseller-dashboard');
  }, [onNavigate]);

  const handleOpenPreview = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitError(null);

    if (!authSession.isAuthenticated) {
      setFormError('রিচার্জ অনুরোধ পাঠাতে অনুগ্রহ করে আগে আপনার রিসেলার অ্যাকাউন্টে লগইন করুন।');
      return;
    }

    if (enabledOperators.length === 0 || !selectedOperator) {
      setFormError('বর্তমানে কোনো মোবাইল অপারেটর সক্রিয় নেই। অনুগ্রহ করে পরে চেষ্টা করুন।');
      return;
    }

    if (serviceUnavailableForAutomatic) {
      setFormError(
        'অটোমেটিক রিচার্জ API এখনো প্রস্তুত নয়। অ্যাডমিন ম্যানুয়াল মোড চালু করলে অথবা API সংযুক্ত হলে সেবা চালু হবে।'
      );
      return;
    }

    if (!isValidBdMobileInput(normalizedMobile)) {
      setFormError('সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 01712345678)।');
      return;
    }

    if (!selectedOperator.supportedTypes.includes(rechargeType)) {
      setFormError(`${selectedOperator.nameBn} অপারেটরে নির্বাচিত রিচার্জের ধরন চালু নেই।`);
      return;
    }

    if (!Number.isFinite(numericAmount) || numericAmount < minAllowedAmount) {
      setFormError(`ন্যূনতম রিচার্জের পরিমাণ ${formatExactRechargeBdt(minAllowedAmount)} হতে হবে।`);
      return;
    }

    if (configuredMaxAmount !== null && numericAmount > configuredMaxAmount) {
      setFormError(
        `${selectedOperator.nameBn} এর জন্য সর্বোচ্চ রিচার্জের পরিমাণ ${formatExactRechargeBdt(configuredMaxAmount)}।`
      );
      return;
    }

    if (numericAmount > 1000000) {
      setFormError('রিচার্জের পরিমাণ বৈধ ব্যবসায়িক সীমার মধ্যে রাখুন।');
      return;
    }

    if (walletBalanceBdt < deductionAmountBdt) {
      setFormError(MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN);
      return;
    }

    const draftKey = `${selectedOperator.operatorId}|${normalizedMobile}|${rechargeType}|${Math.round(numericAmount * 100)}`;
    if (!activeIdempotencyKeyRef.current || activeIdempotencyDraftRef.current !== draftKey) {
      activeIdempotencyKeyRef.current = createIdempotencyKey();
      activeIdempotencyDraftRef.current = draftKey;
    }
    holdCompletedRef.current = false;
    setHoldProgress(0);
    setIsHolding(false);
    setPreviewOpen(true);
  };

  const executeOrderSubmission = useCallback(async () => {
    if (!selectedOperator || submitting) return;
    if (walletBalanceBdt < deductionAmountBdt) {
      setSubmitError(MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN);
      holdCompletedRef.current = false;
      setHoldProgress(0);
      return;
    }
    const draftKey = `${selectedOperator.operatorId}|${normalizedMobile}|${rechargeType}|${Math.round(numericAmount * 100)}`;
    if (!activeIdempotencyKeyRef.current || activeIdempotencyDraftRef.current !== draftKey) {
      activeIdempotencyKeyRef.current = createIdempotencyKey();
      activeIdempotencyDraftRef.current = draftKey;
    }
    const idempotencyKey = activeIdempotencyKeyRef.current;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const result = await submitMobileRechargeOrder({
        operatorId: selectedOperator.operatorId,
        mobileNumber: normalizedMobile,
        rechargeType,
        amountBdt: Math.round(numericAmount * 100) / 100,
        idempotencyKey,
      });

      if (!result.ok || !result.order) {
        setSubmitError(result.messageBn || 'রিচার্জ অনুরোধ জমা দেওয়া যায়নি।');
        holdCompletedRef.current = false;
        setHoldProgress(0);
        return;
      }

      if (typeof result.walletBalanceAfterBdt === 'number') {
        setWalletRecord((prev) =>
          prev
            ? {
                ...prev,
                availableBalanceBdt: result.walletBalanceAfterBdt!,
              }
            : prev
        );
      }

      setOrders((prev) => {
        const exists = prev.some((o) => o.orderId === result.order!.orderId);
        return exists ? prev : [result.order!, ...prev];
      });
      activeIdempotencyKeyRef.current = '';
      activeIdempotencyDraftRef.current = '';
      setPreviewOpen(false);
      setHoldProgress(0);
      setIsHolding(false);
      setAmountInput('');
      setMobileNumber('');
      setOperatorManuallyChosen(false);
      setSuccessOrder(result.order);
      void loadMyOrders();
    } catch (err: any) {
      setSubmitError(err?.message || 'রিচার্জ অনুরোধ পাঠাতে সমস্যা হয়েছে।');
      holdCompletedRef.current = false;
      setHoldProgress(0);
    } finally {
      setSubmitting(false);
    }
  }, [
    deductionAmountBdt,
    loadMyOrders,
    normalizedMobile,
    numericAmount,
    rechargeType,
    selectedOperator,
    submitting,
    walletBalanceBdt,
  ]);

  const cancelHoldAnimation = useCallback(() => {
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    holdStartRef.current = null;
    setIsHolding(false);
    if (!holdCompletedRef.current) {
      setHoldProgress(0);
    }
  }, []);

  const startHoldAnimation = useCallback(() => {
    if (submitting || holdCompletedRef.current || hasInsufficientWalletBalance) return;
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
    }
    setSubmitError(null);
    setIsHolding(true);
    holdStartRef.current = performance.now();

    const tick = (now: number) => {
      if (holdStartRef.current === null) return;
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(100, (elapsed / PRESS_HOLD_DURATION_MS) * 100);
      setHoldProgress(pct);

      if (elapsed >= PRESS_HOLD_DURATION_MS) {
        holdCompletedRef.current = true;
        holdStartRef.current = null;
        holdRafRef.current = null;
        setIsHolding(false);
        setHoldProgress(100);
        void executeOrderSubmission();
        return;
      }

      holdRafRef.current = requestAnimationFrame(tick);
    };

    holdRafRef.current = requestAnimationFrame(tick);
  }, [executeOrderSubmission, hasInsufficientWalletBalance, submitting]);

  useEffect(() => {
    return () => {
      if (holdRafRef.current !== null) {
        cancelAnimationFrame(holdRafRef.current);
      }
    };
  }, []);

  const closePreviewModal = () => {
    if (submitting) return;
    cancelHoldAnimation();
    holdCompletedRef.current = false;
    setPreviewOpen(false);
    setSubmitError(null);
  };

  const handleApplyOfferToRecharge = (offer: MobileRechargeOfferRecord) => {
    if (offer.status === 'expired') return;
    if (offer.operatorId !== 'all') {
      const targetOp = enabledOperators.find((op) => op.operatorId === offer.operatorId);
      if (targetOp) {
        setSelectedOperatorId(targetOp.operatorId);
        setOperatorManuallyChosen(true);
      }
    }
    if (offer.amountBdt && offer.amountBdt >= 20) {
      setAmountInput(String(offer.amountBdt));
    } else if (offer.minAmountBdt && offer.minAmountBdt >= 20) {
      setAmountInput(String(offer.minAmountBdt));
    }
    setActiveTab('recharge');
    onShowToast?.('success', 'অফারের তথ্য রিচার্জ ফর্মে যুক্ত করা হয়েছে।');
  };

  const visibleOffers = useMemo(
    () => publishedOffers.filter((offer) => offer.publicationStatus === 'published'),
    [publishedOffers]
  );

  return (
    <div className="min-h-[82vh] bg-slate-50/70 py-4 sm:py-7 px-3 sm:px-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Clean Single-Line Top Bar */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-slate-950 transition-colors min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>হোম পেজে ফিরে যান</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/reseller-dashboard')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 shadow-2xs transition-colors min-h-[40px]"
          >
            <Wallet className="w-4 h-4 text-[#064E3B]" />
            <span>মূল ওয়ালেট</span>
          </button>
        </div>

        {/* Main White App Container + Top Navigation Tabs */}
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Page Header & 3 Clean Navigation Tabs */}
          <div className="border-b border-slate-200 bg-white">
            <div className="px-4 sm:px-7 pt-4 sm:pt-5 pb-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-base sm:text-xl font-extrabold text-slate-900 tracking-tight">
                    মোবাইল রিচার্জ
                  </h1>
                  <p className="text-[11px] sm:text-xs text-slate-500">
                    দ্রুত রিচার্জ ও রিসেলার কমিশন সুবিধা
                  </p>
                </div>
              </div>
              {configLoading && (
                <Loader2 className="w-4 h-4 animate-spin text-slate-400 shrink-0" />
              )}
            </div>

            <nav
              aria-label="Mobile Recharge Navigation Tabs"
              className="grid grid-cols-3 border-t border-slate-100 bg-white"
            >
              {(
                [
                  { id: 'recharge', label: 'রিচার্জ' },
                  { id: 'offers', label: 'নিয়মিত অফার' },
                  { id: 'history', label: 'রিচার্জ হিস্টরি' },
                ] as Array<{ id: ActiveRechargeTab; label: string }>
              ).map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative py-3.5 px-2 text-center text-xs sm:text-sm font-bold transition-colors min-h-[48px] ${
                      isActive
                        ? 'text-blue-600'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50/70'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-3 right-3 sm:left-8 sm:right-8 h-[3px] rounded-t-full bg-blue-600"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* ================================================================ */}
          {/* PROMOTIONAL BANNER (Always immediately below the 3 top tabs)     */}
          {/* ================================================================ */}
          {banner.enabled !== false && (
            <div className="px-4 sm:px-7 pt-4 sm:pt-5">
              {(!banner.useGradient || !banner.titleBn) && !bannerImgFailed ? (
                <div className="rounded-2xl overflow-hidden border border-slate-200/80 shadow-xs bg-slate-50">
                  <img
                    src={banner.imageUrl || UPLOADED_MOBILE_RECHARGE_BANNER_SRC}
                    alt={banner.titleBn || 'মোবাইল রিচার্জ প্রোমোশনাল ব্যানার'}
                    onError={() => setBannerImgFailed(true)}
                    className="w-full h-auto block"
                  />
                </div>
              ) : (
                <div className="rounded-2xl overflow-hidden border border-amber-200/80 shadow-xs">
                  <div className="relative bg-gradient-to-r from-orange-500 via-amber-500 to-yellow-400 p-5 sm:p-6 text-white">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1.5 max-w-2xl">
                        {banner.badgeBn && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide bg-white/20 backdrop-blur-xs px-2.5 py-1 rounded-lg">
                            <Sparkles className="w-3.5 h-3.5" />
                            {banner.badgeBn}
                          </span>
                        )}
                        <h2 className="text-lg sm:text-2xl font-extrabold leading-tight drop-shadow-2xs">
                          {banner.titleBn || 'দ্রুত ও নিরাপদ মোবাইল রিচার্জ'}
                        </h2>
                        <p className="text-xs sm:text-sm text-white/95 leading-relaxed font-medium">
                          {banner.subtitleBn ||
                            'প্রতিটি সফল রিচার্জে তাৎক্ষণিক রিসেলার ক্যাশব্যাক ও কমিশন পান'}
                        </p>
                      </div>

                      {commissionConfig.enabled && (
                        <div className="bg-white/15 backdrop-blur-xs border border-white/25 rounded-2xl px-4 py-3 shrink-0 self-start sm:self-center">
                          <div className="text-[11px] font-semibold text-white/90">
                            রিসেলার কমিশন হার
                          </div>
                          <div className="text-xl sm:text-2xl font-extrabold tabular-nums">
                            {commissionConfig.defaultPercentage}%
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 1: রিচার্জ (Main Recharge Interface — NO history here!)       */}
          {/* ================================================================ */}
          {activeTab === 'recharge' && (
            <div className="p-4 sm:p-7 space-y-6">
              {/* Single Main Reseller Wallet Balance Strip */}
              {authSession.isAuthenticated && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-white border border-emerald-200 text-[#064E3B] flex items-center justify-center shrink-0">
                      <Wallet className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold text-emerald-900">
                        Main Reseller Wallet ব্যালেন্স
                      </div>
                      <div className="text-base sm:text-lg font-extrabold text-[#064E3B] tabular-nums">
                        {walletLoading ? 'লোড হচ্ছে...' : formatExactRechargeBdt(walletBalanceBdt)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={navigateToDeposit}
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100/70 border border-emerald-300 text-[#064E3B] text-xs font-bold transition-colors min-h-[38px]"
                  >
                    Deposit করে ব্যালেন্স যোগ করুন
                  </button>
                </div>
              )}

              {/* Unauthenticated Friendly Notice */}
              {!authSession.isAuthenticated && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-900">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      মোবাইল রিচার্জ অনুরোধ জমা দিতে এবং আপনার মূল ওয়ালেটে কমিশন পেতে অনুগ্রহ করে লগইন করুন।
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="px-4 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 text-white text-xs font-bold shrink-0 min-h-[40px]"
                  >
                    লগইন করুন
                  </button>
                </div>
              )}

              {/* Subtle Manual Recharge info strip (no alarming error when API is not connected yet) */}
              {operationMode === 'manual' && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700">
                  <Clock className="w-4 h-4 text-[#064E3B] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-slate-900">ম্যানুয়াল রিচার্জ চালু রয়েছে:</strong> আপনার রিচার্জ অনুরোধটি পেন্ডিং অবস্থায় জমা হবে এবং অ্যাডমিন যাচাই করে রিচার্জ সম্পন্ন করবেন। সফল হলে মূল ওয়ালেটে নির্ধারিত কমিশন যুক্ত হবে।
                  </span>
                </div>
              )}

              {/* Automatic API Required Warning (ONLY shown if Admin switched to Automatic without ready API) */}
              {serviceUnavailableForAutomatic && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 flex items-start gap-3 text-xs sm:text-sm text-rose-900">
                  <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">অটোমেটিক API রিচার্জ এখনো প্রস্তুত নয়</p>
                    <p className="text-rose-800 mt-0.5">
                      অ্যাডমিন বর্তমানে Automatic মোড নির্বাচন করেছেন কিন্তু API সংযুক্ত নেই। অনুগ্রহ করে অ্যাডমিন প্যানেল থেকে Manual মোড নির্বাচন করুন অথবা API সংযুক্ত করুন।
                    </p>
                  </div>
                </div>
              )}

              {/* Main Recharge Form */}
              <form onSubmit={handleOpenPreview} className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Left Column on Desktop: Mobile Number & Amount */}
                  <div className="lg:col-span-6 space-y-5">
                    {/* B. Mobile Number Input */}
                    <div className="space-y-2">
                      <label
                        htmlFor="recharge-mobile-number-input"
                        className="block text-sm font-bold text-slate-800"
                      >
                        মোবাইল নাম্বার
                      </label>
                      <div className="relative flex items-center">
                        <input
                          id="recharge-mobile-number-input"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          value={mobileNumber}
                          onChange={(e) => handleMobileInputChange(e.target.value)}
                          placeholder="মোবাইল নাম্বার লিখুন"
                          className={`w-full pl-4 pr-14 py-3.5 rounded-2xl border bg-slate-50/50 focus:bg-white text-base sm:text-lg font-bold tracking-wide text-slate-900 placeholder:text-slate-400 placeholder:font-medium focus:outline-none focus:ring-2 transition-all min-h-[54px] tabular-nums ${
                            mobileNumber.trim().length === 0
                              ? 'border-slate-200 focus:border-blue-500 focus:ring-blue-100'
                              : isMobileComplete
                                ? 'border-emerald-500 focus:border-emerald-600 focus:ring-emerald-100'
                                : 'border-amber-400 focus:border-amber-500 focus:ring-amber-100'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => void handlePickContact()}
                          title="কন্টাক্ট থেকে নাম্বার নিন"
                          aria-label="কন্টাক্ট থেকে মোবাইল নাম্বার নির্বাচন করুন"
                          className="absolute right-2 w-10 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-600 flex items-center justify-center transition-colors"
                        >
                          <Contact className="w-5 h-5" />
                        </button>
                      </div>

                      {mobileNumber.trim().length > 0 && !isMobileComplete && (
                        <p className="text-xs font-medium text-amber-700">
                          সঠিক ১১ ডিজিটের বাংলাদেশি নাম্বার লিখুন (যেমন: 017XXXXXXXX)
                        </p>
                      )}
                      {isMobileComplete && (
                        <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          বৈধ নাম্বার: {normalizedMobile}
                        </p>
                      )}
                      {contactHint && (
                        <p className="text-xs text-slate-500">{contactHint}</p>
                      )}
                    </div>

                    {/* C. Recharge Amount Input + Quick Select */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="recharge-amount-input"
                          className="block text-sm font-bold text-slate-800"
                        >
                          টাকার পরিমাণ
                        </label>
                        <span className="text-xs font-medium text-slate-500">
                          ন্যূনতম {formatExactRechargeBdt(minAllowedAmount)}
                          {configuredMaxAmount !== null
                            ? ` · সর্বোচ্চ ${formatExactRechargeBdt(configuredMaxAmount)}`
                            : ''}
                        </span>
                      </div>

                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-extrabold text-slate-500 pointer-events-none">
                          ৳
                        </span>
                        <input
                          id="recharge-amount-input"
                          type="number"
                          inputMode="decimal"
                          min={minAllowedAmount}
                          max={configuredMaxAmount ?? undefined}
                          step="any"
                          value={amountInput}
                          onChange={(e) => {
                            setAmountInput(e.target.value);
                            setFormError(null);
                          }}
                          placeholder="টাকার পরিমাণ"
                          className="w-full pl-10 pr-4 py-3.5 rounded-2xl border border-slate-200 bg-slate-50/50 focus:bg-white text-base sm:text-lg font-extrabold text-slate-900 placeholder:text-slate-400 placeholder:font-medium focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all min-h-[54px] tabular-nums"
                        />
                      </div>

                      {/* Quick-Select Chips: ৳50, ৳100, ৳200, ৳500 */}
                      <div className="grid grid-cols-4 gap-2 pt-0.5">
                        {QUICK_RECHARGE_AMOUNTS.map((amt) => {
                          const isDisabledByOperator =
                            amt < minAllowedAmount ||
                            (configuredMaxAmount !== null && amt > configuredMaxAmount);
                          const isSelected = Number(amountInput) === amt;
                          return (
                            <button
                              key={amt}
                              type="button"
                              disabled={isDisabledByOperator}
                              onClick={() => {
                                setAmountInput(String(amt));
                                setFormError(null);
                              }}
                              className={`min-h-[44px] rounded-xl border text-sm font-bold tabular-nums transition-all ${
                                isDisabledByOperator
                                  ? 'border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed'
                                  : isSelected
                                    ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                                    : 'border-slate-200 bg-white text-slate-800 hover:border-blue-400 hover:bg-blue-50/50'
                              }`}
                            >
                              ৳{amt}
                            </button>
                          );
                        })}
                      </div>

                      {/* Live Commission Preview Strip */}
                      {Number.isFinite(numericAmount) && numericAmount >= minAllowedAmount && commissionConfig.enabled && (
                        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between text-xs">
                          <span className="font-semibold text-emerald-900">
                            সম্ভাব্য ক্যাশব্যাক/কমিশন ({commissionPreview.ratePercent}%)
                          </span>
                          <span className="font-extrabold text-[#064E3B] tabular-nums">
                            {formatExactRechargeBdt(commissionPreview.commissionAmountBdt)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Column on Desktop: Operator Selection & Recharge Type */}
                  <div className="lg:col-span-6 space-y-5">
                    {/* D. Operator Selection (ONLY Admin-enabled & available operators) */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="block text-sm font-bold text-slate-800">
                          অপারেটর নির্বাচন করুন
                        </span>
                        <span className="text-[11px] font-medium text-slate-500">
                          MNP নাম্বারে অপারেটর পরিবর্তন করা যাবে
                        </span>
                      </div>

                      {enabledOperators.length === 0 ? (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900 font-medium">
                          বর্তমানে কোনো মোবাইল অপারেটর সক্রিয় নেই।
                        </div>
                      ) : (
                        <div
                          role="radiogroup"
                          aria-label="অপারেটর নির্বাচন করুন"
                          className="grid grid-cols-2 sm:grid-cols-3 gap-2.5"
                        >
                          {enabledOperators.map((op) => {
                            const active = selectedOperator?.operatorId === op.operatorId;
                            const accent = OPERATOR_ACCENTS[op.operatorId];
                            return (
                              <button
                                key={op.operatorId}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() => {
                                  setSelectedOperatorId(op.operatorId);
                                  setOperatorManuallyChosen(true);
                                  setFormError(null);
                                }}
                                className={`flex items-center gap-2.5 p-3 rounded-2xl border text-left transition-all min-h-[56px] ${
                                  active
                                    ? `${accent.borderActive} ${accent.surfaceActive}`
                                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                                }`}
                              >
                                <span
                                  className={`w-9 h-9 rounded-xl font-extrabold text-xs flex items-center justify-center shrink-0 ${accent.badgeBg}`}
                                >
                                  {accent.tag}
                                </span>
                                <span className="min-w-0">
                                  <span className="block text-xs sm:text-sm font-bold text-slate-900 truncate">
                                    {op.nameBn.split('(')[0].trim()}
                                  </span>
                                  <span className="block text-[10px] font-semibold text-slate-500 truncate">
                                    {op.nameEn}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* E. Recharge Type: প্রিপেইড / পোস্টপেইড */}
                    <div className="space-y-2.5">
                      <span className="block text-sm font-bold text-slate-800">
                        প্রিপেইড/পোস্টপেইড নির্বাচন করুন
                      </span>
                      <div className="grid grid-cols-2 gap-3">
                        {(
                          [
                            { id: 'prepaid', label: 'প্রিপেইড' },
                            { id: 'postpaid', label: 'পোস্টপেইড' },
                          ] as Array<{ id: MobileRechargeType; label: string }>
                        ).map((t) => {
                          const supported = selectedOperator
                            ? selectedOperator.supportedTypes.includes(t.id)
                            : false;
                          const active = rechargeType === t.id && supported;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              disabled={!supported}
                              onClick={() => {
                                setRechargeType(t.id);
                                setFormError(null);
                              }}
                              className={`min-h-[48px] rounded-2xl border px-4 py-3 text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                                !supported
                                  ? 'border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed'
                                  : active
                                    ? 'border-blue-600 bg-blue-50 text-blue-700 ring-2 ring-blue-100'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <span
                                className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                                  active ? 'border-blue-600' : 'border-slate-300'
                                }`}
                              >
                                {active && <span className="w-2 h-2 rounded-full bg-blue-600" />}
                              </span>
                              <span>{t.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Inline Insufficient Wallet Balance Notice */}
                {hasInsufficientWalletBalance && (
                  <div
                    role="alert"
                    className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-rose-800"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN}</span>
                    </div>
                    <button
                      type="button"
                      onClick={navigateToDeposit}
                      className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold shrink-0 min-h-[38px]"
                    >
                      Deposit করে ব্যালেন্স যোগ করুন
                    </button>
                  </div>
                )}

                {/* Inline Validation Error */}
                {formError && !hasInsufficientWalletBalance && (
                  <div
                    role="alert"
                    className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm font-semibold text-rose-800"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* F. Primary Next Step Button */}
                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={
                      serviceUnavailableForAutomatic ||
                      enabledOperators.length === 0 ||
                      hasInsufficientWalletBalance
                    }
                    className="w-full min-h-[54px] rounded-2xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-base font-extrabold shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    পরবর্তী ধাপে যান
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 2: নিয়মিত অফার (Admin-Published Offers Only)                 */}
          {/* ================================================================ */}
          {activeTab === 'offers' && (
            <div className="p-4 sm:p-7">
              {visibleOffers.length === 0 ? (
                <div className="py-14 px-4 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <Gift className="w-7 h-7" />
                  </div>
                  <p className="text-base font-bold text-slate-700">
                    বর্তমানে কোনো অফার নেই।
                  </p>
                  <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                    অ্যাডমিন নতুন নিয়মিত রিচার্জ অফার প্রকাশ করলে এখানে দেখতে পাবেন।
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {visibleOffers.map((offer) => {
                    const isExpired = offer.status === 'expired';
                    const opLabel =
                      offer.operatorId === 'all'
                        ? 'সকল অপারেটর'
                        : allOperators.find((o) => o.operatorId === offer.operatorId)?.nameBn ||
                          offer.operatorId.toUpperCase();
                    const amountText =
                      offer.amountBdt != null
                        ? `${formatExactRechargeBdt(offer.amountBdt)} রিচার্জে`
                        : offer.minAmountBdt != null && offer.maxAmountBdt != null
                          ? `${formatExactRechargeBdt(offer.minAmountBdt)} – ${formatExactRechargeBdt(offer.maxAmountBdt)} রিচার্জে`
                          : offer.minAmountBdt != null
                            ? `ন্যূনতম ${formatExactRechargeBdt(offer.minAmountBdt)} রিচার্জে`
                            : null;

                    return (
                      <div
                        key={offer.offerId}
                        className={`rounded-2xl border overflow-hidden flex flex-col justify-between transition-all ${
                          isExpired
                            ? 'border-slate-200 bg-slate-50/70 opacity-75'
                            : 'border-slate-200 bg-white hover:border-blue-300 shadow-2xs'
                        }`}
                      >
                        {offer.imageUrl && (
                          <img
                            src={offer.imageUrl}
                            alt={offer.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-36 object-cover bg-slate-100"
                          />
                        )}
                        <div className="p-4 sm:p-5 space-y-3 flex-1 flex flex-col justify-between">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-100 text-[11px] font-bold">
                                <Tag className="w-3 h-3" />
                                {opLabel}
                              </span>
                              <span
                                className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${
                                  isExpired
                                    ? 'bg-slate-100 text-slate-600 border-slate-300'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                }`}
                              >
                                {isExpired ? 'মেয়াদোত্তীর্ণ' : 'চলমান'}
                              </span>
                            </div>

                            <h3 className="text-base font-extrabold text-slate-900 leading-snug">
                              {offer.title}
                            </h3>

                            {amountText && (
                              <div className="text-xs font-bold text-orange-700 bg-orange-50 border border-orange-200 inline-block px-2.5 py-1 rounded-lg tabular-nums">
                                {amountText}
                              </div>
                            )}

                            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                              {offer.benefitDescription}
                            </p>
                          </div>

                          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-1.5 text-xs text-slate-500">
                              <Calendar className="w-3.5 h-3.5 shrink-0" />
                              <span>{offer.validityText}</span>
                            </div>

                            {!isExpired && (
                              <button
                                type="button"
                                onClick={() => handleApplyOfferToRecharge(offer)}
                                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shrink-0 min-h-[38px]"
                              >
                                রিচার্জ করুন
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 3: রিচার্জ হিস্টরি (Dedicated History Tab ONLY)              */}
          {/* ================================================================ */}
          {activeTab === 'history' && (
            <div className="p-4 sm:p-7 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
                    <History className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      রিচার্জ হিস্টরি
                    </h2>
                    <p className="text-xs text-slate-500">
                      আপনার সকল রিচার্জ অনুরোধ ও স্ট্যাটাস তালিকা
                    </p>
                  </div>
                </div>

                {authSession.isAuthenticated && (
                  <button
                    type="button"
                    disabled={ordersLoading}
                    onClick={() => void loadMyOrders()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 min-h-[40px]"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
                    রিফ্রেশ
                  </button>
                )}
              </div>

              {!authSession.isAuthenticated ? (
                <div className="py-12 text-center space-y-3 border border-dashed border-slate-200 rounded-2xl">
                  <p className="text-sm font-semibold text-slate-700">
                    আপনার রিচার্জ হিস্টরি দেখতে অনুগ্রহ করে লগইন করুন।
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                  >
                    লগইন করুন
                  </button>
                </div>
              ) : ordersLoading && orders.length === 0 ? (
                <div className="py-12 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600 mx-auto" />
                </div>
              ) : orders.length === 0 ? (
                <div className="py-14 text-center space-y-2 border border-dashed border-slate-200 rounded-2xl">
                  <History className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-sm font-bold text-slate-700">
                    এখনো কোনো মোবাইল রিচার্জ হিস্টরি নেই।
                  </p>
                  <p className="text-xs text-slate-500">
                    রিচার্জ ট্যাব থেকে প্রথম অনুরোধ জমা দিলে এখানে দেখতে পাবেন।
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {orders.map((ord) => {
                    const meta = HISTORY_STATUS_META[ord.status] || HISTORY_STATUS_META.pending;
                    const showFull = Boolean(unmaskedOrderIds[ord.orderId]);
                    const accent = OPERATOR_ACCENTS[ord.operatorId];
                    const typeBn = ord.rechargeType === 'postpaid' ? 'পোস্টপেইড' : 'প্রিপেইড';

                    return (
                      <div
                        key={ord.orderId}
                        className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 hover:border-slate-300 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-10 h-10 rounded-xl text-xs font-extrabold flex items-center justify-center shrink-0 ${
                                accent?.badgeBg || 'bg-slate-700 text-white'
                              }`}
                            >
                              {accent?.tag || ord.operatorId.toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-extrabold text-sm sm:text-base text-slate-900 font-mono tabular-nums">
                                  {showFull ? ord.mobileNumber : ord.maskedMobileNumber}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setUnmaskedOrderIds((prev) => ({
                                      ...prev,
                                      [ord.orderId]: !prev[ord.orderId],
                                    }))
                                  }
                                  aria-label="নাম্বার দেখুন বা লুকান"
                                  className="text-slate-400 hover:text-slate-700 p-1"
                                >
                                  {showFull ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                              <div className="text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-slate-700">
                                  {ord.operatorNameBn || ord.operatorNameEn}
                                </span>
                                <span>·</span>
                                <span>{typeBn}</span>
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-base sm:text-lg font-extrabold text-slate-900 tabular-nums">
                              {formatExactRechargeBdt(ord.amountBdt)}
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold mt-1 ${meta.pillClass}`}
                            >
                              {(ord.status === 'completed' || ord.status === 'successful') && (
                                <CheckCircle2 className="w-3 h-3" />
                              )}
                              {(ord.status === 'pending' || ord.status === 'processing') && (
                                <Clock className="w-3 h-3" />
                              )}
                              {meta.labelBn}
                            </span>
                          </div>
                        </div>

                        <div className="pt-2.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                          <div>
                            <span className="text-slate-500">কমিশন: </span>
                            <span
                              className={`font-bold tabular-nums ${
                                ord.commissionCredited && !ord.commissionReversed
                                  ? 'text-[#064E3B]'
                                  : 'text-slate-700'
                              }`}
                            >
                              {formatExactRechargeBdt(ord.commissionAmountBdt)}
                            </span>
                            <span className="text-[11px] text-slate-500 ml-1">
                              ({ord.commissionReversed
                                ? 'ফেরত নেওয়া হয়েছে'
                                : ord.commissionCredited
                                  ? 'ওয়ালেটে যুক্ত'
                                  : `সম্ভাব্য ${ord.commissionRatePercentSnapshot}%`})
                            </span>
                          </div>

                          <div className="font-mono text-[11px] text-slate-500">
                            ID: {ord.orderId}
                          </div>

                          <div className="text-[11px] text-slate-500 sm:text-right">
                            {formatDateTimeBn(ord.createdAt)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ================================================================== */}
      {/* RECHARGE PREVIEW POPUP (Bottom Sheet on mobile / Centered on md+)  */}
      {/* ================================================================== */}
      {previewOpen && selectedOperator && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="recharge-preview-modal-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in duration-150">
            {/* Drag Handle on mobile */}
            <div className="sm:hidden flex justify-center pt-3 pb-1">
              <span className="w-10 h-1.5 rounded-full bg-slate-200" />
            </div>

            {/* Header */}
            <div className="px-6 pt-4 pb-3 border-b border-slate-100 flex items-center justify-between">
              <h2
                id="recharge-preview-modal-title"
                className="text-base sm:text-lg font-extrabold text-slate-900"
              >
                মোবাইল রিচার্জ প্রিভিউ
              </h2>
              <button
                type="button"
                disabled={submitting}
                onClick={closePreviewModal}
                aria-label="বন্ধ করুন"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Top Mobile Number Card */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 px-4 py-3.5 text-center space-y-0.5">
                <div className="text-xs font-semibold text-slate-500">মোবাইল নাম্বার</div>
                <div className="text-xl sm:text-2xl font-extrabold text-slate-900 font-mono tabular-nums tracking-wide">
                  {normalizedMobile}
                </div>
              </div>

              {/* Amount & Commission Summary Rows (values clearly right-aligned) */}
              <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 bg-white">
                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <span className="text-sm font-semibold text-slate-600">
                    রিচার্জের পরিমাণ
                  </span>
                  <span className="text-base font-extrabold text-slate-900 tabular-nums">
                    {formatExactRechargeBdt(numericAmount)}
                  </span>
                </div>

                <div className="px-4 py-3.5 flex items-start justify-between gap-4">
                  <div>
                    <span className="text-sm font-semibold text-slate-600 block">
                      ক্যাশব্যাক/কমিশন{' '}
                      <span className="text-xs text-slate-400 font-medium">
                        ({commissionPreview.ratePercent}%)
                      </span>
                    </span>
                    <span className="text-[11px] text-slate-500 block mt-0.5">
                      রিচার্জ সফলভাবে সম্পন্ন হওয়ার পরই কেবল কমিশন Main Reseller Wallet-এ যুক্ত হবে
                    </span>
                  </div>
                  <span className="text-base font-extrabold text-[#064E3B] tabular-nums shrink-0">
                    {formatExactRechargeBdt(commissionPreview.commissionAmountBdt)}
                  </span>
                </div>
              </div>

              {/* Single Main Reseller Wallet Deduction Breakdown */}
              <div className="rounded-2xl border border-emerald-200 divide-y divide-emerald-100 bg-emerald-50/50">
                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-xs sm:text-sm font-semibold text-slate-700">
                    উপলব্ধ Main Reseller Wallet ব্যালেন্স
                  </span>
                  <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                    {formatExactRechargeBdt(walletBalanceBdt)}
                  </span>
                </div>

                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-xs sm:text-sm font-semibold text-slate-700">
                    কর্তনযোগ্য রিচার্জ পরিমাণ
                  </span>
                  <span className="text-sm font-extrabold text-rose-700 tabular-nums">
                    −{formatExactRechargeBdt(deductionAmountBdt)}
                  </span>
                </div>

                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-xs sm:text-sm font-semibold text-slate-700">
                    রিচার্জের পর সম্ভাব্য অবশিষ্ট ব্যালেন্স
                  </span>
                  <span
                    className={`text-sm font-extrabold tabular-nums ${
                      remainingAfterRechargeBdt < 0 ? 'text-rose-700' : 'text-[#064E3B]'
                    }`}
                  >
                    {formatExactRechargeBdt(remainingAfterRechargeBdt)}
                  </span>
                </div>
              </div>

              {/* Operator Name & Recharge Type Below with Clear Separation */}
              <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 bg-slate-50/50">
                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-xs sm:text-sm font-semibold text-slate-500">
                    অপারেটরের নাম
                  </span>
                  <span className="text-sm font-bold text-slate-900">
                    {selectedOperator.nameBn}
                  </span>
                </div>

                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-xs sm:text-sm font-semibold text-slate-500">
                    রিচার্জের ধরন
                  </span>
                  <span className="text-sm font-bold text-slate-900">
                    {rechargeType === 'postpaid' ? 'পোস্টপেইড' : 'প্রিপেইড'}
                  </span>
                </div>
              </div>

              {(hasInsufficientWalletBalance || submitError) && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-semibold text-rose-800 space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>
                      {hasInsufficientWalletBalance
                        ? MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN
                        : submitError}
                    </span>
                  </div>
                  {(hasInsufficientWalletBalance ||
                    submitError === MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN) && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewOpen(false);
                        navigateToDeposit();
                      }}
                      className="w-full py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs transition-colors"
                    >
                      Deposit করে ব্যালেন্স যোগ করুন
                    </button>
                  )}
                </div>
              )}

              {/* Press-and-Hold Confirmation Button (~1.5 seconds) */}
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={submitting || hasInsufficientWalletBalance}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    startHoldAnimation();
                  }}
                  onPointerUp={cancelHoldAnimation}
                  onPointerLeave={cancelHoldAnimation}
                  onPointerCancel={cancelHoldAnimation}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                      e.preventDefault();
                      startHoldAnimation();
                    }
                  }}
                  onKeyUp={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      cancelHoldAnimation();
                    }
                  }}
                  aria-label="চেপে ধরুন — রিচার্জ অনুরোধ নিশ্চিত করতে ১.৫ সেকেন্ড চেপে ধরুন"
                  className="relative w-full min-h-[56px] rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-base overflow-hidden select-none touch-none shadow-sm disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-4 focus:ring-blue-200"
                >
                  {/* Visual Progress Fill */}
                  <span
                    aria-hidden="true"
                    style={{ width: `${holdProgress}%` }}
                    className="absolute inset-y-0 left-0 bg-emerald-500 transition-none pointer-events-none"
                  />
                  <span className="relative z-10 flex items-center justify-center gap-2">
                    {submitting ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" />
                        <span>অনুরোধ পাঠানো হচ্ছে...</span>
                      </>
                    ) : isHolding ? (
                      <span>নিশ্চিত হচ্ছে... ({Math.round(holdProgress)}%)</span>
                    ) : (
                      <span>চেপে ধরুন</span>
                    )}
                  </span>
                </button>
                <p className="text-[11px] text-center text-slate-500 font-medium">
                  রিচার্জ অনুরোধ জমা দিতে বাটনটি ১.৫ সেকেন্ড চেপে ধরে রাখুন
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* SUCCESS POPUP (Truthful Pending Acceptance — NO fake timers/5min)  */}
      {/* ================================================================== */}
      {successOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="recharge-success-modal-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 p-6 sm:p-7 text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-emerald-50 border border-emerald-200 text-[#064E3B] flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>

            <div className="space-y-1.5">
              <h2
                id="recharge-success-modal-title"
                className="text-lg sm:text-xl font-extrabold text-slate-900"
              >
                রিচার্জ অনুরোধ সফলভাবে জমা হয়েছে!
              </h2>
              <p className="text-sm text-slate-600">
                আপনার রিচার্জ অনুরোধটি গ্রহণ করা হয়েছে।
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs space-y-2 text-left">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">অর্ডার আইডি</span>
                <span className="font-mono font-bold text-slate-900">
                  {successOrder.orderId}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">মোবাইল নাম্বার</span>
                <span className="font-mono font-bold text-slate-900">
                  {successOrder.mobileNumber}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">রিচার্জের পরিমাণ</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatExactRechargeBdt(successOrder.amountBdt)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">বর্তমান অবস্থা</span>
                <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                  {(HISTORY_STATUS_META[successOrder.status] || HISTORY_STATUS_META.pending).labelBn}
                </span>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setSuccessOrder(null);
                  onNavigate('/');
                }}
                className="w-full min-h-[48px] rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Home className="w-4 h-4" />
                <span>হোম পেজে ফিরে যান</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSuccessOrder(null);
                  setActiveTab('history');
                }}
                className="w-full min-h-[44px] rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs sm:text-sm transition-colors"
              >
                রিচার্জ হিস্টরি দেখুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

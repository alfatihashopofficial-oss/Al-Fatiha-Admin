import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CreditCard,
  Edit3,
  Gift,
  Lock,
  MapPin,
  Minus,
  Phone,
  Plus,
  PlusCircle,
  ShieldCheck,
  Smartphone,
  StickyNote,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import {
  AuthSessionState,
  KnownRoutePath,
  PaymentGatewayConfig,
  ResellerWalletRecord,
  StgOrderMode,
  StgOrderRecord,
  StgPaymentOption,
  StgProductRecord,
  StgProjectId,
  StgSettingsRecord,
  UserDeliveryProfile,
  WithdrawalPaymentMethod,
  ZiniPayPublicConfig,
  ZiniPaySupportedMethod,
} from '../../types/commerce';
import { ALL_BANGLADESH_DISTRICTS } from '../../services/bangladeshLocations';
import { subscribeToResellerWallet } from '../../services/firebaseClient';
import { subscribeToPaymentGateways } from '../../services/orderSystemService';
import {
  fetchZiniPayPublicConfig,
  initiateZiniPayCheckout,
  submitWalletDepositRequestAtomically,
} from '../../services/adminService';
import {
  calculateStgCartSummary,
  calculateStgCheckoutBreakdown,
  DEFAULT_STG_SETTINGS,
  formatStgAmount,
  initiateStgOrderGatewayCheckout,
  payStgOrderWithWalletServer,
  resolveStgProductImages,
  STG_PROJECT_CONFIGS,
  StgCartEntry,
  subscribeToStgSettings,
  toStgBanglaDigits,
} from '../../services/stgService';
import { StgProductImage } from './StgProductImage';

export const STG_RETURN_PATH_STORAGE_KEY = 'alfatiha_stg_return_path';

export interface StgThreeStepCheckoutProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: StgProjectId;
  cartEntries: StgCartEntry[];
  catalogProducts: StgProductRecord[];
  authSession: AuthSessionState;
  userProfile?: UserDeliveryProfile | null;
  deliveryChargeBdt: number;
  onUpdateCartQuantity: (product: StgProductRecord, nextQty: number) => void;
  onRemoveCartItem: (productId: string) => void;
  onClearCart: () => void;
  onOrderConfirmed: (order: StgOrderRecord) => void;
  onNavigate: (path: KnownRoutePath) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', text: string) => void;
}

const ZINIPAY_CHANNEL_META: Record<
  ZiniPaySupportedMethod,
  { label: string; colorClass: string }
> = {
  bkash: { label: 'bKash', colorClass: 'border-pink-400 bg-pink-50 text-pink-800' },
  nagad: { label: 'Nagad', colorClass: 'border-orange-400 bg-orange-50 text-orange-800' },
  rocket: { label: 'Rocket', colorClass: 'border-purple-400 bg-purple-50 text-purple-800' },
  bangla_qr: { label: 'Bangla QR', colorClass: 'border-sky-400 bg-sky-50 text-sky-800' },
};

function resolveInitialDistrict(rawDistrict?: string | null): string {
  const clean = String(rawDistrict || '').trim();
  if (!clean) return 'Dhaka';
  const match = ALL_BANGLADESH_DISTRICTS.find(
    (d) =>
      d.nameEn.toLowerCase() === clean.toLowerCase() ||
      d.nameBn === clean
  );
  return match ? match.nameEn : 'Dhaka';
}

export const StgThreeStepCheckout: React.FC<StgThreeStepCheckoutProps> = ({
  isOpen,
  onClose,
  projectId,
  cartEntries,
  catalogProducts,
  authSession,
  userProfile,
  deliveryChargeBdt,
  onUpdateCartQuantity,
  onRemoveCartItem,
  onClearCart,
  onOrderConfirmed,
  onNavigate,
  onShowToast,
}) => {
  const projectConfig = STG_PROJECT_CONFIGS[projectId] || STG_PROJECT_CONFIGS.stg_regular;
  const allowsAdvance10 = projectId === 'stg_regular';

  // Step state: 1 = Cart/Order Info, 2 = Delivery Info, 3 = Preview & Payment
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [orderMode, setOrderMode] = useState<StgOrderMode>('for_customer');
  const [paymentOption, setPaymentOption] = useState<StgPaymentOption>('full_payment');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<
    'reseller_wallet' | 'zinipay' | null
  >('reseller_wallet');
  const [preferredZiniMethod, setPreferredZiniMethod] =
    useState<ZiniPaySupportedMethod>('bkash');

  // Step 2 Delivery Info Fields
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [alternatePhone, setAlternatePhone] = useState<string>('');
  const [district, setDistrict] = useState<string>(() =>
    resolveInitialDistrict(userProfile?.district || userProfile?.defaultDistrict)
  );
  const [deliveryAddress, setDeliveryAddress] = useState<string>('');
  const [orderNotes, setOrderNotes] = useState<string>('');

  // Live Wallet + Payment Gateways + ZiniPay Config + Project Control Settings
  const [wallet, setWallet] = useState<ResellerWalletRecord | null>(null);
  const [ziniConfig, setZiniConfig] = useState<ZiniPayPublicConfig | null>(null);
  const [paymentGateways, setPaymentGateways] = useState<PaymentGatewayConfig[]>([]);
  const [stgSettings, setStgSettings] = useState<StgSettingsRecord>(DEFAULT_STG_SETTINGS);

  // Errors & submission state
  const [stepError, setStepError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Separate Add Balance / Deposit Modal (outside Checkout Order Form)
  const [isAddBalanceOpen, setIsAddBalanceOpen] = useState<boolean>(false);
  const [depositMode, setDepositMode] = useState<'zinipay' | 'manual'>('zinipay');
  const [depositAmountText, setDepositAmountText] = useState<string>('500');
  const [depositZiniMethod, setDepositZiniMethod] =
    useState<ZiniPaySupportedMethod>('bkash');
  const [manualGatewayMethod, setManualGatewayMethod] =
    useState<WithdrawalPaymentMethod>('bkash');
  const [manualSenderMobile, setManualSenderMobile] = useState<string>('');
  const [manualTrxId, setManualTrxId] = useState<string>('');
  const [manualDepositNote, setManualDepositNote] = useState<string>('');
  const [depositError, setDepositError] = useState<string | null>(null);
  const [isSubmittingDeposit, setIsSubmittingDeposit] = useState<boolean>(false);

  // Reset to Step 1 and enforce strict full_payment on non-regular projects
  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setStepError(null);
    if (projectId !== 'stg_regular') {
      setPaymentOption('full_payment');
    }
  }, [isOpen, projectId]);

  // Enforce strict rule: stg_monthly_bazar & stg_wholesale cannot select advance_10
  useEffect(() => {
    if (!allowsAdvance10 && paymentOption !== 'full_payment') {
      setPaymentOption('full_payment');
    }
  }, [allowsAdvance10, paymentOption]);

  // Auto-fill delivery info when switching to "নিজের জন্য অর্ডার"
  useEffect(() => {
    if (orderMode === 'for_self') {
      const selfName =
        userProfile?.name ||
        userProfile?.displayName ||
        authSession.displayName ||
        '';
      const selfPhone =
        userProfile?.mobileNumber ||
        userProfile?.phone ||
        authSession.mobileNumber ||
        '';
      const selfDistrict = resolveInitialDistrict(
        userProfile?.district || userProfile?.defaultDistrict
      );
      const selfAddress =
        userProfile?.address || userProfile?.defaultAddress || '';

      if (selfName) setCustomerName(selfName);
      if (selfPhone) setCustomerPhone(selfPhone);
      if (selfDistrict) setDistrict(selfDistrict);
      if (selfAddress) setDeliveryAddress(selfAddress);
    }
  }, [orderMode, userProfile, authSession.displayName, authSession.mobileNumber]);

  // Subscribe to live Wallet balance, ZiniPay public config, and Payment Gateways when open
  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    fetchZiniPayPublicConfig()
      .then((cfg) => {
        if (cancelled) return;
        setZiniConfig(cfg);
        if (cfg.enabledMethods?.length > 0) {
          setPreferredZiniMethod(cfg.enabledMethods[0]);
          setDepositZiniMethod(cfg.enabledMethods[0]);
        }
      })
      .catch(() => {
        if (!cancelled) setZiniConfig(null);
      });

    const unsubGateways = subscribeToPaymentGateways((list) => {
      setPaymentGateways(list);
    });
    const unsubStgSettings = subscribeToStgSettings((cfg) => {
      setStgSettings(cfg);
    });

    let unsubWallet: (() => void) | undefined;
    if (authSession.isAuthenticated && authSession.uid) {
      unsubWallet = subscribeToResellerWallet(authSession.uid, (w) => {
        setWallet(w);
      });
    } else {
      setWallet(null);
    }

    return () => {
      cancelled = true;
      unsubGateways();
      unsubStgSettings();
      if (unsubWallet) unsubWallet();
    };
  }, [isOpen, authSession.isAuthenticated, authSession.uid]);

  const activeProjectControl = stgSettings.projectControls?.[projectId] || {
    enabled: true,
    maintenanceTitleBn: 'শীঘ্রই চালু হচ্ছে!',
    maintenanceMessageBn: 'এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে।',
  };
  const isProjectEnabled = activeProjectControl.enabled !== false;

  const cartSummary = useMemo(
    () => calculateStgCartSummary(cartEntries, catalogProducts, projectId),
    [cartEntries, catalogProducts, projectId]
  );

  const effectivePaymentOption: StgPaymentOption =
    allowsAdvance10 && paymentOption === 'advance_10' ? 'advance_10' : 'full_payment';

  const breakdown = useMemo(
    () =>
      calculateStgCheckoutBreakdown({
        projectId,
        productPayableAmountBdt: cartSummary.finalPayableAmountBdt,
        deliveryChargeBdt,
        paymentOption: effectivePaymentOption,
      }),
    [projectId, cartSummary.finalPayableAmountBdt, deliveryChargeBdt, effectivePaymentOption]
  );

  const availableWalletBalanceBdt = Number(wallet?.availableBalanceBdt || 0);
  const walletShortfallBdt = Math.max(
    0,
    Math.ceil(breakdown.payNowBdt - availableWalletBalanceBdt)
  );
  const isWalletSufficient =
    authSession.isAuthenticated && availableWalletBalanceBdt >= breakdown.payNowBdt;
  const isZiniEnabled = Boolean(ziniConfig?.enabled);
  const isZiniWalletDepositEnabled = Boolean(
    ziniConfig?.enabled && ziniConfig?.walletAutoSettlementAvailable
  );

  // If wallet becomes unselected or ZiniPay disabled, ensure sensible selection
  useEffect(() => {
    if (selectedPaymentMethod === 'zinipay' && !isZiniEnabled) {
      setSelectedPaymentMethod('reseller_wallet');
    }
  }, [isZiniEnabled, selectedPaymentMethod]);

  // Pre-fill add balance amount to at least the shortfall (or 500) when opening deposit modal
  const openAddBalanceModal = () => {
    const suggested =
      walletShortfallBdt > 0
        ? Math.max(50, walletShortfallBdt)
        : Math.max(100, Math.ceil(breakdown.payNowBdt));
    setDepositAmountText(String(suggested));
    setDepositError(null);
    setDepositMode(isZiniWalletDepositEnabled ? 'zinipay' : 'manual');
    setIsAddBalanceOpen(true);
  };

  if (!isOpen) return null;

  const productById = new Map<string, StgProductRecord>(
    catalogProducts.map((p) => [p.productId, p])
  );

  const activeManualGateways = paymentGateways.filter(
    (g) => g.enabled && (g.type === 'bkash' || g.type === 'nagad' || g.type === 'rocket' || g.id === 'bkash' || g.id === 'nagad' || g.id === 'rocket')
  );

  const selectedDistrictEntry = ALL_BANGLADESH_DISTRICTS.find(
    (d) => d.nameEn === district || d.nameBn === district
  );
  const selectedDistrictDisplay = selectedDistrictEntry
    ? `${selectedDistrictEntry.nameBn} (${selectedDistrictEntry.nameEn})`
    : district;

  // Step 1 -> Step 2 validation
  const handleGoToStep2 = () => {
    setStepError(null);
    if (!isProjectEnabled) {
      setStepError(
        `${projectConfig.nameBn} বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। অর্ডার গ্রহণ বন্ধ আছে।`
      );
      return;
    }
    if (cartSummary.items.length === 0) {
      setStepError('আপনার কার্টে কোনো পণ্য নেই। অনুগ্রহ করে পণ্য যোগ করুন।');
      return;
    }
    if (!cartSummary.meetsMinimumOrder) {
      setStepError(
        `${projectConfig.nameBn}-এ সর্বনিম্ন অর্ডার ৳${formatStgAmount(
          projectConfig.minimumOrderBdt
        )} হতে হবে। আরও ৳${formatStgAmount(cartSummary.shortfallAmountBdt)} মূল্যের পণ্য কার্টে যোগ করুন।`
      );
      return;
    }
    setStep(2);
  };

  // Step 2 -> Step 3 validation
  const handleGoToStep3 = () => {
    setStepError(null);
    if (!isProjectEnabled) {
      setStepError(
        `${projectConfig.nameBn} বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। অর্ডার গ্রহণ বন্ধ আছে।`
      );
      return;
    }
    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.replace(/[\s-]/g, '').trim();
    const cleanAlt = alternatePhone.replace(/[\s-]/g, '').trim();
    const cleanAddr = deliveryAddress.trim();

    if (cleanName.length < 2) {
      setStepError('অনুগ্রহ করে গ্রাহকের পূর্ণ নাম (কমপক্ষে ২ অক্ষর) লিখুন।');
      return;
    }
    if (!/^01[3-9]\d{8}$/.test(cleanPhone)) {
      setStepError('সঠিক ১১ ডিজিটের মোবাইল নম্বর (01XXXXXXXXX) প্রদান করুন।');
      return;
    }
    if (cleanAlt && !/^01[3-9]\d{8}$/.test(cleanAlt)) {
      setStepError('বিকল্প মোবাইল নম্বর দিলে তা সঠিক ১১ ডিজিটের (01XXXXXXXXX) হতে হবে।');
      return;
    }
    if (!district.trim()) {
      setStepError('অনুগ্রহ করে জেলা নির্বাচন করুন।');
      return;
    }
    if (cleanAddr.length < 5) {
      setStepError('অনুগ্রহ করে ডেলিভারির পূর্ণাঙ্গ ঠিকানা লিখুন।');
      return;
    }

    setStep(3);
  };

  // Final Order Confirmation Handler
  const handleConfirmOrder = async () => {
    if (isSubmitting) return;
    setStepError(null);

    if (!isProjectEnabled) {
      setStepError(
        `${projectConfig.nameBn} বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। অর্ডার সম্পন্ন করা সম্ভব নয়।`
      );
      return;
    }

    if (!authSession.isAuthenticated || !authSession.uid) {
      setStepError('অর্ডার পেমেন্ট সম্পন্ন করতে অনুগ্রহ করে প্রথমে লগইন করুন।');
      return;
    }

    if (!cartSummary.meetsMinimumOrder) {
      setStepError(
        `সর্বনিম্ন অর্ডার ৳${formatStgAmount(projectConfig.minimumOrderBdt)} পূরণ হয়নি।`
      );
      return;
    }

    if (!selectedPaymentMethod) {
      setStepError('অনুগ্রহ করে একটি পেমেন্ট মেথড নির্বাচন করুন।');
      return;
    }

    if (selectedPaymentMethod === 'reseller_wallet' && !isWalletSufficient) {
      setStepError(
        `আপনার অ্যাকাউন্ট ব্যালেন্স অপর্যাপ্ত (আরও ৳${formatStgAmount(
          walletShortfallBdt
        )} প্রয়োজন)। অনুগ্রহ করে "ব্যালেন্স যোগ করুন" ব্যবহার করুন অথবা ZiniPay নির্বাচন করুন।`
      );
      return;
    }

    const cleanPhone = customerPhone.replace(/[\s-]/g, '').trim();
    const cleanAltPhone = alternatePhone.replace(/[\s-]/g, '').trim();
    const resellerName =
      userProfile?.name ||
      userProfile?.displayName ||
      authSession.displayName ||
      customerName.trim();
    const resellerPhone =
      userProfile?.mobileNumber ||
      userProfile?.phone ||
      authSession.mobileNumber ||
      cleanPhone;
    const idempotencyKey = `STG-${projectId}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    const payload = {
      projectId,
      orderMode,
      paymentOption: effectivePaymentOption,
      customerName: customerName.trim(),
      customerPhone: cleanPhone,
      alternatePhone: cleanAltPhone || undefined,
      district: district.trim(),
      deliveryAddress: deliveryAddress.trim(),
      notes: orderNotes.trim() || undefined,
      resellerName,
      resellerPhone,
      cartEntries,
      idempotencyKey,
    };

    setIsSubmitting(true);
    try {
      if (selectedPaymentMethod === 'reseller_wallet') {
        const result = await payStgOrderWithWalletServer(payload);
        onShowToast?.('success', result.messageBn);
        onOrderConfirmed(result.order);
        onClose();
      } else {
        const gatewayInit = await initiateStgOrderGatewayCheckout({
          ...payload,
          preferredMethod: preferredZiniMethod,
        });
        if (typeof window !== 'undefined') {
          try {
            window.sessionStorage.setItem(
              STG_RETURN_PATH_STORAGE_KEY,
              projectConfig.routePath
            );
          } catch {
            // ignore
          }
          window.location.href = gatewayInit.paymentUrl;
        }
      }
    } catch (err) {
      setStepError(
        err instanceof Error
          ? err.message
          : 'পেমেন্ট ও অর্ডার সম্পন্ন করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Add Balance Modal Submission (Inside Separate Deposit Modal ONLY)
  const handleAddBalanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingDeposit) return;
    setDepositError(null);

    if (!authSession.isAuthenticated || !authSession.uid) {
      setDepositError('ব্যালেন্স যোগ করতে অনুগ্রহ করে প্রথমে লগইন করুন।');
      return;
    }

    const amountBdt = Math.round(Number(depositAmountText) || 0);
    if (!Number.isFinite(amountBdt) || amountBdt < 10 || amountBdt > 500000) {
      setDepositError('অনুগ্রহ করে সর্বনিম্ন ৳১০ থেকে সর্বোচ্চ ৳৫,০০,০০০ পরিমাণ লিখুন।');
      return;
    }

    setIsSubmittingDeposit(true);
    try {
      if (depositMode === 'zinipay' && isZiniWalletDepositEnabled) {
        if (typeof window !== 'undefined') {
          try {
            window.sessionStorage.setItem(
              STG_RETURN_PATH_STORAGE_KEY,
              projectConfig.routePath
            );
          } catch {
            // ignore
          }
        }
        const ziniRes = await initiateZiniPayCheckout({
          purpose: 'wallet_deposit',
          userId: authSession.uid,
          userName:
            userProfile?.name ||
            userProfile?.displayName ||
            authSession.displayName ||
            'Reseller',
          userEmail: authSession.email || 'reseller@alfatiha.com',
          depositAmountBdt: amountBdt,
          preferredMethod: depositZiniMethod,
        });
        if (typeof window !== 'undefined') {
          window.location.href = ziniRes.paymentUrl;
        }
        return;
      }

      // Manual deposit request via real /paymentGateways config + Admin verification
      const matchedGateway =
        activeManualGateways.find(
          (g) =>
            g.type === manualGatewayMethod || g.id === manualGatewayMethod
        ) || activeManualGateways[0];

      const receivingNum = matchedGateway?.merchantNumber || '';
      if (!receivingNum) {
        setDepositError(
          'বর্তমানে কোনো ম্যানুয়াল ডিপোজিট গেটওয়ে নম্বর সক্রিয় নেই। অনুগ্রহ করে ZiniPay ব্যবহার করুন।'
        );
        return;
      }

      await submitWalletDepositRequestAtomically({
        amountBdt,
        paymentMethod: manualGatewayMethod,
        receivingNumber: receivingNum,
        accountType: matchedGateway?.merchantType || 'personal',
        senderMobile: manualSenderMobile,
        transactionId: manualTrxId,
        note: manualDepositNote.trim() || `STG Checkout Add Balance (${projectConfig.nameBn})`,
        resellerName:
          userProfile?.name ||
          userProfile?.displayName ||
          authSession.displayName ||
          'Reseller',
        resellerEmail: authSession.email || '',
      });

      onShowToast?.(
        'success',
        `৳${formatStgAmount(amountBdt)} ব্যালেন্স ডিপোজিট রিকোয়েস্ট জমা হয়েছে। অ্যাডমিন যাচাইয়ের পর ব্যালেন্স যুক্ত হবে।`
      );
      setIsAddBalanceOpen(false);
      setManualSenderMobile('');
      setManualTrxId('');
      setManualDepositNote('');
    } catch (err) {
      setDepositError(
        err instanceof Error ? err.message : 'ব্যালেন্স যোগ করতে সমস্যা হয়েছে।'
      );
    } finally {
      setIsSubmittingDeposit(false);
    }
  };

  const stepHeaderTitle =
    step === 1
      ? 'চেক আউট'
      : step === 2
      ? 'গ্রাহকের ডেলিভারি তথ্য'
      : 'অর্ডার প্রিভিউ ও পেমেন্ট';

  const canConfirmStep3 =
    isProjectEnabled &&
    authSession.isAuthenticated &&
    cartSummary.meetsMinimumOrder &&
    Boolean(selectedPaymentMethod) &&
    (selectedPaymentMethod !== 'reseller_wallet' || isWalletSufficient);

  return (
    <div className="fixed inset-0 z-50 bg-[#f5f6f8] flex flex-col overflow-hidden">
      {/* 1. Orange-Red Sticky Top Header (Matching Reference Screenshots) */}
      <header className="bg-[#eb4d1a] text-white shrink-0 shadow-sm">
        <div className="max-w-2xl mx-auto px-3.5 sm:px-4 h-14 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setStepError(null);
              if (step > 1) {
                setStep((prev) => (prev === 3 ? 2 : 1));
              } else {
                onClose();
              }
            }}
            className="p-2 -ml-1 rounded-full hover:bg-white/15 text-white transition-colors cursor-pointer shrink-0"
            aria-label="পিছনে যান"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-center truncate">
            {stepHeaderTitle}
          </h2>

          <span className="px-3 py-1 rounded-full bg-white/20 text-white text-xs font-extrabold tracking-tight shrink-0 tabular-nums">
            ধাপ {toStgBanglaDigits(step)}/৩
          </span>
        </div>
      </header>

      {/* 2. Scrollable Body Container */}
      <div className="flex-1 overflow-y-auto pb-28">
        <div className="max-w-2xl mx-auto px-3.5 sm:px-4 pt-3.5 space-y-3.5">
          {/* 3-Step Progress Stepper Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_4px_rgba(15,23,42,0.05)] px-3 sm:px-5 py-3.5">
            <div className="flex items-start justify-between gap-1">
              {(
                [
                  { num: 1 as const, label: 'এড টু কার্ট' },
                  { num: 2 as const, label: 'ডেলিভারি ইনফরমেশন' },
                  { num: 3 as const, label: 'চেক আউট' },
                ] as const
              ).map((item, idx) => {
                const isCompleted = step > item.num;
                const isActive = step === item.num;

                return (
                  <React.Fragment key={item.num}>
                    <button
                      type="button"
                      disabled={item.num > step}
                      onClick={() => {
                        if (item.num < step) {
                          setStepError(null);
                          setStep(item.num);
                        }
                      }}
                      className={`flex flex-col items-center gap-1.5 min-w-0 flex-1 ${
                        item.num < step ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold transition-colors ${
                          isCompleted
                            ? 'bg-[#16a34a] text-white'
                            : isActive
                            ? 'bg-[#eb4d1a] text-white shadow-xs'
                            : 'bg-slate-200/90 text-slate-500'
                        }`}
                      >
                        {isCompleted ? (
                          <Check className="w-4 h-4 stroke-[3]" />
                        ) : (
                          toStgBanglaDigits(item.num)
                        )}
                      </div>
                      <span
                        className={`text-[11px] sm:text-xs text-center leading-tight ${
                          isCompleted
                            ? 'text-[#16a34a] font-extrabold'
                            : isActive
                            ? 'text-[#c45100] font-extrabold'
                            : 'text-slate-400 font-semibold'
                        }`}
                      >
                        {item.label}
                      </span>
                    </button>

                    {idx < 2 && (
                      <div className="flex-1 pt-4 px-1 max-w-[68px]">
                        <div
                          className={`h-[2px] w-full rounded-full ${
                            step > item.num ? 'bg-[#16a34a]' : 'bg-slate-200'
                          }`}
                        />
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* Project OFF Alert */}
          {!isProjectEnabled && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs sm:text-sm font-bold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <div>{activeProjectControl.maintenanceTitleBn || 'এই প্রজেক্টটি সাময়িকভাবে বন্ধ রয়েছে'}</div>
                <div className="text-xs font-medium text-amber-900 mt-0.5">
                  {activeProjectControl.maintenanceMessageBn}
                </div>
              </div>
            </div>
          )}

          {/* Inline Error Alert if any */}
          {stepError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-bold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{stepError}</span>
            </div>
          )}

          {/* ================================================================
              STEP 1 — ORDER INFORMATION
             ================================================================ */}
          {step === 1 && (
            <div className="space-y-3.5">
              {/* Segmented Toggle Pill: গ্রাহকের জন্য অর্ডার | নিজের জন্য অর্ডার */}
              <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 grid grid-cols-2 gap-1.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setOrderMode('for_customer')}
                  className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    orderMode === 'for_customer'
                      ? 'bg-[#eb4d1a] text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <User className="w-4 h-4" />
                  <span>গ্রাহকের জন্য অর্ডার</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrderMode('for_self')}
                  className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    orderMode === 'for_self'
                      ? 'bg-[#eb4d1a] text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <User className="w-4 h-4" />
                  <span>নিজের জন্য অর্ডার</span>
                </button>
              </div>

              {/* Minimum Order Progress / Requirement Banner */}
              <div
                className={`p-3.5 rounded-2xl border text-xs sm:text-sm ${
                  cartSummary.meetsMinimumOrder
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-300 text-amber-950'
                }`}
              >
                {cartSummary.meetsMinimumOrder ? (
                  <div className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      {projectConfig.nameBn}-এ সর্বনিম্ন অর্ডারের শর্ত (৳
                      {formatStgAmount(projectConfig.minimumOrderBdt)}) পূরণ হয়েছে!
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-start gap-2 font-bold">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        {projectConfig.nameBn}-এ সর্বনিম্ন অর্ডার ৳
                        {formatStgAmount(projectConfig.minimumOrderBdt)}। পরবর্তী ধাপে যেতে আরও ৳
                        {formatStgAmount(cartSummary.shortfallAmountBdt)} মূল্যের পণ্য কার্টে যুক্ত করুন।
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-amber-200 overflow-hidden">
                      <div
                        className="h-full bg-[#eb4d1a] transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (cartSummary.finalPayableAmountBdt /
                                projectConfig.minimumOrderBdt) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Ordered Products Header */}
              <div className="flex items-center justify-between pt-0.5">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  অর্ডারকৃত পণ্য
                </h3>
                <div className="flex items-center gap-3">
                  <span className="text-xs sm:text-sm font-bold text-slate-500">
                    {toStgBanglaDigits(cartSummary.items.length)} টি আইটেম
                  </span>
                  {cartSummary.items.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearCart}
                      className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      সব মুছুন
                    </button>
                  )}
                </div>
              </div>

              {/* Cart Item Cards */}
              {cartSummary.items.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
                  <p className="text-sm font-bold text-slate-700">
                    আপনার কার্টে বর্তমানে কোনো পণ্য নেই
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl bg-[#eb4d1a] text-white text-xs font-extrabold cursor-pointer"
                  >
                    পণ্য যোগ করতে ফিরে যান
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {cartSummary.items.map((item) => {
                    const liveProd = productById.get(item.productId);
                    const stockCount = liveProd?.stockQuantity ?? 0;
                    const itemDiscountRate = Number(item.unitDiscountRatePercent ?? 0);
                    const hasItemDiscount =
                      projectId !== 'stg_wholesale' &&
                      itemDiscountRate > 0 &&
                      item.unitDiscountAmountBdt > 0;

                    return (
                      <div
                        key={item.productId}
                        className="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-[0_1px_4px_rgba(15,23,42,0.04)] space-y-3"
                      >
                        <div className="flex items-start gap-3">
                          {/* Thumbnail */}
                          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shrink-0 relative">
                            <StgProductImage
                              src={item.imageUrl}
                              fallbackSrcs={liveProd ? resolveStgProductImages(liveProd) : []}
                              alt={item.productName}
                              containerClassName="w-full h-full"
                              className="w-full h-full object-cover"
                              compactFallback
                            />
                            {item.weightOrQuantity && (
                              <span className="absolute bottom-0 inset-x-0 z-10 bg-[#0d3b9e] text-white text-[9px] font-bold text-center py-0.5 truncate px-1">
                                {item.weightOrQuantity}
                              </span>
                            )}
                          </div>

                          {/* Center Info */}
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <h4 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                              {item.productName}
                            </h4>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {hasItemDiscount && (
                                <span className="text-xs font-bold text-slate-400 line-through tabular-nums">
                                  ৳{formatStgAmount(item.unitMainPriceBdt)}
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded-lg bg-[#fff5ec] text-[#c45100] text-xs sm:text-sm font-extrabold tabular-nums">
                                ৳{formatStgAmount(item.unitFinalPayablePriceBdt)}
                              </span>
                              {projectId === 'stg_wholesale' ? (
                                <span className="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-extrabold">
                                  হোলসেল রেট • +৫% অতিরিক্ত পণ্য
                                </span>
                              ) : hasItemDiscount ? (
                                <span className="px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-extrabold tabular-nums">
                                  সাশ্রয় {toStgBanglaDigits(itemDiscountRate)}%
                                </span>
                              ) : null}
                            </div>

                            <div>
                              <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-bold tabular-nums">
                                স্টক: {stockCount}
                              </span>
                            </div>
                          </div>

                          {/* Delete Icon */}
                          <button
                            type="button"
                            onClick={() => onRemoveCartItem(item.productId)}
                            className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 transition-colors cursor-pointer shrink-0"
                            aria-label="পণ্য সরান"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Bottom Stepper & Line Total */}
                        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-600">পরিমাণ:</span>
                            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white overflow-hidden">
                              <button
                                type="button"
                                disabled={!liveProd}
                                onClick={() =>
                                  liveProd &&
                                  onUpdateCartQuantity(liveProd, item.quantity - 1)
                                }
                                className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-10 text-center text-xs sm:text-sm font-extrabold text-slate-900 tabular-nums">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={!liveProd}
                                onClick={() =>
                                  liveProd &&
                                  onUpdateCartQuantity(liveProd, item.quantity + 1)
                                }
                                className="w-8 h-8 flex items-center justify-center text-slate-800 hover:bg-slate-50 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="text-right">
                            <div className="text-[11px] text-slate-500 font-semibold">
                              মোট মূল্য
                            </div>
                            {hasItemDiscount && (
                              <div className="text-[11px] text-slate-400 line-through tabular-nums">
                                ৳{formatStgAmount(item.lineMainPriceTotalBdt)}
                              </div>
                            )}
                            <div className="text-sm sm:text-base font-extrabold text-slate-950 tabular-nums">
                              ৳{formatStgAmount(item.lineFinalPayableTotalBdt)}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Order Summary Card (Matching Reference Screenshot 123603) */}
              {cartSummary.items.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-[0_1px_4px_rgba(15,23,42,0.04)] space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-950">
                      অর্ডার সামারি
                    </h3>
                    {projectId === 'stg_wholesale' ? (
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#fff5ec] border border-orange-200 text-[#c45100] text-[11px] font-extrabold">
                        +৫% অতিরিক্ত পণ্য (নগদ নয়)
                      </span>
                    ) : cartSummary.discountAmountBdt > 0 ? (
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#fff5ec] border border-orange-200 text-[#c45100] text-[11px] font-extrabold tabular-nums">
                        গ্রাহকের সাশ্রয় {toStgBanglaDigits(cartSummary.discountRatePercent)}%
                      </span>
                    ) : null}
                  </div>

                  <div className="space-y-2 text-xs sm:text-sm pt-1">
                    <div className="flex justify-between text-slate-600">
                      <span>
                        {projectId === 'stg_wholesale'
                          ? 'হোলসেল রেট মোট মূল্য'
                          : 'প্রোডাক্ট মোট মূল্য (Main Price)'}
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        ৳{formatStgAmount(cartSummary.totalMainPriceBdt)}
                      </span>
                    </div>

                    {projectId === 'stg_wholesale' ? (
                      <>
                        <div className="flex justify-between text-amber-800 font-bold">
                          <span className="inline-flex items-center gap-1">
                            <Gift className="w-3.5 h-3.5" />
                            <span>৫% অতিরিক্ত পণ্য কমিশন (অর্ডার সম্পন্ন হলে)</span>
                          </span>
                          <span className="tabular-nums">
                            +৳{formatStgAmount(cartSummary.wholesaleBonusProductValueBdt)}
                          </span>
                        </div>
                        <div className="flex justify-between text-emerald-700 font-extrabold">
                          <span>কোম্পানি মোট পণ্য সরবরাহ করবে</span>
                          <span className="tabular-nums">
                            ৳{formatStgAmount(cartSummary.totalReceivableProductValueBdt)} মূল্যের পণ্য
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 bg-amber-50/70 border border-amber-200/80 rounded-lg px-2.5 py-1.5">
                          * এই ৫% সুবিধা কোনো নগদ টাকা নয়—অর্ডার সম্পন্ন হলে অতিরিক্ত পণ্যের মূল্য হিসেবে সরবরাহ করা হবে।
                        </p>
                      </>
                    ) : cartSummary.discountAmountBdt > 0 ? (
                      <div className="flex justify-between text-[#c45100] font-bold">
                        <span>গ্রাহকের সাশ্রয় ({toStgBanglaDigits(cartSummary.discountRatePercent)}%)</span>
                        <span className="tabular-nums">
                          −৳{formatStgAmount(cartSummary.discountAmountBdt)}
                        </span>
                      </div>
                    ) : null}

                    <div className="flex justify-between text-slate-700 font-semibold">
                      <span>
                        {projectId === 'stg_wholesale'
                          ? 'প্রদেয় হোলসেল সাবটোটাল'
                          : cartSummary.discountAmountBdt > 0
                            ? 'সাশ্রয়ী প্রোডাক্ট মূল্য'
                            : 'প্রদেয় প্রোডাক্ট মূল্য'}
                      </span>
                      <span className="font-extrabold text-slate-900 tabular-nums">
                        ৳{formatStgAmount(cartSummary.finalPayableAmountBdt)}
                      </span>
                    </div>

                    <div className="flex justify-between text-slate-700">
                      <span>ডেলিভারি চার্জ</span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        ৳{formatStgAmount(deliveryChargeBdt)}
                      </span>
                    </div>

                    <div className="pt-2.5 border-t border-slate-200 flex items-center justify-between">
                      <div>
                        <div className="text-sm sm:text-base font-extrabold text-slate-950">
                          সর্বমোট প্রদেয়
                        </div>
                        <div className="text-[11px] text-slate-500">ডেলিভারি চার্জ সহ</div>
                      </div>
                      <span className="text-lg sm:text-xl font-extrabold text-[#eb4d1a] tabular-nums">
                        ৳{formatStgAmount(breakdown.totalOrderAmountBdt)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              STEP 2 — DELIVERY INFORMATION
             ================================================================ */}
          {step === 2 && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-[0_1px_4px_rgba(15,23,42,0.04)] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base sm:text-lg font-extrabold text-slate-950">
                  গ্রাহকের ডেলিভারি তথ্য দিন
                </h3>
                {orderMode === 'for_self' && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-orange-50 text-[#c45100] border border-orange-200 text-[11px] font-extrabold">
                    নিজের তথ্য অটো-ফিল্ড
                  </span>
                )}
              </div>

              <div className="space-y-3.5 text-xs sm:text-sm">
                {/* Customer Full Name */}
                <div className="space-y-1.5">
                  <label className="block font-bold text-slate-800">
                    গ্রাহকের পূর্ণ নাম <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#eb4d1a] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="পূর্ণ নাম লিখুন"
                      className="w-full pl-10 pr-3.5 py-3 rounded-xl bg-[#f4f5f7] border border-slate-200/80 text-slate-900 placeholder:text-slate-400 font-semibold focus:outline-none focus:border-[#eb4d1a] focus:bg-white transition-colors"
                    />
                  </div>
                </div>

                {/* Primary Mobile */}
                <div className="space-y-1.5">
                  <label className="block font-bold text-slate-800">
                    মোবাইল নম্বর (১১ সংখ্যা) <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-[#eb4d1a] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full pl-10 pr-3.5 py-3 rounded-xl bg-[#f4f5f7] border border-slate-200/80 text-slate-900 placeholder:text-slate-400 font-semibold tabular-nums focus:outline-none focus:border-[#eb4d1a] focus:bg-white transition-colors"
                    />
                  </div>
                </div>

                {/* Alternate Mobile */}
                <div className="space-y-1.5">
                  <label className="block font-bold text-slate-800">
                    বিকল্প মোবাইল নম্বর (১১ সংখ্যা) <span className="text-slate-400 font-normal">(ঐচ্ছিক)</span>
                  </label>
                  <div className="relative">
                    <Smartphone className="w-4 h-4 text-[#eb4d1a] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      value={alternatePhone}
                      onChange={(e) => setAlternatePhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full pl-10 pr-3.5 py-3 rounded-xl bg-[#f4f5f7] border border-slate-200/80 text-slate-900 placeholder:text-slate-400 font-semibold tabular-nums focus:outline-none focus:border-[#eb4d1a] focus:bg-white transition-colors"
                    />
                  </div>
                </div>

                {/* District Dropdown (All 64 Official Bangladesh Districts) */}
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 font-bold text-slate-800">
                    <MapPin className="w-4 h-4 text-[#eb4d1a]" />
                    <span>
                      জেলা নির্বাচন করুন <span className="text-rose-600">*</span>
                    </span>
                  </label>
                  <select
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    className="w-full px-3.5 py-3 rounded-xl bg-[#f4f5f7] border border-slate-200/80 text-slate-900 font-semibold focus:outline-none focus:border-[#eb4d1a] focus:bg-white transition-colors cursor-pointer"
                  >
                    <option value="">জেলা নির্বাচন করুন</option>
                    {ALL_BANGLADESH_DISTRICTS.map((d) => (
                      <option key={d.nameEn} value={d.nameEn}>
                        {d.nameBn} ({d.nameEn})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Full Address */}
                <div className="space-y-1.5">
                  <label className="block font-bold text-slate-800">
                    পূর্ণাঙ্গ ঠিকানা দিন <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    rows={3}
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="বাসা/দোকান নং, রোড নং, গ্রাম/এলাকা, থানা..."
                    className="w-full px-3.5 py-3 rounded-xl bg-[#f4f5f7] border border-slate-200/80 text-slate-900 placeholder:text-slate-400 font-semibold focus:outline-none focus:border-[#eb4d1a] focus:bg-white transition-colors"
                  />
                </div>

                {/* Optional Order Note */}
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 font-bold text-slate-800">
                    <StickyNote className="w-4 h-4 text-[#eb4d1a]" />
                    <span>বিশেষ নির্দেশনা (ঐচ্ছিক)</span>
                  </label>
                  <input
                    type="text"
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="কুরিয়ার বা ডেলিভারি সংক্রান্ত কোনো নির্দেশনা থাকলে লিখুন"
                    className="w-full px-3.5 py-3 rounded-xl bg-[#f4f5f7] border border-slate-200/80 text-slate-900 placeholder:text-slate-400 font-semibold focus:outline-none focus:border-[#eb4d1a] focus:bg-white transition-colors"
                  />
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              STEP 3 — ORDER PREVIEW & PAYMENT SELECTION
             ================================================================ */}
          {step === 3 && (
            <div className="space-y-3.5">
              {/* 3A. Delivery Info Preview Card + Edit Button */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-[0_1px_4px_rgba(15,23,42,0.04)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-orange-50 text-[#eb4d1a] flex items-center justify-center shrink-0">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-extrabold text-slate-950">
                        ডেলিভারি তথ্য
                      </h3>
                      <p className="text-[11px] text-slate-500 font-semibold">
                        {orderMode === 'for_self' ? 'নিজের জন্য অর্ডার' : 'গ্রাহকের জন্য অর্ডার'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1 text-xs font-extrabold text-[#eb4d1a] hover:underline cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>এডিট করুন</span>
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-100 text-xs sm:text-sm space-y-1 text-slate-700">
                  <p className="font-extrabold text-slate-950">{customerName}</p>
                  <p className="font-semibold tabular-nums">
                    মোবাইল: {customerPhone}
                    {alternatePhone ? ` • বিকল্প: ${alternatePhone}` : ''}
                  </p>
                  <p className="text-slate-600">
                    {deliveryAddress}, {selectedDistrictDisplay}
                  </p>
                  {orderNotes && (
                    <p className="text-slate-500 text-xs pt-0.5">নোট: {orderNotes}</p>
                  )}
                </div>
              </div>

              {/* 3B. Price & Payment Breakdown Card (Matching Screenshot 123744) */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-[0_1px_4px_rgba(15,23,42,0.04)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-950">
                    মূল্য ও পেমেন্ট বিবরণ
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold">
                    {projectConfig.nameBn}
                  </span>
                </div>

                {/* Payment Option Switcher OR Locked Full Payment Banner */}
                {allowsAdvance10 ? (
                  <div className="bg-[#f3f4f6] p-1 rounded-xl grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setPaymentOption('full_payment')}
                      className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
                        effectivePaymentOption === 'full_payment'
                          ? 'bg-white text-[#eb4d1a] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      ফুল পেমেন্ট
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentOption('advance_10')}
                      className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
                        effectivePaymentOption === 'advance_10'
                          ? 'bg-white text-[#eb4d1a] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      অ্যাডভান্স 10%
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs font-extrabold text-amber-950">
                    <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>
                      ফুল পেমেন্ট বাধ্যতামূলক ({projectConfig.nameBn}-এ সম্পূর্ণ মূল্য + ডেলিভারি চার্জ পরিশোধ করে অর্ডার করতে হবে)
                    </span>
                  </div>
                )}

                {/* Line-by-line Payable Breakdown */}
                <div className="space-y-2 text-xs sm:text-sm pt-1">
                  <div className="flex justify-between text-slate-700">
                    <span>
                      {projectId === 'stg_wholesale'
                        ? `হোলসেল রেট সাবটোটাল (${toStgBanglaDigits(cartSummary.totalQuantity)} পিস):`
                        : `প্রোডাক্ট মূল্য (${toStgBanglaDigits(cartSummary.totalQuantity)} পিস):`}
                    </span>
                    <span className="font-extrabold text-slate-900 tabular-nums">
                      ৳{formatStgAmount(breakdown.productPayableAmountBdt)}
                    </span>
                  </div>

                  {projectId === 'stg_wholesale' && (
                    <div className="flex justify-between text-amber-800 font-bold">
                      <span>+৫% অতিরিক্ত পণ্য কমিশন (অর্ডার সম্পন্ন হলে প্রাপ্য — নগদ নয়):</span>
                      <span className="tabular-nums">
                        +৳{formatStgAmount(cartSummary.wholesaleBonusProductValueBdt)}
                      </span>
                    </div>
                  )}

                  <div className="flex justify-between text-slate-700">
                    <span>ডেলিভারি চার্জ:</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      ৳{formatStgAmount(breakdown.deliveryChargeBdt)}
                    </span>
                  </div>

                  <div className="flex justify-between text-slate-900 font-extrabold pt-2 border-t border-slate-100">
                    <span>সর্বমোট অর্ডার মূল্য:</span>
                    <span className="tabular-nums">
                      ৳{formatStgAmount(breakdown.totalOrderAmountBdt)}
                    </span>
                  </div>

                  {effectivePaymentOption === 'advance_10' && (
                    <div className="flex justify-between text-[#c45100] font-bold">
                      <span>অ্যাডভান্স 10% (শুধুমাত্র প্রোডাক্ট মূল্যের ওপর):</span>
                      <span className="tabular-nums">
                        ৳{formatStgAmount(breakdown.advancePaidBdt)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Blue Highlight Box (Matching Screenshot 123744) */}
                <div className="p-3.5 rounded-xl bg-[#f0f7ff] border border-[#bfe0ff] space-y-1">
                  <div className="flex items-center justify-between text-xs sm:text-sm font-extrabold text-[#0b4a8f]">
                    <span>এখন পরিশোধ করতে হবে:</span>
                    <span className="text-base sm:text-lg text-[#0a58ca] tabular-nums">
                      ৳{formatStgAmount(breakdown.payNowBdt)}
                    </span>
                  </div>
                  {effectivePaymentOption === 'advance_10' ? (
                    <p className="text-[11px] sm:text-xs font-semibold text-[#1e5da8]">
                      বাকি পণ্যমূল্য ৳{formatStgAmount(breakdown.remainingProductBdt)} + ডেলিভারি চার্জ ৳
                      {formatStgAmount(breakdown.deliveryChargeBdt)} = মোট{' '}
                      <strong className="font-extrabold">
                        ৳{formatStgAmount(breakdown.remainingCollectionBdt)}
                      </strong>{' '}
                      কুরিয়ারে পার্সেল নেওয়ার সময় পরিশোধ করতে হবে।
                    </p>
                  ) : (
                    <p className="text-[11px] sm:text-xs font-semibold text-[#1e5da8]">
                      ডেলিভারির সময় অতিরিক্ত কোনো টাকা লাগবে না।
                    </p>
                  )}
                </div>
              </div>

              {/* 3C. Payment Method Selection Card (Matching Screenshots 123757 & 123830) */}
              <div className="bg-white rounded-2xl border-2 border-[#f4a282] p-4 shadow-[0_1px_4px_rgba(15,23,42,0.04)] space-y-3.5">
                <div className="w-full py-2.5 px-4 rounded-xl bg-[#eb4d1a] text-white font-extrabold text-sm sm:text-base text-center shadow-2xs">
                  পেমেন্ট মেথড নির্বাচন করুন
                </div>

                {!authSession.isAuthenticated ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-center space-y-2.5">
                    <p className="text-xs sm:text-sm font-bold text-amber-950">
                      অ্যাকাউন্ট ব্যালেন্স বা অনলাইন গেটওয়ে দিয়ে পেমেন্ট সম্পন্ন করতে অনুগ্রহ করে লগইন করুন।
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate('/login');
                      }}
                      className="px-4 py-2 rounded-xl bg-[#eb4d1a] text-white text-xs sm:text-sm font-extrabold cursor-pointer"
                    >
                      লগইন পেজে যান
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Method 1: অ্যাকাউন্ট ব্যালেন্স (Real Reseller Wallet) */}
                      <button
                        type="button"
                        onClick={() => setSelectedPaymentMethod('reseller_wallet')}
                        className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                          selectedPaymentMethod === 'reseller_wallet'
                            ? 'border-[#eb4d1a] bg-[#fff7f3] shadow-xs'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                                selectedPaymentMethod === 'reseller_wallet'
                                  ? 'bg-[#eb4d1a] text-white'
                                  : 'bg-orange-50 text-[#eb4d1a]'
                              }`}
                            >
                              <Wallet className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="text-xs sm:text-sm font-extrabold text-slate-900">
                                অ্যাকাউন্ট ব্যালেন্স
                              </div>
                              <div className="text-[11px] font-bold text-slate-500 tabular-nums">
                                ব্যালেন্স: ৳{formatStgAmount(availableWalletBalanceBdt)}
                              </div>
                            </div>
                          </div>
                          {selectedPaymentMethod === 'reseller_wallet' && (
                            <CheckCircle2 className="w-4 h-4 text-[#eb4d1a] shrink-0" />
                          )}
                        </div>

                        {isWalletSufficient ? (
                          <div className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">
                            পর্যাপ্ত ব্যালেন্স রয়েছে (অর্ডার নিশ্চিত করতে ক্লিক করুন)
                          </div>
                        ) : (
                          <div className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                            ব্যালেন্স কম — আরও ৳{formatStgAmount(walletShortfallBdt)} প্রয়োজন
                          </div>
                        )}
                      </button>

                      {/* Method 2: অনলাইন গেটওয়ে (ZiniPay) — Shown ONLY if enabled */}
                      {isZiniEnabled && (
                        <button
                          type="button"
                          onClick={() => setSelectedPaymentMethod('zinipay')}
                          className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                            selectedPaymentMethod === 'zinipay'
                              ? 'border-[#eb4d1a] bg-[#fff7f3] shadow-xs'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <div
                                className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                                  selectedPaymentMethod === 'zinipay'
                                    ? 'bg-[#eb4d1a] text-white'
                                    : 'bg-sky-50 text-sky-700'
                                }`}
                              >
                                <CreditCard className="w-4 h-4" />
                              </div>
                              <div>
                                <div className="text-xs sm:text-sm font-extrabold text-slate-900">
                                  ZiniPay অনলাইন পেমেন্ট
                                </div>
                                <div className="text-[11px] font-bold text-slate-500">
                                  তাৎক্ষণিক গেটওয়ে ভেরিফিকেশন
                                </div>
                              </div>
                            </div>
                            {selectedPaymentMethod === 'zinipay' && (
                              <CheckCircle2 className="w-4 h-4 text-[#eb4d1a] shrink-0" />
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            {(ziniConfig?.enabledMethods || ['bkash', 'nagad']).map((m) => (
                              <span
                                key={m}
                                className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold"
                              >
                                {ZINIPAY_CHANNEL_META[m]?.label || m}
                              </span>
                            ))}
                          </div>
                        </button>
                      )}
                    </div>

                    {/* ZiniPay Channel Selector Chips when ZiniPay is selected */}
                    {selectedPaymentMethod === 'zinipay' && isZiniEnabled && ziniConfig && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <p className="text-xs font-extrabold text-slate-700">
                          পেমেন্ট চ্যানেল বাছাই করুন:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {ziniConfig.enabledMethods.map((methodKey) => {
                            const meta = ZINIPAY_CHANNEL_META[methodKey];
                            const isPicked = preferredZiniMethod === methodKey;
                            return (
                              <button
                                key={methodKey}
                                type="button"
                                onClick={() => setPreferredZiniMethod(methodKey)}
                                className={`px-3 py-1.5 rounded-lg border text-xs font-extrabold cursor-pointer transition-all ${
                                  isPicked
                                    ? `${meta?.colorClass || 'border-orange-500 bg-orange-50 text-orange-800'} ring-1 ring-offset-1 ring-[#eb4d1a]`
                                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                {meta?.label || methodKey}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Action Tile: ব্যালেন্স যোগ করুন (Opens Separate Deposit Modal) */}
                    <button
                      type="button"
                      onClick={openAddBalanceModal}
                      className="w-full py-2.5 px-4 rounded-xl border border-dashed border-[#eb4d1a] bg-orange-50/70 hover:bg-orange-100/70 text-[#c45100] font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <PlusCircle className="w-4 h-4" />
                      <span>ব্যালেন্স যোগ করুন (Add Balance)</span>
                    </button>
                  </div>
                )}

                {/* Green Security Footer Note */}
                <div className="pt-1 flex items-center justify-center gap-1.5 text-xs font-bold text-[#16a34a]">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>১০০% নিরাপদ ও সুরক্ষিত পেমেন্ট ব্যবস্থা</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. Sticky Bottom Action Bar (Matching Reference Screenshots) */}
      <footer className="bg-white border-t border-slate-200 px-3.5 sm:px-4 py-3 shrink-0 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
        <div className="max-w-2xl mx-auto">
          {step === 1 && (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs font-bold text-slate-500">
                  মোট মূল্য ({toStgBanglaDigits(cartSummary.totalQuantity)} পিস):
                </div>
                <div className="text-base sm:text-lg font-extrabold text-[#eb4d1a] tabular-nums">
                  ৳{formatStgAmount(breakdown.totalOrderAmountBdt)}
                </div>
              </div>

              <button
                type="button"
                disabled={
                  !isProjectEnabled ||
                  !cartSummary.meetsMinimumOrder ||
                  cartSummary.items.length === 0
                }
                onClick={handleGoToStep2}
                className="inline-flex items-center justify-center gap-1.5 px-4 sm:px-6 py-3 rounded-xl bg-[#eb4d1a] hover:bg-[#d84315] disabled:bg-slate-300 disabled:text-slate-500 text-white font-extrabold text-xs sm:text-sm shadow-sm cursor-pointer transition-colors"
              >
                <span>পরবর্তী ধাপ (গ্রাহকের তথ্য)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-12 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setStepError(null);
                  setStep(1);
                }}
                className="col-span-4 py-3 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>পেছনে</span>
              </button>
              <button
                type="button"
                onClick={handleGoToStep3}
                className="col-span-8 py-3 px-4 rounded-xl bg-[#eb4d1a] hover:bg-[#d84315] text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
              >
                <span>পরবর্তী ধাপ (পেমেন্ট)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="grid grid-cols-12 gap-2.5">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setStepError(null);
                  setStep(2);
                }}
                className="col-span-4 py-3 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>পেছনে</span>
              </button>
              <button
                type="button"
                disabled={!canConfirmStep3 || isSubmitting}
                onClick={handleConfirmOrder}
                className={`col-span-8 py-3 px-4 rounded-xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-sm transition-colors ${
                  canConfirmStep3 && !isSubmitting
                    ? 'bg-[#16a34a] hover:bg-[#15803d] text-white cursor-pointer'
                    : 'bg-slate-300 text-slate-500 cursor-not-allowed'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? 'প্রক্রিয়া চলছে...'
                    : selectedPaymentMethod === 'zinipay'
                    ? `ZiniPay দিয়ে পেমেন্ট করুন (৳${formatStgAmount(breakdown.payNowBdt)})`
                    : `অর্ডার নিশ্চিত করুন (৳${formatStgAmount(breakdown.payNowBdt)})`}
                </span>
              </button>
            </div>
          )}
        </div>
      </footer>

      {/* ====================================================================
          SEPARATE ADD BALANCE / DEPOSIT MODAL (Outside Checkout Order Form)
         ==================================================================== */}
      {isAddBalanceOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-900/65 flex items-center justify-center p-3.5 sm:p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
            <div className="px-4 sm:px-5 py-3.5 bg-[#eb4d1a] text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold">ব্যালেন্স যোগ করুন (Add Balance)</h3>
                <p className="text-[11px] text-orange-100">
                  বর্তমান ব্যালেন্স: ৳{formatStgAmount(availableWalletBalanceBdt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddBalanceOpen(false)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleAddBalanceSubmit}
              className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 text-xs sm:text-sm"
            >
              {/* Mode Tabs: Instant ZiniPay vs Manual Deposit Request */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100">
                {isZiniWalletDepositEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setDepositError(null);
                      setDepositMode('zinipay');
                    }}
                    className={`py-2 px-3 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                      depositMode === 'zinipay'
                        ? 'bg-white text-[#eb4d1a] shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    তাৎক্ষণিক (ZiniPay)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDepositError(null);
                    setDepositMode('manual');
                  }}
                  className={`${
                    isZiniWalletDepositEnabled ? '' : 'col-span-2'
                  } py-2 px-3 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                    depositMode === 'manual'
                      ? 'bg-white text-[#eb4d1a] shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  ম্যানুয়াল ডিপোজিট রিকোয়েস্ট
                </button>
              </div>

              {depositError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
                  {depositError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-800">
                  ডিপোজিটের পরিমাণ (৳) *
                </label>
                <input
                  type="number"
                  min={10}
                  max={500000}
                  required
                  value={depositAmountText}
                  onChange={(e) => setDepositAmountText(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-extrabold text-slate-900 tabular-nums"
                />
                {walletShortfallBdt > 0 && (
                  <p className="text-[11px] font-bold text-[#c45100]">
                    এই অর্ডারটির জন্য কমপক্ষে ৳{formatStgAmount(walletShortfallBdt)} যোগ করা প্রয়োজন।
                  </p>
                )}
              </div>

              {depositMode === 'zinipay' && isZiniWalletDepositEnabled ? (
                <div className="space-y-2">
                  <label className="block font-bold text-slate-800">
                    গেটওয়ে মাধ্যম নির্বাচন করুন:
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(ziniConfig?.enabledMethods || ['bkash', 'nagad']).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDepositZiniMethod(m)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-extrabold cursor-pointer ${
                          depositZiniMethod === m
                            ? 'border-[#eb4d1a] bg-orange-50 text-[#c45100]'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {ZINIPAY_CHANNEL_META[m]?.label || m}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-800">
                      ডিপোজিট মাধ্যম নির্বাচন করুন:
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['bkash', 'nagad', 'rocket'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setManualGatewayMethod(m)}
                          className={`py-2 rounded-xl border text-xs font-extrabold cursor-pointer uppercase ${
                            manualGatewayMethod === m
                              ? 'border-[#eb4d1a] bg-orange-50 text-[#c45100]'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(() => {
                    const matched =
                      activeManualGateways.find(
                        (g) => g.type === manualGatewayMethod || g.id === manualGatewayMethod
                      ) || activeManualGateways[0];
                    return matched?.merchantNumber ? (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                        <div className="text-[11px] font-bold text-slate-500">
                          কোম্পানির {matched.name} ({matched.merchantType || 'personal'}) নম্বর:
                        </div>
                        <div className="text-sm font-mono font-extrabold text-slate-950 select-all">
                          {matched.merchantNumber}
                        </div>
                        {matched.instructionsBn && (
                          <p className="text-[11px] text-slate-600">{matched.instructionsBn}</p>
                        )}
                      </div>
                    ) : null;
                  })()}

                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-800">
                      প্রেরকের মোবাইল নম্বর (01XXXXXXXXX) *
                    </label>
                    <input
                      type="tel"
                      required
                      value={manualSenderMobile}
                      onChange={(e) => setManualSenderMobile(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-semibold tabular-nums"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-800">
                      ট্রানজেকশন আইডি (Transaction ID) *
                    </label>
                    <input
                      type="text"
                      required
                      value={manualTrxId}
                      onChange={(e) => setManualTrxId(e.target.value)}
                      placeholder="যেমন: BGH8K2L9M1"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono uppercase"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-800">নোট (ঐচ্ছিক)</label>
                    <input
                      type="text"
                      value={manualDepositNote}
                      onChange={(e) => setManualDepositNote(e.target.value)}
                      placeholder="অতিরিক্ত তথ্য"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300"
                    />
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddBalanceOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDeposit}
                  className="px-5 py-2.5 rounded-xl bg-[#16a34a] hover:bg-[#15803d] disabled:opacity-50 text-white font-extrabold cursor-pointer"
                >
                  {isSubmittingDeposit
                    ? 'প্রক্রিয়া চলছে...'
                    : depositMode === 'zinipay'
                    ? 'ZiniPay দিয়ে যোগ করুন'
                    : 'ডিপোজিট রিকোয়েস্ট পাঠান'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

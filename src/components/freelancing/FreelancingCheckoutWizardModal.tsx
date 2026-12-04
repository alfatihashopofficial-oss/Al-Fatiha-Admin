import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  AuthSessionState,
  FreelancingItem,
  FreelancingOrderPaymentMethod,
  FreelancingOrderRecord,
  KnownRoutePath,
  PaymentGatewayConfig,
  ResellerWalletRecord,
  UserDeliveryProfile,
} from '../../types/commerce';
import {
  createFreelancingIdempotencyKey,
  getEffectiveFreelancingItemPrices,
  submitFreelancingOrder,
} from '../../services/freelancingService';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface FreelancingCheckoutWizardModalProps {
  item: FreelancingItem;
  initialPackageId?: string;
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  resellerWallet: ResellerWalletRecord | null;
  activeGateways: PaymentGatewayConfig[];
  onClose: () => void;
  onNavigate: (path: KnownRoutePath) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
  onViewOrders: () => void;
}

type CheckoutStep = 1 | 2 | 3;

export const FreelancingCheckoutWizardModal: React.FC<
  FreelancingCheckoutWizardModalProps
> = ({
  item,
  initialPackageId,
  authSession,
  userProfile,
  resellerWallet,
  activeGateways,
  onClose,
  onNavigate,
  onShowToast,
  onViewOrders,
}) => {
  const enabledPackages = useMemo(
    () =>
      (item.packages || []).filter(
        (p) => p && p.enabled !== false && p.resellerPriceBdt > 0
      ),
    [item.packages]
  );

  const defaultPkgId =
    initialPackageId && enabledPackages.some((p) => p.packageId === initialPackageId)
      ? initialPackageId
      : enabledPackages[0]?.packageId || '';

  const [step, setStep] = useState<CheckoutStep>(1);
  const [selectedPackageId, setSelectedPackageId] = useState<string>(defaultPkgId);
  const [quantity, setQuantity] = useState<number>(1);

  const walletAvailableBdt = Number(resellerWallet?.availableBalanceBdt || 0);
  const initialPricing = getEffectiveFreelancingItemPrices(item, defaultPkgId || undefined);

  const [paymentMethod, setPaymentMethod] = useState<FreelancingOrderPaymentMethod>(() =>
    walletAvailableBdt >= initialPricing.resellerPriceBdt ? 'wallet' : 'manual_reference'
  );

  // Step 2 customer & product-specific information (preserved across all steps)
  const [customerName, setCustomerName] = useState<string>(
    () => userProfile?.name || authSession.displayName || ''
  );
  const [customerPhone, setCustomerPhone] = useState<string>(
    () => userProfile?.mobileNumber || authSession.mobileNumber || ''
  );
  const [subscriptionEmail, setSubscriptionEmail] = useState<string>(
    () => authSession.email || userProfile?.email || ''
  );
  const [extraAccountInfo, setExtraAccountInfo] = useState<string>('');
  const [customerNotes, setCustomerNotes] = useState<string>('');

  // Step 3 manual payment reference + gateway helper
  const [selectedManualGatewayId, setSelectedManualGatewayId] = useState<string>(
    () => activeGateways[0]?.id || ''
  );
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [copiedGatewayNumber, setCopiedGatewayNumber] = useState<string>('');

  // Submission & Idempotency
  const [stepError, setStepError] = useState<string>('');
  const [pendingIdempotencyKey, setPendingIdempotencyKey] = useState<string>(() =>
    createFreelancingIdempotencyKey()
  );
  const [isSubmittingOrder, setIsSubmittingOrder] = useState<boolean>(false);
  const [lastSubmittedOrder, setLastSubmittedOrder] =
    useState<FreelancingOrderRecord | null>(null);

  const selectedPricing = useMemo(
    () => getEffectiveFreelancingItemPrices(item, selectedPackageId || undefined),
    [item, selectedPackageId]
  );

  const unitPriceBdt = selectedPricing.resellerPriceBdt;
  const totalPayableBdt = useMemo(
    () => Math.round(unitPriceBdt * quantity * 100) / 100,
    [unitPriceBdt, quantity]
  );

  const requiresExtraAccountField = item.categoryId !== 'flc-cat-digital-products';
  const isWalletSufficient = walletAvailableBdt >= totalPayableBdt;
  const isUnavailable = item.availabilityStatus === 'unavailable';

  // Compose backend targetUrlOrAccount cleanly from subscriptionEmail + product-specific extra info
  const composedTargetUrlOrAccount = useMemo(() => {
    const email = subscriptionEmail.trim();
    const extra = extraAccountInfo.trim();
    if (email && extra) return `${email} | ${extra}`.slice(0, 500);
    return (extra || email).slice(0, 500);
  }, [subscriptionEmail, extraAccountInfo]);

  // Regenerate idempotency key ONLY when core order parameters change (never on step back/next)
  useEffect(() => {
    setPendingIdempotencyKey(createFreelancingIdempotencyKey());
  }, [
    item.itemId,
    selectedPackageId,
    paymentMethod,
    quantity,
    composedTargetUrlOrAccount,
  ]);

  useEffect(() => {
    if (!selectedManualGatewayId && activeGateways.length > 0) {
      setSelectedManualGatewayId(activeGateways[0].id);
    }
  }, [activeGateways, selectedManualGatewayId]);

  const validateStep2 = (): boolean => {
    const name = customerName.trim();
    const phone = customerPhone.trim();
    const email = subscriptionEmail.trim();
    const extra = extraAccountInfo.trim();

    if (name.length < 2) {
      setStepError('অনুগ্রহ করে গ্রাহকের সঠিক নাম (কমপক্ষে ২ অক্ষর) লিখুন।');
      return false;
    }
    if (!/^[0-9+\-\s()]{6,25}$/.test(phone)) {
      setStepError('অনুগ্রহ করে সঠিক মোবাইল নম্বর (যেমন: 01XXXXXXXXX) লিখুন।');
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStepError('অনুগ্রহ করে একটি সঠিক সাবস্ক্রিপশন ইমেইল অ্যাড্রেস লিখুন।');
      return false;
    }
    if (requiresExtraAccountField && extra.length < 2) {
      setStepError(
        'এই সার্ভিসের জন্য প্রয়োজনীয় পেইজ লিংক, প্রোফাইল URL বা অ্যাকাউন্ট তথ্য প্রদান করুন।'
      );
      return false;
    }
    setStepError('');
    return true;
  };

  const handleGoToStep = (target: CheckoutStep) => {
    if (lastSubmittedOrder || isSubmittingOrder) return;
    if (target < step) {
      setStepError('');
      setStep(target);
      return;
    }
    if (target === 2) {
      if (isUnavailable) {
        setStepError('এই প্রোডাক্টটি বর্তমানে স্টক আউট রয়েছে।');
        return;
      }
      setStepError('');
      setStep(2);
      return;
    }
    if (target === 3) {
      if (step === 1) {
        if (!validateStep2()) {
          setStep(2);
          return;
        }
      } else if (!validateStep2()) {
        return;
      }
      setStep(3);
    }
  };

  const handleCopyNumber = async (num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedGatewayNumber(num);
      onShowToast('success', `পেমেন্ট নম্বর ${num} কপি করা হয়েছে!`);
      setTimeout(() => setCopiedGatewayNumber(''), 2000);
    } catch {
      onShowToast('error', 'নম্বর কপি করা যায়নি।');
    }
  };

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingOrder || lastSubmittedOrder) return;

    if (!validateStep2()) {
      setStep(2);
      return;
    }

    if (!authSession.isAuthenticated || authSession.isTemporaryDemoState) {
      onShowToast('info', 'অর্ডার সম্পন্ন করতে অনুগ্রহ করে আগে লগইন করুন।');
      onClose();
      onNavigate('/login');
      return;
    }

    if (paymentMethod === 'manual_reference' && paymentReference.trim().length < 3) {
      setStepError('অনুগ্রহ করে সঠিক পেমেন্ট Transaction ID বা রেফারেন্স নম্বর লিখুন।');
      return;
    }

    const selectedGateway = activeGateways.find((g) => g.id === selectedManualGatewayId);
    const formattedReference =
      paymentMethod === 'manual_reference'
        ? selectedGateway
          ? `${selectedGateway.name}: ${paymentReference.trim()}`
          : paymentReference.trim()
        : '';

    setStepError('');
    setIsSubmittingOrder(true);
    try {
      const order = await submitFreelancingOrder({
        itemId: item.itemId,
        packageId: selectedPackageId || undefined,
        paymentMethod,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        targetUrlOrAccount: composedTargetUrlOrAccount,
        paymentReference: formattedReference,
        customerNotes: customerNotes.trim(),
        quantity,
        idempotencyKey: pendingIdempotencyKey,
      });
      setLastSubmittedOrder(order);
      onShowToast(
        'success',
        `অর্ডার #${order.orderId} সফলভাবে Firestore-এ সংরক্ষিত হয়েছে!`
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'অর্ডার জমা দিতে সমস্যা হয়েছে।';
      setStepError(message);
      onShowToast('error', message);
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const paymentMethodLabel =
    paymentMethod === 'wallet'
      ? 'মেইন রিসেলার ওয়ালেট (Main Wallet)'
      : 'ম্যানুয়াল পেমেন্ট (TrxID / Reference)';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${item.name} — চেকআউট`}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[94vh] overflow-y-auto border border-slate-200 shadow-2xl my-auto">
        {/* Top Dark Navy Progress Indicator Bar (Matches Step 1-3 Screenshots) */}
        <div className="sticky top-0 z-20 bg-[#0F172A] px-3 sm:px-4 py-3 rounded-t-2xl flex items-center justify-between gap-2">
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2 flex-1">
            {[
              { num: 1 as CheckoutStep, label: '১. কার্ট' },
              { num: 2 as CheckoutStep, label: '২. তথ্য' },
              { num: 3 as CheckoutStep, label: '৩. পেমেন্ট' },
            ].map((s) => {
              const isHighlighted = lastSubmittedOrder ? true : step >= s.num;
              const isClickable = !lastSubmittedOrder && !isSubmittingOrder && s.num < step;
              return (
                <button
                  key={s.num}
                  type="button"
                  disabled={!isClickable && s.num !== step}
                  onClick={() => {
                    if (isClickable) handleGoToStep(s.num);
                  }}
                  className={`min-h-[34px] px-2 py-1.5 rounded-full text-[11px] sm:text-xs font-extrabold transition-all text-center whitespace-nowrap ${
                    isHighlighted
                      ? 'bg-[#F59E0B] text-white shadow-xs'
                      : 'bg-white text-slate-800'
                  } ${isClickable ? 'cursor-pointer hover:brightness-105' : 'cursor-default'}`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={isSubmittingOrder}
            onClick={onClose}
            aria-label="চেকআউট বন্ধ করুন"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          {lastSubmittedOrder ? (
            /* FINAL SUCCESS STATE AFTER FIRESTORE CONFIRMATION */
            <div className="p-5 rounded-2xl bg-emerald-50/90 border border-emerald-200 text-center space-y-4">
              <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
              <div className="space-y-1">
                <h2 className="font-display text-lg font-extrabold text-emerald-950">
                  অর্ডার সফলভাবে সম্পন্ন হয়েছে!
                </h2>
                <p className="text-xs text-emerald-800">
                  অর্ডার আইডি:{' '}
                  <span className="font-mono font-bold">#{lastSubmittedOrder.orderId}</span>
                </p>
              </div>

              <div className="bg-white rounded-xl p-4 border border-emerald-200/80 text-left text-xs space-y-2 tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">প্রোডাক্ট / সার্ভিস:</span>
                  <span className="font-bold text-slate-900 text-right">
                    {lastSubmittedOrder.itemName}
                  </span>
                </div>
                {lastSubmittedOrder.selectedPackageLabel && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">প্যাকেজ:</span>
                    <span className="font-semibold text-emerald-800 text-right">
                      {lastSubmittedOrder.selectedPackageLabel}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">পরিমাণ:</span>
                  <span className="font-bold text-slate-900">
                    {lastSubmittedOrder.quantity} টি
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">পেমেন্ট পদ্ধতি:</span>
                  <span className="font-semibold text-slate-800 text-right">
                    {lastSubmittedOrder.paymentMethod === 'wallet'
                      ? 'মেইন ওয়ালেট (সংরক্ষিত)'
                      : 'ম্যানুয়াল রেফারেন্স'}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-slate-100">
                  <span className="text-slate-700 font-bold">সর্বমোট মূল্য:</span>
                  <span className="text-sm font-extrabold text-emerald-700">
                    {formatBdtPrice(lastSubmittedOrder.totalAmountBdt)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewOrders();
                  }}
                  className="min-h-[44px] flex-1 px-4 py-2.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-bold cursor-pointer"
                >
                  আমার অর্ডার লিস্ট দেখুন
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  ক্যাটালগে ফিরে যান
                </button>
              </div>
            </div>
          ) : (
            <>
              {stepError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{stepError}</span>
                </div>
              )}

              {/* ============================================================
                  STEP 1 — কার্ট ও পেমেন্ট পদ্ধতি (Matches IMG_20261114_155222)
                 ============================================================ */}
              {step === 1 && (
                <div className="space-y-4">
                  {/* Top Product Title & Price Row */}
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="font-display text-sm sm:text-base font-extrabold text-amber-800 leading-snug">
                      {item.name}
                    </h2>
                    <div className="text-base sm:text-lg font-extrabold text-emerald-700 tabular-nums shrink-0">
                      ৳{unitPriceBdt}
                    </div>
                  </div>

                  {/* Image + Quantity Stepper Row */}
                  <div className="flex items-center gap-4">
                    <div className="w-20 h-20 rounded-xl bg-slate-950 border border-slate-200 overflow-hidden shrink-0">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : null}
                    </div>

                    <div className="space-y-2 flex-1">
                      <div className="text-xs font-semibold text-slate-600">
                        পরিমাণ ({isUnavailable ? 'স্টক আউট' : 'সক্রিয়'})
                      </div>
                      <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          aria-label="পরিমাণ কমান"
                          className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="w-11 h-10 flex items-center justify-center bg-amber-100/70 text-slate-900 font-extrabold text-sm tabular-nums">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.min(50, q + 1))}
                          aria-label="পরিমাণ বাড়ান"
                          className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Package Selection (if product has packages) */}
                  {enabledPackages.length > 0 && (
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-slate-800">
                        প্যাকেজ নির্বাচন করুন
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {enabledPackages.map((pkg) => {
                          const isSelected = selectedPackageId === pkg.packageId;
                          return (
                            <button
                              key={pkg.packageId}
                              type="button"
                              onClick={() => setSelectedPackageId(pkg.packageId)}
                              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                                isSelected
                                  ? 'bg-amber-50/70 border-[#F59E0B] ring-1 ring-[#F59E0B]'
                                  : 'bg-white border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 truncate">
                                  {pkg.label}
                                </div>
                                {pkg.durationLabel && (
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {pkg.durationLabel}
                                  </div>
                                )}
                              </div>
                              <span className="text-xs font-extrabold text-emerald-700 tabular-nums shrink-0">
                                ৳{pkg.resellerPriceBdt}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Available Payment Methods Selection */}
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-800">
                      পেমেন্ট পদ্ধতি নির্বাচন করুন *
                    </label>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('wallet')}
                        className={`p-3 rounded-xl border text-center transition-all cursor-pointer space-y-1 ${
                          paymentMethod === 'wallet'
                            ? 'bg-amber-50/75 border-[#F59E0B] ring-1 ring-[#F59E0B]'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Wallet className="w-5 h-5 mx-auto text-[#EA580C]" />
                        <div className="text-xs font-extrabold text-slate-900">
                          মেইন ওয়ালেট
                        </div>
                        <div className="text-[11px] font-bold text-emerald-700 tabular-nums">
                          {authSession.isAuthenticated
                            ? formatBdtPrice(walletAvailableBdt)
                            : 'লগইন সাপেক্ষে'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPaymentMethod('manual_reference')}
                        className={`p-3 rounded-xl border text-center transition-all cursor-pointer space-y-1 ${
                          paymentMethod === 'manual_reference'
                            ? 'bg-amber-50/75 border-[#F59E0B] ring-1 ring-[#F59E0B]'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <CreditCard className="w-5 h-5 mx-auto text-sky-600" />
                        <div className="text-xs font-extrabold text-slate-900">
                          ম্যানুয়াল পেমেন্ট
                        </div>
                        <div className="text-[11px] text-slate-500">
                          বিকাশ / নগদ / রকেট / ব্যাংক
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Step 1 Order Summary Card */}
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-2 text-xs sm:text-sm tabular-nums">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>প্রোডাক্ট মূল্য:</span>
                      <span className="font-bold text-slate-900">৳{unitPriceBdt}</span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>পরিমাণ:</span>
                      <span className="font-bold text-slate-900">{quantity} টি</span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>পেমেন্ট পদ্ধতি:</span>
                      <span className="font-semibold text-slate-800">
                        {paymentMethod === 'wallet' ? 'মেইন ওয়ালেট' : 'ম্যানুয়াল পেমেন্ট'}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                      <span className="font-extrabold text-slate-900">সর্বমোট মূল্য:</span>
                      <span className="text-base sm:text-lg font-extrabold text-emerald-700">
                        ৳{totalPayableBdt}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isUnavailable}
                    onClick={() => handleGoToStep(2)}
                    className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[#FBBF24] hover:bg-[#F59E0B] disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-extrabold cursor-pointer transition-colors shadow-xs"
                  >
                    {isUnavailable ? 'স্টক আউট — অর্ডার করা যাবে না' : 'পরবর্তী ধাপে যান →'}
                  </button>
                </div>
              )}

              {/* ============================================================
                  STEP 2 — গ্রাহকের তথ্য (Matches IMG_20261114_155246)
                 ============================================================ */}
              {step === 2 && (
                <div className="space-y-4">
                  {/* Top Selected Product Mini Summary */}
                  <div className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-3 bg-white">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-lg bg-slate-950 overflow-hidden shrink-0">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          পরিমাণ: {quantity} টি
                          {selectedPricing.selectedPackage
                            ? ` · ${selectedPricing.selectedPackage.label}`
                            : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-xs sm:text-sm font-extrabold text-sky-700 tabular-nums shrink-0">
                      সর্বমোট: ৳{totalPayableBdt}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-xs sm:text-sm font-extrabold text-sky-900">
                      ডিজিটাল প্রোডাক্ট ও ডেলিভারি তথ্য
                    </h3>

                    <div className="rounded-xl bg-sky-50 border border-sky-200/90 p-3 text-xs text-sky-900 space-y-1">
                      <div className="font-bold">
                        আপনি কোন ইমেইলের মাধ্যমে সার্ভিস/অ্যাক্সেস নিতে চান?
                      </div>
                      <p className="text-[11px] text-sky-800/90 leading-relaxed">
                        {item.deliveryNote?.trim() ||
                          'এই ইমেইলেই আপনার ডেলিভারি ও অ্যাক্টিভেশন সংক্রান্ত তথ্য প্রদান করা হবে। তাই সঠিক তথ্য নিশ্চিত করুন।'}
                      </p>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          গ্রাহকের নাম *
                        </label>
                        <input
                          type="text"
                          required
                          value={customerName}
                          onChange={(e) => {
                            setCustomerName(e.target.value);
                            if (stepError) setStepError('');
                          }}
                          placeholder="গ্রাহকের নাম"
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-amber-500/15"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          গ্রাহকের মোবাইল নাম্বার *
                        </label>
                        <input
                          type="tel"
                          required
                          value={customerPhone}
                          onChange={(e) => {
                            setCustomerPhone(e.target.value);
                            if (stepError) setStepError('');
                          }}
                          placeholder="01XXXXXXXXX"
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-amber-500/15"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          সাবস্ক্রিপশন ইমেইল অ্যাড্রেস *
                        </label>
                        <input
                          type="email"
                          required
                          value={subscriptionEmail}
                          onChange={(e) => {
                            setSubscriptionEmail(e.target.value);
                            if (stepError) setStepError('');
                          }}
                          placeholder="সঠিক ইমেইল দিন (উদাঃ user@example.com)"
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-amber-500/15"
                        />
                      </div>

                      {requiresExtraAccountField && (
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            পেইজ লিংক / প্রোফাইল URL / প্রোডাক্ট-নির্দিষ্ট তথ্য *
                          </label>
                          <input
                            type="text"
                            required
                            value={extraAccountInfo}
                            onChange={(e) => {
                              setExtraAccountInfo(e.target.value);
                              if (stepError) setStepError('');
                            }}
                            placeholder="যেমন: https://facebook.com/yourpage বা সার্ভিস লিংক"
                            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-amber-500/15"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          প্রয়োজনীয় অতিরিক্ত তথ্য / নোট (ঐচ্ছিক)
                        </label>
                        <textarea
                          rows={2}
                          value={customerNotes}
                          onChange={(e) => setCustomerNotes(e.target.value)}
                          placeholder="বিশেষ কোনো অ্যাকাউন্ট তথ্য বা নির্দেশনা থাকলে লিখুন..."
                          className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-amber-500/15"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Step 2 Navigation Buttons */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => handleGoToStep(1)}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-bold cursor-pointer transition-colors"
                    >
                      আগে ফিরে যান
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGoToStep(3)}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#FBBF24] hover:bg-[#F59E0B] text-slate-950 text-xs sm:text-sm font-extrabold cursor-pointer transition-colors shadow-xs"
                    >
                      পেমেন্ট ও রিভিউ →
                    </button>
                  </div>
                </div>
              )}

              {/* ============================================================
                  STEP 3 — পেমেন্ট ও অর্ডার নিশ্চিতকরণ (Matches IMG_20261114_155313)
                 ============================================================ */}
              {step === 3 && (
                <form onSubmit={handleConfirmOrder} className="space-y-4">
                  {/* Top Selected Product Mini Summary */}
                  <div className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-3 bg-white">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-lg bg-slate-950 overflow-hidden shrink-0">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          পরিমাণ: {quantity} টি
                          {selectedPricing.selectedPackage
                            ? ` · ${selectedPricing.selectedPackage.label}`
                            : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-xs sm:text-sm font-extrabold text-sky-700 tabular-nums shrink-0">
                      সর্বমোট: ৳{totalPayableBdt}
                    </div>
                  </div>

                  {/* Payment Method Selection / Review */}
                  <div className="space-y-2.5">
                    <label className="block text-xs font-extrabold text-slate-800">
                      পেমেন্ট মেথড সিলেক্ট / নিশ্চিত করুন
                    </label>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('wallet');
                          setStepError('');
                        }}
                        className={`p-3 rounded-xl border text-center transition-all cursor-pointer space-y-1 ${
                          paymentMethod === 'wallet'
                            ? 'bg-amber-50/75 border-[#F59E0B] ring-1 ring-[#F59E0B]'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Wallet className="w-5 h-5 mx-auto text-[#EA580C]" />
                        <div className="text-xs font-extrabold text-slate-900">
                          মেইন ওয়ালেট
                        </div>
                        <div className="text-[11px] font-bold text-emerald-700 tabular-nums">
                          {authSession.isAuthenticated
                            ? formatBdtPrice(walletAvailableBdt)
                            : 'লগইন প্রয়োজন'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('manual_reference');
                          setStepError('');
                        }}
                        className={`p-3 rounded-xl border text-center transition-all cursor-pointer space-y-1 ${
                          paymentMethod === 'manual_reference'
                            ? 'bg-amber-50/75 border-[#F59E0B] ring-1 ring-[#F59E0B]'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <CreditCard className="w-5 h-5 mx-auto text-sky-600" />
                        <div className="text-xs font-extrabold text-slate-900">
                          ম্যানুয়াল পেমেন্ট
                        </div>
                        <div className="text-[11px] text-slate-500">
                          TrxID / রেফারেন্স
                        </div>
                      </button>
                    </div>

                    {paymentMethod === 'wallet' ? (
                      <div className="rounded-r-xl border-l-4 border-sky-500 bg-sky-50 p-3 space-y-1 text-xs text-sky-950">
                        <div className="font-bold flex items-center gap-1.5 text-sky-900">
                          <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                          <span>সার্ভার-সাইড ওয়ালেট ব্যালেন্স যাচাইকরণ</span>
                        </div>
                        <p className="text-[11px] text-sky-900/90 leading-relaxed">
                          “অর্ডার কনফার্ম করুন” বাটনে ক্লিক করলে সার্ভার-সাইডে নিরাপদ অ্যাটমিক
                          ট্রানজ্যাকশনের মাধ্যমে আপনার মেইন ওয়ালেট ব্যালেন্স যাচাই করে{' '}
                          <span className="font-bold tabular-nums">৳{totalPayableBdt}</span>{' '}
                          সংরক্ষিত হবে।
                        </p>
                        {authSession.isAuthenticated && !isWalletSufficient && (
                          <div className="pt-1 text-[11px] font-bold text-rose-700">
                            সতর্কতা: আপনার বর্তমান ওয়ালেট ব্যালেন্স ({formatBdtPrice(walletAvailableBdt)}) প্রয়োজনীয় {formatBdtPrice(totalPayableBdt)}-এর চেয়ে কম। ডিপোজিট করুন অথবা ম্যানুয়াল পেমেন্ট ব্যবহার করুন।
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {activeGateways.length > 0 && (
                          <div className="rounded-r-xl border-l-4 border-amber-500 bg-amber-50/70 p-3 space-y-2 text-xs">
                            <div className="font-bold flex items-center gap-1.5 text-amber-950">
                              <Zap className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>নিচের নম্বরে ৳{totalPayableBdt} Send Money / Payment করে TrxID দিন:</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {activeGateways.map((gw) => {
                                const isActiveGw = selectedManualGatewayId === gw.id;
                                return (
                                  <div
                                    key={gw.id}
                                    onClick={() => setSelectedManualGatewayId(gw.id)}
                                    className={`p-2 rounded-lg border bg-white flex items-center justify-between gap-2 cursor-pointer ${
                                      isActiveGw
                                        ? 'border-amber-500 ring-1 ring-amber-400'
                                        : 'border-amber-200'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-bold text-slate-900 truncate">
                                        {gw.name}
                                      </div>
                                      <div className="font-mono text-xs font-extrabold text-amber-800 truncate">
                                        {gw.merchantNumber || ''}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        if (gw.merchantNumber) {
                                          handleCopyNumber(gw.merchantNumber);
                                        }
                                      }}
                                      className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 shrink-0 cursor-pointer"
                                      title="নম্বর কপি করুন"
                                    >
                                      {copiedGatewayNumber && copiedGatewayNumber === gw.merchantNumber ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            Transaction ID / পেমেন্ট রেফারেন্স *
                          </label>
                          <input
                            type="text"
                            required
                            value={paymentReference}
                            onChange={(e) => {
                              setPaymentReference(e.target.value);
                              if (stepError) setStepError('');
                            }}
                            placeholder="যেমন: bKash/Nagad TrxID (উদাঃ CGN8X12ABC)"
                            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-mono focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-amber-500/15"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Order Summary Section */}
                  <div className="space-y-2.5">
                    <h3 className="text-center text-sm font-extrabold text-slate-900">
                      অর্ডার সামারি
                    </h3>

                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2 text-xs">
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500 shrink-0">প্রোডাক্ট:</span>
                        <span className="font-bold text-slate-900 text-right">
                          {item.name}
                          {selectedPricing.selectedPackage
                            ? ` (${selectedPricing.selectedPackage.label})`
                            : ''}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500 shrink-0">পরিমাণ:</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {quantity} টি
                        </span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500 shrink-0">কাস্টমার:</span>
                        <span className="font-bold text-slate-900 text-right">
                          {customerName.trim()} ({customerPhone.trim()})
                        </span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500 shrink-0">অ্যাক্সেস ইমেইল:</span>
                        <span className="font-bold text-sky-700 text-right break-all">
                          {subscriptionEmail.trim()}
                        </span>
                      </div>
                      {extraAccountInfo.trim() && (
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-500 shrink-0">অতিরিক্ত তথ্য:</span>
                          <span className="font-semibold text-slate-800 text-right break-all">
                            {extraAccountInfo.trim()}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500 shrink-0">পেমেন্ট পদ্ধতি:</span>
                        <span className="font-semibold text-slate-800 text-right">
                          {paymentMethodLabel}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 p-3.5 space-y-2 text-xs sm:text-sm tabular-nums bg-white">
                      <div className="flex justify-between text-slate-600">
                        <span>প্রোডাক্ট মূল্য:</span>
                        <span className="font-bold text-slate-900">৳{totalPayableBdt}</span>
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex justify-between items-center">
                        <span className="font-extrabold text-slate-900">সর্বমোট:</span>
                        <span className="text-base sm:text-lg font-extrabold text-emerald-700">
                          ৳{totalPayableBdt}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Step 3 Footer Buttons */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      disabled={isSubmittingOrder}
                      onClick={() => handleGoToStep(2)}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs sm:text-sm font-bold cursor-pointer transition-colors"
                    >
                      আগে ফিরে যান
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmittingOrder}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
                    >
                      {isSubmittingOrder ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>যাচাই হচ্ছে...</span>
                        </>
                      ) : (
                        <span>অর্ডার কনফার্ম করুন</span>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

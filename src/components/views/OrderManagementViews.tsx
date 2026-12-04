import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  BarChart3,
  Building2,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  Filter,
  History,
  Loader2,
  Lock,
  Package,
  PackageSearch,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  TrendingUp,
  Truck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  AuthSessionState,
  DepositPaymentMethodConfig,
  FreelancingItem,
  FreelancingOrderRecord,
  KnownRoutePath,
  OrderLifecycleStatus,
  OrderRecord,
  OrderStatusHistoryItem,
  SiteContentRecord,
  StoreSettingsConfig,
  StgOrderRecord,
  StgProjectId,
  ZiniPayPublicConfig,
  ZiniPaySupportedMethod,
} from '../../types/commerce';
import { FreelancingOrderHistoryPanel } from '../freelancing/FreelancingOrderHistoryPanel';
import { StgOrderHistoryView } from './StgOrderHistoryView';
import { subscribeToUserStgOrders } from '../../services/stgService';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import {
  fetchOrderStatusHistory,
  saveLocalOrderRecord,
  submitOrderCancelRequest,
  submitOrderReturnRequest,
  db,
} from '../../services/firebaseClient';
import { doc, getDoc, onSnapshot, updateDoc, serverTimestamp } from 'firebase/firestore';
import {
  fetchZiniPayPublicConfig,
  initiateZiniPayCheckout,
  resellerCancelPendingOrder,
  payOrderWithWalletBalanceAtomically,
  submitResellerManualOrderPaymentAtomically,
  subscribeToDepositPaymentSettings,
  formatPaymentNumberTypeLabel,
  formatPaymentInstructionText,
} from '../../services/adminService';
import {
  calculateOrderProfitSettlementBreakdown,
  filterActiveRunningOrders,
  filterCompleteOrderHistoryList,
  getResellerOrderPaymentButtonVisibility,
  isActiveRunningOrder,
  isOrderDeliveryChargePrepaid,
  normalizeOrderLifecycleStatus,
  resolveApplicableDeliveryChargeBdt,
  validateResellerOrderPaymentEligibility,
} from '../../services/orderSystemService';
import {
  resolveOrderItemProductImage,
  formatSelectedVariant,
} from '../../utils/orderImageResolver';
import {
  formatBstDateTime,
  formatBstDateShort,
  getBangladeshMonth,
  getBangladeshNDaysAgoDateString,
  getBangladeshTodayDateString,
  getBangladeshYear,
  getBangladeshYesterdayDateString,
  isOrderInBstDateRange,
  isOrderInBstMonth,
  isOrderInBstYear,
  isOrderOnBstDay,
  toBangladeshDateString,
} from '../../utils/bangladeshDateUtils';
import { getOrderFinancialSummary } from '../../utils/orderProfitCalculator';

export const STATUS_META: Record<
  OrderLifecycleStatus,
  { labelBn: string; labelEn: string; badgeClass: string }
> = {
  pending: {
    labelBn: 'পেন্ডিং',
    labelEn: 'Pending',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  approved: {
    labelBn: 'অ্যাপ্রুভড',
    labelEn: 'Approved',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
  },
  confirmed: {
    labelBn: 'কনফার্মড',
    labelEn: 'Confirmed',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
  },
  processing: {
    labelBn: 'প্রসেসিং',
    labelEn: 'Processing',
    badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  },
  shipped: {
    labelBn: 'কুরিয়ার / শিপড',
    labelEn: 'Courier / Shipped',
    badgeClass: 'bg-purple-100 text-purple-900 border-purple-300',
  },
  out_for_delivery: {
    labelBn: 'আউট ফর ডেলিভারি',
    labelEn: 'Out for Delivery',
    badgeClass: 'bg-teal-100 text-teal-900 border-teal-300',
  },
  delivered: {
    labelBn: 'ডেলিভারড',
    labelEn: 'Delivered',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
  cancelled: {
    labelBn: 'বাতিল',
    labelEn: 'Cancelled',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
  },
  returned: {
    labelBn: 'রিটার্নড',
    labelEn: 'Returned',
    badgeClass: 'bg-slate-200 text-slate-800 border-slate-300',
  },
};

function formatDateTimeBn(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-BD', {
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

export interface OrderDetailsModalProps {
  order: OrderRecord | null;
  storeSettings: StoreSettingsConfig;
  onClose: () => void;
}

export const OrderDetailsModal: React.FC<OrderDetailsModalProps> = ({
  order: initialOrder,
  storeSettings,
  onClose,
}) => {
  const [order, setOrder] = useState<OrderRecord | null>(initialOrder);
  const [historyEvents, setHistoryEvents] = useState<OrderStatusHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Cancellation State
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  // Return Request State
  const [returnReasonInput, setReturnReasonInput] = useState('');
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [submittingReturn, setSubmittingReturn] = useState(false);

  // Payment Modal State
  const [activePaymentType, setActivePaymentType] = useState<
    'delivery_charge' | 'full_100' | 'partial_50' | null
  >(null);
  const [paymentMethod, setPaymentMethod] = useState<
    'wallet' | 'zinipay' | 'bkash' | 'nagad' | 'rocket' | 'bank'
  >('wallet');
  const [ziniPublicConfig, setZiniPublicConfig] = useState<ZiniPayPublicConfig | null>(null);
  const [ziniPreferredMethod, setZiniPreferredMethod] = useState<ZiniPaySupportedMethod>('bkash');
  const [manualTrxId, setManualTrxId] = useState('');
  const [senderMobile, setSenderMobile] = useState('');
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [processingPayment, setProcessingPayment] = useState(false);
  const [depositMethods, setDepositMethods] = useState<DepositPaymentMethodConfig[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopyText = (text: string, key: string) => {
    if (!text) return;
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  useEffect(() => {
    const unsub = subscribeToDepositPaymentSettings((configs) => {
      setDepositMethods(configs);
    });
    fetchZiniPayPublicConfig()
      .then((cfg) => {
        setZiniPublicConfig(cfg);
        if (cfg.enabledMethods?.length > 0) {
          setZiniPreferredMethod(cfg.enabledMethods[0]);
        }
      })
      .catch(() => {});
    return () => unsub();
  }, []);

  // Feedback State
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  // Real-time subscription to the order document so Admin approval or payment updates reflect immediately
  useEffect(() => {
    if (!initialOrder?.orderId) return;
    const orderRef = doc(db, 'orders', initialOrder.orderId);
    let latestMerged: OrderRecord = initialOrder;
    const unsub = onSnapshot(
      orderRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        const normalizeTs = (val: unknown, fallback: string): string => {
          if (typeof val === 'string' && val.trim()) return val;
          if (
            val &&
            typeof val === 'object' &&
            'toDate' in val &&
            typeof (val as { toDate: () => Date }).toDate === 'function'
          ) {
            return (val as { toDate: () => Date }).toDate().toISOString();
          }
          if (
            val &&
            typeof val === 'object' &&
            'seconds' in val &&
            typeof (val as { seconds: unknown }).seconds === 'number'
          ) {
            return new Date((val as { seconds: number }).seconds * 1000).toISOString();
          }
          return fallback || new Date().toISOString();
        };
        latestMerged = {
          ...latestMerged,
          ...(data as Partial<OrderRecord>),
          orderId: snap.id,
          createdAt: normalizeTs(data.createdAt, latestMerged.createdAt),
          updatedAt: normalizeTs(data.updatedAt, latestMerged.updatedAt),
        } as OrderRecord;
        setOrder(latestMerged);
        saveLocalOrderRecord(latestMerged);
      },
      () => {
        // Ignore offline/snapshot errors and keep local state
      }
    );
    return () => unsub();
  }, [initialOrder?.orderId]);

  // Automatically close active payment dialog if order status changes from Pending or delivery charge becomes paid
  useEffect(() => {
    if (!order) return;
    const vis = getResellerOrderPaymentButtonVisibility(order);
    if (!vis.isOrderPending) {
      setActivePaymentType(null);
    } else if (activePaymentType === 'delivery_charge' && !vis.showDeliveryChargeButton) {
      setActivePaymentType(null);
    }
  }, [
    order?.status,
    order?.deliveryChargePaymentStatus,
    order?.paymentStatus,
    order?.paymentType,
    activePaymentType,
  ]);

  // Load status history
  useEffect(() => {
    if (!order) return;
    setCancelReasonInput('');
    setShowCancelConfirm(false);
    setActionError(null);
    setActionSuccess(null);
    setLoadingHistory(true);
    fetchOrderStatusHistory(order.orderId, order.ownerUid)
      .then((items) => setHistoryEvents(items))
      .catch(() => setHistoryEvents([]))
      .finally(() => setLoadingHistory(false));
  }, [order?.orderId]);

  // Load wallet balance
  useEffect(() => {
    if (!order?.ownerUid) return;
    setLoadingWallet(true);
    getDoc(doc(db, 'resellerWallets', order.ownerUid))
      .then((snap) => {
        if (snap.exists()) {
          const wData = snap.data() as Record<string, unknown>;
          setWalletBalance(Math.max(0, Number(wData.availableBalanceBdt || 0)));
        } else {
          setWalletBalance(0);
        }
      })
      .catch(() => setWalletBalance(0))
      .finally(() => setLoadingWallet(false));
  }, [order?.ownerUid, activePaymentType]);

  if (!order) return null;

  const statusInfo = STATUS_META[order.status] || STATUS_META.pending;

  // 1. CANCELLATION LOGIC: ONLY Pending is cancellable by reseller
  const isPending = order.status === 'pending';
  const isPostApproval =
    order.status === 'approved' ||
    order.status === 'confirmed' ||
    order.status === 'processing' ||
    order.status === 'shipped' ||
    order.status === 'out_for_delivery' ||
    order.status === 'delivered';

  const handleCancelPending = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPending || cancellingOrder) return;
    const cleanReason = cancelReasonInput.trim();
    if (cleanReason.length < 2) {
      setActionError('অর্ডার বাতিলের সুনির্দিষ্ট কারণ লিখুন।');
      return;
    }

    setCancellingOrder(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      await resellerCancelPendingOrder(order, cleanReason);
      const refundNotice =
        order.deliveryChargePaymentStatus === 'verified' && order.deliveryChargeBdt > 0
          ? ` এবং প্রদেয় ডেলিভারি চার্জ ৳${order.deliveryChargeBdt} আপনার ওয়ালেটে রিফান্ড করা হয়েছে।`
          : '।';

      setActionSuccess(`✓ অর্ডারটি সফলভাবে বাতিল করা হয়েছে${refundNotice}`);
      setShowCancelConfirm(false);
      setOrder((prev) => (prev ? { ...prev, status: 'cancelled', paymentStatus: 'refunded' } : null));

      // Refresh history
      const updatedHistory = await fetchOrderStatusHistory(order.orderId, order.ownerUid);
      setHistoryEvents(updatedHistory);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'অর্ডার বাতিল করতে সমস্যা হয়েছে।');
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingReturn) return;
    setSubmittingReturn(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await submitOrderReturnRequest(order, returnReasonInput);
      setActionSuccess('রিটার্ন অনুরোধ সফলভাবে জমা দেওয়া হয়েছে। অ্যাডমিন পর্যালোচনার পর পরবর্তী পদক্ষেপ গ্রহণ করা হবে।');
      setShowReturnForm(false);
      setReturnReasonInput('');
      const updatedHistory = await fetchOrderStatusHistory(order.orderId, order.ownerUid);
      setHistoryEvents(updatedHistory);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'রিটার্ন অনুরোধ ব্যর্থ হয়েছে।');
    } finally {
      setSubmittingReturn(false);
    }
  };

  // Conditional Payment Button Visibility & Verified Calculation (PART A, PART B, PART C, PART D)
  const paymentVisibility = getResellerOrderPaymentButtonVisibility(order);
  const deliveryChargeAmount = paymentVisibility.deliveryChargeAmountBdt;
  const fullPaymentAmount = paymentVisibility.remainingFullPaymentAmountBdt;
  const partialPaymentAmount = paymentVisibility.partialPaymentAmountBdt;

  const getTargetPaymentAmount = () => {
    if (activePaymentType === 'delivery_charge') return deliveryChargeAmount;
    if (activePaymentType === 'full_100') return fullPaymentAmount;
    if (activePaymentType === 'partial_50') return partialPaymentAmount;
    return 0;
  };

  const handleExecutePayment = async () => {
    if (!activePaymentType) return;

    setProcessingPayment(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      // PART D: Validate payment eligibility and verified amount before executing
      const eligibility = validateResellerOrderPaymentEligibility({
        order,
        requestedPaymentType: activePaymentType,
      });
      const targetAmount = eligibility.verifiedAmountBdt;

      if (paymentMethod === 'wallet') {
        const res = await payOrderWithWalletBalanceAtomically({
          order,
          paymentType: activePaymentType,
          userId: order.ownerUid,
        });

        setActionSuccess(res.messageBn);
        setWalletBalance((prev) => Math.max(0, prev - targetAmount));
        setActivePaymentType(null);

        // Immediately refresh order state so STATE 2 hides Delivery Charge button if delivery charge was paid
        setOrder((prev) => {
          if (!prev) return null;
          if (activePaymentType === 'delivery_charge') {
            return {
              ...prev,
              deliveryChargePaid: true,
              deliveryChargePaymentStatus: 'verified',
              deliveryChargePaymentMethod: 'wallet_balance',
              deliveryChargeTransactionId: res.transactionId,
              paymentVerificationStatus: 'verified',
              advancePaidAmountBdt: targetAmount,
              dueAmountOnDeliveryBdt: Math.max(
                0,
                prev.customerPayableTotalBdt - targetAmount
              ),
            };
          }
          const priorAdvance = prev.deliveryChargePaid
            ? Math.max(Number(prev.advancePaidAmountBdt || 0), deliveryChargeAmount)
            : 0;
          const nextPartialAdvance = Math.min(
            prev.customerPayableTotalBdt,
            priorAdvance + targetAmount
          );
          return {
            ...prev,
            deliveryChargePaid: true,
            paymentStatus: 'paid',
            paymentType: activePaymentType,
            paymentMethod: 'wallet_balance',
            deliveryChargePaymentStatus: 'verified',
            paymentVerificationStatus: 'verified',
            advancePaidAmountBdt:
              activePaymentType === 'full_100'
                ? prev.customerPayableTotalBdt
                : nextPartialAdvance,
            dueAmountOnDeliveryBdt:
              activePaymentType === 'full_100'
                ? 0
                : Math.max(0, prev.customerPayableTotalBdt - nextPartialAdvance),
          };
        });

        const updatedHistory = await fetchOrderStatusHistory(
          order.orderId,
          order.ownerUid
        );
        setHistoryEvents(updatedHistory);
      } else if (paymentMethod === 'zinipay') {
        const ziniRes = await initiateZiniPayCheckout({
          purpose: activePaymentType,
          userId: order.ownerUid,
          userName: order.resellerName || order.ownerName || 'Reseller',
          userEmail: order.ownerEmail || 'reseller@alfatiha.shop',
          orderId: order.orderId,
          orderTotalBdt: order.customerPayableTotalBdt,
          deliveryChargeBdt: deliveryChargeAmount,
          preferredMethod: ziniPreferredMethod,
        });
        window.location.href = ziniRes.paymentUrl;
        return;
      } else {
        // Manual bKash / Nagad / Rocket / Bank payment submission with transactional backend verification
        const cleanTrx = manualTrxId.trim().toUpperCase();
        const cleanSender = senderMobile.trim();
        if (cleanTrx.length < 4) {
          setActionError('সঠিক Transaction ID (TrxID) বা রেফারেন্স লিখুন (কমপক্ষে ৪ অক্ষর)।');
          return;
        }
        if (paymentMethod !== 'bank' && !/^01[3-9]\d{8,9}$/.test(cleanSender.replace(/\s+/g, ''))) {
          setActionError('অনুগ্রহ করে সঠিক ১১ বা ১২ সংখ্যার প্রেরক বিকাশ/নগদ/রকেট মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
          return;
        } else if (!cleanSender) {
          setActionError('অনুগ্রহ করে প্রেরক মোবাইল নম্বর বা ব্যাংক অ্যাকাউন্ট তথ্য প্রদান করুন।');
          return;
        }

        const manualRes = await submitResellerManualOrderPaymentAtomically({
          order,
          paymentType: activePaymentType,
          paymentMethod,
          senderMobile: cleanSender,
          transactionId: cleanTrx,
        });

        setOrder((prev) =>
          prev
            ? {
                ...prev,
                paymentMethod,
                deliveryChargePaymentMethod: paymentMethod,
                paymentVerificationStatus: 'pending_verification',
                deliveryChargePaymentStatus: prev.deliveryChargePaid
                  ? 'verified'
                  : 'pending_verification',
                paymentStatus: 'pending_verification',
                deliveryChargePaid: prev.deliveryChargePaid ? true : false,
                deliveryChargeTransactionId: cleanTrx,
                submittedSenderMobile: cleanSender,
                submittedPaymentMethod: paymentMethod,
                submittedPaymentType: activePaymentType,
                submittedPaymentAmountBdt: targetAmount,
                submittedAt: new Date().toISOString(),
              }
            : null
        );

        setActionSuccess(
          manualRes.messageBn ||
            'আপনার পেমেন্ট তথ্য সফলভাবে জমা দেওয়া হয়েছে। অ্যাডমিন ভেরিফিকেশনের পর পেমেন্ট নিশ্চিত করা হবে।'
        );
        setActivePaymentType(null);
        setManualTrxId('');
        setSenderMobile('');
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'পেমেন্ট সম্পন্ন করতে সমস্যা হয়েছে।'
      );
    } finally {
      setProcessingPayment(false);
    }
  };

  const normalizedTrackingUrl = (() => {
    const raw = (order.trackingUrl || '').trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    return `https://${raw}`;
  })();

  const orderedItemsList = (() => {
    if (Array.isArray(order.cartItems) && order.cartItems.length > 0) {
      return order.cartItems.filter(Boolean);
    }
    return [
      {
        productId: order.productId,
        productName: order.productNameSnapshot || order.productName || 'পণ্য',
        productSku: order.productSkuSnapshot || order.productSKU || '',
        mainImage: order.mainImageSnapshot || order.productImageUrl || '',
        selectedColor: order.selectedColor || 'Default',
        selectedSize: order.selectedSize || 'Standard',
        selectedVariant: order.selectedVariant,
        quantity: order.quantity || 1,
        basePricePerUnitBdt: order.basePricePerUnitBdt || 0,
        sellingPricePerUnitBdt: order.sellingPricePerUnitBdt || 0,
        itemTotalBdt:
          order.quantitySubtotalBdt ||
          (order.sellingPricePerUnitBdt || 0) * (order.quantity || 1),
      },
    ];
  })();

  const completeFormattedAddress = (() => {
    const parts = [
      order.district,
      order.customerThana || order.area,
      order.villageArea,
      order.deliveryAddress,
    ]
      .map((p) => (p || '').trim())
      .filter(Boolean);
    return Array.from(new Set(parts)).join(' > ');
  })();

  const timelineStages = (() => {
    const baseStages: Array<{
      key: string;
      matchStatuses: OrderLifecycleStatus[];
      labelBn: string;
      labelEn: string;
      defaultNoteBn: string;
    }> = [
      {
        key: 'pending',
        matchStatuses: ['pending'],
        labelBn: 'পেন্ডিং (Pending)',
        labelEn: 'Pending',
        defaultNoteBn: 'অর্ডার প্লেস করা হয়েছে — যাচাইয়ের অপেক্ষায়।',
      },
      {
        key: 'confirmed_approved',
        matchStatuses: ['approved', 'confirmed'],
        labelBn: 'কনফার্মড / অ্যাপ্রুভড (Confirmed / Approved)',
        labelEn: 'Confirmed / Approved',
        defaultNoteBn: 'অর্ডারটি অনুমোদন ও কনফার্ম করা হয়েছে।',
      },
      {
        key: 'processing',
        matchStatuses: ['processing'],
        labelBn: 'প্রসেসিং (Processing)',
        labelEn: 'Processing',
        defaultNoteBn: 'পণ্য প্যাকিং ও কুরিয়ার প্রেরণের প্রস্তুতি চলছে।',
      },
      {
        key: 'shipped',
        matchStatuses: ['shipped'],
        labelBn: 'শিপড / কুরিয়ারে হস্তান্তর (Shipped)',
        labelEn: 'Shipped',
        defaultNoteBn: 'পার্সেল কুরিয়ার সার্ভিসে হস্তান্তর করা হয়েছে।',
      },
      {
        key: 'out_for_delivery',
        matchStatuses: ['out_for_delivery'],
        labelBn: 'আউট ফর ডেলিভারি (Out for Delivery)',
        labelEn: 'Out for Delivery',
        defaultNoteBn: 'ডেলিভারি ম্যান কাস্টমারের ঠিকানায় পার্সেল নিয়ে রওনা হয়েছেন।',
      },
      {
        key: 'delivered',
        matchStatuses: ['delivered'],
        labelBn: 'ডেলিভারড (Delivered)',
        labelEn: 'Delivered',
        defaultNoteBn: 'পার্সেল সফলভাবে কাস্টমারের কাছে ডেলিভারি সম্পন্ন হয়েছে।',
      },
    ];

    if (order.status === 'cancelled') {
      baseStages.push({
        key: 'cancelled',
        matchStatuses: ['cancelled'],
        labelBn: 'বাতিল (Cancelled)',
        labelEn: 'Cancelled',
        defaultNoteBn: order.cancelReason
          ? `অর্ডার বাতিল করা হয়েছে — কারণ: "${order.cancelReason}"`
          : 'অর্ডারটি বাতিল করা হয়েছে।',
      });
    } else if (order.status === 'returned') {
      baseStages.push({
        key: 'returned',
        matchStatuses: ['returned'],
        labelBn: 'রিটার্নড (Returned)',
        labelEn: 'Returned',
        defaultNoteBn: order.returnReason
          ? `পার্সেল রিটার্ন হয়েছে — কারণ: "${order.returnReason}"`
          : 'পার্সেলটি কাস্টমার থেকে রিটার্ন হয়েছে।',
      });
    }

    const rankOrder: Record<OrderLifecycleStatus, number> = {
      pending: 1,
      approved: 2,
      confirmed: 2,
      processing: 3,
      shipped: 4,
      out_for_delivery: 5,
      delivered: 6,
      cancelled: 7,
      returned: 7,
    };
    const currentRank = rankOrder[order.status] || 1;

    return baseStages.map((stage) => {
      const stageRank = rankOrder[stage.matchStatuses[0]] || 1;
      const matchingEvents = historyEvents.filter((ev) =>
        stage.matchStatuses.includes(ev.status)
      );
      const latestEvent =
        matchingEvents.length > 0
          ? matchingEvents[matchingEvents.length - 1]
          : null;

      const isCurrent = stage.matchStatuses.includes(order.status);
      const isReached =
        order.status === 'cancelled'
          ? stage.key === 'pending' || stage.key === 'cancelled' || Boolean(latestEvent)
          : order.status === 'returned'
            ? stageRank <= 6 || stage.key === 'returned' || Boolean(latestEvent)
            : stageRank <= currentRank || Boolean(latestEvent);

      const timestamp = latestEvent?.createdAt
        ? formatDateTimeBn(latestEvent.createdAt)
        : stage.key === 'pending'
          ? formatDateTimeBn(order.createdAt)
          : isCurrent
            ? formatDateTimeBn(order.updatedAt || order.createdAt)
            : '';

      const note =
        latestEvent?.note ||
        (isCurrent && order.adminInternalNotes ? order.adminInternalNotes : '') ||
        (isReached ? stage.defaultNoteBn : 'অপেক্ষমাণ (Upcoming)');

      return {
        ...stage,
        isCurrent,
        isReached,
        timestamp,
        note,
        actorRole: latestEvent?.actorRole || (stage.key === 'pending' ? 'customer_reseller' : 'admin'),
      };
    });
  })();

  return (
    <div
      data-testid="reseller-complete-order-details"
      aria-label={`Order details ${order.orderId}`}
      className="max-w-3xl mx-auto px-3 sm:px-6 py-5 space-y-4 text-xs"
    >
      {/* Top Navigation & Pending Cancellation Action Bar (No Order Details Above Payment Section) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onClose}
          className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 font-bold text-xs inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 text-[#064E3B]" />
          <span>অর্ডার তালিকায় ফিরে যান</span>
        </button>

        {isPending && !showCancelConfirm && (
          <button
            type="button"
            onClick={() => setShowCancelConfirm(true)}
            className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Ban className="w-3.5 h-3.5" />
            <span>অর্ডার ক্যানসেল করুন</span>
          </button>
        )}

        {isPostApproval && (
          <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 inline-flex items-center gap-1.5 text-[11px] font-semibold">
            <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>অনুমোদনের পর অর্ডার বাতিল সম্ভব নয়</span>
          </div>
        )}
      </div>

      {/* Inline Pending Cancellation Confirmation Form when triggered */}
      {isPending && showCancelConfirm && (
        <form
          onSubmit={handleCancelPending}
          className="p-4 rounded-2xl bg-white border border-rose-300 shadow-xs space-y-2.5"
        >
          <label className="block font-bold text-slate-900 text-xs">
            অর্ডার বাতিলের কারণ লিখুন *:
          </label>
          <textarea
            rows={2}
            required
            value={cancelReasonInput}
            onChange={(e) => setCancelReasonInput(e.target.value)}
            placeholder="যেমন: কাস্টমার ঠিকানা পরিবর্তন করতে চেয়েছেন / ভুল তথ্য প্রদান করেছিলেন..."
            className="w-full px-3 py-2 rounded-lg border border-rose-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-rose-500"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCancelConfirm(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold"
            >
              ফিরে যান
            </button>
            <button
              type="submit"
              disabled={cancellingOrder}
              className="px-4 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold inline-flex items-center gap-1.5 shadow-xs"
            >
              {cancellingOrder && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>নিশ্চিত বাতিল করুন (ডেলিভারি চার্জ রিফান্ড)</span>
            </button>
          </div>
        </form>
      )}

      {/* Action Feedback Messages */}
      {actionError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-center gap-2 text-xs font-medium">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 flex items-center gap-2 text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* PENDING VERIFICATION NOTICE */}
      {order.paymentVerificationStatus === 'pending_verification' && (
        <div
          data-testid="order-payment-pending-verification-banner"
          className="p-4 rounded-2xl bg-amber-50 border border-amber-300 shadow-xs space-y-2"
        >
          <div className="flex items-center gap-2 text-amber-900 font-bold text-xs sm:text-sm">
            <Clock className="w-4 h-4 text-amber-600 animate-pulse shrink-0" />
            <span>পেমেন্ট ভেরিফিকেশন পর্যালোচনায় রয়েছে (Pending Admin Verification)</span>
          </div>
          <p className="text-[11px] text-amber-800 leading-relaxed">
            আপনার জমাকৃত পেমেন্ট তথ্য অ্যাডমিন পর্যালোচনায় রয়েছে। অ্যাডমিন ট্রানজেকশন যাচাই করে অনুমোদন করলে অর্ডারের পেমেন্ট চূড়ান্ত হবে।
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-white/70 p-2.5 rounded-xl border border-amber-200">
            <div>
              <span className="text-slate-500 block">পেমেন্টের ধরন</span>
              <b className="text-slate-800 uppercase">
                {order.submittedPaymentType === 'delivery_charge'
                  ? 'ডেলিভারি চার্জ'
                  : order.submittedPaymentType === 'full_100'
                  ? 'ফুল পেমেন্ট (১০০%)'
                  : order.submittedPaymentType === 'partial_50'
                  ? 'আংশিক পেমেন্ট (৫০%)'
                  : 'অর্ডার পেমেন্ট'}
              </b>
            </div>
            <div>
              <span className="text-slate-500 block">মাধ্যম</span>
              <b className="text-slate-800 uppercase">
                {order.submittedPaymentMethod || order.paymentMethod || 'Manual'}
              </b>
            </div>
            <div>
              <span className="text-slate-500 block">প্রেরক নম্বর / অ্যাকাউন্ট</span>
              <b className="text-slate-800 font-mono">
                {order.submittedSenderMobile || '—'}
              </b>
            </div>
            <div>
              <span className="text-slate-500 block">Transaction ID (TrxID)</span>
              <b className="text-slate-900 font-mono font-bold">
                {order.deliveryChargeTransactionId || '—'}
              </b>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. EXISTING CONDITIONAL PAYMENT SECTION (FIRST IN VERTICAL SEQUENCE)      */}
      {/* ========================================================================= */}
      {paymentVisibility.showPaymentSection ? (
        <div
          data-testid="reseller-order-payment-section"
          className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div>
              <h4 className="font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-[#064E3B]" />
                <span>অর্ডার পেমেন্ট অপশন (Order Payment)</span>
              </h4>
              <p className="text-[11px] text-slate-600">
                {paymentVisibility.showDeliveryChargeButton
                  ? 'অর্ডার টি অ্যাপ্রুভ করতে ডেলিভারি চার্জ পে করুন অথবা ফুল / আংশিক পেমেন্ট করুন।'
                  : 'ডেলিভারি চার্জ পরিশোধিত ✓ — আপনি চাইলে ফুল পেমেন্ট অথবা ৫০% আংশিক পেমেন্ট করতে পারেন।'}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <span className="text-[11px] text-slate-500">ওয়ালেট ব্যালেন্স:</span>{' '}
              <strong className="font-mono text-emerald-800 font-bold">
                {formatBdtPrice(walletBalance)}
              </strong>
            </div>
          </div>

          <div className="space-y-2.5 pt-1 text-center">
            {/* STATE 1: PENDING + DELIVERY CHARGE UNPAID */}
            {paymentVisibility.showDeliveryChargeButton && (
              <>
                <p className="text-xs font-bold text-pink-600">
                  অর্ডার টি অ্যাপ্রুভ করতে ডেলিভারি চার্জ পে করুন।
                </p>
                <div className="flex justify-center">
                  <button
                    type="button"
                    data-testid="btn-pay-delivery-charge"
                    onClick={() => {
                      setActivePaymentType('delivery_charge');
                      setPaymentMethod('wallet');
                    }}
                    className="px-5 py-2.5 rounded-lg bg-[#10B981] hover:bg-[#059669] text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer transition-colors"
                  >
                    <span>ডেলিভারি চার্জ পেমেন্ট করুন »</span>
                    <span className="font-mono font-black bg-white/20 px-2 py-0.5 rounded text-xs">
                      ৳{deliveryChargeAmount}
                    </span>
                  </button>
                </div>
                <div className="text-xs font-semibold text-slate-600">অথবা</div>
              </>
            )}

            {/* STATE 2: PENDING + DELIVERY CHARGE PAID */}
            {!paymentVisibility.showDeliveryChargeButton &&
              paymentVisibility.isDeliveryChargePaid && (
                <div
                  data-testid="badge-delivery-charge-paid"
                  className="p-2.5 rounded-lg bg-emerald-100/80 border border-emerald-300 text-emerald-950 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>ডেলিভারি চার্জ পরিশোধিত ✓</span>
                </div>
              )}

            {/* Full Payment & Partial Payment Buttons (Shown in STATE 1 and STATE 2 while Order is Pending) */}
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {paymentVisibility.showFullPaymentButton && (
                <button
                  type="button"
                  data-testid="btn-pay-full"
                  onClick={() => {
                    setActivePaymentType('full_100');
                    setPaymentMethod('wallet');
                  }}
                  className="px-4 py-2.5 rounded-lg bg-[#10B981] hover:bg-[#059669] text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer transition-colors"
                >
                  <span>ফুল পেমেন্ট করুন »</span>
                  <span className="font-mono font-black bg-white/20 px-2 py-0.5 rounded text-xs">
                    ৳{fullPaymentAmount}
                  </span>
                </button>
              )}

              {paymentVisibility.showPartialPaymentButton && (
                <button
                  type="button"
                  data-testid="btn-pay-partial"
                  onClick={() => {
                    setActivePaymentType('partial_50');
                    setPaymentMethod('wallet');
                  }}
                  className="px-4 py-2.5 rounded-lg bg-[#10B981] hover:bg-[#059669] text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer transition-colors"
                >
                  <span>আংশিক পেমেন্ট করুন »</span>
                  <span className="font-mono font-black bg-white/20 px-2 py-0.5 rounded text-xs">
                    ৳{partialPaymentAmount}
                  </span>
                </button>
              )}
            </div>

            {/* Note Below Buttons */}
            <div className="pt-0.5">
              <p className="text-xs font-bold text-pink-600">
                অ্যাপস এর ব্যালেন্স থেকেও পেমেন্ট করতে পারবেন।
              </p>
            </div>
          </div>

          {/* Interactive Payment Dialog when a button is selected (Only when Order is Pending) */}
          {paymentVisibility.isOrderPending && activePaymentType && (
            <div className="mt-3 p-4 rounded-xl bg-slate-50 border-2 border-emerald-600 space-y-3.5 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div>
                  <h5 className="font-bold text-slate-900 text-sm">
                    {activePaymentType === 'delivery_charge'
                      ? 'ডেলিভারি চার্জ পরিশোধ'
                      : activePaymentType === 'full_100'
                        ? 'ফুল পেমেন্ট (১০০%) পরিশোধ'
                        : 'আংশিক পেমেন্ট (৫০%) পরিশোধ'}
                  </h5>
                  <p className="text-[11px] text-slate-500">
                    প্রদেয় পরিমাণ:{' '}
                    <strong className="font-mono text-base text-emerald-800">
                      {formatBdtPrice(getTargetPaymentAmount())}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActivePaymentType(null)}
                  className="text-slate-500 hover:text-slate-700 text-xs font-bold p-1"
                >
                  ✕ বাতিল
                </button>
              </div>

              {/* Select Payment Method */}
              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-800">
                  পেমেন্ট মাধ্যম নির্বাচন করুন:
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {/* Always allow App Wallet */}
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('wallet')}
                    className={`p-2.5 rounded-lg border text-center transition-all cursor-pointer ${
                      paymentMethod === 'wallet'
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-950 font-bold ring-1 ring-emerald-600'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Wallet className="w-4 h-4 mx-auto mb-1 text-emerald-700" />
                    <span>অ্যাপস ব্যালেন্স</span>
                  </button>

                  {/* ZiniPay Automated Payment Gateway */}
                  {ziniPublicConfig?.enabled !== false && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('zinipay')}
                      className={`p-2.5 rounded-lg border text-center transition-all cursor-pointer ${
                        paymentMethod === 'zinipay'
                          ? 'border-[#064E3B] bg-emerald-50 text-[#064E3B] font-bold ring-1 ring-[#064E3B]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4 mx-auto mb-1 text-[#064E3B]" />
                      <span className="block text-[11px] font-black">Auto Payment (অটো পেমেন্ট)</span>
                    </button>
                  )}

                  {/* Active Deposit Methods dynamically configured by Admin Deposit Management */}
                  {depositMethods
                    .filter((m) => {
                      if (m.enabled === false) return false;
                      if (m.method === 'bank') {
                        return Boolean(m.bankAccountNumber && m.bankAccountNumber.trim());
                      }
                      return Boolean(m.receivingNumber && m.receivingNumber.trim());
                    })
                    .map((m) => {
                      const isSelected = paymentMethod === m.method;
                      const isBkash = m.method === 'bkash';
                      const isNagad = m.method === 'nagad';
                      const isRocket = m.method === 'rocket';
                      const isBank = m.method === 'bank';

                      const borderClass = isSelected
                        ? isBkash
                          ? 'border-pink-600 bg-pink-50 text-pink-950 font-bold ring-1 ring-pink-500'
                          : isNagad
                          ? 'border-orange-600 bg-orange-50 text-orange-950 font-bold ring-1 ring-orange-500'
                          : isRocket
                          ? 'border-purple-600 bg-purple-50 text-purple-950 font-bold ring-1 ring-purple-500'
                          : 'border-indigo-600 bg-indigo-50 text-indigo-950 font-bold ring-1 ring-indigo-500'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100';

                      return (
                        <button
                          key={m.method}
                          type="button"
                          onClick={() =>
                            setPaymentMethod(m.method as 'bkash' | 'nagad' | 'rocket' | 'bank')
                          }
                          className={`p-2.5 rounded-lg border text-center transition-all cursor-pointer ${borderClass}`}
                        >
                          {isBkash && <span className="block font-black text-pink-600 mb-1">bKash</span>}
                          {isNagad && <span className="block font-black text-orange-600 mb-1">Nagad</span>}
                          {isRocket && <span className="block font-black text-purple-700 mb-1">Rocket</span>}
                          {isBank && (
                            <Building2 className="w-4 h-4 mx-auto mb-1 text-indigo-600" />
                          )}
                          <span>{m.nameBn || m.name}</span>
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Option 1: App Wallet Balance */}
              {paymentMethod === 'wallet' && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700">আপনার বর্তমান ব্যালেন্স:</span>
                    <strong className="font-mono text-emerald-900 font-bold text-sm">
                      {formatBdtPrice(walletBalance)}
                    </strong>
                  </div>
                  {walletBalance >= getTargetPaymentAmount() ? (
                    <button
                      type="button"
                      disabled={processingPayment}
                      onClick={handleExecutePayment}
                      className="w-full py-2.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white font-bold text-xs inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer transition-colors"
                    >
                      {processingPayment ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-4 h-4 text-emerald-300" />
                      )}
                      <span>
                        অ্যাপস ব্যালেন্স থেকে পরিশোধ করুন ({formatBdtPrice(getTargetPaymentAmount())})
                      </span>
                    </button>
                  ) : (
                    <div className="text-[11px] text-rose-800 font-semibold p-2 bg-rose-50 rounded border border-rose-200">
                      ⚠ ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (প্রয়োজন ৳{getTargetPaymentAmount()}, আপনার ব্যালেন্স ৳{walletBalance})। অনুগ্রহ করে Auto Payment অথবা বিকাশ, নগদ, রকেট বা ব্যাংক নির্বাচন করুন।
                    </div>
                  )}
                </div>
              )}

              {/* Option 1B: ZiniPay Automated Checkout (bKash, Nagad, Rocket, Bangla QR) */}
              {paymentMethod === 'zinipay' && (
                <div className="p-3.5 rounded-lg bg-emerald-50/70 border border-emerald-300 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      Auto Payment (ইনস্ট্যান্ট অনলাইন পেমেন্ট)
                    </span>
                    <span className="font-mono font-black text-sm text-[#064E3B]">
                      {formatBdtPrice(getTargetPaymentAmount())}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(ziniPublicConfig?.enabledMethods?.length
                      ? ziniPublicConfig.enabledMethods
                      : (['bkash', 'nagad', 'rocket', 'bangla_qr'] as ZiniPaySupportedMethod[])
                    ).map((m) => {
                      const labels: Record<ZiniPaySupportedMethod, string> = {
                        bkash: 'bKash (বিকাশ)',
                        nagad: 'Nagad (নগদ)',
                        rocket: 'Rocket (রকেট)',
                        bangla_qr: 'Bangla QR',
                      };
                      const active = ziniPreferredMethod === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setZiniPreferredMethod(m)}
                          className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            active
                              ? 'bg-[#064E3B] text-white border-[#064E3B]'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {labels[m] || m.toUpperCase()}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-600">
                    নিরাপদ অনলাইন চেকআউটে পেমেন্ট সম্পন্ন করার পর সার্ভার স্বয়ংক্রিয়ভাবে ভেরিফাই করে অর্ডার আপডেট করবে।
                  </p>
                  <button
                    type="button"
                    disabled={processingPayment}
                    onClick={handleExecutePayment}
                    className="w-full py-2.5 rounded-lg bg-[#064E3B] hover:bg-emerald-900 text-white font-bold text-xs inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    {processingPayment ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-emerald-300" />
                    )}
                    <span>
                      Auto Payment দিয়ে পরিশোধ করুন ({formatBdtPrice(getTargetPaymentAmount())})
                    </span>
                  </button>
                </div>
              )}

              {/* Option 2, 3, 4 & 5: Dynamic Manual bKash / Nagad / Rocket / Bank Payment Form */}
              {paymentMethod !== 'wallet' && paymentMethod !== 'zinipay' && (() => {
                const activeMethodConfig = depositMethods.find((m) => m.method === paymentMethod);
                if (!activeMethodConfig || activeMethodConfig.enabled === false) {
                  return (
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                      এই পেমেন্ট মাধ্যমটি বর্তমানে নিষ্ক্রিয় রয়েছে। অনুগ্রহ করে অন্য কোনো মাধ্যম নির্বাচন করুন।
                    </div>
                  );
                }

                const isBank = activeMethodConfig.method === 'bank';

                return (
                  <div className="space-y-3 p-3.5 rounded-lg bg-white border border-slate-200 shadow-xs">
                    {/* Payment Instruction & Receiving Account Box */}
                    <div className="p-3 rounded-lg bg-slate-900 text-white space-y-2">
                      {isBank ? (
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-slate-300">ব্যাংক অ্যাকাউন্টের বিবরণ:</span>
                        </div>
                      ) : (
                        activeMethodConfig.receivingNumber && (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2">
                            <span className="text-xs font-bold text-slate-300">
                              {formatPaymentNumberTypeLabel(
                                activeMethodConfig.method,
                                activeMethodConfig.accountType,
                                activeMethodConfig.nameBn
                              )}:
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-black text-sm text-amber-300">
                                {activeMethodConfig.receivingNumber}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyText(activeMethodConfig.receivingNumber, 'receivingNumber')}
                                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                {copiedKey === 'receivingNumber' ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    <span>কপি হয়েছে</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>কপি</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        )
                      )}

                      {/* If Bank details */}
                      {isBank && (
                        <div className="space-y-1.5 text-xs text-slate-200 bg-slate-800/80 p-2.5 rounded-md border border-slate-700">
                          {activeMethodConfig.bankName && (
                            <div className="flex justify-between">
                              <span className="text-slate-400">ব্যাংক নাম:</span>
                              <strong className="text-white">{activeMethodConfig.bankName}</strong>
                            </div>
                          )}
                          {activeMethodConfig.bankBranch && (
                            <div className="flex justify-between">
                              <span className="text-slate-400">ব্রাঞ্চ:</span>
                              <strong className="text-white">{activeMethodConfig.bankBranch}</strong>
                            </div>
                          )}
                          {activeMethodConfig.bankAccountName && (
                            <div className="flex justify-between">
                              <span className="text-slate-400">অ্যাকাউন্টের নাম:</span>
                              <strong className="text-white">{activeMethodConfig.bankAccountName}</strong>
                            </div>
                          )}
                          {activeMethodConfig.bankAccountNumber && (
                            <div className="flex items-center justify-between">
                              <span className="text-slate-400">অ্যাকাউন্ট নম্বর:</span>
                              <div className="flex items-center gap-1">
                                <span className="font-mono font-bold text-amber-300">
                                  {activeMethodConfig.bankAccountNumber}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(activeMethodConfig.bankAccountNumber || '', 'bankAccount')}
                                  className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer"
                                >
                                  {copiedKey === 'bankAccount' ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            </div>
                          )}
                          {activeMethodConfig.bankRoutingNumber && (
                            <div className="flex items-center justify-between">
                              <span className="text-slate-400">রাউটিং নম্বর:</span>
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-slate-200">
                                  {activeMethodConfig.bankRoutingNumber}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(activeMethodConfig.bankRoutingNumber || '', 'routingNumber')}
                                  className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer"
                                >
                                  {copiedKey === 'routingNumber' ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        {formatPaymentInstructionText(
                          activeMethodConfig.method,
                          activeMethodConfig.accountType,
                          activeMethodConfig.nameBn,
                          isBank
                        )}
                      </p>
                    </div>

                    {/* Sender Mobile / Account Field */}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {isBank
                          ? 'আপনার প্রেরক ব্যাংক অ্যাকাউন্ট নম্বর বা নাম *:'
                          : 'মোবাইল নম্বর *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={senderMobile}
                        onChange={(e) => setSenderMobile(e.target.value)}
                        placeholder={
                          isBank
                            ? 'যেমন: 151.110.XXXXXX অথবা অ্যাকাউন্ট হোল্ডারের নাম'
                            : 'যেমন: 017XXXXXXXX'
                        }
                        className="w-full px-3 py-1.5 rounded border border-slate-300 bg-white font-mono text-xs"
                      />
                    </div>

                    {/* Transaction ID Field */}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Transaction ID (TrxID) *
                      </label>
                      <input
                        type="text"
                        required
                        value={manualTrxId}
                        onChange={(e) => setManualTrxId(e.target.value.toUpperCase())}
                        placeholder="যেমন: BL982341..."
                        className="w-full px-3 py-1.5 rounded border border-slate-300 bg-white font-mono text-xs uppercase"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={processingPayment || !manualTrxId.trim() || !senderMobile.trim()}
                      onClick={handleExecutePayment}
                      className="w-full py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                    >
                      {processingPayment && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>পেমেন্ট তথ্য জমা দিন (যাচাইয়ের জন্য পাঠান)</span>
                    </button>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      ) : (
        /* STATE 3: ADMIN APPROVED / CONFIRMED (or any non-Pending status / 100% Paid):
           Entire Payment Section is hidden; show only a simple status message. */
        <div
          data-testid="payment-closed-status-message"
          className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs text-slate-800 text-xs font-semibold flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            {!paymentVisibility.isOrderPending
              ? 'আপনার অর্ডারটি অনুমোদিত হয়েছে। নতুন পেমেন্টের অপশন বন্ধ রয়েছে।'
              : 'এই অর্ডারের সম্পূর্ণ পেমেন্ট (১০০%) পরিশোধিত রয়েছে।'}
          </span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DIRECTLY BELOW PAYMENT SECTION:                                           */}
      {/* 2. ORDER ID                                                               */}
      {/* 3. CUSTOMER NAME                                                          */}
      {/* 4. CUSTOMER MOBILE NUMBER                                                 */}
      {/* 5. COMPLETE CUSTOMER DELIVERY ADDRESS (ALL SAVED FIELDS & VILLAGE/DETAIL) */}
      {/* 6. ORDERED PRODUCT INFORMATION (LEFT THUMBNAIL, NAME, SKU, VARIANT, QTY,  */}
      {/*    RESELLER SELLING PRICE)                                                */}
      {/* ========================================================================= */}
      <div
        data-testid="reseller-order-core-details-card"
        className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-5"
      >
        {/* 2. Order ID, 3. Customer Name, 4. Customer Mobile, 5. Complete Delivery Address */}
        <div className="space-y-3 border-b border-slate-200 pb-4">
          {/* 2. Order ID */}
          <div
            data-testid="order-details-order-id"
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm">
              <span className="text-slate-500 font-semibold w-24 shrink-0">Order ID</span>
              <span className="text-slate-400">:</span>
              <strong className="font-mono text-slate-900 font-black text-sm">
                {order.orderId}
              </strong>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded border text-[11px] font-bold ${statusInfo.badgeClass}`}
              >
                {statusInfo.labelBn} ({statusInfo.labelEn})
              </span>
              <span className="text-[11px] text-slate-500 font-mono">
                {formatDateTimeBn(order.createdAt)}
              </span>
            </div>
          </div>

          {/* 3. Customer Name */}
          <div
            data-testid="order-details-customer-name"
            className="flex items-start gap-2 text-xs sm:text-sm"
          >
            <span className="text-slate-500 font-semibold w-24 shrink-0">Name</span>
            <span className="text-slate-400">:</span>
            <strong className="text-slate-900 font-bold">{order.customerFullName}</strong>
          </div>

          {/* 4. Customer Mobile Number */}
          <div
            data-testid="order-details-customer-mobile"
            className="flex items-start gap-2 text-xs sm:text-sm"
          >
            <span className="text-slate-500 font-semibold w-24 shrink-0">Mobile</span>
            <span className="text-slate-400">:</span>
            <strong className="font-mono text-slate-900 font-bold">
              {order.customerMobile}
            </strong>
          </div>

          {/* 5. Complete Customer Delivery Address (Every saved address field, village & detailed address) */}
          <div
            data-testid="order-details-customer-address"
            className="space-y-2.5 pt-0.5"
          >
            <div className="flex items-start gap-2 text-xs sm:text-sm">
              <span className="text-slate-500 font-semibold w-24 shrink-0">Address</span>
              <span className="text-slate-400">:</span>
              <span className="text-slate-900 font-semibold leading-relaxed">
                {completeFormattedAddress}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <div>
                <span className="text-slate-500">জেলা (District): </span>
                <strong className="text-slate-900">{order.district || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-500">থানা / উপজেলা (Thana/Upazila): </span>
                <strong className="text-slate-900">
                  {order.customerThana || order.area || '—'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">গ্রাম / এলাকা (Village/Area): </span>
                <strong className="text-slate-900">
                  {order.villageArea || 'উল্লেখ নেই'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">ডেলিভারি জোন (Zone): </span>
                <strong className="text-slate-900">
                  {order.deliveryZone === 'inside_dhaka'
                    ? 'ঢাকার ভেতরে (Inside Dhaka)'
                    : 'ঢাকার বাইরে (Outside Dhaka)'}
                </strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-500">বিস্তারিত ঠিকানা (Detailed Address): </span>
                <strong className="text-slate-900">{order.deliveryAddress || '—'}</strong>
              </div>
              {(order.deliveryInstructions || order.orderNotes) && (
                <div className="sm:col-span-2 pt-1 border-t border-slate-200/80">
                  <span className="text-slate-500">ডেলিভারি নির্দেশনা (Notes): </span>
                  <span className="text-slate-800 font-medium">
                    {order.deliveryInstructions || order.orderNotes}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs sm:text-sm pt-0.5">
              <span className="text-slate-500 font-semibold w-24 shrink-0">COD TK</span>
              <span className="text-slate-400">:</span>
              <strong className="font-mono text-pink-600 font-black text-sm">
                {order.dueAmountOnDeliveryBdt ??
                  Math.max(
                    0,
                    order.customerPayableTotalBdt - (order.advancePaidAmountBdt ?? 0)
                  )}
              </strong>
            </div>
          </div>
        </div>

        {/* 6. Ordered Product Information (Thumbnail on LEFT, Name, SKU, Variant, Qty, Selling Price) */}
        <div data-testid="order-details-product-info" className="space-y-3">
          <h4 className="font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
            <Package className="w-4 h-4 text-[#064E3B]" />
            <span>অর্ডারকৃত পণ্যের বিবরণ (Ordered Product Information)</span>
          </h4>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                  <th className="py-2.5 px-3 w-20">Image</th>
                  <th className="py-2.5 px-3">Product_Info</th>
                  <th className="py-2.5 px-3 text-right w-28">কোম্পানি মূল্য</th>
                  <th className="py-2.5 px-3 text-right w-32">রিসেলার বিক্রয়মূল্য</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {orderedItemsList.map((item, idx) => {
                  const resolvedImg = resolveOrderItemProductImage({ item, order });
                  const variantLabel = formatSelectedVariant(item);
                  const unitBasePrice =
                    item.basePricePerUnitBdt || order.basePricePerUnitBdt || 0;
                  const unitSellingPrice =
                    item.sellingPricePerUnitBdt || order.sellingPricePerUnitBdt || 0;
                  const lineBaseTotal = unitBasePrice * item.quantity;
                  const lineSellingTotal =
                    item.itemTotalBdt || unitSellingPrice * item.quantity;
                  const skuCode =
                    item.productSku ||
                    item.productSKU ||
                    order.productSkuSnapshot ||
                    order.productSKU ||
                    'N/A';

                  return (
                    <tr key={`${item.productId}-${idx}`} className="bg-white">
                      {/* Actual product image as a small thumbnail on the LEFT */}
                      <td className="py-3 px-3 align-middle">
                        <div className="w-16 h-16 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center shrink-0">
                          {resolvedImg.source !== 'unavailable' ? (
                            <img
                              src={resolvedImg.imageUrl}
                              alt={item.productName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Package className="w-6 h-6 text-slate-400" />
                          )}
                        </div>
                      </td>

                      {/* Product Name, Product ID, SKU/Code, Size/Color/Variant, Quantity */}
                      <td className="py-3 px-3 align-middle space-y-1">
                        <div className="font-bold text-slate-900 text-xs sm:text-sm">
                          {item.productName || order.productNameSnapshot}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-slate-600 font-mono text-[11px]">
                          <span>
                            ID:{' '}
                            <strong className="text-slate-800">
                              {item.productId || order.productId}
                            </strong>
                          </span>
                          <span>·</span>
                          <span>
                            SKU: <strong className="text-slate-900">{skuCode}</strong>
                          </span>
                        </div>
                        <div className="text-slate-600 text-[11px]">
                          {item.selectedColor && (
                            <span>
                              রঙ (Color):{' '}
                              <strong className="text-slate-900">{item.selectedColor}</strong>
                            </span>
                          )}
                          {item.selectedSize && (
                            <span>
                              {item.selectedColor ? ' · ' : ''}সাইজ (Size):{' '}
                              <strong className="text-slate-900">{item.selectedSize}</strong>
                            </span>
                          )}
                          {variantLabel &&
                            variantLabel !==
                              `${item.selectedColor || ''} / ${item.selectedSize || ''}` && (
                              <span> · {variantLabel}</span>
                            )}
                        </div>
                        <div className="text-slate-700 font-mono text-[11px]">
                          পরিমাণ (Qty): <strong>{item.quantity} পিস</strong>
                        </div>
                      </td>

                      {/* Company Base Price */}
                      <td className="py-3 px-3 align-middle text-right font-mono">
                        <div className="font-semibold text-slate-700 text-xs sm:text-sm">
                          ৳{lineBaseTotal}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          (৳{unitBasePrice}/পিস)
                        </div>
                      </td>

                      {/* Reseller Selling Price */}
                      <td className="py-3 px-3 align-middle text-right font-mono">
                        <div className="font-black text-pink-600 text-xs sm:text-sm">
                          ৳{lineSellingTotal}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          (৳{unitSellingPrice}/পিস)
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Recorded Payment History & Financial Breakdown */}
          <div
            data-testid="recorded-payment-history-summary"
            className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pb-2 border-b border-slate-200">
              <div>
                <span className="text-slate-500 block text-[11px]">পেমেন্ট স্ট্যাটাস:</span>
                <strong className="text-slate-900">
                  {order.paymentStatus === 'paid' || order.paymentStatus === 'verified'
                    ? 'পরিশোধিত (Paid)'
                    : order.paymentStatus === 'pending_verification'
                      ? 'ভেরিফিকেশন পেন্ডিং'
                      : order.paymentStatus === 'refunded'
                        ? 'রিফান্ডকৃত (Refunded)'
                        : 'ক্যাশ অন ডেলিভারি (COD)'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">ডেলিভারি চার্জ পেমেন্ট:</span>
                <strong className="text-emerald-800">
                  {paymentVisibility.isDeliveryChargePaid
                    ? 'পরিশোধিত ✓'
                    : order.deliveryChargePaymentStatus === 'pending_verification'
                      ? '⏳ ভেরিফিকেশন পেন্ডিং'
                      : 'অপরিশোধিত'}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">পরিশোধিত অগ্রিম:</span>
                <strong className="font-mono text-emerald-900">
                  {formatBdtPrice(order.advancePaidAmountBdt ?? 0)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">ডেলিভারিতে বকেয়া (COD):</span>
                <strong className="font-mono text-pink-600">
                  {formatBdtPrice(
                    order.dueAmountOnDeliveryBdt ??
                      Math.max(
                        0,
                        order.customerPayableTotalBdt - (order.advancePaidAmountBdt ?? 0)
                      )
                  )}
                </strong>
              </div>
            </div>

            {(() => {
              const settlementPreview = calculateOrderProfitSettlementBreakdown(order, 0);
              const applicableCourierFee = resolveApplicableDeliveryChargeBdt(order);
              const isPrepaid = isOrderDeliveryChargePrepaid(order);
              const customerCollected =
                typeof order.customerDeliveryChargeCollected === 'boolean'
                  ? order.customerDeliveryChargeCollected
                  : order.deliveryChargePayer === 'reseller';
              const recordedDeduction =
                typeof order.deliveryChargeDeductedFromProfitBdt === 'number'
                  ? order.deliveryChargeDeductedFromProfitBdt
                  : settlementPreview.deliveryChargeDeductionBdt;
              const recordedNetCredit =
                typeof order.netProfitCreditedBdt === 'number'
                  ? order.netProfitCreditedBdt
                  : settlementPreview.profitAfterDeliveryDeductionBdt;

              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span>
                      কাস্টমার থেকে ডেলিভারি চার্জ নেওয়া:{' '}
                      <strong className="text-slate-900">
                        {customerCollected ? 'হ্যাঁ — নিয়েছি' : 'না — নেইনি'}
                      </strong>
                    </span>
                    <span>
                      কুরিয়ার ডেলিভারি চার্জ:{' '}
                      <strong className="font-mono text-slate-900">
                        {formatBdtPrice(applicableCourierFee)}
                      </strong>
                    </span>
                    <span>
                      সর্বমোট অর্ডার অ্যামাউন্ট:{' '}
                      <strong className="font-mono text-[#064E3B]">
                        {formatBdtPrice(order.customerPayableTotalBdt)}
                      </strong>
                    </span>
                  </div>

                  <div className="pt-2 border-t border-slate-200/80 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500 block">মূল্য:</span>
                      <strong className="font-mono text-slate-900">
                        {formatBdtPrice(
                          order.productBaseCostBdt ||
                            order.basePricePerUnitBdt * Math.max(1, order.quantity)
                        )}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">রিসেলার গ্রস লাভ:</span>
                      <strong className="font-mono text-slate-900">
                        {formatBdtPrice(settlementPreview.grossProfitBdt)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">লাভ থেকে ডেলিভারি কর্তন:</span>
                      <strong
                        className={`font-mono ${
                          recordedDeduction > 0 ? 'text-orange-700' : 'text-slate-700'
                        }`}
                      >
                        {settlementPreview.grossProfitBdt <= 0
                          ? '৳০'
                          : isPrepaid
                            ? '৳০ (অগ্রিম পরিশোধিত)'
                            : `-${formatBdtPrice(recordedDeduction)}`}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">নিট ওয়ালেট প্রফিট ক্রেডিট:</span>
                      <strong className="font-mono text-emerald-800">
                        {formatBdtPrice(recordedNetCredit)}
                      </strong>
                    </div>
                  </div>
                </>
              );
            })()}

            {order.deliveryChargeTransactionId && (
              <div className="pt-1.5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>
                  পেমেন্ট মাধ্যম:{' '}
                  <strong className="uppercase text-slate-900">
                    {order.deliveryChargePaymentMethod || order.paymentMethod || 'N/A'}
                  </strong>
                </span>
                <span>
                  TrxID:{' '}
                  <strong className="font-mono text-slate-900">
                    {order.deliveryChargeTransactionId}
                  </strong>
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 7. COURIER TRACKING SECTION                                               */}
      {/* ========================================================================= */}
      <div
        data-testid="order-details-courier-tracking"
        className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <h4 className="font-bold text-purple-900 text-sm flex items-center gap-1.5">
            <Truck className="w-4 h-4 text-purple-700" />
            <span>কুরিয়ার ট্র্যাকিং (Courier Tracking)</span>
          </h4>
          {order.courierName && (
            <span className="font-bold text-xs text-emerald-900 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-300 self-start sm:self-auto">
              {order.courierName}
            </span>
          )}
        </div>

        {(order.courierName || order.trackingNumber || order.trackingCode || order.consignmentId) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <div>
              <span className="text-slate-500">কুরিয়ার সার্ভিস: </span>
              <strong className="text-slate-900">
                {order.courierName || order.courierProvider || 'নির্ধারিত'}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">ট্র্যাকিং কোড / কনসাইনমেন্ট আইডি: </span>
              <strong className="font-mono text-slate-900">
                {order.trackingNumber || order.trackingCode || order.consignmentId || '—'}
              </strong>
            </div>
          </div>
        )}

        {normalizedTrackingUrl ? (
          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <span className="text-[11px] font-semibold text-emerald-900 block">
                লাইভ কুরিয়ার ট্র্যাকিং লিংক:
              </span>
              <a
                href={normalizedTrackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-xs text-emerald-800 hover:underline break-all block"
              >
                {normalizedTrackingUrl}
              </a>
            </div>
            <a
              href={normalizedTrackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="courier-tracking-external-link"
              className="px-4 py-2 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0 shadow-xs"
            >
              <span>কুরিয়ার ওয়েবসাইটে পার্সেল ট্র্যাক করুন</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        ) : (
          <div
            data-testid="courier-tracking-empty-message"
            className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-center text-slate-600 font-medium text-xs"
          >
            পার্সেল ট্র্যাকিং লিংকটি অল্প কিছুক্ষণের মধ্যেই আপডেট হবে।
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 8. ORDER STATUS TIMELINE AND NOTICE                                       */}
      {/* ========================================================================= */}
      <div
        data-testid="order-details-timeline-section"
        className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4"
      >
        <div className="border-b border-slate-100 pb-2.5 text-center sm:text-left">
          <h4 className="font-bold text-purple-900 text-sm sm:text-base">
            Delivery Status Details — অর্ডার স্ট্যাটাস টাইমলাইন ও নোটিশ
          </h4>
        </div>

        {/* Notice / Instructions Banner */}
        {(order.adminInternalNotes ||
          order.paymentVerificationNote ||
          order.cancelReason ||
          order.returnReason) && (
          <div
            data-testid="order-details-admin-notice"
            className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-1 text-xs"
          >
            <div className="font-bold flex items-center gap-1.5 text-amber-900">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>গুরুত্বপূর্ণ নোটিশ ও নির্দেশনা:</span>
            </div>
            {order.adminInternalNotes && (
              <p className="leading-relaxed">{order.adminInternalNotes}</p>
            )}
            {order.paymentVerificationNote && (
              <p className="leading-relaxed">
                পেমেন্ট নোট: {order.paymentVerificationNote}
              </p>
            )}
            {order.cancelReason && (
              <p className="leading-relaxed text-rose-900 font-semibold">
                বাতিলের কারণ: &ldquo;{order.cancelReason}&rdquo;
              </p>
            )}
            {order.returnReason && (
              <p className="leading-relaxed text-amber-900 font-semibold">
                রিটার্নের কারণ: &ldquo;{order.returnReason}&rdquo;
              </p>
            )}
          </div>
        )}

        {/* Lifecycle Stages Timeline (Pending -> Confirmed/Approved -> Processing -> Shipped -> Out for Delivery -> Delivered + Returned/Cancelled) */}
        <div className="space-y-3 pt-1">
          {loadingHistory ? (
            <div className="flex items-center gap-2 text-slate-500 py-3">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>স্ট্যাটাস টাইমলাইন লোড হচ্ছে...</span>
            </div>
          ) : (
            <ol className="space-y-3">
              {timelineStages.map((st) => (
                <li
                  key={st.key}
                  className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4"
                >
                  <div className="sm:w-44 shrink-0 sm:text-right text-[11px] font-mono text-slate-500 pt-1">
                    {st.timestamp || '—'}
                  </div>
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <div className="flex flex-col items-center pt-1 shrink-0">
                      <span
                        className={`w-3.5 h-3.5 rounded-full border-2 ${
                          st.isCurrent
                            ? 'bg-emerald-600 border-emerald-600 ring-4 ring-emerald-100'
                            : st.isReached
                              ? 'bg-[#064E3B] border-[#064E3B]'
                              : 'bg-white border-slate-300'
                        }`}
                      />
                    </div>
                    <div
                      className={`flex-1 p-3 rounded-xl border ${
                        st.isCurrent
                          ? 'bg-emerald-50/70 border-emerald-300 text-slate-900'
                          : st.isReached
                            ? 'bg-indigo-50/40 border-indigo-100 text-slate-800'
                            : 'bg-slate-50/70 border-slate-200/80 text-slate-400'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-xs">{st.labelBn}</span>
                        {st.isCurrent && (
                          <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                            বর্তমান স্ট্যাটাস
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] mt-1 leading-relaxed">
                        <strong className="text-emerald-800">
                          {st.actorRole === 'customer_reseller' ? 'Seller » ' : 'Admin » '}
                        </strong>
                        {st.note}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* Chronological Event Log from Firestore statusHistory (when additional Admin/Seller updates exist) */}
        {historyEvents.length > 0 && (
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <span className="font-bold text-slate-800 text-xs block">
              বিস্তারিত স্ট্যাটাস লগ ও অ্যাডমিন নির্দেশনা (Recorded Status Events):
            </span>
            <ol className="space-y-2 border-l-2 border-indigo-400/60 pl-3.5 ml-1">
              {historyEvents.map((ev) => (
                <li key={ev.eventId} className="space-y-0.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {STATUS_META[ev.status]?.labelBn || ev.status} (
                      {STATUS_META[ev.status]?.labelEn || ev.status})
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {formatDateTimeBn(ev.createdAt)}
                    </span>
                  </div>
                  <p className="text-slate-700 leading-relaxed">
                    <strong className="text-emerald-700">
                      {ev.actorRole === 'admin' ? 'Admin » ' : 'Seller » '}
                    </strong>
                    {ev.note}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* Return Request (Eligible on Delivered) */}
        {order.status === 'delivered' && order.returnRequestStatus === 'none' && (
          <div className="pt-2 border-t border-slate-100">
            {!showReturnForm ? (
              <button
                type="button"
                onClick={() => setShowReturnForm(true)}
                className="px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>পণ্য রিটার্ন অনুরোধ করুন</span>
              </button>
            ) : (
              <form
                onSubmit={handleReturnSubmit}
                className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-2"
              >
                <label className="block font-bold text-amber-950">
                  রিটার্ন করার কারণ লিখুন *:
                </label>
                <textarea
                  rows={2}
                  required
                  value={returnReasonInput}
                  onChange={(e) => setReturnReasonInput(e.target.value)}
                  placeholder="পণ্যের কোনো ত্রুটি থাকলে বিস্তারিত লিখুন..."
                  className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs text-slate-900"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowReturnForm(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={submittingReturn}
                    className="px-4 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold"
                  >
                    {submittingReturn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>রিটার্ন অনুরোধ জমা দিন</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const LANGUAGE_STORAGE_KEY = 'alfatiha_lang_bn_enabled';

function useBanglaLanguage(defaultBn = true): boolean {
  const [isBn, setIsBn] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      return saved === null ? defaultBn : saved === 'true';
    } catch {
      return defaultBn;
    }
  });

  useEffect(() => {
    const onLangChange = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setIsBn(custom.detail);
      }
    };
    window.addEventListener('alfatiha-language-change', onLangChange);
    return () => window.removeEventListener('alfatiha-language-change', onLangChange);
  }, []);

  return isBn;
}

export type ResellerOrderTab =
  | 'order_list'
  | 'order_report'
  | 'sales_dashboard'
  | 'active_orders';

export interface OrdersPageProps {
  authSession: AuthSessionState;
  orders: OrderRecord[];
  ordersLoading: boolean;
  freelancingOrders?: FreelancingOrderRecord[];
  freelancingOrdersLoading?: boolean;
  freelancingItems?: FreelancingItem[];
  defaultOrderScope?: 'dropshipping' | 'freelancing';
  storeSettings: StoreSettingsConfig;
  onNavigate: (path: KnownRoutePath) => void;
  siteContent?: SiteContentRecord;
  defaultTab?: ResellerOrderTab;
}

interface ProductBreakdownItem {
  key: string;
  productId: string;
  productName: string;
  sku: string;
  selectedColor?: string;
  selectedSize?: string;
  thumbnailUrl: string;
  totalOrderedUnits: number;
  deliveredUnits: number;
  returnedUnits: number;
  settledProfitBdt: number;
}

export const ResellerOrderManagementContainer: React.FC<OrdersPageProps> = ({
  authSession,
  orders,
  ordersLoading,
  freelancingOrders = [],
  freelancingOrdersLoading = false,
  freelancingItems = [],
  defaultOrderScope,
  storeSettings,
  onNavigate,
  defaultTab = 'order_list',
}) => {
  const isBn = useBanglaLanguage(true);
  const [currentTab, setCurrentTab] = useState<ResellerOrderTab>(defaultTab);
  const [orderScope, setOrderScope] = useState<'dropshipping' | 'freelancing' | 'stg'>(() => {
    try {
      const requested = window.sessionStorage.getItem('alfatiha_orders_scope');
      if (requested === 'freelancing' || requested === 'dropshipping' || requested === 'stg') {
        window.sessionStorage.removeItem('alfatiha_orders_scope');
        return requested;
      }
    } catch {
      // Ignore sessionStorage error
    }
    return defaultOrderScope || 'dropshipping';
  });
  const [activeStgHistoryProject, setActiveStgHistoryProject] =
    useState<StgProjectId>('stg_regular');
  const [userStgOrders, setUserStgOrders] = useState<StgOrderRecord[]>([]);
  const manualScopeChoiceRef = React.useRef(Boolean(defaultOrderScope));
  const [initialFreelancingOpenOrderId, setInitialFreelancingOpenOrderId] = useState<string | null>(
    () => {
      try {
        const targetId = window.sessionStorage.getItem('alfatiha_open_freelancing_order_id');
        if (targetId) {
          window.sessionStorage.removeItem('alfatiha_open_freelancing_order_id');
          return targetId;
        }
      } catch {
        // Ignore sessionStorage error
      }
      return null;
    }
  );

  useEffect(() => {
    const unsub = subscribeToUserStgOrders(authSession.uid, (stgList) => {
      setUserStgOrders(stgList);
    });
    return () => unsub();
  }, [authSession.uid]);

  useEffect(() => {
    if (manualScopeChoiceRef.current) return;
    if (!ordersLoading && orders.length === 0) {
      if (freelancingOrders.length > 0 && orderScope !== 'freelancing') {
        setOrderScope('freelancing');
      } else if (
        freelancingOrders.length === 0 &&
        userStgOrders.length > 0 &&
        orderScope !== 'stg'
      ) {
        setOrderScope('stg');
      }
    }
  }, [ordersLoading, orders.length, freelancingOrders.length, userStgOrders.length, orderScope]);

  // Sync if defaultTab prop changes (e.g. navigation between /active-orders and /order-history)
  useEffect(() => {
    if (defaultTab) {
      setCurrentTab(defaultTab);
    }
  }, [defaultTab]);

  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);

  // Tab 1 (Order List) states
  const [orderListStatusFilter, setOrderListStatusFilter] = useState<
    'all' | OrderLifecycleStatus
  >('all');
  const [orderListSearch, setOrderListSearch] = useState('');

  // Tab 4 (Active Orders) states
  const [activeStatusFilter, setActiveStatusFilter] = useState<
    'all_active' | 'pending' | 'confirmed' | 'processing' | 'shipped' | 'out_for_delivery'
  >('all_active');
  const [activeSearch, setActiveSearch] = useState('');

  // Tab 2 (Order Report) states
  const [reportMode, setReportMode] = useState<
    'daily' | 'monthly' | 'yearly' | 'custom'
  >('daily');
  const [reportDay, setReportDay] = useState<string>(() => getBangladeshTodayDateString());
  const [reportYear, setReportYear] = useState<number>(() =>
    getBangladeshYear(new Date().toISOString())
  );
  const [reportMonth, setReportMonth] = useState<number>(() =>
    getBangladeshMonth(new Date().toISOString())
  );
  const [reportCustomStart, setReportCustomStart] = useState<string>(() =>
    getBangladeshNDaysAgoDateString(7)
  );
  const [reportCustomEnd, setReportCustomEnd] = useState<string>(() =>
    getBangladeshTodayDateString()
  );

  const isAuthenticatedUser =
    authSession.isAuthenticated &&
    !authSession.isTemporaryDemoState &&
    !!authSession.uid;

  // Complete orders list (all statuses)
  const completeOrdersList = useMemo(
    () => filterCompleteOrderHistoryList(orders),
    [orders]
  );

  // Running orders only (excludes Delivered, Cancelled, and Returned)
  const allRunningOrders = useMemo(
    () => filterActiveRunningOrders(orders),
    [orders]
  );

  // Handle deep-link open order ID from notifications / session
  useEffect(() => {
    if (orders.length === 0) return;
    try {
      const targetId = sessionStorage.getItem('alfatiha_open_order_id');
      if (targetId) {
        const match = orders.find((o) => o.orderId === targetId);
        if (match) {
          sessionStorage.removeItem('alfatiha_open_order_id');
          setSelectedOrder(match);
        }
      }
    } catch {
      // Ignore sessionStorage error
    }
  }, [orders]);

  // Keep live selected order fresh
  const liveSelectedOrder = useMemo(() => {
    if (!selectedOrder) return null;
    return orders.find((o) => o.orderId === selectedOrder.orderId) || selectedOrder;
  }, [selectedOrder, orders]);

  // If in Active Orders tab, auto-close modal if order is no longer running
  useEffect(() => {
    if (currentTab === 'active_orders' && selectedOrder) {
      const latest = orders.find((o) => o.orderId === selectedOrder.orderId);
      if (latest && !isActiveRunningOrder(latest)) {
        setSelectedOrder(null);
      }
    }
  }, [currentTab, orders, selectedOrder]);

  // -------------------------
  // TAB 1: Filtered Order List
  // -------------------------
  const filteredOrderList = useMemo(() => {
    return completeOrdersList.filter((o) => {
      const normalizedStatus = normalizeOrderLifecycleStatus(o.status);
      if (orderListStatusFilter !== 'all') {
        if (orderListStatusFilter === 'confirmed') {
          if (
            normalizedStatus !== 'confirmed' &&
            normalizedStatus !== 'approved'
          ) {
            return false;
          }
        } else if (normalizedStatus !== orderListStatusFilter) {
          return false;
        }
      }
      if (orderListSearch.trim()) {
        const q = orderListSearch.trim().toLowerCase();
        const matchesId = o.orderId.toLowerCase().includes(q);
        const matchesName = o.productNameSnapshot.toLowerCase().includes(q);
        const matchesCustomer = o.customerFullName.toLowerCase().includes(q);
        const matchesPhone = (o.customerMobile || '').toLowerCase().includes(q);
        const matchesDistrict = (o.district || '').toLowerCase().includes(q);
        const matchesSku = (o.productSkuSnapshot || '').toLowerCase().includes(q);
        if (
          !matchesId &&
          !matchesName &&
          !matchesCustomer &&
          !matchesPhone &&
          !matchesDistrict &&
          !matchesSku
        ) {
          return false;
        }
      }
      return true;
    });
  }, [completeOrdersList, orderListStatusFilter, orderListSearch]);

  // -------------------------
  // TAB 4: Filtered Active Orders
  // -------------------------
  const filteredActiveOrders = useMemo(() => {
    return allRunningOrders.filter((o) => {
      const normalizedStatus = normalizeOrderLifecycleStatus(o.status);
      if (activeStatusFilter !== 'all_active') {
        if (activeStatusFilter === 'confirmed') {
          if (
            normalizedStatus !== 'confirmed' &&
            normalizedStatus !== 'approved'
          ) {
            return false;
          }
        } else if (normalizedStatus !== activeStatusFilter) {
          return false;
        }
      }
      if (activeSearch.trim()) {
        const q = activeSearch.trim().toLowerCase();
        const matchesId = o.orderId.toLowerCase().includes(q);
        const matchesName = o.productNameSnapshot.toLowerCase().includes(q);
        const matchesCustomer = o.customerFullName.toLowerCase().includes(q);
        const matchesPhone = (o.customerMobile || '').toLowerCase().includes(q);
        if (!matchesId && !matchesName && !matchesCustomer && !matchesPhone) {
          return false;
        }
      }
      return true;
    });
  }, [allRunningOrders, activeStatusFilter, activeSearch]);

  // -------------------------
  // TAB 2: Filtered Order Report
  // -------------------------
  const reportOrders = useMemo(() => {
    return completeOrdersList.filter((o) => {
      if (reportMode === 'daily') {
        return isOrderOnBstDay(o.createdAt, reportDay);
      } else if (reportMode === 'monthly') {
        return isOrderInBstMonth(o.createdAt, reportYear, reportMonth);
      } else if (reportMode === 'yearly') {
        return isOrderInBstYear(o.createdAt, reportYear);
      } else {
        return isOrderInBstDateRange(o.createdAt, reportCustomStart, reportCustomEnd);
      }
    });
  }, [
    completeOrdersList,
    reportMode,
    reportDay,
    reportYear,
    reportMonth,
    reportCustomStart,
    reportCustomEnd,
  ]);

  const reportMetrics = useMemo(() => {
    let deliveredCount = 0;
    let returnedCount = 0;
    let cancelledCount = 0;
    let inProgressCount = 0;
    let totalDeliveredSalesVolumeBdt = 0;
    let actualSettledResellerProfitBdt = 0;

    reportOrders.forEach((o) => {
      const normalized = normalizeOrderLifecycleStatus(o.status);
      const summary = getOrderFinancialSummary(o);

      if (normalized === 'delivered') {
        deliveredCount += 1;
        totalDeliveredSalesVolumeBdt += o.customerPayableTotalBdt || 0;
        // Strictly only delivered orders contribute to settled profit
        actualSettledResellerProfitBdt += summary.actualSettledProfitBdt;
      } else if (normalized === 'returned') {
        returnedCount += 1;
      } else if (normalized === 'cancelled') {
        cancelledCount += 1;
      } else {
        inProgressCount += 1;
      }
    });

    return {
      totalOrders: reportOrders.length,
      deliveredCount,
      returnedCount,
      cancelledCount,
      inProgressCount,
      totalDeliveredSalesVolumeBdt,
      actualSettledResellerProfitBdt,
    };
  }, [reportOrders]);

  // Product-wise breakdown for Order Report
  const productWiseBreakdown = useMemo(() => {
    const map = new Map<string, ProductBreakdownItem>();

    reportOrders.forEach((o) => {
      const summary = getOrderFinancialSummary(o);
      const isDelivered = normalizeOrderLifecycleStatus(o.status) === 'delivered';
      const isReturned = normalizeOrderLifecycleStatus(o.status) === 'returned';

      if (o.cartItems && o.cartItems.length > 0) {
        const itemCount = o.cartItems.length;
        o.cartItems.forEach((ci) => {
          const key = `${ci.productId}_${ci.selectedColor || ''}_${ci.selectedSize || ''}`;
          const existing = map.get(key);
          const resolvedImg = resolveOrderItemProductImage({ item: ci, order: o });
          const sku = ci.productSku || ci.productSKU || o.productSkuSnapshot || 'N/A';

          // Reseller settled profit share for this line item in delivered orders
          const lineProfitShare = isDelivered
            ? summary.actualSettledProfitBdt / (itemCount || 1)
            : 0;

          if (existing) {
            existing.totalOrderedUnits += ci.quantity;
            if (isDelivered) existing.deliveredUnits += ci.quantity;
            if (isReturned) existing.returnedUnits += ci.quantity;
            existing.settledProfitBdt += lineProfitShare;
          } else {
            map.set(key, {
              key,
              productId: ci.productId,
              productName: ci.productName || o.productNameSnapshot,
              sku,
              selectedColor: ci.selectedColor,
              selectedSize: ci.selectedSize,
              thumbnailUrl: resolvedImg.imageUrl,
              totalOrderedUnits: ci.quantity,
              deliveredUnits: isDelivered ? ci.quantity : 0,
              returnedUnits: isReturned ? ci.quantity : 0,
              settledProfitBdt: lineProfitShare,
            });
          }
        });
      } else {
        const key = `${o.productId}_single`;
        const existing = map.get(key);
        const resolvedImg = resolveOrderItemProductImage({ order: o });
        const sku = o.productSkuSnapshot || o.productSKU || 'N/A';
        const lineProfitShare = isDelivered ? summary.actualSettledProfitBdt : 0;

        if (existing) {
          existing.totalOrderedUnits += o.quantity;
          if (isDelivered) existing.deliveredUnits += o.quantity;
          if (isReturned) existing.returnedUnits += o.quantity;
          existing.settledProfitBdt += lineProfitShare;
        } else {
          map.set(key, {
            key,
            productId: o.productId,
            productName: o.productNameSnapshot,
            sku,
            thumbnailUrl: resolvedImg.imageUrl,
            totalOrderedUnits: o.quantity,
            deliveredUnits: isDelivered ? o.quantity : 0,
            returnedUnits: isReturned ? o.quantity : 0,
            settledProfitBdt: lineProfitShare,
          });
        }
      }
    });

    return Array.from(map.values());
  }, [reportOrders]);

  // -------------------------
  // TAB 3: Sales Dashboard 6 Periods Calculation
  // -------------------------
  const salesDashboardData = useMemo(() => {
    const todayBst = getBangladeshTodayDateString();
    const yesterdayBst = getBangladeshYesterdayDateString();
    const last7DaysBst = getBangladeshNDaysAgoDateString(7);
    const last30DaysBst = getBangladeshNDaysAgoDateString(30);
    const last365DaysBst = getBangladeshNDaysAgoDateString(365);

    const computeMetricsForOrders = (orderSubList: OrderRecord[]) => {
      let total = orderSubList.length;
      let delivered = 0;
      let inProgress = 0;
      let returned = 0;
      let cancelled = 0;
      let totalDeliveredSales = 0;
      let actualSettledProfit = 0;

      orderSubList.forEach((o) => {
        const norm = normalizeOrderLifecycleStatus(o.status);
        const fin = getOrderFinancialSummary(o);
        if (norm === 'delivered') {
          delivered += 1;
          totalDeliveredSales += o.customerPayableTotalBdt || 0;
          actualSettledProfit += fin.actualSettledProfitBdt;
        } else if (norm === 'returned') {
          returned += 1;
        } else if (norm === 'cancelled') {
          cancelled += 1;
        } else {
          inProgress += 1;
        }
      });

      const finishedOrders = delivered + returned + cancelled;
      const successRate =
        finishedOrders > 0 ? Math.round((delivered / finishedOrders) * 100) : 0;

      return {
        total,
        delivered,
        inProgress,
        returned,
        cancelled,
        totalDeliveredSales,
        actualSettledProfit,
        successRate,
      };
    };

    const todayOrders = completeOrdersList.filter((o) =>
      isOrderOnBstDay(o.createdAt, todayBst)
    );
    const yesterdayOrders = completeOrdersList.filter((o) =>
      isOrderOnBstDay(o.createdAt, yesterdayBst)
    );
    const last7DaysOrders = completeOrdersList.filter((o) =>
      isOrderInBstDateRange(o.createdAt, last7DaysBst, todayBst)
    );
    const last30DaysOrders = completeOrdersList.filter((o) =>
      isOrderInBstDateRange(o.createdAt, last30DaysBst, todayBst)
    );
    const last1YearOrders = completeOrdersList.filter((o) =>
      isOrderInBstDateRange(o.createdAt, last365DaysBst, todayBst)
    );
    const allTimeOrders = completeOrdersList;

    return [
      {
        id: 'today' as const,
        titleBn: 'আজকের সেলস ও প্রফিট',
        titleEn: "Today's Orders & Profit",
        periodLabel: `${formatBstDateShort(new Date().toISOString())} (BST)`,
        metrics: computeMetricsForOrders(todayOrders),
        onViewReport: () => {
          setReportMode('daily');
          setReportDay(todayBst);
          setCurrentTab('order_report');
        },
      },
      {
        id: 'yesterday' as const,
        titleBn: 'গতকালের সেলস ও প্রফিট',
        titleEn: "Yesterday's Orders & Profit",
        periodLabel: `${yesterdayBst} (BST)`,
        metrics: computeMetricsForOrders(yesterdayOrders),
        onViewReport: () => {
          setReportMode('daily');
          setReportDay(yesterdayBst);
          setCurrentTab('order_report');
        },
      },
      {
        id: 'last_7_days' as const,
        titleBn: 'বিগত ৭ দিনের সেলস ও প্রফিট',
        titleEn: "Last 7 Days' Orders & Profit",
        periodLabel: `${last7DaysBst} — ${todayBst}`,
        metrics: computeMetricsForOrders(last7DaysOrders),
        onViewReport: () => {
          setReportMode('custom');
          setReportCustomStart(last7DaysBst);
          setReportCustomEnd(todayBst);
          setCurrentTab('order_report');
        },
      },
      {
        id: 'last_30_days' as const,
        titleBn: 'বিগত ৩০ দিনের সেলস ও প্রফিট',
        titleEn: "Last 30 Days' Orders & Profit",
        periodLabel: `${last30DaysBst} — ${todayBst}`,
        metrics: computeMetricsForOrders(last30DaysOrders),
        onViewReport: () => {
          setReportMode('custom');
          setReportCustomStart(last30DaysBst);
          setReportCustomEnd(todayBst);
          setCurrentTab('order_report');
        },
      },
      {
        id: 'last_1_year' as const,
        titleBn: 'বিগত ১ বছরের সেলস ও প্রফিট',
        titleEn: "Last 1 Year's Orders & Profit",
        periodLabel: `${last365DaysBst} — ${todayBst}`,
        metrics: computeMetricsForOrders(last1YearOrders),
        onViewReport: () => {
          setReportMode('yearly');
          setReportYear(getBangladeshYear(new Date().toISOString()));
          setCurrentTab('order_report');
        },
      },
      {
        id: 'all_time' as const,
        titleBn: 'সর্বমোট / অল-টাইম সেলস ও প্রফিট',
        titleEn: 'All-Time Orders & Profit',
        periodLabel: 'শুরু থেকে আজ পর্যন্ত',
        metrics: computeMetricsForOrders(allTimeOrders),
        onViewReport: () => {
          setReportMode('yearly');
          setReportYear(getBangladeshYear(new Date().toISOString()));
          setCurrentTab('order_report');
        },
      },
    ];
  }, [completeOrdersList]);

  // Main 4 navigation tabs
  const mainTabs = [
    {
      id: 'order_list' as const,
      labelBn: '১. অর্ডার লিস্ট',
      labelEn: '1. Order List',
      icon: History,
      badgeCount: completeOrdersList.length,
    },
    {
      id: 'order_report' as const,
      labelBn: '২. অর্ডার রিপোর্ট',
      labelEn: '2. Order Report',
      icon: CalendarDays,
    },
    {
      id: 'sales_dashboard' as const,
      labelBn: '৩. সেলস ড্যাশবোর্ড',
      labelEn: '3. Sales Dashboard',
      icon: BarChart3,
    },
    {
      id: 'active_orders' as const,
      labelBn: '৪. অ্যাক্টিভ অর্ডার',
      labelEn: '4. Active Orders',
      icon: Clock,
      badgeCount: allRunningOrders.length,
    },
  ];

  // Helper renderer for a single order card
  const renderOrderCard = (order: OrderRecord, isRunningOnly = false) => {
    const st = STATUS_META[order.status] || STATUS_META.pending;
    const summary = getOrderFinancialSummary(order);
    const resolvedImg = resolveOrderItemProductImage({
      item: order.cartItems?.[0],
      order,
    });

    return (
      <div
        key={order.orderId}
        data-testid={`order-card-${order.orderId}`}
        onClick={() => setSelectedOrder(order)}
        className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 hover:border-emerald-500 hover:shadow-sm transition-all cursor-pointer space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono-price text-xs font-bold text-slate-900 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
              {order.orderId}
            </span>
            <span
              className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${st.badgeClass}`}
            >
              {isBn ? `${st.labelBn} (${st.labelEn})` : st.labelEn}
            </span>
            {order.cancelRequestStatus !== 'none' && (
              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-semibold">
                Cancel: {order.cancelRequestStatus}
              </span>
            )}
            {order.returnRequestStatus !== 'none' && (
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-300 text-[11px] font-semibold">
                Return: {order.returnRequestStatus}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>{formatBstDateTime(order.createdAt)}</span>
          </div>
        </div>

        {/* Product & Variant Thumbnail + Details */}
        <div className="flex items-start gap-3.5">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center shrink-0">
            {resolvedImg.source !== 'unavailable' ? (
              <img
                src={resolvedImg.imageUrl}
                alt={order.productNameSnapshot}
                className="w-full h-full object-cover"
              />
            ) : (
              <Package className="w-6 h-6 text-slate-400" />
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-1">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 line-clamp-1">
              {order.productNameSnapshot}
            </h3>

            {/* Cart Items / Variant tags */}
            {order.cartItems && order.cartItems.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {order.cartItems.map((ci, ciIdx) => (
                  <span
                    key={`${ci.productId}-${ci.selectedColor}-${ciIdx}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 font-semibold"
                  >
                    <span>{ci.productName}</span>
                    {ci.selectedColor && (
                      <>
                        <span>·</span>
                        <b>{ci.selectedColor}</b>
                      </>
                    )}
                    {ci.selectedSize && ci.selectedSize !== 'Standard' && (
                      <span>({ci.selectedSize})</span>
                    )}
                    <span>× {ci.quantity} পিস</span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                পরিমাণ: <strong className="text-slate-800">{order.quantity}টি</strong>
              </p>
            )}

            <p className="text-[11px] sm:text-xs text-slate-600">
              গ্রাহক: <strong className="text-slate-900">{order.customerFullName}</strong>
              {order.district ? ` (${order.district})` : ''} ·{' '}
              <span className="font-mono text-slate-500">{order.customerMobile}</span>
            </p>
          </div>
        </div>

        {/* Pricing & Actual Reseller Profit Row */}
        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-4 text-xs">
            <div>
              <span className="text-[10px] text-slate-400 block font-semibold">
                {isBn ? 'কোম্পানি মূল্য' : 'Company Price'}
              </span>
              <span className="font-mono-price font-bold text-slate-700">
                ৳{summary.orderBasePriceTotal}
              </span>
              <span className="text-[10px] text-slate-400 block font-mono">
                (৳{summary.unitBasePriceBdt}/পিস)
              </span>
            </div>

            <div>
              <span className="text-[10px] text-slate-400 block font-semibold">
                {isBn ? 'রিসেলার বিক্রয়মূল্য' : 'Selling Price'}
              </span>
              <span className="font-mono-price font-bold text-pink-600">
                ৳{summary.orderSellingPriceTotal}
              </span>
              <span className="text-[10px] text-slate-400 block font-mono">
                (৳{summary.unitSellingPriceBdt}/পিস)
              </span>
            </div>

            <div>
              <span className="text-[10px] text-slate-400 block font-semibold">
                {isBn ? 'প্রকৃত রিসেলার প্রফিট' : 'Reseller Profit'}
              </span>
              {summary.isDelivered ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-950 font-mono-price font-extrabold text-xs">
                  <CheckCircle className="w-3 h-3 text-emerald-700" />
                  <span>৳{summary.actualSettledProfitBdt}</span>
                  <span className="text-[10px] font-normal text-emerald-800">
                    ({isBn ? 'সেটেল্ড' : 'Settled'})
                  </span>
                </span>
              ) : summary.isCancelledOrReturned ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono-price font-bold text-xs">
                  <span>৳0</span>
                  <span className="text-[10px] font-normal text-slate-500">
                    ({isBn ? 'বাতিল/রিটার্ন' : 'Void'})
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-950 font-mono-price font-bold text-xs">
                  <Clock className="w-3 h-3 text-amber-700" />
                  <span>৳{summary.expectedNetProfitBdt}</span>
                  <span className="text-[10px] font-normal text-amber-800">
                    ({isBn ? 'সম্ভাব্য' : 'Expected'})
                  </span>
                </span>
              )}
            </div>

            <div>
              <span className="text-[10px] text-slate-400 block font-semibold">
                {isBn ? 'সর্বমোট প্রদেয় (COD)' : 'Customer Payable'}
              </span>
              <span className="font-mono-price font-bold text-[#064E3B]">
                ৳{order.customerPayableTotalBdt}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedOrder(order);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{isBn ? 'বিস্তারিত দেখুন' : 'View Details'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/assets/brand-logo.jpg"
              alt="Al Fatiha Dropshipping Platform"
              className="w-12 h-12 rounded-full object-cover border border-amber-300/60 shrink-0 shadow-xs"
            />
            <div>
              <span className="text-xs text-amber-300 font-semibold">
                {isBn
                  ? 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম · অর্ডার ম্যানেজমেন্ট'
                  : 'Al Fatiha Dropshipping Platform · Order Management'}
              </span>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight mt-0.5">
                {isBn
                  ? currentTab === 'order_list'
                    ? 'অর্ডার লিস্ট (Order List)'
                    : currentTab === 'order_report'
                    ? 'অর্ডার রিপোর্ট (Order Report)'
                    : currentTab === 'sales_dashboard'
                    ? 'সেলস ড্যাশবোর্ড (Sales Dashboard)'
                    : 'অ্যাক্টিভ অর্ডার (Active Orders)'
                  : currentTab === 'order_list'
                  ? 'Order List'
                  : currentTab === 'order_report'
                  ? 'Order Report'
                  : currentTab === 'sales_dashboard'
                  ? 'Sales Dashboard'
                  : 'Active Orders'}
              </h1>
              <p className="text-xs text-emerald-100/85 mt-0.5">
                {isBn
                  ? 'অর্ডার ট্র্যাকিং, সেলস মেট্রিক্স, রিপোর্ট ও প্রফিট সেটেলমেন্ট'
                  : 'Order tracking, sales metrics, reporting & profit settlements'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isBn ? 'হোম পেজ' : 'Home'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/products')}
              className="px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <PackageSearch className="w-3.5 h-3.5" />
              <span>{isBn ? 'সকল প্রোডাক্ট' : 'Products'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Order Category Switcher (Dropshipping vs Digital & Freelancing Orders) */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="orders-scope-dropshipping"
            onClick={() => {
              manualScopeChoiceRef.current = true;
              setOrderScope('dropshipping');
              setSelectedOrder(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
              orderScope === 'dropshipping'
                ? 'bg-[#064E3B] text-white border-[#064E3B] shadow-2xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>{isBn ? 'ড্রপশিপিং অর্ডার' : 'Dropshipping Orders'}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                orderScope === 'dropshipping'
                  ? 'bg-amber-400 text-emerald-950'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {completeOrdersList.length}
            </span>
          </button>

          <button
            type="button"
            data-testid="orders-scope-freelancing"
            onClick={() => {
              manualScopeChoiceRef.current = true;
              setOrderScope('freelancing');
              setSelectedOrder(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
              orderScope === 'freelancing'
                ? 'bg-[#EA580C] text-white border-[#EA580C] shadow-2xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>
              {isBn ? 'ডিজিটাল ও ফ্রিল্যান্সিং অর্ডার' : 'Digital & Freelancing Orders'}
            </span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                orderScope === 'freelancing'
                  ? 'bg-white/25 text-white'
                  : 'bg-orange-100 text-[#EA580C]'
              }`}
            >
              {freelancingOrders.length}
            </span>
          </button>

          <button
            type="button"
            data-testid="orders-scope-stg"
            onClick={() => {
              manualScopeChoiceRef.current = true;
              setOrderScope('stg');
              setSelectedOrder(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
              orderScope === 'stg'
                ? 'bg-[#ffa000] text-white border-[#ffa000] shadow-2xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>{isBn ? 'STG অর্ডার হিস্ট্রি' : 'STG Order History'}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                orderScope === 'stg'
                  ? 'bg-white/25 text-white'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {userStgOrders.length}
            </span>
          </button>
        </div>
      </div>

      {/* 4 Prominent Navigation Tabs (Dropshipping Scope) */}
      {orderScope === 'dropshipping' && (
        <div className="bg-white border-b border-slate-200 sticky top-16 z-20 shadow-xs">
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto py-2.5 no-scrollbar">
              {mainTabs.map((t) => {
                const active = currentTab === t.id;
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCurrentTab(t.id)}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs ring-1 ring-emerald-800'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{isBn ? t.labelBn : t.labelEn}</span>
                    {t.badgeCount !== undefined && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono leading-none ${
                          active
                            ? 'bg-amber-400 text-emerald-950 font-bold'
                            : 'bg-slate-200 text-slate-700 font-semibold'
                        }`}
                      >
                        {t.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {orderScope === 'stg' ? (
        <StgOrderHistoryView
          projectId={activeStgHistoryProject}
          customerUid={authSession.uid}
          ordersOverride={userStgOrders}
          allowProjectSwitch={true}
          onProjectChange={(nextProj) => setActiveStgHistoryProject(nextProj)}
        />
      ) : orderScope === 'freelancing' ? (
        <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5 sm:py-6">
          <FreelancingOrderHistoryPanel
            orders={freelancingOrders}
            ordersLoading={freelancingOrdersLoading}
            catalogItems={freelancingItems}
            isAuthenticated={isAuthenticatedUser}
            isBn={isBn}
            initialOpenOrderId={initialFreelancingOpenOrderId}
            onNavigateToLogin={() => onNavigate('/login')}
            onNavigateToCatalog={() => onNavigate('/services/freelancing')}
          />
        </div>
      ) : liveSelectedOrder ? (
        <OrderDetailsModal
          order={liveSelectedOrder}
          storeSettings={storeSettings}
          onClose={() => setSelectedOrder(null)}
        />
      ) : (
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          {!isAuthenticatedUser ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-xl mx-auto space-y-4">
              <div className="w-12 h-12 rounded-xl bg-amber-100 text-orange-700 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                {isBn
                  ? 'আপনার অর্ডার ও রিপোর্ট দেখতে লগইন করুন'
                  : 'Please Log In to View Orders and Reports'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                {isBn
                  ? 'নিরাপত্তার স্বার্থে প্রত্যেক ব্যবহারকারী শুধুমাত্র নিজের অ্যাকাউন্টের অর্ডার ও সেলস রিপোর্ট দেখতে পারেন।'
                  : 'For security, each reseller can only view their own orders and sales reports.'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="px-5 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
              >
                {isBn ? 'লগইন পেজে যান' : 'Go to Login'}
              </button>
            </div>
          ) : (
            <>
              {/* ========================================================= */}
              {/* TAB 1: ORDER LIST                                         */}
              {/* ========================================================= */}
              {currentTab === 'order_list' && (
                <div className="space-y-4" data-testid="tab-order-list">
                  {/* Status Filters and Search */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 p-1 bg-slate-200/75 rounded-lg overflow-x-auto">
                      {(
                        [
                          { id: 'all', labelBn: 'সকল স্ট্যাটাস', labelEn: 'All' },
                          { id: 'pending', labelBn: 'পেন্ডিং', labelEn: 'Pending' },
                          {
                            id: 'confirmed',
                            labelBn: 'কনফার্মড',
                            labelEn: 'Confirmed',
                          },
                          {
                            id: 'processing',
                            labelBn: 'প্রসেসিং',
                            labelEn: 'Processing',
                          },
                          { id: 'shipped', labelBn: 'শিপড', labelEn: 'Shipped' },
                          {
                            id: 'out_for_delivery',
                            labelBn: 'আউট ফর ডেলিভারি',
                            labelEn: 'Out for Delivery',
                          },
                          {
                            id: 'delivered',
                            labelBn: 'ডেলিভারড',
                            labelEn: 'Delivered',
                          },
                          { id: 'cancelled', labelBn: 'বাতিল', labelEn: 'Cancelled' },
                          { id: 'returned', labelBn: 'রিটার্নড', labelEn: 'Returned' },
                        ] as const
                      ).map((st) => {
                        const active = orderListStatusFilter === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setOrderListStatusFilter(st.id)}
                            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                              active
                                ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {isBn ? st.labelBn : st.labelEn}
                          </button>
                        );
                      })}
                    </div>

                    <div className="relative w-full md:w-64">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={orderListSearch}
                        onChange={(e) => setOrderListSearch(e.target.value)}
                        placeholder={
                          isBn
                            ? 'Order ID, গ্রাহক, ফোন বা প্রোডাক্ট...'
                            : 'Search Order ID, name, phone...'
                        }
                        className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                      />
                    </div>
                  </div>

                  {ordersLoading ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
                      <Loader2 className="w-6 h-6 animate-spin text-[#064E3B] mx-auto" />
                      <p className="text-xs text-slate-500">
                        {isBn ? 'অর্ডার লোড হচ্ছে...' : 'Loading orders...'}
                      </p>
                    </div>
                  ) : filteredOrderList.length > 0 ? (
                    <div className="space-y-3" data-testid="order-history-list">
                      {filteredOrderList.map((order) => renderOrderCard(order, false))}
                    </div>
                  ) : (
                    <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-xl mx-auto space-y-3">
                      <History className="w-8 h-8 text-slate-400 mx-auto" />
                      <h2 className="text-base font-bold text-slate-900">
                        {isBn
                          ? 'কোনো অর্ডার রেকর্ড পাওয়া যায়নি'
                          : 'No Order Records Found'}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {isBn
                          ? 'নির্বাচিত ফিল্টারে কোনো অর্ডার পাওয়া যায়নি।'
                          : 'No orders match your selected filter.'}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ========================================================= */}
              {/* TAB 2: ORDER REPORT                                       */}
              {/* ========================================================= */}
              {currentTab === 'order_report' && (
                <div className="space-y-6" data-testid="tab-order-report">
                  {/* Reporting Controls Card */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <Calendar className="w-4 h-4 text-[#064E3B]" />
                          <span>
                            {isBn
                              ? 'তারিখভিত্তিক অর্ডার রিপোর্ট'
                              : 'Date-Based Order Report'}
                          </span>
                        </h2>
                        <p className="text-[11px] text-slate-500">
                          {isBn
                            ? 'বাংলাদেশ লোকাল টাইম (BST) অনুযায়ী দিন, মাস বা বছরের পূর্ণাঙ্গ বিশ্লেষণ'
                            : 'Analyze orders and settled profit by Bangladesh Standard Time (BST)'}
                        </p>
                      </div>

                      {/* Mode selector pills */}
                      <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                        {(
                          [
                            { id: 'daily', labelBn: 'দৈনিক', labelEn: 'Daily' },
                            { id: 'monthly', labelBn: 'মাসিক', labelEn: 'Monthly' },
                            { id: 'yearly', labelBn: 'বার্ষিক', labelEn: 'Yearly' },
                            { id: 'custom', labelBn: 'কাস্টম রেঞ্জ', labelEn: 'Custom' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setReportMode(m.id)}
                            className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
                              reportMode === m.id
                                ? 'bg-white text-[#064E3B] shadow-xs font-bold'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {isBn ? m.labelBn : m.labelEn}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Mode-specific Inputs */}
                    <div className="flex flex-wrap items-center gap-3">
                      {reportMode === 'daily' && (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-xs font-semibold text-slate-700">
                            {isBn ? 'তারিখ নির্বাচন:' : 'Select Date:'}
                          </label>
                          <input
                            type="date"
                            value={reportDay}
                            onChange={(e) => setReportDay(e.target.value)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-900 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setReportDay(getBangladeshTodayDateString())}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-[#064E3B] border border-emerald-200 text-xs font-semibold hover:bg-emerald-100"
                          >
                            {isBn ? 'আজ (Today)' : 'Today'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReportDay(getBangladeshYesterdayDateString())
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold hover:bg-slate-200"
                          >
                            {isBn ? 'গতকাল (Yesterday)' : 'Yesterday'}
                          </button>
                        </div>
                      )}

                      {reportMode === 'monthly' && (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-xs font-semibold text-slate-700">
                            {isBn ? 'মাস ও বছর:' : 'Month & Year:'}
                          </label>
                          <select
                            value={reportMonth}
                            onChange={(e) => setReportMonth(Number(e.target.value))}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-900"
                          >
                            {[
                              'জানুয়ারি (Jan)',
                              'ফেব্রুয়ারি (Feb)',
                              'মার্চ (Mar)',
                              'এপ্রিল (Apr)',
                              'মে (May)',
                              'জুন (Jun)',
                              'জুলাই (Jul)',
                              'আগস্ট (Aug)',
                              'সেপ্টেম্বর (Sep)',
                              'অক্টোবর (Oct)',
                              'নভেম্বর (Nov)',
                              'ডিসেম্বর (Dec)',
                            ].map((mName, idx) => (
                              <option key={idx + 1} value={idx + 1}>
                                {mName}
                              </option>
                            ))}
                          </select>
                          <select
                            value={reportYear}
                            onChange={(e) => setReportYear(Number(e.target.value))}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-900 font-mono"
                          >
                            {[2024, 2025, 2026, 2027].map((yr) => (
                              <option key={yr} value={yr}>
                                {yr}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {reportMode === 'yearly' && (
                        <div className="flex items-center gap-2">
                          <label className="text-xs font-semibold text-slate-700">
                            {isBn ? 'বছর নির্বাচন:' : 'Select Year:'}
                          </label>
                          <select
                            value={reportYear}
                            onChange={(e) => setReportYear(Number(e.target.value))}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-900 font-mono"
                          >
                            {[2024, 2025, 2026, 2027].map((yr) => (
                              <option key={yr} value={yr}>
                                {yr}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {reportMode === 'custom' && (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-xs font-semibold text-slate-700">
                            {isBn ? 'শুরুর তারিখ:' : 'From:'}
                          </label>
                          <input
                            type="date"
                            value={reportCustomStart}
                            onChange={(e) => setReportCustomStart(e.target.value)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-900 font-mono"
                          />
                          <label className="text-xs font-semibold text-slate-700">
                            {isBn ? 'শেষ তারিখ:' : 'To:'}
                          </label>
                          <input
                            type="date"
                            value={reportCustomEnd}
                            onChange={(e) => setReportCustomEnd(e.target.value)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-900 font-mono"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Summary Metric Cards for Selected Period */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-1">
                      <span className="text-[11px] text-slate-500 block">
                        {isBn ? 'মোট অর্ডার' : 'Total Orders'}
                      </span>
                      <span className="text-lg font-black font-mono-price text-slate-900">
                        {reportMetrics.totalOrders}
                      </span>
                    </div>

                    <div className="bg-white rounded-xl border border-emerald-200 p-3.5 space-y-1 bg-emerald-50/40">
                      <span className="text-[11px] text-emerald-800 block font-semibold">
                        {isBn ? 'ডেলিভারড' : 'Delivered'}
                      </span>
                      <span className="text-lg font-black font-mono-price text-emerald-900">
                        {reportMetrics.deliveredCount}
                      </span>
                    </div>

                    <div className="bg-white rounded-xl border border-indigo-200 p-3.5 space-y-1 bg-indigo-50/40">
                      <span className="text-[11px] text-indigo-800 block font-semibold">
                        {isBn ? 'চলমান / প্রসেসিং' : 'In Progress'}
                      </span>
                      <span className="text-lg font-black font-mono-price text-indigo-900">
                        {reportMetrics.inProgressCount}
                      </span>
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-1">
                      <span className="text-[11px] text-slate-500 block">
                        {isBn ? 'রিটার্নড' : 'Returned'}
                      </span>
                      <span className="text-lg font-black font-mono-price text-slate-800">
                        {reportMetrics.returnedCount}
                      </span>
                    </div>

                    <div className="bg-white rounded-xl border border-rose-200 p-3.5 space-y-1 bg-rose-50/40">
                      <span className="text-[11px] text-rose-800 block font-semibold">
                        {isBn ? 'বাতিল' : 'Cancelled'}
                      </span>
                      <span className="text-lg font-black font-mono-price text-rose-900">
                        {reportMetrics.cancelledCount}
                      </span>
                    </div>

                    <div className="bg-white rounded-xl border border-amber-300 p-3.5 space-y-1 bg-amber-50/50">
                      <span className="text-[11px] text-amber-900 block font-bold">
                        {isBn ? 'প্রকৃত প্রফিট (সেটেল্ড)' : 'Settled Profit'}
                      </span>
                      <span className="text-lg font-black font-mono-price text-[#064E3B]">
                        ৳{reportMetrics.actualSettledResellerProfitBdt}
                      </span>
                    </div>
                  </div>

                  {/* Informational callout on profit calculation */}
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        {isBn
                          ? 'প্রকৃত প্রফিট শুধুমাত্র সফল ডেলিভারি হওয়া অর্ডার থেকে গণনা করা হয়েছে (পেন্ডিং, বাতিল ও রিটার্নে প্রফিট প্রযোজ্য নয়)।'
                          : 'Settled profit is calculated strictly from delivered orders (pending, cancelled, and returned orders yield ৳0).'}
                      </span>
                    </div>
                    <div className="font-mono font-bold text-xs">
                      {isBn ? 'মোট ডেলিভারড সেলস ভলিউম: ' : 'Delivered Sales Volume: '}
                      <strong className="text-emerald-900">
                        ৳{reportMetrics.totalDeliveredSalesVolumeBdt}
                      </strong>
                    </div>
                  </div>

                  {/* Product-Wise Order Breakdown Table */}
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden space-y-0">
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <h3 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <Package className="w-4 h-4 text-[#064E3B]" />
                        <span>
                          {isBn
                            ? 'প্রোডাক্টভিত্তিক অর্ডার ব্রেকডাউন'
                            : 'Product-Wise Order Breakdown'}
                        </span>
                      </h3>
                      <span className="text-xs text-slate-500 font-mono">
                        {productWiseBreakdown.length} {isBn ? 'টি আইটেম' : 'items'}
                      </span>
                    </div>

                    {productWiseBreakdown.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50/75 text-slate-700 font-bold">
                              <th className="py-2.5 px-3 w-16">ছবি</th>
                              <th className="py-2.5 px-3">প্রোডাক্ট ও ভ্যারিয়েন্ট</th>
                              <th className="py-2.5 px-3 text-center">মোট অর্ডার</th>
                              <th className="py-2.5 px-3 text-center">ডেলিভারড</th>
                              <th className="py-2.5 px-3 text-center">রিটার্নড</th>
                              <th className="py-2.5 px-3 text-right">সেটেল্ড প্রফিট</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {productWiseBreakdown.map((item) => (
                              <tr key={item.key} className="hover:bg-slate-50/80">
                                <td className="py-2.5 px-3 align-middle">
                                  <div className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center">
                                    {item.thumbnailUrl ? (
                                      <img
                                        src={item.thumbnailUrl}
                                        alt={item.productName}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <Package className="w-5 h-5 text-slate-400" />
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-middle space-y-0.5">
                                  <div className="font-bold text-slate-900">
                                    {item.productName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 font-mono">
                                    SKU: {item.sku}
                                    {item.selectedColor && (
                                      <span> · রঙ: {item.selectedColor}</span>
                                    )}
                                    {item.selectedSize &&
                                      item.selectedSize !== 'Standard' && (
                                        <span> · সাইজ: {item.selectedSize}</span>
                                      )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-middle text-center font-mono font-bold text-slate-800">
                                  {item.totalOrderedUnits}
                                </td>
                                <td className="py-2.5 px-3 align-middle text-center font-mono font-bold text-emerald-800">
                                  {item.deliveredUnits}
                                </td>
                                <td className="py-2.5 px-3 align-middle text-center font-mono font-bold text-slate-600">
                                  {item.returnedUnits}
                                </td>
                                <td className="py-2.5 px-3 align-middle text-right font-mono font-black text-[#064E3B]">
                                  ৳{Math.round(item.settledProfitBdt)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="p-8 text-center text-slate-500 text-xs">
                        {isBn
                          ? 'নির্বাচিত সময়ে কোনো প্রোডাক্ট অর্ডার হিস্ট্রি নেই।'
                          : 'No product order history in the selected period.'}
                      </div>
                    )}
                  </div>

                  {/* Orders List for This Report Period */}
                  <div className="space-y-3">
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center justify-between">
                      <span>
                        {isBn
                          ? 'নির্বাচিত সময়ের অর্ডার তালিকা'
                          : 'Order Records in Selected Period'}
                      </span>
                      <span className="text-xs font-mono text-slate-500">
                        {reportOrders.length} {isBn ? 'টি অর্ডার' : 'orders'}
                      </span>
                    </h3>

                    {reportOrders.length > 0 ? (
                      <div className="space-y-3">
                        {reportOrders.map((order) => renderOrderCard(order, false))}
                      </div>
                    ) : (
                      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500 text-xs">
                        {isBn
                          ? 'এই সময়ের মধ্যে কোনো অর্ডার পাওয়া যায়নি।'
                          : 'No orders found within this timeframe.'}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ========================================================= */}
              {/* TAB 3: SALES DASHBOARD (6 TIME PERIODS)                   */}
              {/* ========================================================= */}
              {currentTab === 'sales_dashboard' && (
                <div className="space-y-6" data-testid="tab-sales-dashboard">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <BarChart3 className="w-4 h-4 text-[#064E3B]" />
                        <span>
                          {isBn
                            ? 'রিসেলার সেলস ও প্রফিট ড্যাশবোর্ড'
                            : 'Reseller Sales & Profit Dashboard'}
                        </span>
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {isBn
                          ? 'আজ, গতকাল, বিগত ৭ দিন, ৩০ দিন, ১ বছর ও সর্বমোট পারফরম্যান্স কার্ড'
                          : 'Performance breakdown across 6 standard operating periods'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {salesDashboardData.map((period) => (
                      <div
                        key={period.id}
                        data-testid={`sales-card-${period.id}`}
                        className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 hover:border-emerald-500 transition-colors shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-bold text-slate-900 text-sm">
                              {isBn ? period.titleBn : period.titleEn}
                            </h3>
                            <span className="text-[11px] text-slate-500 font-mono">
                              {period.periodLabel}
                            </span>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[11px] font-bold">
                            {period.metrics.successRate}% {isBn ? 'সাকসেস' : 'Success'}
                          </span>
                        </div>

                        {/* Large Profit Indicator */}
                        <div className="p-3 rounded-lg bg-[#064E3B]/5 border border-[#064E3B]/15 space-y-1">
                          <span className="text-[11px] text-slate-500 block font-semibold">
                            {isBn
                              ? 'প্রকৃত রিসেলার প্রফিট (সেটেল্ড)'
                              : 'Actual Settled Profit'}
                          </span>
                          <div className="text-xl font-black font-mono-price text-[#064E3B]">
                            ৳{period.metrics.actualSettledProfit}
                          </div>
                          <span className="text-[10px] text-slate-400 block font-mono">
                            {isBn ? 'ডেলিভারড সেলস ভলিউম: ' : 'Delivered Sales: '}৳
                            {period.metrics.totalDeliveredSales}
                          </span>
                        </div>

                        {/* Order breakdown stats */}
                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                            <span className="text-[10px] text-slate-400 block">
                              {isBn ? 'মোট অর্ডার' : 'Total'}
                            </span>
                            <strong className="font-mono font-bold text-slate-800">
                              {period.metrics.total}
                            </strong>
                          </div>
                          <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                            <span className="text-[10px] text-emerald-700 block">
                              {isBn ? 'ডেলিভারড' : 'Delivered'}
                            </span>
                            <strong className="font-mono font-bold text-emerald-900">
                              {period.metrics.delivered}
                            </strong>
                          </div>
                          <div className="p-2 rounded-lg bg-indigo-50 border border-indigo-200">
                            <span className="text-[10px] text-indigo-700 block">
                              {isBn ? 'চলমান' : 'Running'}
                            </span>
                            <strong className="font-mono font-bold text-indigo-900">
                              {period.metrics.inProgress}
                            </strong>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                          <span>
                            {isBn ? 'রিটার্নড: ' : 'Returned: '}
                            <strong className="text-slate-800 font-mono">
                              {period.metrics.returned}
                            </strong>
                          </span>
                          <span>
                            {isBn ? 'বাতিল: ' : 'Cancelled: '}
                            <strong className="text-slate-800 font-mono">
                              {period.metrics.cancelled}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={period.onViewReport}
                            className="inline-flex items-center gap-1 text-[#064E3B] font-bold hover:underline cursor-pointer"
                          >
                            <span>{isBn ? 'রিপোর্ট' : 'Report'}</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ========================================================= */}
              {/* TAB 4: ACTIVE ORDERS                                      */}
              {/* ========================================================= */}
              {currentTab === 'active_orders' && (
                <div className="space-y-4" data-testid="tab-active-orders">
                  {/* Filter & Search Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 p-1 bg-slate-200/75 rounded-lg overflow-x-auto">
                      {(
                        [
                          { id: 'all_active', labelBn: 'সকল চলমান', labelEn: 'All Active' },
                          { id: 'pending', labelBn: 'পেন্ডিং', labelEn: 'Pending' },
                          {
                            id: 'confirmed',
                            labelBn: 'কনফার্মড / অ্যাপ্রুভড',
                            labelEn: 'Confirmed',
                          },
                          {
                            id: 'processing',
                            labelBn: 'প্রসেসিং',
                            labelEn: 'Processing',
                          },
                          { id: 'shipped', labelBn: 'শিপড / কুরিয়ার', labelEn: 'Shipped' },
                          {
                            id: 'out_for_delivery',
                            labelBn: 'আউট ফর ডেলিভারি',
                            labelEn: 'Out for Delivery',
                          },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveStatusFilter(item.id)}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            activeStatusFilter === item.id
                              ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {isBn ? item.labelBn : item.labelEn}
                        </button>
                      ))}
                    </div>

                    <div className="relative w-full sm:w-64">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={activeSearch}
                        onChange={(e) => setActiveSearch(e.target.value)}
                        placeholder={
                          isBn
                            ? 'Order ID দিয়ে খুঁজুন...'
                            : 'Search Order ID...'
                        }
                        className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                      />
                    </div>
                  </div>

                  {ordersLoading ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
                      <Loader2 className="w-6 h-6 animate-spin text-[#064E3B] mx-auto" />
                      <p className="text-xs text-slate-500">
                        {isBn ? 'চলমান অর্ডার লোড হচ্ছে...' : 'Loading active orders...'}
                      </p>
                    </div>
                  ) : filteredActiveOrders.length > 0 ? (
                    <div className="space-y-3" data-testid="active-orders-list">
                      {filteredActiveOrders.map((order) => renderOrderCard(order, true))}
                    </div>
                  ) : (
                    <div
                      data-testid="active-orders-empty-state"
                      className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center max-w-xl mx-auto space-y-3 shadow-2xs"
                    >
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#064E3B] flex items-center justify-center mx-auto">
                        <Truck className="w-6 h-6" />
                      </div>
                      <h2
                        data-testid="active-orders-empty-title"
                        className="text-base sm:text-lg font-bold text-slate-900"
                      >
                        {isBn ? 'কোনো চলমান অর্ডার নেই' : 'No Active Orders'}
                      </h2>
                      <p
                        data-testid="active-orders-empty-message"
                        className="text-xs sm:text-sm text-slate-600 leading-relaxed"
                      >
                        {isBn
                          ? 'আপনার বর্তমানে কোনো চলমান অর্ডার নেই। নতুন অর্ডার প্লেস করলে তা এখানে দেখা যাবে।'
                          : 'You currently have no active in-progress orders.'}
                      </p>
                      <div className="flex items-center justify-center gap-2.5 pt-2">
                        <button
                          type="button"
                          onClick={() => setCurrentTab('order_list')}
                          className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold"
                        >
                          {isBn ? 'সম্পূর্ণ অর্ডার লিস্ট দেখুন' : 'View Complete Order List'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('/products')}
                          className="px-4 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 text-xs font-semibold"
                        >
                          {isBn ? 'প্রোডাক্ট ক্যাটালগ' : 'Product Catalog'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * 1. /active-orders — Active Orders Page
 * Prominently renders the 4-tab Reseller Order Management system defaulting to Tab 4 (Active Orders).
 */
export const ActiveOrdersPage: React.FC<OrdersPageProps> = (props) => {
  return (
    <ResellerOrderManagementContainer
      {...props}
      defaultTab="active_orders"
    />
  );
};

/**
 * 2. /order-history — Complete Order List Page
 * Prominently renders the 4-tab Reseller Order Management system defaulting to Tab 1 (Order List).
 */
export const OrderHistoryPage: React.FC<OrdersPageProps> = (props) => {
  return (
    <ResellerOrderManagementContainer
      {...props}
      defaultTab="order_list"
    />
  );
};


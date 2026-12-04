import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  Loader2,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tag,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AuthSessionState,
  KnownRoutePath,
  ResellerWalletRecord,
} from '../../types/commerce';
import {
  isQuotaCircuitOpen,
  subscribeToResellerWallet,
} from '../../services/firebaseClient';
import {
  DRIVE_OFFER_CATEGORIES,
  DRIVE_ORDER_STATUS_LABELS_BN,
  DRIVE_PAYMENT_METHOD_LABELS_BN,
  DRIVE_SIM_TYPE_LABELS,
  type DriveOfferCategory,
  type DriveOfferRecord,
  type DriveOperatorRecord,
  type DriveOrderRecord,
  type DriveOrderSimSelection,
  type DriveOrderStatus,
  type DrivePaymentMethod,
} from '../../types/driveOffer';
import {
  clearPrivateDriveOrderCache,
  fetchDriveCatalogCached,
  fetchMyDriveOrdersCached,
  formatDrivePriceBdt,
  generateDriveOrderIdempotencyKey,
  getPresetCanonicalOperators,
  isValidDriveBdMobileInput,
  normalizeDriveMobileInput,
  submitDriveOfferOrder,
} from '../../services/driveOfferService';
import { DriveOperatorLogo } from '../drive/DriveOperatorLogo';

interface DriveOfferViewProps {
  authSession: AuthSessionState;
  onNavigate: (path: KnownRoutePath) => void;
  onRequireLogin: () => void;
  onShowToast?: (type: 'success' | 'error' | 'info', message: string) => void;
}

type DriveOfferTab = 'packs' | 'pending' | 'history';

const ORDER_STATUS_BADGE_CLASSES: Record<DriveOrderStatus, string> = {
  Pending: 'bg-amber-50 text-amber-800 border-amber-200',
  Processing: 'bg-sky-50 text-sky-800 border-sky-200',
  Completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Failed: 'bg-rose-50 text-rose-800 border-rose-200',
  Cancelled: 'bg-slate-100 text-slate-700 border-slate-300',
};

function formatDateTimeShort(iso: string | undefined): string {
  if (!iso) return '—';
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

export const DriveOfferView: React.FC<DriveOfferViewProps> = ({
  authSession,
  onNavigate,
  onRequireLogin,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<DriveOfferTab>('packs');

  // Catalog state (Operators & Offers)
  const [operatorsFromDb, setOperatorsFromDb] = useState<DriveOperatorRecord[]>([]);
  const [offers, setOffers] = useState<DriveOfferRecord[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Filters matching reference screenshot
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [operatorFilterEnabled, setOperatorFilterEnabled] = useState(true);
  const [selectedOperatorId, setSelectedOperatorId] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<
    DriveOfferCategory | 'all'
  >('bundle');

  // Orders & Wallet state
  const [orders, setOrders] = useState<DriveOrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [expandedOrderIds, setExpandedOrderIds] = useState<
    Record<string, boolean>
  >({});
  const [walletRecord, setWalletRecord] = useState<ResellerWalletRecord | null>(
    null
  );

  // Order Confirmation Modal state
  const [selectedOffer, setSelectedOffer] = useState<DriveOfferRecord | null>(
    null
  );
  const [customerMobile, setCustomerMobile] = useState('');
  const [simType, setSimType] = useState<DriveOrderSimSelection>('prepaid');
  const [paymentMethod, setPaymentMethod] = useState<DrivePaymentMethod>(
    'platform_wallet_request'
  );
  const [paymentSenderMobile, setPaymentSenderMobile] = useState('');
  const [paymentTransactionId, setPaymentTransactionId] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderFormError, setOrderFormError] = useState<string | null>(null);
  const activeIdempotencyKeyRef = useRef<string>('');
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // 300ms Debounce for search query with guaranteed unmount cleanup
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Single TTL-cached & coalesced catalog loader (eliminates 2x-4x duplicate REST + onSnapshot reads)
  const loadCatalog = useCallback(async (forceRefresh = false) => {
    setCatalogLoading(true);
    try {
      const catalog = await fetchDriveCatalogCached({ forceRefresh });
      if (!isMountedRef.current) return;
      setOperatorsFromDb(catalog.operators || []);
      setOffers(catalog.offers || []);
      setCatalogError(null);
    } catch (err) {
      if (!isMountedRef.current) return;
      setCatalogError(
        err instanceof Error
          ? err.message
          : 'ড্রাইভ অফার ক্যাটালগ লোড করা যায়নি।'
      );
    } finally {
      if (isMountedRef.current) setCatalogLoading(false);
    }
  }, []);

  // Single TTL-cached & coalesced per-user orders loader (strict ownerUid isolation)
  const loadMyOrders = useCallback(
    async (forceRefresh = false) => {
      if (!authSession.isAuthenticated || !authSession.uid) {
        setOrders([]);
        setOrdersError(null);
        setOrdersLoading(false);
        return;
      }
      setOrdersLoading(true);
      try {
        const list = await fetchMyDriveOrdersCached(authSession.uid, {
          forceRefresh,
        });
        if (!isMountedRef.current) return;
        setOrders(list);
        setOrdersError(null);
      } catch (err) {
        if (!isMountedRef.current) return;
        setOrdersError(
          err instanceof Error ? err.message : 'অর্ডার তালিকা লোড করা যায়নি।'
        );
      } finally {
        if (isMountedRef.current) setOrdersLoading(false);
      }
    },
    [authSession.isAuthenticated, authSession.uid]
  );

  useEffect(() => {
    void loadCatalog(false);
  }, [loadCatalog]);

  useEffect(() => {
    if (!authSession.isAuthenticated || !authSession.uid) {
      clearPrivateDriveOrderCache();
      setOrders([]);
      setWalletRecord(null);
      setOrdersError(null);
      setOrdersLoading(false);
      return;
    }

    void loadMyOrders(false);

    let unsubWallet: (() => void) | null = null;
    if (!isQuotaCircuitOpen()) {
      unsubWallet = subscribeToResellerWallet(
        authSession.uid,
        (walletSnap) => {
          if (isMountedRef.current) setWalletRecord(walletSnap);
        },
        () => {}
      );
    }

    return () => {
      if (unsubWallet) unsubWallet();
    };
  }, [authSession.isAuthenticated, authSession.uid, loadMyOrders]);

  // Display active operators from DB; if none created yet in DB, show canonical visual filter logos cleanly (with zero fake offers)
  const visibleOperators = useMemo(() => {
    if (operatorsFromDb.length > 0) {
      return operatorsFromDb.filter((op) => op.isActive);
    }
    if (catalogLoading) {
      return getPresetCanonicalOperators();
    }
    return getPresetCanonicalOperators();
  }, [operatorsFromDb, catalogLoading]);

  // Ensure selectedOperatorId points to an active visible operator (or first available)
  useEffect(() => {
    if (visibleOperators.length === 0) {
      setSelectedOperatorId('');
      return;
    }
    if (!visibleOperators.some((op) => op.operatorId === selectedOperatorId)) {
      setSelectedOperatorId(visibleOperators[0].operatorId);
    }
  }, [visibleOperators, selectedOperatorId]);

  const activeOperatorMap = useMemo(() => {
    const map = new Map<string, DriveOperatorRecord>();
    visibleOperators.forEach((op) => map.set(op.operatorId, op));
    return map;
  }, [visibleOperators]);

  // Offers filtering: strictly Active offers whose Operator is Active + Operator / Category / Debounced Search filters
  const filteredOffers = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    return offers.filter((offer) => {
      if (!offer.isActive) return false;
      if (
        operatorsFromDb.length > 0 &&
        !activeOperatorMap.has(offer.operatorId)
      ) {
        return false;
      }
      if (
        operatorFilterEnabled &&
        selectedOperatorId &&
        offer.operatorId !== selectedOperatorId
      ) {
        return false;
      }
      if (selectedCategory !== 'all' && offer.category !== selectedCategory) {
        return false;
      }
      if (q) {
        const searchable = [
          offer.offerName,
          offer.internetAmount,
          offer.minuteAmount,
          offer.smsAmount,
          offer.packageCode,
          offer.validity,
          offer.operatorNameSnapshot,
        ]
          .join(' ')
          .toLowerCase();
        if (!searchable.includes(q)) return false;
      }
      return true;
    });
  }, [
    offers,
    operatorsFromDb.length,
    activeOperatorMap,
    operatorFilterEnabled,
    selectedOperatorId,
    selectedCategory,
    debouncedSearchQuery,
  ]);

  const pendingOrders = useMemo(
    () =>
      orders.filter(
        (o) => o.status === 'Pending' || o.status === 'Processing'
      ),
    [orders]
  );

  const historyOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'Completed' ||
          o.status === 'Failed' ||
          o.status === 'Cancelled'
      ),
    [orders]
  );

  const openOrderModal = (offer: DriveOfferRecord) => {
    setSelectedOffer(offer);
    setOrderFormError(null);
    setCustomerMobile('');
    setSimType(offer.simType === 'postpaid' ? 'postpaid' : 'prepaid');
    setPaymentMethod('platform_wallet_request');
    setPaymentSenderMobile('');
    setPaymentTransactionId('');
    setCustomerNote('');
    activeIdempotencyKeyRef.current = generateDriveOrderIdempotencyKey(
      authSession.uid || 'guest',
      offer.offerId
    );
  };

  const closeOrderModal = () => {
    if (submittingOrder) return;
    setSelectedOffer(null);
    setOrderFormError(null);
  };

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOffer || submittingOrder) return;

    if (!authSession.isAuthenticated || !authSession.uid) {
      setOrderFormError('অর্ডার কনফার্ম করতে অনুগ্রহ করে প্রথমে লগইন করুন।');
      return;
    }

    const normalizedMobile = normalizeDriveMobileInput(customerMobile);
    if (!isValidDriveBdMobileInput(normalizedMobile)) {
      setOrderFormError(
        'অনুগ্রহ করে সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (যেমন 017XXXXXXXX)।'
      );
      return;
    }

    if (paymentMethod !== 'platform_wallet_request') {
      const normalizedSender = normalizeDriveMobileInput(paymentSenderMobile);
      if (!isValidDriveBdMobileInput(normalizedSender)) {
        setOrderFormError('পেমেন্ট প্রেরকের সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
        return;
      }
      if (paymentTransactionId.trim().length < 4) {
        setOrderFormError('সঠিক Transaction ID (TrxID) লিখুন।');
        return;
      }
    }

    setSubmittingOrder(true);
    setOrderFormError(null);

    try {
      const idemKey =
        activeIdempotencyKeyRef.current ||
        generateDriveOrderIdempotencyKey(authSession.uid, selectedOffer.offerId);
      activeIdempotencyKeyRef.current = idemKey;

      const res = await submitDriveOfferOrder({
        offerId: selectedOffer.offerId,
        customerMobile: normalizedMobile,
        simType,
        paymentMethod,
        paymentSenderMobile:
          paymentMethod !== 'platform_wallet_request'
            ? paymentSenderMobile
            : undefined,
        paymentTransactionId:
          paymentMethod !== 'platform_wallet_request'
            ? paymentTransactionId
            : undefined,
        customerNote,
        idempotencyKey: idemKey,
      });

      if (!res.ok || !res.order) {
        setOrderFormError(
          res.messageBn || 'অর্ডার সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।'
        );
        return;
      }

      const createdOrder = res.order;
      setOrders((prev) => {
        const exists = prev.some((o) => o.orderId === createdOrder.orderId);
        return exists
          ? prev.map((o) =>
              o.orderId === createdOrder.orderId ? createdOrder : o
            )
          : [createdOrder, ...prev];
      });

      setSelectedOffer(null);
      setActiveTab('pending');
      onShowToast?.(
        'success',
        res.messageBn || `অর্ডার #${createdOrder.orderId} সফলভাবে জমা হয়েছে!`
      );
    } catch (err) {
      setOrderFormError(
        err instanceof Error ? err.message : 'সার্ভারে সংযোগ করা যায়নি।'
      );
    } finally {
      setSubmittingOrder(false);
    }
  };

  const toggleOrderExpand = (orderId: string) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const renderOrderList = (list: DriveOrderRecord[], mode: 'pending' | 'history') => {
    if (!authSession.isAuthenticated || !authSession.uid) {
      return (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-orange-50 text-[#EA580C] flex items-center justify-center">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900">
              {mode === 'pending'
                ? 'আপনার পেন্ডিং ড্রাইভ অর্ডার দেখুন'
                : 'আপনার ড্রাইভ অর্ডার হিস্ট্রি দেখুন'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              অর্ডার স্ট্যাটাস ও সম্পূর্ণ হিস্ট্রি দেখার জন্য অনুগ্রহ করে আপনার অ্যাকাউন্টে লগইন করুন।
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireLogin}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F05A28] hover:bg-[#D94A1E] text-white font-bold text-xs sm:text-sm transition-colors"
          >
            লগইন করুন
          </button>
        </div>
      );
    }

    if (ordersLoading && list.length === 0) {
      return (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#F05A28] mx-auto" />
          <p className="text-sm font-medium text-slate-600">
            আপনার অর্ডার তালিকা লোড হচ্ছে...
          </p>
        </div>
      );
    }

    if (ordersError && list.length === 0) {
      return (
        <div className="bg-white rounded-2xl border border-rose-200 p-6 text-center space-y-3">
          <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
          <p className="text-sm font-semibold text-rose-700">{ordersError}</p>
          <button
            type="button"
            onClick={() => void loadMyOrders(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            আবার চেষ্টা করুন
          </button>
        </div>
      );
    }

    if (list.length === 0) {
      return (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-full bg-slate-100 text-slate-400 flex items-center justify-center">
            {mode === 'pending' ? (
              <Clock className="w-6 h-6" />
            ) : (
              <History className="w-6 h-6" />
            )}
          </div>
          <h3 className="text-sm sm:text-base font-bold text-slate-800">
            {mode === 'pending'
              ? 'কোনো পেন্ডিং বা প্রসেসিং অর্ডার নেই'
              : 'এখনো কোনো পূর্ববর্তী অর্ডার হিস্ট্রি নেই'}
          </h3>
          <p className="text-xs text-slate-500">
            {mode === 'pending'
              ? 'ড্রাইভ প্যাক ট্যাব থেকে যেকোনো অফার অর্ডার করলে তা সাথে সাথে এখানে দেখা যাবে।'
              : 'অর্ডার সম্পন্ন (Completed), ব্যর্থ বা বাতিল হলে এখানে সংরক্ষিত থাকবে।'}
          </p>
          <button
            type="button"
            onClick={() => setActiveTab('packs')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-50 text-[#EA580C] hover:bg-orange-100 font-bold text-xs transition-colors"
          >
            ড্রাইভ প্যাক দেখুন
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {list.map((order) => {
          const isExpanded = Boolean(expandedOrderIds[order.orderId]);
          return (
            <div
              key={order.orderId}
              className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <DriveOperatorLogo
                    operatorId={order.operatorId}
                    name={order.operatorNameSnapshot}
                    logoUrl={order.operatorLogoSnapshot}
                    size="md"
                    className="border border-slate-200"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                        #{order.orderId}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                          ORDER_STATUS_BADGE_CLASSES[order.status]
                        }`}
                      >
                        {DRIVE_ORDER_STATUS_LABELS_BN[order.status]} (
                        {order.status})
                      </span>
                    </div>
                    <h4 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                      {order.offerNameSnapshot}
                    </h4>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                        <Phone className="w-3.5 h-3.5 text-[#EA580C]" />
                        {order.customerMobile}
                      </span>
                      <span>{order.operatorNameSnapshot}</span>
                      <span className="uppercase font-medium text-slate-500">
                        {order.simType === 'postpaid' ? 'Postpaid' : 'Prepaid'}
                      </span>
                      {order.packageCodeSnapshot && (
                        <span className="font-mono text-slate-500">
                          {order.packageCodeSnapshot}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0 space-y-1">
                  <div className="bg-[#F05A28] text-white font-extrabold text-sm px-3 py-1.5 rounded-lg inline-block">
                    {formatDrivePriceBdt(order.orderAmountBdt)}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {formatDateTimeShort(order.createdAt)}
                  </p>
                </div>
              </div>

              {(order.internetAmountSnapshot ||
                order.minuteAmountSnapshot ||
                order.smsAmountSnapshot ||
                order.validitySnapshot ||
                order.cashbackSnapshot) && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {order.internetAmountSnapshot && (
                    <span className="text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 px-2 py-0.5 rounded">
                      ইন্টারনেট: {order.internetAmountSnapshot}
                    </span>
                  )}
                  {order.minuteAmountSnapshot && (
                    <span className="text-[11px] font-semibold bg-violet-50 text-violet-700 border border-violet-200 px-2 py-0.5 rounded">
                      মিনিট: {order.minuteAmountSnapshot}
                    </span>
                  )}
                  {order.smsAmountSnapshot && (
                    <span className="text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded">
                      SMS: {order.smsAmountSnapshot}
                    </span>
                  )}
                  {order.validitySnapshot && (
                    <span className="text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded">
                      মেয়াদ: {order.validitySnapshot}
                    </span>
                  )}
                  {order.cashbackSnapshot && (
                    <span className="text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded">
                      ক্যাশব্যাক: {order.cashbackSnapshot}
                    </span>
                  )}
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <div className="truncate max-w-full">
                  <span className="font-semibold text-slate-700">পেমেন্ট: </span>
                  <span>{order.paymentInfoSnapshot || order.paymentMethodLabelBn}</span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleOrderExpand(order.orderId)}
                  className="inline-flex items-center gap-1 text-[#EA580C] font-semibold hover:underline"
                >
                  {isExpanded ? (
                    <>
                      বিস্তারিত লুকান <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      স্ট্যাটাস হিস্ট্রি <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>

              {order.adminNote && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-900">
                  <span className="font-bold">অ্যাডমিন নোট: </span>
                  {order.adminNote}
                </div>
              )}

              {isExpanded && (
                <div className="bg-slate-50 rounded-xl p-3 space-y-2 border border-slate-200/80">
                  <p className="text-[11px] font-bold text-slate-700 uppercase tracking-wide">
                    অর্ডার স্ট্যাটাস টাইমলাইন
                  </p>
                  {order.statusHistory && order.statusHistory.length > 0 ? (
                    <div className="space-y-2">
                      {order.statusHistory.map((ev, idx) => (
                        <div
                          key={`${order.orderId}-hist-${idx}`}
                          className="flex items-start justify-between gap-2 text-xs border-l-2 border-[#EA580C]/60 pl-2.5"
                        >
                          <div>
                            <p className="font-bold text-slate-800">
                              {DRIVE_ORDER_STATUS_LABELS_BN[ev.status]} ({ev.status})
                            </p>
                            {ev.note && (
                              <p className="text-slate-600 mt-0.5">{ev.note}</p>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {formatDateTimeShort(ev.changedAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      কোনো অতিরিক্ত আপডেট হিস্ট্রি নেই।
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-2.5 sm:px-4 pb-24 pt-2 sm:pt-4 space-y-3.5">
      {/* Compact Top Back Navigation */}
      <div className="flex items-center justify-between gap-2 px-1">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 hover:text-[#EA580C] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          হোম পেজে ফিরে যান
        </button>

        {authSession.isAuthenticated && walletRecord && (
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
            <Wallet className="w-3.5 h-3.5" />
            ওয়ালেট: {formatDrivePriceBdt(walletRecord.availableBalanceBdt)}
          </div>
        )}
      </div>

      {/* Reference-Matched 3-Tab Top Bar: ড্রাইভ প্যাক | পেন্ডিং | হিস্ট্রি */}
      <div className="bg-white rounded-t-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="grid grid-cols-3 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('packs')}
            className={`relative py-3.5 text-center text-sm sm:text-base font-bold transition-colors ${
              activeTab === 'packs'
                ? 'text-slate-900'
                : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            ড্রাইভ প্যাক
            {activeTab === 'packs' && (
              <span className="absolute bottom-0 inset-x-0 h-[3px] bg-[#F05A28]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`relative py-3.5 text-center text-sm sm:text-base font-bold transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'pending'
                ? 'text-slate-900'
                : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <span>পেন্ডিং</span>
            {pendingOrders.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold bg-[#F05A28] text-white">
                {pendingOrders.length}
              </span>
            )}
            {activeTab === 'pending' && (
              <span className="absolute bottom-0 inset-x-0 h-[3px] bg-[#F05A28]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`relative py-3.5 text-center text-sm sm:text-base font-bold transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'history'
                ? 'text-slate-900'
                : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <span>হিস্ট্রি</span>
            {historyOrders.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-700">
                {historyOrders.length}
              </span>
            )}
            {activeTab === 'history' && (
              <span className="absolute bottom-0 inset-x-0 h-[3px] bg-[#F05A28]" />
            )}
          </button>
        </div>
      </div>

      {/* TAB 1: ড্রাইভ প্যাক (DRIVE PACKS) */}
      {activeTab === 'packs' && (
        <div className="space-y-3.5">
          {/* Package Search Bar */}
          <div className="relative bg-white rounded-xl border border-slate-200 shadow-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="প্যাকেজ সার্চ করুন (নাম, ডেটা, মিনিট বা কোড)"
              aria-label="প্যাকেজ সার্চ করুন"
              className="w-full pl-10 pr-10 py-3 bg-transparent text-sm sm:text-base text-slate-800 placeholder:text-slate-400 focus:outline-hidden"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="সার্চ মুছুন"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Operator Selection Card (Matches Reference Design) */}
          <div className="bg-white rounded-2xl border-[1.5px] border-[#D97757] shadow-xs p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base sm:text-lg font-bold text-[#C85A32]">
                অপারেটর নির্বাচন করুন::
              </h2>

              {/* Operator Filter Toggle Switch */}
              <button
                type="button"
                role="switch"
                aria-checked={operatorFilterEnabled}
                aria-label="অপারেটর ফিল্টার চালু বা বন্ধ করুন"
                onClick={() => setOperatorFilterEnabled((prev) => !prev)}
                title={
                  operatorFilterEnabled
                    ? 'নির্বাচিত অপারেটর অনুযায়ী ফিল্টার চালু আছে (বন্ধ করতে চাপুন)'
                    : 'সব অপারেটরের অফার দেখাচ্ছে (ফিল্টার চালু করতে চাপুন)'
                }
                className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-hidden ${
                  operatorFilterEnabled ? 'bg-[#0E7C25]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                    operatorFilterEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {!operatorFilterEnabled && (
              <p className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg inline-block">
                সব সক্রিয় অপারেটরের ড্রাইভ অফার একসাথে দেখানো হচ্ছে
              </p>
            )}

            {/* Circular Operator Selector Row */}
            {visibleOperators.length === 0 ? (
              <div className="text-xs text-slate-500 py-2">
                কোনো সক্রিয় অপারেটর বর্তমানে চালু নেই।
              </div>
            ) : (
              <div className="flex items-center justify-between sm:justify-start gap-2.5 sm:gap-4 overflow-x-auto pb-1">
                {visibleOperators.map((op) => {
                  const isSelected =
                    operatorFilterEnabled && selectedOperatorId === op.operatorId;
                  return (
                    <button
                      key={op.operatorId}
                      type="button"
                      onClick={() => {
                        setSelectedOperatorId(op.operatorId);
                        if (!operatorFilterEnabled) {
                          setOperatorFilterEnabled(true);
                        }
                      }}
                      title={`${op.name} (${op.nameBn})`}
                      aria-label={`${op.name} নির্বাচন করুন`}
                      className="group flex flex-col items-center gap-1 shrink-0 focus:outline-hidden"
                    >
                      <div
                        className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full p-0.5 transition-all ${
                          isSelected
                            ? 'border-[2.5px] border-[#F05A28] bg-orange-50/50 ring-2 ring-[#F05A28]/20 scale-[1.03]'
                            : 'border-[1.5px] border-[#2B4D92] bg-white hover:border-[#F05A28]/70'
                        }`}
                      >
                        <DriveOperatorLogo
                          operatorId={op.operatorId}
                          name={op.name}
                          shortCode={op.shortCode}
                          logoUrl={op.logoUrl}
                          brandColor={op.brandColor}
                          size="lg"
                          className="w-full h-full"
                        />
                      </div>
                      <span
                        className={`text-[10px] sm:text-[11px] font-semibold truncate max-w-16 ${
                          isSelected ? 'text-[#EA580C]' : 'text-slate-600'
                        }`}
                      >
                        {op.nameBn || op.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Category Filter Buttons: বান্ডেল | ইন্টারনেট | মিনিট */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3 pt-1">
              {DRIVE_OFFER_CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setSelectedCategory((prev) =>
                        prev === cat.id ? 'all' : cat.id
                      )
                    }
                    className={`py-2 px-2 rounded-lg text-xs sm:text-sm font-bold border-[1.5px] transition-all text-center ${
                      active
                        ? 'border-[#F05A28] text-[#E05324] bg-orange-50/40 shadow-2xs'
                        : 'border-[#2B4D92] text-[#1E3A8A] bg-white hover:bg-slate-50'
                    }`}
                  >
                    {cat.labelBn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Category Filter Reset Hint when toggled to All or filtered */}
          {selectedCategory === 'all' && (
            <div className="flex items-center justify-between px-1 text-xs text-slate-500">
              <span>সব ক্যাটাগরির অফার দেখানো হচ্ছে</span>
              <button
                type="button"
                onClick={() => setSelectedCategory('bundle')}
                className="text-[#EA580C] font-semibold hover:underline"
              >
                বান্ডেল ফিল্টারে ফিরুন
              </button>
            </div>
          )}

          {/* Offer Cards List */}
          {catalogLoading && offers.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-[#F05A28] mx-auto" />
              <p className="text-sm font-medium text-slate-600">
                ড্রাইভ অফারসমূহ লোড হচ্ছে...
              </p>
            </div>
          ) : catalogError && offers.length === 0 ? (
            <div className="bg-white rounded-2xl border border-rose-200 p-6 text-center space-y-3">
              <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
              <p className="text-sm font-semibold text-rose-700">
                {catalogError}
              </p>
              <button
                type="button"
                onClick={() => void loadCatalog(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                আবার চেষ্টা করুন
              </button>
            </div>
          ) : filteredOffers.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-orange-50 text-[#EA580C] flex items-center justify-center mx-auto">
                <Tag className="w-6 h-6" />
              </div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                এই ফিল্টারে কোনো সক্রিয় ড্রাইভ অফার পাওয়া যায়নি
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                অন্য অপারেটর বা ক্যাটাগরি নির্বাচন করে দেখুন অথবা সার্চ ফিল্টার পরিবর্তন করুন।
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {operatorFilterEnabled && (
                  <button
                    type="button"
                    onClick={() => setOperatorFilterEnabled(false)}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                  >
                    সব অপারেটর দেখুন
                  </button>
                )}
                {selectedCategory !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('all')}
                    className="px-3.5 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 text-xs font-semibold text-[#EA580C]"
                  >
                    সব ক্যাটাগরি দেখুন
                  </button>
                )}
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                  >
                    সার্চ রিসেট করুন
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOffers.map((offer) => {
                const opMeta = activeOperatorMap.get(offer.operatorId);
                const simLabel = DRIVE_SIM_TYPE_LABELS[offer.simType] || 'Prepaid';

                return (
                  <button
                    key={offer.offerId}
                    type="button"
                    onClick={() => openOrderModal(offer)}
                    className="w-full text-left bg-white rounded-xl border border-slate-200/90 hover:border-[#F05A28]/70 shadow-xs hover:shadow-md transition-all p-3.5 sm:p-4 flex items-center justify-between gap-3 sm:gap-4 group cursor-pointer"
                  >
                    {/* Left: Operator Logo */}
                    <div className="shrink-0 self-start sm:self-center pt-0.5 sm:pt-0">
                      <DriveOperatorLogo
                        operatorId={offer.operatorId}
                        name={opMeta?.name || offer.operatorNameSnapshot}
                        shortCode={opMeta?.shortCode}
                        logoUrl={opMeta?.logoUrl || offer.operatorLogoSnapshot}
                        brandColor={opMeta?.brandColor}
                        size="md"
                        className="border border-slate-100"
                      />
                    </div>

                    {/* Center: Dynamic Fields Populated by Admin */}
                    <div className="flex-1 min-w-0 space-y-1">
                      <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 leading-snug group-hover:text-[#D94A1E] transition-colors">
                        {offer.offerName}
                      </h3>

                      {(offer.internetAmount ||
                        offer.minuteAmount ||
                        offer.smsAmount ||
                        offer.validity) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {offer.internetAmount && (
                            <span className="text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200/80 px-2 py-0.5 rounded">
                              {offer.internetAmount}
                            </span>
                          )}
                          {offer.minuteAmount && (
                            <span className="text-[11px] font-semibold bg-violet-50 text-violet-700 border border-violet-200/80 px-2 py-0.5 rounded">
                              {offer.minuteAmount}
                            </span>
                          )}
                          {offer.smsAmount && (
                            <span className="text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80 px-2 py-0.5 rounded">
                              SMS: {offer.smsAmount}
                            </span>
                          )}
                          {offer.validity && (
                            <span className="text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded">
                              মেয়াদ: {offer.validity}
                            </span>
                          )}
                        </div>
                      )}

                      {offer.cashbackText && (
                        <p className="text-xs sm:text-sm font-medium text-slate-500">
                          ক্যাশব্যাক: {offer.cashbackText}
                        </p>
                      )}

                      {offer.description && (
                        <p className="text-xs sm:text-[13px] font-medium text-[#15803D] leading-snug">
                          {offer.description}
                        </p>
                      )}
                    </div>

                    {/* Right Column: Package Code + Coral Price Badge + Prepaid/Postpaid */}
                    <div className="shrink-0 flex flex-col items-end justify-center gap-1.5 text-right min-w-[82px]">
                      {offer.packageCode && (
                        <span className="text-[11px] sm:text-xs font-medium text-slate-500 font-mono">
                          {offer.packageCode}
                        </span>
                      )}

                      <div className="bg-[#F05A28] group-hover:bg-[#E04C1A] text-white font-extrabold rounded-lg px-3 py-1.5 sm:px-4 sm:py-2 min-w-[74px] text-center shadow-xs transition-colors">
                        <span className="block text-[11px] leading-none opacity-95">
                          ৳
                        </span>
                        <span className="block text-base sm:text-lg leading-tight mt-0.5">
                          {Math.round(offer.sellingPriceBdt).toLocaleString('en-US')}
                        </span>
                      </div>

                      <span className="text-[11px] sm:text-xs font-medium text-slate-600">
                        {simLabel}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: পেন্ডিং (PENDING ORDERS) */}
      {activeTab === 'pending' && renderOrderList(pendingOrders, 'pending')}

      {/* TAB 3: হিস্ট্রি (ORDER HISTORY) */}
      {activeTab === 'history' && renderOrderList(historyOrders, 'history')}

      {/* ORDER CONFIRMATION POPUP MODAL */}
      {selectedOffer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="sticky top-0 z-10 bg-white border-b border-slate-100 px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#F05A28]" />
                <h3 className="text-base font-bold text-slate-900">
                  ড্রাইভ অফার অর্ডার কনফার্মেশন
                </h3>
              </div>
              <button
                type="button"
                onClick={closeOrderModal}
                disabled={submittingOrder}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmOrder} className="p-5 space-y-4">
              {/* Offer Summary Banner */}
              <div className="bg-orange-50/70 border border-orange-200 rounded-xl p-3.5 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <DriveOperatorLogo
                    operatorId={selectedOffer.operatorId}
                    name={selectedOffer.operatorNameSnapshot}
                    logoUrl={
                      activeOperatorMap.get(selectedOffer.operatorId)?.logoUrl ||
                      selectedOffer.operatorLogoSnapshot
                    }
                    size="md"
                    className="border border-orange-200"
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="text-[11px] font-bold text-[#EA580C] uppercase">
                      {selectedOffer.operatorNameSnapshot} •{' '}
                      {selectedOffer.category}
                    </p>
                    <h4 className="text-sm font-bold text-slate-900 leading-snug">
                      {selectedOffer.offerName}
                    </h4>
                    <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-600">
                      {selectedOffer.internetAmount && (
                        <span>ইন্টারনেট: {selectedOffer.internetAmount}</span>
                      )}
                      {selectedOffer.minuteAmount && (
                        <span>• মিনিট: {selectedOffer.minuteAmount}</span>
                      )}
                      {selectedOffer.smsAmount && (
                        <span>• SMS: {selectedOffer.smsAmount}</span>
                      )}
                      {selectedOffer.validity && (
                        <span>• মেয়াদ: {selectedOffer.validity}</span>
                      )}
                    </div>
                    {selectedOffer.cashbackText && (
                      <p className="text-xs font-semibold text-emerald-700">
                        ক্যাশব্যাক: {selectedOffer.cashbackText}
                      </p>
                    )}
                    {selectedOffer.packageCode && (
                      <p className="text-[11px] font-mono text-slate-500">
                        কোড: {selectedOffer.packageCode}
                      </p>
                    )}
                  </div>
                </div>

                <div className="bg-[#F05A28] text-white font-extrabold px-3 py-2 rounded-lg text-center shrink-0">
                  <span className="text-sm">
                    {formatDrivePriceBdt(selectedOffer.sellingPriceBdt)}
                  </span>
                </div>
              </div>

              {/* Customer Mobile Number */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  কাস্টমারের মোবাইল নম্বর *
                </label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={customerMobile}
                    onChange={(e) => {
                      setCustomerMobile(e.target.value);
                      setOrderFormError(null);
                    }}
                    placeholder="017XXXXXXXX"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:outline-hidden focus:border-[#F05A28]"
                    required
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (যেমন 018..., 017..., 016..., 019..., 015...)।
                </p>
              </div>

              {/* Prepaid / Postpaid Selection */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  সিমের ধরন (SIM Type)
                </label>
                {selectedOffer.simType === 'both' ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    {(['prepaid', 'postpaid'] as const).map((typeOpt) => (
                      <button
                        key={typeOpt}
                        type="button"
                        onClick={() => setSimType(typeOpt)}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold transition-colors ${
                          simType === typeOpt
                            ? 'border-[#F05A28] bg-orange-50 text-[#D94A1E]'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {typeOpt === 'prepaid' ? 'Prepaid (প্রিপেইড)' : 'Postpaid (পোস্টপেইড)'}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 inline-block">
                    {selectedOffer.simType === 'postpaid'
                      ? 'Postpaid (শুধুমাত্র পোস্টপেইড)'
                      : 'Prepaid (শুধুমাত্র প্রিপেইড)'}
                  </div>
                )}
              </div>

              {/* Payment Method */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  পেমেন্ট পদ্ধতি
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    Object.keys(
                      DRIVE_PAYMENT_METHOD_LABELS_BN
                    ) as DrivePaymentMethod[]
                  ).map((pm) => {
                    const active = paymentMethod === pm;
                    return (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => {
                          setPaymentMethod(pm);
                          setOrderFormError(null);
                        }}
                        className={`px-3 py-2 rounded-xl border text-left text-xs font-semibold transition-all ${
                          active
                            ? 'border-[#F05A28] bg-orange-50 text-[#C85A32]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {DRIVE_PAYMENT_METHOD_LABELS_BN[pm]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {paymentMethod !== 'platform_wallet_request' && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      পেমেন্ট প্রেরক নম্বর *
                    </label>
                    <input
                      type="tel"
                      value={paymentSenderMobile}
                      onChange={(e) => setPaymentSenderMobile(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Transaction ID (TrxID) *
                    </label>
                    <input
                      type="text"
                      value={paymentTransactionId}
                      onChange={(e) => setPaymentTransactionId(e.target.value)}
                      placeholder="যেমন: BGH7X92K10"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                      required
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  অতিরিক্ত নোট (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={customerNote}
                  onChange={(e) => setCustomerNote(e.target.value)}
                  placeholder="প্রয়োজনে কোনো বিশেষ নির্দেশনা লিখুন..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-hidden focus:border-[#F05A28]"
                />
              </div>

              {orderFormError && (
                <div className="flex items-start gap-2 bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-700 font-medium">
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{orderFormError}</span>
                </div>
              )}

              {!authSession.isAuthenticated ? (
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="w-full py-3 rounded-xl bg-[#F05A28] hover:bg-[#D94A1E] text-white font-bold text-sm transition-colors"
                >
                  লগইন করে অর্ডার করুন
                </button>
              ) : (
                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={closeOrderModal}
                    disabled={submittingOrder}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm"
                  >
                    বাতিল করুন
                  </button>
                  <button
                    type="submit"
                    disabled={submittingOrder}
                    className="flex-[2] py-2.5 rounded-xl bg-[#F05A28] hover:bg-[#D94A1E] disabled:opacity-60 text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    {submittingOrder ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        প্রক্রিয়াধীন...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        অর্ডার কনফার্ম করুন ({formatDrivePriceBdt(selectedOffer.sellingPriceBdt)})
                      </>
                    )}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

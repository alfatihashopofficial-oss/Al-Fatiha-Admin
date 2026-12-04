import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Download,
  ExternalLink,
  Gift,
  MapPin,
  Package,
  Phone,
  Printer,
  Truck,
  User,
  X,
} from 'lucide-react';
import {
  StgOrderRecord,
  StgProjectId,
  StgWholesaleCommissionRecord,
} from '../../types/commerce';
import {
  formatStgAmount,
  formatStgOrderDateScreenshotStyle,
  getStgOrderMemoSerialNumber,
  getStgOrderStatusBanglaLabel,
  getStgPaymentStatusLabelBn,
  STG_PROJECT_CONFIGS,
  STG_PROJECT_LIST,
  subscribeToUserStgOrders,
  subscribeToUserStgWholesaleCommissions,
  toStgBanglaDigits,
  validateStgCourierTrackingUrl,
} from '../../services/stgService';
import {
  downloadStgOrderMemoPdf,
  printStgOrderMemo,
  StgOrderMemoSheet,
} from '../stg/StgOrderMemoSheet';
import { StgProductImage } from '../stg/StgProductImage';

export type StgScreenshotStatusTab = 'pending' | 'processing' | 'cancelled' | 'completed';

export interface StgOrderHistoryViewProps {
  projectId: StgProjectId;
  customerUid?: string | null;
  ordersOverride?: StgOrderRecord[];
  allowProjectSwitch?: boolean;
  onBack?: () => void;
  onProjectChange?: (nextProjectId: StgProjectId) => void;
}

const STATUS_TABS: Array<{
  id: StgScreenshotStatusTab;
  labelBn: string;
}> = [
  { id: 'pending', labelBn: 'পেন্ডিং' },
  { id: 'processing', labelBn: 'প্রক্রিয়াধীন' },
  { id: 'cancelled', labelBn: 'বাতিল' },
  { id: 'completed', labelBn: 'সম্পন্ন' },
];

export function matchesStgScreenshotStatusTab(
  order: StgOrderRecord,
  tab: StgScreenshotStatusTab
): boolean {
  switch (tab) {
    case 'pending':
      return order.status === 'pending';
    case 'processing':
      return (
        order.status === 'confirmed' ||
        order.status === 'processing' ||
        order.status === 'shipped'
      );
    case 'cancelled':
      return order.status === 'cancelled';
    case 'completed':
      return order.status === 'delivered';
    default:
      return false;
  }
}

export const StgOrderHistoryView: React.FC<StgOrderHistoryViewProps> = ({
  projectId: initialProjectId,
  customerUid,
  ordersOverride,
  allowProjectSwitch = false,
  onBack,
  onProjectChange,
}) => {
  const [activeProjectId, setActiveProjectId] = useState<StgProjectId>(initialProjectId);
  const [liveUserOrders, setLiveUserOrders] = useState<StgOrderRecord[]>([]);
  const [userWholesaleCommissions, setUserWholesaleCommissions] = useState<
    StgWholesaleCommissionRecord[]
  >([]);
  const [activeStatusTab, setActiveStatusTab] = useState<StgScreenshotStatusTab>('processing');
  const [hasAutoSelectedInitialTab, setHasAutoSelectedInitialTab] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrderForDetails, setSelectedOrderForDetails] = useState<StgOrderRecord | null>(
    null
  );

  useEffect(() => {
    setActiveProjectId(initialProjectId);
    setHasAutoSelectedInitialTab(false);
  }, [initialProjectId]);

  useEffect(() => {
    const unsubCommissions = subscribeToUserStgWholesaleCommissions(customerUid, (list) => {
      setUserWholesaleCommissions(list);
    });
    if (ordersOverride) {
      setLiveUserOrders(ordersOverride);
      return () => unsubCommissions();
    }
    const unsub = subscribeToUserStgOrders(customerUid, (orders) => {
      setLiveUserOrders(orders);
    });
    return () => {
      unsub();
      unsubCommissions();
    };
  }, [customerUid, ordersOverride]);

  const wholesaleCommissionByOrderId = useMemo(() => {
    const map = new Map<string, StgWholesaleCommissionRecord>();
    for (const c of userWholesaleCommissions) {
      if (c && c.orderId) map.set(c.orderId, c);
    }
    return map;
  }, [userWholesaleCommissions]);

  const projectConfig = STG_PROJECT_CONFIGS[activeProjectId];

  // Strict Project Isolation: Regular Order, Monthly Package Order, and Wholesale Order never mix
  const projectOrders = useMemo(
    () =>
      liveUserOrders.filter(
        (ord) =>
          ord.projectId === activeProjectId &&
          (!customerUid || ord.customerUid === customerUid)
      ),
    [liveUserOrders, activeProjectId, customerUid]
  );

  useEffect(() => {
    if (hasAutoSelectedInitialTab) return;
    if (projectOrders.length === 0) return;

    const hasProcessing = projectOrders.some((o) =>
      matchesStgScreenshotStatusTab(o, 'processing')
    );
    const hasPending = projectOrders.some((o) => matchesStgScreenshotStatusTab(o, 'pending'));
    const hasCompleted = projectOrders.some((o) =>
      matchesStgScreenshotStatusTab(o, 'completed')
    );
    const hasCancelled = projectOrders.some((o) =>
      matchesStgScreenshotStatusTab(o, 'cancelled')
    );

    if (hasPending && !hasProcessing) {
      setActiveStatusTab('pending');
    } else if (hasProcessing) {
      setActiveStatusTab('processing');
    } else if (hasCompleted) {
      setActiveStatusTab('completed');
    } else if (hasCancelled) {
      setActiveStatusTab('cancelled');
    }
    setHasAutoSelectedInitialTab(true);
  }, [projectOrders, hasAutoSelectedInitialTab]);

  useEffect(() => {
    if (!selectedOrderForDetails) return;
    const updated = projectOrders.find(
      (o) => o.orderId === selectedOrderForDetails.orderId
    );
    if (updated) {
      setSelectedOrderForDetails(updated);
    }
  }, [projectOrders, selectedOrderForDetails]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projectOrders.filter((ord) => {
      if (!matchesStgScreenshotStatusTab(ord, activeStatusTab)) {
        return false;
      }
      if (!q) return true;
      const matchesInvoice = ord.orderId.toLowerCase().includes(q);
      const matchesProduct = ord.items.some((item) =>
        item.productName.toLowerCase().includes(q)
      );
      const matchesDate = formatStgOrderDateScreenshotStyle(ord.createdAt)
        .toLowerCase()
        .includes(q);
      return matchesInvoice || matchesProduct || matchesDate;
    });
  }, [projectOrders, activeStatusTab, searchQuery]);

  const tabCounts = useMemo(() => {
    return {
      pending: projectOrders.filter((o) => matchesStgScreenshotStatusTab(o, 'pending')).length,
      processing: projectOrders.filter((o) => matchesStgScreenshotStatusTab(o, 'processing'))
        .length,
      cancelled: projectOrders.filter((o) => matchesStgScreenshotStatusTab(o, 'cancelled'))
        .length,
      completed: projectOrders.filter((o) => matchesStgScreenshotStatusTab(o, 'completed'))
        .length,
    };
  }, [projectOrders]);

  const handleProjectTabSwitch = (nextProject: StgProjectId) => {
    setActiveProjectId(nextProject);
    setHasAutoSelectedInitialTab(false);
    onProjectChange?.(nextProject);
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 pb-20">
      {/* 1. Reference Screenshot Golden-Orange Top Header Bar */}
      <div className="sticky top-0 z-30 bg-[#ffa000] text-white shadow-xs">
        <div className="max-w-3xl mx-auto px-3 sm:px-4 h-14 sm:h-16 flex items-center justify-between">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="p-2 -ml-1 rounded-full hover:bg-black/10 text-white transition-colors cursor-pointer shrink-0"
              aria-label="পিছনে যান"
              title="পিছনে যান"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-9 shrink-0" />
          )}

          <h1 className="text-base sm:text-xl font-bold tracking-tight text-center truncate px-2">
            {projectConfig.orderHistoryHeaderBn}
          </h1>

          <div className="w-9 shrink-0" />
        </div>

        {/* Optional Project Type Switcher (Regular Order / Monthly Package Order / Wholesale Order) */}
        {allowProjectSwitch && (
          <div className="bg-[#f59300] border-t border-white/15">
            <div className="max-w-3xl mx-auto px-3 py-2 flex items-center justify-center gap-1.5 sm:gap-2 overflow-x-auto">
              {STG_PROJECT_LIST.map((proj) => {
                const isSelected = proj.projectId === activeProjectId;
                const count = liveUserOrders.filter(
                  (o) =>
                    o.projectId === proj.projectId &&
                    (!customerUid || o.customerUid === customerUid)
                ).length;
                return (
                  <button
                    key={proj.projectId}
                    type="button"
                    onClick={() => handleProjectTabSwitch(proj.projectId)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer shrink-0 flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-white text-[#d84315] shadow-2xs'
                        : 'bg-black/15 text-white hover:bg-black/25'
                    }`}
                  >
                    <span>{proj.nameBn}</span>
                    {count > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold tabular-nums ${
                          isSelected
                            ? 'bg-[#ffa000]/20 text-[#d84315]'
                            : 'bg-white/20 text-white'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. Reference Screenshot Status Tabs Bar */}
        <div className="bg-white text-slate-800 border-b border-slate-200">
          <div className="max-w-3xl mx-auto grid grid-cols-4">
            {STATUS_TABS.map((tab) => {
              const isActive = activeStatusTab === tab.id;
              const count = tabCounts[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setHasAutoSelectedInitialTab(true);
                    setActiveStatusTab(tab.id);
                  }}
                  className={`relative py-3.5 px-1 text-center text-sm sm:text-base transition-colors cursor-pointer ${
                    isActive
                      ? 'text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-700 font-medium'
                  }`}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    <span>{tab.labelBn}</span>
                    {count > 0 && (
                      <span
                        className={`text-[11px] font-bold tabular-nums px-1.5 py-0.2 rounded-full ${
                          isActive
                            ? 'bg-[#eb4d1a]/10 text-[#eb4d1a]'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#e65100]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. Search Bar & Order Cards Container */}
      <div className="max-w-3xl mx-auto px-3.5 sm:px-4 pt-4 space-y-4">
        {/* Search Input matching Reference Screenshots */}
        <div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="সার্চ অর্ডার"
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#ffa000] transition-colors"
          />
        </div>

        {/* 4. Order Cards List or Empty State */}
        {filteredOrders.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-base sm:text-lg font-medium text-slate-900">
              কোনো অর্ডার নেই
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredOrders.map((order) => {
              const primaryItem = order.items[0];
              const extraItemCount = Math.max(0, order.items.length - 1);
              const productNameDisplay = primaryItem
                ? extraItemCount > 0
                  ? `${primaryItem.productName} (+${extraItemCount}টি পণ্য)`
                  : primaryItem.productName
                : projectConfig.nameBn;
              const productImageDisplay =
                primaryItem?.imageUrl ||
                'https://images.unsplash.com/photo-1615485500704-8e990f9900f7?auto=format&fit=crop&w=300&q=80';
              const statusLabelBn = getStgOrderStatusBanglaLabel(order.status);
              const formattedDate = formatStgOrderDateScreenshotStyle(order.createdAt);
              const orderTypeDisplay =
                STG_PROJECT_CONFIGS[order.projectId]?.orderTypeShortBn ||
                order.orderTypeLabelBn;
              const deliveryChargeCard = Number(order.deliveryChargeBdt || 0);
              const grandTotalCard = order.finalPayableAmountBdt + deliveryChargeCard;
              const hasPaymentTrackingCard =
                Boolean(order.paymentOption) ||
                Boolean(order.paymentStatus) ||
                typeof order.advancePaidBdt === 'number' ||
                typeof order.remainingCollectionBdt === 'number';
              const paymentStatusBadgeBn = getStgPaymentStatusLabelBn(
                order.paymentStatus,
                order.paymentOption
              );
              const paidNowCard = Number(order.advancePaidBdt ?? 0);
              const courierDueCard = Number(order.remainingCollectionBdt ?? 0);

              return (
                <div
                  key={order.orderId}
                  className="bg-white rounded-xl border border-slate-200/95 shadow-[0_1px_4px_rgba(15,23,42,0.06)] p-3.5 sm:p-4 flex items-center justify-between gap-3 sm:gap-4"
                >
                  {/* Left: Product Thumbnail Image */}
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-md overflow-hidden bg-slate-50 border border-slate-100 shrink-0">
                    <StgProductImage
                      src={productImageDisplay}
                      fallbackSrcs={[
                        'https://images.unsplash.com/photo-1615485500704-8e990f9900f7?auto=format&fit=crop&w=300&q=80',
                      ]}
                      alt={primaryItem?.productName || order.orderId}
                      containerClassName="w-full h-full"
                      className="w-full h-full object-cover"
                      compactFallback
                    />
                  </div>

                  {/* Center: Product Name, Invoice, Date, Real Quantity / Amount / Order Type */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-950 leading-snug line-clamp-2">
                      {productNameDisplay}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-500 font-normal truncate">
                      ইনভয়েস : {order.orderId}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-500 font-normal">
                      {formattedDate}
                    </p>
                    <div className="pt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs text-slate-600 font-medium">
                      <span>পরিমাণ: {order.totalQuantity}টি</span>
                      <span>•</span>
                      <span className="font-bold text-slate-800">
                        সর্বমোট: ৳{formatStgAmount(grandTotalCard)}
                      </span>
                      <span>•</span>
                      <span className="text-[#c42100] font-semibold">
                        {orderTypeDisplay}
                      </span>
                    </div>
                    {hasPaymentTrackingCard && (
                      <div className="pt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded font-bold border ${
                            order.paymentStatus === 'paid'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : order.paymentStatus === 'partially_paid'
                                ? 'bg-amber-50 text-amber-900 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {paymentStatusBadgeBn}
                        </span>
                        <span className="text-emerald-700 font-bold">
                          পরিশোধিত: ৳{formatStgAmount(paidNowCard)}
                        </span>
                        {courierDueCard > 0 && (
                          <span className="text-amber-800 font-bold">
                            • কুরিয়ারে বকেয়া: ৳{formatStgAmount(courierDueCard)}
                          </span>
                        )}
                      </div>
                    )}
                    {order.projectId === 'stg_wholesale' && (() => {
                      const comm = wholesaleCommissionByOrderId.get(order.orderId);
                      const bonusVal = Number(
                        comm?.extraProductValueBdt || order.wholesaleBonusProductValueBdt || 0
                      );
                      const isDelivered = order.status === 'delivered';
                      const isFulfilled =
                        comm?.fulfilmentStatus === 'fulfilled' ||
                        comm?.commissionStatus === 'fulfilled';
                      if (order.status === 'cancelled' || bonusVal <= 0) return null;
                      return (
                        <div className="pt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold border ${
                              isFulfilled
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : isDelivered
                                  ? 'bg-amber-50 text-amber-900 border-amber-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            <Gift className="w-3 h-3 shrink-0" />
                            <span>
                              ৫% অতিরিক্ত পণ্য: ৳{formatStgAmount(bonusVal)} •{' '}
                              {isFulfilled
                                ? 'সরবরাহ সম্পন্ন'
                                : isDelivered
                                  ? 'প্রাপ্য (সরবরাহের অপেক্ষায়)'
                                  : 'অর্ডার সম্পন্ন হলে হিসাব হবে'}
                            </span>
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Right: "বিস্তারিত" Button & Current Status Label Below */}
                  <div className="shrink-0 flex flex-col items-center justify-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedOrderForDetails(order)}
                      className="bg-[#eb4d1a] hover:bg-[#d84315] active:scale-[0.98] text-white font-bold text-xs sm:text-sm px-4 sm:px-5 py-1.5 sm:py-2 rounded-lg shadow-xs transition-all cursor-pointer"
                    >
                      বিস্তারিত
                    </button>
                    <span className="text-xs sm:text-sm text-slate-500 font-medium text-center">
                      {statusLabelBn}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ====================================================================
          MODAL: REAL ORDER DETAILS ("বিস্তারিত") & COURIER TRACKING
         ==================================================================== */}
      {selectedOrderForDetails && (() => {
        const activeOrder =
          liveUserOrders.find((o) => o.orderId === selectedOrderForDetails.orderId) ||
          selectedOrderForDetails;
        const trackingCheck = validateStgCourierTrackingUrl(activeOrder.courierTrackingUrl);
        const hasValidTrackingUrl = Boolean(
          trackingCheck.valid && trackingCheck.normalizedUrl
        );
        const memoSerial = getStgOrderMemoSerialNumber(activeOrder);
        const deliveryCharge = Number(activeOrder.deliveryChargeBdt || 0);
        const grandPayable = activeOrder.finalPayableAmountBdt + deliveryCharge;
        const hasPaymentTrackingModal =
          Boolean(activeOrder.paymentOption) ||
          Boolean(activeOrder.paymentMethod) ||
          Boolean(activeOrder.paymentStatus) ||
          typeof activeOrder.advancePaidBdt === 'number' ||
          typeof activeOrder.remainingCollectionBdt === 'number';
        const paymentOptionModalLabel =
          activeOrder.paymentOption === 'advance_10'
            ? '১০% অ্যাডভান্স পেমেন্ট'
            : activeOrder.paymentOption === 'full_payment'
              ? 'ফুল পেমেন্ট'
              : 'নির্ধারিত নয়';
        const paymentStatusModalLabel = getStgPaymentStatusLabelBn(
          activeOrder.paymentStatus,
          activeOrder.paymentOption
        );
        const paymentMethodModalLabel =
          activeOrder.paymentMethodLabelBn ||
          (activeOrder.paymentMethod === 'zinipay'
            ? 'Auto Payment (অনলাইন পেমেন্ট)'
            : activeOrder.paymentMethod === 'reseller_wallet'
              ? 'অ্যাকাউন্ট ব্যালেন্স (Wallet)'
              : activeOrder.paymentMethod === 'legacy_cod'
                ? 'ক্যাশ অন ডেলিভারি'
                : 'নির্ধারিত নয়');
        const paidNowModal = Number(activeOrder.advancePaidBdt ?? 0);
        const courierDueModal = Number(activeOrder.remainingCollectionBdt ?? 0);

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200">
              {/* Modal Header */}
              <div className="px-4 sm:px-5 py-3.5 bg-[#ffa000] text-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-extrabold truncate">
                    অর্ডারের বিবরণ ও কুরিয়ার ট্র্যাকিং
                  </h2>
                  <p className="text-xs text-white/95 font-medium truncate">
                    ইনভয়েস : {activeOrder.orderId} • মেমো নং: {memoSerial}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => printStgOrderMemo(activeOrder)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white text-slate-900 hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">মেমো প্রিন্ট</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadStgOrderMemoPdf(activeOrder)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white hover:bg-slate-800 font-bold text-xs transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedOrderForDetails(null)}
                    className="p-1.5 rounded-lg bg-black/15 hover:bg-black/25 text-white transition-colors cursor-pointer"
                    aria-label="বন্ধ করুন"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs sm:text-sm bg-white">
                {/* 1. অর্ডারের বিবরণ (Order Details Metadata) */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1.5 mb-1 flex items-center justify-between">
                    <span>অর্ডারের বিবরণ (Order Details)</span>
                    <span className="font-mono text-slate-800">{memoSerial}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-medium">Order ID (ইনভয়েস):</span>
                    <span className="font-mono font-bold text-slate-950">
                      {activeOrder.orderId}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-medium">Project Name (প্রজেক্ট):</span>
                    <span className="font-extrabold text-[#c42100]">
                      {activeOrder.projectNameBn} (
                      {STG_PROJECT_CONFIGS[activeOrder.projectId]?.orderTypeShortBn ||
                        activeOrder.orderTypeLabelBn}
                      )
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-medium flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span>Order Date (অর্ডারের তারিখ):</span>
                    </span>
                    <span className="font-semibold text-slate-900">
                      {formatStgOrderDateScreenshotStyle(activeOrder.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-medium">
                      Product Quantity (মোট পণ্যের পরিমাণ):
                    </span>
                    <span className="font-extrabold text-slate-900">
                      {toStgBanglaDigits(activeOrder.totalQuantity)} পিস
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-medium">
                      Total Amount (সর্বমোট মূল্য):
                    </span>
                    <span className="font-mono font-extrabold text-slate-950">
                      ৳{formatStgAmount(grandPayable)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-medium">
                      Current Order Status (বর্তমান স্ট্যাটাস):
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md bg-[#eb4d1a]/10 text-[#eb4d1a] font-extrabold">
                      {getStgOrderStatusBanglaLabel(activeOrder.status)}
                    </span>
                  </div>
                  {hasPaymentTrackingModal && (
                    <>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
                        <span className="text-slate-600 font-medium">পেমেন্ট স্ট্যাটাস:</span>
                        <span
                          className={`px-2.5 py-0.5 rounded-md font-extrabold ${
                            activeOrder.paymentStatus === 'paid'
                              ? 'bg-emerald-50 text-emerald-800'
                              : activeOrder.paymentStatus === 'partially_paid'
                                ? 'bg-amber-50 text-amber-900'
                                : 'bg-slate-200 text-slate-800'
                          }`}
                        >
                          {paymentStatusModalLabel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 font-medium">পেমেন্ট অপশন ও মাধ্যম:</span>
                        <span className="font-bold text-slate-900 text-right">
                          {paymentOptionModalLabel} • {paymentMethodModalLabel}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {/* 2. Courier Information & Track Your Parcel Section */}
                <div className="p-4 rounded-xl bg-white border-2 border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <h3 className="text-xs sm:text-sm font-extrabold text-slate-950 flex items-center gap-1.5">
                      <Truck className="w-4 h-4 text-[#eb4d1a]" />
                      <span>কুরিয়ার তথ্য ও পার্সেল ট্র্যাকিং (Courier Information)</span>
                    </h3>
                    {activeOrder.courierStatus && (
                      <span className="px-2.5 py-0.5 rounded-md bg-purple-50 text-purple-900 border border-purple-200 font-extrabold text-[11px]">
                        {activeOrder.courierStatus}
                      </span>
                    )}
                  </div>

                  {activeOrder.courierName ||
                  activeOrder.courierTrackingId ||
                  activeOrder.courierBookingDate ||
                  hasValidTrackingUrl ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 p-3 rounded-lg border border-slate-200">
                        <div>
                          <div className="text-[11px] text-slate-500 font-semibold">
                            Courier Company Name
                          </div>
                          <div className="font-extrabold text-slate-950">
                            {activeOrder.courierName || 'নির্ধারিত কুরিয়ার'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 font-semibold">
                            Tracking ID
                          </div>
                          <div className="font-mono font-bold text-slate-900">
                            {activeOrder.courierTrackingId || 'প্রযোজ্য নয়'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 font-semibold">
                            Courier Booking Date
                          </div>
                          <div className="font-bold text-slate-900">
                            {activeOrder.courierBookingDate || 'প্রযোজ্য নয়'}
                          </div>
                        </div>
                      </div>

                      {hasValidTrackingUrl ? (
                        <div className="pt-1">
                          <a
                            href={trackingCheck.normalizedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                          >
                            <Truck className="w-4 h-4" />
                            <span>Track Your Parcel (পার্সেল ট্র্যাক করুন)</span>
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-bold text-center text-xs">
                          কুরিয়ার তথ্য এখনো যুক্ত করা হয়নি
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 font-bold text-center text-xs sm:text-sm">
                      কুরিয়ার তথ্য এখনো যুক্ত করা হয়নি
                    </div>
                  )}
                </div>

                {/* 3. Product List & Shop Order Memo Table */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-[#eb4d1a]" />
                      <span>
                        অর্ডারকৃত পণ্যের মেমো তালিকা (মোট পরিমাণ:{' '}
                        {toStgBanglaDigits(activeOrder.totalQuantity)} পিস)
                      </span>
                    </h3>
                  </div>

                  <div className="overflow-x-auto rounded-xl border-2 border-slate-800 bg-white">
                    <table className="w-full border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-slate-100 text-slate-950 border-b-2 border-slate-800">
                          <th className="py-2 px-2.5 text-center font-extrabold border-r border-slate-300 w-14">
                            ক্রমিক
                          </th>
                          <th className="py-2 px-2.5 text-left font-extrabold border-r border-slate-300">
                            পণ্যের নাম
                          </th>
                          <th className="py-2 px-2.5 text-center font-extrabold border-r border-slate-300 w-20">
                            পরিমাণ
                          </th>
                          <th className="py-2 px-2.5 text-right font-extrabold border-r border-slate-300 w-24">
                            একক মূল্য
                          </th>
                          <th className="py-2 px-2.5 text-right font-extrabold w-28">
                            মোট মূল্য
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {activeOrder.items.map((item, idx) => (
                          <tr key={`${item.productId}-${idx}`} className="bg-white">
                            <td className="py-2.5 px-2.5 text-center font-extrabold text-slate-900 border-r border-slate-200">
                              {toStgBanglaDigits(idx + 1)}
                            </td>
                            <td className="py-2.5 px-2.5 border-r border-slate-200">
                              <div className="flex items-center gap-2.5">
                                <StgProductImage
                                  src={item.imageUrl}
                                  alt={item.productName}
                                  containerClassName="w-9 h-9 rounded-md border border-slate-200 shrink-0"
                                  className="w-full h-full object-cover"
                                  compactFallback
                                />
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-950 leading-snug">
                                    {item.productName}
                                  </p>
                                  {item.weightOrQuantity && (
                                    <p className="text-[11px] text-slate-500">
                                      {item.weightOrQuantity}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-bold text-slate-900 border-r border-slate-200">
                              {toStgBanglaDigits(item.quantity)} পিস
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-slate-900 border-r border-slate-200 tabular-nums">
                              ৳{formatStgAmount(item.unitMainPriceBdt)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono font-extrabold text-slate-950 tabular-nums">
                              ৳{formatStgAmount(item.lineMainPriceTotalBdt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 4. Memo Summary Breakdown */}
                <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80 space-y-1.5">
                  <div className="flex justify-between text-slate-700">
                    <span>মোট পণ্যমূল্য (Main Price):</span>
                    <span className="font-bold font-mono tabular-nums">
                      ৳{formatStgAmount(activeOrder.totalMainPriceBdt)}
                    </span>
                  </div>

                  {activeOrder.projectId === 'stg_wholesale' ? (
                    <>
                      {activeOrder.wholesaleBonusProductValueBdt > 0 && (
                        <div className="flex justify-between text-amber-900 font-bold">
                          <span>
                            অতিরিক্ত পণ্যের মূল্য (+{toStgBanglaDigits(activeOrder.wholesaleBonusRatePercent)}% পণ্য বোনাস):
                          </span>
                          <span className="font-mono tabular-nums">
                            +৳{formatStgAmount(activeOrder.wholesaleBonusProductValueBdt)}
                          </span>
                        </div>
                      )}
                      {activeOrder.totalReceivableProductValueBdt > 0 && (
                        <div className="flex justify-between text-emerald-700 font-extrabold">
                          <span>মোট প্রাপ্য পণ্যের মূল্য:</span>
                          <span className="font-mono tabular-nums">
                            ৳{formatStgAmount(activeOrder.totalReceivableProductValueBdt)}
                          </span>
                        </div>
                      )}
                    </>
                  ) : (
                    activeOrder.discountAmountBdt > 0 && (
                      <div className="flex justify-between text-emerald-700 font-bold">
                        <span>
                          প্রযোজ্য Discount ({toStgBanglaDigits(activeOrder.discountRatePercent)}% সাশ্রয়):
                        </span>
                        <span className="font-mono tabular-nums">
                          −৳{formatStgAmount(activeOrder.discountAmountBdt)}
                        </span>
                      </div>
                    )
                  )}

                  <div className="flex justify-between text-slate-700">
                    <span>ডেলিভারি চার্জ (Delivery Charge):</span>
                    <span className="font-bold font-mono tabular-nums">
                      ৳{formatStgAmount(deliveryCharge)}
                    </span>
                  </div>

                  <div className="flex justify-between text-sm sm:text-base font-extrabold text-[#eb4d1a] pt-1.5 border-t border-amber-200">
                    <span>সর্বমোট হিসাব (চূড়ান্ত প্রদেয়):</span>
                    <span className="font-mono tabular-nums">
                      ৳{formatStgAmount(grandPayable)}
                    </span>
                  </div>

                  {hasPaymentTrackingModal && (
                    <div className="pt-2 mt-1 border-t border-dashed border-amber-300 grid grid-cols-2 gap-2">
                      <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5">
                        <div className="text-[11px] font-bold text-emerald-800">এখন পরিশোধিত</div>
                        <div className="font-mono font-extrabold text-emerald-950 tabular-nums">
                          ৳{formatStgAmount(paidNowModal)}
                        </div>
                      </div>
                      <div
                        className={`rounded-lg border px-2.5 py-1.5 ${
                          courierDueModal > 0
                            ? 'bg-white border-amber-300'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div
                          className={`text-[11px] font-bold ${
                            courierDueModal > 0 ? 'text-amber-800' : 'text-slate-600'
                          }`}
                        >
                          কুরিয়ারে বকেয়া
                        </div>
                        <div
                          className={`font-mono font-extrabold tabular-nums ${
                            courierDueModal > 0 ? 'text-amber-950' : 'text-slate-900'
                          }`}
                        >
                          ৳{formatStgAmount(courierDueModal)}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 4B. Wholesale 5% Extra-Product Commission & Fulfilment Status (Non-Cash) */}
                {activeOrder.projectId === 'stg_wholesale' &&
                  activeOrder.status !== 'cancelled' && (() => {
                    const comm = wholesaleCommissionByOrderId.get(activeOrder.orderId);
                    const subtotalBdt = Number(
                      comm?.wholesaleSubtotalBdt ?? activeOrder.finalPayableAmountBdt ?? 0
                    );
                    const extraValueBdt = Number(
                      comm && comm.commissionStatus !== 'pending'
                        ? comm.extraProductValueBdt
                        : activeOrder.wholesaleBonusProductValueBdt ||
                            Math.round(subtotalBdt * 0.05 * 100) / 100
                    );
                    const isDelivered = activeOrder.status === 'delivered';
                    const isFulfilled =
                      comm?.fulfilmentStatus === 'fulfilled' ||
                      comm?.commissionStatus === 'fulfilled';

                    return (
                      <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-300 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-xs sm:text-sm font-extrabold text-amber-950 flex items-center gap-1.5">
                            <Gift className="w-4 h-4 text-amber-700 shrink-0" />
                            <span>৫% অতিরিক্ত পণ্য কমিশন ও সরবরাহ স্ট্যাটাস</span>
                          </h4>
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-[11px] font-extrabold border ${
                              isFulfilled
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : isDelivered
                                  ? 'bg-amber-100 text-amber-950 border-amber-300'
                                  : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {isFulfilled
                              ? 'সরবরাহ সম্পন্ন'
                              : isDelivered
                                ? 'প্রাপ্য (সরবরাহের অপেক্ষায়)'
                                : 'অপেক্ষমাণ (অর্ডার সম্পন্ন হলে হিসাব হবে)'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-lg bg-white border border-amber-200 px-2.5 py-1.5">
                            <div className="text-[11px] text-slate-500 font-semibold">
                              হোলসেল রেট সাবটোটাল
                            </div>
                            <div className="font-mono font-extrabold text-slate-900 tabular-nums">
                              ৳{formatStgAmount(subtotalBdt)}
                            </div>
                          </div>
                          <div className="rounded-lg bg-white border border-amber-200 px-2.5 py-1.5">
                            <div className="text-[11px] text-amber-800 font-semibold">
                              ৫% অতিরিক্ত পণ্যের মূল্য
                            </div>
                            <div className="font-mono font-extrabold text-[#c42100] tabular-nums">
                              +৳{formatStgAmount(extraValueBdt)}
                            </div>
                          </div>
                        </div>

                        {comm?.fulfilledAt && (
                          <p className="text-[11px] text-emerald-800 font-bold">
                            সরবরাহ সম্পন্ন তারিখ: {formatStgOrderDateScreenshotStyle(comm.fulfilledAt)}
                          </p>
                        )}
                        {comm?.adminNote && (
                          <p className="text-[11px] text-slate-700 bg-white rounded-lg px-2.5 py-1.5 border border-amber-200">
                            অ্যাডমিন নোট: {comm.adminNote}
                          </p>
                        )}

                        <p className="text-[11px] text-amber-900 font-medium leading-snug">
                          * এই ৫% কমিশন নগদ টাকা নয় এবং মূল ওয়ালেট ব্যালেন্সে যোগ বা উত্তোলনযোগ্য নয়। অর্ডার সম্পন্ন (Delivered) হলে কোম্পানি থেকে অতিরিক্ত পণ্য সরবরাহ করা হয়।
                        </p>
                      </div>
                    );
                  })()}

                {/* 5. Customer & Delivery Details (Strictly WITHOUT Admin Note!) */}
                {(activeOrder.customerName ||
                  activeOrder.customerPhone ||
                  activeOrder.deliveryAddress) && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <p className="font-extrabold text-slate-900 mb-1">
                      গ্রাহক ও ডেলিভারি ঠিকানা
                    </p>
                    {activeOrder.customerName && (
                      <p className="text-slate-700 flex items-center gap-2">
                        <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{activeOrder.customerName}</span>
                      </p>
                    )}
                    {activeOrder.customerPhone && (
                      <p className="text-slate-700 flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{activeOrder.customerPhone}</span>
                      </p>
                    )}
                    {activeOrder.deliveryAddress && (
                      <p className="text-slate-700 flex items-start gap-2">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span>
                          {activeOrder.deliveryAddress}
                          {activeOrder.district ? `, ${activeOrder.district}` : ''}
                        </span>
                      </p>
                    )}
                    {activeOrder.notes && (
                      <p className="text-slate-600 pt-1 border-t border-slate-200/80">
                        <span className="font-bold">নোট:</span> {activeOrder.notes}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => printStgOrderMemo(activeOrder)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>মেমো প্রিন্ট করুন</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadStgOrderMemoPdf(activeOrder)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>PDF ডাউনলোড</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrderForDetails(null)}
                  className="px-6 py-2 rounded-xl bg-[#eb4d1a] hover:bg-[#d84315] text-white font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                >
                  বন্ধ করুন
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};


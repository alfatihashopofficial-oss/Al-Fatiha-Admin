import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  Package,
  Search,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { FreelancingItem, FreelancingOrderRecord, FreelancingOrderStatus } from '../../types/commerce';
import {
  FreelancingMyOrdersTab,
  formatFreelancingOrderDateTime,
  mapFreelancingStatusToMyOrdersTab,
  resolveFreelancingOrderProductImage,
  sanitizeFreelancingOrderForCustomer,
} from '../../services/freelancingService';

interface FreelancingOrderHistoryPanelProps {
  orders: FreelancingOrderRecord[];
  ordersLoading?: boolean;
  catalogItems?: FreelancingItem[];
  isAuthenticated: boolean;
  isBn?: boolean;
  initialOpenOrderId?: string | null;
  onNavigateToLogin?: () => void;
  onNavigateToCatalog?: () => void;
}

const ORDER_TABS: Array<{
  id: FreelancingMyOrdersTab;
  labelBn: string;
  labelEn: string;
}> = [
  { id: 'pending', labelBn: 'পেন্ডিং', labelEn: 'Pending' },
  { id: 'processing', labelBn: 'প্রক্রিয়াধীন', labelEn: 'Processing' },
  { id: 'cancelled', labelBn: 'বাতিল', labelEn: 'Cancelled' },
  { id: 'completed', labelBn: 'সম্পন্ন', labelEn: 'Completed' },
];

function getConciseStatusMeta(status: FreelancingOrderStatus, isBn: boolean) {
  if (status === 'completed') {
    return {
      label: isBn ? 'সম্পন্ন' : 'Completed',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      textClass: 'text-emerald-700',
    };
  }
  if (status === 'cancelled') {
    return {
      label: isBn ? 'বাতিল' : 'Cancelled',
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
      textClass: 'text-rose-700',
    };
  }
  if (status === 'confirmed' || status === 'processing') {
    return {
      label: isBn ? 'প্রক্রিয়াধীন' : 'Processing',
      badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
      textClass: 'text-indigo-700',
    };
  }
  return {
    label: isBn ? 'পেন্ডিং' : 'Pending',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    textClass: 'text-amber-700',
  };
}

function getDetailedStatusLabel(status: FreelancingOrderStatus, isBn: boolean): string {
  switch (status) {
    case 'confirmed':
      return isBn ? 'কনফার্মড (প্রক্রিয়াধীন)' : 'Confirmed';
    case 'processing':
      return isBn ? 'প্রক্রিয়াধীন' : 'Processing';
    case 'completed':
      return isBn ? 'সম্পন্ন (ডেলিভার্ড)' : 'Completed';
    case 'cancelled':
      return isBn ? 'বাতিল' : 'Cancelled';
    default:
      return isBn ? 'পেন্ডিং' : 'Pending';
  }
}

function getPaymentMethodLabel(order: FreelancingOrderRecord, isBn: boolean): string {
  if (order.paymentMethod === 'wallet') {
    return isBn ? 'মেইন ওয়ালেট (পে ওয়ালেট)' : 'Main Wallet';
  }
  return isBn ? 'অনলাইন / ম্যানুয়াল পেমেন্ট' : 'Online / Manual Payment';
}

function getPaymentStatusMeta(order: FreelancingOrderRecord, isBn: boolean) {
  switch (order.paymentStatus) {
    case 'wallet_finalized':
      return {
        label: isBn ? 'পেইড (ওয়ালেট চূড়ান্ত)' : 'Paid (Wallet Finalized)',
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'wallet_reserved':
      return {
        label: isBn ? 'হোল্ড / সংরক্ষিত (ওয়ালেট)' : 'Reserved in Wallet',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'wallet_refunded':
      return {
        label: isBn ? 'ওয়ালেটে রিফান্ড সম্পন্ন' : 'Refunded to Wallet',
        badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
      };
    default:
      return {
        label: isBn ? 'পেমেন্ট যাচাই পেন্ডিং' : 'Verification Pending',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

export const FreelancingOrderHistoryPanel: React.FC<FreelancingOrderHistoryPanelProps> = ({
  orders,
  ordersLoading = false,
  catalogItems,
  isAuthenticated,
  isBn = true,
  initialOpenOrderId,
  onNavigateToLogin,
  onNavigateToCatalog,
}) => {
  const [activeTab, setActiveTab] = useState<FreelancingMyOrdersTab>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(initialOpenOrderId || null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const hasAutoSelectedTabRef = useRef(false);

  const sanitizedOrders = useMemo(
    () => orders.map((order) => sanitizeFreelancingOrderForCustomer(order)),
    [orders]
  );

  // Sync deep link initialOpenOrderId if provided
  useEffect(() => {
    if (!initialOpenOrderId) return;
    const match = sanitizedOrders.find((o) => o.orderId === initialOpenOrderId);
    if (match) {
      setSelectedOrderId(match.orderId);
      setActiveTab(mapFreelancingStatusToMyOrdersTab(match.status));
      hasAutoSelectedTabRef.current = true;
    }
  }, [initialOpenOrderId, sanitizedOrders]);

  // Select the first non-empty tab once on initial load if Pending is empty
  useEffect(() => {
    if (hasAutoSelectedTabRef.current || sanitizedOrders.length === 0) return;
    hasAutoSelectedTabRef.current = true;
    const hasPending = sanitizedOrders.some(
      (o) => mapFreelancingStatusToMyOrdersTab(o.status) === 'pending'
    );
    if (hasPending) return;
    const hasProcessing = sanitizedOrders.some(
      (o) => mapFreelancingStatusToMyOrdersTab(o.status) === 'processing'
    );
    if (hasProcessing) {
      setActiveTab('processing');
      return;
    }
    const hasCompleted = sanitizedOrders.some(
      (o) => mapFreelancingStatusToMyOrdersTab(o.status) === 'completed'
    );
    if (hasCompleted) {
      setActiveTab('completed');
      return;
    }
    const hasCancelled = sanitizedOrders.some(
      (o) => mapFreelancingStatusToMyOrdersTab(o.status) === 'cancelled'
    );
    if (hasCancelled) {
      setActiveTab('cancelled');
    }
  }, [sanitizedOrders]);

  const tabCounts = useMemo(() => {
    const counts: Record<FreelancingMyOrdersTab, number> = {
      pending: 0,
      processing: 0,
      cancelled: 0,
      completed: 0,
    };
    for (const order of sanitizedOrders) {
      counts[mapFreelancingStatusToMyOrdersTab(order.status)] += 1;
    }
    return counts;
  }, [sanitizedOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sanitizedOrders.filter((order) => {
      if (mapFreelancingStatusToMyOrdersTab(order.status) !== activeTab) {
        return false;
      }
      if (!q) return true;
      return (
        order.orderId.toLowerCase().includes(q) ||
        order.itemName.toLowerCase().includes(q) ||
        order.categoryName.toLowerCase().includes(q) ||
        (order.selectedPackageLabel || '').toLowerCase().includes(q)
      );
    });
  }, [sanitizedOrders, activeTab, searchQuery]);

  // Keep selected order synced in real time when admin updates status
  const selectedOrder = useMemo(() => {
    if (!selectedOrderId) return null;
    return sanitizedOrders.find((o) => o.orderId === selectedOrderId) || null;
  }, [sanitizedOrders, selectedOrderId]);

  const handleCopyText = (key: string, value: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="bg-gradient-to-r from-[#F59E0B] via-[#FB923C] to-[#F97316] px-4 py-3.5 text-center">
          <h2 className="text-base sm:text-lg font-extrabold text-white tracking-tight">
            {isBn ? 'আমার অর্ডার' : 'My Orders'}
          </h2>
        </div>
        <div className="p-8 text-center space-y-3">
          <ClipboardList className="w-10 h-10 text-amber-500 mx-auto" />
          <p className="text-sm font-bold text-slate-800">
            {isBn
              ? 'আপনার ডিজিটাল প্রোডাক্ট ও সার্ভিস অর্ডার দেখতে লগইন করুন'
              : 'Please log in to view your digital product & service orders'}
          </p>
          {onNavigateToLogin && (
            <button
              type="button"
              onClick={onNavigateToLogin}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-bold cursor-pointer"
            >
              {isBn ? 'লগইন পেজে যান' : 'Go to Login'}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="freelancing-my-orders-panel"
      className="max-w-3xl mx-auto bg-[#F8FAFC] rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
    >
      {/* Top Amber Header Bar (Matches Screenshot) */}
      <div className="bg-gradient-to-r from-[#FFA000] via-[#FF9800] to-[#F57C00] px-4 py-3.5 text-center">
        <h2 className="text-base sm:text-lg font-extrabold text-white tracking-wide">
          {isBn ? 'আমার অর্ডার' : 'My Orders'}
        </h2>
      </div>

      {/* 4 Status Filter Tabs with Active Bottom Underline */}
      <div className="bg-white border-b border-slate-200 grid grid-cols-4">
        {ORDER_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const count = tabCounts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`freelancing-orders-tab-${tab.id}`}
              onClick={() => {
                hasAutoSelectedTabRef.current = true;
                setActiveTab(tab.id);
              }}
              className={`relative py-3 px-1.5 text-center text-xs sm:text-[13.5px] font-bold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                isActive ? 'text-slate-900' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <span>{isBn ? tab.labelBn : tab.labelEn}</span>
              {count > 0 && (
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full leading-tight ${
                    isActive
                      ? 'bg-orange-100 text-[#EA580C] font-extrabold'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {count}
                </span>
              )}
              {isActive && (
                <span className="absolute bottom-0 inset-x-0 h-[3px] bg-[#EA580C] rounded-t-full" />
              )}
            </button>
          );
        })}
      </div>

      {/* Search Bar */}
      <div className="p-3 sm:p-4 space-y-3">
        <div className="relative bg-white rounded-xl border border-slate-200 shadow-2xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isBn ? 'সার্চ অর্ডার' : 'Search order'}
            aria-label={isBn ? 'সার্চ অর্ডার' : 'Search order'}
            className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 bg-transparent rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400/50"
          />
        </div>

        {/* Orders List */}
        {ordersLoading ? (
          <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#EA580C] mx-auto" />
            <p className="text-xs text-slate-500 font-medium">
              {isBn ? 'অর্ডার তথ্য লোড হচ্ছে...' : 'Loading orders...'}
            </p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 sm:p-10 text-center space-y-3">
            <Package className="w-9 h-9 text-slate-300 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-800">
                {searchQuery.trim()
                  ? isBn
                    ? 'সার্চ অনুযায়ী কোনো অর্ডার পাওয়া যায়নি'
                    : 'No matching orders found'
                  : isBn
                  ? `"${ORDER_TABS.find((t) => t.id === activeTab)?.labelBn}" ট্যাবে কোনো অর্ডার নেই`
                  : `No orders in "${ORDER_TABS.find((t) => t.id === activeTab)?.labelEn}"`}
              </p>
              <p className="text-xs text-slate-500">
                {isBn
                  ? 'ফ্রিল্যান্সিং হাব থেকে ডিজিটাল প্রোডাক্ট বা সার্ভিস অর্ডার করলে এখানে তাৎক্ষণিকভাবে দেখা যাবে।'
                  : 'Digital product or service orders placed through Freelancing Hub appear here automatically.'}
              </p>
            </div>
            {onNavigateToCatalog && (
              <button
                type="button"
                onClick={onNavigateToCatalog}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isBn ? 'ফ্রিল্যান্সিং হাব দেখুন' : 'Browse Freelancing Hub'}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5" data-testid="freelancing-order-cards-list">
            {filteredOrders.map((order) => {
              const imgUrl = resolveFreelancingOrderProductImage(order, catalogItems);
              const showImg = Boolean(imgUrl) && !brokenImages[order.orderId];
              const statusMeta = getConciseStatusMeta(order.status, isBn);
              const formattedDateTime = formatFreelancingOrderDateTime(order.createdAt);

              return (
                <article
                  key={order.orderId}
                  data-testid={`freelancing-order-card-${order.orderId}`}
                  className="bg-white rounded-xl border border-slate-200/90 border-l-2 border-l-[#3B82F6] shadow-2xs hover:shadow-xs transition-shadow p-3.5 sm:p-4 flex items-center justify-between gap-3"
                >
                  {/* Left: Actual Ordered Product Image Thumbnail */}
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-lg border border-slate-100 bg-slate-50 overflow-hidden flex items-center justify-center shrink-0">
                    {showImg ? (
                      <img
                        src={imgUrl}
                        alt={order.itemName}
                        className="w-full h-full object-cover"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [order.orderId]: true }))
                        }
                      />
                    ) : (
                      <Package className="w-6 h-6 text-slate-400" />
                    )}
                  </div>

                  {/* Center: Bold Name, Invoice/Order ID, Formatted Date & Time, Price (No Mobile/Email on Main Card) */}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <h3 className="text-[13.5px] sm:text-[15px] font-extrabold text-slate-900 line-clamp-2 leading-snug">
                      {order.itemName}
                    </h3>
                    <div className="text-xs sm:text-[13px] text-slate-500 font-medium truncate tabular-nums">
                      {isBn ? 'ইনভয়েস' : 'Invoice'} : {order.orderId}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] sm:text-xs text-slate-500 tabular-nums">
                      <span>{formattedDateTime}</span>
                      <span className="font-bold text-slate-700">৳{order.totalAmountBdt}</span>
                    </div>
                  </div>

                  {/* Right: Prominent Orange-Red Details Button & Status Label Below */}
                  <div className="shrink-0 flex flex-col items-center justify-center gap-1">
                    <button
                      type="button"
                      data-testid={`freelancing-order-details-btn-${order.orderId}`}
                      onClick={() => setSelectedOrderId(order.orderId)}
                      className="px-3.5 sm:px-4 py-1.5 rounded-md bg-[#F4511E] hover:bg-[#D84315] active:scale-[0.98] text-white text-xs sm:text-[13px] font-bold shadow-xs transition-all cursor-pointer whitespace-nowrap"
                    >
                      {isBn ? 'বিস্তারিত' : 'Details'}
                    </button>
                    <span
                      className={`text-[11px] sm:text-xs font-semibold ${statusMeta.textClass}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* ORDER DETAILS MODAL */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={() => setSelectedOrderId(null)}
        >
          <div
            data-testid="freelancing-order-details-modal"
            className="bg-white w-full max-w-xl rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Header */}
            <div className="bg-gradient-to-r from-[#FFA000] to-[#F57C00] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-amber-50 block">
                  {isBn ? 'ডিজিটাল অর্ডার বিস্তারিত' : 'Digital Order Details'}
                </span>
                <h3 className="text-sm sm:text-base font-extrabold text-white truncate font-mono">
                  #{selectedOrder.orderId}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {/* Product Summary Header */}
              {(() => {
                const detailImg = resolveFreelancingOrderProductImage(selectedOrder, catalogItems);
                const statusMeta = getConciseStatusMeta(selectedOrder.status, isBn);
                const paymentMeta = getPaymentStatusMeta(selectedOrder, isBn);
                const customerNoteDisplay =
                  selectedOrder.customerUpdateNote || selectedOrder.adminNote || '';
                const historyList = Array.isArray(selectedOrder.statusHistory)
                  ? [...selectedOrder.statusHistory].reverse()
                  : [];

                return (
                  <>
                    <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border border-slate-200 bg-white overflow-hidden flex items-center justify-center shrink-0">
                        {detailImg && !brokenImages[`modal-${selectedOrder.orderId}`] ? (
                          <img
                            src={detailImg}
                            alt={selectedOrder.itemName}
                            className="w-full h-full object-cover"
                            onError={() =>
                              setBrokenImages((prev) => ({
                                ...prev,
                                [`modal-${selectedOrder.orderId}`]: true,
                              }))
                            }
                          />
                        ) : (
                          <Package className="w-7 h-7 text-slate-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${statusMeta.badgeClass}`}
                          >
                            {getDetailedStatusLabel(selectedOrder.status, isBn)}
                          </span>
                          <span className="text-[11px] text-slate-500 font-medium">
                            {selectedOrder.categoryName}
                          </span>
                        </div>
                        <h4 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                          {selectedOrder.itemName}
                        </h4>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 font-mono">
                          <span>
                            {isBn ? 'প্রোডাক্ট আইডি:' : 'Product ID:'} {selectedOrder.itemId}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyText('orderId', selectedOrder.orderId)}
                            className="inline-flex items-center gap-1 text-[#EA580C] hover:underline font-sans font-semibold cursor-pointer"
                          >
                            {copiedKey === 'orderId' ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{isBn ? 'অর্ডার আইডি কপি' : 'Copy Order ID'}</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Key Order Metrics Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-white border border-slate-200">
                        <span className="text-[11px] text-slate-500 block">
                          {isBn ? 'অর্ডারের সময়' : 'Order Date & Time'}
                        </span>
                        <span className="font-bold text-slate-900 mt-0.5 block tabular-nums">
                          {formatFreelancingOrderDateTime(selectedOrder.createdAt)}
                        </span>
                      </div>

                      <div className="p-3 rounded-xl bg-white border border-slate-200">
                        <span className="text-[11px] text-slate-500 block">
                          {isBn ? 'পরিমাণ ও প্যাকেজ' : 'Qty & Package'}
                        </span>
                        <span className="font-bold text-slate-900 mt-0.5 block">
                          {selectedOrder.quantity} {isBn ? 'টি' : 'pcs'}
                          {selectedOrder.selectedPackageLabel
                            ? ` · ${selectedOrder.selectedPackageLabel}`
                            : ''}
                        </span>
                      </div>

                      <div className="col-span-2 sm:col-span-1 p-3 rounded-xl bg-orange-50/70 border border-orange-200">
                        <span className="text-[11px] text-orange-800 block font-semibold">
                          {isBn ? 'মোট মূল্য' : 'Total Price'}
                        </span>
                        <span className="text-base font-extrabold text-[#EA580C] tabular-nums">
                          ৳{selectedOrder.totalAmountBdt}
                        </span>
                      </div>
                    </div>

                    {/* Payment Method & Payment Status (Kept Strictly Separate from Order Status) */}
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                        <CreditCard className="w-4 h-4 text-[#EA580C]" />
                        <span>{isBn ? 'পেমেন্ট তথ্য' : 'Payment Information'}</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <span className="text-[11px] text-slate-500 block">
                            {isBn ? 'পেমেন্ট পদ্ধতি' : 'Payment Method'}
                          </span>
                          <span className="font-semibold text-slate-900">
                            {getPaymentMethodLabel(selectedOrder, isBn)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block">
                            {isBn ? 'পেমেন্ট স্ট্যাটাস' : 'Payment Status'}
                          </span>
                          <span
                            className={`inline-block mt-0.5 px-2 py-0.5 rounded border text-[11px] font-bold ${paymentMeta.badgeClass}`}
                          >
                            {paymentMeta.label}
                          </span>
                        </div>
                        {selectedOrder.paymentReference && (
                          <div className="sm:col-span-2">
                            <span className="text-[11px] text-slate-500 block">
                              {isBn ? 'পেমেন্ট / ট্রানজ্যাকশন রেফারেন্স' : 'Payment Reference'}
                            </span>
                            <span className="font-mono font-semibold text-slate-800 break-all">
                              {selectedOrder.paymentReference}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Customer-Provided Fulfillment Info (Authorized Owner Only Inside Details Modal) */}
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                      <div className="text-xs font-bold text-slate-800">
                        {isBn
                          ? 'প্রদত্ত ডেলিভারি / সাবস্ক্রিপশন তথ্য'
                          : 'Provided Fulfillment Information'}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-[11px] text-slate-500 block">
                            {isBn ? 'গ্রাহকের নাম' : 'Customer Name'}
                          </span>
                          <span className="font-semibold text-slate-900">
                            {selectedOrder.customerName}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block">
                            {isBn ? 'মোবাইল নাম্বার' : 'Mobile Number'}
                          </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {selectedOrder.customerPhone}
                          </span>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-[11px] text-slate-500 block">
                            {isBn
                              ? 'অ্যাক্সেস ইমেইল / লিংক / অ্যাকাউন্ট'
                              : 'Target Email / Link / Account'}
                          </span>
                          <span className="font-medium text-slate-900 break-all">
                            {selectedOrder.targetUrlOrAccount}
                          </span>
                        </div>
                        {selectedOrder.customerNotes && (
                          <div className="sm:col-span-2">
                            <span className="text-[11px] text-slate-500 block">
                              {isBn ? 'অতিরিক্ত নোট' : 'Notes'}
                            </span>
                            <span className="text-slate-700 whitespace-pre-line">
                              {selectedOrder.customerNotes}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Fulfillment Reference / Delivery Proof */}
                    {selectedOrder.fulfillmentReference && (
                      <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                            <span>
                              {isBn
                                ? 'ডেলিভারি / অ্যাক্টিভেশন রেফারেন্স'
                                : 'Delivery / Activation Reference'}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText('fulfillRef', selectedOrder.fulfillmentReference || '')
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 hover:underline cursor-pointer"
                          >
                            {copiedKey === 'fulfillRef' ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{isBn ? 'কপি' : 'Copy'}</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="text-xs font-mono font-semibold text-emerald-950 break-all">
                          {selectedOrder.fulfillmentReference}
                        </p>
                      </div>
                    )}

                    {/* Cancellation Reason */}
                    {selectedOrder.status === 'cancelled' && selectedOrder.cancelReason && (
                      <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-900">
                          <XCircle className="w-4 h-4 text-rose-600" />
                          <span>{isBn ? 'বাতিলের কারণ' : 'Cancellation Reason'}</span>
                        </div>
                        <p className="text-xs text-rose-900">{selectedOrder.cancelReason}</p>
                      </div>
                    )}

                    {/* Customer-Visible Admin Update Note */}
                    {customerNoteDisplay && (
                      <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1">
                        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                          <AlertCircle className="w-4 h-4 text-amber-600" />
                          <span>{isBn ? 'অ্যাডমিন আপডেট নোট' : 'Admin Update'}</span>
                        </div>
                        <p className="text-xs text-slate-800 whitespace-pre-line">
                          {customerNoteDisplay}
                        </p>
                      </div>
                    )}

                    {/* Status History Timeline */}
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                        <Calendar className="w-4 h-4 text-[#EA580C]" />
                        <span>{isBn ? 'স্ট্যাটাস হিস্ট্রি' : 'Status Timeline'}</span>
                      </div>
                      {historyList.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          {isBn ? 'কোনো স্ট্যাটাস আপডেট নেই।' : 'No status updates yet.'}
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {historyList.map((ev, idx) => {
                            const evStatusMeta = getConciseStatusMeta(ev.status, isBn);
                            return (
                              <div
                                key={ev.eventId || `${ev.updatedAt}-${idx}`}
                                className="flex items-start gap-2.5 text-xs pb-2 border-b last:border-b-0 border-slate-100"
                              >
                                <Clock className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span
                                      className={`px-2 py-0.5 rounded border text-[10px] font-bold ${evStatusMeta.badgeClass}`}
                                    >
                                      {getDetailedStatusLabel(ev.status, isBn)}
                                    </span>
                                    <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                                      {formatFreelancingOrderDateTime(ev.updatedAt)}
                                    </span>
                                  </div>
                                  {(ev.customerNote || ev.note) && (
                                    <p className="text-slate-700 leading-relaxed">
                                      {ev.customerNote || ev.note}
                                    </p>
                                  )}
                                  {ev.reason && (
                                    <p className="text-[11px] text-rose-700 font-medium">
                                      {isBn ? 'কারণ:' : 'Reason:'} {ev.reason}
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                {isBn ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  Clock,
  Cpu,
  Globe,
  Heart,
  Layers,
  Loader2,
  Palette,
  Search,
  SlidersHorizontal,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import {
  AuthSessionState,
  FranchisingCategory,
  FranchisingCategoryBanner,
  FranchisingItem,
  FranchisingOrderPaymentMethod,
  FranchisingOrderRecord,
  FranchisingOrderStatus,
  KnownRoutePath,
  ResellerWalletRecord,
  UserDeliveryProfile,
} from '../../types/commerce';
import {
  FranchisingSortOption,
  computeFranchisingDiscountPercent,
  createFranchisingIdempotencyKey,
  filterVisibleFranchisingItems,
  getEffectiveFranchisingItemPrices,
  mergeWithCoreFranchisingCategories,
  submitFranchisingOrder,
  subscribeToEnabledFranchisingCategories,
  subscribeToMyFranchisingOrders,
  subscribeToPublishedFranchisingItems,
} from '../../services/franchisingService';
import { subscribeToResellerWallet } from '../../services/firebaseClient';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface FranchisingViewProps {
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  onNavigate: (path: KnownRoutePath) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
  favoriteProductIds?: string[];
  onToggleFavoriteItem?: (item: FranchisingItem) => void;
  initialSelectedItemId?: string | null;
  onConsumeInitialItem?: () => void;
}

const ORDER_STATUS_META: Record<
  FranchisingOrderStatus,
  { labelBn: string; textClass: string }
> = {
  pending: {
    labelBn: 'অপেক্ষমাণ (Pending)',
    textClass: 'text-amber-700',
  },
  confirmed: {
    labelBn: 'নিশ্চিতকৃত (Confirmed)',
    textClass: 'text-sky-700',
  },
  processing: {
    labelBn: 'চলমান (Processing)',
    textClass: 'text-indigo-700',
  },
  completed: {
    labelBn: 'সম্পন্ন ও ভেরিফাইড (Completed)',
    textClass: 'text-emerald-700',
  },
  cancelled: {
    labelBn: 'বাতিল (Cancelled)',
    textClass: 'text-rose-700',
  },
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending_verification: 'রেফারেন্স যাচাইয়ের অপেক্ষায়',
  wallet_reserved: 'ওয়ালেট থেকে সংরক্ষিত (Reserved)',
  wallet_finalized: 'ওয়ালেট পেমেন্ট সম্পন্ন',
  wallet_refunded: 'ওয়ালেটে রিফান্ডকৃত',
};

function renderCategoryFallbackVisual(categoryId: string, categoryName: string) {
  const lower = `${categoryId} ${categoryName}`.toLowerCase();
  if (lower.includes('design') || lower.includes('creative')) {
    return <Palette className="w-8 h-8 text-emerald-800/70" />;
  }
  if (lower.includes('social') || lower.includes('media') || lower.includes('smm')) {
    return <Globe className="w-8 h-8 text-emerald-800/70" />;
  }
  if (lower.includes('other')) {
    return <Cpu className="w-8 h-8 text-emerald-800/70" />;
  }
  return <Sparkles className="w-8 h-8 text-emerald-800/70" />;
}

export const FranchisingView: React.FC<FranchisingViewProps> = ({
  authSession,
  userProfile,
  onNavigate,
  onShowToast,
  favoriteProductIds = [],
  onToggleFavoriteItem,
  initialSelectedItemId,
  onConsumeInitialItem,
}) => {
  const [activeViewTab, setActiveViewTab] = useState<'catalog' | 'orders'>('catalog');
  const [categories, setCategories] = useState<FranchisingCategory[]>(() =>
    mergeWithCoreFranchisingCategories([], false)
  );
  const [items, setItems] = useState<FranchisingItem[]>([]);
  const [myOrders, setMyOrders] = useState<FranchisingOrderRecord[]>([]);
  const [resellerWallet, setResellerWallet] = useState<ResellerWalletRecord | null>(null);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  // Navigation, Search, Filter & Sort State
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available_only'>('all');
  const [sortBy, setSortBy] = useState<FranchisingSortOption>('display_order');

  // Track broken images so we always render a clean fallback container
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Details & Order Placement State
  const [selectedItem, setSelectedItem] = useState<FranchisingItem | null>(null);
  const [activeGalleryUrl, setActiveGalleryUrl] = useState<string>('');
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<FranchisingOrderPaymentMethod>('wallet');
  const [quantity, setQuantity] = useState(1);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [targetUrlOrAccount, setTargetUrlOrAccount] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');
  const [pendingIdempotencyKey, setPendingIdempotencyKey] = useState('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [lastSubmittedOrder, setLastSubmittedOrder] = useState<FranchisingOrderRecord | null>(null);

  useEffect(() => {
    setIsLoadingCatalog(true);
    setCatalogError('');
    let catLoaded = false;
    let itemLoaded = false;
    const done = () => {
      if (catLoaded && itemLoaded) setIsLoadingCatalog(false);
    };

    const unsubCats = subscribeToEnabledFranchisingCategories(
      (list) => {
        setCategories(list);
        catLoaded = true;
        done();
      },
      (err) => {
        setCatalogError(err.message);
        catLoaded = true;
        done();
      }
    );

    const unsubItems = subscribeToPublishedFranchisingItems(
      (list) => {
        setItems(list);
        itemLoaded = true;
        done();
      },
      (err) => {
        setCatalogError(err.message);
        itemLoaded = true;
        done();
      }
    );

    return () => {
      unsubCats();
      unsubItems();
    };
  }, []);

  useEffect(() => {
    if (!authSession.isAuthenticated || !authSession.uid) {
      setMyOrders([]);
      setResellerWallet(null);
      return;
    }
    const unsubOrders = subscribeToMyFranchisingOrders(
      authSession.uid,
      (list) => setMyOrders(list),
      () => {}
    );
    const unsubWallet = subscribeToResellerWallet(
      authSession.uid,
      (wallet) => setResellerWallet(wallet),
      () => {}
    );
    return () => {
      unsubOrders();
      unsubWallet();
    };
  }, [authSession.isAuthenticated, authSession.uid]);

  useEffect(() => {
    if (!initialSelectedItemId || items.length === 0) return;
    const matched = items.find((i) => i.itemId === initialSelectedItemId);
    if (!matched) return;
    setActiveViewTab('catalog');
    openDetailsModal(matched);
    onConsumeInitialItem?.();
  }, [initialSelectedItemId, items, onConsumeInitialItem]);

  const enabledCategoryIds = useMemo(
    () => new Set(categories.map((c) => c.categoryId)),
    [categories]
  );

  const selectedCategoryObj = useMemo(
    () =>
      selectedCategoryId !== 'all'
        ? categories.find((c) => c.categoryId === selectedCategoryId) || null
        : null,
    [categories, selectedCategoryId]
  );

  // Independent banner strictly for the currently opened category
  const activeCategoryBanner: FranchisingCategoryBanner | null = useMemo(() => {
    if (!selectedCategoryObj?.banner) return null;
    if (!selectedCategoryObj.banner.enabled) return null;
    if (!selectedCategoryObj.banner.imageUrl?.trim()) return null;
    return selectedCategoryObj.banner;
  }, [selectedCategoryObj]);

  const visibleItems = useMemo(
    () =>
      filterVisibleFranchisingItems(items, {
        enabledCategoryIds,
        categoryId: selectedCategoryId,
        searchQuery,
        featuredOnly,
        availabilityFilter,
        sortBy,
      }),
    [
      items,
      enabledCategoryIds,
      selectedCategoryId,
      searchQuery,
      featuredOnly,
      availabilityFilter,
      sortBy,
    ]
  );

  const featuredSpotlightItems = useMemo(
    () =>
      filterVisibleFranchisingItems(items, {
        enabledCategoryIds,
        categoryId: selectedCategoryId,
        featuredOnly: true,
        availabilityFilter: 'available_only',
        sortBy: 'display_order',
      }).slice(0, 3),
    [items, enabledCategoryIds, selectedCategoryId]
  );

  const markImageBroken = (url: string) => {
    if (!url) return;
    setBrokenImages((prev) => ({ ...prev, [url]: true }));
  };

  const openDetailsModal = (item: FranchisingItem) => {
    const enabledPackages = (item.packages || []).filter(
      (p) => p && p.enabled !== false && p.resellerPriceBdt > 0
    );
    const defaultPkgId = enabledPackages[0]?.packageId || '';
    const allImages = [item.imageUrl, ...(item.galleryUrls || [])]
      .map((u) => (u || '').trim())
      .filter(Boolean);

    setSelectedItem(item);
    setActiveGalleryUrl(allImages[0] || '');
    setSelectedPackageId(defaultPkgId);
    setQuantity(1);
    setCustomerName(userProfile?.name || authSession.displayName || '');
    setCustomerPhone(userProfile?.mobileNumber || '');
    setTargetUrlOrAccount('');
    setPaymentReference('');
    setCustomerNotes('');
    setPendingIdempotencyKey(createFranchisingIdempotencyKey());
    setLastSubmittedOrder(null);

    const availableWalletBdt = Number(resellerWallet?.availableBalanceBdt || 0);
    const initialPrices = getEffectiveFranchisingItemPrices(item, defaultPkgId);
    setPaymentMethod(
      availableWalletBdt >= initialPrices.resellerPriceBdt ? 'wallet' : 'manual_reference'
    );
  };

  // Re-generate idempotency key only when core order parameters change
  useEffect(() => {
    if (!selectedItem) return;
    setPendingIdempotencyKey(createFranchisingIdempotencyKey());
  }, [
    selectedItem?.itemId,
    selectedPackageId,
    paymentMethod,
    quantity,
    targetUrlOrAccount,
  ]);

  const handleBannerAction = (banner: FranchisingCategoryBanner) => {
    const type = banner.actionType || 'none';
    const target = (banner.actionTarget || '').trim();
    if (type === 'none' || !target) return;

    if (type === 'category') {
      const targetCat = categories.find((c) => c.categoryId === target || c.slug === target);
      if (targetCat) {
        setSelectedCategoryId(targetCat.categoryId);
      }
      return;
    }

    if (type === 'item') {
      const targetItem = items.find((i) => i.itemId === target);
      if (targetItem) {
        openDetailsModal(targetItem);
      }
      return;
    }

    if (type === 'route' && target.startsWith('/')) {
      onNavigate(target as KnownRoutePath);
      return;
    }

    if (type === 'external_url') {
      try {
        const parsed = new URL(target);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          window.location.assign(parsed.toString());
        }
      } catch {
        // Ignore malformed URLs safely
      }
    }
  };

  const selectedItemPricing = useMemo(() => {
    if (!selectedItem) {
      return {
        selectedPackage: null,
        regularPriceBdt: 0,
        sellingPriceBdt: 0,
        resellerPriceBdt: 0,
        hasPackageRange: false,
        minResellerPriceBdt: 0,
      };
    }
    return getEffectiveFranchisingItemPrices(selectedItem, selectedPackageId || undefined);
  }, [selectedItem, selectedPackageId]);

  const totalPayableBdt = useMemo(
    () => Math.round(selectedItemPricing.resellerPriceBdt * quantity * 100) / 100,
    [selectedItemPricing.resellerPriceBdt, quantity]
  );

  const walletAvailableBdt = Number(resellerWallet?.availableBalanceBdt || 0);
  const isWalletSufficient = walletAvailableBdt >= totalPayableBdt;

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || isSubmittingOrder) return;

    if (!authSession.isAuthenticated) {
      onShowToast('info', 'ফ্র্যাঞ্চাইজিং অর্ডার করতে অনুগ্রহ করে আগে লগইন করুন।');
      setSelectedItem(null);
      onNavigate('/login');
      return;
    }

    if (paymentMethod === 'wallet' && !isWalletSufficient) {
      onShowToast(
        'error',
        `আপনার মেইন রিসেলার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (প্রয়োজন ${formatBdtPrice(
          totalPayableBdt
        )})। অনুগ্রহ করে ডিপোজিট করুন অথবা রেফারেন্স পেমেন্ট নির্বাচন করুন।`
      );
      return;
    }

    setIsSubmittingOrder(true);
    try {
      const order = await submitFranchisingOrder({
        itemId: selectedItem.itemId,
        packageId: selectedPackageId || undefined,
        paymentMethod,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        targetUrlOrAccount: targetUrlOrAccount.trim(),
        paymentReference: paymentReference.trim(),
        customerNotes: customerNotes.trim(),
        quantity,
        idempotencyKey: pendingIdempotencyKey,
      });
      setLastSubmittedOrder(order);
      onShowToast(
        'success',
        `ফ্র্যাঞ্চাইজিং অর্ডার #${order.orderId} সফলভাবে জমা হয়েছে!`
      );
    } catch (err) {
      onShowToast(
        'error',
        err instanceof Error ? err.message : 'অর্ডার জমা দিতে সমস্যা হয়েছে।'
      );
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-6">
      {/* Top Bar Navigation & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="min-h-[44px] inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#064E3B] px-3.5 py-2 rounded-xl bg-white border border-slate-200 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>হোমপেজে ফিরুন</span>
        </button>

        <div className="flex items-center gap-2.5">
          {authSession.isAuthenticated && resellerWallet && (
            <button
              type="button"
              onClick={() => onNavigate('/reseller-dashboard')}
              className="min-h-[44px] hidden sm:inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:border-emerald-300 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Wallet className="w-3.5 h-3.5 text-[#064E3B]" />
              <span>ওয়ালেট:</span>
              <span className="font-bold text-[#064E3B] tabular-nums">
                {formatBdtPrice(walletAvailableBdt)}
              </span>
            </button>
          )}

          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 gap-1">
            <button
              type="button"
              onClick={() => setActiveViewTab('catalog')}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                activeViewTab === 'catalog'
                  ? 'bg-[#064E3B] text-[#FFFBEB]'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>মার্কেটপ্লেস ক্যাটালগ</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveViewTab('orders')}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                activeViewTab === 'orders'
                  ? 'bg-[#064E3B] text-[#FFFBEB]'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span className="tabular-nums">আমার অর্ডার ({myOrders.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Storefront Header */}
      <section className="rounded-2xl bg-gradient-to-br from-[#064E3B] to-[#04281E] text-[#FFFBEB] p-5 sm:p-7">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs font-semibold text-amber-300 tracking-wide">
              Al Fatiha Digital Marketplace · Franchising
            </div>
            <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight text-balance">
              ডিজিটাল প্রোডাক্ট, সাবস্ক্রিপশন ও অনলাইন সার্ভিস মার্কেটপ্লেস
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
              ChatGPT, Claude, Canva Pro, Google Gemini সহ প্রিমিয়াম ডিজিটাল প্রোডাক্ট, সোশ্যাল মিডিয়া মার্কেটিং (SMM), পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিস রিসেলার মূল্যে অর্ডার করুন।
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 shrink-0 tabular-nums">
            <div className="bg-white/10 border border-white/15 rounded-xl px-4 py-3">
              <div className="text-[11px] text-emerald-100">ক্যাটাগরি</div>
              <div className="text-lg font-extrabold mt-0.5">{categories.length} টি</div>
            </div>
            <div className="bg-white/10 border border-white/15 rounded-xl px-4 py-3">
              <div className="text-[11px] text-emerald-100">সক্রিয় সার্ভিস</div>
              <div className="text-lg font-extrabold mt-0.5">{visibleItems.length} টি</div>
            </div>
          </div>
        </div>
      </section>

      {/* TAB 1: DIGITAL MARKETPLACE CATALOG */}
      {activeViewTab === 'catalog' && (
        <div className="space-y-6">
          {/* Category Navigation + Search & Filtering Controls */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
            {/* Horizontal Category Navigation Bar */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedCategoryId === 'all'
                    ? 'bg-[#064E3B] text-[#FFFBEB]'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                সকল ক্যাটাগরি ({items.length})
              </button>

              {categories.map((cat) => {
                const count = items.filter((i) => i.categoryId === cat.categoryId).length;
                const isSelected = selectedCategoryId === cat.categoryId;
                return (
                  <button
                    key={cat.categoryId}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.categoryId)}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-[#064E3B] text-[#FFFBEB]'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {cat.nameBn} · {cat.nameEn} ({count})
                  </button>
                );
              })}
            </div>

            {/* Search + Filter + Sort Row */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ChatGPT, Claude, Canva Pro, FB Followers, Logo Design বা সার্ভিস খুঁজুন..."
                  className="w-full min-h-[44px] pl-10 pr-9 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 focus:outline-none focus:border-[#064E3B]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFeaturedOnly((prev) => !prev)}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    featuredOnly
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Featured সার্ভিস
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setAvailabilityFilter((prev) =>
                      prev === 'all' ? 'available_only' : 'all'
                    )
                  }
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    availabilityFilter === 'available_only'
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  শুধু Available
                </button>

                <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 min-h-[44px]">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <select
                    aria-label="সাজানোর ক্রম"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as FranchisingSortOption)}
                    className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer py-1"
                  >
                    <option value="display_order">ডিফল্ট ক্রম</option>
                    <option value="price_asc">মূল্য: কম থেকে বেশি</option>
                    <option value="price_desc">মূল্য: বেশি থেকে কম</option>
                    <option value="newest">সর্বশেষ সংযোজিত</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Independent Category Promotional Banner (Shown near the top when a category is selected) */}
          {selectedCategoryObj && activeCategoryBanner && (
            <section
              aria-label={`${selectedCategoryObj.nameEn} Promotional Banner`}
              className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-900 relative"
            >
              <div className="aspect-[16/7] sm:aspect-[21/7] w-full relative overflow-hidden bg-gradient-to-r from-[#064E3B] via-[#065F46] to-slate-900">
                {!brokenImages[activeCategoryBanner.imageUrl] ? (
                  <img
                    src={activeCategoryBanner.imageUrl}
                    alt={
                      activeCategoryBanner.titleBn ||
                      selectedCategoryObj.nameBn
                    }
                    referrerPolicy="no-referrer"
                    onError={() => markImageBroken(activeCategoryBanner.imageUrl)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center p-6 text-emerald-100/80 text-xs">
                    {selectedCategoryObj.nameBn} ({selectedCategoryObj.nameEn})
                  </div>
                )}

                {(activeCategoryBanner.titleBn ||
                  activeCategoryBanner.subtitleBn ||
                  (activeCategoryBanner.actionType &&
                    activeCategoryBanner.actionType !== 'none' &&
                    activeCategoryBanner.actionTarget)) && (
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex flex-col justify-end p-4 sm:p-6">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                      <div className="space-y-1 max-w-xl">
                        <div className="text-[11px] font-semibold text-amber-300">
                          {selectedCategoryObj.nameBn} · {selectedCategoryObj.nameEn}
                        </div>
                        {activeCategoryBanner.titleBn && (
                          <h2 className="font-display text-base sm:text-xl font-extrabold text-white text-balance">
                            {activeCategoryBanner.titleBn}
                          </h2>
                        )}
                        {activeCategoryBanner.subtitleBn && (
                          <p className="text-xs text-slate-200 line-clamp-2">
                            {activeCategoryBanner.subtitleBn}
                          </p>
                        )}
                      </div>

                      {activeCategoryBanner.actionType &&
                        activeCategoryBanner.actionType !== 'none' &&
                        activeCategoryBanner.actionTarget && (
                          <button
                            type="button"
                            onClick={() => handleBannerAction(activeCategoryBanner)}
                            className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                          >
                            <span>
                              {activeCategoryBanner.ctaLabelBn || 'অফারটি দেখুন'}
                            </span>
                            <ArrowUpRight className="w-4 h-4" />
                          </button>
                        )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Selected Category Info Bar (when category is opened) */}
          {selectedCategoryObj && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                  {selectedCategoryObj.nameBn}{' '}
                  <span className="text-slate-500 font-normal">
                    ({selectedCategoryObj.nameEn})
                  </span>
                </h2>
                {selectedCategoryObj.description && (
                  <p className="text-xs text-slate-600 mt-0.5">
                    {selectedCategoryObj.description}
                  </p>
                )}
              </div>
              <div className="text-xs text-slate-500 tabular-nums shrink-0">
                প্রদর্শিত সার্ভিস: {visibleItems.length} টি
              </div>
            </div>
          )}

          {/* Featured Products & Services Spotlight (when viewing all categories with no active search) */}
          {selectedCategoryId === 'all' &&
            !searchQuery.trim() &&
            !featuredOnly &&
            featuredSpotlightItems.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                      নির্বাচিত প্রিমিয়াম সার্ভিস ও সাবস্ক্রিপশন (Featured)
                    </h2>
                    <p className="text-xs text-slate-500">
                      রিসেলারদের সবচেয়ে বেশি চাহিদাসম্পন্ন ডিজিটাল প্রোডাক্ট ও ভেরিফাইড সার্ভিস
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFeaturedOnly(true)}
                    className="text-xs font-bold text-[#064E3B] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                  >
                    সবগুলো Featured দেখুন
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {featuredSpotlightItems.map((item) => {
                    const priceMeta = getEffectiveFranchisingItemPrices(item);
                    return (
                      <div
                        key={`feat-${item.itemId}`}
                        onClick={() => openDetailsModal(item)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openDetailsModal(item);
                          }
                        }}
                        className="bg-gradient-to-br from-emerald-950 via-[#064E3B] to-slate-900 text-[#FFFBEB] rounded-2xl p-4 flex flex-col justify-between gap-3 cursor-pointer transition-transform hover:-translate-y-0.5"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-[11px] text-amber-300 font-semibold truncate">
                              Featured · {item.categoryName}
                            </div>
                            {onToggleFavoriteItem && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleFavoriteItem(item);
                                }}
                                aria-label={
                                  favoriteProductIds.includes(item.itemId)
                                    ? 'Remove from favorites'
                                    : 'Add to favorites'
                                }
                                className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                              >
                                <Heart
                                  className={`w-3.5 h-3.5 ${
                                    favoriteProductIds.includes(item.itemId)
                                      ? 'text-rose-400 fill-rose-400'
                                      : 'text-white/80'
                                  }`}
                                />
                              </button>
                            )}
                          </div>
                          <h3 className="font-display text-sm sm:text-base font-bold text-white line-clamp-1">
                            {item.name}
                          </h3>
                          <p className="text-xs text-emerald-100/85 line-clamp-2">
                            {item.shortDescription || item.description}
                          </p>
                        </div>

                        <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 tabular-nums">
                          <div>
                            <div className="text-[10px] text-emerald-200">
                              {priceMeta.hasPackageRange ? 'শুরু মূল্য (রিসেলার)' : 'রিসেলার মূল্য'}
                            </div>
                            <div className="text-base font-extrabold text-amber-300">
                              {formatBdtPrice(priceMeta.minResellerPriceBdt)}
                            </div>
                          </div>
                          <span className="text-xs font-bold text-white inline-flex items-center gap-1 whitespace-nowrap">
                            <span>প্যাকেজ ও অর্ডার</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

          {catalogError && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              {catalogError}
            </div>
          )}

          {/* Main Product & Service Catalog Grid */}
          {isLoadingCatalog ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#064E3B]" />
              ফ্র্যাঞ্চাইজিং প্রোডাক্ট ও সার্ভিস লোড হচ্ছে...
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-2">
              <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
              <h2 className="text-sm font-bold text-slate-800">
                এই মুহূর্তে কোনো প্রকাশিত ফ্র্যাঞ্চাইজিং সার্ভিস পাওয়া যায়নি
              </h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                অন্য কোনো ক্যাটাগরি নির্বাচন করুন অথবা সার্চ ফিল্টার রিসেট করুন।
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {visibleItems.map((item) => {
                const priceMeta = getEffectiveFranchisingItemPrices(item);
                const discountPct = computeFranchisingDiscountPercent(
                  priceMeta.regularPriceBdt,
                  priceMeta.resellerPriceBdt
                );
                const isUnavailable = item.availabilityStatus === 'unavailable';
                const packageCount = (item.packages || []).filter(
                  (p) => p && p.enabled !== false
                ).length;
                const hasValidImage =
                  Boolean(item.imageUrl) && !brokenImages[item.imageUrl];

                return (
                  <article
                    key={item.itemId}
                    className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between transition-all hover:border-emerald-300 hover:shadow-md"
                  >
                    <div>
                      {/* Product/Service Visual Container (4:3 / 16:10 aspect) */}
                      <div
                        onClick={() => openDetailsModal(item)}
                        className="aspect-[16/10] bg-slate-50 border-b border-slate-100 relative flex items-center justify-center overflow-hidden cursor-pointer"
                      >
                        {hasValidImage ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={() => markImageBroken(item.imageUrl)}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-2 px-5 text-center">
                            {renderCategoryFallbackVisual(item.categoryId, item.categoryName)}
                            <span className="text-xs font-semibold text-slate-600 line-clamp-1">
                              {item.name}
                            </span>
                          </div>
                        )}

                        {onToggleFavoriteItem && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavoriteItem(item);
                            }}
                            title={
                              favoriteProductIds.includes(item.itemId)
                                ? 'ফেভারিট থেকে সরান'
                                : 'ফেভারিট লিস্টে যোগ করুন'
                            }
                            aria-label={
                              favoriteProductIds.includes(item.itemId)
                                ? 'Remove from favorites'
                                : 'Add to favorites'
                            }
                            className="absolute top-2.5 left-2.5 z-10 w-8 h-8 rounded-full bg-white/95 backdrop-blur-xs shadow-sm flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer"
                          >
                            <Heart
                              className={`w-4 h-4 transition-colors ${
                                favoriteProductIds.includes(item.itemId)
                                  ? 'text-rose-600 fill-rose-600'
                                  : 'text-slate-600 hover:text-rose-600'
                              }`}
                            />
                          </button>
                        )}

                        {isUnavailable ? (
                          <span className="absolute top-3 right-3 px-2.5 py-1 rounded-md bg-slate-900/85 text-white text-[11px] font-semibold">
                            Unavailable
                          </span>
                        ) : item.availabilityStatus === 'limited' ? (
                          <span className="absolute top-3 right-3 px-2.5 py-1 rounded-md bg-amber-900/85 text-amber-50 text-[11px] font-semibold">
                            Limited Availability
                          </span>
                        ) : null}
                      </div>

                      {/* Card Body — Clean Unboxed Metadata */}
                      <div className="p-4 sm:p-5 space-y-2">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <span className="truncate">{item.categoryName}</span>
                          {item.featured && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-emerald-800 shrink-0">
                                Featured
                              </span>
                            </>
                          )}
                          {packageCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="shrink-0 tabular-nums">
                                {packageCount}টি প্যাকেজ
                              </span>
                            </>
                          )}
                        </div>

                        <h3 className="font-display text-base font-bold text-slate-900 line-clamp-2">
                          {item.name}
                        </h3>

                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {item.shortDescription || item.description}
                        </p>
                      </div>
                    </div>

                    {/* Card Footer: Tabular BDT Price & Action */}
                    <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div className="tabular-nums">
                        <div className="text-[11px] text-slate-500">
                          {priceMeta.hasPackageRange ? 'রিসেলার মূল্য শুরু' : 'রিসেলার মূল্য'}
                          {discountPct > 0 ? ` · ${discountPct}% সাশ্রয়` : ''}
                        </div>
                        <div className="flex items-baseline gap-2 mt-0.5">
                          <span className="text-base font-extrabold text-[#064E3B]">
                            {formatBdtPrice(priceMeta.minResellerPriceBdt)}
                          </span>
                          {priceMeta.regularPriceBdt > priceMeta.resellerPriceBdt && (
                            <span className="text-xs text-slate-400 line-through">
                              {formatBdtPrice(priceMeta.regularPriceBdt)}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openDetailsModal(item)}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                          isUnavailable
                            ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            : 'bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB]'
                        }`}
                      >
                        {isUnavailable ? 'বিস্তারিত দেখুন' : 'বিস্তারিত ও অর্ডার'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RESELLER PERSONAL FRANCHISING ORDER HISTORY */}
      {activeViewTab === 'orders' && (
        <div className="space-y-4">
          {!authSession.isAuthenticated ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
              <p className="text-sm font-bold text-slate-800">
                আপনার ফ্র্যাঞ্চাইজিং অর্ডার দেখতে লগইন করুন
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#064E3B] text-[#FFFBEB] text-xs font-bold cursor-pointer"
              >
                লগইন পেজে যান
              </button>
            </div>
          ) : myOrders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
              <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-800">
                আপনার এখনো কোনো ফ্র্যাঞ্চাইজিং অর্ডার নেই
              </p>
              <button
                type="button"
                onClick={() => setActiveViewTab('catalog')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#064E3B] text-[#FFFBEB] text-xs font-bold cursor-pointer"
              >
                সার্ভিস ক্যাটালগ দেখুন
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {myOrders.map((order) => {
                const statusMeta = ORDER_STATUS_META[order.status];
                const paymentStatusText = order.paymentStatus
                  ? PAYMENT_STATUS_LABELS[order.paymentStatus] || order.paymentStatus
                  : order.paymentMethod === 'wallet'
                  ? 'মেইন ওয়ালেট পেমেন্ট'
                  : 'রেফারেন্স পেমেন্ট';

                return (
                  <div
                    key={order.orderId}
                    className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-bold text-slate-900">
                            #{order.orderId}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{new Date(order.createdAt).toLocaleString('bn-BD')}</span>
                          <span aria-hidden="true">·</span>
                          <span>{order.categoryName}</span>
                        </div>

                        <h3 className="text-sm sm:text-base font-bold text-slate-900">
                          {order.itemName}
                        </h3>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                          {order.selectedPackageLabel && (
                            <>
                              <span className="font-semibold text-emerald-800">
                                প্যাকেজ: {order.selectedPackageLabel}
                              </span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span>পরিমাণ: {order.quantity}</span>
                          <span aria-hidden="true">·</span>
                          <span>ইউনিট মূল্য: {formatBdtPrice(order.resellerUnitPriceBdt)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{paymentStatusText}</span>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 tabular-nums">
                        <span className={`text-xs font-bold ${statusMeta.textClass}`}>
                          {statusMeta.labelBn}
                        </span>
                        <span className="text-base font-extrabold text-[#064E3B]">
                          {formatBdtPrice(order.totalAmountBdt)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-100">
                      <div>
                        <span className="text-slate-500">গ্রাহক / যোগাযোগ:</span>
                        <div className="font-semibold text-slate-800 mt-0.5">
                          {order.customerName} ({order.customerPhone})
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-500">ডেলিভারি ইমেইল / লিংক:</span>
                        <div className="font-mono font-semibold text-slate-800 break-all mt-0.5">
                          {order.targetUrlOrAccount}
                        </div>
                      </div>
                      {order.fulfillmentReference && (
                        <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                          <span className="font-bold text-emerald-800">
                            ডেলিভারি / ফুলফিলমেন্ট কনফার্মেশন:
                          </span>{' '}
                          <span className="font-mono font-semibold text-slate-900">
                            {order.fulfillmentReference}
                          </span>
                        </div>
                      )}
                      {order.adminNote && (
                        <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                          <span className="font-bold text-slate-700">অ্যাডমিন নোট:</span>{' '}
                          <span className="text-slate-800">{order.adminNote}</span>
                        </div>
                      )}
                    </div>

                    {order.statusHistory.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>সর্বশেষ আপডেট:</span>
                        <span className="font-semibold text-slate-800">
                          {order.statusHistory[order.statusHistory.length - 1]?.note}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL: PRODUCT/SERVICE DETAILS, PACKAGE SELECTION & ORDER PLACEMENT */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5 text-xs">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="space-y-0.5">
                <div className="text-[11px] font-semibold text-slate-500">
                  {selectedItem.categoryName}
                  {selectedItem.featured ? ' · Featured Service' : ''}
                </div>
                <h2 className="font-display text-base sm:text-xl font-extrabold text-slate-900">
                  {selectedItem.name}
                </h2>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {onToggleFavoriteItem && (
                  <button
                    type="button"
                    onClick={() => onToggleFavoriteItem(selectedItem)}
                    aria-label={
                      favoriteProductIds.includes(selectedItem.itemId)
                        ? 'Remove from favorites'
                        : 'Add to favorites'
                    }
                    className={`min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      favoriteProductIds.includes(selectedItem.itemId)
                        ? 'bg-rose-50 border-rose-200 text-rose-700'
                        : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        favoriteProductIds.includes(selectedItem.itemId)
                          ? 'text-rose-600 fill-rose-600'
                          : 'text-slate-500'
                      }`}
                    />
                    <span>
                      {favoriteProductIds.includes(selectedItem.itemId)
                        ? 'ফেভারিট'
                        : 'ফেভারিট'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  aria-label="Close modal"
                  className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {lastSubmittedOrder ? (
              /* Post-Order Confirmation View */
              <div className="p-5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#064E3B] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                      অর্ডার #{lastSubmittedOrder.orderId} সফলভাবে গৃহীত হয়েছে
                    </h3>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      আপনার অর্ডারটি বর্তমানে{' '}
                      <span className="font-bold">Pending</span> অবস্থায় রয়েছে। প্রকৃত ডেলিভারি ও ফুলফিলমেন্ট যাচাই সম্পন্ন হওয়ার পর স্ট্যাটাস{' '}
                      <span className="font-bold">Completed</span> হিসেবে আপডেট হবে।
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white rounded-xl p-4 border border-emerald-100 tabular-nums">
                  <div>
                    <div className="text-slate-500">প্রোডাক্ট / সার্ভিস</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {lastSubmittedOrder.itemName}
                    </div>
                    {lastSubmittedOrder.selectedPackageLabel && (
                      <div className="text-[11px] text-emerald-800 font-semibold mt-0.5">
                        প্যাকেজ: {lastSubmittedOrder.selectedPackageLabel}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-slate-500">মোট অর্ডার মূল্য</div>
                    <div className="text-base font-extrabold text-[#064E3B] mt-0.5">
                      {formatBdtPrice(lastSubmittedOrder.totalAmountBdt)} (পরিমাণ:{' '}
                      {lastSubmittedOrder.quantity})
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      {lastSubmittedOrder.paymentStatus
                        ? PAYMENT_STATUS_LABELS[lastSubmittedOrder.paymentStatus]
                        : ''}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <div className="text-slate-500">টার্গেট ইমেইল / পেইজ লিংক</div>
                    <div className="font-mono font-semibold text-slate-900 break-all mt-0.5">
                      {lastSubmittedOrder.targetUrlOrAccount}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedItem(null);
                      setLastSubmittedOrder(null);
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 cursor-pointer"
                  >
                    ক্যাটালগে ফিরুন
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedItem(null);
                      setLastSubmittedOrder(null);
                      setActiveViewTab('orders');
                    }}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-[#064E3B] text-[#FFFBEB] font-bold cursor-pointer"
                  >
                    আমার অর্ডার হিস্ট্রি দেখুন
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Image Gallery (Primary + Optional Thumbnails) */}
                {(() => {
                  const galleryList = [
                    selectedItem.imageUrl,
                    ...(selectedItem.galleryUrls || []),
                  ]
                    .map((u) => (u || '').trim())
                    .filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);

                  const displayUrl = activeGalleryUrl || galleryList[0] || '';
                  if (!displayUrl || brokenImages[displayUrl]) return null;

                  return (
                    <div className="space-y-2.5">
                      <div className="rounded-xl overflow-hidden border border-slate-200 max-h-64 bg-slate-50 flex items-center justify-center">
                        <img
                          src={displayUrl}
                          alt={selectedItem.name}
                          referrerPolicy="no-referrer"
                          onError={() => markImageBroken(displayUrl)}
                          className="w-full h-56 sm:h-64 object-contain mx-auto"
                        />
                      </div>

                      {galleryList.length > 1 && (
                        <div className="flex items-center gap-2 overflow-x-auto pb-1">
                          {galleryList.map((imgUrl, idx) => (
                            <button
                              key={`${imgUrl}-${idx}`}
                              type="button"
                              onClick={() => setActiveGalleryUrl(imgUrl)}
                              className={`w-16 h-12 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer ${
                                displayUrl === imgUrl
                                  ? 'border-[#064E3B]'
                                  : 'border-slate-200 opacity-75 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={imgUrl}
                                alt={`${selectedItem.name} ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Package / Subscription Duration Selector (if item defines packages) */}
                {Array.isArray(selectedItem.packages) &&
                  selectedItem.packages.filter((p) => p && p.enabled !== false).length > 0 && (
                    <div className="space-y-2">
                      <label className="block font-bold text-slate-900">
                        প্যাকেজ বা সাবস্ক্রিপশন মেয়াদ নির্বাচন করুন *
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {selectedItem.packages
                          .filter((p) => p && p.enabled !== false && p.resellerPriceBdt > 0)
                          .map((pkg) => {
                            const isSelected = selectedPackageId === pkg.packageId;
                            return (
                              <button
                                key={pkg.packageId}
                                type="button"
                                onClick={() => setSelectedPackageId(pkg.packageId)}
                                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 tabular-nums ${
                                  isSelected
                                    ? 'border-[#064E3B] bg-emerald-50/60 text-slate-900'
                                    : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 truncate">
                                    {pkg.label}
                                  </div>
                                  {pkg.durationLabel && (
                                    <div className="text-[11px] text-slate-500">
                                      মেয়াদ / ধরন: {pkg.durationLabel}
                                    </div>
                                  )}
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="text-sm font-extrabold text-[#064E3B]">
                                    {formatBdtPrice(pkg.resellerPriceBdt)}
                                  </div>
                                  {pkg.regularPriceBdt &&
                                    pkg.regularPriceBdt > pkg.resellerPriceBdt && (
                                      <div className="text-[10px] text-slate-400 line-through">
                                        {formatBdtPrice(pkg.regularPriceBdt)}
                                      </div>
                                    )}
                                </div>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                {/* Contiguous Price & Availability Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5 tabular-nums">
                  <div>
                    <div className="text-[11px] text-slate-500">নিয়মিত / বিক্রয় মূল্য</div>
                    <div className="text-sm font-bold text-slate-600 mt-0.5">
                      {selectedItemPricing.regularPriceBdt > 0
                        ? formatBdtPrice(selectedItemPricing.regularPriceBdt)
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-emerald-900">
                      রিসেলার ইউনিট মূল্য
                    </div>
                    <div className="text-base font-extrabold text-[#064E3B] mt-0.5">
                      {formatBdtPrice(selectedItemPricing.resellerPriceBdt)}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <div className="text-[11px] text-slate-500">অ্যাভেইলেবিলিটি</div>
                    <div className="text-xs font-bold text-slate-900 uppercase mt-0.5">
                      {selectedItem.availabilityStatus}
                    </div>
                  </div>
                </div>

                {/* Full Description & Fulfilment Instructions */}
                <div className="space-y-2">
                  <h3 className="font-bold text-slate-900">সার্ভিস ও প্রোডাক্টের বিস্তারিত বিবরণ</h3>
                  <div className="text-slate-700 leading-relaxed whitespace-pre-line bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                    {selectedItem.description}
                  </div>

                  {(selectedItem.fulfillmentInstructions || selectedItem.deliveryNote) && (
                    <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1 text-slate-800">
                      <div className="font-bold text-amber-950">
                        ডেলিভারি ও ফুলফিলমেন্ট নির্দেশনা:
                      </div>
                      {selectedItem.deliveryNote && (
                        <div>• প্রয়োজনীয় তথ্য: {selectedItem.deliveryNote}</div>
                      )}
                      {selectedItem.fulfillmentInstructions && (
                        <div>• ডেলিভারি প্রক্রিয়া: {selectedItem.fulfillmentInstructions}</div>
                      )}
                    </div>
                  )}
                </div>

                {/* Order Placement Form */}
                {selectedItem.availabilityStatus === 'unavailable' ? (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold text-center">
                    এই প্রোডাক্ট বা সার্ভিসটি বর্তমানে Unavailable অবস্থায় রয়েছে।
                  </div>
                ) : !authSession.isAuthenticated ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-slate-700 font-medium">
                      অর্ডার জমা দিতে এবং স্ট্যাটাস ট্র্যাক করতে আপনার রিসেলার অ্যাকাউন্টে লগইন করুন।
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedItem(null);
                        onNavigate('/login');
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#064E3B] text-[#FFFBEB] font-bold shrink-0 cursor-pointer"
                    >
                      লগইন করুন
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handlePlaceOrder}
                    className="space-y-3.5 pt-3 border-t border-slate-200"
                  >
                    <h3 className="font-bold text-slate-900 text-sm">অর্ডার কনফার্মেশন ফর্ম</h3>

                    {/* Payment Method Selector (Reuses Main Reseller Wallet or Reference Payment) */}
                    <div className="space-y-2">
                      <label className="block font-bold text-slate-700">
                        পেমেন্ট মাধ্যম নির্বাচন করুন *
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('wallet')}
                          className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                            paymentMethod === 'wallet'
                              ? 'border-[#064E3B] bg-emerald-50/60'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">
                              মেইন রিসেলার ওয়ালেট (Main Wallet)
                            </span>
                            <span className="font-extrabold text-[#064E3B] tabular-nums">
                              {formatBdtPrice(walletAvailableBdt)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            সার্ভার ট্রানজ্যাকশনের মাধ্যমে তাৎক্ষণিক ব্যালেন্স সংরক্ষণ ও বাতিল হলে ১০০% অটো-রিফান্ড
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPaymentMethod('manual_reference')}
                          className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                            paymentMethod === 'manual_reference'
                              ? 'border-[#064E3B] bg-emerald-50/60'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="font-bold text-slate-900">
                            পেমেন্ট রেফারেন্স / ম্যানুয়াল ভেরিফিকেশন
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            অ্যাডমিন কনফার্মেশন বা পেমেন্ট ট্রানজ্যাকশন রেফারেন্সসহ অর্ডার জমা দিন
                          </div>
                        </button>
                      </div>

                      {paymentMethod === 'wallet' && !isWalletSufficient && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-amber-950">
                          <span>
                            ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (প্রয়োজন{' '}
                            <strong className="tabular-nums">
                              {formatBdtPrice(totalPayableBdt)}
                            </strong>
                            , আছে{' '}
                            <strong className="tabular-nums">
                              {formatBdtPrice(walletAvailableBdt)}
                            </strong>
                            )।
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedItem(null);
                              onNavigate('/reseller-dashboard');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#064E3B] text-[#FFFBEB] font-bold cursor-pointer whitespace-nowrap"
                          >
                            ওয়ালেটে ডিপোজিট করুন
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          আপনার / গ্রাহকের নাম *
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={160}
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="নাম লিখুন"
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          যোগাযোগ নম্বর (Phone/WhatsApp) *
                        </label>
                        <input
                          type="text"
                          required
                          minLength={6}
                          maxLength={40}
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="01XXXXXXXXX"
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block font-bold text-slate-700 mb-1">
                          ডেলিভারি ইমেইল / পেইজ লিংক / অ্যাকাউন্ট তথ্য *
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={500}
                          value={targetUrlOrAccount}
                          onChange={(e) => setTargetUrlOrAccount(e.target.value)}
                          placeholder="যেমন: email@domain.com বা https://facebook.com/yourpage"
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          পরিমাণ (Quantity)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={quantity}
                          onChange={(e) =>
                            setQuantity(
                              Math.max(1, Math.min(50, Number(e.target.value || 1)))
                            )
                          }
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 tabular-nums"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        পেমেন্ট রেফারেন্স বা নোট (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        maxLength={240}
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder={
                          paymentMethod === 'wallet'
                            ? 'মেইন রিসেলার ওয়ালেট থেকে পেমেন্ট হবে (ঐচ্ছিক রেফারেন্স)'
                            : 'যেমন: bKash/Nagad TrxID বা অ্যাডমিন কনফার্মেশন নোট'
                        }
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        অতিরিক্ত নির্দেশনা (ঐচ্ছিক)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={customerNotes}
                        onChange={(e) => setCustomerNotes(e.target.value)}
                        placeholder="পছন্দসই রঙ, ব্র্যান্ডিং বা ডেলিভারি সংক্রান্ত কোনো বিশেষ নোট..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="tabular-nums space-y-0.5">
                        <div className="text-[11px] text-slate-500">
                          সর্বমোট অর্ডার মূল্য
                          {selectedItemPricing.selectedPackage
                            ? ` (${selectedItemPricing.selectedPackage.label})`
                            : ''}
                        </div>
                        <div className="text-lg font-extrabold text-[#064E3B]">
                          {formatBdtPrice(totalPayableBdt)}
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={
                          isSubmittingOrder ||
                          (paymentMethod === 'wallet' && !isWalletSufficient)
                        }
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB] font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        {isSubmittingOrder ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                        <span>
                          {paymentMethod === 'wallet'
                            ? 'ওয়ালেট পেমেন্টসহ অর্ডার কনফার্ম করুন'
                            : 'অর্ডার কনফার্ম করুন'}
                        </span>
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

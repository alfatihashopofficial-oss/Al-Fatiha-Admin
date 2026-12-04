import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Briefcase,
  ClipboardList,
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
  FreelancingCategory,
  FreelancingCategoryBanner,
  FreelancingItem,
  FreelancingOrderRecord,
  KnownRoutePath,
  PaymentGatewayConfig,
  ResellerWalletRecord,
  ReviewRecord,
  UserDeliveryProfile,
} from '../../types/commerce';
import {
  FreelancingSortOption,
  filterVisibleFreelancingItems,
  getEffectiveFreelancingItemPrices,
  mergeWithCoreFreelancingCategories,
  mergeWithStarterFreelancingItems,
  subscribeToEnabledFreelancingCategories,
  subscribeToMyFreelancingOrders,
  subscribeToPublishedFreelancingItems,
} from '../../services/freelancingService';
import { subscribeToResellerWallet } from '../../services/firebaseClient';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import { toggleProductFavorite } from '../../services/favoritesService';
import {
  subscribeToApprovedReviews,
  subscribeToUserOwnReviews,
} from '../../services/adminService';
import { subscribeToPaymentGateways } from '../../services/orderSystemService';
import { FreelancingProductDetailsPage } from '../freelancing/FreelancingProductDetailsPage';
import { FreelancingCheckoutWizardModal } from '../freelancing/FreelancingCheckoutWizardModal';
import { FreelancingOrderHistoryPanel } from '../freelancing/FreelancingOrderHistoryPanel';

interface FreelancingViewProps {
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  onNavigate: (path: KnownRoutePath) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
  favoriteProductIds?: string[];
  onToggleFavoriteItem?: (item: FreelancingItem) => Promise<void> | void;
  initialSelectedItemId?: string | null;
  initialCheckoutItemId?: string | null;
  onConsumeInitialItem?: () => void;
}

function renderCategoryFallbackVisual(categoryId: string, categoryName: string) {
  const lower = `${categoryId} ${categoryName}`.toLowerCase();
  if (lower.includes('design') || lower.includes('creative')) {
    return <Palette className="w-8 h-8 text-emerald-800/70" />;
  }
  if (lower.includes('smm') || lower.includes('social') || lower.includes('marketing')) {
    return <Globe className="w-8 h-8 text-emerald-800/70" />;
  }
  if (lower.includes('other') || lower.includes('technical')) {
    return <Cpu className="w-8 h-8 text-emerald-800/70" />;
  }
  return <Sparkles className="w-8 h-8 text-emerald-800/70" />;
}

export const FreelancingView: React.FC<FreelancingViewProps> = ({
  authSession,
  userProfile,
  onNavigate,
  onShowToast,
  favoriteProductIds,
  onToggleFavoriteItem,
  initialSelectedItemId,
  initialCheckoutItemId,
  onConsumeInitialItem,
}) => {
  const [activeViewTab, setActiveViewTab] = useState<'catalog' | 'orders'>('catalog');
  const [categories, setCategories] = useState<FreelancingCategory[]>(() =>
    mergeWithCoreFreelancingCategories([], false)
  );
  const [items, setItems] = useState<FreelancingItem[]>(() =>
    mergeWithStarterFreelancingItems([], false)
  );
  const [myOrders, setMyOrders] = useState<FreelancingOrderRecord[]>([]);
  const [resellerWallet, setResellerWallet] = useState<ResellerWalletRecord | null>(null);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState('');

  // Navigation, Search, Filter & Sort State
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available_only'>('all');
  const [sortBy, setSortBy] = useState<FreelancingSortOption>('display_order');

  // Track broken images so we always render a clean fallback container
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Details Page & 3-Step Checkout Wizard State
  const [detailsItem, setDetailsItem] = useState<FreelancingItem | null>(null);
  const [detailsSelectedPackageId, setDetailsSelectedPackageId] = useState<string>('');
  const [checkoutItem, setCheckoutItem] = useState<FreelancingItem | null>(null);
  const [checkoutInitialPackageId, setCheckoutInitialPackageId] = useState<string>('');

  // Favorites (reused from App-level shared subscription), Reviews & Active Payment Gateways
  const [isTogglingFavorite, setIsTogglingFavorite] = useState(false);
  const [approvedReviews, setApprovedReviews] = useState<ReviewRecord[]>([]);
  const [ownReviews, setOwnReviews] = useState<ReviewRecord[]>([]);
  const [paymentGateways, setPaymentGateways] = useState<PaymentGatewayConfig[]>([]);

  const favoriteIds = favoriteProductIds ?? [];

  useEffect(() => {
    setCatalogError('');
    const unsubCats = subscribeToEnabledFreelancingCategories(
      (list) => {
        setCategories(list);
        setIsLoadingCatalog(false);
      },
      (err) => {
        setCatalogError(err.message);
        setIsLoadingCatalog(false);
      }
    );

    const unsubItems = subscribeToPublishedFreelancingItems(
      (list) => {
        setItems(list);
        setIsLoadingCatalog(false);
      },
      (err) => {
        setCatalogError(err.message);
        setIsLoadingCatalog(false);
      }
    );

    const unsubApprovedReviews = subscribeToApprovedReviews((list) =>
      setApprovedReviews(list)
    );
    const unsubGateways = subscribeToPaymentGateways((list) =>
      setPaymentGateways(list)
    );

    return () => {
      unsubCats();
      unsubItems();
      unsubApprovedReviews();
      unsubGateways();
    };
  }, []);

  useEffect(() => {
    if (!authSession.isAuthenticated || !authSession.uid) {
      setMyOrders([]);
      setResellerWallet(null);
      setOwnReviews([]);
      return;
    }
    const unsubOrders = subscribeToMyFreelancingOrders(
      authSession.uid,
      (list) => setMyOrders(list),
      () => {}
    );
    const unsubWallet = subscribeToResellerWallet(
      authSession.uid,
      (wallet) => setResellerWallet(wallet),
      () => {}
    );
    const unsubOwnReviews = subscribeToUserOwnReviews(authSession.uid, (list) =>
      setOwnReviews(list)
    );
    return () => {
      unsubOrders();
      unsubWallet();
      unsubOwnReviews();
    };
  }, [authSession.isAuthenticated, authSession.uid]);

  // Support deep-linking to a specific Freelancing Hub item from centralized Global Favorites
  useEffect(() => {
    const targetId = initialCheckoutItemId || initialSelectedItemId;
    if (!targetId || items.length === 0) return;

    const matched = items.find((i) => i.itemId === targetId);
    if (!matched) return;

    setActiveViewTab('catalog');
    const enabledPackages = (matched.packages || []).filter(
      (p) => p && p.enabled !== false && p.resellerPriceBdt > 0
    );
    const defaultPkgId = enabledPackages[0]?.packageId || '';

    if (initialCheckoutItemId) {
      setDetailsSelectedPackageId(defaultPkgId);
      setDetailsItem(matched);
      setCheckoutInitialPackageId(defaultPkgId);
      setCheckoutItem(matched);
    } else {
      setDetailsSelectedPackageId(defaultPkgId);
      setDetailsItem(matched);
    }
    onConsumeInitialItem?.();
  }, [initialSelectedItemId, initialCheckoutItemId, items, onConsumeInitialItem]);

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

  // Independent promotional banner strictly for the currently opened category
  const activeCategoryBanner: FreelancingCategoryBanner | null = useMemo(() => {
    const targetCat = selectedCategoryObj || categories[0] || null;
    if (!targetCat?.banner) return null;
    if (!targetCat.banner.enabled) return null;
    if (!targetCat.banner.imageUrl?.trim()) return null;
    return targetCat.banner;
  }, [selectedCategoryObj, categories]);

  const visibleItems = useMemo(
    () =>
      filterVisibleFreelancingItems(items, {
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

  const markImageBroken = (url: string) => {
    if (!url) return;
    setBrokenImages((prev) => ({ ...prev, [url]: true }));
  };

  const openProductDetails = (item: FreelancingItem) => {
    const enabledPackages = (item.packages || []).filter(
      (p) => p && p.enabled !== false && p.resellerPriceBdt > 0
    );
    setDetailsSelectedPackageId(enabledPackages[0]?.packageId || '');
    setDetailsItem(item);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openCheckoutWizard = (item: FreelancingItem, packageIdOverride?: string) => {
    const enabledPackages = (item.packages || []).filter(
      (p) => p && p.enabled !== false && p.resellerPriceBdt > 0
    );
    const resolvedPkg =
      packageIdOverride && enabledPackages.some((p) => p.packageId === packageIdOverride)
        ? packageIdOverride
        : enabledPackages[0]?.packageId || '';
    setCheckoutInitialPackageId(resolvedPkg);
    setCheckoutItem(item);
  };

  const handleToggleFavoriteItem = async (item: FreelancingItem) => {
    if (onToggleFavoriteItem) {
      if (isTogglingFavorite) return;
      setIsTogglingFavorite(true);
      try {
        await onToggleFavoriteItem(item);
      } finally {
        setIsTogglingFavorite(false);
      }
      return;
    }

    if (!authSession.isAuthenticated || authSession.isTemporaryDemoState || !authSession.uid) {
      onShowToast('info', 'ফেভারিট যুক্ত করতে অনুগ্রহ করে আগে লগইন করুন।');
      onNavigate('/login');
      return;
    }
    if (isTogglingFavorite) return;
    setIsTogglingFavorite(true);
    try {
      const currentIsFav = favoriteIds.includes(item.itemId);
      const priceMeta = getEffectiveFreelancingItemPrices(item);
      const nextFav = await toggleProductFavorite(authSession.uid, item.itemId, currentIsFav, {
        itemType: 'freelancing',
        itemName: item.name,
        imageUrl: item.imageUrl,
        priceBdt: priceMeta.minResellerPriceBdt,
        categoryName: item.categoryName,
      });
      onShowToast(
        'success',
        nextFav ? 'প্রোডাক্টটি ফেভারিটে যুক্ত হয়েছে!' : 'ফেভারিট থেকে সরানো হয়েছে।'
      );
    } catch (err) {
      onShowToast(
        'error',
        err instanceof Error ? err.message : 'ফেভারিট আপডেট করা যায়নি।'
      );
    } finally {
      setIsTogglingFavorite(false);
    }
  };

  const handleBannerAction = (banner: FreelancingCategoryBanner) => {
    const type = banner.actionType || 'none';
    const target = (banner.actionTarget || '').trim();
    if (type === 'none' || !target) return;

    if (type === 'category') {
      const targetCat = categories.find((c) => c.categoryId === target || c.slug === target);
      if (targetCat) {
        setDetailsItem(null);
        setSelectedCategoryId(targetCat.categoryId);
      }
      return;
    }

    if (type === 'item') {
      const targetItem = items.find((i) => i.itemId === target);
      if (targetItem) {
        openProductDetails(targetItem);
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

  const activeGateways = useMemo(
    () =>
      paymentGateways.filter(
        (g) => g.enabled !== false && Boolean(g.merchantNumber && g.merchantNumber.trim())
      ),
    [paymentGateways]
  );

  const detailsItemReviews = useMemo(() => {
    if (!detailsItem) return [];
    const byId = new Map<string, ReviewRecord>();
    for (const r of approvedReviews) {
      if (r.productId === detailsItem.itemId) {
        byId.set(r.reviewId, r);
      }
    }
    for (const r of ownReviews) {
      if (r.productId === detailsItem.itemId && r.moderationStatus !== 'rejected') {
        byId.set(r.reviewId, r);
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }, [detailsItem, approvedReviews, ownReviews]);

  const walletAvailableBdt = Number(resellerWallet?.availableBalanceBdt || 0);

  return (
    <div className="min-h-screen bg-[#F8F9FA] pb-12">
      <div className="max-w-6xl mx-auto px-3 sm:px-5 lg:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
        {/* Top Bar Navigation & View Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="min-h-[40px] inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#EA580C] px-3.5 py-1.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>হোমপেজে ফিরুন</span>
          </button>

          <div className="flex items-center gap-2">
            {authSession.isAuthenticated && resellerWallet && (
              <button
                type="button"
                onClick={() => onNavigate('/reseller-dashboard')}
                className="min-h-[40px] hidden sm:inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white border border-slate-200/90 text-xs font-semibold text-slate-700 hover:border-amber-300 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Wallet className="w-3.5 h-3.5 text-[#EA580C]" />
                <span>মেইন ওয়ালেট:</span>
                <span className="font-bold text-[#EA580C] tabular-nums">
                  {formatBdtPrice(walletAvailableBdt)}
                </span>
              </button>
            )}

            <div className="inline-flex rounded-xl bg-white border border-slate-200/90 p-1 gap-1 shadow-2xs">
              <button
                type="button"
                onClick={() => {
                  setDetailsItem(null);
                  setActiveViewTab('catalog');
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  activeViewTab === 'catalog'
                    ? 'bg-gradient-to-r from-[#F59E0B] to-[#F97316] text-white shadow-2xs'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>ডিজিটাল প্রোডাক্ট ও সার্ভিস</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetailsItem(null);
                  setActiveViewTab('orders');
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  activeViewTab === 'orders'
                    ? 'bg-gradient-to-r from-[#F59E0B] to-[#F97316] text-white shadow-2xs'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span className="tabular-nums">আমার অর্ডার ({myOrders.length})</span>
              </button>
            </div>
          </div>
        </div>

        {/* 1. SCREENSHOT PROMOTIONAL BANNER AT TOP (Hidden on Product Details Page) */}
        {!(activeViewTab === 'catalog' && detailsItem) && (
        <section
          aria-label="ডিজিটাল প্রোডাক্ট প্রমোশনাল ব্যানার"
          className="relative rounded-2xl overflow-hidden shadow-md border border-amber-500/20"
          style={{
            background:
              'linear-gradient(100deg, #E67E22 0%, #9A4B16 32%, #1E2538 64%, #0B1326 88%, #7C3F19 100%)',
          }}
        >
          {/* Ambient radial glow matching screenshot */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -left-16 w-72 h-72 rounded-full bg-amber-400/35 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 right-0 w-64 h-64 rounded-full bg-orange-500/25 blur-3xl"
          />

          <div className="relative z-10 px-5 sm:px-10 py-6 sm:py-8 flex flex-col md:flex-row items-center justify-between gap-6 min-h-[175px] sm:min-h-[215px]">
            {/* Left Side Bengali Headline & Copy */}
            <div className="text-center md:text-left space-y-1.5 sm:space-y-2 max-w-xl">
              <h1 className="font-display text-2xl sm:text-4xl lg:text-[42px] font-black text-white tracking-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)] leading-tight">
                ডিজিটাল প্রোডাক্ট
              </h1>
              <p className="text-sm sm:text-xl lg:text-[22px] font-extrabold text-amber-50 drop-shadow-[0_2px_6px_rgba(0,0,0,0.4)]">
                ডিজিটাল সাম্রাজ্য এখন আপনার হাতে!
              </p>
              <p className="text-xs sm:text-base font-bold text-slate-100/95 leading-snug pt-0.5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]">
                প্রিমিয়াম সার্ভিস এক প্ল্যাটফর্মে। ব্যবহার করুন, বিক্রিও করুন।
              </p>
            </div>

            {/* Right Side 3D Gold Digital Emblem + Floating App Badges (Matching Reference Screenshot) */}
            <div className="relative w-56 sm:w-72 h-36 sm:h-44 shrink-0 flex items-center justify-center select-none">
              {/* Floating Palette Icon Badge (Top-Left) */}
              <div className="absolute left-1 top-3 -rotate-12 w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-slate-800/90 border border-cyan-400/30 shadow-lg flex items-center justify-center">
                <Palette className="w-5 h-5 text-cyan-400" />
              </div>

              {/* Floating YouTube Play Badge (Top-Center) */}
              <div className="absolute left-1/2 -translate-x-5 -top-1 rotate-12 w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-slate-900/95 border border-rose-500/30 shadow-md flex items-center justify-center">
                <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-black leading-none">
                  ▶
                </span>
              </div>

              {/* Floating Netflix N Badge (Top-Right) */}
              <div className="absolute right-1 top-2 rotate-12 w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-slate-900/95 border border-red-500/35 shadow-lg flex items-center justify-center">
                <span className="text-red-600 font-black text-xl sm:text-2xl tracking-tighter">
                  N
                </span>
              </div>

              {/* Floating Spotify Badge (Bottom-Right) */}
              <div className="absolute right-2 bottom-1 -rotate-6 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-emerald-500 border-2 border-emerald-300/50 shadow-lg flex items-center justify-center">
                <span className="text-slate-950 font-black text-sm">)))</span>
              </div>

              {/* Central 3D Golden Gear + Globe + Pixel Dispersion + Hand Cursor Block */}
              <div className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-3xl bg-gradient-to-br from-amber-300 via-amber-500 to-amber-700 p-1.5 shadow-[0_12px_30px_rgba(0,0,0,0.55)] border border-amber-200/60 rotate-2">
                <div className="w-full h-full rounded-2xl bg-gradient-to-br from-slate-900 via-slate-950 to-amber-950 flex items-center justify-center relative overflow-hidden">
                  <svg
                    viewBox="0 0 120 120"
                    className="w-28 h-28 sm:w-32 sm:h-32"
                    aria-hidden="true"
                  >
                    {/* Golden Gear Teeth */}
                    <g fill="#F59E0B">
                      <rect x="52" y="10" width="16" height="14" rx="3" />
                      <rect x="22" y="22" width="14" height="14" rx="3" transform="rotate(-35 29 29)" />
                      <rect x="10" y="52" width="14" height="16" rx="3" />
                      <rect x="22" y="82" width="14" height="14" rx="3" transform="rotate(35 29 89)" />
                    </g>
                    {/* Outer Gold Ring */}
                    <circle
                      cx="58"
                      cy="58"
                      r="34"
                      fill="none"
                      stroke="#FBBF24"
                      strokeWidth="9"
                    />
                    {/* White Globe Grid */}
                    <circle cx="58" cy="58" r="25" fill="#F8FAFC" />
                    <ellipse
                      cx="58"
                      cy="58"
                      rx="13"
                      ry="25"
                      fill="none"
                      stroke="#1E293B"
                      strokeWidth="3"
                    />
                    <line x1="33" y1="58" x2="83" y2="58" stroke="#1E293B" strokeWidth="3" />
                    <line x1="36" y1="46" x2="80" y2="46" stroke="#1E293B" strokeWidth="2.5" />
                    <line x1="36" y1="70" x2="80" y2="70" stroke="#1E293B" strokeWidth="2.5" />
                    {/* Digital Pixel Cubes on Right */}
                    <rect x="78" y="24" width="10" height="10" rx="2" fill="#F59E0B" />
                    <rect x="92" y="34" width="9" height="9" rx="2" fill="#FBBF24" />
                    <rect x="84" y="48" width="11" height="11" rx="2" fill="#F59E0B" />
                    <rect x="98" y="52" width="8" height="8" rx="1.5" fill="#FDE68A" />
                    {/* Golden Pointer Hand */}
                    <path
                      d="M68 68 L68 96 L76 90 L82 104 L89 100 L83 86 L94 86 Z"
                      fill="#F59E0B"
                      stroke="#1E293B"
                      strokeWidth="3"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </section>
        )}

        {/* TAB 1: PRODUCT DETAILS PAGE OR MARKETPLACE CATALOG */}
        {activeViewTab === 'catalog' && detailsItem && (
          <FreelancingProductDetailsPage
            item={detailsItem}
            selectedPackageId={detailsSelectedPackageId}
            onSelectPackage={setDetailsSelectedPackageId}
            isFavorite={favoriteIds.includes(detailsItem.itemId)}
            isTogglingFavorite={isTogglingFavorite}
            onToggleFavorite={handleToggleFavoriteItem}
            onOrderNow={(targetItem, pkgId) => openCheckoutWizard(targetItem, pkgId)}
            onBackToCatalog={() => setDetailsItem(null)}
            reviews={detailsItemReviews}
            authSession={authSession}
            userProfile={userProfile}
            onShowToast={onShowToast}
            onNavigate={onNavigate}
          />
        )}

        {activeViewTab === 'catalog' && !detailsItem && (
          <div className="space-y-4 sm:space-y-5">
            {/* 2. SEARCH BAR & CATEGORY FILTER CONTAINER DIRECTLY BELOW BANNER */}
            <div className="bg-white rounded-2xl border border-slate-100 shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-3.5 sm:p-5 space-y-3.5">
              {/* Screenshot-Matching Search Input */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="প্রোডাক্ট খুঁজুন..."
                  aria-label="প্রোডাক্ট খুঁজুন"
                  className="w-full min-h-[44px] pl-11 pr-10 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-200/90 bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-amber-500/15 transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Category Filter Pills & Sort Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId('all')}
                    className={`min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedCategoryId === 'all'
                        ? 'bg-gradient-to-r from-[#F59E0B] to-[#F97316] text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                    }`}
                  >
                    সকল প্রোডাক্ট ({items.length})
                  </button>

                  {categories.map((cat) => {
                    const count = items.filter((i) => i.categoryId === cat.categoryId).length;
                    const isSelected = selectedCategoryId === cat.categoryId;
                    return (
                      <button
                        key={cat.categoryId}
                        type="button"
                        onClick={() =>
                          setSelectedCategoryId((prev) =>
                            prev === cat.categoryId ? 'all' : cat.categoryId
                          )
                        }
                        className={`min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'bg-gradient-to-r from-[#F59E0B] to-[#F97316] text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                        }`}
                      >
                        {cat.nameBn} ({count})
                      </button>
                    );
                  })}
                </div>

                <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 min-h-[34px] shrink-0">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <select
                    aria-label="সাজানোর ক্রম"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as FreelancingSortOption)}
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

            {/* Category Specific Custom Banner (Shown when a specific category is selected and has a custom admin banner) */}
            {selectedCategoryId !== 'all' && activeCategoryBanner && (
              <section
                aria-label={`${selectedCategoryObj?.nameEn || 'Category'} Promotional Banner`}
                className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-900 relative"
              >
                <div className="aspect-[16/6] sm:aspect-[21/6] w-full relative overflow-hidden bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900">
                  {!brokenImages[activeCategoryBanner.imageUrl] && (
                    <img
                      src={activeCategoryBanner.imageUrl}
                      alt={activeCategoryBanner.titleBn || selectedCategoryObj?.nameBn || 'ব্যানার'}
                      referrerPolicy="no-referrer"
                      onError={() => markImageBroken(activeCategoryBanner.imageUrl)}
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex flex-col justify-end p-4 sm:p-5">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                      <div className="space-y-1 max-w-xl">
                        {activeCategoryBanner.titleBn && (
                          <h2 className="font-display text-sm sm:text-lg font-extrabold text-white">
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
                            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                          >
                            <span>{activeCategoryBanner.ctaLabelBn || 'অফারটি দেখুন'}</span>
                            <ArrowUpRight className="w-4 h-4" />
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {catalogError && (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                {catalogError}
              </div>
            )}

            {/* 3. SCREENSHOT-MATCHING 4-COLUMN RESPONSIVE PRODUCT CARD GRID */}
            {isLoadingCatalog && visibleItems.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-100 p-12 text-center text-xs text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#F59E0B]" />
                প্রোডাক্ট লোড হচ্ছে...
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-12 text-center space-y-2.5">
                <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
                <h2 className="text-sm font-bold text-slate-800">
                  এই ক্যাটাগরি বা সার্চ ফিল্টারে কোনো প্রোডাক্ট পাওয়া যায়নি
                </h2>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  অন্য কোনো কীওয়ার্ড দিয়ে খুঁজুন অথবা সকল প্রোডাক্ট দেখুন।
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId('all');
                    setSearchQuery('');
                    setFeaturedOnly(false);
                    setAvailabilityFilter('all');
                  }}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#F97316] text-white text-xs font-bold cursor-pointer"
                >
                  সকল প্রোডাক্ট দেখুন
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5">
                {visibleItems.map((item) => {
                  const priceMeta = getEffectiveFreelancingItemPrices(item);
                  const isUnavailable = item.availabilityStatus === 'unavailable';
                  const hasValidImage =
                    Boolean(item.imageUrl) && !brokenImages[item.imageUrl];
                  const badgeText =
                    item.categoryId === 'flc-cat-digital-products'
                      ? 'ডিজিটাল প্রোডাক্ট'
                      : item.categoryId === 'flc-cat-smm-services'
                      ? 'SMM সার্ভিস'
                      : item.categoryId === 'flc-cat-page-design'
                      ? 'পেইজ ডিজাইন'
                      : 'ডিজিটাল সার্ভিস';

                  return (
                    <article
                      key={item.itemId}
                      className="bg-white rounded-2xl p-2.5 sm:p-3.5 border border-slate-100 shadow-[0_2px_14px_rgba(15,23,42,0.05)] hover:shadow-[0_8px_24px_rgba(15,23,42,0.09)] transition-all flex flex-col justify-between"
                    >
                      <div>
                        {/* Square Poster Image Container (Opens Product Details Page) */}
                        <div
                          onClick={() => openProductDetails(item)}
                          className="aspect-square rounded-xl bg-slate-950 relative overflow-hidden cursor-pointer group"
                        >
                          {hasValidImage ? (
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={() => markImageBroken(item.imageUrl)}
                              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900">
                              {renderCategoryFallbackVisual(item.categoryId, item.categoryName)}
                              <span className="text-xs font-bold text-white line-clamp-2">
                                {item.name}
                              </span>
                            </div>
                          )}

                          {/* Top-Left White Floating Badge with Orange Text (Matching Reference Screenshot) */}
                          <span className="absolute top-2 left-2 px-2.5 py-1 rounded-md bg-white/95 text-[#F59E0B] text-[10px] sm:text-[11px] font-extrabold shadow-xs leading-none">
                            {badgeText}
                          </span>

                          {/* Top-Right Global Favourite Toggle Button */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleFavoriteItem(item);
                            }}
                            title={
                              favoriteIds.includes(item.itemId)
                                ? 'ফেভারিট থেকে সরান'
                                : 'ফেভারিট লিস্টে যোগ করুন'
                            }
                            aria-label={
                              favoriteIds.includes(item.itemId)
                                ? 'Remove from favorites'
                                : 'Add to favorites'
                            }
                            className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full bg-white/95 backdrop-blur-xs shadow-sm flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer"
                          >
                            <Heart
                              className={`w-4 h-4 transition-colors ${
                                favoriteIds.includes(item.itemId)
                                  ? 'text-rose-600 fill-rose-600'
                                  : 'text-slate-600 hover:text-rose-600'
                              }`}
                            />
                          </button>

                          {isUnavailable && (
                            <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-rose-600/95 text-white text-[10px] font-bold">
                              স্টক আউট
                            </span>
                          )}
                        </div>

                        {/* Product Name (Opens Product Details Page) */}
                        <h3
                          onClick={() => openProductDetails(item)}
                          className="text-xs sm:text-[13.5px] font-bold text-slate-800 line-clamp-2 leading-snug mt-2.5 sm:mt-3 min-h-[34px] sm:min-h-[38px] cursor-pointer hover:text-[#EA580C] transition-colors"
                        >
                          {item.name}
                        </h3>
                      </div>

                      {/* Price (৳) & Orange "অর্ডার করুন" Button (Opens 3-Step Checkout Wizard Directly) */}
                      <div className="pt-1.5 sm:pt-2">
                        <div className="text-sm sm:text-[15px] font-extrabold text-[#F59E0B] tabular-nums">
                          ৳ {priceMeta.minResellerPriceBdt}
                        </div>

                        <button
                          type="button"
                          onClick={() => openCheckoutWizard(item)}
                          className="mt-2 sm:mt-2.5 w-full py-2 sm:py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#D97706] hover:to-[#EA580C] active:scale-[0.99] text-white text-xs sm:text-[13px] font-extrabold shadow-xs transition-all cursor-pointer text-center"
                        >
                          অর্ডার করুন
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

      {/* TAB 2: USER FREELANCING ORDER HISTORY & STATUS TRACKING */}
      {activeViewTab === 'orders' && (
        <FreelancingOrderHistoryPanel
          orders={myOrders}
          catalogItems={items}
          isAuthenticated={authSession.isAuthenticated}
          isBn={true}
          onNavigateToLogin={() => onNavigate('/login')}
          onNavigateToCatalog={() => setActiveViewTab('catalog')}
        />
      )}

      {/* 3-STEP CHECKOUT WIZARD MODAL */}
      {checkoutItem && (
        <FreelancingCheckoutWizardModal
          item={checkoutItem}
          initialPackageId={checkoutInitialPackageId}
          authSession={authSession}
          userProfile={userProfile}
          resellerWallet={resellerWallet}
          activeGateways={activeGateways}
          onClose={() => setCheckoutItem(null)}
          onNavigate={onNavigate}
          onShowToast={onShowToast}
          onViewOrders={() => {
            setDetailsItem(null);
            try {
              window.sessionStorage.setItem('alfatiha_orders_scope', 'freelancing');
            } catch {
              // Ignore sessionStorage error
            }
            onNavigate('/order-history');
          }}
        />
      )}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Gift,
  Images,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Wrench,
  X,
} from 'lucide-react';
import { ProjectComingSoonView } from '../common/ProjectComingSoonView';
import {
  AuthSessionState,
  KnownRoutePath,
  StgBannerRecord,
  StgCategoryRecord,
  StgOrderRecord,
  StgProductRecord,
  StgProjectId,
  StgSettingsRecord,
  StgWholesaleCommissionRecord,
  UserDeliveryProfile,
} from '../../types/commerce';
import {
  buildMergedWholesaleCommissionList,
  calculateStgCartSummary,
  calculateStgProductPricing,
  clearStgProjectCart,
  DEFAULT_STG_DELIVERY_CHARGE_BDT,
  DEFAULT_STG_SETTINGS,
  formatStgAmount,
  formatStgOrderDateScreenshotStyle,
  getProjectVisibleStgCategories,
  getProjectVisibleStgProducts,
  readStgProjectCart,
  resolveStgProductImages,
  STARTER_STG_BANNERS,
  STARTER_STG_CATEGORIES,
  STARTER_STG_PRODUCTS,
  STG_CONFIRMED_GATEWAY_ORDER_STORAGE_KEY,
  STG_PROJECT_CONFIGS,
  StgCartEntry,
  subscribeToStgBanners,
  subscribeToStgCategories,
  subscribeToStgProducts,
  subscribeToStgSettings,
  subscribeToUserStgOrders,
  subscribeToUserStgWholesaleCommissions,
  toStgBanglaDigits,
  writeStgProjectCart,
} from '../../services/stgService';
import { StgOrderHistoryView } from './StgOrderHistoryView';
import { StgThreeStepCheckout } from '../stg/StgThreeStepCheckout';
import { StgProductImage } from '../stg/StgProductImage';

interface StgPackageStorefrontViewProps {
  projectId: StgProjectId;
  authSession: AuthSessionState;
  userProfile?: UserDeliveryProfile | null;
  onNavigate: (path: KnownRoutePath) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const StgPackageStorefrontView: React.FC<StgPackageStorefrontViewProps> = ({
  projectId,
  authSession,
  userProfile,
  onNavigate,
  onShowToast,
}) => {
  const projectConfig = STG_PROJECT_CONFIGS[projectId] || STG_PROJECT_CONFIGS.stg_regular;

  const [allCategories, setAllCategories] = useState<StgCategoryRecord[]>(
    STARTER_STG_CATEGORIES
  );
  const [allProducts, setAllProducts] = useState<StgProductRecord[]>(STARTER_STG_PRODUCTS);
  const [allBanners, setAllBanners] = useState<StgBannerRecord[]>(STARTER_STG_BANNERS);
  const [userOrders, setUserOrders] = useState<StgOrderRecord[]>([]);
  const [userWholesaleCommissions, setUserWholesaleCommissions] = useState<
    StgWholesaleCommissionRecord[]
  >([]);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [cartEntries, setCartEntries] = useState<StgCartEntry[]>(() =>
    readStgProjectCart(projectId)
  );

  const [stgSettings, setStgSettings] = useState<StgSettingsRecord>(DEFAULT_STG_SETTINGS);
  const deliveryChargeBdt = Number(
    stgSettings.deliveryChargeBdt ?? DEFAULT_STG_DELIVERY_CHARGE_BDT
  );
  const activeProjectControl = stgSettings.projectControls?.[projectId] || {
    enabled: true,
    maintenanceTitleBn: 'শীঘ্রই চালু হচ্ছে!',
    maintenanceMessageBn:
      'এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। খুব শীঘ্রই এটি পুনরায় চালু হবে।',
  };
  const isProjectEnabled = activeProjectControl.enabled !== false;

  // Modals / Drawers
  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);
  const [isOrdersDrawerOpen, setIsOrdersDrawerOpen] = useState<boolean>(false);
  const [isWholesaleCommissionModalOpen, setIsWholesaleCommissionModalOpen] =
    useState<boolean>(false);
  const [selectedProductModal, setSelectedProductModal] = useState<StgProductRecord | null>(
    null
  );
  const [selectedModalImageIdx, setSelectedModalImageIdx] = useState<number>(0);
  const [confirmedOrderModal, setConfirmedOrderModal] = useState<StgOrderRecord | null>(null);

  useEffect(() => {
    setSelectedModalImageIdx(0);
  }, [selectedProductModal?.productId]);

  // Reload isolated cart & check ZiniPay confirmed order snapshot whenever projectId changes
  useEffect(() => {
    setCartEntries(readStgProjectCart(projectId));
    setSelectedCategoryId('all');
    setSearchQuery('');
    setIsWholesaleCommissionModalOpen(false);

    if (typeof window !== 'undefined') {
      try {
        const raw = window.sessionStorage.getItem(
          STG_CONFIRMED_GATEWAY_ORDER_STORAGE_KEY
        );
        if (raw) {
          const parsed = JSON.parse(raw) as StgOrderRecord;
          if (parsed && parsed.projectId === projectId && parsed.orderId) {
            window.sessionStorage.removeItem(
              STG_CONFIRMED_GATEWAY_ORDER_STORAGE_KEY
            );
            setConfirmedOrderModal(parsed);
          }
        }
      } catch {
        // ignore invalid storage payload
      }
    }
  }, [projectId]);

  // Close cart drawer immediately if admin turns project OFF
  useEffect(() => {
    if (!isProjectEnabled && isCartOpen) {
      setIsCartOpen(false);
    }
  }, [isProjectEnabled, isCartOpen]);

  // Real-time Firestore subscriptions
  useEffect(() => {
    const unsubCats = subscribeToStgCategories((cats) => setAllCategories(cats));
    const unsubProds = subscribeToStgProducts((prods) => setAllProducts(prods));
    const unsubBanners = subscribeToStgBanners((banners) => setAllBanners(banners));
    const unsubSettings = subscribeToStgSettings((cfg) => setStgSettings(cfg));
    const unsubOrders = subscribeToUserStgOrders(authSession.uid, (orders) =>
      setUserOrders(orders)
    );
    const unsubWholesaleCommissions = subscribeToUserStgWholesaleCommissions(
      authSession.uid,
      (list) => setUserWholesaleCommissions(list)
    );

    return () => {
      unsubCats();
      unsubProds();
      unsubBanners();
      unsubSettings();
      unsubOrders();
      unsubWholesaleCommissions();
    };
  }, [authSession.uid]);

  // Project-specific visible categories, products & banners
  const visibleCategories = useMemo(
    () => getProjectVisibleStgCategories(allCategories, projectId),
    [allCategories, projectId]
  );

  const visibleProducts = useMemo(
    () => getProjectVisibleStgProducts(allProducts, allCategories, projectId),
    [allProducts, allCategories, projectId]
  );

  const projectBanners = useMemo(
    () => allBanners.filter((b) => b.projectId === projectId && b.isActive),
    [allBanners, projectId]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleProducts.filter((prod) => {
      if (selectedCategoryId !== 'all' && prod.categoryId !== selectedCategoryId) {
        return false;
      }
      if (!q) return true;
      const haystack = `${prod.name} ${prod.categoryName} ${prod.weightOrQuantity} ${prod.description}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [visibleProducts, selectedCategoryId, searchQuery]);

  // Isolated Project Cart Summary & Minimum Order Verification
  const cartSummary = useMemo(
    () => calculateStgCartSummary(cartEntries, allProducts, projectId),
    [cartEntries, allProducts, projectId]
  );

  const projectUserOrders = useMemo(
    () => userOrders.filter((o) => o.projectId === projectId),
    [userOrders, projectId]
  );

  const mergedUserWholesaleCommissions = useMemo(() => {
    const ownWholesaleOrders = userOrders.filter(
      (o) =>
        o.projectId === 'stg_wholesale' &&
        (!authSession.uid || o.customerUid === authSession.uid)
    );
    const ownPersisted = userWholesaleCommissions.filter(
      (c) => !authSession.uid || c.resellerUid === authSession.uid
    );
    return buildMergedWholesaleCommissionList(ownPersisted, ownWholesaleOrders);
  }, [userWholesaleCommissions, userOrders, authSession.uid]);

  const userWholesaleCommissionStats = useMemo(() => {
    let earnedValueBdt = 0;
    let fulfilledValueBdt = 0;
    let pendingOrdersCount = 0;
    for (const c of mergedUserWholesaleCommissions) {
      if (c.commissionStatus === 'pending') {
        pendingOrdersCount += 1;
      } else {
        earnedValueBdt += Number(c.extraProductValueBdt || 0);
        if (c.fulfilmentStatus === 'fulfilled' || c.commissionStatus === 'fulfilled') {
          fulfilledValueBdt += Number(c.extraProductValueBdt || 0);
        }
      }
    }
    return {
      earnedValueBdt: Math.round(earnedValueBdt * 100) / 100,
      fulfilledValueBdt: Math.round(fulfilledValueBdt * 100) / 100,
      readyToFulfillValueBdt: Math.max(
        0,
        Math.round((earnedValueBdt - fulfilledValueBdt) * 100) / 100
      ),
      pendingOrdersCount,
    };
  }, [mergedUserWholesaleCommissions]);

  const getCartQuantity = (productId: string): number => {
    return cartEntries.find((c) => c.productId === productId)?.quantity || 0;
  };

  const handleUpdateCartQuantity = (product: StgProductRecord, nextQty: number) => {
    if (nextQty > product.stockQuantity) {
      onShowToast?.('info', `সর্বোচ্চ স্টক ${product.stockQuantity}টি উপলব্ধ।`);
      return;
    }

    const updated = [...cartEntries];
    const idx = updated.findIndex((c) => c.productId === product.productId);
    if (nextQty <= 0) {
      if (idx !== -1) updated.splice(idx, 1);
    } else if (idx !== -1) {
      updated[idx] = { productId: product.productId, quantity: nextQty };
    } else {
      updated.push({ productId: product.productId, quantity: nextQty });
    }

    const saved = writeStgProjectCart(projectId, updated);
    setCartEntries(saved);
  };

  const handleAddToCart = (product: StgProductRecord, addCount = 1) => {
    if (!isProjectEnabled) {
      onShowToast?.('info', `${projectConfig.nameBn} বর্তমানে সাময়িকভাবে বন্ধ রয়েছে।`);
      return;
    }
    const current = getCartQuantity(product.productId);
    handleUpdateCartQuantity(product, current + addCount);
    onShowToast?.('success', `"${product.name}" কার্টে যুক্ত হয়েছে।`);
  };

  const handleClearCart = () => {
    clearStgProjectCart(projectId);
    setCartEntries([]);
  };

  const handleRemoveCartItem = (productId: string) => {
    const updated = cartEntries.filter((c) => c.productId !== productId);
    const saved = writeStgProjectCart(projectId, updated);
    setCartEntries(saved);
  };

  const handleCheckoutOrderConfirmed = (createdOrder: StgOrderRecord) => {
    setCartEntries([]);
    setIsCartOpen(false);
    setConfirmedOrderModal(createdOrder);
    setUserOrders((prev) => [
      createdOrder,
      ...prev.filter((o) => o.orderId !== createdOrder.orderId),
    ]);
  };

  // Render Promotional Banner matching Screenshot 2 (STG মাসের বাজার) & Screenshot 3 (STG Wholesale)
  // Supports uploaded Banner Images cleanly without requiring text/headings.
  const renderPromotionalBanners = () => {
    if (projectBanners.length === 0) return null;

    return (
      <div className="space-y-3 mb-4">
        {projectBanners.map((banner) => {
          const isPurple = banner.themeStyle === 'purple_monthly';
          const isAmber = banner.themeStyle === 'amber_wholesale';

          if (banner.imageUrl) {
            return (
              <div
                key={banner.bannerId}
                className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-xs"
              >
                <img
                  src={banner.imageUrl}
                  alt={banner.titleBn || projectConfig.nameBn}
                  className="w-full h-auto max-h-64 sm:max-h-72 object-cover block"
                  referrerPolicy="no-referrer"
                />
              </div>
            );
          }

          return (
            <div
              key={banner.bannerId}
              className={`rounded-2xl border-2 overflow-hidden shadow-sm relative ${
                isPurple
                  ? 'bg-gradient-to-br from-white via-purple-50/60 to-indigo-100/80 border-purple-300'
                  : isAmber
                  ? 'bg-gradient-to-br from-white via-amber-50/70 to-orange-100/90 border-amber-300'
                  : 'bg-gradient-to-br from-white via-rose-50/60 to-orange-100/80 border-rose-300'
              }`}
            >
              <div className="p-4 sm:p-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <h2
                      className={`text-xl sm:text-2xl font-extrabold tracking-tight ${
                        isPurple
                          ? 'text-purple-800'
                          : isAmber
                          ? 'text-amber-800'
                          : 'text-red-700'
                      }`}
                    >
                      ✦ {banner.titleBn} ✦
                    </h2>

                    <div className="space-y-1 text-xs sm:text-sm font-bold text-slate-800">
                      {banner.bulletLinesBn.map((line, idx) => (
                        <p key={idx} className="leading-snug">
                          • {line}
                        </p>
                      ))}
                    </div>

                    {/* 4 Feature Pills from Screenshot */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 max-w-md">
                      {['ব্যবহার করুন', 'সাশ্রয় করুন', 'বিক্রয় করুন', 'আয় করুন'].map(
                        (pillText) => (
                          <div
                            key={pillText}
                            className={`px-2.5 py-1.5 rounded-lg border bg-white text-[11px] sm:text-xs font-bold text-center shadow-2xs ${
                              isPurple
                                ? 'border-purple-300 text-purple-900'
                                : 'border-amber-400 text-amber-950'
                            }`}
                          >
                            {pillText}
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  {banner.badgeTextBn && (
                    <div
                      className={`px-4 py-3 rounded-xl text-white font-bold text-xs sm:text-sm text-center md:max-w-[210px] shrink-0 shadow-sm ${
                        isPurple
                          ? 'bg-purple-700'
                          : isAmber
                          ? 'bg-amber-700'
                          : 'bg-red-700'
                      }`}
                    >
                      {banner.badgeTextBn}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  if (isOrdersDrawerOpen) {
    return (
      <StgOrderHistoryView
        projectId={projectId}
        customerUid={authSession.uid}
        ordersOverride={userOrders}
        allowProjectSwitch={false}
        onBack={() => setIsOrdersDrawerOpen(false)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f6f7] pb-24">
      {/* 1. Red/Orange Top Header (Matching All 3 Screenshots) */}
      <div className="sticky top-0 z-30 bg-gradient-to-r from-[#c42100] via-[#d32600] to-[#c42100] text-white shadow-md">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 h-14 sm:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
              title="হোমে ফিরুন"
            >
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            {/* Quick Project Switcher Pills for Easy Testing & Navigation */}
            <div className="hidden md:flex items-center gap-1 bg-black/15 p-1 rounded-xl">
              {(
                [
                  { id: 'stg_regular', label: 'Regular', path: '/services/stg-regular' },
                  {
                    id: 'stg_monthly_bazar',
                    label: 'মাসের বাজার',
                    path: '/services/stg-monthly-bazar',
                  },
                  { id: 'stg_wholesale', label: 'Wholesale', path: '/services/stg-wholesale' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onNavigate(tab.path)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    projectId === tab.id
                      ? 'bg-white text-[#c42100]'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <h1 className="text-base sm:text-xl font-extrabold tracking-tight text-center truncate">
            {projectConfig.headerTitleBn}
          </h1>

          <div className="flex items-center gap-2 shrink-0">
            {isProjectEnabled && (
              <>
                <button
                  type="button"
                  onClick={() => setIsOrdersDrawerOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
                  title="আমার অর্ডারসমূহ"
                >
                  <ClipboardList className="w-4 h-4" />
                  <span className="hidden sm:inline">অর্ডার</span>
                  {projectUserOrders.length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-amber-300 text-slate-950 text-[11px] font-extrabold tabular-nums">
                      {projectUserOrders.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsCartOpen(true)}
                  className="inline-flex items-center gap-1.5 bg-white text-slate-900 hover:bg-slate-100 px-3 py-1.5 rounded-xl font-extrabold text-sm sm:text-base shadow-sm cursor-pointer tabular-nums"
                  aria-label="Open Cart"
                >
                  <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5 text-slate-900" />
                  <span>{cartSummary.totalQuantity}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Main Container */}
      <div className="max-w-5xl mx-auto px-3 sm:px-4 pt-3 sm:pt-4">
        {/* ====================================================================
            PROJECT OFF COMING SOON SCREEN (Clean, Focused, Zero Order History Links)
           ==================================================================== */}
        {!isProjectEnabled ? (
          <ProjectComingSoonView
            projectNameBn={projectConfig.nameBn}
            projectNameEn={projectConfig.headerTitleBn}
            headingBn={activeProjectControl.maintenanceTitleBn || 'খুব শীঘ্রই চালু হচ্ছে!'}
            messageBn={
              activeProjectControl.maintenanceMessageBn ||
              'এই STG প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। খুব শীঘ্রই নতুন আপডেট ও পণ্যসহ পুনরায় চালু হবে। আমাদের সাথে থাকার জন্য ধন্যবাদ।'
            }
            variant="stg"
            onBackHome={() => onNavigate('/')}
          />
        ) : (
          <>
        {/* Policy & Minimum Order Strip */}
        <div className="mb-3 px-3.5 py-2 rounded-xl bg-white border border-slate-200/90 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <div className="flex items-center gap-2 font-bold text-slate-800">
            <span className="inline-block w-2 h-2 rounded-full bg-[#d32600]" />
            <span>{projectConfig.policySummaryBn}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {projectId === 'stg_wholesale' && (
              <button
                type="button"
                onClick={() => setIsWholesaleCommissionModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-extrabold cursor-pointer transition-colors"
              >
                <Gift className="w-3.5 h-3.5 text-amber-700" />
                <span>৫% অতিরিক্ত পণ্য সুবিধা</span>
                {userWholesaleCommissionStats.earnedValueBdt > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-amber-700 text-white text-[10px] tabular-nums">
                    ৳{formatStgAmount(userWholesaleCommissionStats.earnedValueBdt)}
                  </span>
                )}
              </button>
            )}
            <div className="flex items-center gap-1.5 md:hidden">
              {(
                [
                  { id: 'stg_regular', label: 'Regular', path: '/services/stg-regular' },
                  {
                    id: 'stg_monthly_bazar',
                    label: 'মাসের বাজার',
                    path: '/services/stg-monthly-bazar',
                  },
                  { id: 'stg_wholesale', label: 'Wholesale', path: '/services/stg-wholesale' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onNavigate(tab.path)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer ${
                    projectId === tab.id
                      ? 'bg-[#c42100] text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Search Box & Promotional Banner Positioning per Screenshot */}
        {projectId === 'stg_monthly_bazar' ? (
          <>
            {renderPromotionalBanners()}
            <div className="mb-4">
              <div className="relative">
                <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={projectConfig.searchPlaceholderBn}
                  className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white border border-slate-300 text-sm sm:text-base text-slate-900 placeholder:text-slate-400 shadow-2xs focus:outline-none focus:border-[#c42100]"
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="mb-4">
              <div className="relative">
                <Search className="w-5 h-5 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={projectConfig.searchPlaceholderBn}
                  className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white border border-slate-300 text-sm sm:text-base text-slate-900 placeholder:text-slate-400 shadow-2xs focus:outline-none focus:border-[#c42100]"
                />
              </div>
            </div>
            {renderPromotionalBanners()}
          </>
        )}

        {/* Category Icon Pills Row (Foods, Toiletries, Cosmetics, Tools) */}
        <div className="grid grid-cols-4 gap-2 sm:gap-3 mb-5">
          {visibleCategories.map((cat) => {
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
                className="flex flex-col items-center group cursor-pointer focus:outline-none"
              >
                <div
                  style={{
                    borderColor: cat.borderColorHex || '#2563eb',
                    backgroundColor: isSelected
                      ? cat.bgTintHex || '#dbeafe'
                      : '#ffffff',
                  }}
                  className={`w-full h-16 sm:h-20 rounded-[36px] border-2 flex items-center justify-center p-2 transition-all shadow-2xs ${
                    isSelected ? 'ring-2 ring-offset-1 ring-blue-400 scale-[1.02]' : 'hover:bg-slate-50'
                  }`}
                >
                  <StgProductImage
                    src={cat.imageUrl}
                    alt={cat.name}
                    containerClassName="w-10 h-10 sm:w-12 sm:h-12"
                    className="w-full h-full object-contain"
                    compactFallback
                  />
                </div>
                <span
                  className={`mt-1.5 text-xs sm:text-sm tracking-tight ${
                    isSelected ? 'font-extrabold text-slate-950' : 'font-semibold text-slate-800'
                  }`}
                >
                  {cat.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* ====================================================================
            PRODUCT DISPLAY:
            - STG Regular & STG মাসের বাজার: 2-Column Product Grid (Screenshots 1 & 2)
            - STG Wholesale: Horizontal Card List with 5% Bonus Product Value (Screenshot 3)
           ==================================================================== */}
        {filteredProducts.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
            <Package className="w-10 h-10 text-slate-400 mx-auto mb-2" />
            <p className="text-sm sm:text-base font-bold text-slate-800">
              এই ক্যাটাগরিতে বর্তমানে কোনো পণ্য পাওয়া যায়নি
            </p>
            {selectedCategoryId !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className="mt-3 px-4 py-2 rounded-xl bg-[#c42100] text-white text-xs font-bold cursor-pointer"
              >
                সকল ক্যাটাগরির পণ্য দেখুন
              </button>
            )}
          </div>
        ) : projectId === 'stg_wholesale' ? (
          /* STG WHOLESALE: HORIZONTAL PRODUCT LIST WITH 4 LABELED PRICES & 5% EXTRA-PRODUCT COMMISSION */
          <div className="space-y-3">
            {filteredProducts.map((product) => {
              const pricing = calculateStgProductPricing(product, 'stg_wholesale');
              const qtyInCart = getCartQuantity(product.productId);
              const galleryUrls = resolveStgProductImages(product);
              const imageCount = galleryUrls.length;

              return (
                <div
                  key={product.productId}
                  className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-xs hover:shadow-md transition-shadow"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      {/* Left: Product Image */}
                      <div
                        onClick={() => setSelectedProductModal(product)}
                        className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border border-slate-200 bg-slate-50 overflow-hidden shrink-0 cursor-pointer relative"
                      >
                        <StgProductImage
                          src={galleryUrls[0]}
                          fallbackSrcs={galleryUrls}
                          alt={product.name}
                          containerClassName="w-full h-full"
                          className="w-full h-full object-cover"
                          compactFallback
                        />
                        {imageCount > 1 && (
                          <span className="absolute top-1 right-1 z-10 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[9px] font-bold tabular-nums">
                            <Images className="w-2.5 h-2.5" />
                            {toStgBanglaDigits(imageCount)}
                          </span>
                        )}
                        <div className="absolute bottom-0 inset-x-0 z-10 bg-[#0d3b9e] text-white text-[9px] font-bold text-center py-0.5 truncate px-1">
                          {product.weightOrQuantity}
                        </div>
                      </div>

                      {/* Center: Name, Weight Pill, Stock & Cart Controls */}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <h3
                          onClick={() => setSelectedProductModal(product)}
                          className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug cursor-pointer hover:text-[#c42100]"
                        >
                          {product.name}
                        </h3>

                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-block px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-800 text-xs font-bold">
                            {product.weightOrQuantity}
                          </span>
                          <span className="text-xs sm:text-sm font-extrabold text-emerald-600 tabular-nums">
                            স্টক : {product.stockQuantity} pcs
                          </span>
                        </div>

                        {/* Add to Cart / Quantity Stepper */}
                        <div className="pt-1 flex flex-wrap items-center gap-2">
                          {qtyInCart === 0 ? (
                            <button
                              type="button"
                              disabled={product.stockQuantity <= 0}
                              onClick={() => handleAddToCart(product, 1)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#ff4500] to-[#d92600] hover:opacity-95 disabled:opacity-40 text-white text-xs font-bold shadow-2xs cursor-pointer"
                            >
                              <ShoppingCart className="w-3.5 h-3.5" />
                              <span>কার্টে যুক্ত করুন</span>
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-1 bg-orange-50 border border-orange-300 rounded-xl p-1">
                              <button
                                type="button"
                                onClick={() => handleUpdateCartQuantity(product, qtyInCart - 1)}
                                className="w-7 h-7 rounded-lg bg-white text-slate-800 flex items-center justify-center font-bold shadow-2xs cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min={1}
                                max={product.stockQuantity}
                                value={qtyInCart}
                                onChange={(e) =>
                                  handleUpdateCartQuantity(
                                    product,
                                    Math.max(0, Math.floor(Number(e.target.value) || 0))
                                  )
                                }
                                className="w-14 text-center text-xs sm:text-sm font-extrabold text-slate-900 bg-transparent tabular-nums focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleUpdateCartQuantity(product, qtyInCart + 1)}
                                className="w-7 h-7 rounded-lg bg-[#d92600] text-white flex items-center justify-center font-bold shadow-2xs cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={product.stockQuantity < 10}
                            onClick={() => handleAddToCart(product, 10)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-bold cursor-pointer tabular-nums"
                          >
                            +১০ পিস
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Right: 4-Tier Wholesale Pricing Panel */}
                    <div className="sm:w-64 shrink-0 rounded-xl bg-slate-50 border border-slate-200 p-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2 text-slate-600">
                        <span>খুচরা মূল্য:</span>
                        <span className="font-bold text-slate-800 tabular-nums">
                          ৳{formatStgAmount(pricing.retailPriceBdt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-slate-600">
                        <span>দোকানদার মূল্য:</span>
                        <span className="font-bold text-slate-800 tabular-nums">
                          ৳{formatStgAmount(pricing.shopkeeperPriceBdt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-amber-800">
                        <span>{toStgBanglaDigits(pricing.wholesaleBonusRatePercent)}% কমিশন (অতিরিক্ত পণ্য):</span>
                        <span className="font-extrabold tabular-nums">
                          +৳{formatStgAmount(pricing.wholesaleBonusProductValueBdt)}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-slate-200 flex items-center justify-between gap-2">
                        <span className="font-extrabold text-[#c42100]">হোলসেল রেট:</span>
                        <span className="text-sm sm:text-base font-extrabold text-[#c42100] tabular-nums">
                          ৳{formatStgAmount(pricing.wholesaleRateBdt)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* STG REGULAR & STG মাসের বাজার: 2-COLUMN PRODUCT GRID WITH PER-PRODUCT FLEXIBLE DISCOUNT */
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
            {filteredProducts.map((product) => {
              const pricing = calculateStgProductPricing(product, projectId);
              const qtyInCart = getCartQuantity(product.productId);
              const hasDiscount = pricing.discountRatePercent > 0 && pricing.discountAmountBdt > 0;
              const galleryUrls = resolveStgProductImages(product);
              const imageCount = galleryUrls.length;

              return (
                <div
                  key={product.productId}
                  className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div>
                    {/* Top Image Card with Weight Badge (Top-Left) & Optional Discount Badge (Top-Right) */}
                    <div
                      onClick={() => setSelectedProductModal(product)}
                      className="relative aspect-square bg-gradient-to-b from-orange-400/20 via-slate-50 to-slate-100 overflow-hidden cursor-pointer"
                    >
                      {/* Top-Left Navy Weight Badge */}
                      <div className="absolute top-0 left-0 z-10 bg-[#162782] text-white font-extrabold text-xs sm:text-sm px-3 py-1.5 rounded-br-2xl shadow-xs">
                        {product.weightOrQuantity}
                      </div>

                      {/* Top-Right Crimson Discount Badge — Shown ONLY when discount > 0% */}
                      {hasDiscount && (
                        <div className="absolute top-0 right-0 z-10 bg-[#d01948] text-white px-2.5 py-1 rounded-bl-2xl text-center leading-tight shadow-xs">
                          <div className="text-[10px] sm:text-[11px] font-semibold">সাশ্রয়</div>
                          <div className="text-xs sm:text-sm font-extrabold tabular-nums">
                            {toStgBanglaDigits(pricing.discountRatePercent)}%
                          </div>
                        </div>
                      )}

                      {imageCount > 1 && (
                        <div className="absolute bottom-8 right-1.5 z-10 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-bold tabular-nums">
                          <Images className="w-3 h-3" />
                          <span>{toStgBanglaDigits(imageCount)}</span>
                        </div>
                      )}

                      <StgProductImage
                        src={galleryUrls[0]}
                        fallbackSrcs={galleryUrls}
                        alt={product.name}
                        containerClassName="w-full h-full pt-1 px-1 pb-7"
                        className="w-full h-full object-contain rounded-lg hover:scale-105 transition-transform duration-300"
                      />

                      {/* Bottom Blue Wave Strip inside Image */}
                      <div className="absolute bottom-0 inset-x-0 z-10 bg-gradient-to-r from-[#09328a] via-[#0c43b8] to-[#09328a] text-white px-2.5 py-1.5 flex items-center justify-between text-[10px] sm:text-xs font-bold">
                        <span className="truncate pr-1">{product.name}</span>
                        <span className="text-amber-300 font-extrabold shrink-0">
                          {product.weightOrQuantity}
                        </span>
                      </div>
                    </div>

                    {/* Product Title & Price Details */}
                    <div className="p-3 space-y-1.5">
                      <h3
                        onClick={() => setSelectedProductModal(product)}
                        className="text-sm sm:text-base font-extrabold text-slate-900 line-clamp-1 cursor-pointer hover:text-[#c42100]"
                      >
                        {product.name}
                      </h3>

                      {/* Struck-through Main Price (only when discounted) & Bold Final Price */}
                      <div className="flex items-baseline justify-between gap-1 pt-0.5">
                        {hasDiscount ? (
                          <span className="text-xs sm:text-sm font-bold text-slate-400 line-through tabular-nums">
                            ৳{formatStgAmount(pricing.mainPriceBdt)}
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-slate-500">
                            বিক্রয় মূল্য
                          </span>
                        )}
                        <span className="text-base sm:text-xl font-extrabold text-[#e66000] tabular-nums">
                          ৳{formatStgAmount(pricing.finalPayablePriceBdt)}
                        </span>
                      </div>

                      {/* Savings Amount Row */}
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        {hasDiscount ? (
                          <span className="text-emerald-700">
                            সাশ্রয়: ৳{formatStgAmount(pricing.discountAmountBdt)}
                          </span>
                        ) : (
                          <span className="text-slate-400">সরাসরি মূল্য</span>
                        )}
                        <span className="text-slate-400">স্টক: {product.stockQuantity}</span>
                      </div>
                    </div>
                  </div>

                  {/* Full-Width Orange-Red Bottom Add-to-Cart Button */}
                  {qtyInCart === 0 ? (
                    <button
                      type="button"
                      disabled={product.stockQuantity <= 0}
                      onClick={() => handleAddToCart(product, 1)}
                      className="w-full py-2.5 px-3 bg-gradient-to-r from-[#ff4b00] to-[#ff2600] hover:from-[#e64300] hover:to-[#e62200] disabled:opacity-40 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <ShoppingCart className="w-4 h-4" />
                      <span>কার্টে যুক্ত করুন</span>
                    </button>
                  ) : (
                    <div className="w-full py-1.5 px-2.5 bg-[#ff3300] text-white flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => handleUpdateCartQuantity(product, qtyInCart - 1)}
                        className="w-7 h-7 rounded-lg bg-black/20 hover:bg-black/30 flex items-center justify-center font-bold cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="text-xs sm:text-sm font-extrabold tabular-nums">
                        {qtyInCart}টি কার্টে
                      </span>
                      <button
                        type="button"
                        onClick={() => handleUpdateCartQuantity(product, qtyInCart + 1)}
                        className="w-7 h-7 rounded-lg bg-black/20 hover:bg-black/30 flex items-center justify-center font-bold cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
          </>
        )}
      </div>

      {/* Floating Bottom Cart Summary Bar */}
      {isProjectEnabled && cartSummary.totalQuantity > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-2xl px-3 sm:px-6 py-2.5">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-600">
                  মোট {cartSummary.totalQuantity}টি পণ্য:
                </span>
                <span className="text-base sm:text-lg font-extrabold text-[#c42100] tabular-nums">
                  ৳{formatStgAmount(cartSummary.finalPayableAmountBdt)}
                </span>
              </div>
              {projectId === 'stg_wholesale' ? (
                <div className="text-[11px] font-bold text-amber-800">
                  +৫% অতিরিক্ত পণ্য বোনাস: ৳{formatStgAmount(cartSummary.wholesaleBonusProductValueBdt)} (নগদ নয় — পণ্য হিসেবে প্রাপ্য)
                </div>
              ) : cartSummary.discountAmountBdt > 0 ? (
                <div className="text-[11px] font-bold text-emerald-700">
                  মোট সাশ্রয় ({toStgBanglaDigits(cartSummary.discountRatePercent)}%): ৳
                  {formatStgAmount(cartSummary.discountAmountBdt)}
                </div>
              ) : (
                <div className="text-[11px] font-semibold text-slate-500">
                  সর্বমোট {toStgBanglaDigits(cartSummary.items.length)} ধরনের পণ্য নির্বাচিত
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#d32600] to-[#ff4500] text-white font-extrabold text-xs sm:text-sm shadow-md cursor-pointer"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>কার্ট ও চেকআউট</span>
            </button>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 1: UNIFIED THREE-STEP STG CHECKOUT & PAYMENT SYSTEM
         ==================================================================== */}
      <StgThreeStepCheckout
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        projectId={projectId}
        cartEntries={cartEntries}
        catalogProducts={allProducts}
        authSession={authSession}
        userProfile={userProfile}
        deliveryChargeBdt={deliveryChargeBdt}
        onUpdateCartQuantity={handleUpdateCartQuantity}
        onRemoveCartItem={handleRemoveCartItem}
        onClearCart={handleClearCart}
        onOrderConfirmed={handleCheckoutOrderConfirmed}
        onNavigate={onNavigate}
        onShowToast={onShowToast}
      />

      {/* ====================================================================
          MODAL 2: PRODUCT DETAILS MODAL WITH MULTI-IMAGE GALLERY & PRICING
         ==================================================================== */}
      {selectedProductModal && (() => {
        const modalImages = resolveStgProductImages(selectedProductModal);
        const safeIdx =
          selectedModalImageIdx >= 0 && selectedModalImageIdx < modalImages.length
            ? selectedModalImageIdx
            : 0;
        const activeImage = modalImages[safeIdx] || selectedProductModal.mainImage;
        const p = calculateStgProductPricing(selectedProductModal, projectId);
        const hasModalDiscount = p.discountRatePercent > 0 && p.discountAmountBdt > 0;
        const relatedProducts = visibleProducts
          .filter(
            (candidate) =>
              candidate.productId !== selectedProductModal.productId &&
              candidate.categoryId === selectedProductModal.categoryId
          )
          .concat(
            visibleProducts.filter(
              (candidate) =>
                candidate.productId !== selectedProductModal.productId &&
                candidate.categoryId !== selectedProductModal.categoryId
            )
          )
          .slice(0, 4);

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full max-h-[92vh] overflow-y-auto shadow-2xl">
              <div className="relative h-60 bg-slate-100">
                <StgProductImage
                  src={activeImage}
                  fallbackSrcs={modalImages}
                  alt={selectedProductModal.name}
                  containerClassName="w-full h-full"
                  className="w-full h-full object-contain p-2"
                />
                <button
                  type="button"
                  onClick={() => setSelectedProductModal(null)}
                  className="absolute top-3 right-3 z-10 p-1.5 rounded-full bg-black/55 text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
                {modalImages.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedModalImageIdx(
                          (safeIdx - 1 + modalImages.length) % modalImages.length
                        )
                      }
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 p-1.5 rounded-full bg-black/50 hover:bg-black/70 text-white cursor-pointer"
                      aria-label="আগের ছবি"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedModalImageIdx((safeIdx + 1) % modalImages.length)
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 p-1.5 rounded-full bg-black/50 hover:bg-black/70 text-white cursor-pointer"
                      aria-label="পরের ছবি"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <span className="absolute bottom-2.5 right-3 z-10 px-2 py-0.5 rounded bg-black/60 text-white text-[10px] font-bold tabular-nums">
                      {toStgBanglaDigits(safeIdx + 1)} / {toStgBanglaDigits(modalImages.length)}
                    </span>
                  </>
                )}
              </div>

              {modalImages.length > 1 && (
                <div className="px-4 pt-3 flex items-center gap-2 overflow-x-auto">
                  {modalImages.map((imgUrl, idx) => (
                    <button
                      key={`${imgUrl}-${idx}`}
                      type="button"
                      onClick={() => setSelectedModalImageIdx(idx)}
                      className={`w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                        idx === safeIdx
                          ? 'border-[#c42100] ring-2 ring-[#c42100]/30'
                          : 'border-slate-200 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <StgProductImage
                        src={imgUrl}
                        alt={`${selectedProductModal.name} - ${idx + 1}`}
                        containerClassName="w-full h-full"
                        className="w-full h-full object-cover"
                        compactFallback
                      />
                    </button>
                  ))}
                </div>
              )}

              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span>{selectedProductModal.categoryName}</span>
                  <span>ওজন/পরিমাণ: {selectedProductModal.weightOrQuantity}</span>
                </div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  {selectedProductModal.name}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {selectedProductModal.description}
                </p>

                <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 space-y-1.5 text-xs sm:text-sm">
                  {projectId === 'stg_wholesale' ? (
                    <>
                      <div className="flex justify-between text-slate-700">
                        <span>খুচরা মূল্য:</span>
                        <span className="font-bold tabular-nums">
                          ৳{formatStgAmount(p.retailPriceBdt)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>দোকানদার মূল্য:</span>
                        <span className="font-bold tabular-nums">
                          ৳{formatStgAmount(p.shopkeeperPriceBdt)}
                        </span>
                      </div>
                      <div className="flex justify-between text-amber-800 font-bold">
                        <span>
                          {toStgBanglaDigits(p.wholesaleBonusRatePercent)}% কমিশন (অতিরিক্ত পণ্য — নগদ নয়):
                        </span>
                        <span className="tabular-nums">
                          +৳{formatStgAmount(p.wholesaleBonusProductValueBdt)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[#c42100] font-extrabold text-base pt-1 border-t border-orange-200">
                        <span>হোলসেল রেট (চেকআউট মূল্য):</span>
                        <span className="tabular-nums">
                          ৳{formatStgAmount(p.wholesaleRateBdt)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>মূল মূল্য (Main Price):</span>
                        <span className="font-bold tabular-nums">
                          ৳{formatStgAmount(p.mainPriceBdt)}
                        </span>
                      </div>
                      {hasModalDiscount && (
                        <div className="flex justify-between text-emerald-700 font-bold">
                          <span>সাশ্রয় ({toStgBanglaDigits(p.discountRatePercent)}%):</span>
                          <span className="tabular-nums">
                            −৳{formatStgAmount(p.discountAmountBdt)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-[#c42100] font-extrabold text-base pt-1 border-t border-orange-200">
                        <span>{hasModalDiscount ? 'ডিসকাউন্ট মূল্য:' : 'বিক্রয় মূল্য:'}</span>
                        <span className="tabular-nums">
                          ৳{formatStgAmount(p.finalPayablePriceBdt)}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {relatedProducts.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <div className="text-xs font-extrabold text-slate-800">
                      সম্পর্কিত অন্যান্য পণ্য
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {relatedProducts.map((rel) => {
                        const relPricing = calculateStgProductPricing(rel, projectId);
                        const relImgs = resolveStgProductImages(rel);
                        return (
                          <button
                            key={rel.productId}
                            type="button"
                            onClick={() => {
                              setSelectedProductModal(rel);
                              setSelectedModalImageIdx(0);
                            }}
                            className="flex items-center gap-2 p-2 rounded-xl border border-slate-200 hover:border-orange-300 bg-slate-50/70 text-left cursor-pointer transition-colors"
                          >
                            <StgProductImage
                              src={relImgs[0]}
                              fallbackSrcs={relImgs}
                              alt={rel.name}
                              containerClassName="w-10 h-10 rounded-lg border border-slate-200 bg-white shrink-0"
                              className="w-full h-full object-cover"
                              compactFallback
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-bold text-slate-900 truncate">
                                {rel.name}
                              </div>
                              <div className="text-[11px] font-extrabold text-[#c42100] tabular-nums">
                                ৳{formatStgAmount(relPricing.finalPayablePriceBdt)}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedProductModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    বন্ধ করুন
                  </button>
                  <button
                    type="button"
                    disabled={!isProjectEnabled || selectedProductModal.stockQuantity <= 0}
                    onClick={() => {
                      handleAddToCart(selectedProductModal, 1);
                      setSelectedProductModal(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-[#c42100] disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer"
                  >
                    কার্টে যুক্ত করুন
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ====================================================================
          MODAL 2B: RESELLER WHOLESALE 5% EXTRA-PRODUCT COMMISSION OVERVIEW
         ==================================================================== */}
      {isWholesaleCommissionModalOpen && projectId === 'stg_wholesale' && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
            <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-[#c42100] to-[#eb4d1a] text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold truncate">
                  আমার হোলসেল ৫% অতিরিক্ত পণ্য সুবিধা
                </h3>
                <p className="text-[11px] text-orange-100">
                  অর্ডার সম্পন্ন (Delivered) হলে হোলসেল রেটের ৫% মূল্যের অতিরিক্ত পণ্য প্রাপ্য
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsWholesaleCommissionModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs sm:text-sm">
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-semibold leading-relaxed">
                <strong>গুরুত্বপূর্ণ নিয়ম:</strong> এই ৫% কমিশন কোনো নগদ টাকা নয় এবং এটি আপনার মূল ওয়ালেট ব্যালেন্সে যোগ হবে না বা উত্তোলন করা যাবে না। প্রতিটি হোলসেল অর্ডার সম্পন্ন হলে কোম্পানি থেকে সমমূল্যের অতিরিক্ত পণ্য সরবরাহ করা হবে।
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-bold text-slate-500">মোট অর্জিত পণ্যমূল্য</div>
                  <div className="text-sm sm:text-base font-extrabold text-[#c42100] tabular-nums mt-0.5">
                    ৳{formatStgAmount(userWholesaleCommissionStats.earnedValueBdt)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[11px] font-bold text-emerald-700">সরবরাহ সম্পন্ন</div>
                  <div className="text-sm sm:text-base font-extrabold text-emerald-900 tabular-nums mt-0.5">
                    ৳{formatStgAmount(userWholesaleCommissionStats.fulfilledValueBdt)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                  <div className="text-[11px] font-bold text-blue-700">সরবরাহ বাকি</div>
                  <div className="text-sm sm:text-base font-extrabold text-blue-900 tabular-nums mt-0.5">
                    ৳{formatStgAmount(userWholesaleCommissionStats.readyToFulfillValueBdt)}
                  </div>
                </div>
              </div>

              {mergedUserWholesaleCommissions.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-slate-600 font-bold">
                  আপনার এখনো কোনো STG Wholesale অর্ডার নেই।
                </div>
              ) : (
                <div className="space-y-2.5">
                  {mergedUserWholesaleCommissions.map((rec) => {
                    const isPending = rec.commissionStatus === 'pending';
                    const isFulfilled =
                      rec.fulfilmentStatus === 'fulfilled' || rec.commissionStatus === 'fulfilled';
                    return (
                      <div
                        key={rec.commissionId}
                        className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-extrabold text-slate-900 text-xs">
                            {rec.orderId}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold border ${
                              isPending
                                ? 'bg-slate-100 text-slate-700 border-slate-200'
                                : isFulfilled
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-amber-50 text-amber-900 border-amber-200'
                            }`}
                          >
                            {isPending
                              ? 'অর্ডার সম্পন্ন হলে হিসাব হবে'
                              : isFulfilled
                                ? 'সরবরাহ সম্পন্ন'
                                : 'প্রাপ্য (সরবরাহের অপেক্ষায়)'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          অর্ডারের তারিখ: {formatStgOrderDateScreenshotStyle(rec.orderDate)}
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-xs">
                          <span className="text-slate-600">
                            হোলসেল সাবটোটাল:{' '}
                            <strong className="text-slate-900 tabular-nums">
                              ৳{formatStgAmount(rec.wholesaleSubtotalBdt)}
                            </strong>
                          </span>
                          <span className="font-extrabold text-[#c42100] tabular-nums">
                            {isPending
                              ? 'প্রত্যাশিত: ৳' +
                                formatStgAmount(Math.round(rec.wholesaleSubtotalBdt * 0.05 * 100) / 100)
                              : '+৳' + formatStgAmount(rec.extraProductValueBdt) + ' পণ্য'}
                          </span>
                        </div>
                        {rec.adminNote && (
                          <p className="text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200">
                            অ্যাডমিন নোট: {rec.adminNote}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setIsWholesaleCommissionModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 3: CONFIRMED ORDER INVOICE
         ==================================================================== */}
      {confirmedOrderModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="text-center space-y-1">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900">
                অর্ডার সফলভাবে গ্রহণ করা হয়েছে!
              </h3>
              <p className="text-xs text-slate-500">
                প্রজেক্ট: <span className="font-bold text-slate-800">{confirmedOrderModal.projectNameBn}</span> • Order ID: <span className="font-mono font-bold text-[#c42100]">{confirmedOrderModal.orderId}</span>
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">গ্রাহক:</span>
                <span className="font-bold text-slate-900">{confirmedOrderModal.customerName} ({confirmedOrderModal.customerPhone})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">মোট পণ্য সংখ্যা:</span>
                <span className="font-bold text-slate-900">{confirmedOrderModal.totalQuantity}টি</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Main Price মোট:</span>
                <span className="font-bold text-slate-900">৳{formatStgAmount(confirmedOrderModal.totalMainPriceBdt)}</span>
              </div>
              {confirmedOrderModal.projectId === 'stg_wholesale' ? (
                <>
                  <div className="flex justify-between text-amber-800 font-bold">
                    <span>৫% অতিরিক্ত পণ্যের মূল্য:</span>
                    <span>+৳{formatStgAmount(confirmedOrderModal.wholesaleBonusProductValueBdt)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-extrabold">
                    <span>মোট প্রাপ্য পণ্যমূল্য:</span>
                    <span>৳{formatStgAmount(confirmedOrderModal.totalReceivableProductValueBdt)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>ডিসকাউন্ট ({confirmedOrderModal.discountRatePercent}%):</span>
                  <span>−৳{formatStgAmount(confirmedOrderModal.discountAmountBdt)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">ডেলিভারি চার্জ:</span>
                <span className="font-bold text-slate-900">
                  ৳{formatStgAmount(Number(confirmedOrderModal.deliveryChargeBdt || 0))}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">পেমেন্ট অপশন ও মাধ্যম:</span>
                <span className="font-bold text-slate-900">
                  {confirmedOrderModal.paymentOption === 'advance_10' ? '১০% অ্যাডভান্স' : 'ফুল পেমেন্ট'} •{' '}
                  {confirmedOrderModal.paymentMethodLabelBn || 'অ্যাকাউন্ট ব্যালেন্স'}
                </span>
              </div>
              <div className="flex justify-between text-emerald-700 font-bold">
                <span>এখন পরিশোধিত:</span>
                <span>
                  ৳
                  {formatStgAmount(
                    Number(
                      confirmedOrderModal.advancePaidBdt ??
                        confirmedOrderModal.finalPayableAmountBdt +
                          Number(confirmedOrderModal.deliveryChargeBdt || 0)
                    )
                  )}
                </span>
              </div>
              {Number(confirmedOrderModal.remainingCollectionBdt || 0) > 0 && (
                <div className="flex justify-between text-amber-800 font-bold">
                  <span>কুরিয়ারে বকেয়া:</span>
                  <span>
                    ৳{formatStgAmount(Number(confirmedOrderModal.remainingCollectionBdt || 0))}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm font-extrabold text-[#c42100] pt-1 border-t border-slate-200">
                <span>সর্বমোট অর্ডার মূল্য (ডেলিভারি সহ):</span>
                <span>
                  ৳
                  {formatStgAmount(
                    confirmedOrderModal.finalPayableAmountBdt +
                      Number(confirmedOrderModal.deliveryChargeBdt || 0)
                  )}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmedOrderModal(null);
                  setIsOrdersDrawerOpen(true);
                }}
                className="w-full py-2.5 rounded-xl bg-[#eb4d1a] hover:bg-[#d84315] text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                অর্ডার হিস্ট্রি দেখুন
              </button>
              <button
                type="button"
                onClick={() => setConfirmedOrderModal(null)}
                className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                ঠিক আছে
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BannerSlide,
  CommunitySupportSettings,
  FranchisingItem,
  FreelancingItem,
  FreelancingOrderRecord,
  KnownRoutePath,
  NoticeItem,
  NotificationItem,
  OrderRecord,
  PendingOrderIntent,
  ProductCategory,
  ProductItem,
  SiteContentRecord,
  StoreSettingsConfig,
  UserDeliveryProfile,
  UserNotificationRecord,
  AuthSessionState,
} from './types/commerce';
import {
  DEFAULT_DELIVERY_ESTIMATE_CONFIG,
  DEFAULT_SITE_CONTENT,
  DEFAULT_STORE_SETTINGS,
  DEMO_HERO_BANNERS,
  DEMO_SCROLLING_NOTICES,
} from './services/demoCatalogData';
import {
  ensureUserProfileDocument,
  getUserDeliveryProfile,
  refreshCurrentUserState,
  signInWithGooglePopup,
  signOutUser,
  subscribeToAuthChanges,
  subscribeToStoreSettings,
  subscribeToUserOrders,
  testFirestoreConnection,
} from './services/firebaseClient';
import {
  BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
  isAuthorizedAdminEmail,
  markAllUserNotificationsAsRead,
  markUserNotificationAsRead,
  subscribeToActiveBanners,
  subscribeToPublishedNotices,
  subscribeToPublishedProducts,
  subscribeToSiteContent,
  subscribeToUserNotifications,
  verifyAndSettleZiniPayPaymentAtomically,
} from './services/adminService';
import {
  UserFavoriteRecord,
  subscribeToUserFavoriteRecords,
  toggleProductFavorite,
} from './services/favoritesService';
import {
  subscribeToMyFreelancingOrders,
  subscribeToPublishedFreelancingItems,
} from './services/freelancingService';
import { subscribeToPublishedFranchisingItems } from './services/franchisingService';
import {
  STG_PENDING_GATEWAY_CHECKOUT_STORAGE_KEY,
  completeStgOrderGatewayCheckout,
} from './services/stgService';
import { validateAndSyncSslCommerzOrderPayment } from './services/orderSystemService';
import { useAppRouter } from './services/router';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { Header } from './components/layout/Header';
import { Footer } from './components/layout/Footer';
import { BottomNav } from './components/layout/BottomNav';
import { HamburgerDrawer } from './components/layout/HamburgerDrawer';
import {
  DEFAULT_COMMUNITY_SUPPORT_SETTINGS,
  subscribeToCommunitySupportSettings,
} from './services/communitySupportService';
import { HeroBannerCarousel } from './components/home/HeroBannerCarousel';
import { HomepageCommunitySupportSection } from './components/home/HomepageCommunitySupportSection';
import { ScrollingNoticeBar } from './components/home/ScrollingNoticeBar';
import { HomepageShortcutsGrid } from './components/home/HomepageShortcutsGrid';
import { ProjectComingSoonView } from './components/common/ProjectComingSoonView';
import {
  buildDefaultPlatformProjectAvailabilityState,
  getPlatformManagedProjectByRoute,
  isPlatformProjectEnabled,
  type PlatformProjectAvailabilityState,
} from './shared/platformProjects';
import { subscribeToPlatformProjectAvailability } from './services/projectAvailabilityService';
import { ProductGrid } from './components/products/ProductGrid';
import {
  OrderPlacementModal,
  ProductDetailsModal,
} from './components/products/ProductModals';
import { ImageDownloadModal } from './components/products/ImageDownloadModal';
import { EmailVerificationBanner } from './components/views/AuthAndProfileViews';
import {
  AboutUsPage,
  NotFoundPage,
  PoliciesPage,
  PostsFeedPage,
  SupportPreliminaryPage,
} from './components/views/PhasePlaceholderView';
import { UnderDevelopmentServiceView } from './components/views/UnderDevelopmentServiceView';
import { ToastContainer, type ToastMessage } from './components/common/Toast';
import { RouteErrorBoundary } from './components/common/RouteErrorBoundary';
import { STG_RETURN_PATH_STORAGE_KEY } from './components/stg/StgThreeStepCheckout';
import { clearPrivateMicroJobCache } from './services/microJobService';

// Lazy-loaded primary views with automatic retry protection
const AdminPanelView = lazyWithRetry(
  () =>
    import('./components/views/AdminPanelView').then((m) => ({
      default: m.AdminPanelView,
    })),
  'AdminPanelView'
);

const ResellerDashboardView = lazyWithRetry(
  () =>
    import('./components/views/ResellerDashboardView').then((m) => ({
      default: m.ResellerDashboardView,
    })),
  'ResellerDashboardView'
);

const CartView = lazyWithRetry(
  () =>
    import('./components/views/CartView').then((m) => ({
      default: m.CartView,
    })),
  'CartView'
);

const FavoritesView = lazyWithRetry(
  () =>
    import('./components/views/FavoritesView').then((m) => ({
      default: m.FavoritesView,
    })),
  'FavoritesView'
);

const AuthView = lazyWithRetry(
  () =>
    import('./components/views/AuthAndProfileViews').then((m) => ({
      default: m.AuthView,
    })),
  'AuthView'
);

const UserProfilePage = lazyWithRetry(
  () =>
    import('./components/views/AuthAndProfileViews').then((m) => ({
      default: m.UserProfilePage,
    })),
  'UserProfilePage'
);

const ActiveOrdersPage = lazyWithRetry(
  () =>
    import('./components/views/OrderManagementViews').then((m) => ({
      default: m.ActiveOrdersPage,
    })),
  'ActiveOrdersPage'
);

const OrderHistoryPage = lazyWithRetry(
  () =>
    import('./components/views/OrderManagementViews').then((m) => ({
      default: m.OrderHistoryPage,
    })),
  'OrderHistoryPage'
);

const AiAgentSubscriptionView = lazyWithRetry(
  () =>
    import('./components/views/AiAgentSubscriptionView').then((m) => ({
      default: m.AiAgentSubscriptionView,
    })),
  'AiAgentSubscriptionView'
);

const NewProductsView = lazyWithRetry(
  () =>
    import('./components/views/NewProductsView').then((m) => ({
      default: m.NewProductsView,
    })),
  'NewProductsView'
);

const BoostingProductsView = lazyWithRetry(
  () =>
    import('./components/views/BoostingProductsView').then((m) => ({
      default: m.BoostingProductsView,
    })),
  'BoostingProductsView'
);

const SearchProductsView = lazyWithRetry(
  () =>
    import('./components/views/SearchProductsView').then((m) => ({
      default: m.SearchProductsView,
    })),
  'SearchProductsView'
);

const TopSellingView = lazyWithRetry(
  () =>
    import('./components/views/TopSellingView').then((m) => ({
      default: m.TopSellingView,
    })),
  'TopSellingView'
);

const CustomizableProductsView = lazyWithRetry(
  () =>
    import('./components/views/CustomizableProductsView').then((m) => ({
      default: m.CustomizableProductsView,
    })),
  'CustomizableProductsView'
);

const SalesGuideView = lazyWithRetry(
  () =>
    import('./components/views/SalesGuideView').then((m) => ({
      default: m.SalesGuideView,
    })),
  'SalesGuideView'
);

const LearningVideosView = lazyWithRetry(
  () =>
    import('./components/views/LearningVideosView').then((m) => ({
      default: m.LearningVideosView,
    })),
  'LearningVideosView'
);

const FreelancingView = lazyWithRetry(
  () =>
    import('./components/views/FreelancingView').then((m) => ({
      default: m.FreelancingView,
    })),
  'FreelancingView'
);

const FranchisingView = lazyWithRetry(
  () =>
    import('./components/views/FranchisingView').then((m) => ({
      default: m.FranchisingView,
    })),
  'FranchisingView'
);

const MobileRechargeView = lazyWithRetry(
  () =>
    import('./components/views/MobileRechargeView').then((m) => ({
      default: m.MobileRechargeView,
    })),
  'MobileRechargeView'
);

const StgPackageStorefrontView = lazyWithRetry(
  () =>
    import('./components/views/StgPackageStorefrontView').then((m) => ({
      default: m.StgPackageStorefrontView,
    })),
  'StgPackageStorefrontView'
);

const EcommerceWebsiteServiceView = lazyWithRetry(
  () =>
    import('./components/website/EcommerceWebsiteServiceView').then((m) => ({
      default: m.EcommerceWebsiteServiceView,
    })),
  'EcommerceWebsiteServiceView'
);

const DriveOfferView = lazyWithRetry(
  () =>
    import('./components/views/DriveOfferView').then((m) => ({
      default: m.DriveOfferView,
    })),
  'DriveOfferView'
);

const JobPostView = lazyWithRetry(
  () =>
    import('./components/views/JobPostView').then((m) => ({
      default: m.JobPostView,
    })),
  'JobPostView'
);

const MicroJobView = lazyWithRetry(
  () =>
    import('./components/views/MicroJobView').then((m) => ({
      default: m.MicroJobView,
    })),
  'MicroJobView'
);

const StockOutView = lazyWithRetry(
  () =>
    import('./components/views/StockOutView').then((m) => ({
      default: m.StockOutView,
    })),
  'StockOutView'
);

const ReviewsView = lazyWithRetry(
  () =>
    import('./components/views/ReviewsView').then((m) => ({
      default: m.ReviewsView,
    })),
  'ReviewsView'
);

const MyNetworkView = lazyWithRetry(
  () =>
    import('./components/views/MyNetworkView').then((m) => ({
      default: m.MyNetworkView,
    })),
  'MyNetworkView'
);

function RouteLoadingFallback() {
  return (
    <div className="max-w-7xl mx-auto px-4 py-12 flex items-center justify-center">
      <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-slate-600 bg-white px-4 py-2.5 rounded-xl border border-slate-200 shadow-2xs">
        <span className="w-4 h-4 rounded-full border-2 border-[#064E3B] border-t-transparent animate-spin" />
        <span>লোড হচ্ছে...</span>
      </div>
    </div>
  );
}

export default function App() {
  const { currentPath, knownRoute, navigate } = useAppRouter();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Storefront Catalog, Banners, Notices, Settings & Site Content State
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [productsLoading, setProductsLoading] = useState<boolean>(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [banners, setBanners] = useState<BannerSlide[]>(DEMO_HERO_BANNERS);
  const [notices, setNotices] = useState<NoticeItem[]>(DEMO_SCROLLING_NOTICES);
  const [storeSettings, setStoreSettings] = useState<StoreSettingsConfig>(
    DEFAULT_STORE_SETTINGS
  );
  const [siteContent, setSiteContent] = useState<SiteContentRecord>(
    DEFAULT_SITE_CONTENT
  );
  const [communitySupportSettings, setCommunitySupportSettings] =
    useState<CommunitySupportSettings>(DEFAULT_COMMUNITY_SUPPORT_SETTINGS);

  // Authentication & User Profile State
  const [authSession, setAuthSession] = useState<AuthSessionState>({
    isAuthenticated: false,
    isAuthReady: false,
    isTemporaryDemoState: false,
    uid: null,
    displayName: null,
    phoneOrEmail: null,
    email: null,
    mobileNumber: null,
    photoURL: null,
    emailVerified: false,
    role: 'guest',
    accountRole: 'user',
    accountType: 'reseller',
    accountStatus: 'active',
    registrationMethod: null,
  });
  const [userProfile, setUserProfile] = useState<UserDeliveryProfile | null>(null);
  const [projectAvailability, setProjectAvailability] =
    useState<PlatformProjectAvailabilityState>(() =>
      buildDefaultPlatformProjectAvailabilityState()
    );

  // User Orders, Notifications & Favorites State
  const [userOrders, setUserOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState<boolean>(false);
  const [rawUserNotifications, setRawUserNotifications] = useState<
    UserNotificationRecord[]
  >([]);
  const [favoriteRecords, setFavoriteRecords] = useState<UserFavoriteRecord[]>([]);

  // Freelancing & Franchising State (for Favorites & Unified Orders)
  const [freelancingItems, setFreelancingItems] = useState<FreelancingItem[]>([]);
  const [freelancingOrders, setFreelancingOrders] = useState<
    FreelancingOrderRecord[]
  >([]);
  const [freelancingOrdersLoading, setFreelancingOrdersLoading] =
    useState<boolean>(false);
  const [franchisingItems, setFranchisingItems] = useState<FranchisingItem[]>([]);
  const [initialFreelancingItemId, setInitialFreelancingItemId] = useState<
    string | null
  >(null);
  const [initialFreelancingCheckoutId, setInitialFreelancingCheckoutId] =
    useState<string | null>(null);
  const [initialFranchisingItemId, setInitialFranchisingItemId] = useState<
    string | null
  >(null);

  // Product & Order Modals State
  const [selectedProductDetails, setSelectedProductDetails] =
    useState<ProductItem | null>(null);
  const [activeOrderIntent, setActiveOrderIntent] =
    useState<PendingOrderIntent | null>(null);
  const [pendingOrderAfterAuth, setPendingOrderAfterAuth] =
    useState<PendingOrderIntent | null>(null);
  const [intendedRouteAfterAuth, setIntendedRouteAfterAuth] =
    useState<KnownRoutePath | null>(null);
  const [imageDownloadProduct, setImageDownloadProduct] =
    useState<ProductItem | null>(null);

  // Toast Notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const handledCallbackRef = useRef<string | null>(null);

  const showToast = useCallback(
    (type: 'success' | 'error' | 'info', text: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, type, text }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const favoriteProductIds = useMemo(
    () => favoriteRecords.map((r) => r.productId),
    [favoriteRecords]
  );

  // 1. Subscribe to Storefront Catalog, Banners, Notices, Settings & Site Content
  useEffect(() => {
    void testFirestoreConnection();

    const unsubProducts = subscribeToPublishedProducts(
      (liveProducts) => {
        setProducts(liveProducts);
        setProductsLoading(false);
        setProductsError(null);
      },
      (err) => {
        setProductsLoading(false);
        setProductsError(err.message || 'প্রোডাক্ট লোড করতে সমস্যা হয়েছে।');
      }
    );

    const unsubBanners = subscribeToActiveBanners((liveBanners) => {
      if (liveBanners && liveBanners.length > 0) {
        setBanners(liveBanners);
      }
    });

    const unsubNotices = subscribeToPublishedNotices((liveNotices) => {
      if (liveNotices && liveNotices.length > 0) {
        setNotices(liveNotices);
      } else {
        setNotices(DEMO_SCROLLING_NOTICES);
      }
    });

    const unsubSettings = subscribeToStoreSettings((liveSettings) => {
      setStoreSettings(liveSettings);
    });

    const unsubSiteContent = subscribeToSiteContent((liveContent) => {
      setSiteContent(liveContent);
    });

    const unsubCommunitySupport = subscribeToCommunitySupportSettings(
      (liveCommunitySupport) => {
        setCommunitySupportSettings(liveCommunitySupport);
      }
    );

    const unsubProjectAvailability = subscribeToPlatformProjectAvailability(
      (liveAvailability) => {
        setProjectAvailability(liveAvailability);
      }
    );

    return () => {
      unsubProducts();
      unsubBanners();
      unsubNotices();
      unsubSettings();
      unsubSiteContent();
      unsubCommunitySupport();
      unsubProjectAvailability();
    };
  }, []);

  // 1b. Route-based Lazy Loading for Freelancing & Franchising items (0 reads on Homepage / Product Catalog)
  const needsFreelancingCatalogRoute =
    knownRoute === '/favorites' ||
    knownRoute === '/active-orders' ||
    knownRoute === '/order-history';

  useEffect(() => {
    if (!needsFreelancingCatalogRoute) {
      return;
    }
    const unsubFreelancing = subscribeToPublishedFreelancingItems((items) => {
      setFreelancingItems(items);
    });
    return () => {
      unsubFreelancing();
    };
  }, [needsFreelancingCatalogRoute]);

  const needsFranchisingCatalogRoute = knownRoute === '/favorites';

  useEffect(() => {
    if (!needsFranchisingCatalogRoute) {
      return;
    }
    const unsubFranchising = subscribeToPublishedFranchisingItems((items) => {
      setFranchisingItems(items);
    });
    return () => {
      unsubFranchising();
    };
  }, [needsFranchisingCatalogRoute]);

  // 2. Subscribe to Firebase Authentication State
  useEffect(() => {
    const unsubscribeAuth = subscribeToAuthChanges(async (firebaseUser) => {
      if (firebaseUser) {
        const emailLower = (firebaseUser.email || '').trim().toLowerCase();
        const isSuperAdmin =
          firebaseUser.emailVerified &&
          (emailLower === BOOTSTRAPPED_OWNER_ADMIN_EMAIL ||
            isAuthorizedAdminEmail(emailLower));
        const providerIds = firebaseUser.providerData.map((p) => p.providerId);
        const regMethod = providerIds.includes('google.com')
          ? 'google'
          : 'email_password';

        setAuthSession({
          isAuthenticated: true,
          isAuthReady: true,
          isTemporaryDemoState: false,
          uid: firebaseUser.uid,
          displayName: firebaseUser.displayName || 'Reseller',
          phoneOrEmail: firebaseUser.email || firebaseUser.phoneNumber || '',
          email: firebaseUser.email || null,
          mobileNumber: firebaseUser.phoneNumber || null,
          photoURL: firebaseUser.photoURL || null,
          emailVerified: firebaseUser.emailVerified,
          role: isSuperAdmin ? 'admin' : 'reseller',
          accountRole: isSuperAdmin ? 'admin' : 'user',
          accountType: 'reseller',
          accountStatus: 'active',
          registrationMethod: regMethod,
          isTrustedAdmin: isSuperAdmin,
        });

        try {
          const syncedProfile = await ensureUserProfileDocument(firebaseUser);
          if (syncedProfile) {
            setUserProfile(syncedProfile);
            if (
              syncedProfile.role === 'admin' ||
              syncedProfile.accountStatus === 'suspended' ||
              syncedProfile.accountStatus === 'blocked'
            ) {
              setAuthSession((prev) => ({
                ...prev,
                displayName: syncedProfile.name || prev.displayName,
                mobileNumber: syncedProfile.mobileNumber || prev.mobileNumber,
                role:
                  isSuperAdmin || syncedProfile.role === 'admin'
                    ? 'admin'
                    : 'reseller',
                accountRole:
                  isSuperAdmin || syncedProfile.role === 'admin'
                    ? 'admin'
                    : 'user',
                accountStatus: syncedProfile.accountStatus || 'active',
              }));
            }
          } else {
            const loadedProfile = await getUserDeliveryProfile(firebaseUser.uid);
            if (loadedProfile) setUserProfile(loadedProfile);
          }
        } catch {
          // Non-blocking profile sync fallback
        }
      } else {
        setAuthSession({
          isAuthenticated: false,
          isAuthReady: true,
          isTemporaryDemoState: false,
          uid: null,
          displayName: null,
          phoneOrEmail: null,
          email: null,
          mobileNumber: null,
          photoURL: null,
          emailVerified: false,
          role: 'guest',
          accountRole: 'user',
          accountType: 'reseller',
          accountStatus: 'active',
          registrationMethod: null,
          isTrustedAdmin: false,
        });
        setUserProfile(null);
        setUserOrders([]);
        setRawUserNotifications([]);
        setFavoriteRecords([]);
        setFreelancingOrders([]);
      }
    });

    return () => unsubscribeAuth();
  }, []);

  // 3. Subscribe to Authenticated User's Orders, Notifications & Favorites
  useEffect(() => {
    if (
      !authSession.isAuthReady ||
      !authSession.isAuthenticated ||
      authSession.isTemporaryDemoState ||
      !authSession.uid
    ) {
      setUserOrders([]);
      setOrdersLoading(false);
      setRawUserNotifications([]);
      setFavoriteRecords([]);
      setFreelancingOrders([]);
      setFreelancingOrdersLoading(false);
      return;
    }

    const uid = authSession.uid;
    setOrdersLoading(true);

    const unsubOrders = subscribeToUserOrders(
      uid,
      (orders) => {
        setUserOrders(orders);
        setOrdersLoading(false);
      },
      () => {
        setOrdersLoading(false);
      }
    );

    const unsubNotifs = subscribeToUserNotifications(uid, (items) => {
      setRawUserNotifications(items);
    });

    const unsubFavs = subscribeToUserFavoriteRecords(uid, (records) => {
      setFavoriteRecords(records);
    });

    return () => {
      unsubOrders();
      unsubNotifs();
      unsubFavs();
    };
  }, [
    authSession.isAuthReady,
    authSession.isAuthenticated,
    authSession.isTemporaryDemoState,
    authSession.uid,
  ]);

  // 3b. Route-based Lazy Loading for Authenticated User's Freelancing Orders (0 reads on Homepage / Product Catalog)
  const needsFreelancingOrdersRoute =
    knownRoute === '/active-orders' || knownRoute === '/order-history';

  useEffect(() => {
    if (
      !needsFreelancingOrdersRoute ||
      !authSession.isAuthReady ||
      !authSession.isAuthenticated ||
      authSession.isTemporaryDemoState ||
      !authSession.uid
    ) {
      setFreelancingOrdersLoading(false);
      if (!authSession.isAuthenticated) {
        setFreelancingOrders([]);
      }
      return;
    }

    setFreelancingOrdersLoading(true);
    const unsubFreelancingOrders = subscribeToMyFreelancingOrders(
      authSession.uid,
      (fOrders) => {
        setFreelancingOrders(fOrders);
        setFreelancingOrdersLoading(false);
      },
      () => {
        setFreelancingOrdersLoading(false);
      }
    );

    return () => {
      unsubFreelancingOrders();
    };
  }, [
    needsFreelancingOrdersRoute,
    authSession.isAuthReady,
    authSession.isAuthenticated,
    authSession.isTemporaryDemoState,
    authSession.uid,
  ]);

  // 4. Handle Payment Gateway Return Callbacks (SSLCOMMERZ & ZiniPay)
  useEffect(() => {
    if (typeof window === 'undefined' || !authSession.isAuthReady) return;
    const search = window.location.search;
    if (!search) return;

    const params = new URLSearchParams(search);
    const sslCallback = params.get('ssl_callback');
    const ziniCallback = params.get('zinipay_callback');
    const invoiceId = params.get('invoice_id') || params.get('invoiceId') || '';
    const orderId = params.get('orderId') || '';
    const tranId = params.get('tranId') || '';
    const valId = params.get('valId') || '';

    if (!sslCallback && !ziniCallback) return;
    const callbackSig = `${sslCallback || ''}:${ziniCallback || ''}:${invoiceId}:${orderId}:${valId}`;
    if (handledCallbackRef.current === callbackSig) return;
    handledCallbackRef.current = callbackSig;

    const clearQueryParams = () => {
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    };

    if (sslCallback) {
      clearQueryParams();
      if (sslCallback === 'validated' && orderId && valId) {
        validateAndSyncSslCommerzOrderPayment({
          orderId,
          tranId,
          valId,
        })
          .then((res) => {
            if (res.verified) {
              showToast('success', res.messageBn || 'SSLCOMMERZ পেমেন্ট যাচাই সফল হয়েছে।');
              navigate('/active-orders');
            } else {
              showToast('error', res.messageBn || 'SSLCOMMERZ পেমেন্ট যাচাই ব্যর্থ হয়েছে।');
            }
          })
          .catch(() => {
            showToast('error', 'SSLCOMMERZ পেমেন্ট যাচাই সম্পন্ন করা যায়নি।');
          });
      } else if (sslCallback === 'cancelled') {
        showToast('info', 'পেমেন্ট বাতিল করা হয়েছে।');
      } else {
        showToast('error', 'অনলাইন পেমেন্ট সম্পন্ন হয়নি।');
      }
      return;
    }

    if (ziniCallback) {
      const flowParam = (params.get('flow') || '').trim().toLowerCase();
      let isMicroJobCallback =
        flowParam === 'micro_job' ||
        window.location.pathname === '/services/job-post' ||
        invoiceId.startsWith('ZINI-MJ-');
      if (!isMicroJobCallback && invoiceId) {
        try {
          const pendingMjRaw = window.sessionStorage.getItem(
            'alfatiha_micro_job_pending_payment_draft_v1'
          );
          if (pendingMjRaw) {
            const parsedMj = JSON.parse(pendingMjRaw) as { invoiceId?: string };
            if (parsedMj?.invoiceId === invoiceId) {
              isMicroJobCallback = true;
            }
          }
        } catch {
          // Ignore storage read errors
        }
      }

      if (isMicroJobCallback) {
        // Leave query parameters intact for JobPostView to handle verification/recovery/cancel/failure
        if (window.location.pathname !== '/services/job-post') {
          const preservedSearch = window.location.search;
          navigate('/services/job-post');
          if (preservedSearch) {
            window.history.replaceState({}, '', `/services/job-post${preservedSearch}`);
          }
        }
        return;
      }

      clearQueryParams();
      if (ziniCallback === 'cancel' || ziniCallback === 'cancelled') {
        showToast('info', 'ZiniPay পেমেন্ট বাতিল করা হয়েছে।');
        return;
      }
      if (ziniCallback === 'failed') {
        showToast('error', 'ZiniPay পেমেন্ট সম্পন্ন হয়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
        return;
      }
      if (ziniCallback === 'success' && invoiceId) {
        if (!authSession.isAuthenticated) {
          showToast('info', 'পেমেন্ট যাচাই করতে অনুগ্রহ করে লগইন করুন।');
          return;
        }

        // Check if this is an STG gateway checkout invoice
        let isStgInvoice = invoiceId.startsWith('ZINI-STG-');
        let stgReturnRoute: KnownRoutePath = '/services/stg-regular';
        try {
          const pendingStgRaw = window.sessionStorage.getItem(
            STG_PENDING_GATEWAY_CHECKOUT_STORAGE_KEY
          );
          const savedReturnPath = window.sessionStorage.getItem(
            STG_RETURN_PATH_STORAGE_KEY
          ) as KnownRoutePath | null;
          if (savedReturnPath) {
            stgReturnRoute = savedReturnPath;
          }
          if (pendingStgRaw) {
            const parsed = JSON.parse(pendingStgRaw) as { invoiceId?: string };
            if (parsed?.invoiceId === invoiceId) {
              isStgInvoice = true;
            }
          }
        } catch {
          // Ignore storage read errors
        }

        if (isStgInvoice) {
          completeStgOrderGatewayCheckout(invoiceId)
            .then((res) => {
              if (res.ok) {
                showToast('success', res.messageBn);
                navigate(stgReturnRoute);
              } else {
                showToast('error', res.messageBn);
              }
            })
            .catch(() => {
              showToast('error', 'STG পেমেন্ট যাচাই করতে সমস্যা হয়েছে।');
            });
          return;
        }

        verifyAndSettleZiniPayPaymentAtomically(invoiceId)
          .then((res) => {
            if (res.ok) {
              showToast('success', res.messageBn);
              if (
                res.purpose === 'wallet_deposit' ||
                res.purpose === 'outstanding_repayment'
              ) {
                navigate('/reseller-dashboard');
              } else {
                navigate('/active-orders');
              }
            } else {
              showToast('error', res.messageBn);
            }
          })
          .catch(() => {
            showToast('error', 'ZiniPay পেমেন্ট যাচাই করতে সমস্যা হয়েছে।');
          });
      }
    }
  }, [
    authSession.isAuthReady,
    authSession.isAuthenticated,
    navigate,
    showToast,
  ]);

  // Combine user notifications and notification-panel notices for Header bell
  const headerNotifications: NotificationItem[] = useMemo(() => {
    const mappedUserNotifs: NotificationItem[] = rawUserNotifications.map((n) => ({
      id: n.notificationId,
      title: n.title,
      message: n.message,
      timestamp: n.createdAt
        ? new Date(n.createdAt).toLocaleDateString('bn-BD', {
            month: 'short',
            day: 'numeric',
          })
        : 'সম্প্রতি',
      read: n.read,
      isDemoNotification: false,
      category: n.category,
      targetRoute: n.targetRoute,
      referenceId: n.referenceId,
      eventType: n.eventType,
      isFirestoreNotification: true,
    }));

    const noticeNotifs: NotificationItem[] = notices
      .filter(
        (n) =>
          n.active &&
          (n.placement === 'notification_panel' || n.placement === 'both')
      )
      .map((n) => ({
        id: `notice-${n.id}`,
        title: n.title || 'ঘোষণা',
        message: n.text,
        timestamp: 'ঘোষণা',
        read: true,
        isDemoNotification: false,
        category: n.category || 'system',
        targetRoute:
          n.actionLink && n.actionLink.startsWith('/')
            ? (n.actionLink as KnownRoutePath)
            : undefined,
      }));

    return [...mappedUserNotifs, ...noticeNotifs];
  }, [rawUserNotifications, notices]);

  const handleMarkNotificationRead = useCallback(
    async (id: string) => {
      setRawUserNotifications((prev) =>
        prev.map((n) => (n.notificationId === id ? { ...n, read: true } : n))
      );
      await markUserNotificationAsRead(id);
    },
    []
  );

  const handleMarkAllNotificationsRead = useCallback(async () => {
    setRawUserNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await markAllUserNotificationsAsRead(rawUserNotifications);
  }, [rawUserNotifications]);

  // Toggle Favorites for Products, Freelancing & Franchising
  const handleToggleProductFavorite = useCallback(
    async (product: ProductItem) => {
      if (!authSession.isAuthenticated || !authSession.uid) {
        showToast('info', 'ফেভারিট লিস্টে যুক্ত করতে অনুগ্রহ করে লগইন করুন।');
        setIntendedRouteAfterAuth(
          (knownRoute || '/') as KnownRoutePath
        );
        navigate('/login');
        return;
      }

      const isCurrentlyFav = favoriteProductIds.includes(product.id);
      try {
        const added = await toggleProductFavorite(
          authSession.uid,
          product.id,
          isCurrentlyFav,
          {
            itemType: 'product',
            itemName: product.name,
            imageUrl: product.mainImage || product.imageUrl,
            priceBdt: product.resellerBasePriceBdt,
            categoryName: product.category,
          }
        );
        showToast(
          'info',
          added
            ? `"${product.name}" ফেভারিট লিস্টে যুক্ত হয়েছে।`
            : `"${product.name}" ফেভারিট লিস্ট থেকে সরানো হয়েছে।`
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error
            ? err.message
            : 'ফেভারিট আপডেট করতে সমস্যা হয়েছে।'
        );
      }
    },
    [
      authSession.isAuthenticated,
      authSession.uid,
      favoriteProductIds,
      knownRoute,
      navigate,
      showToast,
    ]
  );

  const handleToggleFavoriteById = useCallback(
    (productId: string) => {
      const found = products.find((p) => p.id === productId);
      if (found) {
        void handleToggleProductFavorite(found);
      }
    },
    [products, handleToggleProductFavorite]
  );

  const handleToggleFreelancingFavorite = useCallback(
    async (item: FreelancingItem) => {
      if (!authSession.isAuthenticated || !authSession.uid) {
        showToast('info', 'ফেভারিট লিস্টে যুক্ত করতে অনুগ্রহ করে লগইন করুন।');
        setIntendedRouteAfterAuth('/services/freelancing');
        navigate('/login');
        return;
      }
      const isCurrentlyFav = favoriteProductIds.includes(item.itemId);
      try {
        const added = await toggleProductFavorite(
          authSession.uid,
          item.itemId,
          isCurrentlyFav,
          {
            itemType: 'freelancing',
            itemName: item.name,
            imageUrl: item.imageUrl,
            priceBdt: item.resellerPriceBdt,
            categoryName: item.categoryName,
          }
        );
        showToast(
          'info',
          added
            ? `"${item.name}" ফেভারিট লিস্টে যুক্ত হয়েছে।`
            : `"${item.name}" ফেভারিট লিস্ট থেকে সরানো হয়েছে।`
        );
      } catch {
        showToast('error', 'ফেভারিট আপডেট করতে সমস্যা হয়েছে।');
      }
    },
    [
      authSession.isAuthenticated,
      authSession.uid,
      favoriteProductIds,
      navigate,
      showToast,
    ]
  );

  const handleToggleFranchisingFavorite = useCallback(
    async (item: FranchisingItem) => {
      if (!authSession.isAuthenticated || !authSession.uid) {
        showToast('info', 'ফেভারিট লিস্টে যুক্ত করতে অনুগ্রহ করে লগইন করুন।');
        setIntendedRouteAfterAuth('/services/franchising');
        navigate('/login');
        return;
      }
      const isCurrentlyFav = favoriteProductIds.includes(item.itemId);
      try {
        const added = await toggleProductFavorite(
          authSession.uid,
          item.itemId,
          isCurrentlyFav,
          {
            itemType: 'franchising',
            itemName: item.name,
            imageUrl: item.imageUrl,
            priceBdt: item.resellerPriceBdt,
            categoryName: item.categoryName,
          }
        );
        showToast(
          'info',
          added
            ? `"${item.name}" ফেভারিট লিস্টে যুক্ত হয়েছে।`
            : `"${item.name}" ফেভারিট লিস্ট থেকে সরানো হয়েছে।`
        );
      } catch {
        showToast('error', 'ফেভারিট আপডেট করতে সমস্যা হয়েছে।');
      }
    },
    [
      authSession.isAuthenticated,
      authSession.uid,
      favoriteProductIds,
      navigate,
      showToast,
    ]
  );

  // Product Details & Order Flow Handlers
  const handleSelectProductDetails = useCallback((product: ProductItem) => {
    setSelectedProductDetails(product);
  }, []);

  const resolveActiveCatalogSourceProject = useCallback(():
    | 'all_products'
    | 'new_products'
    | 'boosting_products'
    | 'search_products'
    | 'top_selling'
    | 'customizable_products' => {
    switch (currentPath) {
      case '/new-products':
        return 'new_products';
      case '/boosting-products':
        return 'boosting_products';
      case '/search-products':
        return 'search_products';
      case '/top-selling':
        return 'top_selling';
      case '/customizable-products':
        return 'customizable_products';
      default:
        return 'all_products';
    }
  }, [currentPath]);

  const handleSelectProductOrder = useCallback(
    (product: ProductItem) => {
      const sourceProject = resolveActiveCatalogSourceProject();
      if (!isPlatformProjectEnabled(projectAvailability, sourceProject)) {
        showToast('info', 'এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। খুব শীঘ্রই চালু হবে।');
        return;
      }
      const defaultColor = product.availableColors?.[0] || 'Default';
      const defaultSize = product.availableSizes?.[0] || 'Free Size';
      setActiveOrderIntent({
        product,
        selectedColor: defaultColor,
        selectedSize: defaultSize,
        quantity: 1,
        selectedVariantImage: product.mainImage || product.imageUrl,
        sourceProject,
      });
    },
    [projectAvailability, resolveActiveCatalogSourceProject, showToast]
  );

  const handleProceedToOrderFromDetails = useCallback(
    (intent: PendingOrderIntent) => {
      const sourceProject = intent.sourceProject || resolveActiveCatalogSourceProject();
      if (!isPlatformProjectEnabled(projectAvailability, sourceProject)) {
        showToast('info', 'এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। খুব শীঘ্রই চালু হবে।');
        return;
      }
      setSelectedProductDetails(null);
      setActiveOrderIntent({
        ...intent,
        sourceProject,
      });
    },
    [projectAvailability, resolveActiveCatalogSourceProject, showToast]
  );

  const handleRequireLoginForOrder = useCallback(
    (intent: PendingOrderIntent) => {
      setPendingOrderAfterAuth(intent);
      setActiveOrderIntent(null);
      setIntendedRouteAfterAuth((knownRoute || '/') as KnownRoutePath);
      navigate('/login');
    },
    [knownRoute, navigate]
  );

  const handleOrderCreated = useCallback(
    (createdOrder: OrderRecord) => {
      setUserOrders((prev) => [
        createdOrder,
        ...prev.filter((o) => o.orderId !== createdOrder.orderId),
      ]);
      showToast(
        'success',
        `অর্ডার (${createdOrder.orderId}) সফলভাবে সম্পন্ন হয়েছে!`
      );
    },
    [showToast]
  );

  const handleVerificationRefreshed = useCallback(
    (verified: boolean, updatedProfile: UserDeliveryProfile | null) => {
      setAuthSession((prev) => ({
        ...prev,
        emailVerified: verified,
      }));
      if (updatedProfile) {
        setUserProfile(updatedProfile);
      }
    },
    []
  );

  const handleGoogleSignIn = useCallback(async () => {
    const user = await signInWithGooglePopup();
    const profile = await ensureUserProfileDocument(user);
    if (profile) setUserProfile(profile);
  }, []);

  const handleAuthSuccess = useCallback(
    (profile: UserDeliveryProfile | null) => {
      if (profile) {
        setUserProfile(profile);
      }
      if (pendingOrderAfterAuth) {
        const intent = pendingOrderAfterAuth;
        setPendingOrderAfterAuth(null);
        const returnRoute = intendedRouteAfterAuth || '/';
        setIntendedRouteAfterAuth(null);
        navigate(returnRoute);
        setActiveOrderIntent(intent);
        return;
      }
      if (intendedRouteAfterAuth) {
        const target = intendedRouteAfterAuth;
        setIntendedRouteAfterAuth(null);
        navigate(target);
        return;
      }
      navigate('/');
    },
    [pendingOrderAfterAuth, intendedRouteAfterAuth, navigate]
  );

  const handleSignOut = useCallback(async () => {
    clearPrivateMicroJobCache();
    await signOutUser();
    setActiveOrderIntent(null);
    setPendingOrderAfterAuth(null);
    showToast('info', 'আপনি সফলভাবে লগআউট করেছেন।');
    if (
      currentPath === '/admin' ||
      currentPath === '/reseller-dashboard' ||
      currentPath === '/profile' ||
      currentPath === '/active-orders' ||
      currentPath === '/order-history'
    ) {
      navigate('/');
    }
  }, [currentPath, navigate, showToast]);

  const handleRefreshVerificationBanner = useCallback(async () => {
    const refreshed = await refreshCurrentUserState();
    handleVerificationRefreshed(refreshed.emailVerified, refreshed.profile);
  }, [handleVerificationRefreshed]);

  // Standalone Restricted Admin Route (/admin)
  if (currentPath === '/admin') {
    return (
      <div className="min-h-screen bg-[#F8F9FA] text-slate-900">
        <RouteErrorBoundary
          resetKey={currentPath}
          onNavigateHome={() => navigate('/')}
        >
          <Suspense fallback={<RouteLoadingFallback />}>
            <AdminPanelView
              authSession={authSession}
              storeSettings={storeSettings}
              onStoreSettingsUpdated={(next) => setStoreSettings(next)}
              onNavigate={navigate}
            />
          </Suspense>
        </RouteErrorBoundary>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  const renderRouteContent = () => {
    if (!knownRoute) {
      return <NotFoundPage invalidPath={currentPath} onNavigate={navigate} />;
    }

    // Global Project ON/OFF Route Protection (16 non-STG managed projects; STG uses its own dedicated controls)
    const managedProject = getPlatformManagedProjectByRoute(knownRoute);
    if (
      managedProject &&
      !isPlatformProjectEnabled(projectAvailability, managedProject.id)
    ) {
      const rule = projectAvailability.projects[managedProject.id];
      return (
        <ProjectComingSoonView
          projectNameBn={managedProject.nameBn}
          projectNameEn={managedProject.nameEn}
          headingBn={rule?.headingBn}
          headingEn={rule?.headingEn}
          messageBn={rule?.messageBn}
          messageEn={rule?.messageEn}
          variant="platform"
          onBackHome={() => navigate('/')}
        />
      );
    }

    switch (knownRoute) {
      case '/':
        return (
          <div className="space-y-2 sm:space-y-4 pb-8">
            <div>
              <HeroBannerCarousel
                banners={banners}
                deliveryEstimateConfig={DEFAULT_DELIVERY_ESTIMATE_CONFIG}
              />
              <ScrollingNoticeBar notices={notices} />
            </div>
            <HomepageCommunitySupportSection
              settings={communitySupportSettings}
              fallbackYouTubeUrl={siteContent.youtubeUrl}
              onShowToast={showToast}
            />
            <HomepageShortcutsGrid
              onNavigate={navigate}
              projectAvailability={projectAvailability}
            />
            <div id="catalog-section">
              <ProductGrid
                products={products}
                selectedCategory="All"
                onSelectCategory={setSelectedCategory}
                searchQuery=""
                onSearchChange={setSearchQuery}
                onSelectDetails={handleSelectProductDetails}
                onSelectOrder={handleSelectProductOrder}
                favoriteProductIds={favoriteProductIds}
                onToggleFavorite={handleToggleProductFavorite}
                onRequestImageDownload={(product) =>
                  setImageDownloadProduct(product)
                }
                onShowToast={showToast}
                isLoading={productsLoading}
                errorMessage={productsError}
                showCategoryBar={false}
                showFeaturedSection={false}
                hideCatalogFilterSection={true}
                enableInfiniteScroll={true}
                enabledCategories={siteContent.enabledCategories}
              />
            </div>
          </div>
        );

      case '/products':
        return (
          <div className="py-2 sm:py-4 pb-8">
            <ProductGrid
              products={products}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onSelectDetails={handleSelectProductDetails}
              onSelectOrder={handleSelectProductOrder}
              favoriteProductIds={favoriteProductIds}
              onToggleFavorite={handleToggleProductFavorite}
              onRequestImageDownload={(product) =>
                setImageDownloadProduct(product)
              }
              onShowToast={showToast}
              isLoading={productsLoading}
              errorMessage={productsError}
              showCategoryBar={true}
              showFeaturedSection={false}
              enabledCategories={siteContent.enabledCategories}
            />
          </div>
        );

      case '/cart':
        return (
          <CartView
            authSession={authSession}
            userProfile={userProfile}
            storeSettings={storeSettings}
            products={products}
            orders={userOrders}
            onNavigate={navigate}
            onRequireLogin={handleRequireLoginForOrder}
            onOrderCreated={handleOrderCreated}
            onShowToast={showToast}
          />
        );

      case '/favorites':
        return (
          <FavoritesView
            products={products}
            freelancingItems={freelancingItems}
            franchisingItems={franchisingItems}
            favoriteProductIds={favoriteProductIds}
            favoriteRecords={favoriteRecords}
            authSession={authSession}
            onToggleFavorite={handleToggleProductFavorite}
            onToggleFavoriteFreelancing={handleToggleFreelancingFavorite}
            onToggleFavoriteFranchising={handleToggleFranchisingFavorite}
            onSelectDetails={handleSelectProductDetails}
            onSelectOrder={handleSelectProductOrder}
            onSelectFreelancingDetails={(item) => {
              setInitialFreelancingItemId(item.itemId);
              navigate('/services/freelancing');
            }}
            onSelectFreelancingOrder={(item) => {
              setInitialFreelancingCheckoutId(item.itemId);
              navigate('/services/freelancing');
            }}
            onSelectFranchisingDetails={(item) => {
              setInitialFranchisingItemId(item.itemId);
              navigate('/services/franchising');
            }}
            onRequestImageDownload={(product) =>
              setImageDownloadProduct(product)
            }
            onShowToast={showToast}
            onNavigate={navigate}
          />
        );

      case '/posts':
        return (
          <PostsFeedPage
            onNavigate={navigate}
            authSession={authSession}
            userProfile={userProfile}
            products={products}
            favoriteProductIds={favoriteProductIds}
            onToggleFavorite={handleToggleFavoriteById}
            onSelectDetails={handleSelectProductDetails}
            onSelectOrder={handleSelectProductOrder}
            onRequestImageDownload={(product) =>
              setImageDownloadProduct(product)
            }
            siteContent={siteContent}
            storeSettings={storeSettings}
          />
        );

      case '/new-products':
        return (
          <NewProductsView
            products={products}
            isLoading={productsLoading}
            favoriteProductIds={favoriteProductIds}
            onToggleFavorite={handleToggleProductFavorite}
            onSelectDetails={handleSelectProductDetails}
            onSelectOrder={handleSelectProductOrder}
            onShowToast={showToast}
          />
        );

      case '/boosting-products':
        return (
          <BoostingProductsView
            products={products}
            isLoading={productsLoading}
            favoriteProductIds={favoriteProductIds}
            onToggleFavorite={handleToggleProductFavorite}
            onSelectDetails={handleSelectProductDetails}
            onSelectOrder={handleSelectProductOrder}
          />
        );

      case '/search-products':
        return (
          <SearchProductsView
            products={products}
            favoriteProductIds={favoriteProductIds}
            onToggleFavorite={handleToggleProductFavorite}
            onSelectDetails={handleSelectProductDetails}
            onSelectOrder={handleSelectProductOrder}
            onShowToast={showToast}
          />
        );

      case '/top-selling':
        return (
          <TopSellingView
            products={products}
            favoriteProductIds={favoriteProductIds}
            onToggleFavorite={handleToggleProductFavorite}
            onSelectDetails={handleSelectProductDetails}
            onSelectOrder={handleSelectProductOrder}
          />
        );

      case '/customizable-products':
        return (
          <CustomizableProductsView
            products={products}
            favoriteProductIds={favoriteProductIds}
            onToggleFavorite={handleToggleProductFavorite}
            onStartCustomOrder={({ product, customText, customDesignDataUrl }) => {
              if (!isPlatformProjectEnabled(projectAvailability, 'customizable_products')) {
                showToast('info', 'কাস্টমাইজ পিন প্রোডাক্ট প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। খুব শীঘ্রই চালু হবে।');
                return;
              }
              setActiveOrderIntent({
                product,
                selectedColor: product.availableColors?.[0] || 'Custom',
                selectedSize: product.availableSizes?.[0] || 'Free Size',
                quantity: 1,
                selectedVariantImage:
                  customDesignDataUrl || product.mainImage || product.imageUrl,
                sourceProject: 'customizable_products',
                isCustomOrder: true,
                customText,
                customDesignDataUrl,
              });
            }}
            onShowToast={showToast}
          />
        );

      case '/sales-guide':
        return (
          <SalesGuideView
            authSession={authSession}
            onShowToast={showToast}
          />
        );

      case '/learning-videos':
        return <LearningVideosView onNavigate={navigate} />;

      case '/services/freelancing':
        return (
          <FreelancingView
            authSession={authSession}
            userProfile={userProfile}
            onNavigate={navigate}
            onShowToast={showToast}
            favoriteProductIds={favoriteProductIds}
            onToggleFavoriteItem={handleToggleFreelancingFavorite}
            initialSelectedItemId={initialFreelancingItemId}
            initialCheckoutItemId={initialFreelancingCheckoutId}
            onConsumeInitialItem={() => {
              setInitialFreelancingItemId(null);
              setInitialFreelancingCheckoutId(null);
            }}
          />
        );

      case '/services/franchising':
        return (
          <FranchisingView
            authSession={authSession}
            userProfile={userProfile}
            onNavigate={navigate}
            onShowToast={showToast}
            favoriteProductIds={favoriteProductIds}
            onToggleFavoriteItem={handleToggleFranchisingFavorite}
            initialSelectedItemId={initialFranchisingItemId}
            onConsumeInitialItem={() => setInitialFranchisingItemId(null)}
          />
        );

      case '/services/mobile-recharge':
        return (
          <MobileRechargeView
            authSession={authSession}
            onNavigate={navigate}
            onShowToast={showToast}
          />
        );

      case '/services/stg-regular':
        return (
          <StgPackageStorefrontView
            projectId="stg_regular"
            authSession={authSession}
            userProfile={userProfile}
            onNavigate={navigate}
            onShowToast={showToast}
          />
        );

      case '/services/stg-monthly-bazar':
        return (
          <StgPackageStorefrontView
            projectId="stg_monthly_bazar"
            authSession={authSession}
            userProfile={userProfile}
            onNavigate={navigate}
            onShowToast={showToast}
          />
        );

      case '/services/stg-wholesale':
        return (
          <StgPackageStorefrontView
            projectId="stg_wholesale"
            authSession={authSession}
            userProfile={userProfile}
            onNavigate={navigate}
            onShowToast={showToast}
          />
        );

      case '/services/ecommerce-website':
        return (
          <EcommerceWebsiteServiceView
            authSession={authSession}
            onNavigate={navigate}
            onGoogleQuickSignIn={handleGoogleSignIn}
            onRequireLogin={() => {
              setIntendedRouteAfterAuth('/services/ecommerce-website');
              navigate('/login');
            }}
            onShowToast={showToast}
          />
        );

      case '/services/drive-offer':
        return (
          <DriveOfferView
            authSession={authSession}
            onNavigate={navigate}
            onRequireLogin={() => {
              setIntendedRouteAfterAuth('/services/drive-offer');
              navigate('/login');
            }}
            onShowToast={showToast}
          />
        );

      case '/services/job-post':
        return (
          <JobPostView
            authSession={authSession}
            userProfile={userProfile}
            onNavigate={navigate}
            onRequireLogin={() => {
              setIntendedRouteAfterAuth('/services/job-post');
              navigate('/login');
            }}
            onShowToast={(msg, type) => showToast(type || 'info', msg)}
          />
        );

      case '/services/micro-job':
        return (
          <MicroJobView
            authSession={authSession}
            userProfile={userProfile}
            onNavigate={navigate}
            onRequireLogin={() => {
              setIntendedRouteAfterAuth('/services/micro-job');
              navigate('/login');
            }}
            onShowToast={(msg, type) => showToast(type || 'info', msg)}
          />
        );

      case '/services/passive-income':
        return (
          <UnderDevelopmentServiceView
            currentPath={knownRoute}
            onNavigate={navigate}
          />
        );

      case '/ai-agents':
        return (
          <AiAgentSubscriptionView
            authSession={authSession}
            userProfile={userProfile}
            onNavigate={navigate}
            onRequireLoginForPlan={() => {
              setIntendedRouteAfterAuth('/ai-agents');
              navigate('/login');
            }}
          />
        );

      case '/active-orders':
        return (
          <ActiveOrdersPage
            authSession={authSession}
            orders={userOrders}
            ordersLoading={ordersLoading}
            freelancingOrders={freelancingOrders}
            freelancingOrdersLoading={freelancingOrdersLoading}
            freelancingItems={freelancingItems}
            storeSettings={storeSettings}
            onNavigate={navigate}
            siteContent={siteContent}
          />
        );

      case '/order-history':
        return (
          <OrderHistoryPage
            authSession={authSession}
            orders={userOrders}
            ordersLoading={ordersLoading}
            freelancingOrders={freelancingOrders}
            freelancingOrdersLoading={freelancingOrdersLoading}
            freelancingItems={freelancingItems}
            storeSettings={storeSettings}
            onNavigate={navigate}
            siteContent={siteContent}
          />
        );

      case '/stock-out':
        return (
          <StockOutView
            products={products}
            favoriteProductIds={favoriteProductIds}
            onToggleFavorite={handleToggleProductFavorite}
            onSelectDetails={handleSelectProductDetails}
            onNavigate={navigate}
          />
        );

      case '/reseller-dashboard':
        return (
          <ResellerDashboardView
            authSession={authSession}
            userProfile={userProfile}
            orders={userOrders}
            ordersLoading={ordersLoading}
            products={products}
            storeSettings={storeSettings}
            onVerificationRefreshed={handleVerificationRefreshed}
            onNavigate={navigate}
          />
        );

      case '/reviews':
        return (
          <ReviewsView
            onNavigate={navigate}
            authSession={authSession}
            userProfile={userProfile}
            userOrders={userOrders}
            products={products}
          />
        );

      case '/policies':
        return (
          <PoliciesPage
            onNavigate={navigate}
            siteContent={siteContent}
            storeSettings={storeSettings}
          />
        );

      case '/about':
        return (
          <AboutUsPage
            onNavigate={navigate}
            siteContent={siteContent}
            storeSettings={storeSettings}
          />
        );

      case '/my-network':
        return (
          <MyNetworkView
            authSession={authSession}
            userProfile={userProfile}
            onNavigate={navigate}
          />
        );

      case '/support':
        return (
          <SupportPreliminaryPage
            onNavigate={navigate}
            authSession={authSession}
            userProfile={userProfile}
            userOrders={userOrders}
            siteContent={siteContent}
          />
        );

      case '/login':
      case '/register':
        return (
          <AuthView
            mode={knownRoute === '/register' ? 'register' : 'login'}
            authSession={authSession}
            userProfile={userProfile}
            hasPendingOrder={Boolean(pendingOrderAfterAuth)}
            intendedRouteAfterAuth={intendedRouteAfterAuth}
            onAuthSuccess={handleAuthSuccess}
            onGoogleSignIn={handleGoogleSignIn}
            onSignOut={handleSignOut}
            onVerificationRefreshed={handleVerificationRefreshed}
            onNavigate={navigate}
          />
        );

      case '/profile':
        return (
          <UserProfilePage
            authSession={authSession}
            userProfile={userProfile}
            onProfileUpdated={(updated) => setUserProfile(updated)}
            onVerificationRefreshed={handleVerificationRefreshed}
            onSignOut={handleSignOut}
            onNavigate={navigate}
          />
        );

      default:
        return <NotFoundPage invalidPath={currentPath} onNavigate={navigate} />;
    }
  };

  const showUnverifiedBanner =
    authSession.isAuthenticated &&
    !authSession.isTemporaryDemoState &&
    !authSession.emailVerified &&
    authSession.registrationMethod === 'email_password' &&
    currentPath !== '/login' &&
    currentPath !== '/register';

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-slate-900 pb-16 md:pb-0">
      <Header
        onOpenDrawer={() => setIsDrawerOpen(true)}
        onNavigate={navigate}
        notifications={headerNotifications}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onMarkNotificationRead={handleMarkNotificationRead}
        authSession={authSession}
        onSignOut={handleSignOut}
        siteContent={siteContent}
      />

      <HamburgerDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        currentPath={currentPath}
        onNavigate={navigate}
        authSession={authSession}
        onSignOut={handleSignOut}
        siteContent={siteContent}
        favoritesCount={favoriteProductIds.length}
      />

      {showUnverifiedBanner && (
        <div className="max-w-7xl mx-auto w-full px-3 sm:px-6 pt-3">
          <EmailVerificationBanner
            email={authSession.email}
            emailVerified={authSession.emailVerified}
            onVerificationRefreshed={handleVerificationRefreshed}
          />
        </div>
      )}

      <main className="flex-1">
        <RouteErrorBoundary
          resetKey={currentPath}
          onNavigateHome={() => navigate('/')}
        >
          <Suspense fallback={<RouteLoadingFallback />}>
            {renderRouteContent()}
          </Suspense>
        </RouteErrorBoundary>
      </main>

      <Footer
        onNavigate={navigate}
        onSelectCategory={(cat) => {
          setSelectedCategory(cat);
          navigate('/products');
        }}
        siteContent={siteContent}
        isHidden
      />

      <BottomNav
        currentPath={currentPath}
        onNavigate={navigate}
        onOpenMenuDrawer={() => setIsDrawerOpen(true)}
        isDrawerOpen={isDrawerOpen}
      />

      {selectedProductDetails && (
        <ProductDetailsModal
          product={selectedProductDetails}
          catalogProducts={products}
          onClose={() => setSelectedProductDetails(null)}
          onProceedToOrder={handleProceedToOrderFromDetails}
          authSession={authSession}
          userProfile={userProfile}
          userOrders={userOrders}
          isFavorite={favoriteProductIds.includes(selectedProductDetails.id)}
          onToggleFavorite={handleToggleProductFavorite}
          onRequestImageDownload={(product) =>
            setImageDownloadProduct(product)
          }
          onShowToast={showToast}
          storeSettings={storeSettings}
          onNavigate={navigate}
        />
      )}

      {activeOrderIntent && (
        <OrderPlacementModal
          orderIntent={activeOrderIntent}
          authSession={authSession}
          userProfile={userProfile}
          storeSettings={storeSettings}
          products={products}
          orders={userOrders}
          onClose={() => setActiveOrderIntent(null)}
          onRequireLogin={handleRequireLoginForOrder}
          onOrderCreated={handleOrderCreated}
          onNavigate={navigate}
          onVerificationRefreshed={handleVerificationRefreshed}
          onShowToast={showToast}
        />
      )}

      <ImageDownloadModal
        product={imageDownloadProduct}
        isOpen={Boolean(imageDownloadProduct)}
        onClose={() => setImageDownloadProduct(null)}
        onShowToast={showToast}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Bell,
  BookOpen,
  Bot,
  Briefcase,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Eye,
  FileText,
  Filter,
  Globe,
  Headphones,
  Image as ImageIcon,
  Info,
  LayoutDashboard,
  Loader2,
  Lock,
  Megaphone,
  Menu,
  MessageCircle,
  Package,
  Plus,
  Power,
  RefreshCw,
  Save,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Signal,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Trash2,
  Truck,
  Upload,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import {
  AccountStatus,
  AdminAuditLogRecord,
  AdminAuthorizationState,
  AdminTabId,
  AiAgentPaymentConfig,
  AiAgentPaymentRequestRecord,
  AiAgentPaymentVerificationStatus,
  AiAgentSubscriptionPlan,
  AiAgentUserSubscriptionRecord,
  AuthSessionState,
  BannerSlide,
  KnownRoutePath,
  NoticeCategory,
  NoticeItem,
  NoticePlacement,
  NoticeTargetAudience,
  OrderLifecycleStatus,
  OrderRecord,
  OrderStatusHistoryItem,
  PolicyRevisionHistoryItem,
  ProductCategory,
  ProductItem,
  ProductPublicationStatus,
  ProductStockStatus,
  ResellerWalletRecord,
  ReviewModerationStatus,
  ReviewRecord,
  SiteContentRecord,
  StoreSettingsConfig,
  SupportTicketCategory,
  SupportTicketInternalNoteRecord,
  SupportTicketMessageItem,
  SupportTicketPriority,
  SupportTicketRecord,
  SupportTicketStatus,
  UserDeliveryProfile,
  WalletDepositRequestRecord,
  WalletTransactionRecord,
  WithdrawalRequestRecord,
} from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import {
  ensureFirestoreNetworkReady,
  loginWithEmailPassword,
  signInWithGooglePopup,
  subscribeToSupportTicketMessages,
  translateFirebaseAuthErrorBn,
} from '../../services/firebaseClient';
import {
  DEFAULT_SITE_CONTENT,
  DEMO_HERO_BANNERS,
  DEMO_SCROLLING_NOTICES,
  PRODUCT_CATEGORIES,
} from '../../services/demoCatalogData';
import { CourierApiAdminSection } from '../admin/CourierApiAdminSection';
import {
  formatSelectedVariant,
  resolveOrderItemProductImage,
} from '../../utils/orderImageResolver';

const CLOTHING_SIZES_PRESET = [
  'Free Size',
  'XS',
  'S',
  'M',
  'L',
  'XL',
  'XXL',
  '3XL',
  '4XL',
  '5XL',
];

const NUMERIC_SIZES_PRESET = [
  '28',
  '30',
  '32',
  '34',
  '36',
  '38',
  '40',
  '42',
  '44',
  '46',
];

const FOOTWEAR_SIZES_PRESET = [
  '36',
  '37',
  '38',
  '39',
  '40',
  '41',
  '42',
  '43',
  '44',
  '45',
  '46',
];

const COLOR_PRESETS = [
  { name: 'Black', labelBn: 'কালো', hex: '#111827', textWhite: true },
  { name: 'White', labelBn: 'সাদা', hex: '#FFFFFF', border: true },
  { name: 'Red', labelBn: 'লাল', hex: '#EF4444', textWhite: true },
  { name: 'Blue', labelBn: 'নীল', hex: '#3B82F6', textWhite: true },
  { name: 'Green', labelBn: 'সবুজ', hex: '#10B981', textWhite: true },
  { name: 'Yellow', labelBn: 'হলুদ', hex: '#F59E0B', textWhite: false },
  { name: 'Pink', labelBn: 'গোলাপি', hex: '#EC4899', textWhite: true },
  { name: 'Purple', labelBn: 'বেগুনী', hex: '#8B5CF6', textWhite: true },
  { name: 'Grey', labelBn: 'ধূসর', hex: '#6B7280', textWhite: true },
  { name: 'Brown', labelBn: 'বাদামী', hex: '#78350F', textWhite: true },
  { name: 'Navy Blue', labelBn: 'নেভি ব্লু', hex: '#1E3A8A', textWhite: true },
  { name: 'Maroon', labelBn: 'মেরুন', hex: '#831843', textWhite: true },
  { name: 'Beige', labelBn: 'বেইজ', hex: '#D4B996', textWhite: false },
  { name: 'Orange', labelBn: 'কমলা', hex: '#F97316', textWhite: true },
  {
    name: 'Multicolor',
    labelBn: 'মাল্টিকালার',
    gradient:
      'linear-gradient(135deg, #EF4444, #F59E0B, #10B981, #3B82F6, #8B5CF6)',
    textWhite: true,
  },
];
import {
  BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
  ProductPublishProgressEvent,
  ProductReadState,
  VALID_ADMIN_ORDER_TRANSITIONS,
  adminDeleteBanner,
  adminDeleteNotice,
  adminDeleteProduct,
  adminDeleteReview,
  adminModerateReview,
  adminProcessWithdrawalRequestAtomically,
  adminQuickUpdateProductFields,
  adminAdjustResellerWalletAtomically,
  adminReconcileMissingOrderProfit,
  adminSaveBanner,
  adminSaveNotice,
  adminSaveProduct,
  adminSaveSiteContent,
  adminSaveStoreSettings,
  adminSaveSupportTicketInternalNote,
  adminSeedDefaultBannersToFirestore,
  adminSeedDefaultProductsToFirestore,
  adminSettleDeliveredOrderEarningsAtomically,
  adminUpdateOrderCourierTracking,
  adminUpdateOrderStatusAndDetails,
  adminUpdateSupportTicket,
  adminMarkSupportTicketRead,
  adminUpdateUserAccountStatus,
  fetchAllProductsWithFallback,
  fetchOrderStatusHistoryForAdmin,
  fetchResellerWalletTransactionsPageForAdmin,
  invalidateAdminResellerWalletTransactionsCache,
  subscribeToAdminAuditLogs,
  subscribeToAllBannersForAdmin,
  subscribeToAllNoticesForAdmin,
  subscribeToAllOrdersForAdmin,
  subscribeToAllProductsForAdmin,
  subscribeToAllReviewsForAdmin,
  subscribeToAllSupportTicketInternalNotesForAdmin,
  subscribeToAllSupportTicketsForAdmin,
  subscribeToAllUsersForAdmin,
  subscribeToAllWalletsForAdmin,
  subscribeToAllWalletDepositsForAdmin,
  subscribeToAllWithdrawalsForAdmin,
  subscribeToSiteContent,
  uploadAdminImageAsset,
  verifyTrustedAdminAccess,
  adminVerifyWalletDepositAtomically,
} from '../../services/adminService';
import {
  DEFAULT_AI_AGENT_PAYMENT_CONFIG,
  DEFAULT_AI_AGENT_PLANS,
  adminSaveAiAgentPaymentConfig,
  adminSaveAiAgentPlan,
  adminSeedDefaultAiAgentPlans,
  adminVerifyAiAgentPaymentRequestAtomically,
  calculatePlanSavingsBdt,
  subscribeToAiAgentPaymentConfig,
  subscribeToAiAgentPlans,
  subscribeToAllAiAgentPaymentsForAdmin,
  subscribeToAllAiAgentSubscriptionsForAdmin,
} from '../../services/aiAgentSubscriptionService';
import { SmartImage } from '../common/SmartImage';
import { ParcelShippingLabel } from '../common/ParcelShippingLabel';
import { PaymentGatewayAdminSection } from '../admin/PaymentGatewayAdminSection';
import { DepositManagementAdminSection } from '../admin/DepositManagementAdminSection';
import { ApiIntegrationsAdminSection } from '../admin/ApiIntegrationsAdminSection';
import { SupportDownloadSettingsTab } from '../admin/SupportDownloadSettingsTab';
import { ReferralSettingsAdminSection } from '../admin/ReferralSettingsAdminSection';
import { FranchisingManagementTab } from '../admin/FranchisingManagementTab';
import { FreelancingManagementTab } from '../admin/FreelancingManagementTab';
import { MobileRechargeManagementTab } from '../admin/MobileRechargeManagementTab';
import { SalesGuideManagementTab } from '../admin/SalesGuideManagementTab';
import { LearningVideoManagementTab } from '../admin/LearningVideoManagementTab';
import { StgUnifiedManagementTab } from '../admin/StgUnifiedManagementTab';
import { EcommerceWebsiteManagementTab } from '../admin/EcommerceWebsiteManagementTab';
import { DriveManagementTab } from '../admin/DriveManagementTab';
import { JobPostMicroJobManagementTab } from '../admin/JobPostMicroJobManagementTab';
import { MicroJobTaskVerificationTab } from '../admin/MicroJobTaskVerificationTab';
import { CommunitySupportManagementTab } from '../admin/CommunitySupportManagementTab';
import { ProjectAvailabilityManagementTab } from '../admin/ProjectAvailabilityManagementTab';
import {
  adminUpdateUserContactDetails,
  validateAdminUserContactUpdate,
} from '../../services/referralService';
import {
  adminBookSteadfastParcelForOrder,
  adminSyncSteadfastTrackingForOrder,
  adminVerifyOrderDeliveryPayment,
  calculateOrderProfitSettlementBreakdown,
  checkCustomerReport,
  isOrderDeliveryChargePrepaid,
  resolveApplicableDeliveryChargeBdt,
} from '../../services/orderSystemService';

interface AdminPanelViewProps {
  authSession: AuthSessionState;
  storeSettings: StoreSettingsConfig;
  onStoreSettingsUpdated: (settings: StoreSettingsConfig) => void;
  onNavigate: (path: KnownRoutePath) => void;
}

const ADMIN_TABS: Array<{
  id: AdminTabId;
  labelBn: string;
  labelEn: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', labelBn: 'ড্যাশবোর্ড ওভারভিউ', labelEn: 'Overview', icon: LayoutDashboard },
  { id: 'orders', labelBn: 'অর্ডার ও সেটেলমেন্ট', labelEn: 'Orders & Settlement', icon: ShoppingBag },
  { id: 'api_integrations', labelBn: 'API ইন্টিগ্রেশন (SSLCommerz & Steadfast)', labelEn: 'API Integrations', icon: ShieldCheck },
  { id: 'payment_gateways', labelBn: 'পেমেন্ট গেটওয়ে ও ভেরিফিকেশন', labelEn: 'Payment Gateways', icon: Wallet },
  { id: 'deposit_management', labelBn: 'ডিপোজিট ম্যানেজমেন্ট', labelEn: 'Deposit Management', icon: CreditCard },
  { id: 'withdrawals', labelBn: 'উত্তোলন ও ওয়ালেট', labelEn: 'Withdrawals & Wallet', icon: Wallet },
  { id: 'ai_agent_subscriptions', labelBn: 'AI এজেন্ট ও পেমেন্ট', labelEn: 'AI Agent & Payments', icon: Bot },
  { id: 'support_download_settings', labelBn: 'সাপোর্ট ও অ্যাপ ডাউনলোড', labelEn: 'Support & App Download Settings', icon: MessageCircle },
  { id: 'products', labelBn: 'প্রোডাক্ট ম্যানেজমেন্ট', labelEn: 'Products', icon: Package },
  { id: 'freelancing_management', labelBn: 'ডিজিটাল প্রোডাক্ট ম্যানেজমেন্ট', labelEn: 'Digital Product Management', icon: Sparkles },
  { id: 'franchising_management', labelBn: 'ফ্র্যাঞ্চাইজিং ম্যানেজমেন্ট', labelEn: 'Franchising Management', icon: Briefcase },
  { id: 'mobile_recharge_management', labelBn: 'মোবাইল রিচার্জ ম্যানেজমেন্ট', labelEn: 'Mobile Recharge Management', icon: Smartphone },
  { id: 'sales_guide_management', labelBn: 'সেলস গাইড ম্যানেজমেন্ট', labelEn: 'Sales Guide CMS', icon: BookOpen },
  { id: 'learning_video_management', labelBn: 'লার্নিং ভিডিও ম্যানেজমেন্ট', labelEn: 'Learning Video Management', icon: Video },
  { id: 'stg_management', labelBn: 'STG ম্যানেজমেন্ট (৩ প্রজেক্ট)', labelEn: 'STG Management', icon: Store },
  { id: 'ecommerce_website_management', labelBn: 'E-commerce Website Management', labelEn: 'E-commerce Website Management', icon: Globe },
  { id: 'drive_management', labelBn: 'Drive Management (ড্রাইভ অফার)', labelEn: 'Drive Management', icon: Signal },
  { id: 'job_post_micro_job_management', labelBn: 'Job Post & Micro Job Management', labelEn: 'Job Post & Micro Job Management', icon: Briefcase },
  { id: 'micro_job_task_verification', labelBn: 'Micro Job Task Verification', labelEn: 'Micro Job Task Verification', icon: CheckCircle2 },
  { id: 'project_availability', labelBn: 'প্রজেক্ট ON/OFF কন্ট্রোল', labelEn: 'Project ON/OFF Control', icon: Power },
  { id: 'community_support_management', labelBn: 'Community & Support Management', labelEn: 'Community & Support Management', icon: Share2 },
  { id: 'users', labelBn: 'ইউজার ও রিসেলার', labelEn: 'Users & Resellers', icon: Users },
  { id: 'referral_settings', labelBn: 'অ্যাফিলিয়েট ম্যানেজমেন্ট (Affiliate Management)', labelEn: 'Affiliate Management', icon: Users },
  { id: 'homepage_banners', labelBn: 'হোমপেজ ও ব্যানার', labelEn: 'Homepage & Banners', icon: ImageIcon },
  { id: 'notices', labelBn: 'নোটিশ ও ঘোষণা', labelEn: 'Announcements', icon: Megaphone },
  { id: 'delivery_settings', labelBn: 'ডেলিভারি ও কুরিয়ার', labelEn: 'Delivery & Courier', icon: Truck },
  { id: 'reviews', labelBn: 'রিভিউ মডারেশন', labelEn: 'Reviews', icon: Star },
  { id: 'support_tickets', labelBn: 'সাপোর্ট টিকিট', labelEn: 'Support Tickets', icon: Headphones },
  { id: 'policies_company', labelBn: 'ওয়েবসাইট সেটিংস ও নীতিমালা', labelEn: 'Website Settings', icon: Settings },
  { id: 'audit_logs', labelBn: 'অ্যাডমিন অডিট লগ', labelEn: 'Audit Logs', icon: ShieldCheck },
];

function formatDateTimeBn(iso: string | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('bn-BD', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  authSession,
  storeSettings,
  onStoreSettingsUpdated,
  onNavigate,
}) => {
  const [adminAuth, setAdminAuth] = useState<AdminAuthorizationState>({
    isAuthorizedAdmin: false,
    isCheckingAdmin: true,
    verificationMethod: 'none',
    adminUid: '',
    adminEmail: '',
  });
  const [adminLoginEmail, setAdminLoginEmail] = useState(
    BOOTSTRAPPED_OWNER_ADMIN_EMAIL
  );
  const [adminLoginPassword, setAdminLoginPassword] = useState('');
  const [isSigningInAdmin, setIsSigningInAdmin] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isBanglaEnabled, setIsBanglaEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('alfatiha_lang_bn_enabled');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const onLangEvent = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setIsBanglaEnabled(custom.detail);
      }
    };
    window.addEventListener('alfatiha-language-change', onLangEvent);
    return () => window.removeEventListener('alfatiha-language-change', onLangEvent);
  }, []);

  // Global status banner inside Admin Panel (with optional 1-click Retry action on failure)
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error';
    message: string;
    retryAction?: () => void;
    retryLabelBn?: string;
  } | null>(null);
  const [updatingOrderIds, setUpdatingOrderIds] = useState<Record<string, boolean>>({});
  const [quickUpdatingProductIds, setQuickUpdatingProductIds] = useState<Record<string, boolean>>({});

  // Live Firestore Admin Collections (with initial catalog/banner/notice/content state)
  const [users, setUsers] = useState<UserDeliveryProfile[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [banners, setBanners] = useState<BannerSlide[]>(DEMO_HERO_BANNERS);
  const [notices, setNotices] = useState<NoticeItem[]>(DEMO_SCROLLING_NOTICES);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequestRecord[]>([]);
  const [walletDeposits, setWalletDeposits] = useState<WalletDepositRequestRecord[]>([]);
  const [processingDepositId, setProcessingDepositId] = useState<string | null>(null);
  const [wallets, setWallets] = useState<ResellerWalletRecord[]>([]);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicketRecord[]>([]);
  const [siteContent, setSiteContent] = useState<SiteContentRecord | null>(DEFAULT_SITE_CONTENT);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  // Phase 7: AI Agent Subscriptions, Payment Config, Payment Requests & Plans State
  const [aiPlans, setAiPlans] = useState<AiAgentSubscriptionPlan[]>(DEFAULT_AI_AGENT_PLANS);
  const [aiPaymentConfig, setAiPaymentConfig] = useState<AiAgentPaymentConfig>(
    DEFAULT_AI_AGENT_PAYMENT_CONFIG
  );
  const [aiPayments, setAiPayments] = useState<AiAgentPaymentRequestRecord[]>([]);
  const [aiSubscriptions, setAiSubscriptions] = useState<AiAgentUserSubscriptionRecord[]>([]);
  const [aiPaymentStatusFilter, setAiPaymentStatusFilter] = useState<
    'all' | AiAgentPaymentVerificationStatus
  >('all');
  const [aiPaymentSearch, setAiPaymentSearch] = useState('');
  const [selectedAiPaymentModal, setSelectedAiPaymentModal] =
    useState<AiAgentPaymentRequestRecord | null>(null);
  const [aiRejectionReason, setAiRejectionReason] = useState('');
  const [aiAdminNote, setAiAdminNote] = useState('');
  const [isProcessingAiPayment, setIsProcessingAiPayment] = useState(false);
  const [isSavingAiPaymentConfig, setIsSavingAiPaymentConfig] = useState(false);
  const [editingAiPlan, setEditingAiPlan] = useState<AiAgentSubscriptionPlan | null>(null);
  const [editingAiPlanSupportText, setEditingAiPlanSupportText] = useState('');
  const [isSavingAiPlan, setIsSavingAiPlan] = useState(false);
  const [isSeedingAiPlans, setIsSeedingAiPlans] = useState(false);

  // 1. Sync Admin identity with active authSession via trusted Firebase + server verification
  useEffect(() => {
    let cancelled = false;
    setAdminAuth((prev) => ({
      ...prev,
      isCheckingAdmin: true,
    }));

    verifyTrustedAdminAccess()
      .then((res) => {
        if (!cancelled) {
          setAdminAuth({
            isAuthorizedAdmin: res.isAuthorizedAdmin,
            isCheckingAdmin: false,
            verificationMethod: res.verificationMethod,
            adminUid: res.adminUid || authSession.uid || '',
            adminEmail: res.adminEmail || authSession.email || '',
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          // Security Hardening: Never grant Admin access when authorization is unverified
          setAdminAuth({
            isAuthorizedAdmin: false,
            isCheckingAdmin: false,
            verificationMethod: 'none',
            adminUid: authSession.uid || '',
            adminEmail: authSession.email || '',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authSession.isAuthenticated, authSession.uid, authSession.email, authSession.emailVerified]);

  const isAdminSessionActive =
    adminAuth.isAuthorizedAdmin &&
    !adminAuth.isCheckingAdmin &&
    authSession.isAuthenticated;

  // 2. Subscribe ONLY to Core Overview / Sidebar Admin Collections while Super Admin session is verified
  useEffect(() => {
    if (!isAdminSessionActive) {
      setUsers([]);
      setOrders([]);
      setWithdrawals([]);
      setWalletDeposits([]);
      setWallets([]);
      setReviews([]);
      setSupportTickets([]);
      setInternalNotesMap({});
      setAuditLogs([]);
      setAiPayments([]);
      setAiSubscriptions([]);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    const unsubUsers = subscribeToAllUsersForAdmin(
      (list) => {
        setUsers(list);
        setDataLoading(false);
      },
      () => setDataLoading(false)
    );
    const unsubProducts = subscribeToAllProductsForAdmin(
      (list) => {
        setProducts(list);
      },
      (err) => {
        setProductReadErrorMsg(err.message);
      },
      (status, errMsg) => {
        setProductReadState(status);
        setProductReadErrorMsg(errMsg || null);
      }
    );
    const unsubOrders = subscribeToAllOrdersForAdmin((incomingOrders) => {
      setOrders(incomingOrders);
      if (!initialOrdersLoadedRef.current) {
        incomingOrders.forEach((o) => seenOrderIdsRef.current.add(o.orderId));
        initialOrdersLoadedRef.current = true;
      } else {
        let newlyArrived = 0;
        let newestOrderId: string | null = null;
        incomingOrders.forEach((o) => {
          if (!seenOrderIdsRef.current.has(o.orderId)) {
            seenOrderIdsRef.current.add(o.orderId);
            newlyArrived += 1;
            if (!newestOrderId) newestOrderId = o.orderId;
          }
        });
        if (newlyArrived > 0) {
          setNewOrderAlertCount((prev) => prev + newlyArrived);
          if (newestOrderId) setLatestNewOrderId(newestOrderId);
        }
      }
    });
    const unsubWithdrawals = subscribeToAllWithdrawalsForAdmin(setWithdrawals);
    const unsubWallets = subscribeToAllWalletsForAdmin(setWallets);
    const unsubSupportTickets = subscribeToAllSupportTicketsForAdmin(setSupportTickets);

    return () => {
      unsubUsers();
      unsubProducts();
      unsubOrders();
      unsubWithdrawals();
      unsubWallets();
      unsubSupportTickets();
    };
  }, [isAdminSessionActive, authSession.uid]);

  // 2b. Phase 2 Lazy Tab-based Subscriptions — unopened tabs attach ZERO Firestore listeners
  useEffect(() => {
    if (!isAdminSessionActive) return;
    if (activeTab !== 'withdrawals' && activeTab !== 'deposit_management') return;
    const unsub = subscribeToAllWalletDepositsForAdmin(setWalletDeposits);
    return () => unsub();
  }, [isAdminSessionActive, activeTab, authSession.uid]);

  useEffect(() => {
    if (!isAdminSessionActive || activeTab !== 'homepage_banners') return;
    const unsub = subscribeToAllBannersForAdmin((list) => {
      if (list.length > 0) setBanners(list);
    });
    return () => unsub();
  }, [isAdminSessionActive, activeTab, authSession.uid]);

  useEffect(() => {
    if (!isAdminSessionActive || activeTab !== 'notices') return;
    const unsub = subscribeToAllNoticesForAdmin((list) => {
      if (list.length > 0) setNotices(list);
    });
    return () => unsub();
  }, [isAdminSessionActive, activeTab, authSession.uid]);

  useEffect(() => {
    if (!isAdminSessionActive || activeTab !== 'reviews') return;
    const unsub = subscribeToAllReviewsForAdmin(setReviews);
    return () => unsub();
  }, [isAdminSessionActive, activeTab, authSession.uid]);

  useEffect(() => {
    if (!isAdminSessionActive || activeTab !== 'support_tickets') return;
    const unsub = subscribeToAllSupportTicketInternalNotesForAdmin(setInternalNotesMap);
    return () => unsub();
  }, [isAdminSessionActive, activeTab, authSession.uid]);

  useEffect(() => {
    if (!isAdminSessionActive || activeTab !== 'policies_company') return;
    const unsub = subscribeToSiteContent(setSiteContent);
    return () => unsub();
  }, [isAdminSessionActive, activeTab, authSession.uid]);

  useEffect(() => {
    if (!isAdminSessionActive || activeTab !== 'audit_logs') return;
    const unsub = subscribeToAdminAuditLogs(setAuditLogs);
    return () => unsub();
  }, [isAdminSessionActive, activeTab, authSession.uid]);

  useEffect(() => {
    if (!isAdminSessionActive || activeTab !== 'ai_agent_subscriptions') return;
    const unsubPlans = subscribeToAiAgentPlans(setAiPlans);
    const unsubConfig = subscribeToAiAgentPaymentConfig(setAiPaymentConfig);
    const unsubPayments = subscribeToAllAiAgentPaymentsForAdmin(setAiPayments);
    const unsubSubscriptions = subscribeToAllAiAgentSubscriptionsForAdmin(setAiSubscriptions);
    return () => {
      unsubPlans();
      unsubConfig();
      unsubPayments();
      unsubSubscriptions();
    };
  }, [isAdminSessionActive, activeTab, authSession.uid]);

  const showFeedback = (
    type: 'success' | 'error',
    message: string,
    retryAction?: () => void,
    retryLabelBn?: string
  ) => {
    setFeedbackBanner({ type, message, retryAction, retryLabelBn });
  };

  //Overview Date Filter State
  const [overviewDateFilter, setOverviewDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');

  // Users Tab State
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | AccountStatus>('all');
  const [selectedUserModal, setSelectedUserModal] = useState<UserDeliveryProfile | null>(null);
  const [userStatusReason, setUserStatusReason] = useState('');
  const [isUpdatingUserStatus, setIsUpdatingUserStatus] = useState(false);
  const [contactEditEmail, setContactEditEmail] = useState('');
  const [contactEditMobile, setContactEditMobile] = useState('');
  const [contactEditReason, setContactEditReason] = useState('');
  const [isUpdatingUserContact, setIsUpdatingUserContact] = useState(false);
  const [walletAdjustmentType, setWalletAdjustmentType] = useState<'credit' | 'debit'>('credit');
  const [walletAdjustmentAmount, setWalletAdjustmentAmount] = useState<string>('');
  const [walletAdjustmentReason, setWalletAdjustmentReason] = useState<string>('');
  const [isAdjustingWallet, setIsAdjustingWallet] = useState<boolean>(false);
  const [pendingWalletAdjustmentConfirm, setPendingWalletAdjustmentConfirm] = useState<boolean>(false);
  const [reconcilingOrderId, setReconcilingOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedUserModal) {
      setContactEditEmail(selectedUserModal.email || '');
      setContactEditMobile(selectedUserModal.mobileNumber || '');
      setContactEditReason('');
      setPendingWalletAdjustmentConfirm(false);
    }
  }, [selectedUserModal]);
  const [shippingLabelOrder, setShippingLabelOrder] = useState<OrderRecord | null>(null);

  // Products Tab State
  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState<ProductCategory>('All');
  const [productPubFilter, setProductPubFilter] = useState<'all' | ProductPublicationStatus>('all');
  const [isEditingProduct, setIsEditingProduct] = useState(false);
  const [productToDelete, setProductToDelete] = useState<ProductItem | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);
  const [isSeedingProducts, setIsSeedingProducts] = useState(false);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [isProcessingImages, setIsProcessingImages] = useState(false);
  const [imageUploadProgress, setImageUploadProgress] = useState<number | null>(null);
  const [productReadState, setProductReadState] = useState<ProductReadState>('loading');
  const [productReadErrorMsg, setProductReadErrorMsg] = useState<string | null>(null);
  const [isRefreshingProducts, setIsRefreshingProducts] = useState(false);
  const [publishProgress, setPublishProgress] = useState<ProductPublishProgressEvent | null>(null);
  const [publishErrorMsg, setPublishErrorMsg] = useState<string | null>(null);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [customColorInput, setCustomColorInput] = useState('');
  const [sizePresetTab, setSizePresetTab] = useState<'clothing' | 'numeric' | 'footwear'>('clothing');
  const productGalleryInputRef = React.useRef<HTMLInputElement | null>(null);

  const [productForm, setProductForm] = useState<{
    id: string;
    sku: string;
    name: string;
    bengaliSubtitle: string;
    description: string;
    images: string[];
    category: Exclude<ProductCategory, 'All'>;
    subcategory: string;
    resellerBasePriceBdt: number;
    suggestedCustomerPriceBdt: number;
    sizes: string[];
    colors: string[];
    stockStatus: ProductStockStatus;
    stockQuantity: number;
    publicationStatus: ProductPublicationStatus;
    featured: boolean;
    adminRating: number;
    resellerInstructions: string;
    existingCreatedAt?: string;
  }>({
    id: '',
    sku: '',
    name: '',
    bengaliSubtitle: '',
    description: '',
    images: [],
    category: 'Electronics',
    subcategory: 'General',
    resellerBasePriceBdt: 500,
    suggestedCustomerPriceBdt: 750,
    sizes: [],
    colors: [],
    stockStatus: 'in_stock',
    stockQuantity: 25,
    publicationStatus: 'published',
    featured: true,
    adminRating: 5,
    resellerInstructions: '',
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsBrowserOnline(true);
      void ensureFirestoreNetworkReady();
    };
    const handleOffline = () => {
      setIsBrowserOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Persist unsaved new product form draft in localStorage to prevent data loss on refresh
  useEffect(() => {
    if (!isEditingProduct || productForm.id) return;
    if (!productForm.name.trim() && !productForm.description.trim()) return;
    try {
      const draftPayload = {
        sku: productForm.sku,
        name: productForm.name,
        bengaliSubtitle: productForm.bengaliSubtitle,
        description: productForm.description,
        category: productForm.category,
        subcategory: productForm.subcategory,
        resellerBasePriceBdt: productForm.resellerBasePriceBdt,
        suggestedCustomerPriceBdt: productForm.suggestedCustomerPriceBdt,
        sizes: productForm.sizes,
        colors: productForm.colors,
        stockStatus: productForm.stockStatus,
        stockQuantity: productForm.stockQuantity,
        publicationStatus: productForm.publicationStatus,
        featured: productForm.featured,
        adminRating: productForm.adminRating,
        resellerInstructions: productForm.resellerInstructions,
      };
      window.localStorage.setItem(
        'alfatiha_admin_product_draft_v1',
        JSON.stringify(draftPayload)
      );
    } catch {
      // Ignore quota errors
    }
  }, [isEditingProduct, productForm]);

  const handleRefreshProductsNow = async () => {
    if (isRefreshingProducts) return;
    setIsRefreshingProducts(true);
    setProductReadState('retrying');
    setProductReadErrorMsg(null);
    try {
      await ensureFirestoreNetworkReady();
      const res = await fetchAllProductsWithFallback({ publishedOnly: false });
      setProducts(res.products);
      setProductReadState('ready');
      showFeedback(
        'success',
        `প্রোডাক্ট ক্যাটালগ সফলভাবে রিফ্রেশ হয়েছে (${res.products.length}টি পণ্য লোড হয়েছে)।`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'প্রোডাক্ট রিফ্রেশ ব্যর্থ হয়েছে।';
      setProductReadState('error');
      setProductReadErrorMsg(msg);
      showFeedback('error', msg);
    } finally {
      setIsRefreshingProducts(false);
    }
  };

  // Banners Tab State
  const [isSeedingBanners, setIsSeedingBanners] = useState(false);
  const [isSavingBanner, setIsSavingBanner] = useState(false);
  const [bannerUploadProgress, setBannerUploadProgress] = useState<number | null>(null);
  const [bannerPreviewSlide, setBannerPreviewSlide] = useState<BannerSlide | null>(null);
  const [bannerForm, setBannerForm] = useState<{
    id: string;
    brandTagBn: string;
    headlineBn: string;
    supportingTextBn: string;
    imageUrl: string;
    altText: string;
    targetLink: string;
    categoryTarget: ProductCategory;
    orderIndex: number;
    active: boolean;
  }>({
    id: '',
    brandTagBn: 'Al Fatiha Dropshipping Platform · Your Business. Our Support.',
    headlineBn: '',
    supportingTextBn: '',
    imageUrl: '',
    altText: '',
    targetLink: '/products',
    categoryTarget: 'All',
    orderIndex: 1,
    active: true,
  });

  // Notices Tab State
  const [isSavingNotice, setIsSavingNotice] = useState(false);
  const [noticeForm, setNoticeForm] = useState<{
    id: string;
    title: string;
    text: string;
    placement: NoticePlacement;
    category: NoticeCategory;
    audience: NoticeTargetAudience;
    targetUserEmailsOrUidsText: string;
    actionLink: string;
    priority: number;
    publicationStatus: 'published' | 'draft' | 'archived';
    startAt: string;
    endAt: string;
  }>({
    id: '',
    title: '',
    text: '',
    placement: 'both',
    category: 'system',
    audience: 'all_users',
    targetUserEmailsOrUidsText: '',
    actionLink: '',
    priority: 1,
    publicationStatus: 'published',
    startAt: '',
    endAt: '',
  });

  // Orders Tab State
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | OrderLifecycleStatus | 'cancel_requested' | 'return_requested'>('all');
  const [orderZoneFilter, setOrderZoneFilter] = useState<'all' | 'inside_dhaka' | 'outside_dhaka'>('all');
  const [selectedOrderModal, setSelectedOrderModal] = useState<OrderRecord | null>(null);
  const [selectedOrderHistory, setSelectedOrderHistory] = useState<OrderStatusHistoryItem[]>([]);
  const [loadingOrderHistory, setLoadingOrderHistory] = useState(false);
  const [newOrderAlertCount, setNewOrderAlertCount] = useState(0);
  const [latestNewOrderId, setLatestNewOrderId] = useState<string | null>(null);
  const seenOrderIdsRef = React.useRef<Set<string>>(new Set());
  const initialOrdersLoadedRef = React.useRef<boolean>(false);
  const [orderModalForm, setOrderModalForm] = useState<{
    newStatus: OrderLifecycleStatus;
    paymentStatus: OrderRecord['paymentStatus'];
    courierName: string;
    trackingNumber: string;
    trackingUrl: string;
    adminInternalNotes: string;
    historyNoteBn: string;
  }>({
    newStatus: 'pending',
    paymentStatus: 'unpaid_cod',
    courierName: '',
    trackingNumber: '',
    trackingUrl: '',
    adminInternalNotes: '',
    historyNoteBn: '',
  });
  const [isUpdatingOrder, setIsUpdatingOrder] = useState(false);
  const [isSettlingOrder, setIsSettlingOrder] = useState(false);

  // Delivery & Store Settings Tab State
  const [settingsDraft, setSettingsDraft] = useState<StoreSettingsConfig>(storeSettings);
  const [couriersText, setCouriersText] = useState(
    (storeSettings.supportedCouriers || []).join(', ')
  );
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  useEffect(() => {
    setSettingsDraft(storeSettings);
    setCouriersText((storeSettings.supportedCouriers || []).join(', '));
  }, [storeSettings]);

  // Withdrawals Tab State
  const [withdrawalSearch, setWithdrawalSearch] = useState('');
  const [withdrawalStatusFilter, setWithdrawalStatusFilter] = useState<'all' | WithdrawalRequestRecord['status']>('all');
  const [selectedWithdrawalModal, setSelectedWithdrawalModal] = useState<WithdrawalRequestRecord | null>(null);
  const [withdrawalAdminNote, setWithdrawalAdminNote] = useState('');
  const [withdrawalPaymentRef, setWithdrawalPaymentRef] = useState('');
  const [manualPayoutVerified, setManualPayoutVerified] = useState(false);
  const [isProcessingWithdrawal, setIsProcessingWithdrawal] = useState(false);

  // Per-UID Paginated Reseller Transactions for Withdrawal Modal (replaces global walletTransactions listener)
  const [modalResellerTxns, setModalResellerTxns] = useState<WalletTransactionRecord[]>([]);
  const [modalResellerTxnsLoading, setModalResellerTxnsLoading] = useState(false);
  const [modalResellerTxnsLoadingMore, setModalResellerTxnsLoadingMore] = useState(false);
  const [modalResellerTxnsHasMore, setModalResellerTxnsHasMore] = useState(false);
  const [modalResellerTxnsCursor, setModalResellerTxnsCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [modalResellerTxnsError, setModalResellerTxnsError] = useState<string | null>(null);

  const selectedWithdrawalResellerUid = selectedWithdrawalModal?.resellerUid || null;

  useEffect(() => {
    if (!isAdminSessionActive || !selectedWithdrawalResellerUid) {
      setModalResellerTxns([]);
      setModalResellerTxnsCursor(null);
      setModalResellerTxnsHasMore(false);
      setModalResellerTxnsError(null);
      setModalResellerTxnsLoading(false);
      return;
    }

    let cancelled = false;
    setModalResellerTxnsLoading(true);
    setModalResellerTxnsError(null);
    setModalResellerTxnsCursor(null);
    setModalResellerTxnsHasMore(false);

    fetchResellerWalletTransactionsPageForAdmin({
      resellerUid: selectedWithdrawalResellerUid,
      pageSize: 50,
    })
      .then((page) => {
        if (cancelled) return;
        setModalResellerTxns(page.items);
        setModalResellerTxnsHasMore(page.hasMore);
        setModalResellerTxnsCursor(page.nextCursor);
        if (page.quotaBlocked) {
          setModalResellerTxnsError(
            'Firestore দৈনিক রিড সীমা শেষ হওয়ায় লেজার হিস্ট্রি সাময়িকভাবে লোড করা যাচ্ছে না।'
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setModalResellerTxns([]);
          setModalResellerTxnsError('রিসেলারের লেজার হিস্ট্রি লোড করা যায়নি।');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setModalResellerTxnsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isAdminSessionActive, selectedWithdrawalResellerUid]);

  const handleLoadMoreModalResellerTxns = async () => {
    if (
      !selectedWithdrawalResellerUid ||
      !modalResellerTxnsCursor ||
      !modalResellerTxnsHasMore ||
      modalResellerTxnsLoadingMore
    ) {
      return;
    }
    setModalResellerTxnsLoadingMore(true);
    try {
      const page = await fetchResellerWalletTransactionsPageForAdmin({
        resellerUid: selectedWithdrawalResellerUid,
        pageSize: 50,
        cursorDoc: modalResellerTxnsCursor,
      });
      setModalResellerTxns((prev) => {
        const merged = new Map<string, WalletTransactionRecord>();
        for (const item of prev) merged.set(item.transactionId, item);
        for (const item of page.items) merged.set(item.transactionId, item);
        return Array.from(merged.values()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
      });
      setModalResellerTxnsHasMore(page.hasMore);
      setModalResellerTxnsCursor(page.nextCursor);
    } catch {
      setModalResellerTxnsError('পরবর্তী পেজ লোড করতে সমস্যা হয়েছে।');
    } finally {
      setModalResellerTxnsLoadingMore(false);
    }
  };

  // Reviews Tab State
  const [reviewFilter, setReviewFilter] = useState<'all' | ReviewModerationStatus>('all');
  const [reviewSentimentFilter, setReviewSentimentFilter] = useState<'all' | 'positive' | 'negative'>('all');
  const [reviewProductFilter, setReviewProductFilter] = useState<string>('ALL');
  const [reviewRatingFilter, setReviewRatingFilter] = useState<string>('ALL');
  const [reviewReportedOnly, setReviewReportedOnly] = useState<boolean>(false);
  const [moderationNotesMap, setModerationNotesMap] = useState<Record<string, string>>({});

  // Support Tickets Tab State
  const [ticketStatusFilter, setTicketStatusFilter] = useState<'all' | SupportTicketStatus>('all');
  const [ticketCategoryFilter, setTicketCategoryFilter] = useState<string>('all');
  const [ticketSearch, setTicketSearch] = useState<string>('');
  const [selectedTicketModal, setSelectedTicketModal] = useState<SupportTicketRecord | null>(null);
  const [ticketReplyDraft, setTicketReplyDraft] = useState('');
  const [ticketNextStatus, setTicketNextStatus] = useState<SupportTicketStatus>('in_progress');
  const [ticketNextPriority, setTicketNextPriority] = useState<SupportTicketPriority>('normal');
  const [ticketAssignedStaffEmail, setTicketAssignedStaffEmail] = useState<string>('');
  const [adminModalMessages, setAdminModalMessages] = useState<SupportTicketMessageItem[]>([]);
  const [internalNotesMap, setInternalNotesMap] = useState<
    Record<string, SupportTicketInternalNoteRecord>
  >({});
  const [ticketInternalNoteDraft, setTicketInternalNoteDraft] = useState<string>('');
  const [isUpdatingTicket, setIsUpdatingTicket] = useState(false);

  // Keep latest ticket snapshot in ref so unrelated updates to `supportTickets` never re-subscribe messages
  const supportTicketsRef = useRef<SupportTicketRecord[]>(supportTickets);
  supportTicketsRef.current = supportTickets;
  const selectedTicketModalRef = useRef<SupportTicketRecord | null>(selectedTicketModal);
  selectedTicketModalRef.current = selectedTicketModal;
  const selectedTicketId = selectedTicketModal?.ticketId || null;

  // Subscribe to real-time subcollection messages ONLY when the selected Ticket ID changes
  useEffect(() => {
    if (!adminAuth.isAuthorizedAdmin || adminAuth.isCheckingAdmin || !selectedTicketId) {
      setAdminModalMessages([]);
      return;
    }
    const latestTicket =
      supportTicketsRef.current.find((t) => t.ticketId === selectedTicketId) ||
      selectedTicketModalRef.current;
    if (!latestTicket) {
      setAdminModalMessages([]);
      return;
    }
    if (latestTicket.adminUnread) {
      void adminMarkSupportTicketRead(latestTicket.ticketId);
    }
    const unsub = subscribeToSupportTicketMessages(latestTicket, (msgs) => {
      setAdminModalMessages(msgs);
    });
    return () => unsub();
  }, [
    adminAuth.isAuthorizedAdmin,
    adminAuth.isCheckingAdmin,
    selectedTicketId,
  ]);

  // Policies & Site Content Tab State
  const [siteContentDraft, setSiteContentDraft] = useState<SiteContentRecord | null>(null);
  const [revisionSummaryInput, setRevisionSummaryInput] = useState('');
  const [showPolicyPreview, setShowPolicyPreview] = useState(false);
  const [isSavingSiteContent, setIsSavingSiteContent] = useState(false);
  const [isUploadingSiteLogo, setIsUploadingSiteLogo] = useState(false);

  useEffect(() => {
    if (siteContent && !siteContentDraft) {
      setSiteContentDraft(siteContent);
    }
  }, [siteContent, siteContentDraft]);

  // Audit Logs Filter State
  const [auditSearch, setAuditSearch] = useState('');

  // Computed Overview Metrics (Filtered by Date Range where applicable)
  const overviewMetrics = useMemo(() => {
    const now = Date.now();
    const cutoffMs =
      overviewDateFilter === 'today'
        ? now - 24 * 3600 * 1000
        : overviewDateFilter === '7d'
          ? now - 7 * 24 * 3600 * 1000
          : overviewDateFilter === '30d'
            ? now - 30 * 24 * 3600 * 1000
            : 0;

    const filteredOrders =
      cutoffMs > 0
        ? orders.filter((o) => new Date(o.createdAt).getTime() >= cutoffMs)
        : orders;

    const activeUsersCount = users.filter((u) => u.accountStatus === 'active').length;
    const suspendedOrBlockedUsersCount = users.filter(
      (u) => u.accountStatus === 'suspended' || u.accountStatus === 'blocked'
    ).length;

    const publishedProductsCount = products.filter(
      (p) => p.publicationStatus === 'published'
    ).length;
    const unpublishedProductsCount = products.filter(
      (p) => p.publicationStatus !== 'published'
    ).length;

    const pendingOrdersCount = filteredOrders.filter((o) => o.status === 'pending').length;
    const processingOrdersCount = filteredOrders.filter(
      (o) => o.status === 'confirmed' || o.status === 'processing'
    ).length;
    const shippedOrdersCount = filteredOrders.filter((o) => o.status === 'shipped').length;
    const deliveredOrdersCount = filteredOrders.filter(
      (o) => o.status === 'delivered'
    ).length;
    const cancelledOrdersCount = filteredOrders.filter(
      (o) => o.status === 'cancelled'
    ).length;
    const returnedOrdersCount = filteredOrders.filter((o) => o.status === 'returned').length;

    const pendingWithdrawals = withdrawals.filter(
      (w) => w.status === 'pending' || w.status === 'approved' || w.status === 'processing'
    );
    const pendingWithdrawalTotalBdt = pendingWithdrawals.reduce(
      (acc, w) => acc + (w.amountBdt || 0),
      0
    );

    const totalCreditedEarningsBdt = wallets.reduce(
      (acc, w) => acc + (w.totalCreditedEarningsBdt || 0),
      0
    );
    const totalWithdrawnBdt = wallets.reduce(
      (acc, w) => acc + (w.totalWithdrawnBdt || 0),
      0
    );
    const totalAvailableWalletsBdt = wallets.reduce(
      (acc, w) => acc + (w.availableBalanceBdt || 0),
      0
    );

    const unsettledDeliveredOrders = orders.filter(
      (o) =>
        o.status === 'delivered' &&
        !o.settlementTransactionId &&
        o.returnRequestStatus !== 'requested' &&
        o.returnRequestStatus !== 'approved' &&
        o.potentialGrossMarginBdt > 0
    );
    const awaitingSettlementTotalBdt = unsettledDeliveredOrders.reduce(
      (acc, o) => acc + o.potentialGrossMarginBdt,
      0
    );

    return {
      totalUsers: users.length,
      activeUsersCount,
      suspendedOrBlockedUsersCount,
      totalProducts: products.length,
      publishedProductsCount,
      unpublishedProductsCount,
      totalOrdersInPeriod: filteredOrders.length,
      pendingOrdersCount,
      processingOrdersCount,
      shippedOrdersCount,
      deliveredOrdersCount,
      cancelledOrdersCount,
      returnedOrdersCount,
      pendingWithdrawalsCount: pendingWithdrawals.length,
      pendingWithdrawalTotalBdt,
      totalCreditedEarningsBdt,
      totalWithdrawnBdt,
      totalAvailableWalletsBdt,
      unsettledDeliveredOrdersCount: unsettledDeliveredOrders.length,
      awaitingSettlementTotalBdt,
    };
  }, [overviewDateFilter, orders, users, products, withdrawals, wallets]);

  // Open Order Modal handler
  const handleOpenOrderModal = (order: OrderRecord) => {
    setSelectedOrderModal(order);
    setOrderModalForm({
      newStatus: order.status,
      paymentStatus: order.paymentStatus,
      courierName: order.courierName || '',
      trackingNumber: order.trackingNumber || '',
      trackingUrl: order.trackingUrl || '',
      adminInternalNotes: order.adminInternalNotes || '',
      historyNoteBn: '',
    });
    setLoadingOrderHistory(true);
    fetchOrderStatusHistoryForAdmin(order.orderId)
      .then((evts) => setSelectedOrderHistory(evts))
      .catch(() => setSelectedOrderHistory([]))
      .finally(() => setLoadingOrderHistory(false));
  };

  // Product Gallery Multi-Image Upload Handler (Up to 15 Images)
  const handleSelectGalleryImages = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const fileList = Array.from(files);
    const currentCount = productForm.images.length;
    const remainingSlots = 15 - currentCount;

    if (remainingSlots <= 0) {
      showFeedback('error', 'সর্বোচ্চ ১৫টি ছবি ইতিমধ্যে যুক্ত করা হয়েছে।');
      e.target.value = '';
      return;
    }

    const filesToUpload = fileList.slice(0, remainingSlots);
    if (fileList.length > remainingSlots) {
      showFeedback(
        'error',
        `সর্বোচ্চ ১৫টি ছবি রাখা যাবে। প্রথম ${remainingSlots}টি ছবি নেওয়া হচ্ছে।`
      );
    }

    setIsProcessingImages(true);
    setImageUploadProgress(10);

    const uploadedUrls: string[] = [];
    try {
      for (let i = 0; i < filesToUpload.length; i++) {
        const file = filesToUpload[i];
        const progressPercent = Math.round(
          15 + ((i + 1) / filesToUpload.length) * 80
        );
        setImageUploadProgress(progressPercent);

        const targetId = productForm.id || `prod-${Date.now()}-${i}`;
        const url = await uploadAdminImageAsset({
          file,
          folder: 'products',
          targetId,
        });
        if (url) {
          uploadedUrls.push(url);
        }
      }

      setProductForm((prev) => ({
        ...prev,
        images: [...prev.images, ...uploadedUrls].slice(0, 15),
      }));

      showFeedback(
        'success',
        `${uploadedUrls.length}টি ছবি সফলভাবে গ্যালারি থেকে যুক্ত ও অপ্টিমাইজ করা হয়েছে।`
      );
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'ছবি প্রসেসিংয়ে সমস্যা হয়েছে।'
      );
    } finally {
      setIsProcessingImages(false);
      setImageUploadProgress(null);
      if (productGalleryInputRef.current) {
        productGalleryInputRef.current.value = '';
      }
      e.target.value = '';
    }
  };

  const handleSetCoverImage = (index: number) => {
    if (index === 0 || index >= productForm.images.length) return;
    setProductForm((prev) => {
      const selected = prev.images[index];
      const rest = prev.images.filter((_, i) => i !== index);
      return {
        ...prev,
        images: [selected, ...rest],
      };
    });
    showFeedback('success', 'কভার ছবি সফলভাবে নির্ধারণ করা হয়েছে।');
  };

  const handleRemoveImage = (index: number) => {
    setProductForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
  };

  const toggleSize = (sizeStr: string) => {
    const trimmed = sizeStr.trim();
    if (!trimmed) return;
    setProductForm((prev) => {
      const exists = prev.sizes.includes(trimmed);
      return {
        ...prev,
        sizes: exists
          ? prev.sizes.filter((s) => s !== trimmed)
          : [...prev.sizes, trimmed],
      };
    });
  };

  const handleAddCustomSize = () => {
    const val = customSizeInput.trim();
    if (!val) return;
    if (!productForm.sizes.includes(val)) {
      setProductForm((prev) => ({ ...prev, sizes: [...prev.sizes, val] }));
    }
    setCustomSizeInput('');
  };

  const toggleColor = (colorName: string) => {
    const trimmed = colorName.trim();
    if (!trimmed) return;
    setProductForm((prev) => {
      const exists = prev.colors.includes(trimmed);
      return {
        ...prev,
        colors: exists
          ? prev.colors.filter((c) => c !== trimmed)
          : [...prev.colors, trimmed],
      };
    });
  };

  const handleAddCustomColor = () => {
    const val = customColorInput.trim();
    if (!val) return;
    if (!productForm.colors.includes(val)) {
      setProductForm((prev) => ({ ...prev, colors: [...prev.colors, val] }));
    }
    setCustomColorInput('');
  };

  const openNewProduct = () => {
    setPublishProgress(null);
    setPublishErrorMsg(null);
    let savedDraft: Partial<typeof productForm> | null = null;
    try {
      const raw = window.localStorage.getItem('alfatiha_admin_product_draft_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && typeof parsed.name === 'string' && parsed.name.trim()) {
          savedDraft = parsed;
        }
      }
    } catch {
      // Ignore draft parse errors
    }

    setProductForm({
      id: '',
      sku: savedDraft?.sku || `AF-${Math.floor(1000 + Math.random() * 9000)}`,
      name: savedDraft?.name || '',
      bengaliSubtitle: savedDraft?.bengaliSubtitle || '',
      description: savedDraft?.description || '',
      images: [],
      category: savedDraft?.category || 'Electronics',
      subcategory: savedDraft?.subcategory || 'General',
      resellerBasePriceBdt: savedDraft?.resellerBasePriceBdt ?? 500,
      suggestedCustomerPriceBdt: savedDraft?.suggestedCustomerPriceBdt ?? 750,
      sizes: Array.isArray(savedDraft?.sizes) ? savedDraft.sizes : [],
      colors: Array.isArray(savedDraft?.colors) ? savedDraft.colors : [],
      stockStatus: savedDraft?.stockStatus || 'in_stock',
      stockQuantity: savedDraft?.stockQuantity ?? 25,
      publicationStatus: savedDraft?.publicationStatus || 'published',
      featured: savedDraft?.featured ?? true,
      adminRating:
        typeof savedDraft?.adminRating === 'number' &&
        savedDraft.adminRating >= 1 &&
        savedDraft.adminRating <= 5
          ? Math.round(savedDraft.adminRating)
          : 5,
      resellerInstructions: savedDraft?.resellerInstructions || '',
      existingCreatedAt: undefined,
    });
    setIsEditingProduct(true);
  };

  const openEditProduct = (p: ProductItem) => {
    setPublishProgress(null);
    setPublishErrorMsg(null);
    const rawImgs = [p.mainImage, ...(p.additionalImages || [])]
      .filter(Boolean)
      .filter((s) => typeof s === 'string' && s.length >= 5);
    const uniqueImgs = Array.from(new Set(rawImgs)).slice(0, 15);

    const initialSizes = (p.availableSizes || []).filter(
      (s) =>
        s &&
        s.toLowerCase() !== 'default' &&
        s.toLowerCase() !== 'standard' &&
        s.toLowerCase() !== 'n/a'
    );
    const initialColors = (p.availableColors || []).filter(
      (c) =>
        c &&
        c.toLowerCase() !== 'default' &&
        c.toLowerCase() !== 'standard' &&
        c.toLowerCase() !== 'n/a'
    );

    setProductForm({
      id: p.id,
      sku: p.sku,
      name: p.name,
      bengaliSubtitle: p.bengaliSubtitle || '',
      description:
        p.description ||
        p.bengaliDescription ||
        p.englishDescription ||
        p.shortDescription ||
        '',
      images: uniqueImgs,
      category: p.category,
      subcategory: p.subcategory || 'General',
      resellerBasePriceBdt: p.resellerBasePriceBdt,
      suggestedCustomerPriceBdt: p.suggestedCustomerPriceBdt,
      sizes: initialSizes,
      colors: initialColors,
      stockStatus: p.stockStatus,
      stockQuantity: p.stockQuantity,
      publicationStatus: p.publicationStatus,
      featured: Boolean(p.featured),
      adminRating:
        typeof p.adminRating === 'number' && p.adminRating >= 1 && p.adminRating <= 5
          ? Math.round(p.adminRating)
          : 5,
      resellerInstructions: p.resellerInstructions || '',
      existingCreatedAt: p.createdAt,
    });
    setIsEditingProduct(true);
  };

  const handleInlineAdminGoogleSignIn = async () => {
    if (isSigningInAdmin) return;
    setIsSigningInAdmin(true);
    try {
      await signInWithGooglePopup();
      const check = await verifyTrustedAdminAccess(true);
      setAdminAuth(check);
      if (check.isAuthorizedAdmin) {
        showFeedback(
          'success',
          `অ্যাডমিন সেশন সফলভাবে যাচাই হয়েছে (${check.adminEmail})। এখন আপনি পণ্য প্রকাশ ও ডাটাবেস পরিবর্তন করতে পারবেন।`
        );
      } else {
        showFeedback(
          'error',
          `আপনি "${check.adminEmail || authSession.email}" অ্যাকাউন্টে লগইন করেছেন, কিন্তু এটি অনুমোদিত সুপার অ্যাডমিন অ্যাকাউন্ট (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) নয়।`
        );
      }
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      showFeedback('error', `${translated.titleBn}: ${translated.messageBn}`);
    } finally {
      setIsSigningInAdmin(false);
    }
  };

  const handleInlineAdminEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSigningInAdmin) return;
    const cleanEmail = adminLoginEmail.trim().toLowerCase();
    if (!cleanEmail || !adminLoginPassword) {
      showFeedback('error', 'অনুগ্রহ করে অ্যাডমিন ইমেইল ও পাসওয়ার্ড দিন।');
      return;
    }
    if (cleanEmail !== BOOTSTRAPPED_OWNER_ADMIN_EMAIL) {
      showFeedback(
        'error',
        `শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন অ্যাকাউন্ট (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) দিয়ে অ্যাডমিন প্যানেলে লগইন করা যাবে।`
      );
      return;
    }
    setIsSigningInAdmin(true);
    try {
      await loginWithEmailPassword(cleanEmail, adminLoginPassword);
      setAdminLoginPassword('');
      const check = await verifyTrustedAdminAccess(true);
      setAdminAuth(check);
      if (check.isAuthorizedAdmin) {
        showFeedback(
          'success',
          `অ্যাডমিন সেশন সফলভাবে যাচাই হয়েছে (${check.adminEmail})। এখন আপনি অ্যাডমিন প্যানেল পরিচালনা করতে পারবেন।`
        );
      } else {
        showFeedback(
          'error',
          `আপনি "${check.adminEmail}" অ্যাকাউন্টে লগইন করেছেন, কিন্তু এটি যাচাইকৃত সুপার অ্যাডমিন অ্যাকাউন্ট (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) নয়।`
        );
      }
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      showFeedback('error', `${translated.titleBn}: ${translated.messageBn}`);
    } finally {
      setIsSigningInAdmin(false);
    }
  };

  const handleSaveProduct = async () => {
    if (isSavingProduct || isProcessingImages) {
      return;
    }

    setPublishErrorMsg(null);
    const cleanName = productForm.name.trim();
    if (cleanName.length < 2) {
      const msg = 'পণ্যের নাম কমপক্ষে ২ অক্ষরের হতে হবে।';
      setPublishErrorMsg(msg);
      showFeedback('error', msg);
      return;
    }
    if (productForm.images.length === 0) {
      const msg =
        'অনুগ্রহ করে মোবাইল গ্যালারি বা ফাইল থেকে পণ্যের অন্তত ১টি ছবি নির্বাচন করুন।';
      setPublishErrorMsg(msg);
      showFeedback('error', msg);
      return;
    }
    const cleanDesc = productForm.description.trim();
    if (cleanDesc.length < 2) {
      const msg = 'পণ্যের বিবরণ লিখুন (কমপক্ষে ২ অক্ষরের বিবরণ দিন)।';
      setPublishErrorMsg(msg);
      showFeedback('error', msg);
      return;
    }
    const basePrice = Math.round(Number(productForm.resellerBasePriceBdt));
    const suggestedPrice = Math.round(
      Number(productForm.suggestedCustomerPriceBdt)
    );
    if (!Number.isFinite(basePrice) || basePrice <= 0) {
      const msg = 'রিসেলার বেস প্রাইস (৳) শূন্যের বেশি হতে হবে।';
      setPublishErrorMsg(msg);
      showFeedback('error', msg);
      return;
    }
    if (!Number.isFinite(suggestedPrice) || suggestedPrice < basePrice) {
      const msg = `প্রস্তাবিত কাস্টমার বিক্রয়মূল্য (৳${suggestedPrice}) রিসেলার বেস প্রাইসের (৳${basePrice}) সমান বা বেশি হতে হবে।`;
      setPublishErrorMsg(msg);
      showFeedback('error', msg);
      return;
    }

    setIsSavingProduct(true);
    try {
      const saved = await adminSaveProduct(
        {
          id: productForm.id || undefined,
          sku: productForm.sku,
          name: cleanName,
          bengaliSubtitle: productForm.bengaliSubtitle,
          description: cleanDesc,
          mainImage: productForm.images[0],
          additionalImages: productForm.images.slice(1),
          category: productForm.category,
          subcategory: productForm.subcategory,
          resellerBasePriceBdt: basePrice,
          suggestedCustomerPriceBdt: suggestedPrice,
          availableSizes: productForm.sizes,
          availableColors: productForm.colors,
          stockStatus: productForm.stockStatus,
          stockQuantity: productForm.stockQuantity,
          publicationStatus: productForm.publicationStatus,
          featured: productForm.featured,
          adminRating: productForm.adminRating,
          resellerInstructions: productForm.resellerInstructions.trim(),
          published: productForm.publicationStatus === 'published',
          isSampleDemo: false,
          existingCreatedAt: productForm.existingCreatedAt,
        },
        {
          onProgressStage: (evt) => {
            setPublishProgress(evt);
          },
        }
      );

      try {
        window.localStorage.removeItem('alfatiha_admin_product_draft_v1');
      } catch {
        // Ignore
      }

      setProducts((prev) => {
        const idx = prev.findIndex((p) => p.id === saved.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = saved;
          return updated;
        }
        return [saved, ...prev];
      });

      setProductReadState('ready');
      setProductReadErrorMsg(null);
      setPublishErrorMsg(null);
      setIsEditingProduct(false);
      setPublishProgress(null);
      showFeedback(
        'success',
        productForm.id
          ? `পণ্যটি ("${saved.name}") সফলভাবে হালনাগাদ ও ডাটাবেসে যাচাইকৃতভাবে সংরক্ষিত হয়েছে।`
          : `নতুন পণ্যটি ("${saved.name}", SKU: ${saved.sku}) সফলভাবে প্রকাশিত ও ক্যাটালগে যুক্ত হয়েছে!`
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'পণ্য সংরক্ষণ ব্যর্থ হয়েছে।';
      setPublishProgress((prev) =>
        prev
          ? {
              ...prev,
              stage: 'failed',
              labelEn: 'Publishing failed — Ready to retry',
              labelBn: 'প্রকাশনা সম্পন্ন হয়নি — নিচের বাটনে পুনরায় চেষ্টা করুন',
            }
          : null
      );
      setPublishErrorMsg(message);
      showFeedback('error', message, () => {
        void handleSaveProduct();
      });
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleQuickUpdateProduct = async (
    product: ProductItem,
    patch: {
      stockQuantity?: number;
      stockStatus?: ProductStockStatus;
      publicationStatus?: ProductPublicationStatus;
    }
  ) => {
    if (quickUpdatingProductIds[product.id]) return;
    const previousProduct = { ...product };
    const nextStockQty =
      patch.stockQuantity !== undefined
        ? Math.max(0, Math.min(100000, Math.round(Number(patch.stockQuantity) || 0)))
        : product.stockQuantity;
    const nextStockStatus: ProductStockStatus =
      patch.stockStatus !== undefined
        ? patch.stockStatus
        : nextStockQty === 0
          ? 'out_of_stock'
          : nextStockQty <= 5
            ? 'low_stock'
            : 'in_stock';
    const nextPubStatus: ProductPublicationStatus =
      patch.publicationStatus !== undefined
        ? patch.publicationStatus
        : product.publicationStatus;

    // 1. Optimistic UI update immediately
    setProducts((prev) =>
      prev.map((p) =>
        p.id === product.id
          ? {
              ...p,
              stockQuantity: nextStockQty,
              stockStatus: nextStockStatus,
              publicationStatus: nextPubStatus,
              updatedAt: new Date().toISOString(),
            }
          : p
      )
    );
    setQuickUpdatingProductIds((prev) => ({ ...prev, [product.id]: true }));

    try {
      const saved = await adminQuickUpdateProductFields(product, patch);
      setProducts((prev) =>
        prev.map((p) => (p.id === saved.id ? saved : p))
      );
      showFeedback(
        'success',
        `"${product.name}" দ্রুত হালনাগাদ হয়েছে (স্টক: ${saved.stockQuantity}, স্ট্যাটাস: ${saved.publicationStatus.toUpperCase()})।`
      );
    } catch (err) {
      // Automatic rollback on error
      setProducts((prev) =>
        prev.map((p) => (p.id === previousProduct.id ? previousProduct : p))
      );
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'পণ্যের দ্রুত হালনাগাদ ব্যর্থ হয়েছে।',
        () => {
          void handleQuickUpdateProduct(previousProduct, patch);
        }
      );
    } finally {
      setQuickUpdatingProductIds((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
    }
  };

  const handleQuickOrderStatusChange = async (
    order: OrderRecord,
    nextStatus: OrderLifecycleStatus,
    customHistoryNoteBn?: string
  ) => {
    if (nextStatus === order.status || updatingOrderIds[order.orderId]) return;

    const previousOrder: OrderRecord = { ...order };
    const nextPaymentStatus =
      nextStatus === 'delivered' && order.paymentStatus === 'unpaid_cod'
        ? 'paid'
        : order.paymentStatus;
    const optimisticOrder: OrderRecord = {
      ...order,
      status: nextStatus,
      paymentStatus: nextPaymentStatus,
      cancelRequestStatus:
        nextStatus === 'cancelled' && order.cancelRequestStatus === 'requested'
          ? 'approved'
          : order.cancelRequestStatus,
      returnRequestStatus:
        nextStatus === 'returned' && order.returnRequestStatus === 'requested'
          ? 'approved'
          : order.returnRequestStatus,
      updatedAt: new Date().toISOString(),
    };

    // 1. Optimistic UI update in 0ms
    setOrders((prev) =>
      prev.map((o) => (o.orderId === order.orderId ? optimisticOrder : o))
    );
    if (selectedOrderModal && selectedOrderModal.orderId === order.orderId) {
      setSelectedOrderModal(optimisticOrder);
    }
    setUpdatingOrderIds((prev) => ({ ...prev, [order.orderId]: true }));

    try {
      const savedOrder = await adminUpdateOrderStatusAndDetails({
        order: previousOrder,
        newStatus: nextStatus,
        paymentStatus: nextPaymentStatus,
        courierName: previousOrder.courierName,
        trackingNumber: previousOrder.trackingNumber,
        trackingUrl: previousOrder.trackingUrl,
        adminInternalNotes: previousOrder.adminInternalNotes,
        historyNoteBn:
          customHistoryNoteBn ||
          `অ্যাডমিন প্যানেল থেকে দ্রুত স্ট্যাটাস পরিবর্তন: "${previousOrder.status}" → "${nextStatus}"`,
      });
      setOrders((prev) =>
        prev.map((o) => (o.orderId === savedOrder.orderId ? savedOrder : o))
      );
      showFeedback(
        'success',
        `অর্ডার #${order.orderId} স্ট্যাটাস তাৎক্ষণিক "${nextStatus.toUpperCase()}" হিসেবে আপডেট হয়েছে।`
      );
    } catch (err) {
      // Automatic state rollback on failure
      setOrders((prev) =>
        prev.map((o) => (o.orderId === previousOrder.orderId ? previousOrder : o))
      );
      if (selectedOrderModal && selectedOrderModal.orderId === previousOrder.orderId) {
        setSelectedOrderModal(previousOrder);
      }
      showFeedback(
        'error',
        err instanceof Error
          ? err.message
          : `অর্ডার #${order.orderId} স্ট্যাটাস আপডেট ব্যর্থ হয়েছে। পূর্বের অবস্থা ফিরিয়ে আনা হয়েছে।`,
        () => {
          void handleQuickOrderStatusChange(previousOrder, nextStatus, customHistoryNoteBn);
        }
      );
    } finally {
      setUpdatingOrderIds((prev) => {
        const next = { ...prev };
        delete next[order.orderId];
        return next;
      });
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!productToDelete) return;
    const targetProduct = productToDelete;
    const previousProducts = [...products];

    // 1. Optimistically close confirmation modal and remove product from list immediately
    setProductToDelete(null);
    setIsDeletingProduct(true);
    setProducts((prev) => prev.filter((p) => p.id !== targetProduct.id));

    try {
      await adminDeleteProduct(targetProduct);
      showFeedback(
        'success',
        `"${targetProduct.name}" সফলভাবে ডাটাবেস থেকে মুছে ফেলা হয়েছে। গ্রাহকের পূর্ববর্তী অর্ডারের স্ন্যাপশট অক্ষুণ্ণ থাকবে।`
      );
    } catch (err) {
      // Automatic rollback if Firestore deletion fails
      setProducts(previousProducts);
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'পণ্য মুছে ফেলতে সমস্যা হয়েছে। পণ্যটি পুনরায় তালিকায় ফিরিয়ে আনা হয়েছে।',
        () => {
          setProductToDelete(targetProduct);
        },
        'পুনরায় চেষ্টা করুন (Retry Delete)'
      );
    } finally {
      setIsDeletingProduct(false);
    }
  };

  // Banner File Upload Handler
  const handleUploadBannerImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBannerUploadProgress(5);
    try {
      const targetId = bannerForm.id || `banner-${Date.now()}`;
      const uploadedUrl = await uploadAdminImageAsset({
        file,
        folder: 'banners',
        targetId,
        onProgress: (pct) => setBannerUploadProgress(pct),
      });
      setBannerForm((prev) => ({
        ...prev,
        imageUrl: uploadedUrl,
      }));
      showFeedback('success', 'ব্যানার ইমেজ সফলভাবে আপলোড ও প্রিভিউয়ের জন্য প্রস্তুত করা হয়েছে।');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'ব্যানার ছবি আপলোড সম্পন্ন হয়নি।'
      );
    } finally {
      setBannerUploadProgress(null);
      e.target.value = '';
    }
  };

  // Filtered Lists for Active Modules
  const filteredUsers = users.filter((u) => {
    if (userStatusFilter !== 'all' && u.accountStatus !== userStatusFilter) {
      return false;
    }
    if (!userSearch.trim()) return true;
    const q = userSearch.trim().toLowerCase();
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.mobileNumber.toLowerCase().includes(q) ||
      u.uid.toLowerCase().includes(q)
    );
  });

  const filteredProducts = products.filter((p) => {
    if (productCategoryFilter !== 'All' && p.category !== productCategoryFilter) {
      return false;
    }
    if (productPubFilter !== 'all' && p.publicationStatus !== productPubFilter) {
      return false;
    }
    if (!productSearch.trim()) return true;
    const q = productSearch.trim().toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.subcategory.toLowerCase().includes(q)
    );
  });

  const filteredOrders = orders.filter((o) => {
    if (orderStatusFilter === 'cancel_requested') {
      if (o.cancelRequestStatus !== 'requested') return false;
    } else if (orderStatusFilter === 'return_requested') {
      if (o.returnRequestStatus !== 'requested') return false;
    } else if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) {
      return false;
    }
    if (orderZoneFilter !== 'all' && o.deliveryZone !== orderZoneFilter) {
      return false;
    }
    if (!orderSearch.trim()) return true;
    const q = orderSearch.trim().toLowerCase();
    const resellerLabel = (o.resellerName || o.ownerName || '').toLowerCase();
    const thanaLabel = (o.customerThana || o.area || '').toLowerCase();
    const districtLabel = (o.district || '').toLowerCase();
    const cartMatch = (o.cartItems || []).some(
      (ci) =>
        ci.productName.toLowerCase().includes(q) ||
        ci.productSku.toLowerCase().includes(q)
    );
    return (
      o.orderId.toLowerCase().includes(q) ||
      o.customerFullName.toLowerCase().includes(q) ||
      o.customerMobile.toLowerCase().includes(q) ||
      o.ownerEmail.toLowerCase().includes(q) ||
      o.ownerUid.toLowerCase().includes(q) ||
      resellerLabel.includes(q) ||
      thanaLabel.includes(q) ||
      districtLabel.includes(q) ||
      o.productNameSnapshot.toLowerCase().includes(q) ||
      cartMatch
    );
  });

  const filteredWithdrawals = withdrawals.filter((w) => {
    if (withdrawalStatusFilter !== 'all' && w.status !== withdrawalStatusFilter) {
      return false;
    }
    if (!withdrawalSearch.trim()) return true;
    const q = withdrawalSearch.trim().toLowerCase();
    return (
      w.requestId.toLowerCase().includes(q) ||
      w.resellerUid.toLowerCase().includes(q) ||
      w.resellerName.toLowerCase().includes(q) ||
      w.resellerEmail.toLowerCase().includes(q) ||
      w.recipientMobile.toLowerCase().includes(q)
    );
  });

  const filteredReviews = reviews.filter((r) => {
    if (reviewFilter !== 'all' && r.moderationStatus !== reviewFilter) return false;
    if (reviewSentimentFilter === 'positive' && r.rating < 4) return false;
    if (reviewSentimentFilter === 'negative' && r.rating >= 4) return false;
    if (reviewProductFilter !== 'ALL' && r.productId !== reviewProductFilter)
      return false;
    if (
      reviewRatingFilter !== 'ALL' &&
      Number(r.rating) !== Number(reviewRatingFilter)
    )
      return false;
    if (reviewReportedOnly && !r.isReported) return false;
    return true;
  });

  const filteredTickets = supportTickets.filter((t) => {
    if (ticketStatusFilter !== 'all' && t.status !== ticketStatusFilter)
      return false;
    if (ticketCategoryFilter !== 'all' && t.category !== ticketCategoryFilter)
      return false;
    if (!ticketSearch.trim()) return true;
    const q = ticketSearch.trim().toLowerCase();
    return (
      t.ticketId.toLowerCase().includes(q) ||
      t.subject.toLowerCase().includes(q) ||
      t.resellerEmail.toLowerCase().includes(q) ||
      t.resellerName.toLowerCase().includes(q) ||
      t.resellerUid.toLowerCase().includes(q) ||
      (t.userId || '').toLowerCase().includes(q) ||
      (t.orderId || '').toLowerCase().includes(q)
    );
  });

  const filteredAuditLogs = auditLogs.filter((l) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.trim().toLowerCase();
    return (
      l.actionType.toLowerCase().includes(q) ||
      l.summaryBn.toLowerCase().includes(q) ||
      l.targetId.toLowerCase().includes(q) ||
      l.adminEmail.toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-[#FFFDF9] flex flex-col">
      {/* Top Admin Command Bar */}
      <div className="bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
              className="lg:hidden p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              aria-label="অ্যাডমিন মেনু টগল করুন"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="w-10 h-10 rounded-xl bg-orange-600 text-white border border-amber-300/60 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-[11px] text-amber-300 font-semibold">
                <span>AL FATIHA ADMIN PANEL</span>
                <span aria-hidden="true">·</span>
                <span>
                  {adminAuth.isCheckingAdmin
                    ? 'Verifying Firebase Session...'
                    : adminAuth.isAuthorizedAdmin
                      ? `Verified Admin (${adminAuth.verificationMethod})`
                      : authSession.isAuthenticated
                        ? 'Admin Role Missing'
                        : 'Unauthenticated (Sign-In Required for Writes)'}
                </span>
              </div>
              <h1 className="font-display text-base sm:text-xl font-bold tracking-tight">
                {isBanglaEnabled
                  ? 'অ্যাডমিন প্যানেল ও ওয়েবসাইট ম্যানেজমেন্ট'
                  : 'Admin Panel & Website Management'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span
              className={`hidden md:inline-block font-mono px-2.5 py-1 rounded-lg border ${
                adminAuth.isAuthorizedAdmin
                  ? 'bg-emerald-900/50 text-emerald-100 border-emerald-400/40'
                  : 'bg-amber-500/20 text-amber-200 border-amber-400/50'
              }`}
            >
              {adminAuth.isAuthorizedAdmin
                ? adminAuth.adminEmail
                : authSession.email
                  ? `${authSession.email} (Non-Admin)`
                  : 'Not Signed In'}
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !isBanglaEnabled;
                setIsBanglaEnabled(next);
                try {
                  window.localStorage.setItem('alfatiha_lang_bn_enabled', String(next));
                  window.dispatchEvent(new CustomEvent('alfatiha-language-change', { detail: next }));
                } catch {
                  // Ignore storage errors
                }
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 font-semibold transition-colors"
            >
              {isBanglaEnabled ? 'বাংলা' : 'English'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isBanglaEnabled ? 'পাবলিক স্টোরফ্রন্ট দেখুন' : 'View Storefront'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Strict Route Gate: Block all Admin Workspace UI when unverified or unauthorized */}
      {adminAuth.isCheckingAdmin ? (
        <div className="max-w-xl w-full mx-auto flex-1 flex flex-col items-center justify-center p-6 text-center">
          <div className="p-8 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-4 w-full">
            <Loader2 className="w-8 h-8 text-[#064E3B] animate-spin mx-auto" />
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
              সুপার অ্যাডমিন সেশন যাচাই করা হচ্ছে...
            </h2>
            <p className="text-xs text-slate-600">
              Firebase Authentication ও সার্ভার-সাইড অনুমোদন পরীক্ষা করা হচ্ছে। অনুগ্রহ করে অপেক্ষা করুন।
            </p>
          </div>
        </div>
      ) : !adminAuth.isAuthorizedAdmin ? (
        <div className="max-w-2xl w-full mx-auto flex-1 flex flex-col justify-center p-4 sm:p-6 space-y-4">
          {feedbackBanner && (
            <div
              role="status"
              className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm ${
                feedbackBanner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-rose-50 border-rose-300 text-rose-950'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {feedbackBanner.type === 'success' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
                )}
                <span className="font-medium leading-relaxed">
                  {feedbackBanner.message}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackBanner(null)}
                className="p-1 rounded hover:bg-black/5 self-end sm:self-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="p-5 sm:p-6 rounded-2xl border-2 border-amber-400 bg-amber-50/95 text-slate-900 space-y-5 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div className="space-y-1.5 text-xs sm:text-sm">
                  <h2 className="font-bold text-amber-950 text-base sm:text-lg">
                    {authSession.isAuthenticated
                      ? `অ্যাডমিন প্রবেশাধিকার সংরক্ষিত (Access Restricted: ${authSession.email})`
                      : 'সুপার অ্যাডমিন লগইন প্রয়োজন (Super Admin Authentication)'}
                  </h2>
                  <p className="text-amber-900 leading-relaxed">
                    {authSession.isAuthenticated
                      ? `আপনি বর্তমানে "${authSession.email}" অ্যাকাউন্টে লগইন আছেন, যা সাধারণ ইউজার/রিসেলার অ্যাকাউন্ট। শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) অ্যাডমিন প্যানেলে প্রবেশ করতে পারবেন।`
                      : `অ্যাডমিন প্যানেলে প্রবেশের জন্য শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন অ্যাকাউন্ট (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) দিয়ে ভেরিফাইড Firebase সাইন-ইন আবশ্যক।`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isSigningInAdmin}
                  onClick={handleInlineAdminGoogleSignIn}
                  className="px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0 shadow-xs disabled:opacity-50"
                >
                  {isSigningInAdmin ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>Google দিয়ে সুপার অ্যাডমিন সাইন-ইন</span>
                </button>
              </div>
            </div>

            <form
              onSubmit={handleInlineAdminEmailSignIn}
              className="pt-4 border-t border-amber-200/80 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs"
            >
              <input
                type="email"
                value={adminLoginEmail}
                onChange={(e) => setAdminLoginEmail(e.target.value)}
                placeholder="সুপার অ্যাডমিন ইমেইল (smhasibur01324@gmail.com)"
                className="px-3.5 py-2.5 rounded-xl border border-amber-300 bg-white text-slate-900 font-mono"
              />
              <input
                type="password"
                value={adminLoginPassword}
                onChange={(e) => setAdminLoginPassword(e.target.value)}
                placeholder="ভেরিফাইড পাসওয়ার্ড লিখুন"
                className="px-3.5 py-2.5 rounded-xl border border-amber-300 bg-white text-slate-900"
              />
              <button
                type="submit"
                disabled={isSigningInAdmin}
                className="px-4 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSigningInAdmin ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>ইমেইল ও পাসওয়ার্ড দিয়ে লগইন</span>
              </button>
            </form>

            <div className="pt-2 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-semibold inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>পাবলিক স্টোরফ্রন্টে ফিরে যান</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Main Layout with Collapsible Sidebar */}
          <div className="max-w-[1440px] w-full mx-auto flex-1 flex flex-col lg:flex-row">
        {/* Desktop Collapsible Sidebar & Mobile Drawer */}
        <aside
          className={`${
            isMobileSidebarOpen ? 'block' : 'hidden'
          } lg:block bg-white border-b lg:border-b-0 lg:border-r border-slate-200 shrink-0 transition-all ${
            isSidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
          }`}
        >
          <div className="p-3 border-b border-slate-100 hidden lg:flex items-center justify-between">
            {!isSidebarCollapsed && (
              <span className="text-xs font-bold text-slate-500 px-2">
                {isBanglaEnabled
                  ? `ম্যানেজমেন্ট মডিউল (${ADMIN_TABS.length})`
                  : `Management Modules (${ADMIN_TABS.length})`}
              </span>
            )}
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 ml-auto"
              title={isSidebarCollapsed ? 'সাইডবার বড় করুন' : 'সাইডবার ছোট করুন'}
            >
              {isSidebarCollapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          </div>

          <nav className="p-2 space-y-1">
            {ADMIN_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const isOrdersTab = tab.id === 'orders';
              const activeOrderBadgeCount =
                newOrderAlertCount > 0
                  ? newOrderAlertCount
                  : orders.filter((o) => o.status === 'confirmed' || o.status === 'pending').length;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id === 'orders') {
                      setNewOrderAlertCount(0);
                    }
                    setIsMobileSidebarOpen(false);
                    setFeedbackBanner(null);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!isSidebarCollapsed && (
                      <div className="text-left truncate">
                        <div className="truncate">
                          {isBanglaEnabled ? tab.labelBn : tab.labelEn}
                        </div>
                      </div>
                    )}
                  </div>
                  {isOrdersTab && activeOrderBadgeCount > 0 && !isSidebarCollapsed && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                        newOrderAlertCount > 0
                          ? 'bg-orange-500 text-white animate-pulse'
                          : isActive
                            ? 'bg-amber-300 text-slate-900'
                            : 'bg-emerald-100 text-emerald-900'
                      }`}
                    >
                      {newOrderAlertCount > 0 ? `+${newOrderAlertCount} নতুন` : activeOrderBadgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Main Content Workspace */}
        <div className="flex-1 min-w-0 p-4 sm:p-6 space-y-6">

          {/* Feedback Banner */}
          {feedbackBanner && (
            <div
              role="status"
              className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm ${
                feedbackBanner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-rose-50 border-rose-300 text-rose-950'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {feedbackBanner.type === 'success' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
                )}
                <span className="font-medium leading-relaxed">
                  {feedbackBanner.message}
                </span>
              </div>
              <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                {feedbackBanner.retryAction && (
                  <button
                    type="button"
                    onClick={() => {
                      const fn = feedbackBanner.retryAction;
                      setFeedbackBanner(null);
                      if (fn) fn();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{feedbackBanner.retryLabelBn || 'পুনরায় চেষ্টা করুন (Retry)'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFeedbackBanner(null)}
                  className="p-1 rounded hover:bg-black/5"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    ০১. অ্যাডমিন ড্যাশবোর্ড ওভারভিউ (Live Firebase Metrics)
                  </h2>
                  <p className="text-xs text-slate-600">
                    সকল সংখ্যা সরাসরি অনুমোদিত Cloud Firestore কালেকশন থেকে গণনাকৃত — কোনো কাল্পনিক ডেটা নেই।
                  </p>
                </div>

                {/* Date Filter */}
                <div className="flex items-center gap-1 p-1 bg-slate-200/75 rounded-lg self-start">
                  {(
                    [
                      ['all', 'সকল সময় (All)'],
                      ['today', 'আজ (24h)'],
                      ['7d', '৭ দিন'],
                      ['30d', '৩০ দিন'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setOverviewDateFilter(id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                        overviewDateFilter === id
                          ? 'bg-[#064E3B] text-white'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {dataLoading ? (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <div
                      key={n}
                      className="h-24 rounded-xl bg-slate-100 animate-pulse border border-slate-200"
                    />
                  ))}
                </div>
              ) : (
                <>
                  {/* Primary KPI Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
                      <span className="text-xs text-slate-500 font-medium">
                        মোট নিবন্ধিত ইউজার / রিসেলার
                      </span>
                      <div className="font-mono-price text-2xl font-bold text-slate-900 tabular-nums">
                        {overviewMetrics.totalUsers}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        সক্রিয়: {overviewMetrics.activeUsersCount} · স্থগিত/ব্লকড:{' '}
                        {overviewMetrics.suspendedOrBlockedUsersCount}
                      </div>
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
                      <span className="text-xs text-slate-500 font-medium">
                        Firestore প্রোডাক্ট ক্যাটালগ
                      </span>
                      <div className="font-mono-price text-2xl font-bold text-slate-900 tabular-nums">
                        {overviewMetrics.totalProducts}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        প্রকাশিত (Published): {overviewMetrics.publishedProductsCount} · ড্রাফট/আর্কাইভ:{' '}
                        {overviewMetrics.unpublishedProductsCount}
                      </div>
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
                      <span className="text-xs text-slate-500 font-medium">
                        পেন্ডিং উত্তোলন অনুরোধ (Withdrawals)
                      </span>
                      <div className="font-mono-price text-2xl font-bold text-orange-700 tabular-nums">
                        {overviewMetrics.pendingWithdrawalsCount}টি (
                        {formatBdtPrice(overviewMetrics.pendingWithdrawalTotalBdt)})
                      </div>
                      <div className="text-[11px] text-slate-600">
                        পরিশোধিত মোট পেআউট:{' '}
                        {formatBdtPrice(overviewMetrics.totalWithdrawnBdt)}
                      </div>
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
                      <span className="text-xs text-slate-500 font-medium">
                        রিসেলার আর্নিংস ও সেটেলমেন্ট
                      </span>
                      <div className="font-mono-price text-2xl font-bold text-[#064E3B] tabular-nums">
                        {formatBdtPrice(overviewMetrics.totalCreditedEarningsBdt)}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        সেটেলমেন্ট অপেক্ষমাণ ({overviewMetrics.unsettledDeliveredOrdersCount}টি):{' '}
                        {formatBdtPrice(overviewMetrics.awaitingSettlementTotalBdt)}
                      </div>
                    </div>
                  </div>

                  {/* Order Lifecycle Breakdown Strip */}
                  <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-slate-900">
                        অর্ডার স্ট্যাটাস ব্রেকডাউন (মোট অর্ডার: {overviewMetrics.totalOrdersInPeriod})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveTab('orders')}
                        className="text-xs font-semibold text-[#064E3B] hover:underline"
                      >
                        সকল অর্ডার পরিচালনা করুন →
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                      {[
                        {
                          label: 'নতুন / পেন্ডিং',
                          count: overviewMetrics.pendingOrdersCount,
                          tone: 'text-amber-800 bg-amber-50 border-amber-200',
                        },
                        {
                          label: 'প্রসেসিং / কনফার্মড',
                          count: overviewMetrics.processingOrdersCount,
                          tone: 'text-sky-800 bg-sky-50 border-sky-200',
                        },
                        {
                          label: 'কুরিয়ারে প্রেরিত',
                          count: overviewMetrics.shippedOrdersCount,
                          tone: 'text-purple-800 bg-purple-50 border-purple-200',
                        },
                        {
                          label: 'ডেলিভারি সম্পন্ন',
                          count: overviewMetrics.deliveredOrdersCount,
                          tone: 'text-emerald-800 bg-emerald-50 border-emerald-200',
                        },
                        {
                          label: 'বাতিল (Cancelled)',
                          count: overviewMetrics.cancelledOrdersCount,
                          tone: 'text-rose-800 bg-rose-50 border-rose-200',
                        },
                        {
                          label: 'রিটার্নড (Returned)',
                          count: overviewMetrics.returnedOrdersCount,
                          tone: 'text-orange-800 bg-orange-50 border-orange-200',
                        },
                      ].map((item, idx) => (
                        <div
                          key={idx}
                          className={`p-3.5 rounded-xl border ${item.tone} space-y-1`}
                        >
                          <div className="text-xs font-semibold">{item.label}</div>
                          <div className="font-mono-price text-xl font-bold tabular-nums">
                            {item.count}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Recent Orders & Support Activity */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900">
                          সাম্প্রতিক অর্ডার কার্যক্রম (Recent Orders)
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveTab('orders')}
                          className="text-xs font-semibold text-orange-700 hover:underline"
                        >
                          সব দেখুন
                        </button>
                      </div>
                      {orders.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">
                          এখনো কোনো অর্ডার রেকর্ড পাওয়া যায়নি।
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {orders.slice(0, 5).map((o) => (
                            <div
                              key={o.orderId}
                              className="py-2.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-bold text-slate-900">
                                  {o.orderId} · {o.productNameSnapshot}
                                </div>
                                <div className="text-slate-500 truncate">
                                  কাস্টমার: {o.customerFullName} ({o.customerMobile})
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-mono-price font-bold text-[#064E3B]">
                                  {formatBdtPrice(o.customerPayableTotalBdt)}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {o.status}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900">
                          সাম্প্রতিক সাপোর্ট টিকিট (Support Activity)
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveTab('support_tickets')}
                          className="text-xs font-semibold text-orange-700 hover:underline"
                        >
                          সব দেখুন
                        </button>
                      </div>
                      {supportTickets.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">
                          কোনো সাপোর্ট টিকিট জমা পড়েনি।
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {supportTickets.slice(0, 5).map((t) => (
                            <div
                              key={t.ticketId}
                              className="py-2.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 truncate">
                                  {t.subject}
                                </div>
                                <div className="text-slate-500 truncate">
                                  {t.resellerName} ({t.resellerEmail})
                                </div>
                              </div>
                              <span className="text-[11px] font-mono text-slate-600 shrink-0">
                                {t.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: USERS & RESELLER MANAGEMENT */}
          {activeTab === 'users' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    ০২. ইউজার ও রিসেলার ম্যানেজমেন্ট (User & Reseller Directory)
                  </h2>
                  <p className="text-xs text-slate-600">
                    প্রতিটি সাধারণ নিবন্ধিত অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে রিসেলার সুবিধা পায়। স্থগিত (Suspended/Blocked) অ্যাকাউন্ট নতুন অর্ডার বা উত্তোলন করতে পারে না।
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="নাম, ইমেইল, মোবাইল নম্বর বা UID দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-200/75 rounded-lg">
                  {(
                    [
                      ['all', 'সকল ইউজার'],
                      ['active', 'সক্রিয় (Active)'],
                      ['suspended', 'স্থগিত (Suspended)'],
                      ['blocked', 'ব্লকড (Blocked)'],
                    ] as const
                  ).map(([st, label]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setUserStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                        userStatusFilter === st
                          ? 'bg-[#064E3B] text-white'
                          : 'text-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-3 px-4">নাম ও UID</th>
                        <th className="py-3 px-4">ইমেইল ও মোবাইল</th>
                        <th className="py-3 px-4">পদ্ধতি ও ভেরিফিকেশন</th>
                        <th className="py-3 px-4">নিবন্ধনের তারিখ</th>
                        <th className="py-3 px-4">স্ট্যাটাস</th>
                        <th className="py-3 px-4 text-right">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500">
                            কোনো নিবন্ধিত ব্যবহারকারী পাওয়া যায়নি।
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => (
                          <tr key={u.uid} className="hover:bg-slate-50/80">
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900">{u.name}</div>
                              <div className="font-mono text-[11px] text-slate-500">
                                UID: {u.uid.slice(0, 14)}...
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="text-slate-800">{u.email}</div>
                              <div className="font-mono text-slate-500">
                                {u.mobileNumber || 'মোবাইল যুক্ত নয়'}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="text-slate-800 capitalize">
                                পদ্ধতি: {u.registrationMethod}
                              </div>
                              <div
                                className={
                                  u.emailVerified
                                    ? 'text-emerald-700 font-semibold'
                                    : 'text-amber-700'
                                }
                              >
                                {u.emailVerified
                                  ? 'ইমেইল ভেরিফাইড'
                                  : 'ইমেইল আনভেরিফাইড'}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-600">
                              {formatDateTimeBn(u.createdAt)}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`font-semibold ${
                                  u.accountStatus === 'active'
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {u.accountStatus.toUpperCase()}
                              </span>
                              {u.suspensionReason && u.accountStatus !== 'active' && (
                                <div className="text-[11px] text-rose-700 truncate max-w-[160px]">
                                  কারণ: {u.suspensionReason}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedUserModal(u);
                                  setUserStatusReason(u.suspensionReason || '');
                                }}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 font-semibold inline-flex items-center gap-1"
                              >
                                <Eye className="w-3.5 h-3.5 text-[#064E3B]" />
                                <span>বিস্তারিত ও নিয়ন্ত্রণ</span>
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PRODUCT MANAGEMENT */}
          {activeTab === 'products' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    ০৩. প্রোডাক্ট ক্যাটালগ ম্যানেজমেন্ট (Products CRUD & Image Upload)
                  </h2>
                  <p className="text-xs text-slate-600">
                    এখানে প্রকাশিত (Published) পণ্য সরাসরি পাবলিক হোমপেজ ও প্রোডাক্ট ক্যাটালগে প্রদর্শিত হয়। পণ্যের মূল্য পরিবর্তন করলে পূর্বের অর্ডারের স্ন্যাপশট মূল্য অপরিবর্তিত থাকে।
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isRefreshingProducts}
                    onClick={handleRefreshProductsNow}
                    className="px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        isRefreshingProducts || productReadState === 'retrying'
                          ? 'animate-spin'
                          : ''
                      }`}
                    />
                    <span>পণ্য তালিকা রিফ্রেশ করুন</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSeedingProducts}
                    onClick={async () => {
                      setIsSeedingProducts(true);
                      try {
                        const count = await adminSeedDefaultProductsToFirestore();
                        showFeedback(
                          'success',
                          count > 0
                            ? `${count}টি প্রাথমিক ক্যাটালগ পণ্য সফলভাবে Firestore-এ সিঙ্ক করা হয়েছে।`
                            : 'সকল প্রাথমিক পণ্য ইতিমধ্যে Firestore-এ বিদ্যমান রয়েছে।'
                        );
                      } catch (err) {
                        showFeedback(
                          'error',
                          err instanceof Error ? err.message : 'সিঙ্ক সম্পন্ন হয়নি।'
                        );
                      } finally {
                        setIsSeedingProducts(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isSeedingProducts ? 'animate-spin' : ''}`}
                    />
                    <span>প্রাথমিক ক্যাটালগ Firestore-এ সিঙ্ক করুন</span>
                  </button>

                  <button
                    type="button"
                    onClick={openNewProduct}
                    className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>নতুন প্রোডাক্ট যুক্ত করুন</span>
                  </button>
                </div>
              </div>

              {/* Live Firebase & Network Connection Diagnostics Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 font-semibold px-2.5 py-0.5 rounded-md border ${
                      !isBrowserOnline
                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                        : productReadState === 'error'
                          ? 'bg-amber-50 text-amber-900 border-amber-200'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        !isBrowserOnline
                          ? 'bg-rose-600'
                          : productReadState === 'error'
                            ? 'bg-amber-500'
                            : 'bg-emerald-600'
                      }`}
                    />
                    <span>
                      {!isBrowserOnline
                        ? 'অফলাইন (ইন্টারনেট সংযোগ বিচ্ছিন্ন)'
                        : productReadState === 'retrying'
                          ? 'Firestore সংযোগ যাচাই ও সিঙ্ক হচ্ছে...'
                          : productReadState === 'error'
                            ? 'সংযোগ বিঘ্নিত (Retry প্রয়োজন)'
                            : 'Firebase ও Firestore মাল্টি-ট্রান্সপোর্ট সক্রিয় (Online)'}
                    </span>
                  </span>
                  <span className="text-slate-600">
                    মোট পণ্য: <strong className="text-slate-900">{products.length}টি</strong>
                  </span>
                </div>

                {productReadState === 'error' && productReadErrorMsg && (
                  <div className="flex items-center gap-2 text-rose-800 font-medium">
                    <span>{productReadErrorMsg}</span>
                    <button
                      type="button"
                      onClick={handleRefreshProductsNow}
                      className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold"
                    >
                      পুনরায় চেষ্টা করুন (Retry)
                    </button>
                  </div>
                )}
              </div>

              {/* Hidden Gallery File Input */}
              <input
                ref={productGalleryInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleSelectGalleryImages}
                className="hidden"
              />

              {/* Add / Edit Product Form Panel */}
              {isEditingProduct && (
                <div className="bg-white rounded-2xl border-2 border-emerald-700/30 shadow-lg p-5 sm:p-7 space-y-6">
                  {/* Form Header */}
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                        <Package className="w-5 h-5 text-[#064E3B]" />
                        <span>
                          {productForm.id ? 'পণ্য সম্পাদনা (Edit Product)' : 'নতুন পণ্য পোস্ট করুন (Post New Product)'}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {productForm.id
                          ? `SKU: ${productForm.sku} — পরিবর্তনের পর নিচের বাটন চেপে সেভ করুন`
                          : 'সকল প্রয়োজনীয় তথ্য পূরণ করে সহজে ক্যাটালগে যুক্ত করুন'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsEditingProduct(false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                    >
                      ফর্ম বন্ধ করুন ✕
                    </button>
                  </div>

                  {/* 1. PRODUCT NAME */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-800">
                      ১. পণ্যের নাম (Product Name) *
                    </label>
                    <input
                      type="text"
                      required
                      value={productForm.name}
                      onChange={(e) =>
                        setProductForm({ ...productForm, name: e.target.value })
                      }
                      placeholder="যেমন: প্রিমিয়াম জর্জেট আবায়া / কটন ক্যাজুয়াল পাঞ্জাবি / স্মার্ট ওয়াচ"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-[#064E3B] focus:ring-1 focus:ring-[#064E3B] text-xs sm:text-sm text-slate-900 bg-white"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                      <span>সাবটাইটেল / সংক্ষিপ্ত ট্যাগলাইন (ঐচ্ছিক):</span>
                    </div>
                    <input
                      type="text"
                      value={productForm.bengaliSubtitle}
                      onChange={(e) =>
                        setProductForm({
                          ...productForm,
                          bengaliSubtitle: e.target.value,
                        })
                      }
                      placeholder="যেমন: প্রিমিয়াম এক্সপোর্ট কোয়ালিটি ফেব্রিক"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 bg-slate-50/50"
                    />
                  </div>

                  {/* 2. PRODUCT IMAGES (UP TO 15, GALLERY SELECTOR, SET COVER, REMOVE) */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-amber-50/40 border border-amber-200/80 space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <label className="block text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          <ImageIcon className="w-4 h-4 text-[#064E3B]" />
                          <span>২. পণ্যের ছবি (Product Images — সর্বোচ্চ ১৫টি) *</span>
                        </label>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          মোবাইল গ্যালারি বা ফাইল থেকে এক বা একাধিক ছবি নির্বাচন করুন। প্রথম ছবিটি স্বয়ংক্রিয়ভাবে মূল কভার ছবি হিসেবে গণ্য হবে।
                        </p>
                      </div>
                      <span className="text-xs font-mono font-bold text-[#064E3B] bg-white px-2.5 py-1 rounded-lg border border-amber-300 shrink-0 self-start sm:self-auto">
                        {productForm.images.length}/১৫টি ছবি নির্বাচিত
                      </span>
                    </div>

                    {/* Upload button & progress */}
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={isProcessingImages || productForm.images.length >= 15}
                        onClick={() => productGalleryInputRef.current?.click()}
                        className="px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold inline-flex items-center gap-2 shadow-xs transition-colors disabled:opacity-50"
                      >
                        <Upload className="w-4 h-4" />
                        <span>
                          {isProcessingImages
                            ? 'ছবি প্রসেসিং হচ্ছে...'
                            : productForm.images.length === 0
                              ? 'ফোন গ্যালারি বা ফাইল থেকে ছবি বেছে নিন'
                              : 'আরও ছবি যুক্ত করুন (গ্যালারি)'}
                        </span>
                      </button>

                      {isProcessingImages && imageUploadProgress !== null && (
                        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                          <span>অপ্টিমাইজেশন চলছে: {imageUploadProgress}%</span>
                        </div>
                      )}
                    </div>

                    {/* Thumbnails grid with Cover badge and remove button */}
                    {productForm.images.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 pt-2">
                        {productForm.images.map((imgUrl, idx) => {
                          const isCover = idx === 0;
                          return (
                            <div
                              key={`${imgUrl.slice(-16)}-${idx}`}
                              className={`relative rounded-xl overflow-hidden border-2 transition-all group bg-white shadow-xs ${
                                isCover
                                  ? 'border-amber-500 ring-2 ring-amber-300'
                                  : 'border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div className="aspect-square w-full bg-slate-100 overflow-hidden relative">
                                <SmartImage
                                  src={imgUrl}
                                  alt={`Product image ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                                {isCover ? (
                                  <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-amber-500 text-white font-bold text-[10px] shadow-xs flex items-center gap-1">
                                    <Star className="w-2.5 h-2.5 fill-white" />
                                    <span>কভার ছবি</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleSetCoverImage(idx)}
                                    title="এই ছবিটিকে কভার ছবি বানান"
                                    className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-md bg-slate-900/80 hover:bg-amber-600 text-white text-[10px] font-semibold opacity-90 transition-colors"
                                  >
                                    কভার বানান
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleRemoveImage(idx)}
                                  title="ছবি মুছে ফেলুন"
                                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-rose-600/90 hover:bg-rose-700 text-white flex items-center justify-center text-xs shadow-xs transition-colors"
                                >
                                  ✕
                                </button>
                              </div>
                              <div className="p-1.5 text-center text-[10px] font-mono text-slate-500 bg-slate-50 border-t border-slate-100">
                                ছবি #{idx + 1} {isCover && '(মূল)'}
                              </div>
                            </div>
                          );
                        })}

                        {productForm.images.length < 15 && (
                          <button
                            type="button"
                            onClick={() => productGalleryInputRef.current?.click()}
                            className="aspect-square rounded-xl border-2 border-dashed border-amber-300 hover:border-amber-500 bg-amber-50/50 hover:bg-amber-100/50 flex flex-col items-center justify-center gap-1 text-slate-600 transition-colors text-xs font-semibold p-2"
                          >
                            <Plus className="w-5 h-5 text-amber-700" />
                            <span className="text-[11px] text-center">আরও ছবি যোগ করুন</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="p-6 rounded-xl border border-dashed border-amber-300 text-center bg-white/60 space-y-1">
                        <p className="text-xs font-semibold text-slate-700">
                          এখনো কোনো ছবি নির্বাচন করা হয়নি
                        </p>
                        <p className="text-[11px] text-slate-500">
                          ওপরের &quot;ফোন গ্যালারি বা ফাইল থেকে ছবি বেছে নিন&quot; বাটনে চাপুন (সর্বোচ্চ ১৫টি ছবি নির্বাচন করতে পারবেন)।
                        </p>
                      </div>
                    )}
                  </div>

                  {/* 3. PRODUCT CATEGORY & SUBCATEGORY */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        ৩.১ ক্যাটাগরি (Product Category) *
                      </label>
                      <select
                        value={productForm.category}
                        onChange={(e) =>
                          setProductForm({
                            ...productForm,
                            category: e.target.value as Exclude<ProductCategory, 'All'>,
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-medium text-slate-900"
                      >
                        {PRODUCT_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        ৩.২ সাব-ক্যাটাগরি (Subcategory) *
                      </label>
                      <input
                        type="text"
                        value={productForm.subcategory}
                        onChange={(e) =>
                          setProductForm({
                            ...productForm,
                            subcategory: e.target.value,
                          })
                        }
                        placeholder="যেমন: পাঞ্জাবি / শাড়ি / গ্যাজেট"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900"
                      />
                    </div>
                  </div>

                  {/* 4. SINGLE PRODUCT DESCRIPTION FIELD ONLY */}
                  <div className="space-y-1.5 text-xs">
                    <label className="block font-bold text-slate-800">
                      ৪. পণ্যের বিস্তারিত বিবরণ (Product Description) *
                    </label>
                    <p className="text-[11px] text-slate-500">
                      একক বিবরণ ক্ষেত্র: বাংলা, ইংরেজি বা উভয় ভাষার মিশ্রণে পণ্যের ফিচার, ম্যাটেরিয়াল, ব্যবহারবিধি ও অন্যান্য বিবরণ লিখুন।
                    </p>
                    <textarea
                      rows={4}
                      required
                      value={productForm.description}
                      onChange={(e) =>
                        setProductForm({
                          ...productForm,
                          description: e.target.value,
                        })
                      }
                      placeholder="পণ্যের বিস্তারিত বিবরণ, ফ্যাব্রিক/উপাদান, সাইজ গাইডলাইন, বিশেষ বৈশিষ্ট্য ইত্যাদি লিখুন..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-[#064E3B] focus:ring-1 focus:ring-[#064E3B] text-slate-900 bg-white leading-relaxed text-xs sm:text-sm"
                    />
                  </div>

                  {/* 5 & 6. RESELLER BASE PRICE & SUGGESTED CUSTOMER PRICE */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        ৫. রিসেলার / বেস প্রাইস (৳) — পাইকারি ক্রয়মূল্য *
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={productForm.resellerBasePriceBdt}
                        onChange={(e) =>
                          setProductForm({
                            ...productForm,
                            resellerBasePriceBdt: Number(e.target.value),
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono-price font-bold text-slate-900 text-sm"
                      />
                      <span className="block text-[11px] text-slate-500 mt-1">
                        রিসেলার এই মূল্যে পাইকারি ক্রয় করবে।
                      </span>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        ৬. প্রস্তাবিত কাস্টমার বিক্রয়মূল্য (৳) *
                      </label>
                      <input
                        type="number"
                        min={productForm.resellerBasePriceBdt}
                        value={productForm.suggestedCustomerPriceBdt}
                        onChange={(e) =>
                          setProductForm({
                            ...productForm,
                            suggestedCustomerPriceBdt: Number(e.target.value),
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono-price font-bold text-emerald-800 text-sm"
                      />
                      <div className="flex items-center justify-between text-[11px] font-semibold mt-1">
                        <span className="text-slate-600">সম্ভাব্য রিসেলার মার্জিন:</span>
                        <span className="font-mono-price text-emerald-700">
                          {formatBdtPrice(
                            Math.max(
                              0,
                              productForm.suggestedCustomerPriceBdt -
                                productForm.resellerBasePriceBdt
                            )
                          )}
                          /পিস
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 7. AVAILABLE SIZES (PRODUCT-DEPENDENT, PRESETS & CUSTOM) */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <label className="block font-bold text-slate-900">
                          ৭. উপলব্ধ সাইজসমূহ (Available Sizes) — ঐচ্ছিক (পণ্যভেদে প্রযোজ্য)
                        </label>
                        <p className="text-[11px] text-slate-600">
                          যে পণ্যগুলোর সাইজ রয়েছে সেগুলোর জন্য এক ক্লিকে সাইজ চিপস সিলেক্ট করুন। সাইজ প্রযোজ্য না হলে ফাঁকা রাখুন।
                        </p>
                      </div>
                      {productForm.sizes.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setProductForm((prev) => ({ ...prev, sizes: [] }))}
                          className="text-xs text-rose-700 hover:underline font-semibold shrink-0"
                        >
                          সব সাইজ মুছুন ✕
                        </button>
                      )}
                    </div>

                    {/* Preset Category Switcher */}
                    <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-lg w-fit">
                      <button
                        type="button"
                        onClick={() => setSizePresetTab('clothing')}
                        className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                          sizePresetTab === 'clothing'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        পোশাক সাধারণ (Free, S–5XL)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSizePresetTab('numeric')}
                        className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                          sizePresetTab === 'numeric'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        প্যান্ট / নম্বর (28–46)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSizePresetTab('footwear')}
                        className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                          sizePresetTab === 'footwear'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        জুতো / স্যান্ডেল (36–46)
                      </button>
                    </div>

                    {/* Chips for Active Preset */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {(sizePresetTab === 'clothing'
                        ? CLOTHING_SIZES_PRESET
                        : sizePresetTab === 'numeric'
                          ? NUMERIC_SIZES_PRESET
                          : FOOTWEAR_SIZES_PRESET
                      ).map((sz) => {
                        const isSelected = productForm.sizes.includes(sz);
                        return (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => toggleSize(sz)}
                            className={`px-3 py-1.5 rounded-lg font-semibold text-xs border transition-all ${
                              isSelected
                                ? 'bg-[#064E3B] text-white border-[#064E3B] shadow-xs scale-102'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            {isSelected ? `✓ ${sz}` : sz}
                          </button>
                        );
                      })}
                    </div>

                    {/* Custom Size Input */}
                    <div className="flex items-center gap-2 pt-1 max-w-sm">
                      <input
                        type="text"
                        value={customSizeInput}
                        onChange={(e) => setCustomSizeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomSize();
                          }
                        }}
                        placeholder="কাস্টম সাইজ লিখুন (যেমন: 42 Regular)..."
                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomSize}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold shrink-0"
                      >
                        যোগ করুন
                      </button>
                    </div>

                    {/* Current Selected Sizes Summary */}
                    <div className="text-[11px] text-slate-600 pt-1">
                      <span className="font-semibold text-slate-800">
                        নির্বাচিত সাইজসমূহ ({productForm.sizes.length}টি):
                      </span>{' '}
                      {productForm.sizes.length > 0 ? (
                        <span className="font-mono text-emerald-800 font-bold">
                          {productForm.sizes.join(', ')}
                        </span>
                      ) : (
                        <span className="italic text-slate-500">
                          কোনো সাইজ নির্বাচিত নেই (পণ্যটির জন্য সাইজ অপশন প্রযোজ্য নয়)।
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 8. AVAILABLE COLORS (PRODUCT-DEPENDENT, CHIPS & CUSTOM) */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <label className="block font-bold text-slate-900">
                          ৮. উপলব্ধ রঙসমূহ (Available Colors) — ঐচ্ছিক (পণ্যভেদে প্রযোজ্য)
                        </label>
                        <p className="text-[11px] text-slate-600">
                          উপলব্ধ রঙের চিপসে চাপ দিয়ে নির্বাচন করুন। রঙ প্রযোজ্য না হলে ফাঁকা রাখুন।
                        </p>
                      </div>
                      {productForm.colors.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setProductForm((prev) => ({ ...prev, colors: [] }))}
                          className="text-xs text-rose-700 hover:underline font-semibold shrink-0"
                        >
                          সব রঙ মুছুন ✕
                        </button>
                      )}
                    </div>

                    {/* Color Chips Grid */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {COLOR_PRESETS.map((col) => {
                        const isSelected = productForm.colors.includes(col.name);
                        return (
                          <button
                            key={col.name}
                            type="button"
                            onClick={() => toggleColor(col.name)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-2 transition-all ${
                              isSelected
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-600 shadow-xs ring-1 ring-emerald-500'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                                col.border ? 'border border-slate-300' : ''
                              }`}
                              style={{
                                background: col.gradient || col.hex,
                              }}
                            />
                            <span>{col.labelBn}</span>
                            {isSelected && <span className="font-bold text-emerald-700">✓</span>}
                          </button>
                        );
                      })}
                    </div>

                    {/* Custom Color Input */}
                    <div className="flex items-center gap-2 pt-1 max-w-sm">
                      <input
                        type="text"
                        value={customColorInput}
                        onChange={(e) => setCustomColorInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomColor();
                          }
                        }}
                        placeholder="কাস্টম রঙ লিখুন (যেমন: সি গ্রিন / চকলেট)..."
                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomColor}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold shrink-0"
                      >
                        যোগ করুন
                      </button>
                    </div>

                    {/* Current Selected Colors Summary */}
                    <div className="text-[11px] text-slate-600 pt-1">
                      <span className="font-semibold text-slate-800">
                        নির্বাচিত রঙসমূহ ({productForm.colors.length}টি):
                      </span>{' '}
                      {productForm.colors.length > 0 ? (
                        <span className="font-bold text-emerald-800">
                          {productForm.colors.join(', ')}
                        </span>
                      ) : (
                        <span className="italic text-slate-500">
                          কোনো রঙ নির্বাচিত নেই (পণ্যটির জন্য রঙ অপশন প্রযোজ্য নয়)।
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 9. STOCK QUANTITY, STOCK STATUS & PUBLICATION STATUS */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        ৯.১ স্টক পরিমাণ (Stock Quantity) *
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={productForm.stockQuantity}
                        onChange={(e) =>
                          setProductForm({
                            ...productForm,
                            stockQuantity: Number(e.target.value),
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-mono text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        ৯.২ স্টক প্রাপ্যতা (Stock Status)
                      </label>
                      <select
                        value={productForm.stockStatus}
                        onChange={(e) =>
                          setProductForm({
                            ...productForm,
                            stockStatus: e.target.value as ProductStockStatus,
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white"
                      >
                        <option value="in_stock">স্টকে আছে (In Stock)</option>
                        <option value="low_stock">স্বল্প স্টক (Low Stock)</option>
                        <option value="out_of_stock">স্টক আউট (Out of Stock)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        ৯.৩ প্রকাশনা স্ট্যাটাস (Publication)
                      </label>
                      <select
                        value={productForm.publicationStatus}
                        onChange={(e) =>
                          setProductForm({
                            ...productForm,
                            publicationStatus: e.target.value as ProductPublicationStatus,
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-semibold"
                      >
                        <option value="published">প্রকাশিত (Published — লাইভ)</option>
                        <option value="draft">ড্রাফট (Draft — অপ্রকাশিত)</option>
                        <option value="archived">আর্কাইভড (Archived)</option>
                      </select>
                    </div>

                    {/* Boosting Product Toggle */}
                    <div className="pt-1">
                      <label className="flex items-center gap-2.5 p-3 rounded-xl border border-amber-300 bg-amber-50/70 hover:bg-amber-100/60 cursor-pointer transition-colors">
                        <input
                          type="checkbox"
                          checked={Boolean(productForm.featured)}
                          onChange={(e) =>
                            setProductForm({
                              ...productForm,
                              featured: e.target.checked,
                            })
                          }
                          className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer"
                        />
                        <div>
                          <span className="block text-xs font-bold text-amber-950">
                            বুস্টিং প্রোডাক্ট হিসেবে নির্বাচন করুন (Boosting Product)
                          </span>
                          <span className="block text-[11px] text-amber-800">
                            সক্ষম থাকলে এই পণ্যটি রিসেলারদের 'বুস্টিং প্রোডাক্ট' বিশেষ কালেকশনে প্রদর্শিত হবে।
                          </span>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* 9.4 & 9.5 ADMIN PRODUCT RATING (1-5 STARS) & RESELLER INSTRUCTIONS FOR POST FEED */}
                  <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-4 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <label className="block font-bold text-slate-900">
                          ৯.৪ অ্যাডমিন প্রোডাক্ট রেটিং (Admin Product Rating: 1–5 Stars) *
                        </label>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          পোস্ট ফিডে পণ্যের ডান পাশে এই স্টার রেটিং প্রদর্শিত হবে (শুধুমাত্র অ্যাডমিন নির্ধারণ করতে পারবেন)।
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 bg-white px-3 py-2 rounded-xl border border-amber-200 shadow-xs">
                        {[1, 2, 3, 4, 5].map((starValue) => {
                          const isFilled = starValue <= productForm.adminRating;
                          return (
                            <button
                              key={starValue}
                              type="button"
                              onClick={() =>
                                setProductForm({
                                  ...productForm,
                                  adminRating: starValue,
                                })
                              }
                              className="p-1 rounded-lg hover:bg-amber-50 transition-colors"
                              title={`${starValue} Star${starValue > 1 ? 's' : ''}`}
                            >
                              <Star
                                className={`w-5 h-5 transition-transform ${
                                  isFilled
                                    ? 'text-amber-500 fill-amber-400 scale-105'
                                    : 'text-slate-300'
                                }`}
                              />
                            </button>
                          );
                        })}
                        <span className="ml-1.5 font-mono font-bold text-amber-950 text-xs">
                          {productForm.adminRating}.0 / 5
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-white/80 px-3 py-2 rounded-lg border border-amber-200/70">
                      <span className="font-semibold text-slate-700">
                        নির্বাচিত রেটিং মান:
                      </span>
                      <span className="font-bold text-[#064E3B]">
                        {productForm.adminRating === 1 &&
                          '1 Star = Low quality / Low potential (নিম্ন মান / কম সম্ভাবনা)'}
                        {productForm.adminRating === 2 &&
                          '2 Stars = Below average (গড় মানের নিচে)'}
                        {productForm.adminRating === 3 &&
                          '3 Stars = Average (মাঝারি মান ও চাহিদা)'}
                        {productForm.adminRating === 4 &&
                          '4 Stars = Good (ভালো মান ও বিক্রয় সম্ভাবনা)'}
                        {productForm.adminRating === 5 &&
                          '5 Stars = Very good / High potential (সেরা মান / সর্বোচ্চ বিক্রয় সম্ভাবনা)'}
                      </span>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-900 mb-1">
                        ৯.৫ অ্যাডমিনের রিভিউ ও রিসেলারদের জন্য বিশেষ নির্দেশনা (Reseller Instructions)
                      </label>
                      <textarea
                        rows={4}
                        value={productForm.resellerInstructions}
                        onChange={(e) =>
                          setProductForm({
                            ...productForm,
                            resellerInstructions: e.target.value,
                          })
                        }
                        placeholder="রিসেলারদের জন্য পণ্যের গুণমান, কাস্টমার টার্গেটিং, প্রস্তাবিত বিক্রয় কৌশল এবং ডেলিভারি সংক্রান্ত বিশেষ নির্দেশনা লিখুন..."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-white text-slate-900 leading-relaxed"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        পোস্ট ফিডে স্টার রেটিংয়ের ঠিক নিচে এই নির্দেশনা বক্সটি হাইলাইট আকারে প্রদর্শিত হবে। (বাংলা ও ইংরেজি উভয় ভাষা সমর্থিত)
                      </p>
                    </div>
                  </div>

                  {/* 10. PUBLISH PRODUCT / SAVE CHANGES BUTTON & 6-STAGE PROGRESS STEPPER */}
                  <div className="space-y-4 pt-4 border-t border-slate-200">
                    {/* 6-Stage Product Publishing Progress Stepper */}
                    {(isSavingProduct || publishProgress) && (
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-900 flex items-center gap-2">
                            {publishProgress?.stage === 'completed' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : publishProgress?.stage === 'failed' ? (
                              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                            ) : (
                              <Loader2 className="w-4 h-4 text-[#064E3B] animate-spin shrink-0" />
                            )}
                            <span>
                              {publishProgress?.labelBn || 'পণ্য প্রকাশের ধাপ শুরু হচ্ছে...'}
                            </span>
                          </span>
                          {publishProgress?.operationId && (
                            <span className="font-mono text-[10px] text-slate-500">
                              Op ID: {publishProgress.operationId}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
                          {[
                            { step: 1, en: 'Validating product', bn: '১. তথ্য যাচাই' },
                            { step: 2, en: 'Verifying admin permission', bn: '২. অ্যাডমিন যাচাই' },
                            { step: 3, en: 'Uploading images', bn: '৩. ছবি আপলোড' },
                            { step: 4, en: 'Saving product', bn: '৪. ডাটাবেসে সংরক্ষণ' },
                            { step: 5, en: 'Verifying saved product', bn: '৫. রিড-ব্যাক যাচাই' },
                            { step: 6, en: 'Published successfully', bn: '৬. সফলভাবে প্রকাশিত' },
                          ].map((item) => {
                            const currentStep = publishProgress?.stepNumber || 1;
                            const isFailed = publishProgress?.stage === 'failed';
                            const isDone =
                              publishProgress?.stage === 'completed' ||
                              currentStep > item.step;
                            const isCurrent =
                              currentStep === item.step &&
                              publishProgress?.stage !== 'completed';
                            return (
                              <div
                                key={item.step}
                                className={`p-2 rounded-lg border flex flex-col gap-0.5 transition-all ${
                                  isDone
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                                    : isCurrent && isFailed
                                      ? 'bg-rose-50 border-rose-300 text-rose-900 font-semibold'
                                      : isCurrent
                                        ? 'bg-amber-50 border-amber-300 text-amber-950 font-semibold'
                                        : 'bg-white border-slate-200 text-slate-400'
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <span>{item.bn}</span>
                                  {isDone ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  ) : isCurrent && !isFailed ? (
                                    <Loader2 className="w-3.5 h-3.5 text-amber-700 animate-spin shrink-0" />
                                  ) : isCurrent && isFailed ? (
                                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                  ) : null}
                                </div>
                                <span className="text-[10px] opacity-80 truncate">
                                  {item.en}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {(publishErrorMsg || (feedbackBanner && feedbackBanner.type === 'error')) && (
                      <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                          <span className="font-medium leading-relaxed">
                            {publishErrorMsg || feedbackBanner?.message}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={isSavingProduct || isProcessingImages}
                          onClick={handleSaveProduct}
                          className="px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>পুনরায় চেষ্টা করুন (Retry Publish)</span>
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="text-[11px] font-medium">
                        {adminAuth.isAuthorizedAdmin ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>
                              অ্যাডমিন সেশন যাচাইকৃত ({adminAuth.adminEmail}) — সরাসরি Firestore-এ প্রকাশের জন্য প্রস্তুত
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-amber-900 bg-amber-50 border border-amber-300 px-2.5 py-1 rounded-lg">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                            <span>
                              পণ্য প্রকাশ করতে ওপরে অনুমোদিত অ্যাডমিন ({BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) হিসেবে সাইন-ইন করুন
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-3 ml-auto">
                        <button
                          type="button"
                          disabled={isSavingProduct}
                          onClick={() => {
                            setIsEditingProduct(false);
                            setPublishProgress(null);
                            setPublishErrorMsg(null);
                          }}
                          className="px-5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors disabled:opacity-50"
                        >
                          বাতিল করুন
                        </button>
                        <button
                          type="button"
                          disabled={isSavingProduct || isProcessingImages}
                          onClick={handleSaveProduct}
                          className="px-6 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-md transition-all disabled:opacity-50"
                        >
                          {isSavingProduct ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>
                                {publishProgress?.labelEn || 'সংরক্ষণ হচ্ছে...'}
                              </span>
                            </>
                          ) : (
                            <>
                              <Save className="w-4 h-4" />
                              <span>
                                {productForm.id ? 'পরিবর্তন সংরক্ষণ করুন' : 'পণ্য প্রকাশ করুন (Publish Product)'}
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Search & Filter Controls */}
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="পণ্যের নাম বা SKU দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm"
                  />
                </div>
                <select
                  value={productCategoryFilter}
                  onChange={(e) =>
                    setProductCategoryFilter(e.target.value as ProductCategory)
                  }
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                >
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      ক্যাটাগরি: {c}
                    </option>
                  ))}
                </select>
                <select
                  value={productPubFilter}
                  onChange={(e) =>
                    setProductPubFilter(
                      e.target.value as 'all' | ProductPublicationStatus
                    )
                  }
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                >
                  <option value="all">সকল স্ট্যাটাস</option>
                  <option value="published">Published</option>
                  <option value="draft">Draft (Unpublished)</option>
                  <option value="archived">Archived</option>
                </select>
              </div>

              {/* Products Table */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-3 px-4">পণ্য ও SKU</th>
                        <th className="py-3 px-4">ক্যাটাগরি</th>
                        <th className="py-3 px-4 text-right">বেস প্রাইস</th>
                        <th className="py-3 px-4 text-right">কাস্টমার প্রাইস</th>
                        <th className="py-3 px-4">স্টক</th>
                        <th className="py-3 px-4">প্রকাশনা</th>
                        <th className="py-3 px-4 text-right">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredProducts.length === 0 &&
                      (productReadState === 'loading' || productReadState === 'retrying') ? (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-slate-600">
                            <div className="inline-flex items-center gap-2 font-semibold">
                              <Loader2 className="w-4 h-4 animate-spin text-[#064E3B]" />
                              <span>
                                Firestore ডাটাবেস থেকে পণ্যের তালিকা লোড হচ্ছে... অনুগ্রহ করে অপেক্ষা করুন।
                              </span>
                            </div>
                          </td>
                        </tr>
                      ) : filteredProducts.length === 0 && productReadState === 'error' ? (
                        <tr>
                          <td colSpan={7} className="py-10 text-center">
                            <div className="max-w-md mx-auto space-y-2.5">
                              <p className="text-rose-700 font-semibold">
                                {productReadErrorMsg ||
                                  'পণ্য তালিকা লোড করতে সাময়িক সংযোগ সমস্যা হয়েছে।'}
                              </p>
                              <button
                                type="button"
                                onClick={handleRefreshProductsNow}
                                className="px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold inline-flex items-center gap-1.5"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>পুনরায় চেষ্টা করুন (Retry Loading Products)</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ) : filteredProducts.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            Firestore-এ কোনো প্রোডাক্ট ডকুমেন্ট পাওয়া যায়নি। ওপরে &quot;প্রাথমিক ক্যাটালগ Firestore-এ সিঙ্ক করুন&quot; বাটনে ক্লিক করুন অথবা নতুন প্রোডাক্ট যুক্ত করুন।
                          </td>
                        </tr>
                      ) : (
                        filteredProducts.map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50/80">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 shrink-0 bg-slate-50">
                                  <SmartImage
                                    src={p.mainImage}
                                    alt={p.name}
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                                <div>
                                  <div className="font-bold text-slate-900">
                                    {p.name}
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-500">
                                    SKU: {p.sku} · আপডেট: {formatDateTimeBn(p.updatedAt)}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="text-slate-800">{p.category}</div>
                              <div className="text-[11px] text-slate-500">
                                {p.subcategory}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono-price font-bold text-[#064E3B]">
                              {formatBdtPrice(p.resellerBasePriceBdt)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono-price font-semibold text-slate-900">
                              {formatBdtPrice(p.suggestedCustomerPriceBdt)}
                            </td>
                            <td className="py-3 px-4 font-mono">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={Boolean(quickUpdatingProductIds[p.id]) || p.stockQuantity <= 0}
                                  onClick={() =>
                                    void handleQuickUpdateProduct(p, {
                                      stockQuantity: Math.max(0, p.stockQuantity - 1),
                                    })
                                  }
                                  title="স্টক ১ কমান (-1)"
                                  className="w-6 h-6 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center disabled:opacity-40 cursor-pointer"
                                >
                                  −
                                </button>
                                <span className="font-bold text-slate-900 min-w-[2.2rem] text-center">
                                  {p.stockQuantity}
                                </span>
                                <button
                                  type="button"
                                  disabled={Boolean(quickUpdatingProductIds[p.id])}
                                  onClick={() =>
                                    void handleQuickUpdateProduct(p, {
                                      stockQuantity: p.stockQuantity + 1,
                                    })
                                  }
                                  title="স্টক ১ বাড়ান (+1)"
                                  className="w-6 h-6 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center disabled:opacity-40 cursor-pointer"
                                >
                                  +
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(quickUpdatingProductIds[p.id])}
                                  onClick={() =>
                                    void handleQuickUpdateProduct(p, {
                                      stockQuantity: p.stockQuantity + 5,
                                    })
                                  }
                                  title="স্টক ৫ বাড়ান (+5)"
                                  className="px-1.5 h-6 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-[10px] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                                >
                                  +5
                                </button>
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {quickUpdatingProductIds[p.id] ? 'Updating...' : p.stockStatus}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <button
                                type="button"
                                disabled={Boolean(quickUpdatingProductIds[p.id])}
                                onClick={() =>
                                  void handleQuickUpdateProduct(p, {
                                    publicationStatus:
                                      p.publicationStatus === 'published' ? 'draft' : 'published',
                                  })
                                }
                                title="১-ক্লিকে Published / Draft পরিবর্তন করুন"
                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                                  p.publicationStatus === 'published'
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                                    : p.publicationStatus === 'draft'
                                      ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                                      : 'bg-slate-100 border-slate-300 text-slate-600'
                                }`}
                              >
                                {quickUpdatingProductIds[p.id]
                                  ? 'Saving...'
                                  : p.publicationStatus.toUpperCase()}
                              </button>
                            </td>
                            <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openEditProduct(p)}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <span>সম্পাদনা</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setProductToDelete(p)}
                                className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>ডিলিট</span>
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Confirmed Product Delete Modal */}
              {productToDelete && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
                  <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                        <Trash2 className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          পণ্য মুছে ফেলা নিশ্চিত করুন
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          এই পণ্যটি স্থায়ীভাবে ক্যাটালগ থেকে মুছে ফেলা হবে।
                        </p>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                      <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 bg-white shrink-0">
                        <SmartImage
                          src={productToDelete.mainImage}
                          alt={productToDelete.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1 text-xs">
                        <div className="font-bold text-slate-900 truncate">
                          {productToDelete.name}
                        </div>
                        <div className="font-mono text-slate-500">
                          SKU: {productToDelete.sku}
                        </div>
                        <div className="text-emerald-800 font-semibold font-mono-price mt-0.5">
                          বেস: {formatBdtPrice(productToDelete.resellerBasePriceBdt)}
                        </div>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                      <p className="font-semibold">অর্ডার হিস্ট্রি নিরাপত্তা নিশ্চিতকরণ:</p>
                      <p className="text-[11px] text-amber-800">
                        গ্রাহকদের পূর্ববর্তী অর্ডার এবং আর্থিক রেকর্ডে এই পণ্যের স্ন্যাপশট অক্ষুণ্ণ ও সম্পূর্ণ নিরাপদ থাকবে।
                      </p>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        disabled={isDeletingProduct}
                        onClick={() => setProductToDelete(null)}
                        className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        বাতিল
                      </button>
                      <button
                        type="button"
                        disabled={isDeletingProduct}
                        onClick={handleConfirmDeleteProduct}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {isDeletingProduct ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>মুছে ফেলা হচ্ছে...</span>
                          </>
                        ) : (
                          <>
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>হ্যাঁ, স্থায়ীভাবে মুছে ফেলুন</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: HOMEPAGE & BANNER MANAGEMENT */}
          {activeTab === 'homepage_banners' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    ০৪. হোমপেজ ও ব্যানার ক্যারোসেল ম্যানেজমেন্ট
                  </h2>
                  <p className="text-xs text-slate-600">
                    নতুন ব্যানার আপলোড, ক্রম (Order Index) পরিবর্তন, সক্রিয়/নিষ্ক্রিয় এবং হোমপেজ সেকশন ভিজিবিলিটি নিয়ন্ত্রণ করুন।
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isSeedingBanners}
                  onClick={async () => {
                    setIsSeedingBanners(true);
                    try {
                      const count = await adminSeedDefaultBannersToFirestore();
                      showFeedback(
                        'success',
                        count > 0
                          ? `${count}টি ডিফল্ট ব্যানার Firestore-এ সিঙ্ক করা হয়েছে।`
                          : 'ব্যানারগুলো ইতিমধ্যে Firestore-এ সিঙ্ক করা আছে।'
                      );
                    } catch (err) {
                      showFeedback(
                        'error',
                        err instanceof Error ? err.message : 'ব্যানার সিঙ্ক ব্যর্থ হয়েছে।'
                      );
                    } finally {
                      setIsSeedingBanners(false);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 self-start"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isSeedingBanners ? 'animate-spin' : ''}`}
                  />
                  <span>বর্তমান ব্যানারগুলো Firestore-এ লোড করুন</span>
                </button>
              </div>

              {/* Banner Upload / Edit Form */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
                <h3 className="text-sm font-bold text-slate-900">
                  {bannerForm.id ? 'ব্যানার সম্পাদনা করুন' : 'নতুন ব্যানার স্লাইড আপলোড / যুক্ত করুন'}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ব্যানার শিরোনাম (Headline Bn) *
                    </label>
                    <input
                      type="text"
                      value={bannerForm.headlineBn}
                      onChange={(e) =>
                        setBannerForm({ ...bannerForm, headlineBn: e.target.value })
                      }
                      placeholder="ড্রপশিপিং করুন, রিসেলিং করুন"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      সাপোর্টিং টেক্সট (Supporting Text)
                    </label>
                    <input
                      type="text"
                      value={bannerForm.supportingTextBn}
                      onChange={(e) =>
                        setBannerForm({
                          ...bannerForm,
                          supportingTextBn: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Alt Text (অ্যাক্সেসিবিলিটি বিবরণ) *
                    </label>
                    <input
                      type="text"
                      value={bannerForm.altText}
                      onChange={(e) =>
                        setBannerForm({ ...bannerForm, altText: e.target.value })
                      }
                      placeholder="Al Fatiha Dropshipping Platform Promotional Banner"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ক্রম নম্বর (Order Index: 1, 2, 3...)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={bannerForm.orderIndex}
                      onChange={(e) =>
                        setBannerForm({
                          ...bannerForm,
                          orderIndex: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      গন্তব্য লিংক (Optional Destination Link)
                    </label>
                    <input
                      type="text"
                      value={bannerForm.targetLink}
                      onChange={(e) =>
                        setBannerForm({ ...bannerForm, targetLink: e.target.value })
                      }
                      placeholder="/products"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                  <div className="flex items-center gap-3 pt-5">
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bannerForm.active}
                        onChange={(e) =>
                          setBannerForm({ ...bannerForm, active: e.target.checked })
                        }
                        className="rounded"
                      />
                      <span>হোমপেজে সক্রিয় (Active)</span>
                    </label>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="px-3.5 py-2 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold cursor-pointer inline-flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>ব্যানার ইমেজ আপলোড করুন (মোবাইল/ডেস্কটপ)</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleUploadBannerImage}
                        className="hidden"
                      />
                    </label>
                    {bannerUploadProgress !== null && (
                      <span className="font-mono font-bold text-emerald-700">
                        অপ্টিমাইজ ও আপলোড হচ্ছে: {bannerUploadProgress}%
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={bannerForm.imageUrl}
                    onChange={(e) =>
                      setBannerForm({ ...bannerForm, imageUrl: e.target.value })
                    }
                    placeholder="অথবা ব্যানার ছবির URL / Local Path..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-[11px]"
                  />

                  {bannerForm.imageUrl && (
                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold text-slate-600">
                        প্রকাশের পূর্বে লাইভ ব্যানার প্রিভিউ (Preview Before Publish):
                      </span>
                      <div className="w-full max-w-xl h-40 rounded-xl overflow-hidden border border-slate-300 bg-slate-900">
                        <SmartImage
                          src={bannerForm.imageUrl}
                          alt={bannerForm.altText || bannerForm.headlineBn}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2">
                  {bannerForm.id && (
                    <button
                      type="button"
                      onClick={() =>
                        setBannerForm({
                          id: '',
                          brandTagBn:
                            'Al Fatiha Dropshipping Platform · Your Business. Our Support.',
                          headlineBn: '',
                          supportingTextBn: '',
                          imageUrl: '',
                          altText: '',
                          targetLink: '/products',
                          categoryTarget: 'All',
                          orderIndex: banners.length + 1,
                          active: true,
                        })
                      }
                      className="px-4 py-2 rounded-xl border border-slate-200 font-semibold"
                    >
                      নতুন ফর্ম রিসেট
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSavingBanner}
                    onClick={async () => {
                      const draftToSave = { ...bannerForm };
                      setIsSavingBanner(true);
                      try {
                        const savedBanner = await adminSaveBanner(draftToSave);
                        setBanners((prev) => {
                          const idx = prev.findIndex((item) => item.id === savedBanner.id);
                          const next =
                            idx >= 0
                              ? prev.map((item, i) => (i === idx ? savedBanner : item))
                              : [...prev, savedBanner];
                          return [...next].sort((a, b) => a.orderIndex - b.orderIndex);
                        });
                        setBannerForm({
                          id: '',
                          brandTagBn:
                            'Al Fatiha Dropshipping Platform · Your Business. Our Support.',
                          headlineBn: '',
                          supportingTextBn: '',
                          imageUrl: '',
                          altText: '',
                          targetLink: '/products',
                          categoryTarget: 'All',
                          orderIndex: banners.length + 1,
                          active: true,
                        });
                        showFeedback(
                          'success',
                          'ব্যানারটি সফলভাবে Firestore-এ সংরক্ষিত ও প্রকাশিত হয়েছে।'
                        );
                      } catch (err) {
                        showFeedback(
                          'error',
                          err instanceof Error ? err.message : 'ব্যানার সংরক্ষণ ব্যর্থ।'
                        );
                      } finally {
                        setIsSavingBanner(false);
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {isSavingBanner ? 'সংরক্ষিত হচ্ছে...' : 'ব্যানার সংরক্ষণ ও প্রকাশ করুন'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Existing Banners List */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {banners.map((b) => (
                  <div
                    key={b.id}
                    className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between"
                  >
                    <div className="h-36 bg-slate-900 relative">
                      <SmartImage
                        src={b.uploadedBannerImageUrl || b.imageUrl}
                        alt={b.altText}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="font-mono font-bold text-slate-900">
                          ক্রম #{b.orderIndex} · {b.active ? 'সক্রিয় (Active)' : 'নিষ্ক্রিয় (Disabled)'}
                        </span>
                        <span className="font-mono text-[11px]">{b.id}</span>
                      </div>
                      <h4 className="font-bold text-slate-900 text-sm">
                        {b.headlineBn}
                      </h4>
                      <p className="text-slate-600 line-clamp-2">
                        {b.supportingTextBn}
                      </p>
                      <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() =>
                            setBannerForm({
                              id: b.id,
                              brandTagBn: b.brandTagBn,
                              headlineBn: b.headlineBn,
                              supportingTextBn: b.supportingTextBn,
                              imageUrl: b.uploadedBannerImageUrl || b.imageUrl,
                              altText: b.altText,
                              targetLink: b.targetLink || '/products',
                              categoryTarget: b.categoryTarget || 'All',
                              orderIndex: b.orderIndex,
                              active: b.active,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg border border-slate-200 font-semibold hover:bg-slate-50"
                        >
                          সম্পাদনা / ক্রম পরিবর্তন
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const prevBanners = [...banners];
                            setBanners((prev) => prev.filter((item) => item.id !== b.id));
                            try {
                              await adminDeleteBanner(b);
                              showFeedback('success', 'ব্যানার মুছে ফেলা হয়েছে।');
                            } catch (err) {
                              setBanners(prevBanners);
                              showFeedback(
                                'error',
                                err instanceof Error ? err.message : 'ব্যানার মুছে ফেলতে ত্রুটি হয়েছে।'
                              );
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-semibold"
                        >
                          ডিলিট
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: NOTICE & ANNOUNCEMENT MANAGEMENT */}
          {activeTab === 'notices' && (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                  ০৫. নোটিশ ও অ্যানাউন্সমেন্ট ম্যানেজমেন্ট (Announcements & Notification Bell)
                </h2>
                <p className="text-xs text-slate-600">
                  প্রকাশিত ঘোষণাগুলো হোমপেজের চলমান স্ক্রলিং বার এবং নির্দিষ্ট অডিয়েন্সের (সকল ইউজার / রিসেলার / নির্দিষ্ট ইউজার) নোটিফিকেশন বেল প্যানেলে প্রদর্শিত হয়।
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
                <h3 className="text-sm font-bold text-slate-900">
                  {noticeForm.id ? 'অ্যানাউন্সমেন্ট সম্পাদনা করুন' : 'নতুন অ্যানাউন্সমেন্ট তৈরি করুন'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      শিরোনাম (Title - নোটিফিকেশন বেলের জন্য) *
                    </label>
                    <input
                      type="text"
                      value={noticeForm.title}
                      onChange={(e) =>
                        setNoticeForm({ ...noticeForm, title: e.target.value })
                      }
                      placeholder="ঈদ স্পেশাল ডেলিভারি আপডেট"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      প্রাপক অডিয়েন্স (Target Audience) *
                    </label>
                    <select
                      value={noticeForm.audience}
                      onChange={(e) =>
                        setNoticeForm({
                          ...noticeForm,
                          audience: e.target.value as NoticeTargetAudience,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="all_users">সকল ব্যবহারকারী (All Users)</option>
                      <option value="resellers_only">শুধুমাত্র রিসেলারগণ (Resellers Only)</option>
                      <option value="selected_users">নির্বাচিত ব্যবহারকারী (Selected Users)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      প্রদর্শনের স্থান (Placement) *
                    </label>
                    <select
                      value={noticeForm.placement}
                      onChange={(e) =>
                        setNoticeForm({
                          ...noticeForm,
                          placement: e.target.value as NoticePlacement,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="both">
                        স্ক্রলিং বার এবং নোটিফিকেশন বেল উভয়েই (Both)
                      </option>
                      <option value="scrolling_bar">
                        শুধুমাত্র স্ক্রলিং অ্যানাউন্সমেন্ট বারে
                      </option>
                      <option value="notification_panel">
                        শুধুমাত্র নোটিফিকেশন বেল প্যানেলে
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      স্ট্যাটাস (Publication Status)
                    </label>
                    <select
                      value={noticeForm.publicationStatus}
                      onChange={(e) =>
                        setNoticeForm({
                          ...noticeForm,
                          publicationStatus: e.target.value as
                            | 'published'
                            | 'draft'
                            | 'archived',
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="published">প্রকাশিত (Published)</option>
                      <option value="draft">অপ্রকাশিত খসড়া (Unpublished / Draft)</option>
                      <option value="archived">আর্কাইভড (Archived)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ঐচ্ছিক লিংক বা রুট (Optional Link, e.g. /products)
                    </label>
                    <input
                      type="text"
                      value={noticeForm.actionLink}
                      onChange={(e) =>
                        setNoticeForm({ ...noticeForm, actionLink: e.target.value })
                      }
                      placeholder="/products বা /ai-agents"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      অগ্রাধিকার ক্রম (Priority: 1, 2, 3...)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={noticeForm.priority}
                      onChange={(e) =>
                        setNoticeForm({
                          ...noticeForm,
                          priority: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      শুরুর সময় (Optional Start Time)
                    </label>
                    <input
                      type="datetime-local"
                      value={noticeForm.startAt}
                      onChange={(e) =>
                        setNoticeForm({ ...noticeForm, startAt: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      শেষ হওয়ার সময় (Optional End Time)
                    </label>
                    <input
                      type="datetime-local"
                      value={noticeForm.endAt}
                      onChange={(e) =>
                        setNoticeForm({ ...noticeForm, endAt: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                </div>

                {noticeForm.audience === 'selected_users' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      নির্বাচিত ব্যবহারকারীদের ইমেইল বা UID (কমা দিয়ে লিখুন) *
                    </label>
                    <input
                      type="text"
                      value={noticeForm.targetUserEmailsOrUidsText}
                      onChange={(e) =>
                        setNoticeForm({
                          ...noticeForm,
                          targetUserEmailsOrUidsText: e.target.value,
                        })
                      }
                      placeholder="user1@gmail.com, user2@gmail.com"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ঘোষণার মূল বার্তা (Announcement Message) *
                  </label>
                  <textarea
                    rows={2}
                    value={noticeForm.text}
                    onChange={(e) =>
                      setNoticeForm({ ...noticeForm, text: e.target.value })
                    }
                    placeholder="সারা বাংলাদেশে ক্যাশ অন ডেলিভারি সুবিধা সক্রিয় রয়েছে..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>

                {/* Live Notice Preview */}
                {noticeForm.text.trim() && (
                  <div className="p-3.5 rounded-xl bg-[#04281E] text-[#FFFBEB] border border-amber-400/40 space-y-1">
                    <span className="text-[10px] text-amber-300 font-semibold uppercase">
                      লাইভ স্ক্রলিং বার প্রিভিউ (Preview):
                    </span>
                    <p className="text-xs font-medium truncate">
                      ★ {noticeForm.title ? `${noticeForm.title}: ` : ''}
                      {noticeForm.text}
                    </p>
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSavingNotice}
                    onClick={async () => {
                      const draftToSave = { ...noticeForm };
                      setIsSavingNotice(true);
                      try {
                        const savedNotice = await adminSaveNotice({
                          ...draftToSave,
                          targetUserEmailsOrUids: draftToSave.targetUserEmailsOrUidsText
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        });
                        setNotices((prev) => {
                          const idx = prev.findIndex((item) => item.id === savedNotice.id);
                          const next =
                            idx >= 0
                              ? prev.map((item, i) => (i === idx ? savedNotice : item))
                              : [...prev, savedNotice];
                          return [...next].sort((a, b) => a.priority - b.priority);
                        });
                        setNoticeForm({
                          id: '',
                          title: '',
                          text: '',
                          placement: 'both',
                          category: 'system',
                          audience: 'all_users',
                          targetUserEmailsOrUidsText: '',
                          actionLink: '',
                          priority: 1,
                          publicationStatus: 'published',
                          startAt: '',
                          endAt: '',
                        });
                        showFeedback(
                          'success',
                          'ঘোষণাটি সফলভাবে Firebase-এ সংরক্ষিত হয়েছে।'
                        );
                      } catch (err) {
                        showFeedback(
                          'error',
                          err instanceof Error ? err.message : 'নোটিশ সংরক্ষণ ব্যর্থ।'
                        );
                      } finally {
                        setIsSavingNotice(false);
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {isSavingNotice ? 'সংরক্ষিত হচ্ছে...' : 'ঘোষণা সংরক্ষণ করুন'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Notices List */}
              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                {notices.length === 0 ? (
                  <p className="p-8 text-center text-slate-500">
                    এখনো কোনো কাস্টম ঘোষণা তৈরি করা হয়নি।
                  </p>
                ) : (
                  notices.map((n) => (
                    <div
                      key={n.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                          <span className="font-bold text-slate-900">
                            {n.title || 'ঘোষণা'}
                          </span>
                          <span>·</span>
                          <span>স্ট্যাটাস: {n.publicationStatus}</span>
                          <span>·</span>
                          <span>অডিয়েন্স: {n.audience || 'all_users'}</span>
                          <span>·</span>
                          <span>স্থান: {n.placement}</span>
                          {n.actionLink && (
                            <>
                              <span>·</span>
                              <span className="font-mono text-[#064E3B]">
                                লিংক: {n.actionLink}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-slate-800">{n.text}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setNoticeForm({
                              id: n.id,
                              title: n.title || '',
                              text: n.text,
                              placement: n.placement || 'both',
                              category: n.category || 'system',
                              audience: n.audience || 'all_users',
                              targetUserEmailsOrUidsText: (
                                n.targetUserEmailsOrUids || []
                              ).join(', '),
                              actionLink: n.actionLink || '',
                              priority: n.priority,
                              publicationStatus: n.publicationStatus || 'published',
                              startAt: n.startAt || '',
                              endAt: n.endAt || '',
                            })
                          }
                          className="px-3 py-1.5 rounded-lg border border-slate-200 font-semibold"
                        >
                          সম্পাদনা
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const prevNotices = [...notices];
                            setNotices((prev) => prev.filter((item) => item.id !== n.id));
                            try {
                              await adminDeleteNotice(n);
                              showFeedback('success', 'ঘোষণা মুছে ফেলা হয়েছে।');
                            } catch (err) {
                              setNotices(prevNotices);
                              showFeedback(
                                'error',
                                err instanceof Error ? err.message : 'ঘোষণা মুছে ফেলতে ত্রুটি হয়েছে।'
                              );
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-semibold"
                        >
                          ডিলিট
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 6: ORDER MANAGEMENT & SETTLEMENT */}
          {activeTab === 'orders' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                      ০৬. অর্ডার ম্যানেজমেন্ট ও রিসেলার প্রফিট সেটেলমেন্ট
                    </h2>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 text-[11px] font-bold">
                      <span className="w-2 h-2 rounded-full bg-emerald-600 animate-ping" />
                      লাইভ আপডেট সক্রিয় ({orders.length}টি অর্ডার)
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    রিসেলারদের কনফার্মকৃত সকল অর্ডার রিয়েল-টাইমে এখানে যুক্ত হয়। অর্ডারের সম্পূর্ণ বিবরণ, পণ্য তালিকা, কাস্টমার ঠিকানা ও স্ট্যাটাস পরিচালনা করুন।
                  </p>
                </div>

                {(newOrderAlertCount > 0 || latestNewOrderId) && (
                  <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-orange-50 border border-orange-300 text-orange-950 text-xs font-bold shadow-xs">
                    <span className="px-2 py-0.5 rounded-md bg-orange-600 text-white text-[10px] font-black uppercase">
                      NEW ORDER
                    </span>
                    <span>
                      নতুন কনফার্মকৃত অর্ডার এসেছে{latestNewOrderId ? ` (${latestNewOrderId})` : ''}!
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNewOrderAlertCount(0);
                        setLatestNewOrderId(null);
                      }}
                      className="ml-1 text-orange-700 hover:text-orange-950 underline text-[11px]"
                    >
                      ঠিক আছে
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="অর্ডার আইডি, কাস্টমার নাম, মোবাইল, জেলা/থানা, রিসেলার নাম বা UID দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm"
                  />
                </div>
                <select
                  value={orderStatusFilter}
                  onChange={(e) =>
                    setOrderStatusFilter(
                      e.target.value as typeof orderStatusFilter
                    )
                  }
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                >
                  <option value="all">সকল স্ট্যাটাস ({orders.length})</option>
                  <option value="pending">Pending (নতুন অর্ডার)</option>
                  <option value="approved">Approved (অ্যাপ্রুভড)</option>
                  <option value="confirmed">Confirmed (কনফার্মড)</option>
                  <option value="processing">Processing (প্রসেসিং)</option>
                  <option value="shipped">Courier / Shipped (কুরিয়ার)</option>
                  <option value="out_for_delivery">Out for Delivery (ডেলিভারির পথে)</option>
                  <option value="delivered">Delivered (ডেলিভারি সম্পন্ন)</option>
                  <option value="cancelled">Cancelled (বাতিল)</option>
                  <option value="returned">Returned (রিটার্ন)</option>
                  <option value="cancel_requested">
                    বাতিল অনুরোধ অপেক্ষমাণ (Cancel Requested)
                  </option>
                  <option value="return_requested">
                    রিটার্ন অনুরোধ অপেক্ষমাণ (Return Requested)
                  </option>
                </select>
                <select
                  value={orderZoneFilter}
                  onChange={(e) =>
                    setOrderZoneFilter(e.target.value as typeof orderZoneFilter)
                  }
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                >
                  <option value="all">সকল ডেলিভারি জোন</option>
                  <option value="inside_dhaka">ঢাকার ভেতরে (Inside Dhaka)</option>
                  <option value="outside_dhaka">ঢাকার বাইরে (Outside Dhaka)</option>
                </select>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                        <th className="py-3.5 px-4">অর্ডার আইডি, তারিখ ও রিসেলার</th>
                        <th className="py-3.5 px-4">অর্ডারকৃত পণ্য, ভ্যারিয়েন্ট ও মূল্য</th>
                        <th className="py-3.5 px-4">কাস্টমার ও সম্পূর্ণ ডেলিভারি ঠিকানা</th>
                        <th className="py-3.5 px-4 text-right">সাবটোটাল, ডেলিভারি ও মোট</th>
                        <th className="py-3.5 px-4">পেমেন্ট ও অর্ডার স্ট্যাটাস</th>
                        <th className="py-3.5 px-4 text-right">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredOrders.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-500">
                            কোনো অর্ডার পাওয়া যায়নি।
                          </td>
                        </tr>
                      ) : (
                        filteredOrders.map((o) => {
                          const orderItems =
                            o.cartItems && o.cartItems.length > 0
                              ? o.cartItems
                              : [
                                  {
                                    productId: o.productId,
                                    productName: o.productName || o.productNameSnapshot,
                                    productSku: o.productSKU || o.productSkuSnapshot,
                                    productSKU: o.productSKU || o.productSkuSnapshot,
                                    mainImage: o.productImageUrl || o.mainImageSnapshot || '',
                                    productImageUrl:
                                      o.productImageUrl || o.mainImageSnapshot || '',
                                    selectedColor: o.selectedColor || 'Default',
                                    selectedSize: o.selectedSize || 'Standard',
                                    selectedVariant:
                                      o.selectedVariant ||
                                      formatSelectedVariant(o.selectedSize, o.selectedColor),
                                    quantity: o.quantity,
                                    unitPrice: o.unitPrice ?? o.sellingPricePerUnitBdt,
                                    resellerPrice: o.resellerPrice ?? o.basePricePerUnitBdt,
                                    sellingPrice: o.sellingPrice ?? o.sellingPricePerUnitBdt,
                                    basePricePerUnitBdt: o.basePricePerUnitBdt,
                                    sellingPricePerUnitBdt: o.sellingPricePerUnitBdt,
                                    itemTotalBdt: o.quantitySubtotalBdt,
                                  },
                                ];

                          const resellerProfile = users.find((u) => u.uid === o.ownerUid);
                          const resellerDisplayName =
                            o.resellerName ||
                            o.ownerName ||
                            resellerProfile?.name ||
                            (o.ownerEmail ? o.ownerEmail.split('@')[0] : 'রিসেলার');
                          const customerThanaName = o.customerThana || o.area || 'N/A';
                          const isRecentNew =
                            Date.now() - new Date(o.createdAt).getTime() < 15 * 60 * 1000;

                          const statusBadgeMeta: Record<
                            string,
                            { label: string; className: string }
                          > = {
                            pending: {
                              label: 'Pending',
                              className: 'bg-amber-100 text-amber-900 border-amber-300',
                            },
                            approved: {
                              label: 'Approved',
                              className: 'bg-emerald-100 text-emerald-900 border-emerald-300',
                            },
                            confirmed: {
                              label: 'Confirmed',
                              className: 'bg-emerald-100 text-emerald-900 border-emerald-300',
                            },
                            processing: {
                              label: 'Processing',
                              className: 'bg-sky-100 text-sky-900 border-sky-300',
                            },
                            shipped: {
                              label: 'Courier',
                              className: 'bg-purple-100 text-purple-900 border-purple-300',
                            },
                            out_for_delivery: {
                              label: 'Out for Delivery',
                              className: 'bg-teal-100 text-teal-900 border-teal-300',
                            },
                            delivered: {
                              label: 'Delivered',
                              className: 'bg-teal-100 text-teal-950 border-teal-300',
                            },
                            cancelled: {
                              label: 'Cancelled',
                              className: 'bg-rose-100 text-rose-900 border-rose-300',
                            },
                            returned: {
                              label: 'Returned',
                              className: 'bg-orange-100 text-orange-900 border-orange-300',
                            },
                          };

                          const badge = statusBadgeMeta[o.status] || {
                            label: o.status,
                            className: 'bg-slate-100 text-slate-800 border-slate-300',
                          };

                          const paymentStatusLabel = o.freeDeliveryApplied
                            ? 'Free Delivery (COD)'
                            : o.paymentStatus === 'paid' || o.paymentVerificationStatus === 'verified'
                              ? 'Verified / Paid'
                              : o.deliveryChargePaymentStatus === 'pending_verification' ||
                                  o.paymentStatus === 'pending_verification'
                                ? `Pending Verification (${o.deliveryChargePaymentMethod?.toUpperCase() || 'MFS'})`
                                : 'Unpaid (COD)';

                          return (
                            <tr
                              key={o.orderId}
                              className={`hover:bg-slate-50/90 align-top transition-colors ${
                                isRecentNew ? 'bg-emerald-50/30' : ''
                              }`}
                            >
                              {/* 1. Order ID, Date/Time, Reseller Name & UID */}
                              <td className="py-3.5 px-4 space-y-1.5 min-w-[190px]">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono font-black text-slate-900 text-xs sm:text-sm">
                                    {o.orderId}
                                  </span>
                                  {isRecentNew && (
                                    <span className="px-1.5 py-0.5 rounded bg-orange-600 text-white text-[9px] font-black uppercase">
                                      NEW
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500">
                                  {formatDateTimeBn(o.createdAt)}
                                </div>
                                <div className="pt-1 border-t border-slate-100 space-y-0.5">
                                  <div className="text-[11px] font-bold text-slate-800">
                                    রিসেলার: <span className="text-[#064E3B]">{resellerDisplayName}</span>
                                  </div>
                                  {o.ownerEmail && (
                                    <div className="text-[10px] text-slate-500 truncate max-w-[180px]">
                                      {o.ownerEmail}
                                    </div>
                                  )}
                                  <div className="font-mono text-[10px] text-slate-500">
                                    UID: {o.ownerUid}
                                  </div>
                                </div>
                              </td>

                              {/* 2. Ordered Products (Multi-product support with image, size, color, variant, qty, selling price, subtotal) */}
                              <td className="py-3.5 px-4 min-w-[300px]">
                                <div className="space-y-2">
                                  {orderItems.map((item, idx) => {
                                    const resolvedImage = resolveOrderItemProductImage({
                                      item,
                                      order: o,
                                      catalogProducts: products,
                                    });
                                    const displaySku = item.productSKU || item.productSku;
                                    const displaySize = item.selectedSize || 'Standard';
                                    const displayColor = item.selectedColor || 'Default';
                                    const displayVariant =
                                      item.selectedVariant ||
                                      formatSelectedVariant(displaySize, displayColor);
                                    const displayUnitPrice =
                                      item.unitPrice ??
                                      item.sellingPrice ??
                                      item.sellingPricePerUnitBdt;
                                    const displayBasePrice =
                                      item.resellerPrice ?? item.basePricePerUnitBdt;

                                    return (
                                      <div
                                        key={`${item.productId}-${idx}`}
                                        className="flex items-start gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/90"
                                      >
                                        <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0 shadow-2xs">
                                          <SmartImage
                                            src={resolvedImage.imageUrl}
                                            fallbackSrc={resolvedImage.fallbackUrl}
                                            alt={item.productName}
                                            unavailableBadgeText="ঐতিহাসিক ছবি নেই"
                                            className="w-full h-full object-cover"
                                          />
                                        </div>
                                        <div className="min-w-0 flex-1 space-y-1">
                                          <div className="flex items-start justify-between gap-1.5">
                                            <div className="font-bold text-slate-900 text-xs leading-snug">
                                              {item.productName}
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                                              {item.productId && (
                                                <span className="font-mono text-[9.5px] font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded border border-slate-200">
                                                  ID: {item.productId}
                                                </span>
                                              )}
                                              {displaySku && (
                                                <span className="font-mono text-[10px] font-bold bg-slate-200/80 text-slate-700 px-1.5 py-0.5 rounded">
                                                  {displaySku}
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                                            <span>
                                              সাইজ: <b className="text-slate-900">{displaySize}</b>
                                            </span>
                                            <span>·</span>
                                            <span>
                                              রঙ: <b className="text-slate-900">{displayColor}</b>
                                            </span>
                                            <span>·</span>
                                            <span>
                                              পরিমাণ: <b className="text-slate-900">{item.quantity} পিস</b>
                                            </span>
                                          </div>
                                          <div className="text-[10px] text-slate-500 font-medium">
                                            ভ্যারিয়েন্ট: <span className="text-slate-700">{displayVariant}</span>
                                          </div>
                                          {resolvedImage.source === 'unavailable' && (
                                            <div className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded inline-block">
                                              ঐতিহাসিক ছবি পাওয়া যায়নি (Historical image unavailable)
                                            </div>
                                          )}
                                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono pt-0.5">
                                            <span className="text-slate-600">
                                              বিক্রয়মূল্য: <b className="text-slate-900">৳{displayUnitPrice}</b>{' '}
                                              <span className="text-slate-400">(বেস: ৳{displayBasePrice})</span>
                                            </span>
                                            <span className="font-bold text-[#064E3B]">
                                              সাবটোটাল: ৳{item.itemTotalBdt}
                                            </span>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                  {orderItems.length > 1 && (
                                    <div className="text-[11px] font-bold text-indigo-800 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200 inline-block">
                                      মোট {orderItems.length}টি ভিন্ন পণ্য · সর্বমোট {o.quantity} পিস
                                    </div>
                                  )}
                                </div>
                              </td>

                              {/* 3. Customer Name, Mobile, District, Thana/Upazila, Complete Delivery Address */}
                              <td className="py-3.5 px-4 space-y-1 min-w-[220px]">
                                <div className="font-bold text-slate-900 text-xs">
                                  {o.customerFullName}
                                </div>
                                <div className="font-mono font-bold text-[#064E3B] text-xs">
                                  📞 {o.customerMobile}
                                </div>
                                <div className="text-[11px] text-slate-700">
                                  <b>জেলা:</b> {o.district} · <b>থানা/উপজেলা:</b> {customerThanaName}
                                </div>
                                {o.villageArea && (
                                  <div className="text-[11px] text-slate-600">
                                    <b>গ্রাম/এলাকা:</b> {o.villageArea}
                                  </div>
                                )}
                                <div className="text-[11px] text-slate-600 bg-slate-50 p-1.5 rounded-lg border border-slate-200/70 leading-relaxed">
                                  <b>সম্পূর্ণ ঠিকানা:</b> {o.deliveryAddress}
                                </div>
                              </td>

                              {/* 4. Complete 13-Field Financial, Delivery Charge, Return Fee & Wallet Settlement Breakdown */}
                              <td className="py-3.5 px-4 text-right font-mono-price space-y-1 min-w-[255px]">
                                {(() => {
                                  const orderResellerWallet = wallets.find(
                                    (w) => w.resellerUid === o.ownerUid
                                  );
                                  const breakdown = calculateOrderProfitSettlementBreakdown(
                                    o,
                                    orderResellerWallet?.outstandingReturnChargesBdt ?? 0
                                  );
                                  const isAdminPriceOrder = breakdown.grossProfitBdt <= 0;
                                  const zoneLabel =
                                    o.deliveryZone === 'inside_dhaka'
                                      ? 'Inside Dhaka (ঢাকার ভেতরে)'
                                      : 'Outside Dhaka (ঢাকার বাইরে)';
                                  const paymentRef =
                                    o.deliveryChargeTransactionId ||
                                    o.sslTransactionId ||
                                    'N/A';
                                  const returnFeeVal =
                                    o.status === 'returned' || o.returnFeeDeducted
                                      ? o.returnFeeDeductedBdt ?? breakdown.applicableDeliveryChargeBdt
                                      : 0;
                                  const resellerLiabilityVal = Math.max(
                                    orderResellerWallet?.outstandingReturnChargesBdt ?? 0,
                                    (orderResellerWallet?.availableBalanceBdt ?? 0) < 0
                                      ? Math.abs(orderResellerWallet?.availableBalanceBdt ?? 0)
                                      : 0,
                                    o.returnFeeLiabilityCreatedBdt ?? 0
                                  );
                                  const walletSettlementStatusText = o.settlementTransactionId
                                    ? `Settled (${o.settlementTransactionId})`
                                    : o.status === 'returned'
                                      ? 'Return Fee Applied'
                                      : o.status === 'cancelled'
                                        ? 'Cancelled'
                                        : o.status === 'delivered'
                                          ? 'Awaiting Settlement'
                                          : 'Pending Delivery';

                                  return (
                                    <>
                                      <div className="flex items-center justify-end gap-1 pb-0.5">
                                        <span
                                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                            isAdminPriceOrder
                                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                          }`}
                                        >
                                          {isAdminPriceOrder
                                            ? 'Scenario A: Admin Price (৳0 Profit)'
                                            : 'Scenario B: Reseller Profit Order'}
                                        </span>
                                      </div>
                                      <div className="text-[11px] text-slate-600">
                                        ১. Admin Price: <b className="text-slate-900">{formatBdtPrice(breakdown.productCostBdt)}</b>
                                      </div>
                                      <div className="text-[11px] text-slate-600">
                                        ২. Reseller Selling Price: <b className="text-slate-900">{formatBdtPrice(breakdown.sellingPriceSubtotalBdt)}</b>
                                      </div>
                                      <div className="text-[11px] text-slate-600">
                                        ৩. Gross Reseller Profit: <b className="text-[#064E3B]">{formatBdtPrice(breakdown.grossProfitBdt)}</b>
                                      </div>
                                      <div className="text-[11px] text-slate-600">
                                        ৪. Delivery Zone: <b className="text-slate-900">{zoneLabel}</b>
                                      </div>
                                      <div className="text-[11px] text-slate-600">
                                        ৫. Applicable Delivery Charge: <b className="text-slate-900">{formatBdtPrice(breakdown.applicableDeliveryChargeBdt)}</b>
                                      </div>
                                      <div className="text-[10px] text-slate-600">
                                        ৬. Customer Delivery Charge Collected:{' '}
                                        <b className={o.customerDeliveryChargeCollected ? 'text-emerald-700' : 'text-amber-700'}>
                                          {o.customerDeliveryChargeCollected === true
                                            ? 'Yes (হ্যাঁ)'
                                            : o.customerDeliveryChargeCollected === false
                                              ? 'No (না)'
                                              : 'No (না)'}
                                        </b>
                                      </div>
                                      <div className="text-[10px] text-slate-600">
                                        ৭. Reseller Delivery Charge Paid:{' '}
                                        <b className={breakdown.deliveryChargePaid ? 'text-emerald-700' : 'text-rose-700'}>
                                          {breakdown.deliveryChargePaid ? 'Yes (হ্যাঁ)' : 'No (না)'}
                                        </b>
                                      </div>
                                      <div className="text-[10px] text-slate-600">
                                        ৮. Payment Reference: <b className="font-mono text-slate-800">{paymentRef}</b>
                                      </div>
                                      <div className="text-[11px] text-slate-600">
                                        ৯. Profit Deduction: <b className="text-rose-700">-{formatBdtPrice(breakdown.deliveryChargeDeductionBdt)}</b>
                                      </div>
                                      <div className="text-[11px] text-[#064E3B] font-black">
                                        ১০. Final Net Profit: +{formatBdtPrice(o.netProfitCreditedBdt ?? breakdown.finalWalletCreditBdt)}
                                      </div>
                                      <div className="text-[10px] text-slate-600">
                                        ১১. Return Fee:{' '}
                                        <b className={returnFeeVal > 0 ? 'text-rose-700' : 'text-slate-700'}>
                                          {formatBdtPrice(returnFeeVal)}
                                        </b>
                                      </div>
                                      <div className="text-[10px] text-slate-600">
                                        ১২. Outstanding Reseller Liability:{' '}
                                        <b className={resellerLiabilityVal > 0 ? 'text-rose-700' : 'text-slate-700'}>
                                          {formatBdtPrice(resellerLiabilityVal)}
                                        </b>
                                      </div>
                                      <div className="text-[10px] text-slate-600">
                                        ১৩. Wallet Settlement Status:{' '}
                                        <b className="text-indigo-800">{walletSettlementStatusText}</b>
                                      </div>
                                      <div className="text-xs sm:text-sm font-black text-slate-900 pt-1 border-t border-slate-100">
                                        কাস্টমার দেয় মোট: {formatBdtPrice(o.customerPayableTotalBdt)}
                                      </div>
                                    </>
                                  );
                                })()}
                              </td>

                              {/* 5. Payment Status & Order Status Badge */}
                              <td className="py-3.5 px-4 space-y-1.5 min-w-[160px]">
                                <div>
                                  <span
                                    className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-black border ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-700 font-semibold">
                                  পেমেন্ট: <span className="font-bold text-slate-900">{paymentStatusLabel}</span>
                                </div>
                                {o.deliveryChargeTransactionId && (
                                  <div className="text-[10px] font-mono bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded text-amber-900 inline-block">
                                    TrxID: {o.deliveryChargeTransactionId}
                                  </div>
                                )}
                                {o.cancelRequestStatus === 'requested' && (
                                  <div className="text-[11px] text-rose-700 font-semibold">
                                    ⚠ বাতিল অনুরোধ: {o.cancelReason}
                                  </div>
                                )}
                                {o.returnRequestStatus === 'requested' && (
                                  <div className="text-[11px] text-orange-700 font-semibold">
                                    ⚠ রিটার্ন অনুরোধ: {o.returnReason}
                                  </div>
                                )}
                                {o.settlementTransactionId && (
                                  <div className="text-[11px] text-emerald-700 font-mono">
                                    ✓ সেটেলড ({o.settlementTransactionId})
                                  </div>
                                )}
                              </td>

                              {/* 6. Quick Status Selector & Action Button */}
                              <td className="py-3.5 px-4 text-right align-middle space-y-2 min-w-[205px]">
                                {(VALID_ADMIN_ORDER_TRANSITIONS[o.status] || []).length > 0 && (
                                  <div className="flex items-center justify-end gap-1.5">
                                    <select
                                      aria-label={`Quick status update for ${o.orderId}`}
                                      disabled={Boolean(updatingOrderIds[o.orderId])}
                                      value={o.status}
                                      onChange={(e) => {
                                        const targetSt = e.target.value as OrderLifecycleStatus;
                                        if (targetSt !== o.status) {
                                          void handleQuickOrderStatusChange(o, targetSt);
                                        }
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50/70 hover:bg-emerald-50 text-emerald-950 font-bold text-[11px] focus:outline-none cursor-pointer disabled:opacity-50"
                                    >
                                      <option value={o.status}>
                                        দ্রুত স্ট্যাটাস: {o.status.toUpperCase()}
                                      </option>
                                      {(VALID_ADMIN_ORDER_TRANSITIONS[o.status] || []).map(
                                        (nextSt) => (
                                          <option key={nextSt} value={nextSt}>
                                            → {nextSt.toUpperCase()} করুন
                                          </option>
                                        )
                                      )}
                                    </select>
                                    {updatingOrderIds[o.orderId] && (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700 shrink-0" />
                                    )}
                                  </div>
                                )}
                                <div className="space-y-1.5 flex flex-col items-end">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenOrderModal(o)}
                                    className="w-full px-3.5 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer text-center"
                                  >
                                    বিস্তারিত ও স্ট্যাটাস আপডেট
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setShippingLabelOrder(o)}
                                    className="w-full px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 hover:bg-indigo-100 text-indigo-900 font-bold text-[11px] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                    <span>লেবেল ও ইনভয়েস</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 6B: PAYMENT GATEWAYS & DELIVERY PAYMENT VERIFICATION */}
          {activeTab === 'payment_gateways' && (
            <PaymentGatewayAdminSection orders={orders} onFeedback={showFeedback} />
          )}

          {/* TAB 7: DELIVERY, COURIER & SETTLEMENT SETTINGS */}
          {activeTab === 'delivery_settings' && (
            <div className="space-y-6 max-w-4xl">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                  ০৭. ডেলিভারি চার্জ, কুরিয়ার সার্ভিস ও সেটেলমেন্ট নীতিমালা
                </h2>
                <p className="text-xs text-slate-600">
                  ডেলিভারি চার্জ পরিবর্তন শুধুমাত্র নতুন অর্ডারের ক্ষেত্রে প্রযোজ্য হবে; পূর্ববর্তী অর্ডারের মোট মূল্য অপরিবর্তিত থাকবে। ডেলিভারি সময়সীমা সবসময় আনুমানিক (Estimate) হিসেবে প্রদর্শিত হয়।
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ঢাকার ভেতরে ডেলিভারি চার্জ (৳) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      value={settingsDraft.insideDhakaDeliveryFeeBdt}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          insideDhakaDeliveryFeeBdt: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-price"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ঢাকার বাইরে ডেলিভারি চার্জ (৳) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      value={settingsDraft.outsideDhakaDeliveryFeeBdt}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          outsideDhakaDeliveryFeeBdt: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-price"
                    />
                  </div>

                  {/* Free Delivery Policy Toggle & Actual Courier Costs */}
                  <div className="sm:col-span-2 p-4 bg-orange-50/70 border border-orange-200 rounded-xl space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <Truck className="w-4 h-4 text-orange-600" />
                          প্রথম ৩টি সফল ডেলিভারি ও ডেলিভারি চার্জ সেটেলমেন্ট পলিসি
                        </h4>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                          নতুন রিসেলারদের প্রথম ৩টি অর্ডারে অগ্রিম ডেলিভারি চার্জ পরিশোধ বাধ্যতামূলক। ৩টি সফল ডেলিভারি সম্পন্ন হলে চেকআউটে অগ্রিম পেমেন্ট ঐচ্ছিক হবে, তবে ডেলিভারি চার্জ কখনোই ফ্রি (৳০) হবে না। অগ্রিম ডেলিভারি চার্জ পরিশোধ না করা হলে অর্ডার ডেলিভারি সম্পন্ন হওয়ার পর রিসেলারের গ্রস লাভ থেকে প্রযোজ্য কুরিয়ার চার্জ (ঢাকার ভেতরে ৳৮০ / ঢাকার বাইরে ৳১৩০) কেটে বাকি নিট লাভ ওয়ালেটে যোগ হবে।
                        </p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={settingsDraft.freeDeliveryAfterThreeOrdersEnabled !== false}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              freeDeliveryAfterThreeOrdersEnabled: e.target.checked,
                            })
                          }
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-600" />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-orange-200/80">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          ঢাকার ভেতরে কুরিয়ার পার্টনারের আসল খরচ (৳)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={settingsDraft.actualCourierCostInsideDhakaBdt ?? 55}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              actualCourierCostInsideDhakaBdt: Number(e.target.value),
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono-price"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          ঢাকার বাইরে কুরিয়ার পার্টনারের আসল খরচ (৳)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={settingsDraft.actualCourierCostOutsideDhakaBdt ?? 110}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              actualCourierCostOutsideDhakaBdt: Number(e.target.value),
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono-price"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ঢাকার ভেতরে আনুমানিক সময় (বাংলা)
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.insideDhakaDaysBn || ''}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          insideDhakaDaysBn: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ঢাকার বাইরে আনুমানিক সময় (বাংলা)
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.outsideDhakaDaysBn || ''}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          outsideDhakaDaysBn: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      সর্বনিম্ন উত্তোলনযোগ্য পরিমাণ (৳) — ফাঁকা রাখলে কোনো সীমা নেই
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={settingsDraft.minimumWithdrawalAmountBdt ?? ''}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          minimumWithdrawalAmountBdt:
                            e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder="নির্ধারিত নয় (Null)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-price"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      রিটার্ন যোগ্যতার সময়সীমা (দিন) — সেটেলমেন্ট নীতিমালার জন্য
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={settingsDraft.returnEligibilityDays ?? ''}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          returnEligibilityDays:
                            e.target.value === '' ? null : Number(e.target.value),
                          settlementPolicyConfigured: e.target.value !== '',
                        })
                      }
                      placeholder="যেমন: 7"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    সমর্থিত কুরিয়ার সার্ভিসসমূহ (কমা দিয়ে লিখুন)
                  </label>
                  <input
                    type="text"
                    value={couriersText}
                    onChange={(e) => setCouriersText(e.target.value)}
                    placeholder="Steadfast Courier, Pathao Courier, RedX, Sundarban Courier"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    কুরিয়ার ট্র্যাকিং URL টেমপ্লেট
                  </label>
                  <input
                    type="text"
                    value={settingsDraft.courierTrackingUrlTemplate || ''}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        courierTrackingUrlTemplate: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    অর্ডার প্রসেসিং নির্দেশিকা (Internal Order Processing Instructions)
                  </label>
                  <textarea
                    rows={3}
                    value={settingsDraft.orderProcessingInstructionsBn || ''}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        orderProcessingInstructionsBn: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isSavingSettings}
                    onClick={async () => {
                      setIsSavingSettings(true);
                      try {
                        const updated = await adminSaveStoreSettings({
                          ...settingsDraft,
                          supportedCouriers: couriersText
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        });
                        onStoreSettingsUpdated(updated);
                        showFeedback(
                          'success',
                          'ডেলিভারি ও কুরিয়ার সেটিংস সফলভাবে সংরক্ষিত হয়েছে।'
                        );
                      } catch (err) {
                        showFeedback(
                          'error',
                          err instanceof Error ? err.message : 'সেটিংস সংরক্ষণ ব্যর্থ।'
                        );
                      } finally {
                        setIsSavingSettings(false);
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {isSavingSettings ? 'সংরক্ষিত হচ্ছে...' : 'ডেলিভারি সেটিংস সংরক্ষণ করুন'}
                    </span>
                  </button>
                </div>
              </div>

              <CourierApiAdminSection />
            </div>
          )}

          {/* TAB 8: WITHDRAWAL & WALLET ADMINISTRATION */}
          {activeTab === 'withdrawals' && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                  ০৮. উত্তোলন অনুরোধ ও ওয়ালেট লেজার প্রশাসন (Withdrawals & Ledger)
                </h2>
                <p className="text-xs text-slate-600">
                  কোনো স্বয়ংক্রিয় bKash/Nagad পেমেন্ট গেটওয়ে সংযুক্ত নেই। অ্যাডমিনকে প্রকৃতপক্ষে ম্যানুয়ালি টাকা পাঠানোর পর TrxID যাচাই করে &quot;Paid&quot; হিসেবে রেকর্ড করতে হবে।
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={withdrawalSearch}
                    onChange={(e) => setWithdrawalSearch(e.target.value)}
                    placeholder="রিকোয়েস্ট আইডি, রিসেলার UID, নাম বা মোবাইল নম্বর দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm"
                  />
                </div>
                <select
                  value={withdrawalStatusFilter}
                  onChange={(e) =>
                    setWithdrawalStatusFilter(
                      e.target.value as typeof withdrawalStatusFilter
                    )
                  }
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                >
                  <option value="all">সকল স্ট্যাটাস</option>
                  <option value="pending">Pending (নতুন অনুরোধ)</option>
                  <option value="approved">Approved</option>
                  <option value="processing">Processing</option>
                  <option value="paid">Paid (পরিশোধিত)</option>
                  <option value="rejected">Rejected (প্রত্যাখ্যাত)</option>
                </select>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-3 px-4">রিকোয়েস্ট আইডি ও তারিখ</th>
                        <th className="py-3 px-4">রিসেলার</th>
                        <th className="py-3 px-4">মাধ্যম ও প্রাপক নম্বর</th>
                        <th className="py-3 px-4 text-right">পরিমাণ (৳)</th>
                        <th className="py-3 px-4">স্ট্যাটাস ও রেফারেন্স</th>
                        <th className="py-3 px-4 text-right">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredWithdrawals.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500">
                            কোনো উত্তোলন অনুরোধ পাওয়া যায়নি।
                          </td>
                        </tr>
                      ) : (
                        filteredWithdrawals.map((w) => (
                          <tr key={w.requestId} className="hover:bg-slate-50/80">
                            <td className="py-3 px-4">
                              <div className="font-mono font-bold text-slate-900">
                                {w.requestId}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {formatDateTimeBn(w.createdAt)}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">
                                {w.resellerName}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono">
                                {w.resellerEmail} · UID: {w.resellerUid.slice(0, 10)}...
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-bold uppercase text-slate-900">
                                {w.paymentMethod}
                              </div>
                              <div className="font-mono text-slate-600">
                                {w.maskedRecipientMobile} ({w.recipientMobile})
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono-price font-bold text-[#064E3B]">
                              {formatBdtPrice(w.amountBdt)}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-bold uppercase text-slate-900">
                                {w.status}
                              </div>
                              {w.paymentReference && (
                                <div className="font-mono text-[11px] text-emerald-700">
                                  TrxID: {w.paymentReference}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedWithdrawalModal(w);
                                  setWithdrawalAdminNote(w.adminNote || '');
                                  setWithdrawalPaymentRef(w.paymentReference || '');
                                  setManualPayoutVerified(false);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold"
                              >
                                রিভিউ ও নিষ্পত্তি
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* RESELLER WALLET DEPOSIT MANAGEMENT & SETTINGS SECTION */}
              <DepositManagementAdminSection
                walletDeposits={walletDeposits}
                wallets={wallets}
                orders={orders}
                onNotify={(type, text) =>
                  showFeedback(type === 'error' ? 'error' : 'success', text)
                }
              />
            </div>
          )}

          {/* DEDICATED DEPOSIT MANAGEMENT TAB */}
          {activeTab === 'deposit_management' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    ডিপোজিট ম্যানেজমেন্ট ও পেমেন্ট সেটিংস (Deposit Management)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    রিসেলার ওয়ালেট ডিপোজিট ও অর্ডার পেমেন্টের জন্য বিকাশ/নগদ/ব্যাংক নম্বর, অ্যাকাউন্ট টাইপ, বাংলা নির্দেশনা এবং সকল পেমেন্ট রিকোয়েস্ট যাচাই ও অনুমোদন করুন।
                  </p>
                </div>
              </div>

              <DepositManagementAdminSection
                walletDeposits={walletDeposits}
                wallets={wallets}
                orders={orders}
                onNotify={(type, text) =>
                  showFeedback(type === 'error' ? 'error' : 'success', text)
                }
              />
            </div>
          )}

          {/* TAB 9: REVIEWS MODERATION */}
          {activeTab === 'reviews' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    ০৯. রিভিউ ও কনটেন্ট মডারেশন (Reviews Moderation)
                  </h2>
                  <p className="text-xs text-slate-600">
                    পণ্যভিত্তিক রিভিউ যাচাই, রিপোর্টকৃত কনটেন্ট পর্যালোচনা, অনুমোদন (Approve), লুকানো (Hide), পুনরুদ্ধার (Restore) বা ডিলিট করুন।
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-200/75 rounded-lg overflow-x-auto">
                  {(
                    [
                      ['all', 'সব'],
                      ['pending', 'Pending'],
                      ['approved', 'Approved'],
                      ['rejected', 'Rejected'],
                      ['hidden', 'Hidden'],
                    ] as const
                  ).map(([st, label]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setReviewFilter(st)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                        reviewFilter === st
                          ? 'bg-[#064E3B] text-white'
                          : 'text-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Filter by Product, Rating, Sentiment, and Reported Status */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    পণ্য অনুযায়ী ফিল্টার (Product)
                  </label>
                  <select
                    value={reviewProductFilter}
                    onChange={(e) => setReviewProductFilter(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="ALL">সকল পণ্য</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    পজিটিভ / নেগেটিভ ফিল্টার
                  </label>
                  <select
                    value={reviewSentimentFilter}
                    onChange={(e) => setReviewSentimentFilter(e.target.value as 'all' | 'positive' | 'negative')}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="all">সকল ধরন (All)</option>
                    <option value="positive">পজিটিভ রিভিউ (৪-৫★)</option>
                    <option value="negative">নেগেটিভ / পরামর্শমূলক (১-৩★)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    রেটিং অনুযায়ী ফিল্টার (Rating)
                  </label>
                  <select
                    value={reviewRatingFilter}
                    onChange={(e) => setReviewRatingFilter(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="ALL">সকল স্টার রেটিং</option>
                    <option value="5">5 ★ স্টার</option>
                    <option value="4">4 ★ স্টার</option>
                    <option value="3">3 ★ স্টার</option>
                    <option value="2">2 ★ স্টার</option>
                    <option value="1">1 ★ স্টার</option>
                  </select>
                </div>
                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 font-semibold text-rose-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reviewReportedOnly}
                      onChange={(e) => setReviewReportedOnly(e.target.checked)}
                    />
                    <span>শুধুমাত্র রিপোর্টকৃত রিভিউ (Reported Only)</span>
                  </label>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                {filteredReviews.length === 0 ? (
                  <p className="p-8 text-center text-slate-500">
                    কোনো রিভিউ পাওয়া যায়নি।
                  </p>
                ) : (
                  filteredReviews.map((r) => (
                    <div key={r.reviewId} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900">
                            {r.authorName}
                          </span>
                          <span className="text-slate-500">({r.authorEmail})</span>
                          <span>·</span>
                          <span className="font-mono text-amber-600 font-bold">
                            ★ {r.rating}/5
                          </span>
                          <span>·</span>
                          <span className="font-semibold text-[#064E3B]">
                            {r.productName || 'Al Fatiha Dropshipping Platform'}
                          </span>
                          {r.orderId && (
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-900 border border-blue-200 text-[10px] font-mono font-bold">
                              অর্ডার: #{r.orderId}
                            </span>
                          )}
                          {r.isVerifiedPurchase && (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-semibold">
                              ✓ Verified Purchase
                            </span>
                          )}
                          {r.isReported && (
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 text-[10px] font-bold">
                              ⚠ Reported: {r.reportReason || 'Flagged by user'}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">
                          স্ট্যাটাস: <strong>{r.moderationStatus.toUpperCase()}</strong> ·{' '}
                          {formatDateTimeBn(r.createdAt)}
                        </span>
                      </div>
                      <p className="text-slate-800 leading-relaxed">{r.comment}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={
                            moderationNotesMap[r.reviewId] ?? r.moderationNote ?? ''
                          }
                          onChange={(e) =>
                            setModerationNotesMap({
                              ...moderationNotesMap,
                              [r.reviewId]: e.target.value,
                            })
                          }
                          placeholder="মডারেশন কারণ / নোট লিখুন..."
                          className="px-3 py-1.5 rounded-lg border border-slate-200 flex-1 min-w-[200px]"
                        />
                        {(
                          [
                            ['approved', 'Approve / Restore', 'bg-emerald-700 text-white'],
                            ['rejected', 'Reject', 'bg-rose-600 text-white'],
                            ['hidden', 'Hide', 'bg-slate-700 text-white'],
                          ] as const
                        ).map(([st, label, cls]) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              const prevReviews = [...reviews];
                              const noteVal =
                                moderationNotesMap[r.reviewId] ??
                                r.moderationNote ??
                                '';
                              // Optimistically update review status immediately
                              setReviews((prev) =>
                                prev.map((item) =>
                                  item.reviewId === r.reviewId
                                    ? {
                                        ...item,
                                        moderationStatus: st,
                                        moderationNote: noteVal,
                                        updatedAt: new Date().toISOString(),
                                      }
                                    : item
                                )
                              );
                              try {
                                await adminModerateReview({
                                  review: r,
                                  moderationStatus: st,
                                  moderationNote: noteVal,
                                });
                                showFeedback(
                                  'success',
                                  `রিভিউ স্ট্যাটাস "${st}" হিসেবে সংরক্ষিত হয়েছে।`
                                );
                              } catch (err) {
                                setReviews(prevReviews);
                                showFeedback(
                                  'error',
                                  err instanceof Error ? err.message : 'রিভিউ আপডেট ব্যর্থ হয়েছে।'
                                );
                              }
                            }}
                            className={`px-3 py-1.5 rounded-lg font-semibold ${cls}`}
                          >
                            {label}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={async () => {
                            const prevReviews = [...reviews];
                            setReviews((prev) =>
                              prev.filter((item) => item.reviewId !== r.reviewId)
                            );
                            try {
                              await adminDeleteReview({
                                review: r,
                                reason:
                                  moderationNotesMap[r.reviewId] ||
                                  'অ্যাডমিন মডারেশন কর্তৃক অপসারিত',
                              });
                              showFeedback(
                                'success',
                                'রিভিউটি স্থায়ীভাবে মুছে ফেলা হয়েছে।'
                              );
                            } catch (err) {
                              setReviews(prevReviews);
                              showFeedback(
                                'error',
                                err instanceof Error ? err.message : 'রিভিউ মুছে ফেলতে ত্রুটি হয়েছে।'
                              );
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-semibold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 10: SUPPORT TICKETS */}
          {activeTab === 'support_tickets' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    ১০. সাপোর্ট টিকিট ম্যানেজমেন্ট (Customer & Reseller Support)
                  </h2>
                  <p className="text-xs text-slate-600">
                    টিকিট কথোপকথন থ্রেড দেখুন, উত্তর পাঠান, স্টাফ অ্যাসাইন করুন এবং গোপন অ্যাডমিন ইন্টারনাল নোট সংরক্ষণ করুন।
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-200/75 rounded-lg overflow-x-auto">
                  {(
                    [
                      ['all', 'সব'],
                      ['open', 'Open'],
                      ['in_progress', 'In Progress'],
                      ['waiting_for_user', 'Waiting for User'],
                      ['resolved', 'Resolved'],
                      ['closed', 'Closed'],
                    ] as const
                  ).map(([st, label]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTicketStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                        ticketStatusFilter === st
                          ? 'bg-[#064E3B] text-white'
                          : 'text-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Ticket Search & Category Filter */}
              <div className="flex flex-col sm:flex-row gap-3 text-xs">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={ticketSearch}
                    onChange={(e) => setTicketSearch(e.target.value)}
                    placeholder="টিকিট আইডি, বিষয়, গ্রাহকের নাম বা ইমেইল দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
                <select
                  value={ticketCategoryFilter}
                  onChange={(e) => setTicketCategoryFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                >
                  <option value="all">সকল ক্যাটাগরি (All Categories)</option>
                  <option value="account_problem">Account Problem (অ্যাকাউন্ট সমস্যা)</option>
                  <option value="payment_problem">Payment Problem (পেমেন্ট সমস্যা)</option>
                  <option value="subscription_problem">Subscription Problem (সাবস্ক্রিপশন সমস্যা)</option>
                  <option value="product_problem">Product Problem (পণ্য সংক্রান্ত সমস্যা)</option>
                  <option value="order_problem">Order Problem (অর্ডার সংক্রান্ত সমস্যা)</option>
                  <option value="wallet_withdrawal_problem">Wallet / Withdrawal Problem (ওয়ালেট / উত্তোলন)</option>
                  <option value="technical_problem">Technical Problem (টেকনিক্যাল সমস্যা)</option>
                  <option value="order_issue">Order Issue (Legacy)</option>
                  <option value="payment_issue">Payment Issue (Legacy)</option>
                  <option value="subscription_issue">Subscription Issue (Legacy)</option>
                  <option value="withdrawal_issue">Withdrawal Issue (Legacy)</option>
                  <option value="product_issue">Product Issue (Legacy)</option>
                  <option value="delivery_delay">Delivery Delay</option>
                  <option value="return_dispute">Return Dispute</option>
                  <option value="other">Other (অন্যান্য)</option>
                </select>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                {filteredTickets.length === 0 ? (
                  <p className="p-8 text-center text-slate-500">
                    কোনো সাপোর্ট টিকিট পাওয়া যায়নি।
                  </p>
                ) : (
                  filteredTickets.map((t) => {
                    const internalNote = internalNotesMap[t.ticketId];
                    return (
                      <div
                        key={t.ticketId}
                        className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          t.adminUnread ? 'bg-amber-50/40' : ''
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap text-slate-500">
                            <span className="font-mono font-bold text-slate-900">
                              {t.ticketId}
                            </span>
                            {t.adminUnread && (
                              <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                নতুন মেসেজ (Unread)
                              </span>
                            )}
                            {t.priority && (
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  t.priority === 'urgent'
                                    ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                    : t.priority === 'high'
                                      ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                                }`}
                              >
                                Priority: {t.priority}
                              </span>
                            )}
                            <span>·</span>
                            <span>ক্যাটাগরি: {t.category}</span>
                            {t.orderId && (
                              <>
                                <span>·</span>
                                <span className="font-mono">অর্ডার: {t.orderId}</span>
                              </>
                            )}
                            {t.assignedAdminEmail && (
                              <>
                                <span>·</span>
                                <span className="text-[#064E3B] font-semibold">
                                  Assigned: {t.assignedAdminEmail}
                                </span>
                              </>
                            )}
                          </div>
                          <h4 className="font-bold text-slate-900 text-sm">
                            {t.subject}
                          </h4>
                          <p className="text-slate-600 line-clamp-2">
                            {t.lastMessagePreview || t.description}
                          </p>
                          <div className="text-[11px] text-slate-500">
                            প্রেরক: {t.resellerName} ({t.resellerEmail}) · UID:{' '}
                            <span className="font-mono">{t.resellerUid}</span> · স্ট্যাটাস:{' '}
                            <strong className="uppercase text-slate-800">{t.status}</strong>
                            {internalNote?.internalNote && (
                              <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                                Internal Note সংরক্ষিত
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTicketModal(t);
                            setTicketReplyDraft('');
                            setTicketNextStatus(
                              t.status === 'open' ? 'in_progress' : t.status
                            );
                            setTicketNextPriority(t.priority || 'normal');
                            setTicketAssignedStaffEmail(
                              t.assignedAdminEmail || adminAuth.adminEmail || ''
                            );
                            setTicketInternalNoteDraft(
                              internalNotesMap[t.ticketId]?.internalNote || ''
                            );
                          }}
                          className="px-3.5 py-2 rounded-lg bg-[#064E3B] text-white font-semibold shrink-0 self-start sm:self-center"
                        >
                          লাইভ চ্যাট ও উত্তর দিন
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 11: WEBSITE SETTINGS, POLICIES & COMPANY INFORMATION */}
          {activeTab === 'policies_company' && siteContentDraft && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    ১১. ওয়েবসাইট সেটিংস, ব্র্যান্ডিং, যোগাযোগ ও নীতিমালা (Website Settings & Policies)
                  </h2>
                  <p className="text-xs text-slate-600">
                    ওয়েবসাইটের নাম, লোগো, যোগাযোগের তথ্য, সোশ্যাল লিংক, ভাষা সেটিংস এবং সকল নীতিমালা এখান থেকে নিয়ন্ত্রণ করুন।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPolicyPreview(!showPolicyPreview)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold"
                >
                  {showPolicyPreview ? 'সম্পাদনা মোডে ফিরুন' : 'পাবলিক প্রিভিউ দেখুন'}
                </button>
              </div>

              {showPolicyPreview ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-xs sm:text-sm">
                  <div className="text-xs font-bold text-orange-700">
                    প্রিভিউ মোড (সংস্করণ #{siteContentDraft.revisionCount}) · ব্র্যান্ড:{' '}
                    {siteContentDraft.siteName || 'Al Fatiha Dropshipping Platform'}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {siteContentDraft.aboutUsTitleBn}
                  </h3>
                  <p className="whitespace-pre-line text-slate-700">
                    {siteContentDraft.aboutUsBodyBn}
                  </p>
                  <hr className="border-slate-100" />
                  <h4 className="font-bold text-slate-900">ডেলিভারি নীতিমালা:</h4>
                  <p className="whitespace-pre-line text-slate-700">
                    {siteContentDraft.deliveryPolicyBn}
                  </p>
                  <h4 className="font-bold text-slate-900">রিটার্ন নীতিমালা:</h4>
                  <p className="whitespace-pre-line text-slate-700">
                    {siteContentDraft.returnPolicyBn}
                  </p>
                  <h4 className="font-bold text-slate-900">রিভিউ নীতিমালা:</h4>
                  <p className="whitespace-pre-line text-slate-700">
                    {siteContentDraft.reviewPolicyBn}
                  </p>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 text-xs">
                  {/* Website Branding & Logo */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ওয়েবসাইটের নাম (Website Name)
                      </label>
                      <input
                        type="text"
                        value={siteContentDraft.siteName || 'Al Fatiha Dropshipping Platform'}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            siteName: e.target.value,
                          })
                        }
                        placeholder="Al Fatiha Dropshipping Platform"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ওয়েবসাইট লোগো (Website Logo)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={siteContentDraft.siteLogoUrl || ''}
                          onChange={(e) =>
                            setSiteContentDraft({
                              ...siteContentDraft,
                              siteLogoUrl: e.target.value,
                            })
                          }
                          placeholder="লোগো ইমেজ URL অথবা ফাইল আপলোড করুন..."
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white"
                        />
                        <label className="px-3 py-2 rounded-lg bg-[#064E3B] text-white font-semibold cursor-pointer shrink-0">
                          {isUploadingSiteLogo ? 'আপলোড হচ্ছে...' : 'লোগো আপলোড'}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              setIsUploadingSiteLogo(true);
                              try {
                                const url = await uploadAdminImageAsset({
                                  file,
                                  folder: 'site_branding',
                                  targetId: 'site_logo',
                                });
                                setSiteContentDraft({
                                  ...siteContentDraft,
                                  siteLogoUrl: url,
                                });
                              } catch (err) {
                                showFeedback(
                                  'error',
                                  err instanceof Error
                                    ? err.message
                                    : 'লোগো আপলোড ব্যর্থ'
                                );
                              } finally {
                                setIsUploadingSiteLogo(false);
                              }
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Contact & Social Links */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        অফিসিয়াল ইমেইল (Contact Email)
                      </label>
                      <input
                        type="email"
                        value={siteContentDraft.contactEmail}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            contactEmail: e.target.value,
                          })
                        }
                        placeholder="support@example.com (খালি রাখলে হাইড থাকবে)"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        যোগাযোগ ফোন নম্বর (Contact Phone)
                      </label>
                      <input
                        type="text"
                        value={siteContentDraft.contactPhone}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            contactPhone: e.target.value,
                          })
                        }
                        placeholder="017XXXXXXXX (খালি রাখলে হাইড থাকবে)"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        হোয়াটসঅ্যাপ নম্বর (WhatsApp)
                      </label>
                      <input
                        type="text"
                        value={siteContentDraft.whatsappNumber}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            whatsappNumber: e.target.value,
                          })
                        }
                        placeholder="017XXXXXXXX"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        অফিসিয়াল ফেসবুক পেজ লিংক (Facebook URL)
                      </label>
                      <input
                        type="url"
                        value={siteContentDraft.facebookUrl}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            facebookUrl: e.target.value,
                          })
                        }
                        placeholder="https://facebook.com/..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ইউটিউব চ্যানেল লিংক (YouTube URL)
                      </label>
                      <input
                        type="url"
                        value={siteContentDraft.youtubeUrl}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            youtubeUrl: e.target.value,
                          })
                        }
                        placeholder="https://youtube.com/..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        সেবা সময়সূচি (Business Hours)
                      </label>
                      <input
                        type="text"
                        value={siteContentDraft.businessHoursBn}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            businessHoursBn: e.target.value,
                          })
                        }
                        placeholder="সকাল ১০টা – রাত ১০টা"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                  </div>

                  {/* About Us */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        আমাদের সম্পর্কে শিরোনাম (About Us Title)
                      </label>
                      <input
                        type="text"
                        value={siteContentDraft.aboutUsTitleBn}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            aboutUsTitleBn: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        সাপোর্ট নির্দেশিকা (Support Instructions)
                      </label>
                      <input
                        type="text"
                        value={siteContentDraft.supportInstructionsBn}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            supportInstructionsBn: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      আমাদের সম্পর্কে বিস্তারিত (About Us Body)
                    </label>
                    <textarea
                      rows={3}
                      value={siteContentDraft.aboutUsBodyBn}
                      onChange={(e) =>
                        setSiteContentDraft({
                          ...siteContentDraft,
                          aboutUsBodyBn: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>

                  {/* Policies */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ডেলিভারি নীতিমালা (Delivery Policy)
                      </label>
                      <textarea
                        rows={3}
                        value={siteContentDraft.deliveryPolicyBn}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            deliveryPolicyBn: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        অর্ডার বাতিলকরণ নীতিমালা (Cancellation Policy)
                      </label>
                      <textarea
                        rows={3}
                        value={siteContentDraft.cancellationPolicyBn}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            cancellationPolicyBn: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        রিটার্ন ও রিফান্ড নীতিমালা (Return & Refund Policy)
                      </label>
                      <textarea
                        rows={3}
                        value={siteContentDraft.returnPolicyBn}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            returnPolicyBn: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        গোপনীয়তা নীতি (Privacy Policy)
                      </label>
                      <textarea
                        rows={3}
                        value={siteContentDraft.privacyPolicyBn}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            privacyPolicyBn: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ব্যবহারের শর্তাবলী (Terms & Conditions)
                      </label>
                      <textarea
                        rows={3}
                        value={siteContentDraft.termsAndConditionsBn}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            termsAndConditionsBn: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        রিভিউ নীতিমালা (Review Policy)
                      </label>
                      <textarea
                        rows={3}
                        value={siteContentDraft.reviewPolicyBn || ''}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            reviewPolicyBn: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                  </div>

                  {/* Language & Display Toggles */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-3 border-t border-slate-100 items-center">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ডিফল্ট ভাষা (Default Language)
                      </label>
                      <select
                        value={siteContentDraft.defaultLanguage || 'bn'}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            defaultLanguage: e.target.value === 'en' ? 'en' : 'bn',
                          })
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold"
                      >
                        <option value="bn">বাংলা (Bangla)</option>
                        <option value="en">ইংরেজি (English)</option>
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800 pt-3">
                      <input
                        type="checkbox"
                        checked={siteContentDraft.enableLanguageToggle !== false}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            enableLanguageToggle: e.target.checked,
                          })
                        }
                      />
                      <span>বাংলা/English ভাষা টগল সক্রিয়</span>
                    </label>
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800 pt-3">
                      <input
                        type="checkbox"
                        checked={siteContentDraft.showHeroBanner}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            showHeroBanner: e.target.checked,
                          })
                        }
                      />
                      <span>হোমপেজ ব্যানার দৃশ্যমান</span>
                    </label>
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800 pt-3">
                      <input
                        type="checkbox"
                        checked={siteContentDraft.showScrollingNoticeBar}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            showScrollingNoticeBar: e.target.checked,
                          })
                        }
                      />
                      <span>স্ক্রলিং নোটিশ বার দৃশ্যমান</span>
                    </label>
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800 pt-3">
                      <input
                        type="checkbox"
                        checked={siteContentDraft.isPublished}
                        onChange={(e) =>
                          setSiteContentDraft({
                            ...siteContentDraft,
                            isPublished: e.target.checked,
                          })
                        }
                      />
                      <span>পাবলিকলি প্রকাশিত (Published)</span>
                    </label>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                    <input
                      type="text"
                      value={revisionSummaryInput}
                      onChange={(e) => setRevisionSummaryInput(e.target.value)}
                      placeholder="পরিবর্তনের সংক্ষিপ্ত নোট (Revision Summary)..."
                      className="px-3 py-2 rounded-lg border border-slate-200 flex-1"
                    />
                    <button
                      type="button"
                      disabled={isSavingSiteContent}
                      onClick={async () => {
                        setIsSavingSiteContent(true);
                        try {
                          await adminSaveSiteContent({
                            content: siteContentDraft,
                            revisionSummaryBn:
                              revisionSummaryInput ||
                              'ওয়েবসাইট সেটিংস ও নীতিমালা হালনাগাদ',
                          });
                          setRevisionSummaryInput('');
                          showFeedback(
                            'success',
                            'ওয়েবসাইট সেটিংস ও নীতিমালা সফলভাবে সংরক্ষিত হয়েছে।'
                          );
                        } catch (err) {
                          showFeedback(
                            'error',
                            err instanceof Error ? err.message : 'সংরক্ষণ ব্যর্থ।'
                          );
                        } finally {
                          setIsSavingSiteContent(false);
                        }
                      }}
                      className="px-5 py-2.5 rounded-xl bg-[#064E3B] text-white font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <Save className="w-4 h-4" />
                      <span>সেটিংস ও নীতিমালা সংরক্ষণ করুন</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 12: ADMINISTRATOR AUDIT LOG */}
          {activeTab === 'audit_logs' && (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                  ১২. অপরিবর্তনীয় অ্যাডমিন অডিট লগ (Immutable Administrator Audit Trail)
                </h2>
                <p className="text-xs text-slate-600">
                  ইউজার স্থগিতকরণ, প্রোডাক্ট পরিবর্তন, অর্ডার স্ট্যাটাস আপডেট, প্রফিট সেটেলমেন্ট এবং উত্তোলন নিষ্পত্তির সকল রেকর্ড অপরিবর্তনীয়ভাবে সংরক্ষিত।
                </p>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="অ্যাকশন টাইপ, রেকর্ড আইডি বা বিবরণ দিয়ে খুঁজুন..."
                  className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm"
                />
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-3 px-4">সময় ও লগ আইডি</th>
                        <th className="py-3 px-4">অ্যাকশন টাইপ</th>
                        <th className="py-3 px-4">টার্গেট রেকর্ড</th>
                        <th className="py-3 px-4">বিবরণ</th>
                        <th className="py-3 px-4">অ্যাডমিন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAuditLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-500">
                            এখনো কোনো অডিট লগ রেকর্ড নেই।
                          </td>
                        </tr>
                      ) : (
                        filteredAuditLogs.map((log) => (
                          <tr key={log.logId} className="hover:bg-slate-50/80">
                            <td className="py-3 px-4 font-mono">
                              <div className="font-bold text-slate-900">
                                {formatDateTimeBn(log.createdAt)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {log.logId}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono font-semibold text-orange-700">
                              {log.actionType}
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-700">
                              {log.targetCollection}/{log.targetId}
                            </td>
                            <td className="py-3 px-4 text-slate-800">
                              {log.summaryBn}
                            </td>
                            <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                              {log.adminEmail}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 13: AI AGENT SUBSCRIPTIONS, PAYMENTS & PLANS MANAGEMENT */}
          {activeTab === 'ai_agent_subscriptions' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                    AI Agent সাবস্ক্রিপশন, পেমেন্ট ভেরিফিকেশন ও প্ল্যান ম্যানেজমেন্ট
                  </h2>
                  <p className="text-xs text-slate-600">
                    ব্যবহারকারীদের জমাকৃত bKash ও Nagad পেমেন্ট যাচাই (Approve/Reject), সক্রিয় সাবস্ক্রিপশন ট্র্যাকিং এবং ৪টি প্রাইসিং প্ল্যান কনফিগারেশন।
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('support_download_settings')}
                    className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>সাপোর্ট ও অ্যাপ ডাউনলোড সেটিংস</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/ai-agents')}
                    className="px-3.5 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold transition-colors"
                  >
                    লাইভ AI Agent প্রাইসিং পেজ দেখুন
                  </button>
                </div>
              </div>

              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs">
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <span className="text-slate-500 block">Pending Verification পেমেন্ট</span>
                  <span className="font-mono tabular-nums text-2xl font-bold text-orange-600 mt-1 block">
                    {aiPayments.filter((p) => p.status === 'pending_verification').length}
                  </span>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <span className="text-slate-500 block">অনুমোদিত (Approved) পেমেন্ট</span>
                  <span className="font-mono tabular-nums text-2xl font-bold text-[#064E3B] mt-1 block">
                    {aiPayments.filter((p) => p.status === 'approved').length}
                  </span>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <span className="text-slate-500 block">সক্রিয় (Active) সাবস্ক্রিপশন</span>
                  <span className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1 block">
                    {aiSubscriptions.filter((s) => s.status === 'active').length}
                  </span>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <span className="text-slate-500 block">মেয়াদোত্তীর্ণ (Expired) সাবস্ক্রিপশন</span>
                  <span className="font-mono tabular-nums text-2xl font-bold text-rose-700 mt-1 block">
                    {aiSubscriptions.filter((s) => s.status === 'expired').length}
                  </span>
                </div>
              </div>

              {/* SECTION 1: PAYMENT VERIFICATION QUEUE */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      ১. AI Agent পেমেন্ট ভেরিফিকেশন কিউ ({aiPayments.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Transaction ID (TrxID), প্রেরক নম্বর ও পেমেন্ট প্রুফ যাচাই করে Approve করলে ৩০ দিনের জন্য প্ল্যান, ক্রেডিট ও আপলোড লিমিট সক্রিয় হবে।
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        ['all', 'সকল'],
                        ['pending_verification', 'Pending Verification'],
                        ['approved', 'Approved'],
                        ['rejected', 'Rejected'],
                      ] as const
                    ).map(([st, label]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setAiPaymentStatusFilter(st)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                          aiPaymentStatusFilter === st
                            ? 'bg-[#064E3B] text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={aiPaymentSearch}
                    onChange={(e) => setAiPaymentSearch(e.target.value)}
                    placeholder="ব্যবহারকারীর নাম, ইমেইল, TrxID বা প্রেরক মোবাইল নম্বর খুঁজুন..."
                    className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-3 px-4">রেফারেন্স ও সময়</th>
                        <th className="py-3 px-4">ব্যবহারকারী</th>
                        <th className="py-3 px-4">প্ল্যান ও কোটা</th>
                        <th className="py-3 px-4">পেমেন্ট তথ্য (TrxID)</th>
                        <th className="py-3 px-4 text-right">পরিমাণ</th>
                        <th className="py-3 px-4">স্ট্যাটাস</th>
                        <th className="py-3 px-4 text-right">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {aiPayments
                        .filter(
                          (p) =>
                            aiPaymentStatusFilter === 'all' ||
                            p.status === aiPaymentStatusFilter
                        )
                        .filter((p) => {
                          const q = aiPaymentSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            p.paymentId.toLowerCase().includes(q) ||
                            p.userName.toLowerCase().includes(q) ||
                            p.userEmail.toLowerCase().includes(q) ||
                            p.transactionId.toLowerCase().includes(q) ||
                            p.senderMobileNumber.toLowerCase().includes(q) ||
                            p.planName.toLowerCase().includes(q)
                          );
                        })
                        .map((pay) => (
                          <tr key={pay.paymentId} className="hover:bg-slate-50/80">
                            <td className="py-3 px-4 font-mono">
                              <div className="font-bold text-slate-900">
                                {pay.paymentId}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatDateTimeBn(pay.createdAt)}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900">
                                {pay.userName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {pay.userEmail}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-[#064E3B]">
                                {pay.planName}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono">
                                {pay.creditsToGrant.toLocaleString()} Credits ·{' '}
                                {pay.productUploadLimitToGrant} Uploads
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono">
                              <div className="font-bold uppercase text-slate-900">
                                {pay.paymentMethod} · {pay.senderMobileNumber}
                              </div>
                              <div className="text-[11px] font-bold text-orange-700">
                                TrxID: {pay.transactionId}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono-price font-bold text-slate-900">
                              {formatBdtPrice(pay.amountBdt)}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                  pay.status === 'approved'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : pay.status === 'rejected'
                                      ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                      : 'bg-amber-50 text-amber-900 border border-amber-200'
                                }`}
                              >
                                {pay.status === 'pending_verification'
                                  ? 'Pending Verification'
                                  : pay.status === 'approved'
                                    ? 'Approved'
                                    : 'Rejected'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedAiPaymentModal(pay);
                                  setAiRejectionReason(pay.rejectionReason || '');
                                  setAiAdminNote(pay.adminNote || '');
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold"
                              >
                                যাচাই / বিস্তারিত
                              </button>
                            </td>
                          </tr>
                        ))}
                      {aiPayments.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            এখনো কোনো AI Agent সাবস্ক্রিপশন পেমেন্ট অনুরোধ জমা পড়েনি।
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SECTION 2: ACTIVE & EXPIRED USER SUBSCRIPTIONS */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    ২. ব্যবহারকারীদের সাবস্ক্রিপশন তালিকা ({aiSubscriptions.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    সকল সক্রিয় (Active) ও মেয়াদোত্তীর্ণ (Expired) সাবস্ক্রিপশন, উপলব্ধ ক্রেডিট এবং প্রোডাক্ট আপলোড লিমিট।
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-3 px-4">ব্যবহারকারী</th>
                        <th className="py-3 px-4">প্ল্যান ও মূল্য</th>
                        <th className="py-3 px-4">ক্রেডিট ব্যালেন্স</th>
                        <th className="py-3 px-4">প্রোডাক্ট আপলোড লিমিট</th>
                        <th className="py-3 px-4">শুরু ও মেয়াদ শেষ</th>
                        <th className="py-3 px-4">স্ট্যাটাস</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {aiSubscriptions.map((sub) => (
                        <tr key={sub.userId} className="hover:bg-slate-50/80">
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">
                              {sub.userName}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {sub.userEmail}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-[#064E3B]">
                              {sub.planName}
                            </div>
                            <div className="font-mono-price text-[11px] text-slate-600">
                              {formatBdtPrice(sub.monthlyPriceBdt)}/মাস
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono">
                            <span className="font-bold text-slate-900">
                              {sub.availableCredits.toLocaleString()}
                            </span>{' '}
                            / {sub.totalAllocatedCredits.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 font-mono">
                            <span className="font-bold text-slate-900">
                              {sub.usedProductUploads}
                            </span>{' '}
                            / {sub.productUploadLimit}
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px]">
                            <div>শুরু: {formatDateTimeBn(sub.startedAt)}</div>
                            <div>মেয়াদ: {formatDateTimeBn(sub.expiresAt)}</div>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                                sub.status === 'active'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-rose-50 text-rose-800 border border-rose-200'
                              }`}
                            >
                              {sub.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {aiSubscriptions.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500">
                            এখনো কোনো ব্যবহারকারীর সাবস্ক্রিপশন সক্রিয় হয়নি।
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SECTION 3: BKASH & NAGAD MERCHANT NUMBER CONFIGURATION */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    ৩. অফিসিয়াল bKash ও Nagad মার্চেন্ট নম্বর ও পেমেন্ট নির্দেশিকা সেটিংস
                  </h3>
                  <p className="text-slate-500">
                    কোনো কাল্পনিক নম্বর ব্যবহার করা হয় না। এখানে আপনার অফিসিয়াল bKash ও Nagad নম্বর সংরক্ষণ করলে তা সরাসরি চেকআউট পেজে প্রদর্শিত হবে।
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      bKash মার্চেন্ট / পার্সোনাল নম্বর (১১ সংখ্যা)
                    </label>
                    <input
                      type="tel"
                      value={aiPaymentConfig.bkashMerchantNumber}
                      onChange={(e) =>
                        setAiPaymentConfig({
                          ...aiPaymentConfig,
                          bkashMerchantNumber: e.target.value,
                        })
                      }
                      placeholder="যেমন: 017XXXXXXXX"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Nagad মার্চেন্ট / পার্সোনাল নম্বর (১১ সংখ্যা)
                    </label>
                    <input
                      type="tel"
                      value={aiPaymentConfig.nagadMerchantNumber}
                      onChange={(e) =>
                        setAiPaymentConfig({
                          ...aiPaymentConfig,
                          nagadMerchantNumber: e.target.value,
                        })
                      }
                      placeholder="যেমন: 017XXXXXXXX"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      পেমেন্ট নির্দেশিকা (বাংলা)
                    </label>
                    <textarea
                      rows={3}
                      value={aiPaymentConfig.paymentInstructionsBn}
                      onChange={(e) =>
                        setAiPaymentConfig({
                          ...aiPaymentConfig,
                          paymentInstructionsBn: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      পেমেন্ট নির্দেশিকা (English)
                    </label>
                    <textarea
                      rows={3}
                      value={aiPaymentConfig.paymentInstructionsEn}
                      onChange={(e) =>
                        setAiPaymentConfig({
                          ...aiPaymentConfig,
                          paymentInstructionsEn: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isSavingAiPaymentConfig}
                    onClick={async () => {
                      setIsSavingAiPaymentConfig(true);
                      try {
                        await adminSaveAiAgentPaymentConfig({
                          bkashMerchantNumber: aiPaymentConfig.bkashMerchantNumber,
                          nagadMerchantNumber: aiPaymentConfig.nagadMerchantNumber,
                          paymentInstructionsBn:
                            aiPaymentConfig.paymentInstructionsBn,
                          paymentInstructionsEn:
                            aiPaymentConfig.paymentInstructionsEn,
                        });
                        showFeedback(
                          'success',
                          'AI Agent bKash/Nagad পেমেন্ট কনফিগারেশন সফলভাবে সংরক্ষিত হয়েছে।'
                        );
                      } catch (err) {
                        showFeedback(
                          'error',
                          err instanceof Error ? err.message : 'সংরক্ষণ ব্যর্থ।'
                        );
                      } finally {
                        setIsSavingAiPaymentConfig(false);
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {isSavingAiPaymentConfig
                        ? 'সংরক্ষিত হচ্ছে...'
                        : 'মার্চেন্ট নম্বর ও নির্দেশিকা সংরক্ষণ করুন'}
                    </span>
                  </button>
                </div>
              </div>

              {/* SECTION 4: 4 PRICING PLANS MANAGEMENT */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      ৪. সাবস্ক্রিপশন প্ল্যান কনফিগারেশন (Lite, Starter, Professional, Enterprise)
                    </h3>
                    <p className="text-slate-500">
                      প্ল্যানের নাম, মাসিক মূল্য, মূল মূল্য, স্বয়ংক্রিয় সাশ্রয় (Original − Monthly), ক্রেডিট, প্রোডাক্ট আপলোড লিমিট ও সাপোর্ট ফিচার সম্পাদনা করুন।
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isSeedingAiPlans}
                    onClick={async () => {
                      setIsSeedingAiPlans(true);
                      try {
                        await adminSeedDefaultAiAgentPlans();
                        showFeedback(
                          'success',
                          '৪টি ডিফল্ট AI Agent প্ল্যান ফায়ারস্টোরে সিঙ্ক করা হয়েছে।'
                        );
                      } catch (err) {
                        showFeedback(
                          'error',
                          err instanceof Error ? err.message : 'সিঙ্ক ব্যর্থ।'
                        );
                      } finally {
                        setIsSeedingAiPlans(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 font-semibold shrink-0"
                  >
                    {isSeedingAiPlans
                      ? 'সিঙ্ক হচ্ছে...'
                      : 'ডিফল্ট ৪টি প্ল্যান ফায়ারস্টোরে সিঙ্ক করুন'}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                  {aiPlans.map((plan) => (
                    <div
                      key={plan.planId}
                      className="rounded-xl border border-slate-200 p-4 space-y-2.5 flex flex-col justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-bold text-slate-900">
                            {plan.nameEn}
                          </span>
                          {plan.isMostPopular && (
                            <span className="px-2 py-0.5 rounded bg-[#064E3B] text-white text-[10px] font-bold">
                              MOST POPULAR
                            </span>
                          )}
                        </div>
                        <div className="font-mono-price text-lg font-bold text-[#064E3B]">
                          {formatBdtPrice(plan.monthlyPriceBdt)}/মাস
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-price">
                          মূল মূল্য: {formatBdtPrice(plan.originalPriceBdt)} · সাশ্রয়:{' '}
                          {formatBdtPrice(
                            calculatePlanSavingsBdt(
                              plan.originalPriceBdt,
                              plan.monthlyPriceBdt
                            )
                          )}
                        </div>
                        <div className="text-[11px] text-slate-700 font-mono">
                          Credits: {plan.credits.toLocaleString()} · Uploads:{' '}
                          {plan.productUploadLimit}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Support: {plan.supportFeatures.join(', ')}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingAiPlan({ ...plan });
                          setEditingAiPlanSupportText(
                            plan.supportFeatures.join(', ')
                          );
                        }}
                        className="w-full py-2 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-800 mt-2"
                      >
                        প্ল্যান এডিট করুন
                      </button>
                    </div>
                  ))}
                </div>

                {editingAiPlan && (
                  <div className="p-4 rounded-xl bg-[#FFFBEB] border border-amber-300 space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-slate-900">
                        প্ল্যান সম্পাদনা: {editingAiPlan.nameEn} ({editingAiPlan.planId})
                      </h4>
                      <button
                        type="button"
                        onClick={() => setEditingAiPlan(null)}
                        className="text-slate-500 hover:text-slate-800"
                      >
                        বন্ধ করুন
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          প্ল্যানের নাম (English)
                        </label>
                        <input
                          type="text"
                          value={editingAiPlan.nameEn}
                          onChange={(e) =>
                            setEditingAiPlan({
                              ...editingAiPlan,
                              nameEn: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          মাসিক মূল্য (Monthly Price ৳)
                        </label>
                        <input
                          type="number"
                          value={editingAiPlan.monthlyPriceBdt}
                          onChange={(e) => {
                            const monthly = Math.max(0, Number(e.target.value) || 0);
                            setEditingAiPlan({
                              ...editingAiPlan,
                              monthlyPriceBdt: monthly,
                              savingsBdt: calculatePlanSavingsBdt(
                                editingAiPlan.originalPriceBdt,
                                monthly
                              ),
                            });
                          }}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          মূল মূল্য (Original Price ৳)
                        </label>
                        <input
                          type="number"
                          value={editingAiPlan.originalPriceBdt}
                          onChange={(e) => {
                            const orig = Math.max(0, Number(e.target.value) || 0);
                            setEditingAiPlan({
                              ...editingAiPlan,
                              originalPriceBdt: orig,
                              savingsBdt: calculatePlanSavingsBdt(
                                orig,
                                editingAiPlan.monthlyPriceBdt
                              ),
                            });
                          }}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          স্বয়ংক্রিয় সাশ্রয় (Savings = Original − Monthly)
                        </label>
                        <input
                          type="text"
                          disabled
                          value={`৳${calculatePlanSavingsBdt(
                            editingAiPlan.originalPriceBdt,
                            editingAiPlan.monthlyPriceBdt
                          ).toLocaleString()}`}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-100 font-mono font-bold text-orange-800"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          মাসিক ক্রেডিট (Credits)
                        </label>
                        <input
                          type="number"
                          value={editingAiPlan.credits}
                          onChange={(e) =>
                            setEditingAiPlan({
                              ...editingAiPlan,
                              credits: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          প্রোডাক্ট আপলোড লিমিট (Product Uploads)
                        </label>
                        <input
                          type="number"
                          value={editingAiPlan.productUploadLimit}
                          onChange={(e) =>
                            setEditingAiPlan({
                              ...editingAiPlan,
                              productUploadLimit: Math.max(
                                0,
                                Number(e.target.value) || 0
                              ),
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        সাপোর্ট সুবিধাসমূহ (কমা দিয়ে আলাদা করুন, যেমন: Voice Support, Priority Support)
                      </label>
                      <input
                        type="text"
                        value={editingAiPlanSupportText}
                        onChange={(e) => setEditingAiPlanSupportText(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-4">
                        <label className="inline-flex items-center gap-2 font-semibold">
                          <input
                            type="checkbox"
                            checked={editingAiPlan.isMostPopular}
                            onChange={(e) =>
                              setEditingAiPlan({
                                ...editingAiPlan,
                                isMostPopular: e.target.checked,
                              })
                            }
                          />
                          <span>MOST POPULAR ব্যাজ</span>
                        </label>
                        <label className="inline-flex items-center gap-2 font-semibold">
                          <input
                            type="checkbox"
                            checked={editingAiPlan.isActive}
                            onChange={(e) =>
                              setEditingAiPlan({
                                ...editingAiPlan,
                                isActive: e.target.checked,
                              })
                            }
                          />
                          <span>প্ল্যান সক্রিয় (Active)</span>
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={isSavingAiPlan}
                        onClick={async () => {
                          setIsSavingAiPlan(true);
                          try {
                            const features = editingAiPlanSupportText
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            await adminSaveAiAgentPlan({
                              ...editingAiPlan,
                              supportFeatures: features,
                            });
                            setEditingAiPlan(null);
                            showFeedback(
                              'success',
                              `প্ল্যান "${editingAiPlan.nameEn}" সফলভাবে ফায়ারস্টোরে সংরক্ষিত হয়েছে।`
                            );
                          } catch (err) {
                            showFeedback(
                              'error',
                              err instanceof Error ? err.message : 'সংরক্ষণ ব্যর্থ।'
                            );
                          } finally {
                            setIsSavingAiPlan(false);
                          }
                        }}
                        className="px-5 py-2 rounded-xl bg-[#064E3B] text-white font-semibold"
                      >
                        {isSavingAiPlan ? 'সংরক্ষিত হচ্ছে...' : 'প্ল্যান সংরক্ষণ করুন'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: SUPPORT & APP DOWNLOAD SETTINGS */}
          {activeTab === 'support_download_settings' && (
            <SupportDownloadSettingsTab
              adminEmail={adminAuth.adminEmail || authSession.email || 'admin@alfatiha.shop'}
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              isBanglaEnabled={isBanglaEnabled}
              onShowGlobalToast={(type, msg) => showFeedback(type, msg)}
            />
          )}

          {/* TAB: API INTEGRATIONS (SSLCOMMERZ & STEADFAST COURIER) */}
          {activeTab === 'api_integrations' && (
            <ApiIntegrationsAdminSection
              orders={orders}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: REFERRAL & 5-GENERATION COMMISSION SETTINGS (MODULE A4) */}
          {activeTab === 'referral_settings' && (
            <ReferralSettingsAdminSection
              adminUid={adminAuth.adminUid || authSession.uid || ''}
              adminEmail={adminAuth.adminEmail || authSession.email || ''}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: FREELANCING HUB MANAGEMENT */}
          {activeTab === 'freelancing_management' && (
            <FreelancingManagementTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: FRANCHISING MANAGEMENT */}
          {activeTab === 'franchising_management' && (
            <FranchisingManagementTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: MOBILE RECHARGE MANAGEMENT */}
          {activeTab === 'mobile_recharge_management' && (
            <MobileRechargeManagementTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: SALES GUIDE MANAGEMENT (TEXT-ONLY CURRICULUM CMS) */}
          {activeTab === 'sales_guide_management' && (
            <SalesGuideManagementTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: LEARNING VIDEO MANAGEMENT */}
          {activeTab === 'learning_video_management' && (
            <LearningVideoManagementTab />
          )}

          {/* TAB: STG UNIFIED MANAGEMENT (STG REGULAR, MONTHLY BAZAR, WHOLESALE) */}
          {activeTab === 'stg_management' && (
            <StgUnifiedManagementTab onNavigate={onNavigate} />
          )}

          {/* TAB: E-COMMERCE WEBSITE MANAGEMENT */}
          {activeTab === 'ecommerce_website_management' && (
            <EcommerceWebsiteManagementTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: DRIVE MANAGEMENT */}
          {activeTab === 'drive_management' && (
            <DriveManagementTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: JOB POST & MICRO JOB MANAGEMENT */}
          {activeTab === 'job_post_micro_job_management' && (
            <JobPostMicroJobManagementTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: MICRO JOB TASK VERIFICATION (Lazy-mounted only when active) */}
          {activeTab === 'micro_job_task_verification' && (
            <MicroJobTaskVerificationTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
            />
          )}

          {/* TAB: PROJECT-WISE ON/OFF AVAILABILITY MANAGEMENT */}
          {activeTab === 'project_availability' && (
            <ProjectAvailabilityManagementTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
              onOpenStgManagement={() => setActiveTab('stg_management')}
            />
          )}

          {/* TAB: COMMUNITY & SUPPORT MANAGEMENT */}
          {activeTab === 'community_support_management' && (
            <CommunitySupportManagementTab
              isAuthorizedAdmin={adminAuth.isAuthorizedAdmin}
              onFeedback={showFeedback}
            />
          )}
        </div>
      </div>

      {/* MODAL 1: USER DETAILS & ACCOUNT STATUS CONTROL */}
      {selectedUserModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ব্যবহারকারী প্রোফাইল ও অ্যাকাউন্ট নিয়ন্ত্রণ
                </h3>
                <p className="font-mono text-slate-500">UID: {selectedUserModal.uid}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <span className="text-slate-500 block">পূর্ণ নাম:</span>
                <span className="font-bold text-slate-900">{selectedUserModal.name}</span>
              </div>
              <div>
                <span className="text-slate-500 block">ইমেইল ও ভেরিফিকেশন:</span>
                <span className="font-semibold text-slate-900">
                  {selectedUserModal.email} (
                  {selectedUserModal.emailVerified ? 'Verified' : 'Unverified'})
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">মোবাইল নম্বর:</span>
                <span className="font-mono font-semibold text-slate-900">
                  {selectedUserModal.mobileNumber || 'যুক্ত করা হয়নি'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">রিসেলার পেজ ও ঠিকানা:</span>
                <span className="text-slate-900">
                  {selectedUserModal.pageName || 'N/A'} · {selectedUserModal.district}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">ইউনিক অ্যাফিলিয়েট আইডি (Affiliate ID):</span>
                <span className="font-mono font-bold text-[#064E3B]">
                  {selectedUserModal.referralCode || 'N/A'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">স্পন্সর অ্যাফিলিয়েট আইডি (Sponsor Affiliate ID):</span>
                <span className="font-mono text-slate-800">
                  {selectedUserModal.referredByCode || 'সরাসরি নিবন্ধিত (None)'}
                </span>
              </div>
            </div>

            {/* User's Orders & Support Summary */}
            <div className="space-y-2">
              <h4 className="font-bold text-slate-900">
                ব্যবহারকারীর অর্ডার সামারি ({orders.filter((o) => o.ownerUid === selectedUserModal.uid).length}টি) এবং সাপোর্ট টিকিট ({supportTickets.filter((t) => t.resellerUid === selectedUserModal.uid).length}টি)
              </h4>
              <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {orders
                  .filter((o) => o.ownerUid === selectedUserModal.uid)
                  .map((o) => (
                    <div
                      key={o.orderId}
                      className="p-2.5 flex items-center justify-between"
                    >
                      <span className="font-mono font-semibold">
                        {o.orderId} · {o.productNameSnapshot}
                      </span>
                      <span className="font-mono-price font-bold">
                        ৳{o.customerPayableTotalBdt} ({o.status})
                      </span>
                    </div>
                  ))}
              </div>
            </div>

            {/* PART 8: INDIVIDUAL RESELLER WALLET CONTROL & BREAKDOWN */}
            {(() => {
              const uWallet = wallets.find(
                (w) => w.resellerUid === selectedUserModal.uid || (w as { ownerUid?: string }).ownerUid === selectedUserModal.uid
              );
              const uPendingOrders = orders.filter(
                (o) =>
                  (o.ownerUid === selectedUserModal.uid || o.resellerUid === selectedUserModal.uid) &&
                  ['pending', 'confirmed', 'processing', 'shipped'].includes(o.status)
              );
              const calculatedPending = uPendingOrders.reduce(
                (acc, o) => acc + (o.potentialGrossMarginBdt || o.resellerProfitBdt || o.resellerMarginTotalBdt || 0),
                0
              );
              const uUnsettledOrders = orders.filter(
                (o) => o.ownerUid === selectedUserModal.uid && o.status === 'delivered' && !o.settlementTransactionId
              );

              return (
                <div className="space-y-3.5 p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <h4 className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                      <Wallet className="w-4 h-4 text-[#064E3B]" />
                      <span>রিসেলার নিজস্ব ওয়ালেট ও ব্যালেন্স নিয়ন্ত্রণ (Individual Wallet Control)</span>
                    </h4>
                    <span className="font-mono text-[10px] text-slate-500">
                      UID: {selectedUserModal.uid.slice(0, 10)}…
                    </span>
                  </div>

                  {/* 7-Point Metric Breakdown */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono-price">
                    <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                      <span className="text-slate-500 block text-[10px]">উত্তোলনযোগ্য ব্যালেন্স</span>
                      <span className="font-black text-emerald-900 text-sm">
                        ৳{uWallet?.availableBalanceBdt ?? 0}
                      </span>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-slate-200">
                      <span className="text-slate-500 block text-[10px]">পেন্ডিং প্রফিট</span>
                      <span className="font-bold text-slate-800">
                        ৳{uWallet?.pendingProfitBdt ?? calculatedPending}
                      </span>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-slate-200">
                      <span className="text-slate-500 block text-[10px]">মোট নিশ্চিত প্রফিট</span>
                      <span className="font-bold text-[#064E3B]">
                        ৳{uWallet?.settledProfitBdt ?? uWallet?.totalCreditedEarningsBdt ?? 0}
                      </span>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-slate-200">
                      <span className="text-slate-500 block text-[10px]">ডেলিভারি রিফান্ড</span>
                      <span className="font-bold text-sky-800">
                        ৳{uWallet?.totalDeliveryRefundsBdt ?? 0}
                      </span>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-slate-200">
                      <span className="text-slate-500 block text-[10px]">কাটাকৃত রিটার্ন চার্জ</span>
                      <span className="font-bold text-orange-800">
                        ৳{uWallet?.totalReturnChargesBdt ?? 0}
                      </span>
                    </div>
                    <div className="p-2 rounded-lg bg-rose-50 border border-rose-200">
                      <span className="text-rose-700 block text-[10px]">বকেয়া রিটার্ন চার্জ</span>
                      <span className="font-bold text-rose-900">
                        ৳{uWallet?.outstandingReturnChargesBdt ?? 0}
                      </span>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-slate-200">
                      <span className="text-slate-500 block text-[10px]">মোট উত্তোলিত</span>
                      <span className="font-bold text-slate-800">
                        ৳{uWallet?.totalWithdrawnBdt ?? 0}
                      </span>
                    </div>
                    <div className="p-2 rounded-lg bg-white border border-slate-200">
                      <span className="text-slate-500 block text-[10px]">সংরক্ষিত (Reserved)</span>
                      <span className="font-bold text-slate-800">
                        ৳{uWallet?.reservedWithdrawalBdt ?? 0}
                      </span>
                    </div>
                  </div>

                  {/* Admin Add Money (+) or Deduct Money (-) */}
                  <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800 text-[11px]">
                        অ্যাডমিন ওয়ালেট সমন্বয় (Add / Deduct Money):
                      </span>
                      <div className="flex rounded-md p-0.5 bg-slate-100 border border-slate-200 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => {
                            setWalletAdjustmentType('credit');
                            setPendingWalletAdjustmentConfirm(false);
                          }}
                          className={`px-2 py-0.5 rounded ${
                            walletAdjustmentType === 'credit'
                              ? 'bg-emerald-700 text-white shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          + যোগ করুন (Credit)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setWalletAdjustmentType('debit');
                            setPendingWalletAdjustmentConfirm(false);
                          }}
                          className={`px-2 py-0.5 rounded ${
                            walletAdjustmentType === 'debit'
                              ? 'bg-rose-700 text-white shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          − কর্তন করুন (Debit)
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div>
                        <label className="block text-[11px] text-slate-600 font-semibold mb-0.5">
                          টাকার পরিমাণ (BDT) *
                        </label>
                        <input
                          type="number"
                          min="1"
                          placeholder="টাকার পরিমাণ লিখুন (যেমন: ৫০০)"
                          value={walletAdjustmentAmount}
                          onChange={(e) => {
                            setWalletAdjustmentAmount(e.target.value);
                            setPendingWalletAdjustmentConfirm(false);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 font-semibold mb-0.5">
                          বাধ্যতামূলক কারণ (Mandatory Reason) *
                        </label>
                        <input
                          type="text"
                          placeholder="সমন্বয়ের সুনির্দিষ্ট কারণ লিখুন..."
                          value={walletAdjustmentReason}
                          onChange={(e) => {
                            setWalletAdjustmentReason(e.target.value);
                            setPendingWalletAdjustmentConfirm(false);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                        />
                      </div>
                    </div>

                    {pendingWalletAdjustmentConfirm && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2">
                        <p className="font-semibold">
                          আপনি কি নিশ্চিত যে {selectedUserModal.name}-এর ওয়ালেটে ৳
                          {Math.round(Number(walletAdjustmentAmount || 0))}{' '}
                          {walletAdjustmentType === 'credit' ? 'যোগ (Credit)' : 'কর্তন (Debit)'}{' '}
                          করতে চান?
                        </p>
                        <p className="text-[11px] text-amber-900">
                          কারণ: {walletAdjustmentReason.trim()}
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isAdjustingWallet}
                            onClick={() => setPendingWalletAdjustmentConfirm(false)}
                            className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 font-bold text-[11px] cursor-pointer"
                          >
                            বাতিল
                          </button>
                          <button
                            type="button"
                            disabled={isAdjustingWallet}
                            onClick={async () => {
                              const amt = Math.round(Number(walletAdjustmentAmount));
                              if (!amt || amt <= 0) {
                                showFeedback('error', 'সঠিক টাকার পরিমাণ লিখুন।');
                                setPendingWalletAdjustmentConfirm(false);
                                return;
                              }
                              if (!walletAdjustmentReason.trim()) {
                                showFeedback('error', 'ওয়ালেট সমন্বয়ের কারণ লেখা বাধ্যতামূলক।');
                                setPendingWalletAdjustmentConfirm(false);
                                return;
                              }
                              setIsAdjustingWallet(true);
                              try {
                                await adminAdjustResellerWalletAtomically({
                                  resellerUid: selectedUserModal.uid,
                                  amountBdt: amt,
                                  direction: walletAdjustmentType,
                                  reason: walletAdjustmentReason.trim(),
                                });
                                setWalletAdjustmentAmount('');
                                setWalletAdjustmentReason('');
                                setPendingWalletAdjustmentConfirm(false);
                                showFeedback(
                                  'success',
                                  `ওয়ালেট সফলভাবে সমন্বয় করা হয়েছে (৳${amt} ${
                                    walletAdjustmentType === 'credit' ? 'ক্রেডিট' : 'ডেবিট'
                                  })। লেজারে রেকর্ড তৈরি হয়েছে।`
                                );
                              } catch (err) {
                                showFeedback(
                                  'error',
                                  err instanceof Error ? err.message : 'ওয়ালেট সমন্বয় ব্যর্থ।'
                                );
                              } finally {
                                setIsAdjustingWallet(false);
                              }
                            }}
                            className={`px-3 py-1 rounded-md font-bold text-[11px] text-white cursor-pointer disabled:opacity-50 ${
                              walletAdjustmentType === 'credit'
                                ? 'bg-emerald-700 hover:bg-emerald-800'
                                : 'bg-rose-700 hover:bg-rose-800'
                            }`}
                          >
                            {isAdjustingWallet ? 'প্রসেসিং...' : 'নিশ্চিত করুন'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={isAdjustingWallet || !walletAdjustmentAmount || !walletAdjustmentReason.trim()}
                        onClick={() => {
                          const amt = Math.round(Number(walletAdjustmentAmount));
                          if (!amt || amt <= 0) {
                            showFeedback('error', 'সঠিক টাকার পরিমাণ লিখুন।');
                            return;
                          }
                          if (!walletAdjustmentReason.trim()) {
                            showFeedback('error', 'ওয়ালেট সমন্বয়ের কারণ লেখা বাধ্যতামূলক।');
                            return;
                          }
                          setPendingWalletAdjustmentConfirm(true);
                        }}
                        className={`px-3.5 py-1.5 rounded-lg font-bold text-xs text-white shadow-xs cursor-pointer disabled:opacity-50 ${
                          walletAdjustmentType === 'credit'
                            ? 'bg-emerald-700 hover:bg-emerald-800'
                            : 'bg-rose-700 hover:bg-rose-800'
                        }`}
                      >
                        {isAdjustingWallet
                          ? 'প্রসেসিং...'
                          : `${walletAdjustmentType === 'credit' ? 'ব্যালেন্স ক্রেডিট করুন (+)' : 'ব্যালেন্স ডেবিট করুন (−)'}`}
                      </button>
                    </div>
                  </div>

                  {/* PART 8: TECHNICAL ERROR RECOVERY — RECONCILE MISSING PROFIT */}
                  <div className="p-3 bg-amber-50/60 rounded-lg border border-amber-200/80 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-amber-900 text-[11px] flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                        <span>টেকনিক্যাল এরর রিকভারি — মিসিং ডেলিভারড প্রফিট সেটেলমেন্ট:</span>
                      </span>
                      <span className="text-[10px] font-mono text-amber-800">
                        {uUnsettledOrders.length}টি অনিষ্পন্ন অর্ডার
                      </span>
                    </div>

                    {uUnsettledOrders.length === 0 ? (
                      <p className="text-[11px] text-emerald-800 bg-emerald-50/80 p-2 rounded border border-emerald-200">
                        ✓ এই ব্যবহারকারীর কোনো মিসিং ডেলিভারড প্রফিট নেই। সকল সম্পন্ন অর্ডারের প্রফিট সঠিক নিয়মে সমন্বিত রয়েছে।
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                        {uUnsettledOrders.map((o) => (
                          <div
                            key={o.orderId}
                            className="p-2 rounded bg-white border border-amber-200 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <div className="font-mono font-bold text-slate-900">
                                #{o.orderId} · {o.productNameSnapshot}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                প্রফিট: <b className="text-[#064E3B] font-mono">৳{o.potentialGrossMarginBdt}</b> · তারিখ: {formatDateTimeBn(o.updatedAt)}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={reconcilingOrderId === o.orderId}
                              onClick={async () => {
                                setReconcilingOrderId(o.orderId);
                                try {
                                  const res = await adminReconcileMissingOrderProfit(o);
                                  showFeedback('success', res.messageBn);
                                } catch (err) {
                                  showFeedback(
                                    'error',
                                    err instanceof Error ? err.message : 'রিকনসিলেশন ব্যর্থ।'
                                  );
                                } finally {
                                  setReconcilingOrderId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded bg-orange-600 hover:bg-orange-700 text-white font-bold text-[11px] shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              {reconcilingOrderId === o.orderId ? 'সেটেল হচ্ছে...' : 'প্রফিট রিকনসাইল করুন'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* MODULE D3: ADMIN CONTACT UPDATE (EMAIL & MOBILE NUMBER) */}
            <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#064E3B]" />
                  <span>অ্যাডমিন কন্টাক্ট আপডেট — ইমেইল ও মোবাইল নম্বর (Admin Contact Update)</span>
                </h4>
                <span className="text-[10px] font-semibold text-[#064E3B] bg-emerald-100 px-2 py-0.5 rounded">
                  সাপোর্ট ভেরিফাইড পরিবর্তন
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                রিসেলাররা নিজে মোবাইল নম্বর বা ইমেইল পরিবর্তন করতে পারেন না। সাপোর্ট ভেরিফিকেশনের পর অ্যাডমিন এখান থেকে ডুপ্লিকেট যাচাই ও অডিট লগসহ আপডেট করতে পারবেন।
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    নিবন্ধিত ইমেইল ঠিকানা (Email Address)
                  </label>
                  <input
                    type="email"
                    value={contactEditEmail}
                    onChange={(e) => setContactEditEmail(e.target.value)}
                    placeholder="user@example.com"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    বাংলাদেশি মোবাইল নম্বর (Mobile Number)
                  </label>
                  <input
                    type="tel"
                    value={contactEditMobile}
                    onChange={(e) => setContactEditMobile(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  পরিবর্তনের কারণ / সাপোর্ট টিকিট রেফারেন্স (Mandatory Audit Reason) *
                </label>
                <input
                  type="text"
                  value={contactEditReason}
                  onChange={(e) => setContactEditReason(e.target.value)}
                  placeholder="যেমন: রিসেলার সাপোর্ট রিকোয়েস্ট অনুযায়ী মোবাইল/ইমেইল সংশোধন..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isUpdatingUserContact || !contactEditReason.trim()}
                  onClick={async () => {
                    if (!selectedUserModal) return;
                    const preCheck = validateAdminUserContactUpdate({
                      isAdminAuthorized: Boolean(adminAuth.isAuthorizedAdmin),
                      targetUid: selectedUserModal.uid,
                      newEmail: contactEditEmail,
                      newMobileNumber: contactEditMobile,
                      reason: contactEditReason,
                      allUsers: users,
                    });
                    if (!preCheck.ok) {
                      showFeedback('error', preCheck.messageBn);
                      return;
                    }
                    setIsUpdatingUserContact(true);
                    try {
                      const res = await adminUpdateUserContactDetails({
                        targetUid: selectedUserModal.uid,
                        newEmail: contactEditEmail,
                        newMobileNumber: contactEditMobile,
                        reason: contactEditReason,
                      });
                      setUsers((prev) =>
                        prev.map((u) =>
                          u.uid === selectedUserModal.uid
                            ? {
                                ...u,
                                email: res.updatedEmail,
                                mobileNumber: res.updatedMobileNumber,
                              }
                            : u
                        )
                      );
                      setSelectedUserModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              email: res.updatedEmail,
                              mobileNumber: res.updatedMobileNumber,
                            }
                          : null
                      );
                      setContactEditReason('');
                      showFeedback(
                        'success',
                        `${res.messageBn} (Sync: ${res.firebaseAuthSyncStatus})`
                      );
                    } catch (err) {
                      showFeedback(
                        'error',
                        err instanceof Error
                          ? err.message
                          : 'ইমেইল/মোবাইল আপডেট করতে সমস্যা হয়েছে।'
                      );
                    } finally {
                      setIsUpdatingUserContact(false);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-50 text-white font-bold text-xs cursor-pointer"
                >
                  {isUpdatingUserContact
                    ? 'আপডেট হচ্ছে...'
                    : 'ইমেইল ও মোবাইল আপডেট করুন'}
                </button>
              </div>
            </div>

            {/* Suspend / Restore Controls */}
            <div className="p-4 rounded-xl border border-slate-200 space-y-3">
              <label className="block font-bold text-slate-900">
                অ্যাকাউন্ট স্ট্যাটাস পরিবর্তন (কারণ রেকর্ড করা বাধ্যতামূলক):
              </label>
              <input
                type="text"
                value={userStatusReason}
                onChange={(e) => setUserStatusReason(e.target.value)}
                placeholder="স্থগিত বা পুনর্বহালের কারণ লিখুন..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['active', 'সক্রিয় করুন (Restore Active)', 'bg-emerald-700 text-white'],
                    ['suspended', 'সাময়িক স্থগিত (Suspend)', 'bg-amber-600 text-white'],
                    ['blocked', 'ব্লক করুন (Block)', 'bg-rose-600 text-white'],
                  ] as const
                ).map(([st, label, cls]) => (
                  <button
                    key={st}
                    type="button"
                    disabled={isUpdatingUserStatus}
                    onClick={async () => {
                      const targetUser = selectedUserModal;
                      const prevUsers = [...users];
                      setIsUpdatingUserStatus(true);
                      // Optimistic user status update
                      setUsers((prev) =>
                        prev.map((u) =>
                          u.uid === targetUser.uid
                            ? {
                                ...u,
                                accountStatus: st,
                                suspensionReason:
                                  st === 'active'
                                    ? userStatusReason || 'অ্যাডমিন কর্তৃক অ্যাকাউন্ট পুনরায় সক্রিয় করা হয়েছে।'
                                    : userStatusReason,
                              }
                            : u
                        )
                      );
                      try {
                        await adminUpdateUserAccountStatus({
                          targetUser,
                          newStatus: st,
                          reason: userStatusReason,
                        });
                        setSelectedUserModal(null);
                        showFeedback(
                          'success',
                          `ব্যবহারকারীর স্ট্যাটাস "${st}" হিসেবে আপডেট ও অডিট লগে রেকর্ড করা হয়েছে।`
                        );
                      } catch (err) {
                        setUsers(prevUsers);
                        showFeedback(
                          'error',
                          err instanceof Error ? err.message : 'আপডেট ব্যর্থ।'
                        );
                      } finally {
                        setIsUpdatingUserStatus(false);
                      }
                    }}
                    className={`px-3.5 py-2 rounded-lg font-semibold ${cls}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: ORDER DETAILS, STATUS TRANSITION & PROFIT SETTLEMENT */}
      {selectedOrderModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  অর্ডার পরিচালনা ও প্রফিট সেটেলমেন্ট — {selectedOrderModal.orderId}
                </h3>
                <p className="text-slate-600 text-xs mt-0.5">
                  রিসেলার নাম:{' '}
                  <b>
                    {selectedOrderModal.resellerName ||
                      selectedOrderModal.ownerName ||
                      users.find((u) => u.uid === selectedOrderModal.ownerUid)?.name ||
                      selectedOrderModal.ownerEmail ||
                      'রিসেলার'}
                  </b>{' '}
                  · ইমেইল: {selectedOrderModal.ownerEmail || 'N/A'} · UID:{' '}
                  <span className="font-mono">{selectedOrderModal.ownerUid}</span> · তারিখ:{' '}
                  <span className="font-mono">{formatDateTimeBn(selectedOrderModal.createdAt)}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShippingLabelOrder(selectedOrderModal)}
                  className="px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-bold text-xs inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>লেবেল ও ইনভয়েস</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrderModal(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Immutable Price Snapshot & 10-Point Delivery Charge & Profit Visibility */}
            {(() => {
              const settlementBreakdown = calculateOrderProfitSettlementBreakdown(selectedOrderModal);
              const isPersonalUse = settlementBreakdown.orderType === 'personal_use';
              const finalWalletCredit =
                selectedOrderModal.netProfitCreditedBdt ?? settlementBreakdown.finalWalletCreditBdt;
              const returnLiabilityOffset = selectedOrderModal.returnLiabilityOffsetBdt ?? 0;

              return (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                    <span className="font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 text-[#064E3B]" />
                      <span>ডেলিভারি চার্জ ও রিসেলার প্রফিট সেটেলমেন্ট ব্রেকডাউন (Admin Visibility)</span>
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                        isPersonalUse
                          ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
                          : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      }`}
                    >
                      {isPersonalUse
                        ? 'Personal Use Order (নিজের জন্য অর্ডার — ৳0 Profit)'
                        : 'Customer Resale Order (কাস্টমার রিসেল অর্ডার)'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs font-mono-price">
                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <span className="text-[10px] text-slate-500 block font-sans">
                        1. কাস্টমার ডেলিভারি চার্জ দিয়েছে?
                      </span>
                      <span
                        className={`font-black ${
                          isPersonalUse
                            ? 'text-slate-700'
                            : selectedOrderModal.customerDeliveryChargeCollected === true
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {isPersonalUse
                          ? 'N/A (Personal Use)'
                          : selectedOrderModal.customerDeliveryChargeCollected === true
                            ? 'YES (হ্যাঁ — নিয়েছি)'
                            : selectedOrderModal.customerDeliveryChargeCollected === false
                              ? 'NO (না — নেইনি)'
                              : 'NO (না)'}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <span className="text-[10px] text-slate-500 block font-sans">
                        2. রিসেলার ডেলিভারি চার্জ প্রিপেইড?
                      </span>
                      <span
                        className={`font-black ${
                          settlementBreakdown.deliveryChargePaid ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {settlementBreakdown.deliveryChargePaid ? 'YES (পরিশোধিত)' : 'NO (অপরিশোধিত)'}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <span className="text-[10px] text-slate-500 block font-sans">
                        3. ডেলিভারি জোন (Zone)
                      </span>
                      <span className="font-bold text-slate-900">
                        {selectedOrderModal.deliveryZone === 'inside_dhaka'
                          ? 'Inside Dhaka (ঢাকার ভেতরে)'
                          : 'Outside Dhaka (ঢাকার বাইরে)'}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <span className="text-[10px] text-slate-500 block font-sans">
                        4. প্রযোজ্য কুরিয়ার চার্জ
                      </span>
                      <span className="font-black text-slate-900">
                        {formatBdtPrice(settlementBreakdown.applicableDeliveryChargeBdt)}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <span className="text-[10px] text-slate-500 block font-sans">
                        5. পণ্যের বেস মূল্য (Product Cost)
                      </span>
                      <span className="font-bold text-slate-900">
                        {formatBdtPrice(settlementBreakdown.productCostBdt)} ({selectedOrderModal.quantity}টি)
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <span className="text-[10px] text-slate-500 block font-sans">
                        6. রিসেলার বিক্রয়মূল্য (Selling Price)
                      </span>
                      <span className="font-bold text-slate-900">
                        {formatBdtPrice(settlementBreakdown.sellingPriceSubtotalBdt)}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <span className="text-[10px] text-slate-500 block font-sans">
                        7. গ্রস লাভ (Gross Profit)
                      </span>
                      <span className="font-bold text-emerald-800">
                        {formatBdtPrice(settlementBreakdown.grossProfitBdt)}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-rose-50/70 border border-rose-200">
                      <span className="text-[10px] text-rose-800 block font-sans">
                        8. লাভ থেকে ডেলিভারি চার্জ কর্তন
                      </span>
                      <span className="font-black text-rose-700">
                        -{formatBdtPrice(
                          selectedOrderModal.deliveryChargeDeductedFromProfitBdt ??
                            settlementBreakdown.deliveryChargeDeductionBdt
                        )}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-300">
                      <span className="text-[10px] text-emerald-900 block font-sans">
                        9. চূড়ান্ত রিসেলার ওয়ালেট ক্রেডিট
                      </span>
                      <span className="font-black text-[#064E3B] text-sm">
                        +{formatBdtPrice(finalWalletCredit)}
                      </span>
                      {returnLiabilityOffset > 0 && (
                        <span className="block text-[10px] text-amber-800 font-sans">
                          (বকেয়া রিটার্ন সমন্বয়: -৳{returnLiabilityOffset})
                        </span>
                      )}
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <span className="text-[10px] text-slate-500 block font-sans">
                        10. কাস্টমার মোট প্রদেয় (Total)
                      </span>
                      <span className="font-black text-[#064E3B]">
                        {formatBdtPrice(selectedOrderModal.customerPayableTotalBdt)}
                      </span>
                    </div>
                  </div>

                  {selectedOrderModal.status === 'returned' && (
                    <div className="p-2.5 rounded-lg bg-rose-100/80 border border-rose-300 text-xs text-rose-950 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <b>রিটার্ন অর্ডার কুরিয়ার ফি কর্তন:</b>{' '}
                        {selectedOrderModal.returnFeeDeducted
                          ? `রিসেলার ওয়ালেট থেকে ৳${selectedOrderModal.returnFeeDeductedBdt ?? 0} কর্তন করা হয়েছে`
                          : `প্রযোজ্য রিটার্ন চার্জ ৳${settlementBreakdown.applicableDeliveryChargeBdt}`}
                        {(selectedOrderModal.returnFeeLiabilityCreatedBdt ?? 0) > 0 && (
                          <span className="font-bold text-rose-800">
                            {' '}· অপর্যাপ্ত ব্যালেন্সের কারণে বকেয়া রিটার্ন দায় (Liability): ৳
                            {selectedOrderModal.returnFeeLiabilityCreatedBdt}
                          </span>
                        )}
                      </div>
                      {selectedOrderModal.returnFeeTransactionId && (
                        <span className="font-mono text-[11px] bg-white px-2 py-0.5 rounded border border-rose-200">
                          {selectedOrderModal.returnFeeTransactionId}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Final Payment Rule Breakdown (Always 50% Partial vs 100% Full Payment) */}
            <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2 text-xs">
              <div className="flex items-center justify-between pb-1.5 border-b border-emerald-200">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-[#064E3B]" />
                  <span>পেমেন্ট রুল ব্রেকডাউন (৫০% আংশিক বনাম ১০০% পূর্ণ পেমেন্ট)</span>
                </span>
                <span className="font-bold text-[#064E3B] bg-emerald-100 px-2 py-0.5 rounded-full text-[11px]">
                  {selectedOrderModal.paymentType === 'full_100' ? 'পূর্ণ পেমেন্ট (১০০%)' : 'আংশিক পেমেন্ট (৫০%)'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono-price pt-1">
                <div className="p-2 rounded bg-white border border-emerald-100">
                  <span className="text-[10px] text-slate-500 block">পণ্যের মোট বিক্রয়মূল্য</span>
                  <span className="font-bold text-slate-900">
                    {formatBdtPrice(selectedOrderModal.quantitySubtotalBdt)}
                  </span>
                </div>
                <div className="p-2 rounded bg-white border border-emerald-100">
                  <span className="text-[10px] text-slate-500 block">ডেলিভারি চার্জ</span>
                  <span className="font-bold text-slate-900">
                    {formatBdtPrice(selectedOrderModal.deliveryChargeBdt)}
                  </span>
                </div>
                <div className="p-2 rounded bg-emerald-100/60 border border-emerald-200">
                  <span className="text-[10px] text-emerald-800 block">আংশিক পেমেন্ট (৫০%)</span>
                  <span className="font-black text-emerald-900">
                    {formatBdtPrice(
                      selectedOrderModal.partialPaymentAmountBdt ??
                      Math.round(selectedOrderModal.customerPayableTotalBdt * 0.5)
                    )}
                  </span>
                </div>
                <div className="p-2 rounded bg-slate-100 border border-slate-200">
                  <span className="text-[10px] text-slate-600 block">পূর্ণ পেমেন্ট (১০০%)</span>
                  <span className="font-black text-slate-900">
                    {formatBdtPrice(
                      selectedOrderModal.fullPaymentAmountBdt ??
                      selectedOrderModal.customerPayableTotalBdt
                    )}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-200/60 text-xs">
                <div>
                  <span className="text-slate-600">অগ্রিম পরিশোধিত: </span>
                  <span className="font-bold text-emerald-800 font-mono-price">
                    {formatBdtPrice(
                      selectedOrderModal.advancePaidAmountBdt ??
                      (selectedOrderModal.paymentType === 'full_100'
                        ? selectedOrderModal.customerPayableTotalBdt
                        : Math.round(selectedOrderModal.customerPayableTotalBdt * 0.5))
                    )}
                  </span>
                  {selectedOrderModal.deliveryChargeTransactionId && (
                    <span className="text-slate-500 text-[11px] ml-1.5 font-mono">
                      (TrxID: {selectedOrderModal.deliveryChargeTransactionId})
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-slate-600">ডেলিভারির সময় আদায়যোগ্য বাকি (Due COD): </span>
                  <span className="font-black text-orange-700 font-mono-price">
                    {formatBdtPrice(
                      selectedOrderModal.dueAmountOnDeliveryBdt ??
                      Math.max(
                        0,
                        selectedOrderModal.customerPayableTotalBdt -
                        (selectedOrderModal.advancePaidAmountBdt ??
                         (selectedOrderModal.paymentType === 'full_100'
                           ? selectedOrderModal.customerPayableTotalBdt
                           : Math.round(selectedOrderModal.customerPayableTotalBdt * 0.5)))
                      )
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Multi-Product Items Breakdown & Customer Info */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Prominent Multi-Product Fulfillment Cards */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3 shadow-xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                    <Package className="w-4 h-4 text-[#064E3B]" />
                    <span>অর্ডারকৃত পণ্য বিবরণী ({selectedOrderModal.cartItems?.length || 1}টি আইটেম):</span>
                  </h4>
                  <span className="text-xs font-mono font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-full">
                    মোট {selectedOrderModal.quantity} পিস
                  </span>
                </div>

                <div className="space-y-3 max-h-72 overflow-y-auto pr-1 divide-y divide-slate-100">
                  {(selectedOrderModal.cartItems && selectedOrderModal.cartItems.length > 0
                    ? selectedOrderModal.cartItems
                    : [
                        {
                          productId: selectedOrderModal.productId,
                          productName:
                            selectedOrderModal.productName ||
                            selectedOrderModal.productNameSnapshot,
                          productSku:
                            selectedOrderModal.productSKU ||
                            selectedOrderModal.productSkuSnapshot,
                          productSKU:
                            selectedOrderModal.productSKU ||
                            selectedOrderModal.productSkuSnapshot,
                          mainImage:
                            selectedOrderModal.productImageUrl ||
                            selectedOrderModal.mainImageSnapshot ||
                            '',
                          productImageUrl:
                            selectedOrderModal.productImageUrl ||
                            selectedOrderModal.mainImageSnapshot ||
                            '',
                          selectedColor: selectedOrderModal.selectedColor,
                          selectedSize: selectedOrderModal.selectedSize,
                          selectedVariant:
                            selectedOrderModal.selectedVariant ||
                            formatSelectedVariant(
                              selectedOrderModal.selectedSize,
                              selectedOrderModal.selectedColor
                            ),
                          quantity: selectedOrderModal.quantity,
                          unitPrice:
                            selectedOrderModal.unitPrice ??
                            selectedOrderModal.sellingPricePerUnitBdt,
                          resellerPrice:
                            selectedOrderModal.resellerPrice ??
                            selectedOrderModal.basePricePerUnitBdt,
                          sellingPrice:
                            selectedOrderModal.sellingPrice ??
                            selectedOrderModal.sellingPricePerUnitBdt,
                          basePricePerUnitBdt: selectedOrderModal.basePricePerUnitBdt,
                          sellingPricePerUnitBdt: selectedOrderModal.sellingPricePerUnitBdt,
                          itemTotalBdt: selectedOrderModal.quantitySubtotalBdt,
                        },
                      ]
                  ).map((item, idx) => {
                    const resolvedImage = resolveOrderItemProductImage({
                      item,
                      order: selectedOrderModal,
                      catalogProducts: products,
                    });
                    const displaySku = item.productSKU || item.productSku;
                    const displaySize = item.selectedSize || 'Standard';
                    const displayColor = item.selectedColor || 'Default';
                    const displayVariant =
                      item.selectedVariant ||
                      formatSelectedVariant(displaySize, displayColor);
                    const displayUnitPrice =
                      item.unitPrice ??
                      item.sellingPrice ??
                      item.sellingPricePerUnitBdt;
                    const displayBasePrice =
                      item.resellerPrice ?? item.basePricePerUnitBdt;

                    return (
                      <div
                        key={idx}
                        className="pt-3 first:pt-0 flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/90"
                      >
                        {/* High-visibility Product Image */}
                        <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0 shadow-xs">
                          <SmartImage
                            src={resolvedImage.imageUrl}
                            fallbackSrc={resolvedImage.fallbackUrl}
                            alt={item.productName}
                            unavailableBadgeText="ঐতিহাসিক ছবি নেই"
                            className="w-full h-full object-cover"
                          />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="font-bold text-slate-900 text-xs sm:text-sm leading-snug line-clamp-2">
                            {item.productName}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {item.productId && (
                              <span className="font-mono bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                                Product ID: {item.productId}
                              </span>
                            )}
                            {displaySku && (
                              <span className="font-mono bg-slate-200/80 text-slate-800 px-1.5 py-0.5 rounded text-[10px] font-bold">
                                SKU: {displaySku}
                              </span>
                            )}
                            <span className="bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded font-semibold text-[10px]">
                              সাইজ: <b>{displaySize}</b>
                            </span>
                            <span className="bg-indigo-100 text-indigo-900 px-1.5 py-0.5 rounded font-semibold text-[10px]">
                              রঙ: <b>{displayColor}</b>
                            </span>
                            <span className="bg-emerald-100 text-emerald-900 px-1.5 py-0.5 rounded font-bold text-[10px]">
                              পরিমাণ: {item.quantity} পিস
                            </span>
                          </div>

                          <div className="text-[10px] text-slate-500 font-medium">
                            ভ্যারিয়েন্ট: <span className="text-slate-700 font-semibold">{displayVariant}</span>
                          </div>

                          {resolvedImage.source === 'unavailable' && (
                            <div className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded inline-block">
                              ঐতিহাসিক ছবি পাওয়া যায়নি (Historical image unavailable)
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono pt-1">
                            <span className="text-slate-600">
                              বিক্রয়মূল্য: <b className="text-slate-900">৳{displayUnitPrice}</b>{' '}
                              <span className="text-slate-400">(বেস: ৳{displayBasePrice})</span>
                            </span>
                            <span className="font-black text-[#064E3B] font-mono-price text-xs">
                              সাবটোটাল: ৳{item.itemTotalBdt}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Customer Delivery & Address Breakdown */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3 shadow-xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                    <Truck className="w-4 h-4 text-orange-600" />
                    <span>কাস্টমার ও ডেলিভারি বিবরণ:</span>
                  </h4>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const copyTxt = `কাস্টমার: ${selectedOrderModal.customerFullName}\nমোবাইল: ${selectedOrderModal.customerMobile}\nঠিকানা: ${selectedOrderModal.deliveryAddress}\nজেলা: ${selectedOrderModal.district}, থানা: ${selectedOrderModal.customerThana || selectedOrderModal.area || ''}`;
                        if (navigator?.clipboard?.writeText) {
                          void navigator.clipboard.writeText(copyTxt).catch(() => {});
                        }
                        showFeedback('success', 'কাস্টমার ডেলিভারি তথ্য কপি করা হয়েছে!');
                      }}
                      className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                      title="ঠিকানা কপি করুন"
                    >
                      <Copy className="w-3 h-3" />
                      কপি করুন
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const rep = await checkCustomerReport(selectedOrderModal.customerMobile);
                        showFeedback(
                          rep.riskLevel === 'High' ? 'error' : 'success',
                          `কাস্টমার রিপোর্ট (${rep.mobile}): মোট অর্ডার ${rep.totalOrdersCount}, ডেলিভার্ড ${rep.deliveredCount}, রিটার্ন ${rep.returnedCount}, বাতিল ${rep.cancelledCount}, সফলতার হার ${rep.deliverySuccessRate}% (${rep.riskLevel} Risk)`
                        );
                      }}
                      className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold text-[10px] cursor-pointer"
                    >
                      কুরিয়ার রিপোর্ট
                    </button>
                  </div>
                </div>

                <div className="text-slate-700 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-slate-500">কাস্টমার নাম:</span>{' '}
                      <b className="text-slate-900">{selectedOrderModal.customerFullName}</b>
                    </div>
                    <div>
                      <a
                        href={`tel:${selectedOrderModal.customerMobile}`}
                        className="font-mono font-bold text-[#064E3B] hover:underline inline-flex items-center gap-1"
                      >
                        📞 {selectedOrderModal.customerMobile}
                      </a>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-2 bg-slate-50 rounded-xl border border-slate-100 text-[11px]">
                    <div>
                      <span className="text-slate-500 block">জেলা (District):</span>
                      <b className="text-slate-900">{selectedOrderModal.district}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">উপজেলা / থানা:</span>
                      <b className="text-slate-900">
                        {selectedOrderModal.customerThana || selectedOrderModal.area || 'N/A'}
                      </b>
                    </div>
                  </div>

                  {selectedOrderModal.villageArea && (
                    <div className="text-[11px]">
                      <span className="text-slate-500">গ্রাম / এলাকা / রোড:</span>{' '}
                      <b className="text-slate-800">{selectedOrderModal.villageArea}</b>
                    </div>
                  )}

                  <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-[11px] leading-relaxed">
                    <span className="text-amber-900 font-bold block mb-0.5">সম্পূর্ণ ডেলিভারি ঠিকানা:</span>
                    <span className="text-slate-800 font-medium">{selectedOrderModal.deliveryAddress}</span>
                  </div>

                  <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
                    <span>রিসেলার কোয়ালিফাইং ডেলিভারি স্কোর:</span>
                    <b className="text-slate-800">
                      {selectedOrderModal.resellerQualifyingDeliveredOrdersCount ?? 0} / ৩টি
                    </b>
                  </div>
                </div>

                {/* Delivery Charge Payment Verification Controls */}
                {!selectedOrderModal.freeDeliveryApplied &&
                  (selectedOrderModal.deliveryChargeTransactionId ||
                    selectedOrderModal.deliveryChargePaymentStatus === 'pending_verification') && (
                    <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-amber-900">
                          ডেলিভারি ফি পেমেন্ট ({selectedOrderModal.deliveryChargePaymentMethod?.toUpperCase() || 'MFS'}):
                        </span>
                        <span className="font-mono font-black text-slate-900">
                          TrxID: {selectedOrderModal.deliveryChargeTransactionId || 'N/A'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-amber-800">
                          স্ট্যাটাস: {selectedOrderModal.paymentVerificationStatus || 'pending_verification'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await adminVerifyOrderDeliveryPayment(
                                selectedOrderModal.orderId,
                                true
                              );
                              showFeedback(
                                'success',
                                'ডেলিভারি চার্জ পেমেন্ট ভেরিফাই করা হয়েছে।'
                              );
                              setSelectedOrderModal(null);
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold text-[11px]"
                          >
                            ভেরিফাই করুন
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await adminVerifyOrderDeliveryPayment(
                                selectedOrderModal.orderId,
                                false
                              );
                              showFeedback(
                                'error',
                                'ডেলিভারি চার্জ পেমেন্ট প্রত্যাখ্যাত করা হয়েছে।'
                              );
                              setSelectedOrderModal(null);
                            }}
                            className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold text-[11px]"
                          >
                            বাতিল করুন
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
              </div>
            </div>

            {/* Reseller Profit Settlement & 13-Field Financial Audit Box */}
            {(() => {
              const modalResellerWallet = wallets.find(
                (w) => w.resellerUid === selectedOrderModal.ownerUid
              );
              const sb = calculateOrderProfitSettlementBreakdown(
                selectedOrderModal,
                modalResellerWallet?.outstandingReturnChargesBdt ?? 0
              );
              const modalZoneLabel =
                selectedOrderModal.deliveryZone === 'inside_dhaka'
                  ? 'Inside Dhaka (ঢাকার ভেতরে)'
                  : 'Outside Dhaka (ঢাকার বাইরে)';
              const modalPaymentRef =
                selectedOrderModal.deliveryChargeTransactionId ||
                selectedOrderModal.sslTransactionId ||
                'N/A';
              const modalReturnFee =
                selectedOrderModal.status === 'returned' || selectedOrderModal.returnFeeDeducted
                  ? selectedOrderModal.returnFeeDeductedBdt ?? sb.applicableDeliveryChargeBdt
                  : 0;
              const modalResellerLiability = Math.max(
                modalResellerWallet?.outstandingReturnChargesBdt ?? 0,
                (modalResellerWallet?.availableBalanceBdt ?? 0) < 0
                  ? Math.abs(modalResellerWallet?.availableBalanceBdt ?? 0)
                  : 0,
                selectedOrderModal.returnFeeLiabilityCreatedBdt ?? 0
              );
              const modalSettlementStatus = selectedOrderModal.settlementTransactionId
                ? `Settled (${selectedOrderModal.settlementTransactionId})`
                : selectedOrderModal.status === 'returned'
                  ? 'Return Fee Applied'
                  : selectedOrderModal.status === 'cancelled'
                    ? 'Cancelled'
                    : selectedOrderModal.status === 'delivered'
                      ? 'Awaiting Settlement'
                      : 'Pending Delivery';

              return (
                <div className="p-4 rounded-xl bg-[#FFFBEB] border border-amber-300 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="font-bold text-slate-900">
                        রিসেলার গ্রস লাভ:{' '}
                        <span className="font-mono-price text-slate-800">
                          {formatBdtPrice(sb.grossProfitBdt)}
                        </span>
                        {sb.deliveryChargeDeductionBdt > 0 && (
                          <span className="text-rose-700 font-mono-price">
                            {' '}− ডেলিভারি চার্জ কর্তন {formatBdtPrice(sb.deliveryChargeDeductionBdt)}
                          </span>
                        )}
                        {' '}= নিট প্রফিট:{' '}
                        <span className="font-mono-price text-[#064E3B] font-black">
                          {formatBdtPrice(selectedOrderModal.netProfitCreditedBdt ?? sb.finalWalletCreditBdt)}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        {selectedOrderModal.settlementTransactionId
                          ? `✓ এই অর্ডারের প্রফিট ইতিমধ্যে রিসেলার ওয়ালেটে সেটেল করা হয়েছে (${selectedOrderModal.settlementTransactionId})।`
                          : selectedOrderModal.status === 'delivered'
                            ? 'অর্ডারটি ডেলিভারি সম্পন্ন হয়েছে। রিসেলারের ওয়ালেটে নিট প্রফিট সেটেল করতে নিচের বাটনে ক্লিক করুন।'
                            : 'অর্ডারটি Delivered স্ট্যাটাসে পৌঁছানোর পর রিসেলার প্রফিট স্বয়ংক্রিয়ভাবে ওয়ালেটে সেটেল হবে।'}
                      </p>
                    </div>
                    {selectedOrderModal.status === 'delivered' &&
                      !selectedOrderModal.settlementTransactionId && (
                        <button
                          type="button"
                          disabled={isSettlingOrder}
                          onClick={async () => {
                            setIsSettlingOrder(true);
                            try {
                              await adminSettleDeliveredOrderEarningsAtomically(
                                selectedOrderModal
                              );
                              setSelectedOrderModal(null);
                              showFeedback(
                                'success',
                                `অর্ডার ${selectedOrderModal.orderId}-এর রিসেলার নিট প্রফিট (৳${sb.finalWalletCreditBdt}) ওয়ালেটে সফলভাবে সেটেল করা হয়েছে।`
                              );
                            } catch (err) {
                              showFeedback(
                                'error',
                                err instanceof Error ? err.message : 'সেটেলমেন্ট ব্যর্থ।'
                              );
                            } finally {
                              setIsSettlingOrder(false);
                            }
                          }}
                          className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold shrink-0"
                        >
                          {isSettlingOrder
                            ? 'সেটেল হচ্ছে...'
                            : 'রিসেলার প্রফিট ওয়ালেটে সেটেল করুন'}
                        </button>
                      )}
                  </div>

                  {/* All 13 Required Admin Order Visibility Fields */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 pt-2 border-t border-amber-200/80 text-[11px] bg-white/90 p-3 rounded-xl">
                    <div>
                      <span className="text-slate-500 block">1. Admin Price:</span>
                      <b className="font-mono-price text-slate-900">{formatBdtPrice(sb.productCostBdt)}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">2. Reseller Selling Price:</span>
                      <b className="font-mono-price text-slate-900">{formatBdtPrice(sb.sellingPriceSubtotalBdt)}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">3. Gross Reseller Profit:</span>
                      <b className="font-mono-price text-[#064E3B]">{formatBdtPrice(sb.grossProfitBdt)}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">4. Delivery Zone:</span>
                      <b className="text-slate-900">{modalZoneLabel}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">5. Applicable Delivery Charge:</span>
                      <b className="font-mono-price text-slate-900">{formatBdtPrice(sb.applicableDeliveryChargeBdt)}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">6. Customer Delivery Charge Collected:</span>
                      <b className={selectedOrderModal.customerDeliveryChargeCollected ? 'text-emerald-700' : 'text-amber-700'}>
                        {selectedOrderModal.customerDeliveryChargeCollected ? 'Yes (হ্যাঁ)' : 'No (না)'}
                      </b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">7. Reseller Delivery Charge Paid:</span>
                      <b className={sb.deliveryChargePaid ? 'text-emerald-700' : 'text-rose-700'}>
                        {sb.deliveryChargePaid ? 'Yes (হ্যাঁ)' : 'No (না)'}
                      </b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">8. Delivery Charge Payment Ref:</span>
                      <b className="font-mono text-slate-900">{modalPaymentRef}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">9. Profit Deduction:</span>
                      <b className="font-mono-price text-rose-700">-{formatBdtPrice(sb.deliveryChargeDeductionBdt)}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">10. Final Net Profit:</span>
                      <b className="font-mono-price text-[#064E3B]">{formatBdtPrice(selectedOrderModal.netProfitCreditedBdt ?? sb.finalWalletCreditBdt)}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">11. Return Fee:</span>
                      <b className="font-mono-price text-rose-700">{formatBdtPrice(modalReturnFee)}</b>
                    </div>
                    <div>
                      <span className="text-slate-500 block">12. Outstanding Reseller Liability:</span>
                      <b className="font-mono-price text-rose-700">{formatBdtPrice(modalResellerLiability)}</b>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 block">13. Wallet Settlement Status:</span>
                      <b className="text-indigo-900">{modalSettlementStatus}</b>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* SSLCOMMERZ Payment & Steadfast Courier Separate Integration Controls */}
            <div className="p-3.5 rounded-xl bg-teal-50/50 border border-teal-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-slate-900 flex items-center gap-2">
                  <Truck className="w-4 h-4 text-teal-700" />
                  <span>Steadfast Courier ও SSLCOMMERZ স্ট্যাটাস (পৃথক রেকর্ড)</span>
                  {(selectedOrderModal.isTestPayment ||
                    selectedOrderModal.paymentStatus === 'test_paid') && (
                    <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-900 text-[10px] font-bold">
                      [TEST TRANSACTION]
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await adminBookSteadfastParcelForOrder(
                        selectedOrderModal,
                        orderModalForm.adminInternalNotes
                      );
                      if (res.ok && res.booked) {
                        setOrderModalForm((prev) => ({
                          ...prev,
                          courierName: 'Steadfast Courier',
                          trackingNumber: res.trackingCode || prev.trackingNumber,
                          trackingUrl: res.trackingUrl || prev.trackingUrl,
                        }));
                        showFeedback('success', res.messageBn);
                      } else {
                        showFeedback('error', res.messageBn);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold text-[11px]"
                  >
                    Steadfast-এ পার্সেল বুক করুন
                  </button>

                  {(selectedOrderModal.consignmentId ||
                    selectedOrderModal.trackingCode ||
                    selectedOrderModal.trackingNumber) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await adminSyncSteadfastTrackingForOrder(
                          selectedOrderModal
                        );
                        if (res.ok) {
                          showFeedback('success', res.messageBn);
                        } else {
                          showFeedback('error', res.messageBn);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-teal-700 bg-white hover:bg-teal-50 text-teal-800 font-semibold text-[11px]"
                    >
                      কুরিয়ার ট্র্যাকিং সিঙ্ক করুন
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-white p-2.5 rounded-lg border border-slate-200">
                <div>
                  <span className="text-slate-500 block">পেমেন্ট স্ট্যাটাস:</span>
                  <span className="font-bold text-slate-900">
                    {selectedOrderModal.paymentStatus}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">SSLCOMMERZ Trx / Val ID:</span>
                  <span className="font-mono text-slate-800">
                    {selectedOrderModal.sslTransactionId || '—'}
                    {selectedOrderModal.sslValId ? ` (${selectedOrderModal.sslValId})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Steadfast Consignment:</span>
                  <span className="font-mono font-bold text-slate-900">
                    {selectedOrderModal.consignmentId || 'বুক করা হয়নি'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">কুরিয়ার ডেলিভারি স্ট্যাটাস:</span>
                  <span className="font-bold text-teal-800">
                    {selectedOrderModal.courierStatus || 'N/A'}
                  </span>
                </div>
              </div>
            </div>

            {/* Status Transition & Courier Tracking Form */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  পরবর্তী অনুমোদিত স্ট্যাটাস (Current: {selectedOrderModal.status})
                </label>
                <select
                  value={orderModalForm.newStatus}
                  onChange={(e) =>
                    setOrderModalForm({
                      ...orderModalForm,
                      newStatus: e.target.value as OrderLifecycleStatus,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
                >
                  <option value={selectedOrderModal.status}>
                    {selectedOrderModal.status} (অপরিবর্তিত)
                  </option>
                  {(
                    VALID_ADMIN_ORDER_TRANSITIONS[selectedOrderModal.status] || []
                  ).map((nextSt) => (
                    <option key={nextSt} value={nextSt}>
                      → {nextSt.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  পেমেন্ট স্ট্যাটাস (কুরিয়ার স্ট্যাটাস থেকে পৃথক)
                </label>
                <select
                  value={orderModalForm.paymentStatus}
                  onChange={(e) =>
                    setOrderModalForm({
                      ...orderModalForm,
                      paymentStatus: e.target.value as OrderRecord['paymentStatus'],
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
                >
                  <option value="unpaid_cod">Unpaid (COD)</option>
                  <option value="pending">Pending (অপেক্ষমাণ)</option>
                  <option value="pending_verification">Pending Verification</option>
                  <option value="verified">Verified</option>
                  <option value="paid">Paid (পরিশোধিত)</option>
                  <option value="test_paid">[TEST] Sandbox Paid (টেস্ট পেইড)</option>
                  <option value="failed">Failed (ব্যর্থ)</option>
                  <option value="cancelled">Cancelled (বাতিল)</option>
                  <option value="refunded">Refunded (রিফান্ডকৃত)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  কুরিয়ার সার্ভিসের নাম (Courier Service)
                </label>
                <input
                  type="text"
                  value={orderModalForm.courierName}
                  onChange={(e) =>
                    setOrderModalForm({
                      ...orderModalForm,
                      courierName: e.target.value,
                    })
                  }
                  placeholder="Steadfast / Pathao / RedX"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  কুরিয়ার ট্র্যাকিং নম্বর (Tracking ID)
                </label>
                <input
                  type="text"
                  value={orderModalForm.trackingNumber}
                  onChange={(e) =>
                    setOrderModalForm({
                      ...orderModalForm,
                      trackingNumber: e.target.value,
                    })
                  }
                  placeholder="CN-982341..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  কুরিয়ার ট্র্যাকিং লিংক / URL (Tracking Link)
                </label>
                <input
                  type="url"
                  value={orderModalForm.trackingUrl}
                  onChange={(e) =>
                    setOrderModalForm({
                      ...orderModalForm,
                      trackingUrl: e.target.value,
                    })
                  }
                  placeholder="https://steadfast.com.bd/tracking/..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                অভ্যন্তরীণ অ্যাডমিন নোট (Internal Admin Note)
              </label>
              <input
                type="text"
                value={orderModalForm.adminInternalNotes}
                onChange={(e) =>
                  setOrderModalForm({
                    ...orderModalForm,
                    adminInternalNotes: e.target.value,
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                স্ট্যাটাস টাইমলাইন নোট (Status Update Note) *
              </label>
              <input
                type="text"
                value={orderModalForm.historyNoteBn}
                onChange={(e) =>
                  setOrderModalForm({
                    ...orderModalForm,
                    historyNoteBn: e.target.value,
                  })
                }
                placeholder="যেমন: কাস্টমারের সাথে ফোনে কথা বলে অর্ডার কনফার্ম করা হয়েছে / কুরিয়ারে বুকিং সম্পন্ন।"
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>

            {/* Status History Timeline */}
            <div className="space-y-2">
              <h4 className="font-bold text-slate-900">
                অর্ডার স্ট্যাটাস টাইমলাইন হিস্ট্রি:
              </h4>
              {loadingOrderHistory ? (
                <p className="text-slate-500">টাইমলাইন লোড হচ্ছে...</p>
              ) : (
                <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {selectedOrderHistory.map((ev) => (
                    <div key={ev.eventId} className="p-2.5 flex justify-between gap-2">
                      <div>
                        <span className="font-bold uppercase text-slate-900">
                          {ev.status}
                        </span>{' '}
                        — <span>{ev.note}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                        {formatDateTimeBn(ev.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedOrderModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-semibold"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                disabled={isUpdatingOrder}
                onClick={async () => {
                  const targetOrder = selectedOrderModal;
                  const formSnap = { ...orderModalForm };
                  const previousOrders = [...orders];
                  const nextPaymentStatus =
                    formSnap.newStatus === 'delivered' && formSnap.paymentStatus === 'unpaid_cod'
                      ? 'paid'
                      : formSnap.paymentStatus;

                  const optimisticOrder: OrderRecord = {
                    ...targetOrder,
                    status: formSnap.newStatus,
                    paymentStatus: nextPaymentStatus,
                    courierName: formSnap.courierName,
                    trackingNumber: formSnap.trackingNumber,
                    trackingUrl: formSnap.trackingUrl,
                    adminInternalNotes: formSnap.adminInternalNotes,
                    updatedAt: new Date().toISOString(),
                  };

                  // 1. Optimistically update order in UI and close modal immediately
                  setOrders((prev) =>
                    prev.map((o) => (o.orderId === targetOrder.orderId ? optimisticOrder : o))
                  );
                  setSelectedOrderModal(null);
                  setIsUpdatingOrder(true);

                  const executeModalOrderUpdate = async () => {
                    try {
                      const savedOrder = await adminUpdateOrderStatusAndDetails({
                        order: targetOrder,
                        newStatus: formSnap.newStatus,
                        paymentStatus: formSnap.paymentStatus,
                        courierName: formSnap.courierName,
                        trackingNumber: formSnap.trackingNumber,
                        trackingUrl: formSnap.trackingUrl,
                        adminInternalNotes: formSnap.adminInternalNotes,
                        historyNoteBn:
                          formSnap.historyNoteBn ||
                          `অ্যাডমিন কর্তৃক অর্ডার স্ট্যাটাস "${formSnap.newStatus}" করা হয়েছে।`,
                      });
                      setOrders((prev) =>
                        prev.map((o) => (o.orderId === savedOrder.orderId ? savedOrder : o))
                      );
                      showFeedback(
                        'success',
                        `অর্ডার ${targetOrder.orderId} সফলভাবে "${savedOrder.status.toUpperCase()}" হিসেবে আপডেট করা হয়েছে।`
                      );
                    } catch (err) {
                      // Automatic state rollback on error
                      setOrders(previousOrders);
                      showFeedback(
                        'error',
                        err instanceof Error
                          ? err.message
                          : `অর্ডার ${targetOrder.orderId} আপডেট ব্যর্থ হয়েছে। পূর্বের স্ট্যাটাস ফিরিয়ে আনা হয়েছে।`,
                        () => {
                          void executeModalOrderUpdate();
                        }
                      );
                    } finally {
                      setIsUpdatingOrder(false);
                    }
                  };

                  await executeModalOrderUpdate();
                }}
                className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold cursor-pointer"
              >
                {isUpdatingOrder ? 'আপডেট হচ্ছে...' : 'অর্ডার পরিবর্তন সংরক্ষণ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: WITHDRAWAL REVIEW & ATOMIC PAYOUT / REJECTION */}
      {selectedWithdrawalModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  উত্তোলন অনুরোধ যাচাই ও লেজার নিষ্পত্তি —{' '}
                  {selectedWithdrawalModal.requestId}
                </h3>
                <p className="text-slate-500">
                  রিসেলার: {selectedWithdrawalModal.resellerName} (
                  {selectedWithdrawalModal.resellerEmail})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedWithdrawalModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Reseller Wallet & Request Summary */}
            {(() => {
              const resellerWallet = wallets.find(
                (w) => w.resellerUid === selectedWithdrawalModal.resellerUid
              );
              const resellerTxns = modalResellerTxns;
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200 font-mono-price">
                    <div>
                      <span className="text-slate-500 block">অনুরোধকৃত পরিমাণ</span>
                      <span className="text-base font-bold text-orange-700">
                        {formatBdtPrice(selectedWithdrawalModal.amountBdt)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">পেমেন্ট মাধ্যম ও নম্বর</span>
                      <span className="font-bold text-slate-900 uppercase">
                        {selectedWithdrawalModal.paymentMethod}:{' '}
                        {selectedWithdrawalModal.recipientMobile}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">বর্তমান ওয়ালেট ব্যালেন্স</span>
                      <span className="font-bold text-[#064E3B]">
                        {formatBdtPrice(resellerWallet?.availableBalanceBdt || 0)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">সংরক্ষিত (Reserved)</span>
                      <span className="font-bold text-slate-900">
                        {formatBdtPrice(resellerWallet?.reservedWithdrawalBdt || 0)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-bold text-slate-900">
                        রিসেলারের সাম্প্রতিক লেজার হিস্ট্রি ({resellerTxns.length}টি এন্ট্রি):
                      </h4>
                      <button
                        type="button"
                        disabled={modalResellerTxnsLoading}
                        onClick={() => {
                          invalidateAdminResellerWalletTransactionsCache(
                            selectedWithdrawalModal.resellerUid
                          );
                          setModalResellerTxnsLoading(true);
                          setModalResellerTxnsError(null);
                          fetchResellerWalletTransactionsPageForAdmin({
                            resellerUid: selectedWithdrawalModal.resellerUid,
                            pageSize: 50,
                            forceRefresh: true,
                          })
                            .then((page) => {
                              setModalResellerTxns(page.items);
                              setModalResellerTxnsHasMore(page.hasMore);
                              setModalResellerTxnsCursor(page.nextCursor);
                            })
                            .catch(() => {
                              setModalResellerTxnsError('লেজার রিফ্রেশ করা যায়নি।');
                            })
                            .finally(() => setModalResellerTxnsLoading(false));
                        }}
                        className="text-[11px] font-semibold text-[#064E3B] hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${modalResellerTxnsLoading ? 'animate-spin' : ''}`} />
                        <span>রিফ্রেশ</span>
                      </button>
                    </div>
                    {modalResellerTxnsError && (
                      <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                        {modalResellerTxnsError}
                      </p>
                    )}
                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                      {modalResellerTxnsLoading ? (
                        <div className="p-3 text-center text-slate-500 inline-flex items-center justify-center gap-2 w-full">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>লেজার লোড হচ্ছে...</span>
                        </div>
                      ) : resellerTxns.length === 0 ? (
                        <div className="p-3 text-center text-slate-500">
                          কোনো লেজার এন্ট্রি পাওয়া যায়নি।
                        </div>
                      ) : (
                        resellerTxns.map((tx) => (
                          <div
                            key={tx.transactionId}
                            className="p-2 flex justify-between gap-2"
                          >
                            <span>
                              {tx.type} ({tx.status}) — {tx.description}
                            </span>
                            <span className="font-mono-price font-bold shrink-0">
                              {tx.direction === 'credit' ? '+' : '-'}৳{tx.amount}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                    {modalResellerTxnsHasMore && (
                      <button
                        type="button"
                        disabled={modalResellerTxnsLoadingMore}
                        onClick={handleLoadMoreModalResellerTxns}
                        className="w-full py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        {modalResellerTxnsLoadingMore && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        <span>আরও লেজার এন্ট্রি লোড করুন (Load More)</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  অ্যাডমিন নোট / প্রত্যাখ্যানের কারণ (Admin Note / Rejection Reason) *
                </label>
                <input
                  type="text"
                  value={withdrawalAdminNote}
                  onChange={(e) => setWithdrawalAdminNote(e.target.value)}
                  placeholder="অনুমোদন নোট বা প্রত্যাখ্যানের সুনির্দিষ্ট কারণ..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  bKash / Nagad পেমেন্ট রেফারেন্স বা TrxID (Paid করার জন্য আবশ্যক)
                </label>
                <input
                  type="text"
                  value={withdrawalPaymentRef}
                  onChange={(e) => setWithdrawalPaymentRef(e.target.value)}
                  placeholder="যেমন: BKA984231XYZ"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualPayoutVerified}
                  onChange={(e) => setManualPayoutVerified(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-slate-800 leading-relaxed">
                  আমি নিশ্চিত করছি যে কোনো স্বয়ংক্রিয় API নয়, বরং ম্যানুয়ালি প্রকৃতপক্ষে রিসেলারের{' '}
                  <strong>
                    {selectedWithdrawalModal.paymentMethod.toUpperCase()} (
                    {selectedWithdrawalModal.recipientMobile})
                  </strong>{' '}
                  নম্বরে <strong>৳{selectedWithdrawalModal.amountBdt}</strong> পাঠানো সম্পন্ন হয়েছে।
                </span>
              </label>

              {selectedWithdrawalModal.status !== 'paid' &&
                selectedWithdrawalModal.status !== 'rejected' && (
                  <div className="flex flex-wrap justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={isProcessingWithdrawal}
                      onClick={async () => {
                        setIsProcessingWithdrawal(true);
                        try {
                          await adminProcessWithdrawalRequestAtomically({
                            request: selectedWithdrawalModal,
                            nextStatus: 'approved',
                            adminNote: withdrawalAdminNote,
                          });
                          setSelectedWithdrawalModal(null);
                          showFeedback('success', 'অনুরোধটি Approved হিসেবে চিহ্নিত হয়েছে।');
                        } catch (err) {
                          showFeedback(
                            'error',
                            err instanceof Error ? err.message : 'ত্রুটি'
                          );
                        } finally {
                          setIsProcessingWithdrawal(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-sky-700 text-white font-semibold"
                    >
                      Approve করুন
                    </button>

                    <button
                      type="button"
                      disabled={isProcessingWithdrawal}
                      onClick={async () => {
                        setIsProcessingWithdrawal(true);
                        try {
                          await adminProcessWithdrawalRequestAtomically({
                            request: selectedWithdrawalModal,
                            nextStatus: 'processing',
                            adminNote: withdrawalAdminNote,
                          });
                          setSelectedWithdrawalModal(null);
                          showFeedback(
                            'success',
                            'অনুরোধটি Processing হিসেবে চিহ্নিত হয়েছে।'
                          );
                        } catch (err) {
                          showFeedback(
                            'error',
                            err instanceof Error ? err.message : 'ত্রুটি'
                          );
                        } finally {
                          setIsProcessingWithdrawal(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-indigo-700 text-white font-semibold"
                    >
                      Mark Processing
                    </button>

                    <button
                      type="button"
                      disabled={isProcessingWithdrawal}
                      onClick={async () => {
                        setIsProcessingWithdrawal(true);
                        try {
                          await adminProcessWithdrawalRequestAtomically({
                            request: selectedWithdrawalModal,
                            nextStatus: 'rejected',
                            adminNote: withdrawalAdminNote,
                          });
                          setSelectedWithdrawalModal(null);
                          showFeedback(
                            'success',
                            'অনুরোধটি প্রত্যাখ্যান করা হয়েছে এবং সংরক্ষিত তহবিল রিসেলারের ওয়ালেটে ফেরত দেওয়া হয়েছে।'
                          );
                        } catch (err) {
                          showFeedback(
                            'error',
                            err instanceof Error ? err.message : 'ত্রুটি'
                          );
                        } finally {
                          setIsProcessingWithdrawal(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 text-white font-semibold"
                    >
                      Reject ও ব্যালেন্স রিফান্ড করুন
                    </button>

                    <button
                      type="button"
                      disabled={isProcessingWithdrawal}
                      onClick={async () => {
                        setIsProcessingWithdrawal(true);
                        try {
                          await adminProcessWithdrawalRequestAtomically({
                            request: selectedWithdrawalModal,
                            nextStatus: 'paid',
                            adminNote: withdrawalAdminNote,
                            paymentReference: withdrawalPaymentRef,
                            manualPayoutConfirmed: manualPayoutVerified,
                          });
                          setSelectedWithdrawalModal(null);
                          showFeedback(
                            'success',
                            'উত্তোলন অনুরোধটি Paid হিসেবে নিষ্পত্তি ও লেজারে রেকর্ড করা হয়েছে।'
                          );
                        } catch (err) {
                          showFeedback(
                            'error',
                            err instanceof Error ? err.message : 'ত্রুটি'
                          );
                        } finally {
                          setIsProcessingWithdrawal(false);
                        }
                      }}
                      className="px-4 py-2 rounded-xl bg-[#064E3B] text-white font-semibold"
                    >
                      Mark as Paid (পেমেন্ট সম্পন্ন)
                    </button>
                  </div>
                )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: SUPPORT TICKET CONVERSATION, STAFF ASSIGNMENT & INTERNAL NOTES */}
      {selectedTicketModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  সাপোর্ট টিকিট #{selectedTicketModal.ticketId} — কথোপকথন ও ব্যবস্থাপনা
                </h3>
                <p className="text-slate-500">
                  প্রেরক: {selectedTicketModal.resellerName} (
                  {selectedTicketModal.resellerEmail}) · ক্যাটাগরি:{' '}
                  {selectedTicketModal.category}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTicketModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Real-Time Conversation Thread */}
            <div className="space-y-2.5 max-h-72 overflow-y-auto p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-bold text-slate-900 flex items-center justify-between gap-2">
                <span>বিষয়: {selectedTicketModal.subject}</span>
                <span className="text-[11px] font-mono text-slate-500">
                  UID: {selectedTicketModal.resellerUid}
                </span>
              </div>
              {(adminModalMessages.length > 0
                ? adminModalMessages
                : selectedTicketModal.messages &&
                    selectedTicketModal.messages.length > 0
                  ? selectedTicketModal.messages
                  : [
                      {
                        messageId: 'initial',
                        senderUid: selectedTicketModal.resellerUid,
                        senderRole: 'user' as const,
                        senderName: selectedTicketModal.resellerName,
                        message: selectedTicketModal.description,
                        attachmentUrl: selectedTicketModal.attachmentUrl,
                        createdAt: selectedTicketModal.createdAt,
                      },
                      ...(selectedTicketModal.adminReply
                        ? [
                            {
                              messageId: 'admin-reply',
                              senderUid:
                                selectedTicketModal.repliedByUid || 'admin',
                              senderRole: 'admin' as const,
                              senderName:
                                selectedTicketModal.assignedAdminEmail ||
                                'Support Staff',
                              message: selectedTicketModal.adminReply,
                              createdAt: selectedTicketModal.updatedAt,
                            },
                          ]
                        : []),
                    ]
              ).map((msg) => (
                <div
                  key={msg.messageId}
                  className={`p-3 rounded-lg border space-y-1 ${
                    msg.senderRole === 'admin'
                      ? 'bg-emerald-50 border-emerald-200 ml-4'
                      : 'bg-white border-slate-200 mr-4'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-900">
                      {msg.senderName} ({msg.senderRole === 'admin' ? 'Admin Support' : 'User'})
                    </span>
                    <span className="text-slate-400">
                      {formatDateTimeBn(msg.createdAt)}
                    </span>
                  </div>
                  <p className="text-slate-700 whitespace-pre-line">{msg.message}</p>
                  {msg.attachmentUrl && (
                    <img
                      src={msg.attachmentUrl}
                      alt="Attachment"
                      className="max-h-36 rounded border border-slate-200 object-contain mt-1"
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  টিকিট স্ট্যাটাস (Status)
                </label>
                <select
                  value={ticketNextStatus}
                  onChange={(e) =>
                    setTicketNextStatus(e.target.value as SupportTicketStatus)
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
                >
                  <option value="open">OPEN</option>
                  <option value="in_progress">IN_PROGRESS</option>
                  <option value="waiting_for_user">WAITING_FOR_USER</option>
                  <option value="resolved">RESOLVED (সমাধানকৃত)</option>
                  <option value="closed">CLOSED (বন্ধ)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  অগ্রাধিকার (Priority)
                </label>
                <select
                  value={ticketNextPriority}
                  onChange={(e) =>
                    setTicketNextPriority(e.target.value as SupportTicketPriority)
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  অ্যাসাইনকৃত স্টাফ ইমেইল (Assigned Staff)
                </label>
                <input
                  type="text"
                  value={ticketAssignedStaffEmail}
                  onChange={(e) => setTicketAssignedStaffEmail(e.target.value)}
                  placeholder="admin@alfatiha.com"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                গ্রাহকের উদ্দেশ্যে নতুন মেসেজ / উত্তর (Real-time Chat Reply)
              </label>
              <textarea
                rows={3}
                value={ticketReplyDraft}
                onChange={(e) => setTicketReplyDraft(e.target.value)}
                placeholder="ব্যবহারকারীর প্রশ্নের সুনির্দিষ্ট সমাধান বা উত্তর লিখুন..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1.5">
              <label className="block font-bold text-amber-950">
                অভ্যন্তরীণ অ্যাডমিন নোট (Internal Notes — গ্রাহকের কাছে কখনোই দৃশ্যমান নয়)
              </label>
              <textarea
                rows={2}
                value={ticketInternalNoteDraft}
                onChange={(e) => setTicketInternalNoteDraft(e.target.value)}
                placeholder="শুধুমাত্র অ্যাডমিন ও সাপোর্ট টিমের জন্য গোপন নোট..."
                className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedTicketModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-semibold"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isUpdatingTicket}
                onClick={async () => {
                  setIsUpdatingTicket(true);
                  try {
                    const currentTicket =
                      supportTickets.find(
                        (t) => t.ticketId === selectedTicketModal.ticketId
                      ) || selectedTicketModal;
                    await adminUpdateSupportTicket({
                      ticket: currentTicket,
                      status: ticketNextStatus,
                      priority: ticketNextPriority,
                      adminReply: ticketReplyDraft,
                      assignToSelf: true,
                      assignedStaffEmail: ticketAssignedStaffEmail,
                    });
                    if (
                      ticketInternalNoteDraft.trim() !==
                      (internalNotesMap[selectedTicketModal.ticketId]?.internalNote ||
                        '')
                    ) {
                      await adminSaveSupportTicketInternalNote({
                        ticketId: selectedTicketModal.ticketId,
                        internalNote: ticketInternalNoteDraft,
                      });
                    }
                    setTicketReplyDraft('');
                    showFeedback(
                      'success',
                      'সাপোর্ট টিকিটের উত্তর, স্ট্যাটাস ও ইন্টারনাল নোট সংরক্ষিত হয়েছে।'
                    );
                  } catch (err) {
                    showFeedback(
                      'error',
                      err instanceof Error ? err.message : 'ত্রুটি'
                    );
                  } finally {
                    setIsUpdatingTicket(false);
                  }
                }}
                className="px-5 py-2 rounded-xl bg-[#064E3B] text-white font-semibold"
              >
                {isUpdatingTicket
                  ? 'সংরক্ষিত হচ্ছে...'
                  : 'উত্তর পাঠান ও পরিবর্তন সংরক্ষণ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: AI AGENT PAYMENT VERIFICATION (APPROVE / REJECT) */}
      {selectedAiPaymentModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  AI Agent পেমেন্ট ভেরিফিকেশন — {selectedAiPaymentModal.paymentId}
                </h3>
                <p className="text-slate-500">
                  ব্যবহারকারী: {selectedAiPaymentModal.userName} ({selectedAiPaymentModal.userEmail})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAiPaymentModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <span className="text-slate-500 block">নির্বাচিত প্ল্যান:</span>
                <span className="font-bold text-[#064E3B]">
                  {selectedAiPaymentModal.planName} ({formatBdtPrice(selectedAiPaymentModal.amountBdt)})
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">বরাদ্দকৃত কোটা:</span>
                <span className="font-mono font-bold text-slate-900">
                  {selectedAiPaymentModal.creditsToGrant.toLocaleString()} Credits ·{' '}
                  {selectedAiPaymentModal.productUploadLimitToGrant} Uploads
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">পেমেন্ট মাধ্যম ও নম্বর:</span>
                <span className="font-mono font-bold uppercase text-slate-900">
                  {selectedAiPaymentModal.paymentMethod} ·{' '}
                  {selectedAiPaymentModal.senderMobileNumber}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Transaction ID (TrxID):</span>
                <span className="font-mono font-bold text-orange-700">
                  {selectedAiPaymentModal.transactionId}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">বর্তমান স্ট্যাটাস:</span>
                <span className="font-bold uppercase text-slate-900">
                  {selectedAiPaymentModal.status}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">জমার সময়:</span>
                <span className="font-mono text-slate-700">
                  {formatDateTimeBn(selectedAiPaymentModal.createdAt)}
                </span>
              </div>
            </div>

            {selectedAiPaymentModal.paymentProofUrl && (
              <div className="space-y-1.5">
                <span className="font-bold text-slate-900 block">
                  আপলোডকৃত পেমেন্ট স্ক্রিনশট / প্রুফ:
                </span>
                <div className="max-h-64 rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                  <SmartImage
                    src={selectedAiPaymentModal.paymentProofUrl}
                    alt="Payment proof"
                    className="w-full h-60 object-contain"
                  />
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  অ্যাডমিন নোট (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={aiAdminNote}
                  onChange={(e) => setAiAdminNote(e.target.value)}
                  placeholder="পেমেন্ট যাচাই নোট..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  প্রত্যাখ্যানের কারণ (Reject করার ক্ষেত্রে বাধ্যতামূলক)
                </label>
                <input
                  type="text"
                  value={aiRejectionReason}
                  onChange={(e) => setAiRejectionReason(e.target.value)}
                  placeholder="যেমন: ভুল Transaction ID বা পেমেন্ট পাওয়া যায়নি..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
            </div>

            {selectedAiPaymentModal.status !== 'approved' && (
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isProcessingAiPayment}
                  onClick={async () => {
                    setIsProcessingAiPayment(true);
                    try {
                      await adminVerifyAiAgentPaymentRequestAtomically({
                        payment: selectedAiPaymentModal,
                        decision: 'rejected',
                        rejectionReason: aiRejectionReason,
                        adminNote: aiAdminNote,
                      });
                      setSelectedAiPaymentModal(null);
                      showFeedback(
                        'success',
                        'পেমেন্ট অনুরোধটি Rejected হিসেবে চিহ্নিত করা হয়েছে।'
                      );
                    } catch (err) {
                      showFeedback(
                        'error',
                        err instanceof Error ? err.message : 'ত্রুটি'
                      );
                    } finally {
                      setIsProcessingAiPayment(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                >
                  Reject Payment
                </button>

                <button
                  type="button"
                  disabled={isProcessingAiPayment}
                  onClick={async () => {
                    setIsProcessingAiPayment(true);
                    try {
                      await adminVerifyAiAgentPaymentRequestAtomically({
                        payment: selectedAiPaymentModal,
                        decision: 'approved',
                        adminNote: aiAdminNote,
                      });
                      setSelectedAiPaymentModal(null);
                      showFeedback(
                        'success',
                        `পেমেন্ট অনুমোদিত হয়েছে এবং ব্যবহারকারীর "${selectedAiPaymentModal.planName}" প্ল্যান (${selectedAiPaymentModal.creditsToGrant.toLocaleString()} ক্রেডিটসহ) ৩০ দিনের জন্য সক্রিয় করা হয়েছে।`
                      );
                    } catch (err) {
                      showFeedback(
                        'error',
                        err instanceof Error ? err.message : 'ত্রুটি'
                      );
                    } finally {
                      setIsProcessingAiPayment(false);
                    }
                  }}
                  className="px-5 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold"
                >
                  {isProcessingAiPayment
                    ? 'প্রসেস হচ্ছে...'
                    : 'Approve & ৩০ দিনের প্ল্যান সক্রিয় করুন'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: PARCEL SHIPPING LABEL & INVOICE */}
      {shippingLabelOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-slate-900 text-base">
                  পার্সেল শিপিং লেবেল ও অফিশিয়াল ইনভয়েস — #{shippingLabelOrder.orderId}
                </h3>
                <p className="text-xs text-slate-500">
                  কুরিয়ার পার্সেল প্রস্তুতি, লেবেল প্রিন্টিং এবং গ্রাহক ইনভয়েস ডাউনলোড/শেয়ার
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShippingLabelOrder(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ParcelShippingLabel
              order={shippingLabelOrder}
              storeName={
                shippingLabelOrder.resellerName ||
                shippingLabelOrder.ownerName ||
                'Al Fatiha Dropshipping Platform'
              }
            />
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};

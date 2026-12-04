import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Ban,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileText,
  HelpCircle,
  History,
  Info,
  LayoutDashboard,
  Loader2,
  Lock,
  Package,
  PackageCheck,
  Phone,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  AiAgentUserSubscriptionRecord,
  AuthSessionState,
  DepositPaymentMethodConfig,
  KnownRoutePath,
  OrderEarningsAuditItem,
  OrderLifecycleStatus,
  OrderRecord,
  OrderStatusHistoryItem,
  ProductItem,
  ResellerDashboardTabId,
  ResellerWalletRecord,
  StoreSettingsConfig,
  SupportTicketCategory,
  SupportTicketRecord,
  UserDeliveryProfile,
  WalletDepositRequestRecord,
  WalletTransactionRecord,
  WithdrawalPaymentMethod,
  WithdrawalRequestRecord,
  WithdrawalRequestStatus,
  ZiniPayPublicConfig,
  ZiniPaySupportedMethod,
} from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import {
  MICRO_JOB_COMPANY_CHARGE_PERCENT,
  formatPoishaAsBdt,
  type MicroJobClaimRecord,
  type MicroJobRecord,
} from '../../types/microJob';
import { fetchMyMicroJobsAndClaims } from '../../services/microJobService';
import {
  computeResellerDashboardSummary,
  createSupportTicketRecord,
  fetchOrderStatusHistory,
  isValidBdMobileNumber,
  maskMobileNumber,
  normalizeBdMobileNumber,
  submitOrderCancelRequest,
  submitOrderReturnRequest,
  submitWithdrawalRequestAtomically,
  subscribeToResellerWallet,
  subscribeToSupportTickets,
  subscribeToWalletTransactions,
  subscribeToWithdrawalRequests,
} from '../../services/firebaseClient';
import {
  DEFAULT_DEPOSIT_PAYMENT_METHODS,
  fetchZiniPayPublicConfig,
  initiateZiniPayCheckout,
  submitWalletDepositRequestAtomically,
  subscribeToDepositPaymentSettings,
  subscribeToUserWalletDeposits,
  formatPaymentNumberTypeLabel,
  formatPaymentInstructionText,
} from '../../services/adminService';
import { subscribeToUserAiAgentSubscription } from '../../services/aiAgentSubscriptionService';
import { SmartImage } from '../common/SmartImage';
import { EmailVerificationBanner } from './AuthAndProfileViews';
import {
  calculateWithdrawalFeeBreakdown,
  WITHDRAWAL_FEE_THRESHOLD_BDT,
  WITHDRAWAL_MIN_AMOUNT_BDT,
} from '../../shared/withdrawalFee';

interface ResellerDashboardViewProps {
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  orders: OrderRecord[];
  ordersLoading: boolean;
  products: ProductItem[];
  storeSettings: StoreSettingsConfig;
  initialTab?: ResellerDashboardTabId;
  onVerificationRefreshed: (
    verified: boolean,
    profile: UserDeliveryProfile | null
  ) => void;
  onNavigate: (path: KnownRoutePath) => void;
}

const ORDER_STATUS_LABELS: Record<
  OrderLifecycleStatus,
  { bn: string; en: string; toneClass: string }
> = {
  pending: {
    bn: 'নতুন / পেন্ডিং রিভিউ',
    en: 'Pending Review',
    toneClass: 'text-amber-800 bg-amber-50 border-amber-200',
  },
  approved: {
    bn: 'অ্যাপ্রুভড (Approved)',
    en: 'Approved',
    toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  },
  confirmed: {
    bn: 'কনফার্মড (প্রস্তুত হচ্ছে)',
    en: 'Confirmed',
    toneClass: 'text-sky-800 bg-sky-50 border-sky-200',
  },
  processing: {
    bn: 'প্রসেসিং',
    en: 'Processing',
    toneClass: 'text-indigo-800 bg-indigo-50 border-indigo-200',
  },
  shipped: {
    bn: 'কুরিয়ার / শিপড',
    en: 'Courier / Shipped',
    toneClass: 'text-purple-800 bg-purple-50 border-purple-200',
  },
  out_for_delivery: {
    bn: 'ডেলিভারির পথে (Out for Delivery)',
    en: 'Out for Delivery',
    toneClass: 'text-teal-800 bg-teal-50 border-teal-200',
  },
  delivered: {
    bn: 'ডেলিভারড (সম্পন্ন)',
    en: 'Delivered',
    toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  },
  cancelled: {
    bn: 'বাতিল',
    en: 'Cancelled',
    toneClass: 'text-rose-800 bg-rose-50 border-rose-200',
  },
  returned: {
    bn: 'রিটার্নড',
    en: 'Returned',
    toneClass: 'text-slate-800 bg-slate-100 border-slate-300',
  },
};

const WITHDRAWAL_STATUS_LABELS: Record<
  WithdrawalRequestStatus,
  { bn: string; en: string; toneClass: string }
> = {
  pending: {
    bn: 'পেন্ডিং (যাচাইয়ের অপেক্ষায়)',
    en: 'Pending',
    toneClass: 'text-amber-800 bg-amber-50 border-amber-200',
  },
  approved: {
    bn: 'অনুমোদিত (Approved)',
    en: 'Approved',
    toneClass: 'text-sky-800 bg-sky-50 border-sky-200',
  },
  processing: {
    bn: 'প্রসেসিং চলছে',
    en: 'Processing',
    toneClass: 'text-indigo-800 bg-indigo-50 border-indigo-200',
  },
  paid: {
    bn: 'পরিশোধিত (Paid)',
    en: 'Paid',
    toneClass: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  },
  rejected: {
    bn: 'প্রত্যাখ্যাত (Rejected)',
    en: 'Rejected',
    toneClass: 'text-rose-800 bg-rose-50 border-rose-200',
  },
  cancelled: {
    bn: 'বাতিলকৃত',
    en: 'Cancelled',
    toneClass: 'text-slate-700 bg-slate-100 border-slate-300',
  },
};

const SUPPORT_CATEGORY_LABELS: Record<
  SupportTicketCategory,
  { bn: string; en: string }
> = {
  account_problem: { bn: 'অ্যাকাউন্ট সমস্যা (Account Problem)', en: 'Account Problem' },
  payment_problem: { bn: 'পেমেন্ট সমস্যা (Payment Problem)', en: 'Payment Problem' },
  subscription_problem: { bn: 'সাবস্ক্রিপশন সমস্যা (Subscription Problem)', en: 'Subscription Problem' },
  product_problem: { bn: 'প্রোডাক্ট সমস্যা (Product Problem)', en: 'Product Problem' },
  order_problem: { bn: 'অর্ডার সমস্যা (Order Problem)', en: 'Order Problem' },
  wallet_withdrawal_problem: { bn: 'ওয়ালেট / উত্তোলন সমস্যা (Wallet / Withdrawal Problem)', en: 'Wallet / Withdrawal Problem' },
  technical_problem: { bn: 'টেকনিক্যাল সমস্যা (Technical Problem)', en: 'Technical Problem' },
  order_issue: { bn: 'অর্ডার সংক্রান্ত সমস্যা', en: 'Order Issue' },
  payment_issue: { bn: 'পেমেন্ট যাচাইকরণ সমস্যা', en: 'Payment Issue' },
  subscription_issue: {
    bn: 'AI Agent সাবস্ক্রিপশন সহায়তা',
    en: 'Subscription Issue',
  },
  product_issue: { bn: 'পণ্য সংক্রান্ত জিজ্ঞাসা', en: 'Product Issue' },
  delivery_delay: { bn: 'কুরিয়ার বা ডেলিভারি বিলম্ব', en: 'Delivery Delay' },
  wallet_settlement: {
    bn: 'আয় নিষ্পত্তি (Settlement) জিজ্ঞাসা',
    en: 'Wallet Settlement',
  },
  withdrawal_issue: {
    bn: 'টাকা উত্তোলন (bKash/Nagad) সমস্যা',
    en: 'Withdrawal Issue',
  },
  return_dispute: {
    bn: 'রিটার্ন বা বাতিল অর্ডার যাচাই',
    en: 'Return Dispute',
  },
  account_verification: {
    bn: 'অ্যাকাউন্ট বা ইমেইল ভেরিফিকেশন',
    en: 'Account Verification',
  },
  other: { bn: 'অন্যান্য (Other)', en: 'Other' },
};

function formatDateTimeShort(iso: string): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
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

export const ResellerDashboardView: React.FC<ResellerDashboardViewProps> = ({
  authSession,
  userProfile,
  orders,
  ordersLoading,
  products,
  storeSettings,
  initialTab = 'overview',
  onVerificationRefreshed,
  onNavigate,
}) => {
  const isEn = userProfile?.preferredLanguage === 'en';
  const isAuthenticated =
    authSession.isAuthenticated &&
    !authSession.isTemporaryDemoState &&
    !!authSession.uid;

  const [activeTab, setActiveTab] = useState<ResellerDashboardTabId>(() => {
    try {
      const requested = sessionStorage.getItem('alfatiha_reseller_dashboard_tab');
      if (requested === 'deposit_balance' || requested === 'my_job_posts') {
        sessionStorage.removeItem('alfatiha_reseller_dashboard_tab');
        return requested;
      }
    } catch {
      // Ignore storage failures
    }
    return initialTab;
  });
  const [orderSearchQuery, setOrderSearchQuery] = useState('');

  // Lazy-loaded Reseller Job Posts & Worker Task Submissions (fetched only when Tab 11 is opened — single API call)
  const [myJobPosts, setMyJobPosts] = useState<MicroJobRecord[]>([]);
  const [myTaskClaims, setMyTaskClaims] = useState<MicroJobClaimRecord[]>([]);
  const [myJobSubTab, setMyJobSubTab] = useState<'posted_jobs' | 'submitted_tasks'>('posted_jobs');
  const [myJobPostsLoading, setMyJobPostsLoading] = useState(false);
  const [myJobPostsError, setMyJobPostsError] = useState<string | null>(null);
  const [myJobPostsLoadedOnce, setMyJobPostsLoadedOnce] = useState(false);

  const loadMyJobPosts = async (forceRefresh = false) => {
    if (!isAuthenticated) return;
    setMyJobPostsLoading(true);
    setMyJobPostsError(null);
    try {
      const res = await fetchMyMicroJobsAndClaims({ forceRefresh });
      if (!res.ok) {
        setMyJobPostsError(res.messageBn || 'আপনার জব পোস্ট ও টাস্ক তালিকা লোড করা যায়নি।');
        return;
      }
      setMyJobPosts(res.jobs);
      setMyTaskClaims(res.claims);
      setMyJobPostsLoadedOnce(true);
    } finally {
      setMyJobPostsLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'my_job_posts' && isAuthenticated && !myJobPostsLoadedOnce) {
      void loadMyJobPosts(false);
    }
  }, [activeTab, isAuthenticated, myJobPostsLoadedOnce]);

  useEffect(() => {
    try {
      const requested = sessionStorage.getItem('alfatiha_reseller_dashboard_tab');
      if (requested === 'deposit_balance' || requested === 'my_job_posts') {
        sessionStorage.removeItem('alfatiha_reseller_dashboard_tab');
        setActiveTab(requested);
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  const handleOpenOrderInOrderList = (order: OrderRecord) => {
    try {
      sessionStorage.setItem('alfatiha_open_order_id', order.orderId);
    } catch {
      // Ignore storage error
    }
    onNavigate('/order-history');
  };

  // Live Firestore Wallet, Transactions, Withdrawals & Support Tickets State
  const [walletRecord, setWalletRecord] = useState<ResellerWalletRecord | null>(
    null
  );
  const [walletLoading, setWalletLoading] = useState<boolean>(true);
  const [walletError, setWalletError] = useState<string | null>(null);

  const [transactions, setTransactions] = useState<WalletTransactionRecord[]>(
    []
  );
  const [transactionsLoading, setTransactionsLoading] = useState<boolean>(true);

  const [withdrawals, setWithdrawals] = useState<WithdrawalRequestRecord[]>([]);
  const [withdrawalsLoading, setWithdrawalsLoading] = useState<boolean>(true);

  const [supportTickets, setSupportTickets] = useState<SupportTicketRecord[]>(
    []
  );
  const [supportTicketsLoading, setSupportTicketsLoading] =
    useState<boolean>(true);
  const [aiSubscription, setAiSubscription] =
    useState<AiAgentUserSubscriptionRecord | null>(null);

  // Withdrawal Form State
  const [withdrawAmountInput, setWithdrawAmountInput] = useState('');
  const [withdrawMethod, setWithdrawMethod] =
    useState<WithdrawalPaymentMethod>('bkash');
  const [withdrawMobile, setWithdrawMobile] = useState('');
  const [withdrawNote, setWithdrawNote] = useState('');
  const [isConfirmingWithdrawal, setIsConfirmingWithdrawal] = useState(false);
  const [isSubmittingWithdrawal, setIsSubmittingWithdrawal] = useState(false);
  const [withdrawalFeedback, setWithdrawalFeedback] = useState<{
    type: 'success' | 'error';
    title: string;
    message: string;
  } | null>(null);

  // Deposit / Balance Add Form State
  const [walletDeposits, setWalletDeposits] = useState<WalletDepositRequestRecord[]>([]);
  const [depositPaymentMethods, setDepositPaymentMethods] = useState<
    DepositPaymentMethodConfig[]
  >(DEFAULT_DEPOSIT_PAYMENT_METHODS);
  const [copiedDepositNumber, setCopiedDepositNumber] = useState(false);
  const [depositAmountInput, setDepositAmountInput] = useState('');
  const [depositMethod, setDepositMethod] =
    useState<WithdrawalPaymentMethod>('bkash');
  const [depositSenderMobile, setDepositSenderMobile] = useState('');
  const [depositTransactionRef, setDepositTransactionRef] = useState('');
  const [depositNote, setDepositNote] = useState('');
  const [isSubmittingDeposit, setIsSubmittingDeposit] = useState(false);
  const [depositFeedback, setDepositFeedback] = useState<{
    type: 'success' | 'error';
    title: string;
    message: string;
  } | null>(null);
  const [ziniPublicConfig, setZiniPublicConfig] = useState<ZiniPayPublicConfig | null>(null);
  const [ziniPreferredMethod, setZiniPreferredMethod] = useState<ZiniPaySupportedMethod>('bkash');
  const [isLaunchingZiniDeposit, setIsLaunchingZiniDeposit] = useState(false);

  const activeDepositMethods = useMemo(
    () =>
      depositPaymentMethods.filter(
        (m) =>
          m.enabled &&
          (m.receivingNumber.trim().length > 0 || Boolean(m.bankAccountNumber?.trim()))
      ),
    [depositPaymentMethods]
  );

  const selectedDepositConfig = useMemo(
    () =>
      activeDepositMethods.find((m) => m.method === depositMethod) ||
      activeDepositMethods[0] ||
      null,
    [activeDepositMethods, depositMethod]
  );

  useEffect(() => {
    const unsubDepositSettings = subscribeToDepositPaymentSettings(
      (methods) => {
        setDepositPaymentMethods(methods);
      }
    );
    fetchZiniPayPublicConfig()
      .then((cfg) => {
        setZiniPublicConfig(cfg);
        if (cfg.enabledMethods?.length > 0) {
          setZiniPreferredMethod(cfg.enabledMethods[0]);
        }
      })
      .catch(() => {});
    return () => unsubDepositSettings();
  }, []);

  useEffect(() => {
    if (
      activeDepositMethods.length > 0 &&
      !activeDepositMethods.some((m) => m.method === depositMethod)
    ) {
      setDepositMethod(activeDepositMethods[0].method);
    }
  }, [activeDepositMethods, depositMethod]);

  const handleCopyDepositNumber = async (numberToCopy: string) => {
    if (!numberToCopy) return;
    try {
      await navigator.clipboard.writeText(numberToCopy);
      setCopiedDepositNumber(true);
      setTimeout(() => setCopiedDepositNumber(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  // Support Ticket Form State
  const [supportSubject, setSupportSubject] = useState('');
  const [supportCategory, setSupportCategory] =
    useState<SupportTicketCategory>('order_issue');
  const [supportOrderId, setSupportOrderId] = useState('');
  const [supportDescription, setSupportDescription] = useState('');
  const [isSubmittingSupport, setIsSubmittingSupport] = useState(false);
  const [supportFeedback, setSupportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Pre-fill withdrawal & deposit mobile from user profile if empty
  useEffect(() => {
    if (userProfile?.mobileNumber && !withdrawMobile) {
      setWithdrawMobile(userProfile.mobileNumber);
    }
    if (userProfile?.mobileNumber && !depositSenderMobile) {
      setDepositSenderMobile(userProfile.mobileNumber);
    }
  }, [userProfile?.mobileNumber]);

  // Subscribe to Reseller Wallet, Ledger Transactions, Withdrawal Requests, Deposits, and Support Tickets
  useEffect(() => {
    if (!authSession.isAuthReady || !isAuthenticated || !authSession.uid) {
      setWalletRecord(null);
      setTransactions([]);
      setWithdrawals([]);
      setWalletDeposits([]);
      setSupportTickets([]);
      setWalletLoading(false);
      setTransactionsLoading(false);
      setWithdrawalsLoading(false);
      setSupportTicketsLoading(false);
      return;
    }

    const uid = authSession.uid;
    setWalletLoading(true);
    setTransactionsLoading(true);
    setWithdrawalsLoading(true);
    setSupportTicketsLoading(true);
    setWalletError(null);

    const unsubWallet = subscribeToResellerWallet(
      uid,
      (w) => {
        setWalletRecord(w);
        setWalletLoading(false);
      },
      (err) => {
        setWalletError(err.message);
        setWalletLoading(false);
      }
    );

    const unsubTxns = subscribeToWalletTransactions(
      uid,
      (txns) => {
        setTransactions(txns);
        setTransactionsLoading(false);
      },
      () => {
        setTransactionsLoading(false);
      }
    );

    const unsubWithdrawals = subscribeToWithdrawalRequests(
      uid,
      (reqs) => {
        setWithdrawals(reqs);
        setWithdrawalsLoading(false);
      },
      () => {
        setWithdrawalsLoading(false);
      }
    );

    const unsubTickets = subscribeToSupportTickets(
      uid,
      (tks) => {
        setSupportTickets(tks);
        setSupportTicketsLoading(false);
      },
      () => {
        setSupportTicketsLoading(false);
      }
    );

    const unsubAiSub = subscribeToUserAiAgentSubscription(
      uid,
      (sub) => {
        setAiSubscription(sub);
      },
      () => {
        setAiSubscription(null);
      }
    );

    const unsubDeposits = subscribeToUserWalletDeposits(
      uid,
      (deps) => {
        setWalletDeposits(deps);
      },
      () => {
        setWalletDeposits([]);
      }
    );

    return () => {
      unsubWallet();
      unsubTxns();
      unsubWithdrawals();
      unsubTickets();
      unsubAiSub();
      unsubDeposits();
    };
  }, [authSession.isAuthReady, isAuthenticated, authSession.uid]);

  const productThumbnailMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      map.set(p.id, p.mainImage || p.imageUrl);
    }
    return map;
  }, [products]);

  const summary = useMemo(
    () =>
      computeResellerDashboardSummary({
        orders,
        wallet: walletRecord,
        transactions,
        withdrawals,
        storeSettings,
      }),
    [orders, walletRecord, transactions, withdrawals, storeSettings]
  );

  const auditItemMap = useMemo(() => {
    const map = new Map<string, OrderEarningsAuditItem>();
    for (const item of summary.orderEarningsAudit) {
      map.set(item.orderId, item);
    }
    return map;
  }, [summary.orderEarningsAudit]);

  const isDataLoading =
    !authSession.isAuthReady ||
    ordersLoading ||
    walletLoading ||
    transactionsLoading ||
    withdrawalsLoading;

  // Unauthenticated Gate
  if (authSession.isAuthReady && !isAuthenticated) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-100 text-orange-700 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            রিসেলার ড্যাশবোর্ড দেখতে লগইন করুন
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto leading-relaxed">
            আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মে প্রতিটি নিবন্ধিত ব্যবহারকারী স্বয়ংক্রিয়ভাবে একজন সক্রিয় রিসেলার। কোনো মাসিক ফি বা আলাদা অনুমোদনের প্রয়োজন নেই। আপনার নিজস্ব অর্ডার, আয়, ওয়ালেট ব্যালেন্স এবং উত্তোলনের হিসাব দেখতে লগইন করুন।
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs sm:text-sm font-semibold transition-colors"
            >
              লগইন করুন
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/register')}
              className="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs sm:text-sm font-semibold transition-colors"
            >
              নতুন ফ্রি রিসেলার অ্যাকাউন্ট খুলুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  const displayName =
    userProfile?.name ||
    authSession.displayName ||
    authSession.email?.split('@')[0] ||
    'রিসেলার সদস্য';

  const tabs: {
    id: ResellerDashboardTabId;
    labelBn: string;
    labelEn: string;
    count?: number;
  }[] = [
    { id: 'overview', labelBn: '১. সারসংক্ষেপ', labelEn: '1. Overview' },
    {
      id: 'new_orders',
      labelBn: '২. নতুন অর্ডার',
      labelEn: '2. New Orders',
      count: summary.newPendingOrdersCount,
    },
    {
      id: 'processing_orders',
      labelBn: '৩. প্রসেসিং অর্ডার',
      labelEn: '3. Processing',
      count: summary.processingOrdersCount,
    },
    {
      id: 'shipped_orders',
      labelBn: '৪. কুরিয়ার / শিপড',
      labelEn: '4. Shipped',
      count: summary.shippedOrdersCount,
    },
    {
      id: 'completed_orders',
      labelBn: '৫. সম্পন্ন অর্ডার',
      labelEn: '5. Completed',
      count: summary.deliveredOrdersCount,
    },
    {
      id: 'cancelled_orders',
      labelBn: '৬. বাতিল অর্ডার',
      labelEn: '6. Cancelled',
      count: summary.cancelledOrdersCount,
    },
    {
      id: 'returned_orders',
      labelBn: '৭. রিটার্নড অর্ডার',
      labelEn: '7. Returned',
      count: summary.returnedOrdersCount,
    },
    {
      id: 'earnings_transactions',
      labelBn: '৮. আয় ও লেনদেন',
      labelEn: '8. Earnings & Ledger',
      count: transactions.length,
    },
    {
      id: 'withdraw_money',
      labelBn: '৯. টাকা উত্তোলন',
      labelEn: '9. Withdraw Money',
      count: withdrawals.length,
    },
    {
      id: 'deposit_balance',
      labelBn: '১০. ব্যালেন্স অ্যাড / ডিপোজিট',
      labelEn: '10. Deposit / Balance Add',
      count: walletDeposits.length,
    },
    {
      id: 'my_job_posts',
      labelBn: '১১. আমার জব পোস্ট ও টাস্ক',
      labelEn: '11. My Jobs & Tasks',
      count: myJobPosts.length + myTaskClaims.length,
    },
  ];

  const outstandingDebtAmountBdt = Math.max(
    walletRecord?.outstandingReturnChargesBdt ?? 0,
    summary.availableWalletBalanceBdt < 0
      ? Math.abs(summary.availableWalletBalanceBdt)
      : 0
  );

  const handleZiniPayDepositOrRepayment = async (
    purpose: 'wallet_deposit' | 'outstanding_repayment',
    overrideAmount?: number
  ) => {
    if (!authSession.uid) return;
    setDepositFeedback(null);
    const targetAmt = Math.round(
      Number(
        overrideAmount ??
          (purpose === 'outstanding_repayment'
            ? outstandingDebtAmountBdt
            : depositAmountInput)
      )
    );
    if (!Number.isFinite(targetAmt) || targetAmt < 10) {
      setDepositFeedback({
        type: 'error',
        title: 'অবৈধ ডিপোজিট পরিমাণ',
        message: 'Auto Payment (অনলাইন পেমেন্ট) দিয়ে ডিপোজিট বা বকেয়া পরিশোধের জন্য ন্যূনতম ৳১০ লিখুন।',
      });
      return;
    }

    setIsLaunchingZiniDeposit(true);
    try {
      const suffix = Math.random().toString(36).substring(2, 7).toUpperCase();
      const depositId = `DEP-${Date.now().toString().slice(-6)}-${suffix}`;
      const res = await initiateZiniPayCheckout({
        purpose,
        userId: authSession.uid,
        userName:
          userProfile?.name ||
          userProfile?.displayName ||
          authSession.displayName ||
          'Reseller',
        userEmail:
          userProfile?.email || authSession.email || 'reseller@alfatiha.shop',
        depositId,
        depositAmountBdt: targetAmt,
        outstandingBalanceBdt: targetAmt,
        preferredMethod: ziniPreferredMethod,
      });
      window.location.href = res.paymentUrl;
    } catch (err) {
      setDepositFeedback({
        type: 'error',
        title: 'অনলাইন পেমেন্ট ইনভয়েস ত্রুটি',
        message:
          err instanceof Error
            ? err.message
            : 'Auto Payment চেকআউট শুরু করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
      });
    } finally {
      setIsLaunchingZiniDeposit(false);
    }
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authSession.uid) return;
    setDepositFeedback(null);

    if (!selectedDepositConfig || !selectedDepositConfig.receivingNumber.trim()) {
      setDepositFeedback({
        type: 'error',
        title: 'ডিপোজিট সেবা সাময়িকভাবে বন্ধ রয়েছে',
        message: 'বর্তমানে কোনো সক্রিয় ডিপোজিট পেমেন্ট নম্বর নেই। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      });
      return;
    }

    const parsedAmt = Math.round(Number(depositAmountInput));
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setDepositFeedback({
        type: 'error',
        title: 'অবৈধ ডিপোজিট পরিমাণ',
        message: 'অনুগ্রহ করে ন্যূনতম ৳১ বা তার বেশি বৈধ ডিপোজিট পরিমাণ লিখুন।',
      });
      return;
    }

    if (!isValidBdMobileNumber(depositSenderMobile)) {
      setDepositFeedback({
        type: 'error',
        title: 'অবৈধ প্রেরক মোবাইল নম্বর',
        message: 'সঠিক ১১ সংখ্যার বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।',
      });
      return;
    }

    if (!depositTransactionRef.trim() || depositTransactionRef.trim().length < 4) {
      setDepositFeedback({
        type: 'error',
        title: 'ট্রানজেকশন আইডি (TrxID) প্রয়োজন',
        message: 'আপনার পেমেন্টের বৈধ bKash/Nagad Transaction ID (TrxID) প্রদান করুন।',
      });
      return;
    }

    setIsSubmittingDeposit(true);
    try {
      const created = await submitWalletDepositRequestAtomically({
        resellerName: displayName,
        resellerEmail: authSession.email || authSession.phoneOrEmail || '',
        amountBdt: parsedAmt,
        paymentMethod: selectedDepositConfig.method,
        receivingNumber: selectedDepositConfig.receivingNumber.trim(),
        accountType: selectedDepositConfig.accountType,
        senderMobile: normalizeBdMobileNumber(depositSenderMobile),
        transactionId: depositTransactionRef.trim(),
        note: depositNote.trim(),
      });
      setDepositAmountInput('');
      setDepositTransactionRef('');
      setDepositNote('');
      setDepositFeedback({
        type: 'success',
        title: 'ডিপোজিট রিকোয়েস্ট জমা হয়েছে!',
        message: `আপনার ${formatBdtPrice(created.amountBdt)} ডিপোজিট অনুরোধ (${created.depositId}) ভেরিফিকেশনের জন্য জমা হয়েছে। যাচাই সম্পন্ন হলেই আপনার ওয়ালেটে ব্যালেন্স যুক্ত হবে এবং বকেয়া রিটার্ন চার্জ থাকলে তা স্বয়ংক্রিয়ভাবে সমন্বয় হবে।`,
      });
    } catch (err) {
      setDepositFeedback({
        type: 'error',
        title: 'ডিপোজিট সাবমিট ব্যর্থ হয়েছে',
        message: err instanceof Error ? err.message : 'ডিপোজিট অনুরোধ জমা দেওয়া যায়নি।',
      });
    } finally {
      setIsSubmittingDeposit(false);
    }
  };

  // Filter orders for order tabs
  const getFilteredOrdersForTab = (
    tab: ResellerDashboardTabId
  ): OrderRecord[] => {
    let baseList = orders;
    if (tab === 'new_orders') {
      baseList = orders.filter((o) => o.status === 'pending');
    } else if (tab === 'processing_orders') {
      baseList = orders.filter(
        (o) => o.status === 'confirmed' || o.status === 'processing'
      );
    } else if (tab === 'shipped_orders') {
      baseList = orders.filter((o) => o.status === 'shipped');
    } else if (tab === 'completed_orders') {
      baseList = orders.filter((o) => o.status === 'delivered');
    } else if (tab === 'cancelled_orders') {
      baseList = orders.filter((o) => o.status === 'cancelled');
    } else if (tab === 'returned_orders') {
      baseList = orders.filter((o) => o.status === 'returned');
    }

    const q = orderSearchQuery.trim().toLowerCase();
    if (!q) return baseList;
    return baseList.filter(
      (o) =>
        o.orderId.toLowerCase().includes(q) ||
        o.productNameSnapshot.toLowerCase().includes(q) ||
        o.customerFullName.toLowerCase().includes(q) ||
        o.customerMobile.toLowerCase().includes(q) ||
        o.district.toLowerCase().includes(q)
    );
  };

  // Main Wallet Withdrawal Tiered Calculations (Min ৳50, Max Unlimited, <=৳5,000 => 2%, >৳5,000 => 0%)
  const withdrawalBreakdown = calculateWithdrawalFeeBreakdown(withdrawAmountInput, {
    availableBalanceBdt: summary.availableWalletBalanceBdt,
  });
  const parsedWithdrawAmount = withdrawalBreakdown.requestedAmountBdt;
  const configuredMinWithdrawal = WITHDRAWAL_MIN_AMOUNT_BDT;
  const configuredWithdrawalFee = withdrawalBreakdown.feeBdt;
  const netWithdrawalAmountBdt = withdrawalBreakdown.netAmountBdt;

  const handlePrepareWithdrawalConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawalFeedback(null);

    if (!authSession.emailVerified) {
      setWithdrawalFeedback({
        type: 'error',
        title: 'ইমেইল ভেরিফিকেশন আবশ্যক',
        message:
          'টাকা উত্তোলনের অনুরোধ পাঠানোর পূর্বে আপনার ইমেইল ভেরিফাই করুন।',
      });
      return;
    }

    if (!withdrawalBreakdown.ok) {
      setWithdrawalFeedback({
        type: 'error',
        title: 'উত্তোলনের পরিমাণ যাচাই করুন',
        message:
          withdrawalBreakdown.errorMessageBn ||
          `সর্বনিম্ন উত্তোলনযোগ্য পরিমাণ হলো ${formatBdtPrice(WITHDRAWAL_MIN_AMOUNT_BDT)}।`,
      });
      return;
    }

    const normalizedMob = normalizeBdMobileNumber(withdrawMobile);
    if (!isValidBdMobileNumber(normalizedMob)) {
      setWithdrawalFeedback({
        type: 'error',
        title: 'অবৈধ মোবাইল নম্বর',
        message:
          'সঠিক ১১ সংখ্যার বাংলাদেশি bKash বা Nagad মোবাইল নম্বর দিন (যেমন: 01712345678)।',
      });
      return;
    }

    setIsConfirmingWithdrawal(true);
  };

  const handleConfirmWithdrawalSubmission = async () => {
    if (isSubmittingWithdrawal) return;
    setIsSubmittingWithdrawal(true);
    setWithdrawalFeedback(null);
    try {
      const created = await submitWithdrawalRequestAtomically({
        amountBdt: parsedWithdrawAmount,
        paymentMethod: withdrawMethod,
        recipientMobile: withdrawMobile,
        note: withdrawNote,
        storeSettings,
        resellerName: displayName,
        resellerEmail: userProfile?.email || authSession.email || '',
      });
      setIsConfirmingWithdrawal(false);
      setWithdrawAmountInput('');
      setWithdrawNote('');
      setWithdrawalFeedback({
        type: 'success',
        title: `উত্তোলনের অনুরোধ সংরক্ষিত হয়েছে (${created.requestId})`,
        message: `আপনার ${
          created.paymentMethod === 'bkash' ? 'bKash' : 'Nagad'
        } (${created.maskedRecipientMobile}) নম্বরে ${formatBdtPrice(
          created.netAmountBdt
        )} উত্তোলনের অনুরোধ সফলভাবে পেন্ডিং (Pending) তালিকায় যুক্ত হয়েছে এবং তহবিল সংরক্ষিত (Reserved) করা হয়েছে। পেমেন্ট যাচাই সম্পন্ন হলে স্ট্যাটাস আপডেট হবে।`,
      });
    } catch (err) {
      setIsConfirmingWithdrawal(false);
      setWithdrawalFeedback({
        type: 'error',
        title: 'উত্তোলনের অনুরোধ ব্যর্থ হয়েছে',
        message:
          err instanceof Error
            ? err.message
            : 'উত্তোলনের অনুরোধ জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।',
      });
    } finally {
      setIsSubmittingWithdrawal(false);
    }
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingSupport) return;
    setSupportFeedback(null);

    if (!authSession.emailVerified) {
      setSupportFeedback({
        type: 'error',
        message:
          'সাপোর্ট রিকোয়েস্ট জমা দেওয়ার পূর্বে অনুগ্রহ করে আপনার ইমেইল ভেরিফাই করুন।',
      });
      return;
    }

    setIsSubmittingSupport(true);
    try {
      const created = await createSupportTicketRecord({
        subject: supportSubject,
        category: supportCategory,
        description: supportDescription,
        orderId: supportOrderId,
        resellerName: displayName,
        resellerEmail: userProfile?.email || authSession.email || '',
      });
      setSupportSubject('');
      setSupportDescription('');
      setSupportOrderId('');
      setSupportFeedback({
        type: 'success',
        message: `আপনার সাপোর্ট টিকিট (${created.ticketId}) সফলভাবে ডাটাবেসে সংরক্ষিত হয়েছে। স্ট্যাটাস: Open (পর্যালোচনার অপেক্ষায়)।`,
      });
    } catch (err) {
      setSupportFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'সাপোর্ট টিকিট জমা দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।',
      });
    } finally {
      setIsSubmittingSupport(false);
    }
  };

  const renderOrderListSection = (
    tabId: ResellerDashboardTabId,
    sectionTitleBn: string,
    sectionTitleEn: string,
    sectionSubtitleBn: string,
    sectionSubtitleEn: string
  ) => {
    const filteredOrders = getFilteredOrdersForTab(tabId);

    return (
      <div className="space-y-4">
        {/* Section Header + Search */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
              {isEn ? sectionTitleEn : sectionTitleBn}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isEn ? sectionSubtitleEn : sectionSubtitleBn}
            </p>
          </div>

          <div className="relative w-full md:w-72 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={orderSearchQuery}
              onChange={(e) => setOrderSearchQuery(e.target.value)}
              placeholder={
                isEn
                  ? 'Search Order ID, product, mobile...'
                  : 'অর্ডার আইডি, পণ্য বা মোবাইল খুঁজুন...'
              }
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#064E3B]"
            />
          </div>
        </div>

        {(tabId === 'cancelled_orders' || tabId === 'returned_orders') && (
          <div className="p-3.5 rounded-xl bg-amber-50/90 border border-amber-200 text-xs text-slate-800 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
            <span>
              {isEn
                ? 'Important Policy: Cancelled and returned orders are never counted as completed sales or payable reseller earnings.'
                : 'গুরুত্বপূর্ণ নীতিমালা: বাতিলকৃত (Cancelled) এবং রিটার্নকৃত (Returned) অর্ডার কখনোই সফল বিক্রয় বা প্রদেয় রিসেলার আয় হিসেবে গণ্য হয় না।'}
            </span>
          </div>
        )}

        {/* Loading / Empty / Populated Order Cards & Table */}
        {isDataLoading ? (
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-16 rounded-lg bg-slate-100 animate-pulse"
              />
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
            <Package className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="font-bold text-slate-900 text-sm">
              {isEn
                ? 'No orders found in this status'
                : 'এই তালিকায় বর্তমানে কোনো অর্ডার নেই'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {isEn
                ? 'Browse the product catalog to place dropshipping or reseller orders with your custom selling price.'
                : 'প্রোডাক্ট ক্যাটালগ থেকে আপনার নির্ধারিত রিসেলার বিক্রয়মূল্যে নতুন অর্ডার প্লেস করলে তা এখানে সাথে সাথে প্রদর্শিত হবে।'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/products')}
              className="px-4 py-2 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold transition-colors"
            >
              {isEn ? 'Browse Products' : 'প্রোডাক্ট ক্যাটালগ দেখুন'}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Desktop High-Density Table */}
            <div className="hidden lg:block bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                      <th className="py-3 px-4">
                        {isEn ? 'Order ID & Date' : 'অর্ডার আইডি ও তারিখ'}
                      </th>
                      <th className="py-3 px-4">
                        {isEn ? 'Product & Qty' : 'পণ্য ও পরিমাণ'}
                      </th>
                      <th className="py-3 px-4 text-right">
                        {isEn ? 'Selling / Unit' : 'বিক্রয়মূল্য (একক)'}
                      </th>
                      <th className="py-3 px-4 text-right">
                        {isEn ? 'Price / Unit' : 'মূল্য (একক)'}
                      </th>
                      <th className="py-3 px-4 text-right">
                        {isEn ? 'Delivery Fee' : 'ডেলিভারি চার্জ'}
                      </th>
                      <th className="py-3 px-4 text-right">
                        {isEn ? 'Customer Total' : 'গ্রাহক প্রদেয় মোট'}
                      </th>
                      <th className="py-3 px-4">
                        {isEn ? 'Status & Updated' : 'স্ট্যাটাস ও সর্বশেষ আপডেট'}
                      </th>
                      <th className="py-3 px-4 text-right">
                        {isEn ? 'Action' : 'বিস্তারিত'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOrders.map((order) => {
                      const statusMeta = ORDER_STATUS_LABELS[order.status];
                      const thumb =
                        productThumbnailMap.get(order.productId) || '';
                      return (
                        <tr
                          key={order.orderId}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-3 px-4 align-top">
                            <div className="font-mono tabular-nums font-bold text-slate-900">
                              {order.orderId}
                            </div>
                            <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                              {formatDateTimeShort(order.createdAt)}
                            </div>
                          </td>
                          <td className="py-3 px-4 align-top">
                            <div className="flex items-center gap-2.5">
                              <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-slate-200 bg-slate-50">
                                <SmartImage
                                  src={
                                    order.cartItems?.[0]?.colorImage ||
                                    order.cartItems?.[0]?.productImageUrl ||
                                    order.cartItems?.[0]?.mainImage ||
                                    order.mainImageSnapshot ||
                                    thumb
                                  }
                                  alt={order.productNameSnapshot}
                                  fallbackLabel={order.productNameSnapshot}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 truncate max-w-[210px]">
                                  {order.productNameSnapshot}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  {order.cartItems && order.cartItems.length > 1
                                    ? order.cartItems
                                        .map((ci) => `${ci.selectedColor}: ${ci.quantity} পিস`)
                                        .join(' • ')
                                    : `${isEn ? 'Qty' : 'পরিমাণ'}: ${order.quantity} · ${order.selectedColor} · ${order.selectedSize}`}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono-price tabular-nums font-semibold text-[#064E3B]">
                            {formatBdtPrice(order.sellingPricePerUnitBdt)}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono-price tabular-nums text-slate-700">
                            {formatBdtPrice(order.basePricePerUnitBdt)}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono-price tabular-nums text-slate-600">
                            {formatBdtPrice(order.deliveryChargeBdt)}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono-price tabular-nums font-bold text-slate-900">
                            {formatBdtPrice(order.customerPayableTotalBdt)}
                          </td>
                          <td className="py-3 px-4 align-top">
                            <div className="font-semibold text-slate-900">
                              {isEn ? statusMeta.en : statusMeta.bn}
                            </div>
                            <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                              {formatDateTimeShort(order.updatedAt)}
                            </div>
                            {order.status === 'cancelled' &&
                              order.cancelReason && (
                                <div className="text-[11px] text-rose-700 mt-0.5 truncate max-w-[180px]">
                                  কারণ: {order.cancelReason}
                                </div>
                              )}
                            {order.status === 'returned' &&
                              order.returnReason && (
                                <div className="text-[11px] text-amber-800 mt-0.5 truncate max-w-[180px]">
                                  কারণ: {order.returnReason}
                                </div>
                              )}
                          </td>
                          <td className="py-3 px-4 align-top text-right">
                            <button
                              type="button"
                              onClick={() => handleOpenOrderInOrderList(order)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#064E3B]" />
                              <span>{isEn ? 'Details' : 'বিস্তারিত'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile & Tablet Order Cards */}
            <div className="lg:hidden space-y-3">
              {filteredOrders.map((order) => {
                const statusMeta = ORDER_STATUS_LABELS[order.status];
                const thumb = productThumbnailMap.get(order.productId) || '';
                return (
                  <div
                    key={order.orderId}
                    className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono tabular-nums font-bold text-slate-900 text-xs">
                          {order.orderId}
                        </span>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {formatDateTimeShort(order.createdAt)}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${statusMeta.toneClass}`}
                      >
                        {isEn ? statusMeta.en : statusMeta.bn}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-slate-200 bg-slate-50">
                        <SmartImage
                          src={
                            order.cartItems?.[0]?.colorImage ||
                            order.cartItems?.[0]?.productImageUrl ||
                            order.cartItems?.[0]?.mainImage ||
                            order.mainImageSnapshot ||
                            thumb
                          }
                          alt={order.productNameSnapshot}
                          fallbackLabel={order.productNameSnapshot}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
                          {order.productNameSnapshot}
                        </h4>
                        <p className="text-[11px] text-slate-600 font-mono tabular-nums">
                          {order.cartItems && order.cartItems.length > 1
                            ? order.cartItems
                                .map((ci) => `${ci.selectedColor}: ${ci.quantity} পিস`)
                                .join(' • ')
                            : `${isEn ? 'Qty' : 'পরিমাণ'}: ${order.quantity} · ${order.selectedColor}`}
                          {' · '}
                          {isEn ? 'Price' : 'মূল্য'}:{' '}
                          {formatBdtPrice(order.basePricePerUnitBdt)} ·{' '}
                          {isEn ? 'Sell' : 'বিক্রয়'}:{' '}
                          {formatBdtPrice(order.sellingPricePerUnitBdt)}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                      <div>
                        <span className="text-slate-500 block">
                          {isEn ? 'Delivery' : 'ডেলিভারি চার্জ'}
                        </span>
                        <span className="font-mono-price tabular-nums font-semibold text-slate-800">
                          {formatBdtPrice(order.deliveryChargeBdt)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">
                          {isEn ? 'Customer Total' : 'গ্রাহক মোট'}
                        </span>
                        <span className="font-mono-price tabular-nums font-bold text-[#064E3B]">
                          {formatBdtPrice(order.customerPayableTotalBdt)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">
                          {isEn ? 'Updated' : 'সর্বশেষ আপডেট'}
                        </span>
                        <span className="font-mono tabular-nums text-slate-700">
                          {formatDateTimeShort(order.updatedAt)}
                        </span>
                      </div>
                    </div>

                    {(order.cancelReason || order.returnReason) && (
                      <div className="text-[11px] text-rose-800 bg-rose-50 p-2 rounded border border-rose-200">
                        {order.cancelReason
                          ? `বাতিলের কারণ: ${order.cancelReason}`
                          : `রিটার্নের কারণ: ${order.returnReason}`}
                      </div>
                    )}

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenOrderInOrderList(order)}
                        className="px-3.5 py-2 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>
                          {isEn
                            ? 'View in Order List'
                            : 'অর্ডার লিস্টে বিস্তারিত দেখুন'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] pb-10">
      {/* Top Reseller Dashboard Header Strip */}
      <div className="bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-7">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300">
                <span>
                  {isEn
                    ? 'Al Fatiha Dropshipping Platform · Reseller Workspace'
                    : 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম · রিসেলার ওয়ার্কস্পেস'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  UID: {authSession.uid?.slice(0, 10)}…
                </span>
                {userProfile?.pageName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{userProfile.pageName}</span>
                  </>
                )}
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight">
                {isEn
                  ? `Welcome, ${displayName}`
                  : `স্বাগতম, ${displayName}`}
              </h1>
              <p className="text-xs sm:text-sm text-emerald-100/90 max-w-2xl leading-relaxed">
                {isEn
                  ? 'Every registered user is automatically an active reseller with zero membership fees. View your real-time order statuses, verified ledger earnings, and withdrawal history.'
                  : 'প্রতিটি নিবন্ধিত অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে সক্রিয় রিসেলার (কোনো মাসিক ফি বা পেইড মেম্বারশিপ নেই)। আপনার নিজস্ব অর্ডার, নিশ্চিতকৃত আয় এবং ওয়ালেট লেনদেন নিচে লাইভ দেখুন।'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('/products')}
                className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>
                  {isEn ? 'Place New Reseller Order' : 'নতুন রিসেলার অর্ডার করুন'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('withdraw_money')}
                className="px-4 py-2.5 rounded-xl border border-amber-300/60 bg-white/10 hover:bg-white/15 text-[#FFFBEB] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Wallet className="w-4 h-4 text-amber-300" />
                <span>{isEn ? 'Withdraw Money' : 'টাকা উত্তোলন'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('deposit_balance')}
                className="px-4 py-2.5 rounded-xl border border-emerald-300/70 bg-emerald-500/20 hover:bg-emerald-500/30 text-[#FFFBEB] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <PlusCircle className="w-4 h-4 text-emerald-300" />
                <span>{isEn ? 'Deposit / Balance Add' : 'ব্যালেন্স অ্যাড / ডিপোজিট'}</span>
              </button>
            </div>
          </div>

          {/* Primary Financial & Order Summary Strip */}
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {/* 1. Available Wallet Balance (Supports Negative Balance / Return Debt) */}
            <div
              className={`rounded-xl p-4 space-y-1 border ${
                summary.availableWalletBalanceBdt < 0
                  ? 'bg-rose-950/90 border-rose-500/80'
                  : 'bg-[#04281E]/90 border-emerald-700/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-emerald-200/90">
                  {isEn
                    ? 'Available Wallet Balance'
                    : 'বর্তমান ওয়ালেট ব্যালেন্স'}
                </div>
                {summary.availableWalletBalanceBdt < 0 && (
                  <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                    {isEn ? 'Negative / Return Debt' : 'নেগেটিভ ব্যালেন্স / বকেয়া'}
                  </span>
                )}
              </div>
              {isDataLoading ? (
                <div className="h-7 w-28 rounded bg-emerald-800/60 animate-pulse mt-1" />
              ) : (
                <div
                  className={`font-mono-price tabular-nums text-2xl font-bold ${
                    summary.availableWalletBalanceBdt < 0
                      ? 'text-rose-300'
                      : 'text-amber-300'
                  }`}
                >
                  {formatBdtPrice(summary.availableWalletBalanceBdt)}
                </div>
              )}
              <div className="text-[11px] text-emerald-200/85 space-y-1">
                {(walletRecord?.outstandingReturnChargesBdt ?? 0) > 0 ||
                summary.availableWalletBalanceBdt < 0 ? (
                  <div className="text-rose-200 font-medium">
                    বকেয়া রিটার্ন চার্জ দায়:{' '}
                    <strong className="font-mono-price">
                      {formatBdtPrice(
                        Math.max(
                          walletRecord?.outstandingReturnChargesBdt ?? 0,
                          summary.availableWalletBalanceBdt < 0
                            ? Math.abs(summary.availableWalletBalanceBdt)
                            : 0
                        )
                      )}
                    </strong>{' '}
                    (পরবর্তী লাভ বা ডিপোজিট থেকে সমন্বয়যোগ্য)
                  </div>
                ) : summary.reservedWithdrawalAmountBdt > 0 ? (
                  `${isEn ? 'Reserved for pending withdrawal' : 'উত্তোলন প্রক্রিয়াধীন সংরক্ষিত'}: ${formatBdtPrice(summary.reservedWithdrawalAmountBdt)}`
                ) : isEn ? (
                  'Derived from verified wallet ledger'
                ) : (
                  'অনুমোদিত ওয়ালেট লেজার থেকে প্রাপ্ত'
                )}
              </div>
            </div>

            {/* 2. Total Confirmed Earnings */}
            <div className="rounded-xl bg-[#04281E]/90 border border-emerald-700/80 p-4 space-y-1">
              <div className="text-xs text-emerald-200/90">
                {isEn
                  ? 'Total Confirmed Earnings'
                  : 'মোট নিশ্চিতকৃত রিসেলার আয়'}
              </div>
              {isDataLoading ? (
                <div className="h-7 w-28 rounded bg-emerald-800/60 animate-pulse mt-1" />
              ) : (
                <div className="font-mono-price tabular-nums text-2xl font-bold text-white">
                  {formatBdtPrice(summary.totalConfirmedEarningsBdt)}
                </div>
              )}
              <div className="text-[11px] text-emerald-200/75">
                {isEn
                  ? 'Settled after delivery & return window'
                  : 'ডেলিভারি ও সেটেলমেন্ট নীতিমালা শেষে ক্রেডিটকৃত'}
              </div>
            </div>

            {/* 3. Pending Settlement Amount */}
            <div className="rounded-xl bg-[#04281E]/90 border border-emerald-700/80 p-4 space-y-1">
              <div className="text-xs text-emerald-200/90">
                {isEn
                  ? 'Pending Settlement Amount'
                  : 'নিষ্পত্তির অপেক্ষায় থাকা আয় (Awaiting Settlement)'}
              </div>
              {isDataLoading ? (
                <div className="h-7 w-28 rounded bg-emerald-800/60 animate-pulse mt-1" />
              ) : (
                <div className="font-mono-price tabular-nums text-2xl font-bold text-orange-300">
                  {formatBdtPrice(summary.pendingSettlementAmountBdt)}
                </div>
              )}
              <div className="text-[11px] text-emerald-200/75">
                {isEn
                  ? 'Delivered orders awaiting settlement release'
                  : 'ডেলিভারড অর্ডারের মার্জিন (সেটেলমেন্টের অপেক্ষায়)'}
              </div>
            </div>

            {/* 4. In-Flight Pipeline Margin (Non-payable) */}
            <div className="rounded-xl bg-[#04281E]/90 border border-emerald-700/80 p-4 space-y-1">
              <div className="text-xs text-emerald-200/90">
                {isEn
                  ? 'In-Flight Order Pipeline Margin'
                  : 'চলমান অর্ডারের সম্ভাব্য মার্জিন (অপ্রদেয়)'}
              </div>
              {isDataLoading ? (
                <div className="h-7 w-28 rounded bg-emerald-800/60 animate-pulse mt-1" />
              ) : (
                <div className="font-mono-price tabular-nums text-2xl font-bold text-emerald-200">
                  {formatBdtPrice(summary.inFlightPipelineMarginBdt)}
                </div>
              )}
              <div className="text-[11px] text-emerald-200/75">
                {isEn
                  ? 'Pending, processing & courier orders'
                  : 'পেন্ডিং, প্রসেসিং ও কুরিয়ারে থাকা অর্ডারের প্রাক্কলন'}
              </div>
            </div>
          </div>

          {/* 6 Order Status Count Cards */}
          <div className="mt-3.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="text-left p-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors"
            >
              <div className="text-[11px] text-emerald-100/85">
                {isEn ? 'Total Orders' : 'মোট অর্ডার'}
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-white mt-0.5">
                {isDataLoading ? '…' : summary.totalOrdersCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('processing_orders')}
              className="text-left p-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors"
            >
              <div className="text-[11px] text-emerald-100/85">
                {isEn ? 'Processing Orders' : 'প্রসেসিং অর্ডার'}
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-sky-200 mt-0.5">
                {isDataLoading ? '…' : summary.processingOrdersCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('shipped_orders')}
              className="text-left p-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors"
            >
              <div className="text-[11px] text-emerald-100/85">
                {isEn ? 'Courier / Shipped' : 'কুরিয়ার / শিপড'}
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-purple-200 mt-0.5">
                {isDataLoading ? '…' : summary.shippedOrdersCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('completed_orders')}
              className="text-left p-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors"
            >
              <div className="text-[11px] text-emerald-100/85">
                {isEn ? 'Delivered Orders' : 'সফলভাবে ডেলিভারড'}
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-emerald-300 mt-0.5">
                {isDataLoading ? '…' : summary.deliveredOrdersCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('cancelled_orders')}
              className="text-left p-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors"
            >
              <div className="text-[11px] text-emerald-100/85">
                {isEn ? 'Cancelled Orders' : 'বাতিল অর্ডার'}
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-rose-200 mt-0.5">
                {isDataLoading ? '…' : summary.cancelledOrdersCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('returned_orders')}
              className="text-left p-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors"
            >
              <div className="text-[11px] text-emerald-100/85">
                {isEn ? 'Returned Orders' : 'রিটার্নড অর্ডার'}
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-amber-200 mt-0.5">
                {isDataLoading ? '…' : summary.returnedOrdersCount}
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* Email Verification Notice if unverified */}
        {!authSession.emailVerified && (
          <EmailVerificationBanner
            email={authSession.email || authSession.phoneOrEmail}
            emailVerified={authSession.emailVerified}
            onVerificationRefreshed={onVerificationRefreshed}
          />
        )}

        {walletError && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>
              ওয়ালেট ডাটা লোড করতে সমস্যা হয়েছে: {walletError}
            </span>
          </div>
        )}

        {/* 10-Section Interactive Tab Navigation Bar */}
        <div
          role="tablist"
          aria-label="Reseller Dashboard Sections"
          className="bg-white rounded-xl border border-slate-200 p-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{isEn ? tab.labelEn : tab.labelBn}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      isActive ? 'text-amber-300' : 'text-slate-400'
                    }`}
                  >
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {/* Active AI Agent Subscription & Credits Card */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#064E3B] uppercase tracking-wider">
                    <Bot className="w-4 h-4 text-orange-600" />
                    <span>
                      {isEn
                        ? 'AI Agent Subscription & Quotas'
                        : 'এআই এজেন্ট সাবস্ক্রিপশন ও কোটা'}
                    </span>
                  </span>
                  {aiSubscription ? (
                    <span
                      className={`px-2.5 py-0.5 rounded text-[11px] font-bold uppercase ${
                        aiSubscription.status === 'active'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-rose-50 text-rose-800 border border-rose-200'
                      }`}
                    >
                      {aiSubscription.status === 'active'
                        ? `CURRENT PLAN: ${aiSubscription.planName}`
                        : `EXPIRED: ${aiSubscription.planName}`}
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-semibold">
                      {isEn ? 'No Active Plan' : 'কোনো সক্রিয় প্ল্যান নেই'}
                    </span>
                  )}
                </div>

                {aiSubscription ? (
                  <p className="text-xs text-slate-600 font-mono tabular-nums">
                    {isEn ? 'Started:' : 'শুরু:'}{' '}
                    {formatDateTimeShort(aiSubscription.startedAt)} ·{' '}
                    {isEn ? 'Expires:' : 'মেয়াদ শেষ:'}{' '}
                    {formatDateTimeShort(aiSubscription.expiresAt)} ·{' '}
                    {isEn ? 'Support:' : 'সাপোর্ট:'}{' '}
                    {aiSubscription.supportFeatures.join(', ')}
                  </p>
                ) : (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {isEn
                      ? 'Upgrade to Lite, Starter, Professional, or Enterprise AI Agent plans to unlock monthly AI credits and automated product upload limits.'
                      : 'মাসিক AI ক্রেডিট, প্রোডাক্ট আপলোড লিমিট এবং প্রায়োরিটি সাপোর্ট পেতে Lite, Starter, Professional বা Enterprise প্ল্যানে আপগ্রেড করুন।'}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {aiSubscription && (
                  <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums">
                    <div className="px-3 py-2 rounded-lg bg-[#FFFBEB] border border-amber-200">
                      <span className="text-[11px] text-slate-500 block">
                        {isEn ? 'Credits' : 'এআই ক্রেডিট'}
                      </span>
                      <span className="font-bold text-[#064E3B]">
                        {aiSubscription.availableCredits.toLocaleString()} /{' '}
                        {aiSubscription.totalAllocatedCredits.toLocaleString()}
                      </span>
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-[11px] text-slate-500 block">
                        {isEn ? 'Product Uploads' : 'প্রোডাক্ট আপলোড'}
                      </span>
                      <span className="font-bold text-slate-900">
                        {aiSubscription.usedProductUploads} /{' '}
                        {aiSubscription.productUploadLimit}
                      </span>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onNavigate('/ai-agents')}
                  className="px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>
                    {aiSubscription?.status === 'active'
                      ? isEn
                        ? 'Manage / Upgrade Plan'
                        : 'প্ল্যান পরিবর্তন / আপগ্রেড'
                      : isEn
                        ? 'View AI Agent Plans'
                        : 'AI Agent প্ল্যান দেখুন'}
                  </span>
                </button>
              </div>
            </div>

            {/* COD Qualification Progress Card (3 Delivered Orders Policy - Delivery Never Free) */}
            {(() => {
              const qualifyingDeliveredCount = orders.filter((o) => o.status === 'delivered').length;
              const isEligible = qualifyingDeliveredCount >= 3;
              const remainingNeeded = Math.max(0, 3 - qualifyingDeliveredCount);
              const progressPercent = Math.min(100, Math.round((qualifyingDeliveredCount / 3) * 100));

              return (
                <div
                  className={`rounded-2xl border p-4 sm:p-5 transition-all ${
                    isEligible
                      ? 'bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-emerald-300 shadow-xs'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1.5 grow">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                          <Truck className="w-4 h-4" />
                        </span>
                        <div>
                          <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                            {isEn
                              ? 'COD Eligibility & Delivery Charge Policy (3 Delivered Orders)'
                              : 'ক্যাশ অন ডেলিভারি (COD) যোগ্যতা ও ডেলিভারি চার্জ নীতিমালা'}
                            {isEligible ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 shadow-xs">
                                <Sparkles className="w-3 h-3 text-amber-300" />
                                {isEn ? 'COD Unlocked' : 'COD সুবিধা চালু'}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                                {isEn ? `${qualifyingDeliveredCount}/3 Completed` : `${qualifyingDeliveredCount}/৩টি সম্পন্ন`}
                              </span>
                            )}
                          </h3>
                        </div>
                      </div>

                      {isEligible ? (
                        <p className="text-xs text-emerald-900 leading-relaxed font-semibold">
                          ৩টি সফল ডেলিভারি সম্পন্ন হয়েছে! এখন থেকে আপনি ক্যাশ অন ডেলিভারি (COD) সুবিধায় অর্ডার করতে পারবেন। প্রযোজ্য ডেলিভারি চার্জের দায়িত্ব আপনার থাকবে।
                        </p>
                      ) : (
                        <div className="space-y-1.5 pt-1">
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {isEn
                              ? `Complete your first 3 qualifying delivered orders (${remainingNeeded} remaining) to unlock Cash on Delivery (COD) ordering. Applicable delivery charges (৳80 Inside Dhaka / ৳130 Outside Dhaka) always remain the reseller's responsibility.`
                              : `ক্যাশ অন ডেলিভারি (COD) সুবিধা চালু করতে বাকি: ${remainingNeeded}টি সফল ডেলিভারি। (লক্ষ্য করুন: ডেলিভারি চার্জ কখনো ফ্রি হয় না — ঢাকার ভেতরে ৳৮০ এবং ঢাকার বাইরে ৳১৩০ সর্বদা রিসেলারের দায়িত্বে থাকবে এবং অ্যাডমিন প্রাইসে অর্ডার করলে অগ্রিম ডেলিভারি চার্জ বাধ্যতামূলক)।`}
                          </p>
                          <div className="w-full max-w-md bg-slate-100 rounded-full h-2.5 overflow-hidden border border-slate-200">
                            <div
                              className="bg-orange-500 h-full rounded-full transition-all duration-500"
                              style={{ width: `${progressPercent}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="shrink-0 flex items-center gap-2">
                      <div className="text-center px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl">
                        <span className="text-[11px] text-slate-500 block">
                          {isEn ? 'Delivered' : 'সফল ডেলিভারি'}
                        </span>
                        <span className="text-base font-black text-slate-900">
                          {qualifyingDeliveredCount} / 3
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Settlement & Earnings Policy Transparency Banner */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#064E3B]" />
                  <span>
                    {isEn
                      ? 'Reseller Earnings & Ledger Settlement Policy'
                      : 'রিসেলার আয় গণনা ও ওয়ালেট সেটেলমেন্ট নীতিমালা'}
                  </span>
                </h2>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {storeSettings.settlementPolicyConfigured
                    ? `Return Window: ${storeSettings.returnEligibilityDays ?? 7} Days`
                    : isEn
                      ? 'Settlement Policy: Awaiting Admin Configuration'
                      : 'সেটেলমেন্ট পলিসি: অ্যাডমিন কনফিগারেশনের অপেক্ষায়'}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                প্রতিটি অর্ডারের <strong>গ্রস মার্জিন = (রিসেলার নির্ধারিত বিক্রয়মূল্য − রিসেলার বেস প্রাইস) × পরিমাণ</strong>। ডেলিভারি চার্জ কখনো রিসেলার প্রফিট হিসেবে গণ্য হয় না। পেন্ডিং, প্রসেসিং, কুরিয়ার, বাতিল (Cancelled) বা রিটার্নড (Returned) অর্ডার কখনোই প্রদেয় আয়ে যুক্ত হয় না। অর্ডার সফলভাবে ডেলিভারড হওয়ার পর এবং নির্ধারিত রিটার্ন/সেটেলমেন্ট নীতিমালা পূরণ সাপেক্ষে অনুমোদিত ব্যাকএন্ড/অ্যাডমিন লেজার ক্রেডিটের মাধ্যমে ওয়ালেট ব্যালেন্সে জমা হয়।
              </p>
            </div>

            {/* Two-Column Overview Grid: Recent Orders + Recent Wallet Activity */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              {/* Recent Orders Card */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                      {isEn ? 'Recent Reseller Orders' : 'সাম্প্রতিক রিসেলার অর্ডারসমূহ'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {isEn
                        ? `Total ${summary.totalOrdersCount} orders in your account`
                        : `আপনার অ্যাকাউন্টে মোট ${summary.totalOrdersCount}টি অর্ডার রয়েছে`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('new_orders')}
                    className="text-xs font-semibold text-[#064E3B] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span>{isEn ? 'All Orders' : 'সব অর্ডার'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isDataLoading ? (
                  <div className="space-y-2.5">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="h-14 rounded-lg bg-slate-100 animate-pulse"
                      />
                    ))}
                  </div>
                ) : orders.length === 0 ? (
                  <div className="py-6 text-center space-y-2">
                    <p className="text-xs text-slate-500">
                      আপনি এখনো কোনো রিসেলার অর্ডার সাবমিট করেননি।
                    </p>
                    <button
                      type="button"
                      onClick={() => onNavigate('/products')}
                      className="px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                    >
                      প্রথম অর্ডার প্লেস করুন
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {orders.slice(0, 5).map((order) => {
                      const statusMeta = ORDER_STATUS_LABELS[order.status];
                      const margin =
                        Math.max(
                          0,
                          order.sellingPricePerUnitBdt -
                            order.basePricePerUnitBdt
                        ) * order.quantity;
                      return (
                        <div
                          key={order.orderId}
                          className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-mono tabular-nums font-bold text-slate-900">
                                {order.orderId}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-600 truncate">
                                {order.productNameSnapshot}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                              {order.quantity}টি · মোট:{' '}
                              {formatBdtPrice(order.customerPayableTotalBdt)} ·
                              সম্ভাব্য মার্জিন: {formatBdtPrice(margin)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] font-semibold text-slate-700">
                              {isEn ? statusMeta.en : statusMeta.bn}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleOpenOrderInOrderList(order)}
                              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                              aria-label="Order details"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Recent Wallet & Withdrawal Activity Card */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                      {isEn
                        ? 'Recent Wallet Ledger & Withdrawals'
                        : 'সাম্প্রতিক ওয়ালেট লেনদেন ও উত্তোলন'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {isEn
                        ? 'Trusted ledger entries from Firestore'
                        : 'ফায়ারস্টোর লেজারে সংরক্ষিত প্রকৃত আর্থিক রেকর্ড'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('earnings_transactions')}
                    className="text-xs font-semibold text-[#064E3B] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <span>{isEn ? 'Full Ledger' : 'সম্পূর্ণ লেজার'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {isDataLoading ? (
                  <div className="space-y-2.5">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="h-14 rounded-lg bg-slate-100 animate-pulse"
                      />
                    ))}
                  </div>
                ) : transactions.length === 0 && withdrawals.length === 0 ? (
                  <div className="py-6 text-center space-y-2">
                    <Wallet className="w-7 h-7 text-slate-400 mx-auto" />
                    <p className="text-xs text-slate-600 font-medium">
                      এখনো কোনো ওয়ালেট লেনদেন বা উত্তোলনের রেকর্ড তৈরি হয়নি।
                    </p>
                    <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                      আপনার ডেলিভারিকৃত অর্ডার সেটেলমেন্ট (Settled) হলে তা এখানে ক্রেডিট লেনদেন হিসেবে যুক্ত হবে।
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {transactions.slice(0, 5).map((txn) => (
                      <div
                        key={txn.transactionId}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {txn.description}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                            {txn.transactionId} ·{' '}
                            {formatDateTimeShort(txn.createdAt)} · {txn.status}
                          </div>
                        </div>
                        <div
                          className={`font-mono-price tabular-nums text-xs font-bold shrink-0 ${
                            txn.direction === 'credit'
                              ? 'text-[#064E3B]'
                              : 'text-orange-700'
                          }`}
                        >
                          {txn.direction === 'credit' ? '+' : '−'}
                          {formatBdtPrice(txn.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: NEW ORDERS (Pending Company Review) */}
        {activeTab === 'new_orders' &&
          renderOrderListSection(
            'new_orders',
            'নতুন অর্ডারসমূহ (কোম্পানি রিভিউয়ের অপেক্ষায়)',
            'New Orders (Pending Company Review)',
            'আপনার সাবমিট করা যে সকল অর্ডার এখনো কোম্পানি কর্তৃক গ্রহণ বা কনফার্ম করার অপেক্ষায় রয়েছে।',
            'Orders submitted by you that are currently pending company review and confirmation.'
          )}

        {/* TAB 3: PROCESSING ORDERS */}
        {activeTab === 'processing_orders' &&
          renderOrderListSection(
            'processing_orders',
            'প্রসেসিং অর্ডারসমূহ (কোম্পানি কর্তৃক গৃহীত ও প্রস্তুতকৃত)',
            'Processing Orders (Accepted & Being Prepared)',
            'কোম্পানি কর্তৃক গৃহীত (Confirmed) এবং প্যাকিং/প্রস্তুতি চলাকালীন (Processing) অর্ডারসমূহ।',
            'Orders accepted by the company and currently being prepared for courier dispatch.'
          )}

        {/* TAB 4: COURIER / SHIPPED ORDERS */}
        {activeTab === 'shipped_orders' &&
          renderOrderListSection(
            'shipped_orders',
            'কুরিয়ার / শিপড অর্ডারসমূহ (ডেলিভারি কনফার্মেশনের অপেক্ষায়)',
            'Courier / Shipped Orders (Awaiting Delivery Confirmation)',
            'কুরিয়ারে হস্তান্তর করা হয়েছে এবং চূড়ান্ত ডেলিভারি নিশ্চিতকরণের অপেক্ষায় থাকা অর্ডারসমূহ।',
            'Orders handed over to the courier and awaiting final delivery confirmation.'
          )}

        {/* TAB 5: COMPLETED ORDERS (Delivered) */}
        {activeTab === 'completed_orders' &&
          renderOrderListSection(
            'completed_orders',
            'সম্পন্ন / ডেলিভারড অর্ডারসমূহ',
            'Completed Orders (Confirmed Delivery)',
            'চূড়ান্ত ডেলিভারি নিশ্চিতকৃত অর্ডারসমূহ।',
            'Orders whose delivery has been confirmed.'
          )}

        {/* TAB 6: CANCELLED ORDERS */}
        {activeTab === 'cancelled_orders' &&
          renderOrderListSection(
            'cancelled_orders',
            'বাতিলকৃত অর্ডারসমূহ (Cancelled Orders)',
            'Cancelled Orders',
            'বাতিলকৃত অর্ডারের তালিকা, বাতিলের কারণ ও স্ট্যাটাস ইতিহাস (এগুলো সম্পন্ন বিক্রয় হিসেবে গণ্য নয়)।',
            'Cancelled orders with available cancellation reason and status history.'
          )}

        {/* TAB 7: RETURNED ORDERS */}
        {activeTab === 'returned_orders' &&
          renderOrderListSection(
            'returned_orders',
            'রিটার্নড অর্ডারসমূহ (Returned Orders)',
            'Returned Orders',
            'ডেলিভারির পর রিটার্ন হওয়া অর্ডারের তালিকা, কারণ ও স্ট্যাটাস ইতিহাস (এগুলো সম্পন্ন বিক্রয় বা প্রদেয় আয় হিসেবে গণ্য নয়)।',
            'Returned orders with available return reason and status history.'
          )}

        {/* TAB 8: EARNINGS AND TRANSACTIONS */}
        {activeTab === 'earnings_transactions' && (
          <div className="space-y-5">
            {/* Earnings Summary Breakdown Strip */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                    {isEn
                      ? 'Reseller Earnings Audit & Wallet Ledger'
                      : 'রিসেলার আয় হিসাব ও ওয়ালেট লেজার লেনদেন'}
                  </h2>
                  <p className="text-xs text-slate-600">
                    প্রতিটি অর্ডারের স্ন্যাপশট মূল্য থেকে গণনাকৃত গ্রস মার্জিন এবং অনুমোদিত ওয়ালেট লেজার স্ট্যাটাস।
                  </p>
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-600">
                  মোট পরিশোধিত উত্তোলন:{' '}
                  <strong>{formatBdtPrice(summary.totalWithdrawnPaidBdt)}</strong>{' '}
                  · সমন্বয়:{' '}
                  <strong>{formatBdtPrice(summary.netAdjustmentsBdt)}</strong>
                </div>
              </div>

              {/* Comprehensive Reseller Financial Balance Breakdown Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono-price text-xs">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[11px] text-emerald-800 font-semibold block">উত্তোলনযোগ্য ব্যালেন্স</span>
                  <span className="text-base font-black text-emerald-950">
                    {formatBdtPrice(summary.availableWalletBalanceBdt)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-600 font-semibold block">পেন্ডিং প্রফিট</span>
                  <span className="text-base font-black text-orange-800">
                    {formatBdtPrice(summary.pendingSettlementAmountBdt)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-600 font-semibold block">নিশ্চিতকৃত প্রফিট</span>
                  <span className="text-base font-black text-[#064E3B]">
                    {formatBdtPrice(summary.totalConfirmedEarningsBdt)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
                  <span className="text-[11px] text-sky-800 font-semibold block">বাতিল ডেলিভারি ফেরত</span>
                  <span className="text-base font-black text-sky-950">
                    {formatBdtPrice(walletRecord?.totalDeliveryRefundsBdt ?? 0)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="text-[11px] text-amber-800 font-semibold block">কর্তনকৃত রিটার্ন চার্জ</span>
                  <span className="text-base font-black text-amber-950">
                    {formatBdtPrice(walletRecord?.totalReturnChargesBdt ?? 0)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                  <span className="text-[11px] text-rose-800 font-semibold block">বকেয়া রিটার্ন চার্জ</span>
                  <span className="text-base font-black text-rose-950">
                    {formatBdtPrice(walletRecord?.outstandingReturnChargesBdt ?? 0)}
                  </span>
                </div>
              </div>

              {!storeSettings.settlementPolicyConfigured && (
                <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-amber-300 text-xs text-slate-800 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                  <div>
                    <strong>
                      নিষ্পত্তি নীতিমালা বিজ্ঞপ্তি (Settlement Policy Notice):
                    </strong>{' '}
                    ডেলিভারিকৃত অর্ডারের রিটার্ন সময়সীমা ও স্বয়ংক্রিয় সেটেলমেন্ট পলিসি এখনো কনফিগার করা হয়নি। তাই ডেলিভারড অর্ডারের মার্জিন স্বয়ংক্রিয়ভাবে উত্তোলনযোগ্য ব্যালেন্সে যোগ না হয়ে{' '}
                    <strong>"নিষ্পত্তির অপেক্ষায় (Awaiting Settlement)"</strong>{' '}
                    হিসেবে প্রদর্শিত হচ্ছে। লেজার ক্রেডিট সম্পন্ন হলেই তা ওয়ালেটে যুক্ত হবে।
                  </div>
                </div>
              )}

              {/* Order-by-Order Earnings Audit Table */}
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                      <th className="py-3 px-4">অর্ডার ও পণ্য</th>
                      <th className="py-3 px-4 text-right">মূল্য</th>
                      <th className="py-3 px-4 text-right">বিক্রয়মূল্য</th>
                      <th className="py-3 px-4 text-right">পরিমাণ</th>
                      <th className="py-3 px-4 text-right">
                        ডেলিভারি ফি (অলাভজনক)
                      </th>
                      <th className="py-3 px-4 text-right">গ্রস মার্জিন</th>
                      <th className="py-3 px-4">অর্ডার ও সেটেলমেন্ট স্ট্যাটাস</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary.orderEarningsAudit.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-6 px-4 text-center text-slate-500"
                        >
                          এখনো কোনো অর্ডার রেকর্ড নেই।
                        </td>
                      </tr>
                    ) : (
                      summary.orderEarningsAudit.map((item) => (
                        <tr key={item.orderId} className="hover:bg-slate-50/80">
                          <td className="py-3 px-4 align-top">
                            <div className="font-mono tabular-nums font-bold text-slate-900">
                              {item.orderId}
                            </div>
                            <div className="text-slate-600 truncate max-w-[200px]">
                              {item.productNameSnapshot}
                            </div>
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono-price tabular-nums text-slate-700">
                            {formatBdtPrice(item.basePricePerUnitBdt)}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono-price tabular-nums text-[#064E3B] font-semibold">
                            {formatBdtPrice(item.sellingPricePerUnitBdt)}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono tabular-nums">
                            {item.quantity}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono-price tabular-nums text-slate-500">
                            {formatBdtPrice(item.deliveryChargeBdt)}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono-price tabular-nums font-bold text-slate-900">
                            {formatBdtPrice(item.grossMarginBdt)}
                          </td>
                          <td className="py-3 px-4 align-top">
                            <div className="font-semibold text-slate-900">
                              {ORDER_STATUS_LABELS[item.status].bn}
                            </div>
                            <div className="text-[11px] text-slate-600 mt-0.5 max-w-xs">
                              {item.settlementExplanationBn}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Immutable Wallet Ledger Transactions Table */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {isEn
                    ? 'Immutable Wallet Ledger Transactions (/walletTransactions)'
                    : 'ওয়ালেট লেজার লেনদেন তালিকা (/walletTransactions)'}
                </h3>
                <p className="text-xs text-slate-600">
                  প্রতিটি ক্রেডিট, উত্তোলন সংরক্ষণ, পরিশোধ এবং অনুমোদিত সমন্বয় ইউনিক ট্রানজেকশন আইডি ও আইডেমপোটেন্সি কী (Idempotency Key) দ্বারা সুরক্ষিত।
                </p>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                      <th className="py-3 px-4">ট্রানজেকশন আইডি ও সময়</th>
                      <th className="py-3 px-4">ধরন (Type)</th>
                      <th className="py-3 px-4">রেফারেন্স (Order / Request)</th>
                      <th className="py-3 px-4">বিবরণ</th>
                      <th className="py-3 px-4 text-right">পরিমাণ (BDT)</th>
                      <th className="py-3 px-4 text-right">পরবর্তী ব্যালেন্স</th>
                      <th className="py-3 px-4">স্ট্যাটাস</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transactions.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-8 px-4 text-center text-slate-500"
                        >
                          আপনার ওয়ালেট লেজারে এখনো কোনো লেনদেন রেকর্ড হয়নি (ব্যালেন্স: ৳০)।
                        </td>
                      </tr>
                    ) : (
                      transactions.map((txn) => (
                        <tr
                          key={txn.transactionId}
                          className="hover:bg-slate-50/80"
                        >
                          <td className="py-3 px-4 align-top">
                            <div className="font-mono tabular-nums font-bold text-slate-900">
                              {txn.transactionId}
                            </div>
                            <div className="font-mono tabular-nums text-[11px] text-slate-500">
                              {formatDateTimeShort(txn.createdAt)}
                            </div>
                          </td>
                          <td className="py-3 px-4 align-top font-medium text-slate-800">
                            <div>
                              {txn.type === 'order_earnings_credit'
                                ? 'অর্ডার আয় ক্রেডিট (Product Profit +)'
                                : txn.type === 'referral_commission_credit'
                                  ? `অ্যাফিলিয়েট কমিশন ক্রেডিট (Gen ${txn.referralGeneration ?? 1} +)`
                                  : txn.type === 'referral_commission_reversal'
                                    ? `অ্যাফিলিয়েট কমিশন রিভার্সাল (Gen ${txn.referralGeneration ?? 1} −)`
                                    : txn.type === 'mobile_recharge_payment_reserve'
                                      ? 'মোবাইল রিচার্জ পেমেন্ট হোল্ড (−)'
                                      : txn.type === 'mobile_recharge_payment_finalize'
                                        ? 'মোবাইল রিচার্জ পেমেন্ট চূড়ান্ত (হোল্ড সম্পন্ন)'
                                        : txn.type === 'mobile_recharge_refund'
                                          ? 'মোবাইল রিচার্জ ওয়ালেট রিফান্ড (+)'
                                          : txn.type === 'mobile_recharge_commission_credit'
                                            ? 'মোবাইল রিচার্জ কমিশন ক্রেডিট (+)'
                                            : txn.type === 'mobile_recharge_commission_reversal'
                                              ? 'মোবাইল রিচার্জ কমিশন রিভার্সাল (−)'
                                              : txn.type === 'withdrawal_request'
                                                ? 'উত্তোলন তহবিল সংরক্ষণ'
                                                : txn.type === 'withdrawal_completed'
                                                  ? 'উত্তোলন সম্পন্ন'
                                                  : txn.type === 'authorized_reversal'
                                                    ? 'অনুমোদিত রিভার্সাল'
                                                    : txn.type === 'delivery_charge_refund'
                                                      ? 'অর্ডার বাতিল ডেলিভারি রিফান্ড (+)'
                                                      : txn.type === 'return_charge'
                                                        ? 'রিটার্ন চার্জ কর্তন (−)'
                                                        : txn.type === 'order_delivery_payment'
                                                          ? 'ডেলিভারি ফি পরিশোধ (−)'
                                                          : txn.type === 'order_full_payment'
                                                            ? 'সম্পূর্ণ পেমেন্ট পরিশোধ (−)'
                                                            : txn.type === 'order_partial_payment'
                                                              ? 'আংশিক পেমেন্ট পরিশোধ (−)'
                                                              : txn.type === 'wallet_deposit'
                                                                ? 'ওয়ালেট ডিপোজিট / ব্যালেন্স অ্যাড (+)'
                                                                : txn.type === 'stg_order_payment'
                                                                  ? 'STG অর্ডার পেমেন্ট (−)'
                                                                  : txn.type === 'stg_order_refund'
                                                                    ? 'STG অর্ডার রিফান্ড (+)'
                                                                    : txn.type === 'micro_job_reward'
                                                                      ? 'মাইক্রো জব রিওয়ার্ড ক্রেডিট (+)'
                                                                      : txn.type === 'admin_manual_adjustment'
                                                                        ? 'ওয়ালেট সমন্বয়'
                                                                        : 'অনুমোদিত সমন্বয়'}
                            </div>
                            {(txn.type === 'referral_commission_credit' ||
                              txn.type === 'referral_commission_reversal') && (
                              <div className="mt-1 inline-flex items-center gap-1.5 flex-wrap">
                                <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#064E3B] font-mono text-[10px] font-bold">
                                  Generation {txn.referralGeneration ?? 1}
                                </span>
                                {txn.commissionPercentage !== undefined && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-mono text-[10px] font-semibold">
                                    {txn.commissionPercentage}%
                                  </span>
                                )}
                              </div>
                            )}
                            {(txn.type === 'mobile_recharge_commission_credit' ||
                              txn.type === 'mobile_recharge_commission_reversal' ||
                              txn.type === 'mobile_recharge_payment_reserve' ||
                              txn.type === 'mobile_recharge_payment_finalize' ||
                              txn.type === 'mobile_recharge_refund') && (
                              <div className="mt-1 inline-flex items-center gap-1.5 flex-wrap">
                                <span className="px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 font-mono text-[10px] font-bold">
                                  {txn.type === 'mobile_recharge_payment_reserve'
                                    ? 'Mobile Recharge Payment Hold'
                                    : txn.type === 'mobile_recharge_payment_finalize'
                                      ? 'Hold Settled'
                                      : txn.type === 'mobile_recharge_refund'
                                        ? 'Mobile Recharge Refund'
                                        : 'Mobile Recharge Commission'}
                                </span>
                                {txn.commissionPercentage !== undefined && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-mono text-[10px] font-semibold">
                                    {txn.commissionPercentage}%
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top font-mono tabular-nums text-slate-600">
                            <div>{txn.orderId || txn.withdrawalRequestId || '—'}</div>
                            {txn.commissionSource && (
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                Source: {txn.commissionSource}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top text-slate-700 max-w-xs">
                            {txn.description}
                          </td>
                          <td
                            className={`py-3 px-4 align-top text-right font-mono-price tabular-nums font-bold ${
                              txn.type === 'mobile_recharge_payment_finalize'
                                ? 'text-slate-600'
                                : txn.direction === 'credit'
                                  ? 'text-[#064E3B]'
                                  : 'text-orange-700'
                            }`}
                          >
                            {txn.type === 'mobile_recharge_payment_finalize' ? (
                              <span>
                                ৳{(Math.round((Number(txn.amount) || 0) * 100) / 100).toLocaleString('en-IN', Number.isInteger(Math.round((Number(txn.amount) || 0) * 100) / 100) ? undefined : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                                <span className="block text-[10px] font-normal text-slate-500">
                                  হোল্ড থেকে চূড়ান্ত
                                </span>
                              </span>
                            ) : (
                              <>
                                {txn.direction === 'credit' ? '+' : '−'}
                                ৳{(Math.round((Number(txn.amount) || 0) * 100) / 100).toLocaleString('en-IN', Number.isInteger(Math.round((Number(txn.amount) || 0) * 100) / 100) ? undefined : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </>
                            )}
                          </td>
                          <td className="py-3 px-4 align-top text-right font-mono-price tabular-nums text-slate-800">
                            ৳{(Math.round((Number(txn.balanceAfterBdt) || 0) * 100) / 100).toLocaleString('en-IN', Number.isInteger(Math.round((Number(txn.balanceAfterBdt) || 0) * 100) / 100) ? undefined : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="py-3 px-4 align-top font-semibold text-slate-700">
                            {txn.status === 'completed'
                              ? 'Completed'
                              : txn.status === 'reserved'
                                ? 'Reserved'
                                : 'Reversed'}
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

        {/* TAB 9: WITHDRAW MONEY & WITHDRAWAL HISTORY */}
        {activeTab === 'withdraw_money' && (
          <div className="space-y-5">
            {/* Side-by-side Withdraw & Deposit Action Switcher */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('withdraw_money')}
                  className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Wallet className="w-4 h-4 text-amber-300" />
                  <span>টাকা উত্তোলন (Withdraw)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('deposit_balance')}
                  className="px-4 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#064E3B] border border-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                >
                  <PlusCircle className="w-4 h-4 text-emerald-700" />
                  <span>ব্যালেন্স অ্যাড / ডিপোজিট (Deposit / Balance Add)</span>
                </button>
              </div>
              {summary.availableWalletBalanceBdt < 0 && (
                <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg">
                  আপনার ওয়ালেটে নেগেটিভ ব্যালেন্স ({formatBdtPrice(summary.availableWalletBalanceBdt)}) রয়েছে। বকেয়া পরিশোধ করতে ডিপোজিট করুন।
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left 5 Cols: Withdrawal Request Form */}
              <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                    {isEn
                      ? 'Request Wallet Withdrawal (bKash / Nagad)'
                      : 'টাকা উত্তোলনের অনুরোধ করুন (bKash / Nagad)'}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    উত্তোলনের অনুরোধ সাবমিট করলে ফায়ারস্টোর অ্যাটমিক ট্রানজেকশনের মাধ্যমে আপনার উত্তোলনযোগ্য ব্যালেন্স থেকে সমপরিমাণ অর্থ সংরক্ষিত (Reserved) হবে এবং স্ট্যাটাস Pending থাকবে।
                  </p>
                </div>

                {/* Live Balance & Policy Summary Box */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">
                      বর্তমান উত্তোলনযোগ্য ব্যালেন্স:
                    </span>
                    <span
                      className={`font-mono-price tabular-nums font-bold text-sm ${
                        summary.availableWalletBalanceBdt < 0
                          ? 'text-rose-700'
                          : 'text-[#064E3B]'
                      }`}
                    >
                      {formatBdtPrice(summary.availableWalletBalanceBdt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">সর্বনিম্ন / সর্বোচ্চ উত্তোলন সীমা:</span>
                    <span className="font-mono tabular-nums font-medium text-slate-800">
                      {formatBdtPrice(configuredMinWithdrawal)} · {isEn ? 'Unlimited' : 'সর্বোচ্চ সীমাহীন'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">কোম্পানি উত্তোলন ফি নীতি:</span>
                    <span className="font-mono-price tabular-nums font-medium text-slate-800 text-right">
                      ৳{WITHDRAWAL_FEE_THRESHOLD_BDT.toLocaleString('en-US')} পর্যন্ত ২% · এর উপরে ০% (ফ্রি)
                    </span>
                  </div>
                  {parsedWithdrawAmount > 0 && (
                    <div className="pt-2 border-t border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between text-slate-700">
                        <span>অনুরোধকৃত পরিমাণ (Requested):</span>
                        <span className="font-mono-price tabular-nums font-semibold">
                          {formatBdtPrice(parsedWithdrawAmount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-700">
                        <span>
                          কোম্পানি উত্তোলন ফি ({withdrawalBreakdown.feePercent}%):
                        </span>
                        <span
                          className={`font-mono-price tabular-nums font-semibold ${
                            configuredWithdrawalFee > 0 ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {configuredWithdrawalFee > 0
                            ? `-${formatBdtPrice(configuredWithdrawalFee)}`
                            : '৳০ (০% ফ্রি)'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span>সর্বশেষ প্রাপ্তব্য পরিমাণ (You Receive):</span>
                        <span className="font-mono-price tabular-nums text-emerald-700">
                          {formatBdtPrice(netWithdrawalAmountBdt)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {withdrawalFeedback && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                      withdrawalFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        : 'bg-rose-50 border-rose-200 text-rose-950'
                    }`}
                  >
                    <div className="font-bold">{withdrawalFeedback.title}</div>
                    <p className="leading-relaxed">
                      {withdrawalFeedback.message}
                    </p>
                  </div>
                )}

                {!isConfirmingWithdrawal ? (
                  <form
                    onSubmit={handlePrepareWithdrawalConfirm}
                    className="space-y-3.5"
                  >
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ১. উত্তোলনের পরিমাণ (Amount in BDT) *
                      </label>
                      <input
                        type="number"
                        min={WITHDRAWAL_MIN_AMOUNT_BDT}
                        step="0.01"
                        required
                        value={withdrawAmountInput}
                        onChange={(e) => setWithdrawAmountInput(e.target.value)}
                        placeholder="যেমন: 500 বা 6000"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono-price tabular-nums text-sm font-bold text-slate-900 focus:outline-none focus:border-[#064E3B]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ২. পেমেন্ট মাধ্যম (Payment Method) *
                      </label>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setWithdrawMethod('bkash')}
                          className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors ${
                            withdrawMethod === 'bkash'
                              ? 'bg-[#064E3B] text-white border-[#064E3B]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          bKash (বিকাশ পার্সোনাল)
                        </button>
                        <button
                          type="button"
                          onClick={() => setWithdrawMethod('nagad')}
                          className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors ${
                            withdrawMethod === 'nagad'
                              ? 'bg-orange-600 text-white border-orange-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          Nagad (নগদ পার্সোনাল)
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ৩. প্রাপকের {withdrawMethod === 'bkash' ? 'bKash' : 'Nagad'}{' '}
                        মোবাইল নম্বর *
                      </label>
                      <input
                        type="tel"
                        required
                        value={withdrawMobile}
                        onChange={(e) => setWithdrawMobile(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono tabular-nums text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ৪. ঐচ্ছিক নোট (Optional Note)
                      </label>
                      <input
                        type="text"
                        value={withdrawNote}
                        onChange={(e) => setWithdrawNote(e.target.value)}
                        placeholder="যেমন: পার্সোনাল বিকাশ নম্বর"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#064E3B]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={
                        isDataLoading || summary.availableWalletBalanceBdt <= 0
                      }
                      className="w-full py-3 px-4 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:bg-slate-300 disabled:text-slate-600 text-white text-xs sm:text-sm font-semibold transition-colors"
                    >
                      {summary.availableWalletBalanceBdt <= 0
                        ? `উত্তোলনযোগ্য ব্যালেন্স নেই (${formatBdtPrice(summary.availableWalletBalanceBdt)})`
                        : 'পরবর্তী ধাপ: উত্তোলনের তথ্য যাচাই করুন'}
                    </button>
                  </form>
                ) : (
                  /* Confirmation Step Before Submission */
                  <div className="p-4 rounded-xl bg-[#FFFBEB] border border-amber-300 space-y-3 text-xs">
                    <h3 className="font-bold text-slate-900 text-sm">
                      উত্তোলন অনুরোধ চূড়ান্ত নিশ্চিতকরণ (Confirmation Step)
                    </h3>
                    <div className="space-y-1.5 text-slate-700">
                      <div className="flex justify-between">
                        <span>পেমেন্ট মাধ্যম:</span>
                        <strong className="uppercase">{withdrawMethod}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>প্রাপক নম্বর:</span>
                        <strong className="font-mono tabular-nums">
                          {normalizeBdMobileNumber(withdrawMobile)} (
                          {maskMobileNumber(withdrawMobile)})
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>অনুরোধকৃত পরিমাণ:</span>
                        <strong className="font-mono-price tabular-nums">
                          {formatBdtPrice(parsedWithdrawAmount)}
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>কোম্পানি উত্তোলন ফি ({withdrawalBreakdown.feePercent}%):</span>
                        <strong className="font-mono-price tabular-nums">
                          {configuredWithdrawalFee > 0
                            ? formatBdtPrice(configuredWithdrawalFee)
                            : '৳০ (০% ফ্রি)'}
                        </strong>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-amber-200 text-slate-900 font-bold">
                        <span>সর্বশেষ প্রাপ্তব্য পরিমাণ (Final Amount):</span>
                        <span className="font-mono-price tabular-nums text-[#064E3B]">
                          {formatBdtPrice(netWithdrawalAmountBdt)}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      নিশ্চিত করলে আপনার উত্তোলনযোগ্য ব্যালেন্স থেকে{' '}
                      {formatBdtPrice(parsedWithdrawAmount)} সংরক্ষিত (Reserved) হবে এবং অনুরোধটি Pending অবস্থায় জমা হবে।
                    </p>
                    <div className="flex items-center justify-end gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isSubmittingWithdrawal}
                        onClick={() => setIsConfirmingWithdrawal(false)}
                        className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold"
                      >
                        সংশোধন করুন
                      </button>
                      <button
                        type="button"
                        disabled={isSubmittingWithdrawal}
                        onClick={handleConfirmWithdrawalSubmission}
                        className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-semibold inline-flex items-center gap-1.5"
                      >
                        {isSubmittingWithdrawal ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>সাবমিট হচ্ছে...</span>
                          </>
                        ) : (
                          <span>অনুরোধ চূড়ান্তভাবে জমা দিন</span>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right 7 Cols: Withdrawal History */}
              <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                    {isEn
                      ? 'Withdrawal Request History (/withdrawalRequests)'
                      : 'উত্তোলন অনুরোধের ইতিহাস (Withdrawal History)'}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    উত্তোলনের অনুরোধ যাচাইয়ের পর Approve, Reject বা Paid হিসেবে আপডেট হবে।
                  </p>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                        <th className="py-3 px-4">রিকোয়েস্ট আইডি ও তারিখ</th>
                        <th className="py-3 px-4">মাধ্যম ও মাস্কড নম্বর</th>
                        <th className="py-3 px-4 text-right">পরিমাণ (নেট)</th>
                        <th className="py-3 px-4">স্ট্যাটাস</th>
                        <th className="py-3 px-4">নোট ও নিষ্পত্তি তারিখ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {withdrawals.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="py-8 px-4 text-center text-slate-500"
                          >
                            আপনি এখনো কোনো টাকা উত্তোলনের অনুরোধ পাঠাননি।
                          </td>
                        </tr>
                      ) : (
                        withdrawals.map((wd) => {
                          const st = WITHDRAWAL_STATUS_LABELS[wd.status];
                          return (
                            <tr
                              key={wd.requestId}
                              className="hover:bg-slate-50/80"
                            >
                              <td className="py-3 px-4 align-top">
                                <div className="font-mono tabular-nums font-bold text-slate-900">
                                  {wd.requestId}
                                </div>
                                <div className="font-mono tabular-nums text-[11px] text-slate-500">
                                  {formatDateTimeShort(wd.createdAt)}
                                </div>
                              </td>
                              <td className="py-3 px-4 align-top">
                                <div className="font-bold uppercase text-slate-900">
                                  {wd.paymentMethod}
                                </div>
                                <div className="font-mono tabular-nums text-slate-600">
                                  {wd.maskedRecipientMobile}
                                </div>
                              </td>
                              <td className="py-3 px-4 align-top text-right">
                                <div className="font-mono-price tabular-nums font-bold text-slate-900">
                                  {formatBdtPrice(wd.amountBdt)}
                                </div>
                                <div className="font-mono-price tabular-nums text-[11px] text-slate-500">
                                  নেট: {formatBdtPrice(wd.netAmountBdt)}
                                </div>
                              </td>
                              <td className="py-3 px-4 align-top">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${st.toneClass}`}
                                >
                                  {isEn ? st.en : st.bn}
                                </span>
                              </td>
                              <td className="py-3 px-4 align-top text-slate-600">
                                <div>{wd.adminNote || '—'}</div>
                                {wd.completedOrRejectedAt && (
                                  <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                                    নিষ্পত্তি:{' '}
                                    {formatDateTimeShort(
                                      wd.completedOrRejectedAt
                                    )}
                                  </div>
                                )}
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
          </div>
        )}

        {/* TAB 10: DEPOSIT / BALANCE ADD & DEPOSIT HISTORY */}
        {activeTab === 'deposit_balance' && (
          <div className="space-y-5">
            {/* Side-by-side Withdraw & Deposit Action Switcher */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('withdraw_money')}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                >
                  <Wallet className="w-4 h-4 text-slate-700" />
                  <span>টাকা উত্তোলন (Withdraw)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('deposit_balance')}
                  className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <PlusCircle className="w-4 h-4 text-amber-300" />
                  <span>ব্যালেন্স অ্যাড / ডিপোজিট (Deposit / Balance Add)</span>
                </button>
              </div>
              <div className="text-xs text-slate-600">
                নেগেটিভ ব্যালেন্স / রিটার্ন চার্জ দায় পরিশোধ অথবা ওয়ালেটে ব্যালেন্স যুক্ত করুন
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left 5 Cols: Deposit / Balance Add Form */}
              <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                    {isEn
                      ? 'Deposit / Balance Add (bKash / Nagad)'
                      : 'ওয়ালেটে ব্যালেন্স অ্যাড / ডিপোজিট করুন (bKash / Nagad)'}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    আপনার ওয়ালেটে নেগেটিভ ব্যালেন্স বা বকেয়া রিটার্ন চার্জ থাকলে ডিপোজিট অ্যাপ্রুভ হওয়ার সাথে সাথে তা প্রথমে স্বয়ংক্রিয়ভাবে সমন্বয় হবে এবং অবশিষ্ট টাকা পজিটিভ ব্যালেন্স হিসেবে জমা হবে।
                  </p>
                </div>

                {/* Live Wallet & Debt Status Box */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">বর্তমান ওয়ালেট ব্যালেন্স:</span>
                    <span
                      className={`font-mono-price tabular-nums font-bold text-sm ${
                        summary.availableWalletBalanceBdt < 0
                          ? 'text-rose-700'
                          : 'text-[#064E3B]'
                      }`}
                    >
                      {formatBdtPrice(summary.availableWalletBalanceBdt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">বকেয়া রিটার্ন চার্জ দায়:</span>
                    <span className="font-mono-price tabular-nums font-bold text-rose-700">
                      {formatBdtPrice(outstandingDebtAmountBdt)}
                    </span>
                  </div>
                </div>

                {/* Auto Payment Instant Deposit & Outstanding Debt Repayment Box */}
                {ziniPublicConfig?.enabled !== false && (
                  ziniPublicConfig?.walletAutoSettlementAvailable === true ? (
                    <div className="p-4 rounded-xl bg-emerald-50/80 border-2 border-emerald-300 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="px-2 py-0.5 rounded bg-[#064E3B] text-white text-[10px] font-black uppercase">
                            Auto Payment
                          </span>
                          <h3 className="text-xs font-bold text-slate-900 mt-1">
                            অটো পেমেন্ট — তাৎক্ষণিক ডিপোজিট ও বকেয়া পরিশোধ (bKash / Nagad / Rocket / Upay)
                          </h3>
                        </div>
                        <span className="text-[10px] font-bold text-emerald-800 uppercase">
                          নিরাপদ
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {(ziniPublicConfig?.enabledMethods?.length
                          ? ziniPublicConfig.enabledMethods
                          : (['bkash', 'nagad', 'rocket', 'bangla_qr'] as ZiniPaySupportedMethod[])
                        ).map((m) => {
                          const labels: Record<ZiniPaySupportedMethod, string> = {
                            bkash: 'bKash',
                            nagad: 'Nagad',
                            rocket: 'Rocket',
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

                      {outstandingDebtAmountBdt > 0 && (
                        <button
                          type="button"
                          disabled={isLaunchingZiniDeposit}
                          onClick={() =>
                            handleZiniPayDepositOrRepayment(
                              'outstanding_repayment',
                              outstandingDebtAmountBdt
                            )
                          }
                          className="w-full py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isLaunchingZiniDeposit ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Zap className="w-3.5 h-3.5" />
                          )}
                          <span>
                            বকেয়া দায় ({formatBdtPrice(outstandingDebtAmountBdt)}) Auto Payment দিয়ে পরিশোধ করুন
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isLaunchingZiniDeposit || !depositAmountInput}
                        onClick={() => handleZiniPayDepositOrRepayment('wallet_deposit')}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isLaunchingZiniDeposit ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                        )}
                        <span>
                          Auto Payment দিয়ে ইনস্ট্যান্ট ডিপোজিট করুন{' '}
                          {depositAmountInput ? `(৳${depositAmountInput})` : '(নিচে পরিমাণ লিখুন)'}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                          Auto Payment ইনস্ট্যান্ট ওয়ালেট ডিপোজিট বর্তমানে নিষ্ক্রিয়
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-amber-900">
                        ব্যালেন্স যোগ করতে অনুগ্রহ করে নিচের ম্যানুয়াল bKash / Nagad / Rocket / Upay ডিপোজিট ফর্ম ব্যবহার করুন।
                      </p>
                    </div>
                  )
                )}

                {activeDepositMethods.length === 0 ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1.5">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>ডিপোজিট সেবা সাময়িকভাবে বন্ধ রয়েছে</span>
                    </div>
                    <p className="leading-relaxed text-amber-900">
                      বর্তমানে ডিপোজিটের জন্য কোনো পেমেন্ট মাধ্যম সক্রিয় নেই। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।
                    </p>
                  </div>
                ) : (
                  selectedDepositConfig && (
                    <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-semibold text-slate-600 block">
                            পেমেন্ট মাধ্যম ও অ্যাকাউন্টের ধরন:
                          </span>
                          <span className="font-bold text-slate-900">
                            {selectedDepositConfig.name} —{' '}
                            <span className="text-[#064E3B]">
                              {selectedDepositConfig.accountType === 'personal'
                                ? 'পার্সোনাল'
                                : selectedDepositConfig.accountType === 'agent'
                                ? 'এজেন্ট'
                                : selectedDepositConfig.accountType === 'merchant'
                                ? 'মার্চেন্ট / পেমেন্ট'
                                : 'পেমেন্ট নম্বর'}
                            </span>
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-[#064E3B] font-bold text-[11px]">
                          {selectedDepositConfig.accountType === 'personal'
                            ? 'পার্সোনাল'
                            : selectedDepositConfig.accountType === 'agent'
                            ? 'এজেন্ট'
                            : selectedDepositConfig.accountType === 'merchant'
                            ? 'মার্চেন্ট / পেমেন্ট'
                            : 'পেমেন্ট নম্বর'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white border border-emerald-200 flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[11px] text-slate-500 block">
                            {formatPaymentNumberTypeLabel(
                              selectedDepositConfig.method,
                              selectedDepositConfig.accountType,
                              selectedDepositConfig.nameBn
                            )}:
                          </span>
                          <strong className="font-mono text-sm sm:text-base font-bold text-[#064E3B] tracking-wide">
                            {selectedDepositConfig.receivingNumber}
                          </strong>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyDepositNumber(
                              selectedDepositConfig.receivingNumber
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#064E3B] border border-emerald-200 font-semibold text-[11px] inline-flex items-center gap-1 transition-colors shrink-0"
                        >
                          {copiedDepositNumber ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" />
                              <span>কপি হয়েছে</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>নম্বর কপি করুন</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="text-[11px] text-slate-700 leading-relaxed pt-1 border-t border-emerald-200/70">
                        <span className="font-semibold text-slate-900">
                          পেমেন্ট নির্দেশনা:{' '}
                        </span>
                        {formatPaymentInstructionText(
                          selectedDepositConfig.method,
                          selectedDepositConfig.accountType,
                          selectedDepositConfig.nameBn
                        )}
                      </div>
                    </div>
                  )
                )}

                {depositFeedback && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                      depositFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        : 'bg-rose-50 border-rose-200 text-rose-950'
                    }`}
                  >
                    <div className="font-bold">{depositFeedback.title}</div>
                    <p className="leading-relaxed">{depositFeedback.message}</p>
                  </div>
                )}

                <form onSubmit={handleDepositSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ১. ডিপোজিট পরিমাণ (Deposit Amount in BDT) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      disabled={activeDepositMethods.length === 0}
                      value={depositAmountInput}
                      onChange={(e) => setDepositAmountInput(e.target.value)}
                      placeholder="যেমন: 200"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono-price tabular-nums text-sm font-bold text-slate-900 focus:outline-none focus:border-[#064E3B] disabled:bg-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ২. পেমেন্ট মাধ্যম (Payment Method) *
                    </label>
                    {activeDepositMethods.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2.5">
                        {activeDepositMethods.map((methodCfg) => {
                          const isSelected =
                            (selectedDepositConfig?.method || depositMethod) ===
                            methodCfg.method;
                          return (
                            <button
                              key={methodCfg.id}
                              type="button"
                              onClick={() => setDepositMethod(methodCfg.method)}
                              className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-colors ${
                                isSelected
                                  ? methodCfg.method === 'nagad'
                                    ? 'bg-orange-600 text-white border-orange-600'
                                    : 'bg-[#064E3B] text-white border-[#064E3B]'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {methodCfg.name} ({methodCfg.accountType})
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
                        কোনো সক্রিয় পেমেন্ট মাধ্যম নেই
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ৩. যে নম্বর থেকে টাকা পাঠিয়েছেন (Sender Mobile) *
                    </label>
                    <input
                      type="tel"
                      required
                      disabled={activeDepositMethods.length === 0}
                      value={depositSenderMobile}
                      onChange={(e) => setDepositSenderMobile(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono tabular-nums text-xs sm:text-sm focus:outline-none focus:border-[#064E3B] disabled:bg-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ৪. ট্রানজেকশন আইডি (Transaction ID / TrxID) *
                    </label>
                    <input
                      type="text"
                      required
                      disabled={activeDepositMethods.length === 0}
                      value={depositTransactionRef}
                      onChange={(e) => setDepositTransactionRef(e.target.value)}
                      placeholder="যেমন: BKA8912XYZ"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-xs sm:text-sm focus:outline-none focus:border-[#064E3B] disabled:bg-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ৫. ঐচ্ছিক নোট (Optional Note)
                    </label>
                    <input
                      type="text"
                      disabled={activeDepositMethods.length === 0}
                      value={depositNote}
                      onChange={(e) => setDepositNote(e.target.value)}
                      placeholder="যেমন: রিটার্ন চার্জ বকেয়া পরিশোধ"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#064E3B] disabled:bg-slate-100"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={
                      isSubmittingDeposit || activeDepositMethods.length === 0
                    }
                    className="w-full py-3 px-4 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
                  >
                    {isSubmittingDeposit ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>জমা হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <PlusCircle className="w-4 h-4" />
                        <span>ডিপোজিট ভেরিফিকেশনের জন্য জমা দিন</span>
                      </>
                    )}
                  </button>
                </form>
              </div>

              {/* Right 7 Cols: Deposit History */}
              <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                    {isEn
                      ? 'Wallet Deposit History (/walletDeposits)'
                      : 'ওয়ালেট ডিপোজিট অনুরোধের ইতিহাস (Deposit History)'}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    ভেরিফাই হওয়ার পর ডিপোজিট সরাসরি আপনার ওয়ালেট লেজারে যুক্ত হয় এবং নেগেটিভ ব্যালেন্স থাকলে তা স্বয়ংক্রিয়ভাবে সমন্বয় করে।
                  </p>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                        <th className="py-3 px-4">ডিপোজিট আইডি ও তারিখ</th>
                        <th className="py-3 px-4">মাধ্যম, নম্বর ও TrxID</th>
                        <th className="py-3 px-4 text-right">পরিমাণ ও সমন্বয়</th>
                        <th className="py-3 px-4">স্ট্যাটাস</th>
                        <th className="py-3 px-4">নোট</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {walletDeposits.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="py-8 px-4 text-center text-slate-500"
                          >
                            আপনি এখনো কোনো ওয়ালেট ডিপোজিট অনুরোধ পাঠাননি।
                          </td>
                        </tr>
                      ) : (
                        walletDeposits.map((dep) => (
                          <tr key={dep.depositId} className="hover:bg-slate-50/80">
                            <td className="py-3 px-4 align-top">
                              <div className="font-mono tabular-nums font-bold text-slate-900">
                                {dep.depositId}
                              </div>
                              <div className="font-mono tabular-nums text-[11px] text-slate-500">
                                {formatDateTimeShort(dep.createdAt)}
                              </div>
                            </td>
                            <td className="py-3 px-4 align-top">
                              <div className="font-bold uppercase text-slate-900">
                                {dep.paymentMethod}
                                {dep.accountType ? ` (${dep.accountType})` : ''}
                              </div>
                              {dep.receivingNumber && (
                                <div className="font-mono tabular-nums text-[11px] text-slate-500">
                                  গ্রহণ নম্বর: {dep.receivingNumber}
                                </div>
                              )}
                              <div className="font-mono tabular-nums text-slate-600">
                                প্রেরক: {dep.senderMobile}
                              </div>
                              <div className="font-mono text-[11px] text-emerald-800">
                                TrxID: {dep.transactionId}
                              </div>
                            </td>
                            <td className="py-3 px-4 align-top text-right">
                              <div className="font-mono-price tabular-nums font-bold text-[#064E3B]">
                                +{formatBdtPrice(dep.amountBdt)}
                              </div>
                              {typeof dep.debtOffsetAppliedBdt === 'number' &&
                                dep.debtOffsetAppliedBdt > 0 && (
                                  <div className="text-[11px] text-amber-800 font-mono-price">
                                    বকেয়া সমন্বয়: {formatBdtPrice(dep.debtOffsetAppliedBdt)}
                                  </div>
                                )}
                              {typeof dep.balanceAfterBdt === 'number' && (
                                <div className="text-[11px] text-slate-500 font-mono-price">
                                  ব্যালেন্স: {formatBdtPrice(dep.balanceAfterBdt)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 align-top">
                              <span
                                className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                  dep.status === 'verified'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : dep.status === 'rejected'
                                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}
                              >
                                {dep.status === 'verified'
                                  ? 'ভেরিফাইড (Verified)'
                                  : dep.status === 'rejected'
                                    ? 'বাতিল (Rejected)'
                                    : 'পেন্ডিং (Pending)'}
                              </span>
                            </td>
                            <td className="py-3 px-4 align-top text-slate-600">
                              <div>{dep.adminNote || dep.note || '—'}</div>
                              {dep.verifiedOrRejectedAt && (
                                <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                                  নিষ্পত্তি: {formatDateTimeShort(dep.verifiedOrRejectedAt)}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 11: MY JOB POSTS & SUBMITTED MICRO JOB TASKS */}
        {activeTab === 'my_job_posts' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                  {isEn ? 'My Job Posts & Micro Job Tasks' : 'আমার জব পোস্ট ও মাইক্রো জব টাস্ক'}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {isEn
                    ? 'Track your posted jobs and view verification status or admin rejection reasons for tasks you completed.'
                    : 'আপনার পোস্ট করা জবের অগ্রগতি এবং কর্মী হিসেবে জমা দেওয়া টাস্ক প্রমাণের ভেরিফিকেশন স্ট্যাটাস ও বাতিলের কারণ এখানে দেখুন।'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={myJobPostsLoading}
                  onClick={() => void loadMyJobPosts(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${myJobPostsLoading ? 'animate-spin' : ''}`} />
                  <span>{isEn ? 'Refresh' : 'রিফ্রেশ'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/services/job-post')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold transition-colors"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>{isEn ? 'New Job Post' : 'নতুন জব পোস্ট করুন'}</span>
                </button>
              </div>
            </div>

            {/* Sub-tab Switcher: Posted Jobs vs Submitted Worker Tasks */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMyJobSubTab('posted_jobs')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                  myJobSubTab === 'posted_jobs'
                    ? 'bg-[#064E3B] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {isEn ? 'My Posted Jobs' : 'আমার পোস্ট করা জব'} ({myJobPosts.length})
              </button>
              <button
                type="button"
                onClick={() => setMyJobSubTab('submitted_tasks')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                  myJobSubTab === 'submitted_tasks'
                    ? 'bg-[#064E3B] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {isEn ? 'My Submitted Tasks' : 'আমার জমা দেওয়া টাস্ক'} ({myTaskClaims.length})
              </button>
            </div>

            {myJobPostsError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{myJobPostsError}</span>
              </div>
            )}

            {myJobPostsLoading ? (
              <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2">
                <Loader2 className="w-6 h-6 animate-spin text-[#064E3B] mx-auto" />
                <p className="text-xs text-slate-500">
                  {isEn ? 'Loading your jobs and tasks...' : 'আপনার জব ও টাস্ক তালিকা লোড হচ্ছে...'}
                </p>
              </div>
            ) : myJobSubTab === 'submitted_tasks' ? (
              myTaskClaims.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                  <h3 className="font-bold text-slate-900 text-sm">
                    {isEn ? 'No Micro Job Tasks Claimed Yet' : 'এখনো কোনো মাইক্রো জব টাস্ক সম্পন্ন করেননি'}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {isEn
                      ? 'Browse live approved Micro Jobs, submit your task proof, and track admin verification status here.'
                      : 'Micro Job পেজে গিয়ে অনুমোদিত কাজ শুরু করে প্রমাণ জমা দিন। অ্যাডমিনের যাচাই স্ট্যাটাস ও বাতিলের কারণ এখানে দেখা যাবে।'}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('/services/micro-job')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold"
                  >
                    <span>{isEn ? 'Browse Micro Jobs' : 'মাইক্রো জব দেখুন'}</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {myTaskClaims.map((claim) => {
                    const claimStatusTone =
                      claim.status === 'verified_pending_payout'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : claim.status === 'rejected'
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : claim.status === 'submitted_pending_verification'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200';
                    const claimStatusText =
                      claim.status === 'verified_pending_payout'
                        ? isEn
                          ? 'Approved (Awaiting Future Payout)'
                          : 'অনুমোদিত (পেআউট অপেক্ষমাণ)'
                        : claim.status === 'rejected'
                          ? isEn
                            ? 'Rejected (Ineligible for Payout)'
                            : 'বাতিল (Rejected)'
                          : claim.status === 'submitted_pending_verification'
                            ? isEn
                              ? 'Pending Verification'
                              : 'পেন্ডিং ভেরিফিকেশন'
                            : isEn
                              ? 'Claimed — Proof Pending'
                              : 'ক্লেইমড — প্রমাণ জমা বাকি';

                    return (
                      <div
                        key={claim.claimId}
                        className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="px-2 py-0.5 rounded bg-[#22C55E] text-white font-mono font-bold">
                                #{claim.numericJobId}
                              </span>
                              <span
                                className={`inline-block px-2 py-0.5 rounded border font-semibold ${claimStatusTone}`}
                              >
                                {claimStatusText}
                              </span>
                              <span className="font-mono text-slate-500">
                                {claim.claimId}
                              </span>
                            </div>
                            <h3 className="font-bold text-sm text-slate-900 break-words">
                              {claim.jobTitle}
                            </h3>
                            <div className="text-[11px] text-slate-500">
                              {claim.submittedAt
                                ? `${isEn ? 'Submitted' : 'জমা দিয়েছেন'}: ${formatDateTimeShort(claim.submittedAt)}`
                                : `${isEn ? 'Claimed' : 'ক্লেইম করেছেন'}: ${formatDateTimeShort(claim.claimedAt)}`}
                            </div>
                          </div>

                          <div className="sm:text-right shrink-0">
                            <div className="text-[11px] text-slate-500">
                              {isEn ? 'Task Reward' : 'কাজের পুরস্কার'}
                            </div>
                            <div className="font-mono font-extrabold text-base text-emerald-700">
                              ৳{formatPoishaAsBdt(claim.rewardPerTaskPoisha)}
                            </div>
                          </div>
                        </div>

                        {claim.proofText && (
                          <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-2 text-xs">
                            <div className="text-[11px] font-semibold text-slate-500">
                              {isEn ? 'Your Submitted Proof' : 'আপনার জমাকৃত প্রমাণ'}
                            </div>
                            <p className="text-slate-800 whitespace-pre-wrap break-words">
                              {claim.proofText}
                            </p>
                            {claim.proofImageUrl && (
                              <img
                                src={claim.proofImageUrl}
                                alt="Submitted task proof"
                                className="max-h-36 rounded-lg border border-slate-200 object-contain bg-white"
                              />
                            )}
                          </div>
                        )}

                        {claim.status === 'rejected' && claim.rejectionReason && (
                          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-900">
                            <strong>
                              {isEn ? 'Admin Rejection Reason:' : 'অ্যাডমিন বাতিলের কারণ:'}
                            </strong>{' '}
                            {claim.rejectionReason}
                          </div>
                        )}

                        {claim.status === 'verified_pending_payout' && (
                          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-900">
                            {isEn
                              ? 'Your task proof has been verified and approved by Admin. Payout processing will be handled by the upcoming payout module.'
                              : 'আপনার টাস্ক প্রমাণ অ্যাডমিন কর্তৃক অনুমোদিত হয়েছে। পেআউট সিস্টেম চালু হলে পুরস্কার প্রক্রিয়াকরণ করা হবে।'}
                          </div>
                        )}

                        {claim.status === 'claimed' && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => onNavigate('/services/micro-job')}
                              className="inline-flex items-center gap-1 text-xs font-bold text-[#064E3B] hover:underline"
                            >
                              <span>{isEn ? 'Submit Proof in Micro Job' : 'Micro Job-এ গিয়ে প্রমাণ জমা দিন'}</span>
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            ) : myJobPosts.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
                <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                <h3 className="font-bold text-slate-900 text-sm">
                  {isEn ? 'No Job Posts Yet' : 'এখনো কোনো জব পোস্ট জমা দেননি'}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {isEn
                    ? 'Create your first Micro Job campaign from the Job Post section.'
                    : 'Job Post পেজ থেকে আপনার প্রথম মাইক্রো জব ক্যাম্পেইন জমা দিন। অ্যাডমিন অনুমোদন করলে এটি Micro Job-এ প্রকাশিত হবে।'}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/services/job-post')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>{isEn ? 'Post a Job' : 'জব পোস্ট করুন'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {myJobPosts.map((job) => {
                  const statusTone =
                    job.status === 'approved'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : job.status === 'rejected'
                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                        : job.status === 'paused'
                          ? 'bg-slate-100 text-slate-700 border-slate-300'
                          : job.status === 'completed'
                            ? 'bg-sky-50 text-sky-800 border-sky-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200';
                  const statusText =
                    job.status === 'approved'
                      ? 'অনুমোদিত (Approved)'
                      : job.status === 'rejected'
                        ? 'প্রত্যাখ্যাত (Rejected)'
                        : job.status === 'paused'
                          ? 'বিরতি (Paused)'
                          : job.status === 'completed'
                            ? 'সম্পন্ন (Completed)'
                            : 'পেন্ডিং (Pending)';

                  return (
                    <div
                      key={job.jobId}
                      className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-[#22C55E] text-white font-mono font-bold text-[11px]">
                              #{job.numericJobId}
                            </span>
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${statusTone}`}
                            >
                              {statusText}
                            </span>
                            <span className="text-[11px] text-slate-500 font-mono">
                              {formatDateTimeShort(job.createdAt)}
                            </span>
                          </div>
                          <h3 className="font-bold text-sm text-slate-900 break-words">
                            {job.title}
                          </h3>
                        </div>

                        {job.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => onNavigate('/services/micro-job')}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline shrink-0"
                          >
                            <span>Micro Job-এ দেখুন</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-lg bg-slate-50 border border-slate-200/70 p-3 text-xs">
                        <div>
                          <div className="text-[11px] text-slate-500">জমাকৃত বাজেট</div>
                          <div className="font-mono font-bold text-slate-900">
                            ৳{formatPoishaAsBdt(job.totalBudgetPoisha)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">
                            কোম্পানি চার্জ ({MICRO_JOB_COMPANY_CHARGE_PERCENT}%)
                          </div>
                          <div className="font-mono font-bold text-rose-700">
                            -৳{formatPoishaAsBdt(job.companyChargePoisha)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">নিট ব্যবহারযোগ্য বাজেট</div>
                          <div className="font-mono font-bold text-emerald-700">
                            ৳{formatPoishaAsBdt(job.netBudgetPoisha)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">প্রতি কাজের পুরস্কার</div>
                          <div className="font-mono font-bold text-slate-900">
                            ৳{formatPoishaAsBdt(job.rewardPerTaskPoisha)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">জব লিমিট</div>
                          <div className="font-mono font-bold text-slate-900">
                            {job.jobLimit} টি
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">ক্লেইম / সম্পন্ন</div>
                          <div className="font-mono font-bold text-slate-900">
                            {job.claimedTasksCount} / {job.completedTasksCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">বাকি কাজ</div>
                          <div className="font-mono font-bold text-sky-800">
                            {job.remainingTasksCount} টি
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">অবশিষ্ট বাজেট</div>
                          <div className="font-mono font-bold text-emerald-800">
                            ৳{formatPoishaAsBdt(job.remainingBudgetPoisha)}
                          </div>
                        </div>
                      </div>

                      {job.status === 'rejected' && job.rejectionReason && (
                        <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                          <strong>অ্যাডমিন বাতিলের কারণ:</strong> {job.rejectionReason}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

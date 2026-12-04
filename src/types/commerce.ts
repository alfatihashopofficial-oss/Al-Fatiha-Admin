/**
 * Shared Domain Contracts for Al Fatiha Dropshipping Platform (Phases 1–6)
 * Designed for shared Cloud Firestore & Firebase Storage integration across
 * the Customer/Reseller Web App and a standalone Admin Application.
 */

export type UserRole = 'guest' | 'user' | 'customer' | 'reseller' | 'admin';
export type AccountType = 'reseller';
export type AccountStatus = 'active' | 'suspended' | 'blocked';
export type RegistrationMethod = 'email' | 'email_password' | 'google';
export type PreferredLanguage = 'bn' | 'en';

export interface AuthSessionState {
  isAuthenticated: boolean;
  isAuthReady: boolean;
  isTemporaryDemoState: boolean;
  uid: string | null;
  displayName: string | null;
  email: string | null;
  mobileNumber?: string | null;
  phoneOrEmail: string | null;
  photoURL?: string | null;
  emailVerified: boolean;
  role: UserRole;
  accountRole?: 'user' | 'admin';
  accountType?: AccountType;
  accountStatus?: AccountStatus;
  registrationMethod?: RegistrationMethod | null;
  isTrustedAdmin?: boolean;
}

export type ProductCategory =
  | 'All'
  | 'Electronics'
  | "Men's Fashion"
  | "Women's Fashion"
  | "Kids' Products"
  | 'Bags and Accessories'
  | 'Watches'
  | 'Beauty and Personal Care'
  | 'Home and Kitchen'
  | 'Other';

export type ProductStockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';
export type ProductPublicationStatus = 'published' | 'draft' | 'archived';

export interface ProductItem {
  id: string;
  sku: string;
  name: string;
  bengaliSubtitle?: string;
  bengaliDescription: string;
  englishDescription: string;
  /** Single description field supporting Bangla, English, or mixed text */
  description?: string;
  mainImage: string;
  additionalImages: string[];
  /** Legacy alias kept for backward compatibility with Phase 1/2 components */
  imageUrl: string;
  category: Exclude<ProductCategory, 'All'>;
  subcategory: string;
  resellerBasePriceBdt: number;
  suggestedCustomerPriceBdt: number;
  /** Legacy aliases kept for compatibility */
  priceBdt: number;
  suggestedResellerPriceBdt: number;
  availableSizes: string[];
  availableColors: string[];
  /** Explicit parent product ID or product group ID for linking variant products */
  parentProductId?: string;
  productGroupId?: string;
  /** Optional explicit color-to-image mapping for multi-color variants */
  colorImages?: Record<string, string>;
  /** Optional structured color variants list */
  colorVariants?: Array<{
    variantId?: string;
    variantProductId?: string;
    parentProductId?: string;
    sku?: string;
    color: string;
    imageUrl: string;
    additionalImages?: string[];
  }>;
  stockStatus: ProductStockStatus;
  stockQuantity: number;
  publicationStatus: ProductPublicationStatus;
  shortDescription: string;
  specifications: string[];
  deliveryEstimate: string;
  featured?: boolean;
  /** Admin-curated boosting collection flag (distinct from featured carousel) */
  isBoosting?: boolean;
  /** Admin product rating (1-5 stars) for Facebook-style product post feed */
  adminRating?: number;
  /** Admin review and special instructions for resellers */
  resellerInstructions?: string;
  /** Whether the product post is published in the post feed */
  published?: boolean;
  /** Publication timestamp ISO string */
  publishedAt?: string;
  isSampleDemo: boolean;
  isPlaceholderDemo: boolean;
  createdAt: string;
  updatedAt: string;
  storagePath?: string;
}

/**
 * Configurable Store Settings (stored in /settings/store_config in Firestore)
 */
export interface StoreSettingsConfig {
  insideDhakaDeliveryFeeBdt: number;
  outsideDhakaDeliveryFeeBdt: number;
  includePendingInActiveOrders: boolean;
  allowCancellationOnPendingAndConfirmed: boolean;
  /** Whether an authorized administrator has configured the return/settlement policy */
  settlementPolicyConfigured?: boolean;
  /** Number of days after delivery before an order is eligible for settlement (null if not configured) */
  returnEligibilityDays?: number | null;
  /** Minimum withdrawal amount in BDT (null if not configured by administrator) */
  minimumWithdrawalAmountBdt?: number | null;
  /** Configured withdrawal fee in BDT (null if not configured by administrator) */
  withdrawalFeeBdt?: number | null;
  /** Configurable delivery time estimate labels */
  insideDhakaDaysBn?: string;
  insideDhakaDaysEn?: string;
  outsideDhakaDaysBn?: string;
  outsideDhakaDaysEn?: string;
  deliveryDisclaimerBn?: string;
  /** Supported courier services & tracking template */
  supportedCouriers?: string[];
  courierTrackingUrlTemplate?: string;
  orderProcessingInstructionsBn?: string;
  /** Whether the 3-delivered-orders free delivery policy is active */
  freeDeliveryAfterThreeOrdersEnabled?: boolean;
  /** Actual courier partner cost for inside Dhaka */
  actualCourierCostInsideDhakaBdt?: number;
  /** Actual courier partner cost for outside Dhaka */
  actualCourierCostOutsideDhakaBdt?: number;
  updatedAt: string;
}

/**
 * Configurable illustrative delivery estimates
 */
export interface DeliveryEstimateConfig {
  insideDhakaLabelBn: string;
  insideDhakaDaysBn: string;
  insideDhakaDaysEn: string;
  outsideDhakaLabelBn: string;
  outsideDhakaDaysBn: string;
  outsideDhakaDaysEn: string;
  disclaimerBn: string;
  isIllustrativeEstimate: boolean;
}

export type BannerVisualScene =
  | 'seller-dropshipping'
  | 'marketplace-collection'
  | 'order-fulfillment'
  | 'doorstep-delivery';

export interface BannerSlide {
  id: string;
  sceneType: BannerVisualScene;
  brandTagBn: string;
  headlineBn: string;
  supportingTextBn: string;
  disclaimerBn?: string;
  highlightPillBn?: string;
  deliveryConfig?: DeliveryEstimateConfig;
  imageUrl: string;
  uploadedBannerImageUrl?: string;
  imageCustomClassName?: string;
  altText: string;
  targetLink?: string;
  categoryTarget?: ProductCategory;
  orderIndex: number;
  active: boolean;
  isDemoAsset: boolean;
  storagePath?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type NoticePlacement = 'scrolling_bar' | 'notification_panel' | 'both';
export type NoticeCategory = 'system' | 'reseller' | 'promo';
export type NoticeTargetAudience = 'all_users' | 'resellers_only' | 'selected_users';

export interface NoticeItem {
  id: string;
  title?: string;
  text: string;
  placement?: NoticePlacement;
  category?: NoticeCategory;
  audience?: NoticeTargetAudience;
  targetUserEmailsOrUids?: string[];
  actionLink?: string;
  priority: number;
  active: boolean;
  publicationStatus?: 'published' | 'draft' | 'archived';
  startAt?: string;
  endAt?: string;
  isDemoContent: boolean;
  updatedBy?: string;
  createdAt?: string;
  updatedAt: string;
}

export type NotificationEventType =
  | 'order_status_change'
  | 'order_profit_settled'
  | 'ai_payment_verification'
  | 'subscription_activated'
  | 'subscription_expired'
  | 'withdrawal_update'
  | 'support_ticket_reply'
  | 'support_ticket_status'
  | 'admin_announcement'
  | 'system_update';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  isDemoNotification: boolean;
  category: 'system' | 'reseller' | 'promo';
  targetRoute?: KnownRoutePath;
  referenceId?: string;
  eventType?: NotificationEventType;
  isFirestoreNotification?: boolean;
}

export interface UserNotificationRecord {
  notificationId: string;
  recipientUid: string;
  title: string;
  message: string;
  category: 'system' | 'reseller' | 'promo';
  eventType: NotificationEventType;
  targetRoute: KnownRoutePath;
  referenceId: string;
  read: boolean;
  createdAt: string;
  updatedAt: string;
}

export type KnownRoutePath =
  | '/'
  | '/cart'
  | '/ai-agents'
  | '/favorites'
  | '/products'
  | '/posts'
  | '/new-products'
  | '/boosting-products'
  | '/search-products'
  | '/top-selling'
  | '/customizable-products'
  | '/sales-guide'
  | '/learning-videos'
  | '/services/freelancing'
  | '/services/franchising'
  | '/services/mobile-recharge'
  | '/services/stg-regular'
  | '/services/stg-monthly-bazar'
  | '/services/stg-wholesale'
  | '/services/ecommerce-website'
  | '/services/passive-income'
  | '/services/drive-offer'
  | '/services/job-post'
  | '/services/micro-job'
  | '/active-orders'
  | '/order-history'
  | '/stock-out'
  | '/reseller-dashboard'
  | '/reviews'
  | '/policies'
  | '/about'
  | '/support'
  | '/login'
  | '/register'
  | '/profile'
  | '/my-network'
  | '/admin';

/**
 * 7-Stage Order Lifecycle Status
 */
export type OrderLifecycleStatus =
  | 'pending'
  | 'approved'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export type DeliveryZoneType = 'inside_dhaka' | 'outside_dhaka';
export type RequestApprovalStatus = 'none' | 'requested' | 'approved' | 'rejected';

export interface OrderStatusHistoryItem {
  eventId: string;
  orderId: string;
  ownerUid: string;
  status: OrderLifecycleStatus;
  note: string;
  actorRole: 'customer_reseller' | 'admin' | 'system';
  createdAt: string;
}

export interface OrderCartItem {
  productId: string;
  parentProductId?: string;
  variantProductId?: string;
  variantId?: string;
  productName: string;
  productSku: string;
  productSKU?: string;
  mainImage: string;
  productImageUrl?: string;
  colorImage?: string;
  selectedColor: string;
  selectedSize: string;
  selectedVariant?: string;
  quantity: number;
  unitPrice?: number;
  unitAdminPriceBdt?: number;
  resellerPrice?: number;
  sellingPrice?: number;
  basePricePerUnitBdt: number;
  sellingPricePerUnitBdt: number;
  isOutOfStock?: boolean;
  availableStockQuantity?: number;
  sourceProject?:
    | 'all_products'
    | 'new_products'
    | 'boosting_products'
    | 'search_products'
    | 'top_selling'
    | 'customizable_products';
  itemTotalBdt: number;
  lineTotalBdt?: number;
  itemGrossMarginBdt?: number;
  productCategorySnapshot?: string;
}

export type CustomerRiskLevel = 'Low' | 'Medium' | 'High';

export interface CustomerReportResult {
  mobile: string;
  totalOrdersCount: number;
  deliveredCount: number;
  returnedCount: number;
  cancelledCount: number;
  otherCount: number;
  riskLevel: CustomerRiskLevel;
  deliverySuccessRate: number;
  hasPreviousReturns: boolean;
  warningMessageBn?: string;
  lastOrderDate?: string;
}

export interface FreeDeliveryEligibilityStatus {
  qualifyingDeliveredCount: number;
  requiredOrdersCount: number;
  isEligibleForFreeDelivery: boolean;
  isAdvancePaymentOptional?: boolean;
  advanceDeliveryRequired?: boolean;
  remainingOrdersNeeded: number;
  policyEnabled: boolean;
}

export interface PaymentGatewayConfig {
  id: string;
  name: string;
  type: 'bkash' | 'nagad' | 'sslcommerz' | 'manual' | string;
  enabled: boolean;
  merchantNumber?: string;
  merchantType?: 'personal' | 'merchant' | 'agent';
  merchantId?: string;
  storeId?: string;
  baseUrl?: string;
  callbackUrl?: string;
  environment: 'sandbox' | 'live';
  instructionsBn?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CourierIntegrationConfig {
  id: string;
  name: string;
  provider: 'steadfast' | 'redx' | 'pathao' | 'other';
  enabled: boolean;
  merchantId?: string;
  storeId?: string;
  baseUrl?: string;
  environment: 'sandbox' | 'live';
  notesBn?: string;
  lastTestedAt?: string;
  lastTestStatus?: 'connected' | 'missing_credentials' | 'failed';
  lastTestMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CourierParcelBreakdownItem {
  courierId: string;
  courierName: string;
  provider: string;
  status: 'connected' | 'not_configured' | 'error';
  totalParcels: number;
  deliveredCount: number;
  cancelledCount: number;
  returnedCount: number;
  lastShipmentDate?: string;
  sourceLabel?: string;
  messageBn?: string;
}

export interface CourierCustomerHistoryReport {
  phone: string;
  retrievedAt: string;
  hasRecords: boolean;
  totalParcels: number;
  totalDelivered: number;
  totalCancelled: number;
  totalReturned: number;
  deliverySuccessRate: number;
  riskLevel: CustomerRiskLevel;
  lastShipmentDate?: string;
  sourceSummary: string;
  warningMessageBn?: string;
  noRecordsMessageBn?: string;
  couriers: CourierParcelBreakdownItem[];
}

export interface BestSellingProductRank {
  productId: string;
  totalUnitsSold: number;
  totalOrdersCount: number;
}

/** Always 50% Partial Payment vs 100% Full Payment or Advance Delivery Charge Only */
export type OrderPaymentType = 'partial_50' | 'full_100' | 'delivery_advance_only';

/** Reseller order classification: customer resale (profit-generating) vs personal use at reseller base price (0 profit) */
export type ResellerOrderType = 'customer_resale' | 'personal_use';

export interface OrderRecord {
  orderId: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName?: string;
  resellerName?: string;
  mainImageSnapshot?: string;
  productImageUrl?: string;
  idempotencyKey?: string;
  /** Whether the order is for a resale customer or for the reseller's personal use at reseller price */
  orderType?: ResellerOrderType;
  /** Answer to "আপনি কি কাস্টমারের কাছ থেকে ডেলিভারি চার্জ নিয়েছেন?" (true = হ্যাঁ — নিয়েছি, false = না — নেইনি) */
  customerDeliveryChargeCollected?: boolean;
  /** Authoritative flag indicating whether the reseller has already paid the applicable courier delivery charge to the store */
  deliveryChargePaid?: boolean;
  /** Whether advance delivery-charge payment was mandatory at checkout (first 3 qualifying orders or personal_use) */
  advanceDeliveryRequired?: boolean;
  productId: string;
  productSkuSnapshot: string;
  productSKU?: string;
  productNameSnapshot: string;
  productName?: string;
  productCategorySnapshot: string;
  selectedColor: string;
  selectedSize: string;
  selectedVariant?: string;
  customerFullName: string;
  customerMobile: string;
  deliveryAddress: string;
  district: string;
  area: string;
  customerThana?: string;
  villageArea?: string;
  deliveryInstructions?: string;
  deliveryZone: DeliveryZoneType;
  deliveryChargePayer?: 'customer' | 'reseller';
  freeDeliveryApplied?: boolean;
  deliveryChargeWaivedBdt?: number;
  deliveryChargeCollectedBdt?: number;
  actualCourierCostBdt?: number;
  resellerQualifyingDeliveredOrdersCount?: number;
  cartItems?: OrderCartItem[];
  quantity: number;
  unitPrice?: number;
  resellerPrice?: number;
  sellingPrice?: number;
  basePricePerUnitBdt: number;
  sellingPricePerUnitBdt: number;
  quantitySubtotalBdt: number;
  productBaseCostBdt: number;
  potentialGrossMarginBdt: number;
  deliveryChargeBdt: number;
  customerPayableTotalBdt: number;
  /** Final Payment Rules: Always 50% Partial Payment vs 100% Full Payment */
  paymentType?: OrderPaymentType;
  partialPaymentPercentage?: number;
  partialPaymentAmountBdt?: number;
  fullPaymentAmountBdt?: number;
  advancePaidAmountBdt?: number;
  dueAmountOnDeliveryBdt?: number;
  deliveryChargePaymentStatus?: 'pending_verification' | 'verified' | 'rejected' | 'waived' | 'waived_free_delivery' | 'none';
  deliveryChargeTransactionId?: string;
  deliveryChargePaymentMethod?: string;
  deliveryChargeProofUrl?: string;
  paymentVerificationStatus?: 'pending_verification' | 'pending' | 'verified' | 'rejected' | 'not_required' | 'none';
  paymentVerificationNote?: string;
  paymentVerifiedAt?: string;
  paymentVerifiedBy?: string;
  submittedSenderMobile?: string;
  submittedPaymentAmountBdt?: number;
  submittedPaymentType?: 'delivery_charge' | 'full_100' | 'partial_50';
  submittedPaymentMethod?: string;
  submittedAt?: string;
  paymentMethod: 'cash_on_delivery' | 'bkash' | 'nagad' | 'rocket' | 'bank' | 'sslcommerz' | 'zinipay' | 'manual' | string;
  paymentStatus:
    | 'unpaid_cod'
    | 'pending'
    | 'pending_verification'
    | 'verified'
    | 'paid'
    | 'test_paid'
    | 'failed'
    | 'cancelled'
    | 'refunded';
  /** SSLCOMMERZ Gateway Session & Validation Metadata (Non-Secret) */
  sslTransactionId?: string;
  sslValId?: string;
  sslSessionKey?: string;
  sslBankTranId?: string;
  sslCardType?: string;
  sslValidatedAt?: string;
  sslEnvironment?: 'sandbox' | 'live';
  /** ZiniPay Gateway Invoice & Verification Metadata (Non-Secret) */
  zinipayInvoiceId?: string;
  zinipayTransactionId?: string;
  zinipayPaymentMethod?: string;
  zinipayVerifiedAt?: string;
  isTestPayment?: boolean;
  status: OrderLifecycleStatus;
  orderNotes: string;
  cancelReason: string;
  cancelRequestStatus: RequestApprovalStatus;
  returnReason: string;
  returnRequestStatus: RequestApprovalStatus;
  /** Courier Integration & Tracking Metadata (Kept separate from paymentStatus) */
  courierProvider?: 'steadfast' | 'redx' | 'pathao' | 'manual' | string;
  courierName?: string;
  consignmentId?: string;
  trackingNumber?: string;
  trackingCode?: string;
  trackingUrl?: string;
  courierStatus?: string;
  courierEnvironment?: 'sandbox' | 'live';
  courierBookedAt?: string;
  courierStatusUpdatedAt?: string;
  sourceProject?: string;
  orderSourceVerifiedBy?: string;
  sourceVerifiedAt?: string;
  isCustomOrder?: boolean;
  adminInternalNotes?: string;
  settledAt?: string;
  settlementTransactionId?: string;
  /** Amount of unpaid courier delivery charge deducted from gross profit upon delivery settlement */
  deliveryChargeDeductedFromProfitBdt?: number;
  /** Amount of prior outstanding return liability offset from profit upon delivery settlement */
  returnLiabilityOffsetBdt?: number;
  /** Net profit credited to the reseller's available wallet balance upon delivery settlement */
  netProfitCreditedBdt?: number;
  /** Return fee deduction metadata when order is marked Returned */
  returnFeeDeducted?: boolean;
  returnFeeDeductedBdt?: number;
  returnFeeLiabilityCreatedBdt?: number;
  returnFeeTransactionId?: string;
  resellerUid?: string;
  resellerProfitBdt?: number;
  resellerMarginTotalBdt?: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Firestore User Profile stored at /users/{uid} (Phase 4 & Phase 6)
 */
export interface UserDeliveryProfile {
  uid: string;
  name: string;
  mobileNumber: string;
  email: string;
  photoURL: string;
  role: 'user' | 'admin';
  accountType: AccountType;
  registrationMethod: RegistrationMethod;
  emailVerified: boolean;
  accountStatus: AccountStatus;
  suspensionReason?: string;
  statusUpdatedBy?: string;
  statusUpdatedAt?: string;
  address: string;
  district: string;
  area: string;
  pageName: string;
  preferredLanguage: PreferredLanguage;
  createdAt: string;
  updatedAt: string;
  /** Legacy compatibility fields */
  displayName: string;
  phone: string;
  defaultDistrict: string;
  defaultArea: string;
  defaultAddress: string;
  /** Phase 8 — Referral Code & 5-Generation Parent Relationship */
  referralCode?: string;
  referredByUid?: string | null;
  referredByCode?: string | null;
  referralAssignedAt?: string | null;
}

export interface PendingOrderIntent {
  product: ProductItem;
  selectedColor: string;
  selectedSize: string;
  quantity: number;
  selectedVariantImage?: string;
  colorQuantities?: Record<string, number>;
  variantItems?: OrderCartItem[];
  sourceProject?:
    | 'all_products'
    | 'new_products'
    | 'boosting_products'
    | 'search_products'
    | 'top_selling'
    | 'customizable_products';
  isCustomOrder?: boolean;
  customText?: string;
  customDesignDataUrl?: string;
}

/**
 * Phase 5 — Reseller Dashboard, Wallet, Ledger, Withdrawal & Support Contracts
 */
export type ResellerDashboardTabId =
  | 'overview'
  | 'new_orders'
  | 'processing_orders'
  | 'shipped_orders'
  | 'completed_orders'
  | 'cancelled_orders'
  | 'returned_orders'
  | 'earnings_transactions'
  | 'withdraw_money'
  | 'deposit_balance'
  | 'my_job_posts'
  | 'support';

export interface ResellerWalletRecord {
  resellerUid: string;
  ownerUid?: string;
  availableBalanceBdt: number;
  pendingProfitBdt?: number;
  settledProfitBdt?: number;
  totalCreditedEarningsBdt: number;
  reservedWithdrawalBdt: number;
  totalWithdrawnBdt: number;
  totalAdjustedBdt: number;
  outstandingReturnChargesBdt?: number;
  totalReturnChargesBdt?: number;
  totalDeliveryRefundsBdt?: number;
  totalDepositsBdt?: number;
  lastDeliveryRefundOrderId?: string;
  lastMobileRechargeOrderId?: string;
  lastStgOrderId?: string;
  lastOrderPaymentTxnId?: string;
  currency: 'BDT';
  updatedAt: string;
  /** Indicates whether an authoritative wallet document exists in Firestore */
  hasWalletDocument: boolean;
}

export type WalletTransactionType =
  | 'order_earnings_credit'
  | 'withdrawal_request'
  | 'withdrawal_completed'
  | 'authorized_reversal'
  | 'authorized_adjustment'
  | 'delivery_charge_refund'
  | 'return_charge'
  | 'admin_manual_adjustment'
  | 'order_delivery_payment'
  | 'order_full_payment'
  | 'order_partial_payment'
  | 'wallet_deposit'
  | 'referral_commission_credit'
  | 'referral_commission_reversal'
  | 'mobile_recharge_payment_reserve'
  | 'mobile_recharge_payment_finalize'
  | 'mobile_recharge_refund'
  | 'mobile_recharge_commission_credit'
  | 'mobile_recharge_commission_reversal'
  | 'franchising_order_payment'
  | 'franchising_order_finalize'
  | 'franchising_order_refund'
  | 'stg_order_payment'
  | 'stg_order_refund'
  | 'micro_job_reward'
  | string;

export type WalletTransactionDirection = 'credit' | 'debit';
export type WalletTransactionStatus = 'completed' | 'reserved' | 'reversed' | 'pending_offset';

export interface WalletTransactionRecord {
  transactionId: string;
  resellerUid: string;
  orderId: string;
  withdrawalRequestId: string;
  type: WalletTransactionType;
  direction: WalletTransactionDirection;
  amount: number;
  balanceAfterBdt: number;
  currency: 'BDT';
  status: WalletTransactionStatus;
  description: string;
  processedBy: string;
  idempotencyKey: string;
  referralGeneration?: 1 | 2 | 3 | 4 | 5;
  referredResellerUid?: string;
  commissionSource?: string;
  commissionPercentage?: number;
  createdAt: string;
  updatedAt: string;
}

export type WithdrawalPaymentMethod = 'bkash' | 'nagad' | 'rocket' | 'bank';

export type DepositPaymentAccountType = 'personal' | 'merchant' | 'agent';

export interface DepositPaymentMethodConfig {
  id: string;
  method: WithdrawalPaymentMethod;
  methodKey?: WithdrawalPaymentMethod;
  name: string;
  nameBn?: string;
  labelBn?: string;
  receivingNumber: string;
  accountType?: DepositPaymentAccountType;
  enabled: boolean;
  instructionsBn: string;
  bankName?: string;
  bankBranch?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankRoutingNumber?: string;
  apiStatus?: 'manual' | 'api_ready';
  updatedAt: string;
  updatedBy?: string;
  updatedByEmail?: string;
}

export type WalletDepositStatus =
  | 'pending_verification'
  | 'verified'
  | 'rejected';

export interface WalletDepositRequestRecord {
  depositId: string;
  resellerUid: string;
  resellerName: string;
  resellerEmail: string;
  amountBdt: number;
  currency: 'BDT';
  paymentMethod: WithdrawalPaymentMethod | 'zinipay';
  receivingNumber?: string;
  accountType?: DepositPaymentAccountType;
  senderMobile: string;
  transactionId: string;
  note: string;
  status: WalletDepositStatus;
  debtOffsetAppliedBdt: number;
  netBalanceAddedBdt: number;
  balanceAfterBdt: number;
  adminNote: string;
  processedBy: string;
  processedByEmail?: string;
  ledgerTransactionId: string;
  verifiedOrRejectedAt: string;
  zinipayInvoiceId?: string;
  zinipayTransactionId?: string;
  zinipayPaymentMethod?: string;
  zinipayVerifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type ZiniPaySupportedMethod = 'bkash' | 'nagad' | 'rocket' | 'bangla_qr';

export type ZiniPayPaymentPurpose =
  | 'delivery_charge'
  | 'partial_50'
  | 'full_100'
  | 'wallet_deposit'
  | 'outstanding_repayment'
  | 'stg_order_payment';

export interface ZiniPayPublicConfig {
  enabled: boolean;
  walletAutoSettlementAvailable?: boolean;
  mode: 'sandbox' | 'live';
  hasApiKeyConfigured: boolean;
  connectionStatus: 'connected' | 'sandbox_ready' | 'missing_credentials' | 'failed';
  enabledMethods: ZiniPaySupportedMethod[];
  baseUrl: string;
  redirectUrl: string;
  cancelUrl: string;
  webhookUrl: string;
  updatedAt: string;
}

export interface ZiniPayInvoiceMetadata {
  paymentRef: string;
  userId: string;
  userEmail: string;
  userName: string;
  purpose: ZiniPayPaymentPurpose;
  orderId?: string;
  depositId?: string;
  expectedAmountBdt: number;
  preferredMethod?: string;
}

export interface ZiniPayInvoiceRecord {
  invoiceId: string;
  paymentRef: string;
  userId: string;
  userName: string;
  userEmail: string;
  purpose: ZiniPayPaymentPurpose;
  orderId?: string;
  depositId?: string;
  amountBdt: number;
  verifiedAmountBdt?: number;
  preferredMethod?: string;
  paymentMethod?: string;
  transactionId?: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'AMOUNT_MISMATCH';
  mode: 'sandbox' | 'live';
  paymentUrl: string;
  metadata: ZiniPayInvoiceMetadata;
  verifiedAt?: string;
  settledInFirestore?: boolean;
  settledAt?: string;
  webhookEventsCount?: number;
  verificationCount?: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ZiniPayAdminConfig extends ZiniPayPublicConfig {
  maskedApiKey: string;
  liveReady: boolean;
  statusMessageBn: string;
  recentInvoices: ZiniPayInvoiceRecord[];
}

export interface ZiniPaySandboxTestResultItem {
  id: string;
  scenario: string;
  passed: boolean;
  expected: string;
  actual: string;
  details: string;
}

export interface ZiniPaySandboxTestReport {
  executedAt: string;
  mode: 'sandbox' | 'live';
  allPassed: boolean;
  passedCount: number;
  totalCount: number;
  results: ZiniPaySandboxTestResultItem[];
}

export type WithdrawalRequestStatus =
  | 'pending'
  | 'approved'
  | 'processing'
  | 'paid'
  | 'rejected'
  | 'cancelled';

export interface WithdrawalRequestRecord {
  requestId: string;
  resellerUid: string;
  resellerName: string;
  resellerEmail: string;
  amountBdt: number;
  feeBdt: number;
  netAmountBdt: number;
  currency: 'BDT';
  paymentMethod: WithdrawalPaymentMethod;
  recipientMobile: string;
  maskedRecipientMobile: string;
  note: string;
  status: WithdrawalRequestStatus;
  adminNote: string;
  paymentReference?: string;
  processedBy: string;
  ledgerTransactionId: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  completedOrRejectedAt: string;
}

export type SupportTicketCategory =
  | 'account_problem'
  | 'payment_problem'
  | 'subscription_problem'
  | 'product_problem'
  | 'order_problem'
  | 'wallet_withdrawal_problem'
  | 'technical_problem'
  | 'order_issue'
  | 'payment_issue'
  | 'subscription_issue'
  | 'withdrawal_issue'
  | 'product_issue'
  | 'delivery_delay'
  | 'wallet_settlement'
  | 'return_dispute'
  | 'account_verification'
  | 'other';

export type SupportTicketStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_for_user'
  | 'resolved'
  | 'closed';

export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface SupportTicketMessageItem {
  messageId: string;
  senderId?: string;
  senderUid: string;
  senderName: string;
  senderRole: 'user' | 'reseller' | 'admin';
  message: string;
  attachmentUrl?: string;
  createdAt: string;
}

export interface SupportTicketRecord {
  ticketId: string;
  userId?: string;
  userName?: string;
  resellerUid: string;
  resellerName: string;
  resellerEmail: string;
  subject: string;
  category: SupportTicketCategory;
  description: string;
  orderId: string;
  attachmentUrl?: string;
  messages?: SupportTicketMessageItem[];
  status: SupportTicketStatus;
  priority?: SupportTicketPriority;
  adminReply: string;
  assignedAdminUid?: string;
  assignedAdminEmail?: string;
  repliedByUid?: string;
  lastMessageAt?: string;
  lastMessagePreview?: string;
  userUnread?: boolean;
  adminUnread?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketInternalNoteRecord {
  ticketId: string;
  internalNote: string;
  assignedStaffName: string;
  assignedStaffEmail: string;
  updatedBy: string;
  updatedAt: string;
}

export interface OrderEarningsAuditItem {
  orderId: string;
  createdAt: string;
  updatedAt: string;
  orderType?: ResellerOrderType;
  customerDeliveryChargeCollected?: boolean;
  deliveryChargePaid?: boolean;
  productNameSnapshot: string;
  quantity: number;
  basePricePerUnitBdt: number;
  sellingPricePerUnitBdt: number;
  deliveryChargeBdt: number;
  customerPayableTotalBdt: number;
  grossMarginBdt: number;
  deliveryChargeDeductedFromProfitBdt?: number;
  returnLiabilityOffsetBdt?: number;
  netProfitCreditedBdt?: number;
  status: OrderLifecycleStatus;
  returnRequestStatus: RequestApprovalStatus;
  isCreditedInLedger: boolean;
  creditedAmountBdt: number;
  ledgerTransactionId: string | null;
  settlementState:
    | 'settled_credited'
    | 'awaiting_settlement'
    | 'return_pending_hold'
    | 'in_pipeline_not_payable'
    | 'ineligible_cancelled_or_returned'
    | 'zero_margin';
  settlementExplanationBn: string;
}

export interface ResellerDashboardSummary {
  totalOrdersCount: number;
  newPendingOrdersCount: number;
  processingOrdersCount: number;
  shippedOrdersCount: number;
  deliveredOrdersCount: number;
  cancelledOrdersCount: number;
  returnedOrdersCount: number;
  availableWalletBalanceBdt: number;
  totalConfirmedEarningsBdt: number;
  pendingSettlementAmountBdt: number;
  inFlightPipelineMarginBdt: number;
  reservedWithdrawalAmountBdt: number;
  totalWithdrawnPaidBdt: number;
  netAdjustmentsBdt: number;
  orderEarningsAudit: OrderEarningsAuditItem[];
}

/**
 * Phase 6 — Admin Panel, Moderation, Site Content & Audit Log Contracts
 */
export type AdminTabId =
  | 'overview'
  | 'users'
  | 'products'
  | 'homepage_banners'
  | 'notices'
  | 'orders'
  | 'api_integrations'
  | 'payment_gateways'
  | 'deposit_management'
  | 'delivery_settings'
  | 'withdrawals'
  | 'ai_agent_subscriptions'
  | 'support_download_settings'
  | 'reviews'
  | 'support_tickets'
  | 'policies_company'
  | 'referral_settings'
  | 'freelancing_management'
  | 'franchising_management'
  | 'mobile_recharge_management'
  | 'sales_guide_management'
  | 'learning_video_management'
  | 'stg_management'
  | 'ecommerce_website_management'
  | 'drive_management'
  | 'job_post_micro_job_management'
  | 'micro_job_task_verification'
  | 'project_availability'
  | 'community_support_management'
  | 'audit_logs';

export type CommunityOptionId =
  | 'telegram'
  | 'facebook'
  | 'whatsapp'
  | 'youtube'
  | 'official_support';

export interface CommunitySupportOptionConfig {
  id: CommunityOptionId;
  labelBn: string;
  labelEn: string;
  enabled: boolean;
  order: number;
  url: string;
  phoneNumber: string;
}

export interface CommunitySupportSettings {
  docId: string;
  items: CommunitySupportOptionConfig[];
  updatedBy: string;
  updatedAt: string;
}

export type ReviewModerationStatus = 'pending' | 'approved' | 'rejected' | 'hidden';

export interface ReviewRecord {
  reviewId: string;
  authorUid: string;
  authorName: string;
  authorEmail: string;
  productId: string;
  productName: string;
  orderId: string;
  rating: number;
  comment: string;
  isVerifiedPurchase: boolean;
  moderationStatus: ReviewModerationStatus;
  moderationNote: string;
  moderatedBy: string;
  moderatedAt: string;
  isReported?: boolean;
  reportReason?: string;
  reportedByUid?: string;
  reportedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyRevisionHistoryItem {
  revisionNumber: number;
  summaryBn: string;
  adminUid: string;
  adminEmail: string;
  timestamp: string;
}

export interface SiteContentRecord {
  docId: string;
  siteName?: string;
  siteLogoUrl?: string;
  aboutUsTitleBn: string;
  aboutUsBodyBn: string;
  deliveryPolicyBn: string;
  cancellationPolicyBn: string;
  returnPolicyBn: string;
  privacyPolicyBn: string;
  termsAndConditionsBn: string;
  reviewPolicyBn?: string;
  contactPhone: string;
  contactEmail: string;
  businessHoursBn: string;
  supportInstructionsBn: string;
  facebookUrl: string;
  whatsappNumber: string;
  youtubeUrl: string;
  defaultLanguage?: 'bn' | 'en';
  enableLanguageToggle?: boolean;
  showHeroBanner: boolean;
  showScrollingNoticeBar: boolean;
  showCategoryBar: boolean;
  showFeaturedSection: boolean;
  enabledCategories: Exclude<ProductCategory, 'All'>[];
  isPublished: boolean;
  revisionCount: number;
  lastRevisionSummary: string;
  revisionHistoryJson: string;
  updatedBy: string;
  updatedAt: string;
}

export interface AdminAuditLogRecord {
  logId: string;
  actionType: string;
  adminUid: string;
  adminEmail: string;
  targetCollection: string;
  targetId: string;
  summaryBn: string;
  detailsJson: string;
  createdAt: string;
}

export interface AdminAuthorizationState {
  isAuthorizedAdmin: boolean;
  isCheckingAdmin: boolean;
  verificationMethod: 'custom_claim' | 'bootstrapped_email' | 'admins_collection' | 'none';
  adminUid: string | null;
  adminEmail: string | null;
}

/**
 * Phase 7 — AI Agent Subscription Plans, Payment Verification & Credit Allocation Contracts
 */
export type AiAgentPlanId = 'lite' | 'starter' | 'professional' | 'enterprise';

export type AiAgentPaymentMethod = 'bkash' | 'nagad';

export type AiAgentPaymentVerificationStatus =
  | 'pending_verification'
  | 'approved'
  | 'rejected';

export type AiAgentSubscriptionStatus = 'active' | 'expired' | 'cancelled';

export interface AiAgentSubscriptionPlan {
  planId: AiAgentPlanId;
  nameEn: string;
  nameBn: string;
  monthlyPriceBdt: number;
  originalPriceBdt: number;
  savingsBdt: number;
  credits: number;
  productUploadLimit: number;
  supportFeatures: string[];
  isMostPopular: boolean;
  isActive: boolean;
  orderIndex: number;
  updatedBy?: string;
  updatedAt: string;
}

export interface AiAgentPaymentConfig {
  docId: string;
  bkashMerchantNumber: string;
  nagadMerchantNumber: string;
  paymentInstructionsBn: string;
  paymentInstructionsEn: string;
  updatedBy: string;
  updatedAt: string;
}

export interface AiAgentPaymentRequestRecord {
  paymentId: string;
  userId: string;
  userName: string;
  userEmail: string;
  userMobile: string;
  planId: AiAgentPlanId;
  planName: string;
  amountBdt: number;
  originalPriceBdt: number;
  savingsBdt: number;
  creditsToGrant: number;
  productUploadLimitToGrant: number;
  supportFeaturesSnapshot: string[];
  paymentMethod: AiAgentPaymentMethod;
  merchantNumberUsed: string;
  senderMobileNumber: string;
  transactionId: string;
  normalizedTransactionId: string;
  paymentProofUrl: string;
  status: AiAgentPaymentVerificationStatus;
  rejectionReason: string;
  adminNote: string;
  verifiedByUid: string;
  verifiedByEmail: string;
  verifiedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiAgentUserSubscriptionRecord {
  userId: string;
  userName: string;
  userEmail: string;
  planId: AiAgentPlanId;
  planName: string;
  monthlyPriceBdt: number;
  status: AiAgentSubscriptionStatus;
  availableCredits: number;
  totalAllocatedCredits: number;
  usedCredits: number;
  productUploadLimit: number;
  usedProductUploads: number;
  supportFeatures: string[];
  lastApprovedPaymentId: string;
  lastTransactionId: string;
  startedAt: string;
  expiresAt: string;
  activatedByUid: string;
  activatedByEmail: string;
  updatedAt: string;
}

/**
 * Phase 8 — Referral Code System, 5-Generation Tree, Commission Ledger & My Network Contracts
 */
export type ReferralGenerationNumber = 1 | 2 | 3 | 4 | 5;

export type ReferralCommissionCalculationBase =
  | 'unconfirmed_pending_approval'
  | 'reseller_net_profit_excluding_delivery'
  | 'product_gross_margin_excluding_delivery';

export interface ReferralGenerationSettingItem {
  generation: ReferralGenerationNumber;
  percentage: number;
  enabled: boolean;
}

export interface ReferralCommissionSettings {
  docId: 'config';
  enabled: boolean;
  generations: Record<ReferralGenerationNumber, ReferralGenerationSettingItem>;
  calculationBase: ReferralCommissionCalculationBase;
  businessOwnerApprovedCalculationBase: boolean;
  bangladeshComplianceApprovedByOwner: boolean;
  payoutsEnabled: boolean;
  maxSingleGenerationPercentage: number;
  maxTotalCommissionPercentage: number;
  updatedByUid: string;
  updatedByEmail: string;
  updatedAt: string;
}

export type ReferralCommissionLedgerStatus =
  | 'completed'
  | 'reversed'
  | 'skipped_payouts_disabled'
  | 'pending_reconciliation'
  | 'pending_admin_review';

export interface ReferralCommissionRecord {
  commissionId: string;
  beneficiaryUid: string;
  referredResellerUid: string;
  generation: ReferralGenerationNumber;
  orderId: string;
  eligibleCommissionBaseBdt: number;
  commissionPercentage: number;
  commissionAmountBdt: number;
  calculationBaseSnapshot: ReferralCommissionCalculationBase;
  status: ReferralCommissionLedgerStatus;
  walletTransactionId?: string;
  reversalReference?: string;
  reversedAt?: string;
  reversalReason?: string;
  reviewReason?: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkMemberPublicItem {
  displayName: string;
  generation: ReferralGenerationNumber;
  joinedAt: string;
  accountStatus: AccountStatus;
}

export interface MyNetworkSummaryResponse {
  uid: string;
  referralCode: string;
  referredByCode: string | null;
  totalNetworkMembers: number;
  directReferrals: number;
  generationCounts: Record<ReferralGenerationNumber, number>;
  selectedGeneration: ReferralGenerationNumber;
  members: NetworkMemberPublicItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalItemsInGeneration: number;
    totalPages: number;
  };
}

/**
 * PHASE 1 — Franchising & Franchising Management Contracts
 */
export type FranchisingItemAvailability = 'available' | 'limited' | 'unavailable';
export type FranchisingPublicationStatus = 'published' | 'draft';
export type FranchisingOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'completed'
  | 'cancelled';

export type FranchisingCategoryBannerActionType =
  | 'none'
  | 'category'
  | 'item'
  | 'route'
  | 'external_url'
  | 'url';

export interface FranchisingCategoryBanner {
  enabled: boolean;
  imageUrl: string;
  title?: string;
  titleBn?: string;
  titleEn?: string;
  subtitle?: string;
  subtitleBn?: string;
  actionType?: FranchisingCategoryBannerActionType;
  actionTarget?: string;
  ctaLabel?: string;
  ctaLabelBn?: string;
  openInNewTab?: boolean;
  updatedAt?: string;
  updatedByEmail?: string;
}

export interface FranchisingCategory {
  categoryId: string;
  nameBn: string;
  nameEn: string;
  slug: string;
  description: string;
  orderIndex: number;
  enabled: boolean;
  banner?: FranchisingCategoryBanner;
  createdByEmail?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FranchisingPackageOption {
  packageId: string;
  label: string;
  durationLabel?: string;
  durationOrUnit?: string;
  regularPriceBdt?: number;
  sellingPriceBdt?: number;
  resellerPriceBdt: number;
  enabled: boolean;
}

export interface FranchisingItem {
  itemId: string;
  categoryId: string;
  categoryName: string;
  name: string;
  shortDescription: string;
  description: string;
  imageUrl: string;
  galleryUrls?: string[];
  packages?: FranchisingPackageOption[];
  regularPriceBdt: number;
  sellingPriceBdt?: number;
  resellerPriceBdt: number;
  availabilityStatus: FranchisingItemAvailability;
  enabled: boolean;
  publicationStatus: FranchisingPublicationStatus;
  displayOrder?: number;
  featured?: boolean;
  deliveryNote?: string;
  fulfillmentInstructions?: string;
  createdByUid: string;
  createdByEmail: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Admin-only sensitive Franchising supplier & cost record (`franchisingPrivateSecrets/{itemId}`).
 * Never exposed to resellers or customers.
 */
export interface FranchisingPrivateSecret {
  itemId: string;
  purchasePriceBdt: number;
  supplierName?: string;
  supplierCredentialsNote?: string;
  internalFulfillmentNote?: string;
  updatedByEmail?: string;
  updatedAt: string;
}

export interface FranchisingOrderStatusEvent {
  eventId: string;
  previousStatus?: FranchisingOrderStatus;
  status: FranchisingOrderStatus;
  note: string;
  customerNote?: string;
  reason?: string;
  updatedByUid?: string;
  updatedByEmail: string;
  updatedAt: string;
}

export type FranchisingOrderPaymentMethod = 'manual_reference' | 'wallet';
export type FranchisingOrderPaymentStatus =
  | 'pending_verification'
  | 'wallet_reserved'
  | 'wallet_finalized'
  | 'wallet_refunded';

export interface FranchisingOrderRecord {
  orderId: string;
  itemId: string;
  itemName: string;
  categoryId: string;
  categoryName: string;
  imageUrl: string;
  selectedPackageId?: string;
  selectedPackageLabel?: string;
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  customerName: string;
  customerPhone: string;
  targetUrlOrAccount: string;
  customerNotes: string;
  paymentReference: string;
  paymentMethod?: FranchisingOrderPaymentMethod;
  paymentStatus?: FranchisingOrderPaymentStatus;
  walletHoldTxnId?: string;
  walletFinalizeTxnId?: string;
  walletRefundTxnId?: string;
  fulfillmentVerified?: boolean;
  fulfillmentReference?: string;
  fulfilledAt?: string;
  fulfilledByEmail?: string;
  quantity: number;
  regularPriceBdt: number;
  resellerUnitPriceBdt: number;
  totalAmountBdt: number;
  status: FranchisingOrderStatus;
  adminNote: string;
  customerUpdateNote?: string;
  cancelReason?: string;
  statusHistory: FranchisingOrderStatusEvent[];
  idempotencyKey: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FranchisingOrderInternalNoteEntry {
  noteId: string;
  note: string;
  updatedByUid?: string;
  updatedByEmail: string;
  updatedAt: string;
}

/**
 * Admin-only sensitive internal order notes (`franchisingOrderInternalNotes/{orderId}`).
 * Never exposed to customers or resellers.
 */
export interface FranchisingOrderInternalNoteRecord {
  orderId: string;
  internalNote: string;
  notesHistory?: FranchisingOrderInternalNoteEntry[];
  updatedByUid?: string;
  updatedByEmail: string;
  updatedAt: string;
}

/**
 * Freelancing Hub & Freelancing Management Contracts
 */
export type FreelancingItemAvailability = FranchisingItemAvailability;
export type FreelancingPublicationStatus = FranchisingPublicationStatus;
export type FreelancingOrderStatus = FranchisingOrderStatus;
export type FreelancingCategoryBannerActionType = FranchisingCategoryBannerActionType;
export type FreelancingCategoryBanner = FranchisingCategoryBanner;
export type FreelancingCategory = FranchisingCategory;
export type FreelancingPackageOption = FranchisingPackageOption;
export type FreelancingItem = FranchisingItem;
export type FreelancingPrivateSecret = FranchisingPrivateSecret;
export type FreelancingOrderStatusEvent = FranchisingOrderStatusEvent;
export type FreelancingOrderPaymentMethod = FranchisingOrderPaymentMethod;
export type FreelancingOrderPaymentStatus = FranchisingOrderPaymentStatus;
export type FreelancingOrderRecord = FranchisingOrderRecord;
export type FreelancingOrderInternalNoteEntry = FranchisingOrderInternalNoteEntry;
export type FreelancingOrderInternalNoteRecord = FranchisingOrderInternalNoteRecord;

/**
 * PHASE 2 — Mobile Recharge & Recharge Management Contracts
 */
export type MobileRechargeOperatingMode = 'manual' | 'automatic';

export type MobileRechargeOperatorId =
  | 'gp'
  | 'robi'
  | 'airtel'
  | 'banglalink'
  | 'teletalk';

export type MobileRechargeType = 'prepaid' | 'postpaid';

export type MobileRechargeOrderStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'successful'
  | 'failed'
  | 'cancelled'
  | 'refunded';

export type MobileRechargeApiConnectionStatus =
  | 'not_configured'
  | 'credentials_saved'
  | 'connected'
  | 'failed'
  | 'disabled';

export interface MobileRechargeOperatorConfig {
  operatorId: MobileRechargeOperatorId;
  nameEn: string;
  nameBn: string;
  shortCode: string;
  aliases?: string[];
  enabled: boolean;
  availabilityStatus: 'available' | 'unavailable';
  minAmountBdt: number;
  maxAmountBdt: number | null;
  supportedTypes: MobileRechargeType[];
  apiOperatorCode: string;
  apiEndpointOverride: string;
  updatedAt: string;
  updatedByEmail?: string;
}

export interface MobileRechargeCommissionSettings {
  enabled: boolean;
  defaultPercentage: number;
  appliesToAllEnabledOperators: boolean;
  appliesToNewOrdersOnly: boolean;
  updatedAt: string;
  updatedByEmail?: string;
}

export interface MobileRechargePromotionalBanner {
  enabled: boolean;
  titleBn: string;
  subtitleBn: string;
  badgeBn: string;
  imageUrl: string;
  useGradient: boolean;
  updatedAt: string;
  updatedByEmail?: string;
}

export interface MobileRechargeOfferRecord {
  offerId: string;
  title: string;
  operatorId: 'all' | MobileRechargeOperatorId;
  amountBdt: number | null;
  minAmountBdt: number | null;
  maxAmountBdt: number | null;
  benefitDescription: string;
  validityText: string;
  expiresAt: string;
  imageUrl: string;
  status: 'active' | 'expired';
  publicationStatus: 'published' | 'draft';
  createdAt: string;
  updatedAt: string;
  updatedByEmail?: string;
}

export interface MobileRechargeSettingsRecord {
  docId: 'config';
  operationMode: MobileRechargeOperatingMode;
  commission: MobileRechargeCommissionSettings;
  operators: Record<MobileRechargeOperatorId, MobileRechargeOperatorConfig>;
  banner?: MobileRechargePromotionalBanner;
  apiConfigured: boolean;
  apiEnabled: boolean;
  apiMode: 'sandbox' | 'live';
  apiConnectionStatus: MobileRechargeApiConnectionStatus;
  updatedAt: string;
  updatedByEmail?: string;
}

export interface MobileRechargePublicConfig {
  operationMode: MobileRechargeOperatingMode;
  isManualModeAvailable: boolean;
  apiConfigured: boolean;
  apiEnabled: boolean;
  isApiReady: boolean;
  apiMode: 'sandbox' | 'live';
  apiConnectionStatus: MobileRechargeApiConnectionStatus;
  unavailableMessageEn: string;
  unavailableMessageBn: string;
  commission: MobileRechargeCommissionSettings;
  operators: MobileRechargeOperatorConfig[];
  banner?: MobileRechargePromotionalBanner;
  offers?: MobileRechargeOfferRecord[];
  updatedAt: string;
}

export type MobileRechargeAuthType =
  | 'header_key'
  | 'bearer_token'
  | 'basic_auth'
  | 'body_credentials';

/**
 * Admin-only NON-SECRET API metadata (actual secrets are never stored in Firestore or returned to browser)
 */
export interface MobileRechargeApiPublicMetadata {
  docId: 'config';
  providerName: string;
  baseUrl: string;
  endpointPath: string;
  apiVersion: string;
  mode: 'sandbox' | 'live';
  authType?: MobileRechargeAuthType;
  authHeaderName?: string;
  enabled: boolean;
  connectionStatus: MobileRechargeApiConnectionStatus;
  lastConnectionTestAt: string;
  lastConnectionTestOk: boolean;
  lastConnectionTestMessage: string;
  hasApiKey: boolean;
  hasApiSecret: boolean;
  hasUsername: boolean;
  maskedApiKey: string;
  maskedApiSecret: string;
  maskedUsername: string;
  operatorMappings: Record<
    MobileRechargeOperatorId,
    {
      apiOperatorCode: string;
      endpointPathOverride: string;
    }
  >;
  updatedAt: string;
  updatedByEmail: string;
}

export interface MobileRechargeOrderStatusEvent {
  eventId: string;
  status: MobileRechargeOrderStatus;
  note: string;
  actorRole: 'reseller' | 'provider' | 'admin' | 'system';
  actorUid?: string;
  actorEmail?: string;
  createdAt: string;
}

export interface MobileRechargeOrderRecord {
  orderId: string;
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  operatorId: MobileRechargeOperatorId;
  operatorNameEn: string;
  operatorNameBn: string;
  mobileNumber: string;
  maskedMobileNumber: string;
  rechargeType: MobileRechargeType;
  amountBdt: number;
  fulfillmentMode: MobileRechargeOperatingMode;
  commissionRatePercentSnapshot: number;
  commissionAmountBdt: number;
  commissionEligible: boolean;
  commissionCredited: boolean;
  commissionWalletTxnId: string;
  commissionCreditedAt: string;
  commissionReversed: boolean;
  commissionReversalTxnId: string;
  commissionReversedAt: string;
  commissionStatus?: 'unpaid' | 'credited' | 'reversed';
  walletPaymentStatus?: 'reserved' | 'finalized' | 'refunded' | 'not_applicable';
  walletHoldTxnId?: string;
  walletFinalizeTxnId?: string;
  walletRefundTxnId?: string;
  walletBalanceBeforeBdt?: number;
  walletBalanceAfterHoldBdt?: number;
  walletSyncStatus: 'not_applicable' | 'pending_firestore_sync' | 'synced';
  status: MobileRechargeOrderStatus;
  providerNameSnapshot: string;
  providerTransactionId: string;
  providerResponseStatus: string;
  providerResponseMessage: string;
  providerResponseVerified: boolean;
  apiModeSnapshot: 'sandbox' | 'live';
  completedByAdminUid?: string;
  completedByAdminEmail?: string;
  completedAt?: string;
  failureOrCancelReason?: string;
  idempotencyKey: string;
  statusHistory: MobileRechargeOrderStatusEvent[];
  adminNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface MobileRechargeAuditLogRecord {
  logId: string;
  actionType: string;
  actorUid: string;
  actorEmail: string;
  targetType: 'mode' | 'operators' | 'commission' | 'api_config' | 'api_test' | 'order' | 'banner' | 'offer';
  targetId: string;
  summary: string;
  detailsJson: string;
  createdAt: string;
}

/**
 * Sales Guide — Strict Text-Only Learning Library & UID-Isolated Progress Contracts
 */
export type SalesGuideCategoryId =
  | 'organic-marketing'
  | 'facebook-page'
  | 'facebook-group'
  | 'paid-marketing'
  | 'facebook-ads'
  | 'boosting-strategy'
  | 'content-caption'
  | 'customer-communication'
  | 'order-conversion'
  | 'increasing-sales';

export type SalesGuideDifficulty = 'beginner' | 'intermediate' | 'advanced';

export interface SalesGuideCategoryInfo {
  id: SalesGuideCategoryId;
  orderNumber: string; // '01' .. '10'
  sortOrder?: number;
  titleBn: string;
  shortTitleBn?: string;
  titleEn: string;
  taglineBn: string;
  updatedAt?: string;
  updatedByEmail?: string;
}

export interface SalesGuideExampleItem {
  title: string;
  scenario: string;
  breakdown: string;
}

export interface SalesGuideMistakeItem {
  mistake: string;
  solution: string;
}

export interface SalesGuideTemplateItem {
  label: string;
  content: string;
  situationName?: string;
  whenToUse?: string;
  customerPrompt?: string;
  afterSending?: string;
  ifPositive?: string;
  ifObjection?: string;
}

export interface SalesGuideConversationTurn {
  speaker: 'customer' | 'reseller';
  message: string;
  note?: string;
}

export interface SalesGuideConversationScenario {
  scenarioTitle: string;
  context?: string;
  turns: SalesGuideConversationTurn[];
  outcomeNote?: string;
}

export interface SalesGuideTableRow {
  cells: string[];
}

export interface SalesGuideTableData {
  caption: string;
  headers: string[];
  rows: SalesGuideTableRow[];
}

export interface SalesGuideLessonRecord {
  lessonId: string;
  categoryId: SalesGuideCategoryId;
  title: string;
  learningObjective?: string;
  difficulty: SalesGuideDifficulty;
  readingTimeMinutes: number;
  orderIndex: number;
  publicationStatus: 'published' | 'draft';
  featured: boolean;
  introduction: string;
  whyImportant: string;
  steps: string[];
  examples: SalesGuideExampleItem[];
  commonMistakes: SalesGuideMistakeItem[];
  templates: SalesGuideTemplateItem[];
  conversations?: SalesGuideConversationScenario[];
  comparisonTable?: SalesGuideTableData | null;
  practicalTips: string[];
  summary: string;
  actionChecklist?: string[];
  actionTask: string;
  isStarterSeed?: boolean;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SalesGuideLearningProgressRecord {
  uid: string;
  completedLessonIds: string[];
  savedLessonIds: string[];
  lastLessonId: string;
  lastCategoryId: SalesGuideCategoryId | '';
  updatedAt: string;
}

/**
 * Learning Video Management — Admin & User Website Real-Time Video Library Contracts
 */
export interface LearningVideoCategoryRecord {
  categoryId: string;
  name: string;
  description?: string;
  displayOrder: number;
  isActive: boolean;
  isStarterSeed?: boolean;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LearningVideoTimestampItem {
  time: string;
  label: string;
}

export interface LearningVideoRecord {
  videoId: string;
  title: string;
  categoryId: string;
  categoryName: string;
  videoUrl: string;
  embedUrl: string;
  embedType: 'youtube' | 'vimeo' | 'direct_video' | 'embed_iframe';
  thumbnailUrl?: string;
  description?: string;
  duration?: string;
  keyTimestamps?: LearningVideoTimestampItem[];
  displayOrder: number;
  publicationStatus: 'published' | 'unpublished';
  isStarterSeed?: boolean;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * STG — Unified Management System Contracts (STG Regular, STG মাসের বাজার, STG Wholesale)
 */
export type StgProjectId = 'stg_regular' | 'stg_monthly_bazar' | 'stg_wholesale';

export interface StgProjectToggleMap {
  stg_regular: boolean;
  stg_monthly_bazar: boolean;
  stg_wholesale: boolean;
}

export interface StgCategoryRecord {
  categoryId: string;
  name: string;
  nameBn?: string;
  imageUrl: string;
  borderColorHex?: string;
  bgTintHex?: string;
  displayOrder: number;
  isActive: boolean;
  enabledProjects: StgProjectToggleMap;
  isStarterSeed?: boolean;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StgProductImageMeta {
  url: string;
  storagePath?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
}

export interface StgProductRecord {
  productId: string;
  name: string;
  images: string[];
  mainImage: string;
  imageMetadata?: StgProductImageMeta[];
  description: string;
  mainPriceBdt: number;
  regularDiscountPercent?: number;
  monthlyDiscountPercent?: number;
  retailPriceBdt?: number;
  shopkeeperPriceBdt?: number;
  wholesaleRateBdt?: number;
  wholesaleCommissionPercent?: number;
  categoryId: string;
  categoryName: string;
  weightOrQuantity: string;
  stockQuantity: number;
  isActive: boolean;
  enabledProjects: StgProjectToggleMap;
  displayOrder: number;
  isStarterSeed?: boolean;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StgBannerRecord {
  bannerId: string;
  projectId: StgProjectId;
  titleBn: string;
  subtitleBn: string;
  badgeTextBn: string;
  bulletLinesBn: string[];
  imageUrl?: string;
  storagePath?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  themeStyle: 'purple_monthly' | 'amber_wholesale' | 'red_regular';
  displayOrder: number;
  isActive: boolean;
  isStarterSeed?: boolean;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export type StgOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface StgOrderItemSnapshot {
  productId: string;
  productName: string;
  imageUrl: string;
  categoryId: string;
  categoryName: string;
  weightOrQuantity: string;
  quantity: number;
  unitMainPriceBdt: number;
  unitDiscountRatePercent?: number;
  unitDiscountAmountBdt: number;
  unitFinalPayablePriceBdt: number;
  lineMainPriceTotalBdt: number;
  lineDiscountTotalBdt: number;
  lineFinalPayableTotalBdt: number;
  lineWholesaleBonusProductValueBdt: number;
}

export type StgOrderMode = 'for_customer' | 'for_self';

export type StgPaymentOption = 'advance_10' | 'full_payment';

export type StgPaymentMethod = 'reseller_wallet' | 'zinipay' | 'legacy_cod';

export type StgPaymentStatus = 'pending' | 'partially_paid' | 'paid' | 'failed';

export interface StgPaymentSourceEntry {
  method: StgPaymentMethod;
  labelBn: string;
  amountBdt: number;
  referenceId?: string;
}

export interface StgProjectControlConfig {
  enabled: boolean;
  maintenanceTitleBn: string;
  maintenanceMessageBn: string;
  updatedAt?: string;
  updatedByEmail?: string;
}

export interface StgSettingsRecord {
  settingId: 'global';
  deliveryChargeBdt: number;
  projectControls?: Record<StgProjectId, StgProjectControlConfig>;
  updatedByUid?: string;
  updatedByEmail?: string;
  updatedAt: string;
}

export type StgWholesaleCommissionStatus =
  | 'pending'
  | 'eligible'
  | 'calculated'
  | 'fulfilled';

export type StgWholesaleFulfilmentStatus =
  | 'awaiting_order_completion'
  | 'ready_to_fulfill'
  | 'fulfilled';

export interface StgWholesaleCommissionRecord {
  commissionId: string;
  orderId: string;
  memoSerialNumber?: string;
  projectId: 'stg_wholesale';
  resellerUid: string;
  resellerName: string;
  resellerPhone: string;
  orderDate: string;
  wholesaleSubtotalBdt: number;
  commissionPercent: number;
  extraProductValueBdt: number;
  orderCompletedAt?: string;
  commissionStatus: StgWholesaleCommissionStatus;
  fulfilmentStatus: StgWholesaleFulfilmentStatus;
  adminNote?: string;
  fulfilledAt?: string;
  fulfilledByUid?: string;
  fulfilledByEmail?: string;
  isCashCommission: false;
  createdAt: string;
  updatedAt: string;
}

export interface StgOrderRecord {
  orderId: string;
  memoSerialNumber?: string;
  projectId: StgProjectId;
  projectNameBn: string;
  orderTypeLabelBn: string;
  orderMode?: StgOrderMode;
  customerUid: string;
  resellerName?: string;
  resellerPhone?: string;
  customerName: string;
  customerPhone: string;
  alternatePhone?: string;
  customerEmail?: string;
  deliveryAddress: string;
  district?: string;
  notes?: string;
  items: StgOrderItemSnapshot[];
  totalQuantity: number;
  totalMainPriceBdt: number;
  discountRatePercent: number;
  discountAmountBdt: number;
  wholesaleBonusRatePercent: number;
  wholesaleBonusProductValueBdt: number;
  totalReceivableProductValueBdt: number;
  deliveryChargeBdt?: number;
  finalPayableAmountBdt: number;
  paymentOption?: StgPaymentOption;
  paymentMethod?: StgPaymentMethod;
  paymentMethodLabelBn?: string;
  paymentSources?: StgPaymentSourceEntry[];
  paymentStatus?: StgPaymentStatus;
  advancePaidBdt?: number;
  remainingCollectionBdt?: number;
  deliveryChargeCollectionTiming?: 'paid_now' | 'with_courier_cod';
  paymentTransactionId?: string;
  zinipayInvoiceId?: string;
  idempotencyKey?: string;
  status: StgOrderStatus;
  courierName?: string;
  courierTrackingUrl?: string;
  courierTrackingId?: string;
  courierBookingDate?: string;
  courierStatus?: string;
  courierUpdatedAt?: string;
  adminNote?: string;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export type DriveOfferCategory = 'bundle' | 'internet' | 'minute';

export type DriveOfferSimType = 'prepaid' | 'postpaid' | 'both';

export type DriveOrderSimSelection = 'prepaid' | 'postpaid';

export type DriveOrderStatus =
  | 'Pending'
  | 'Processing'
  | 'Completed'
  | 'Failed'
  | 'Cancelled';

export type DrivePaymentMethod =
  | 'platform_wallet_request'
  | 'manual_bkash'
  | 'manual_nagad'
  | 'manual_rocket';

export interface DriveOperatorRecord {
  operatorId: string;
  name: string;
  nameBn: string;
  shortCode: string;
  slug: string;
  logoUrl: string;
  brandColor: string;
  isActive: boolean;
  sortOrder: number;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriveOperatorSaveInput {
  operatorId?: string;
  name: string;
  nameBn?: string;
  shortCode: string;
  slug?: string;
  logoUrl?: string;
  brandColor?: string;
  isActive: boolean;
  sortOrder?: number;
}

export interface DriveOfferRecord {
  offerId: string;
  operatorId: string;
  operatorNameSnapshot: string;
  operatorLogoSnapshot: string;
  category: DriveOfferCategory;
  offerName: string;
  internetAmount: string;
  minuteAmount: string;
  smsAmount: string;
  validity: string;
  cashbackText: string;
  packageCode: string;
  sellingPriceBdt: number;
  simType: DriveOfferSimType;
  description: string;
  isActive: boolean;
  sortOrder: number;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriveOfferSaveInput {
  offerId?: string;
  operatorId: string;
  category: DriveOfferCategory;
  offerName: string;
  internetAmount?: string;
  minuteAmount?: string;
  smsAmount?: string;
  validity?: string;
  cashbackText?: string;
  packageCode?: string;
  sellingPriceBdt: number;
  simType: DriveOfferSimType;
  description?: string;
  isActive: boolean;
  sortOrder?: number;
}

export interface DriveOrderStatusHistoryEvent {
  status: DriveOrderStatus;
  previousStatus: DriveOrderStatus | 'None';
  note: string;
  changedByUid: string;
  changedByEmail: string;
  actorRole: 'user' | 'admin' | 'system';
  changedAt: string;
}

export interface DriveOrderRecord {
  orderId: string;
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  customerMobile: string;
  operatorId: string;
  operatorNameSnapshot: string;
  operatorLogoSnapshot: string;
  offerId: string;
  offerNameSnapshot: string;
  categorySnapshot: DriveOfferCategory;
  internetAmountSnapshot: string;
  minuteAmountSnapshot: string;
  smsAmountSnapshot: string;
  validitySnapshot: string;
  cashbackSnapshot: string;
  packageCodeSnapshot: string;
  descriptionSnapshot: string;
  simType: DriveOrderSimSelection;
  orderAmountBdt: number;
  paymentMethod: DrivePaymentMethod;
  paymentMethodLabelBn: string;
  paymentStatus: 'Pending' | 'Paid' | 'Failed' | 'Cancelled';
  paymentInfoSnapshot: string;
  status: DriveOrderStatus;
  statusHistory: DriveOrderStatusHistoryEvent[];
  adminNote: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriveOrderCreateInput {
  offerId: string;
  customerMobile: string;
  simType: DriveOrderSimSelection;
  paymentMethod: DrivePaymentMethod;
  paymentSenderMobile?: string;
  paymentTransactionId?: string;
  customerNote?: string;
  idempotencyKey: string;
}

export interface DriveOfferCatalogResponse {
  ok: boolean;
  operators: DriveOperatorRecord[];
  offers: DriveOfferRecord[];
  seededFallbackOperators?: boolean;
  errorCode?: string;
  messageBn?: string;
}

export interface DriveOperatorSaveResponse {
  ok: boolean;
  operator?: DriveOperatorRecord;
  errorCode?: string;
  messageBn?: string;
}

export interface DriveOfferSaveResponse {
  ok: boolean;
  offer?: DriveOfferRecord;
  errorCode?: string;
  messageBn?: string;
}

export interface DriveOrderCreateResponse {
  ok: boolean;
  deduplicated?: boolean;
  order?: DriveOrderRecord;
  errorCode?: string;
  messageBn?: string;
}

export interface DriveOrderListResponse {
  ok: boolean;
  orders: DriveOrderRecord[];
  errorCode?: string;
  messageBn?: string;
}

export interface DriveOrderStatusUpdateInput {
  orderId: string;
  status: DriveOrderStatus;
  adminNote?: string;
}

export interface DriveOrderStatusUpdateResponse {
  ok: boolean;
  order?: DriveOrderRecord;
  errorCode?: string;
  messageBn?: string;
}

export interface DriveManagementSummary {
  totalOffers: number;
  activeOffers: number;
  inactiveOffers: number;
  totalOrders: number;
  pendingOrders: number;
  processingOrders: number;
  completedOrders: number;
  failedOrders: number;
  cancelledOrders: number;
  source: 'aggregation_count' | 'live_adapter';
  computedAt: string;
}

export interface DriveManagementSummaryResponse {
  ok: boolean;
  summary?: DriveManagementSummary;
  fromCache?: boolean;
  errorCode?: string;
  messageBn?: string;
}

export interface DrivePaginatedPage<T> {
  items: T[];
  pageSize: number;
  hasMore: boolean;
  nextCursor: string | null;
  fromCache?: boolean;
  fetchedAt: string;
}

export interface DriveAdminOffersPageParams {
  pageSize?: number;
  cursor?: string | null;
  operatorId?: string;
  category?: 'all' | DriveOfferCategory;
  status?: 'all' | 'active' | 'inactive';
  forceRefresh?: boolean;
}

export interface DriveAdminOrdersPageParams {
  pageSize?: number;
  cursor?: string | null;
  status?: 'all' | DriveOrderStatus;
  operatorId?: string;
  sortDir?: 'newest' | 'oldest';
  forceRefresh?: boolean;
}

export const DRIVE_OFFER_CATEGORIES: ReadonlyArray<{
  id: DriveOfferCategory;
  labelBn: string;
  labelEn: string;
}> = [
  { id: 'bundle', labelBn: 'বান্ডেল', labelEn: 'Bundle' },
  { id: 'internet', labelBn: 'ইন্টারনেট', labelEn: 'Internet' },
  { id: 'minute', labelBn: 'মিনিট', labelEn: 'Minute' },
];

export const DRIVE_ORDER_STATUSES: readonly DriveOrderStatus[] = [
  'Pending',
  'Processing',
  'Completed',
  'Failed',
  'Cancelled',
] as const;

export const DRIVE_ORDER_STATUS_LABELS_BN: Record<DriveOrderStatus, string> = {
  Pending: 'পেন্ডিং',
  Processing: 'প্রসেসিং',
  Completed: 'সম্পন্ন',
  Failed: 'ব্যর্থ',
  Cancelled: 'বাতিল',
};

export const DRIVE_SIM_TYPE_LABELS: Record<DriveOfferSimType, string> = {
  prepaid: 'Prepaid',
  postpaid: 'Postpaid',
  both: 'Prepaid / Postpaid',
};

export const DRIVE_PAYMENT_METHOD_LABELS_BN: Record<DrivePaymentMethod, string> = {
  platform_wallet_request: 'অ্যাডমিন কনফার্মেশন / ওয়ালেট রিকোয়েস্ট',
  manual_bkash: 'বিকাশ (bKash) ম্যানুয়াল পেমেন্ট',
  manual_nagad: 'নগদ (Nagad) ম্যানুয়াল পেমেন্ট',
  manual_rocket: 'রকেট (Rocket) ম্যানুয়াল পেমেন্ট',
};

export const CANONICAL_DRIVE_OPERATORS: readonly Omit<
  DriveOperatorRecord,
  'createdAt' | 'updatedAt'
>[] = [
  {
    operatorId: 'robi',
    name: 'Robi',
    nameBn: 'রবি',
    shortCode: 'ROBI',
    slug: 'robi',
    logoUrl: '',
    brandColor: '#E11D48',
    isActive: true,
    sortOrder: 1,
  },
  {
    operatorId: 'airtel',
    name: 'Airtel',
    nameBn: 'এয়ারটেল',
    shortCode: 'AIRTEL',
    slug: 'airtel',
    logoUrl: '',
    brandColor: '#DC2626',
    isActive: true,
    sortOrder: 2,
  },
  {
    operatorId: 'banglalink',
    name: 'Banglalink',
    nameBn: 'বাংলালিংক',
    shortCode: 'BL',
    slug: 'banglalink',
    logoUrl: '',
    brandColor: '#F97316',
    isActive: true,
    sortOrder: 3,
  },
  {
    operatorId: 'grameenphone',
    name: 'Grameenphone',
    nameBn: 'গ্রামীণফোন',
    shortCode: 'GP',
    slug: 'grameenphone',
    logoUrl: '',
    brandColor: '#0284C7',
    isActive: true,
    sortOrder: 4,
  },
  {
    operatorId: 'teletalk',
    name: 'Teletalk',
    nameBn: 'টেলিটক',
    shortCode: 'TT',
    slug: 'teletalk',
    logoUrl: '',
    brandColor: '#16A34A',
    isActive: true,
    sortOrder: 5,
  },
] as const;

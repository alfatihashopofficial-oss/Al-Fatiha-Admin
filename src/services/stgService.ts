import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  setDoc,
  startAfter,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CursorPageResult,
  normalizeSafePageSize,
  RequestCoalescer,
  sliceCursorPageDocs,
  TtlReadCache,
} from '../utils/firestoreReadOptimizer';
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  KnownRoutePath,
  StgBannerRecord,
  StgCategoryRecord,
  StgOrderItemSnapshot,
  StgOrderMode,
  StgOrderRecord,
  StgOrderStatus,
  StgPaymentMethod,
  StgPaymentOption,
  StgPaymentSourceEntry,
  StgPaymentStatus,
  StgProductImageMeta,
  StgProductRecord,
  StgProjectControlConfig,
  StgProjectId,
  StgProjectToggleMap,
  StgSettingsRecord,
  StgWholesaleCommissionRecord,
  StgWholesaleCommissionStatus,
  StgWholesaleFulfilmentStatus,
} from '../types/commerce';
import {
  app,
  auth,
  createSharedMulticastSubscription,
  db,
  getValidIdTokenSafe,
  isFirestoreQuotaError,
  isOfflineOrTokenServiceError,
  isQuotaCircuitOpen,
} from './firebaseClient';
import { isCurrentFirebaseUserVerifiedSuperAdmin } from './adminService';

export const STG_PRODUCTS_COLLECTION = 'stgProducts';
export const STG_CATEGORIES_COLLECTION = 'stgCategories';
export const STG_BANNERS_COLLECTION = 'stgBanners';
export const STG_ORDERS_COLLECTION = 'stgOrders';
export const STG_SETTINGS_COLLECTION = 'stgSettings';
export const STG_WHOLESALE_COMMISSIONS_COLLECTION = 'stgWholesaleCommissions';
export const STG_SETTINGS_GLOBAL_DOC_ID = 'global';
export const STG_META_REGISTRY_DOC_ID = 'stg-meta-registry';
export const DEFAULT_STG_DELIVERY_CHARGE_BDT = 50;

export const DEFAULT_STG_MAINTENANCE_TITLE_BN = 'শীঘ্রই চালু হচ্ছে!';
export const DEFAULT_STG_MAINTENANCE_MESSAGE_BN =
  'এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। আমরা খুব শীঘ্রই নতুনভাবে এটি চালু করব। আমাদের সঙ্গে থাকার জন্য ধন্যবাদ।';

const PRODUCTS_CACHE_KEY = 'alfatiha_stg_products_cache_v1';

const stgSettingsPublicCache = new TtlReadCache<StgSettingsRecord>({
  defaultTtlMs: 60_000,
  scope: 'public',
});
const stgUserOrdersPrivateCache = new TtlReadCache<StgOrderRecord[]>({
  defaultTtlMs: 30_000,
  scope: 'private',
});
const stgAdminOrdersPagePrivateCache = new TtlReadCache<
  CursorPageResult<StgOrderRecord, QueryDocumentSnapshot<DocumentData>>
>({
  defaultTtlMs: 30_000,
  scope: 'private',
});
const stgAdminCommissionsPrivateCache = new TtlReadCache<StgWholesaleCommissionRecord[]>({
  defaultTtlMs: 30_000,
  scope: 'private',
});
const stgUserCommissionsPrivateCache = new TtlReadCache<StgWholesaleCommissionRecord[]>({
  defaultTtlMs: 30_000,
  scope: 'private',
});
const stgReadCoalescer = new RequestCoalescer();

export function invalidateStgReadCaches(): void {
  stgSettingsPublicCache.clear();
  stgUserOrdersPrivateCache.clear();
  stgAdminOrdersPagePrivateCache.clear();
  stgAdminCommissionsPrivateCache.clear();
  stgUserCommissionsPrivateCache.clear();
}
const CATEGORIES_CACHE_KEY = 'alfatiha_stg_categories_cache_v1';
const BANNERS_CACHE_KEY = 'alfatiha_stg_banners_cache_v1';
const ORDERS_CACHE_KEY = 'alfatiha_stg_orders_cache_v1';
const SETTINGS_CACHE_KEY = 'alfatiha_stg_settings_cache_v1';
const WHOLESALE_COMMISSIONS_CACHE_KEY = 'alfatiha_stg_wholesale_commissions_v1';
const DELETED_STARTERS_CACHE_KEY = 'alfatiha_stg_deleted_starters_v1';
const CART_STORAGE_PREFIX = 'alfatiha_stg_cart_v1_';

const STARTER_CREATED_AT = '2025-01-15T06:00:00.000Z';

export function normalizeStgProjectControls(
  raw?: unknown
): Record<StgProjectId, StgProjectControlConfig> {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const normOne = (entry: any): StgProjectControlConfig => ({
    enabled: typeof entry?.enabled === 'boolean' ? entry.enabled : true,
    maintenanceTitleBn:
      typeof entry?.maintenanceTitleBn === 'string' && entry.maintenanceTitleBn.trim()
        ? entry.maintenanceTitleBn.trim().slice(0, 140)
        : DEFAULT_STG_MAINTENANCE_TITLE_BN,
    maintenanceMessageBn:
      typeof entry?.maintenanceMessageBn === 'string' && entry.maintenanceMessageBn.trim()
        ? entry.maintenanceMessageBn.trim().slice(0, 500)
        : DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
    ...(typeof entry?.updatedAt === 'string' ? { updatedAt: entry.updatedAt } : {}),
    ...(typeof entry?.updatedByEmail === 'string' ? { updatedByEmail: entry.updatedByEmail } : {}),
  });

  return {
    stg_regular: normOne(obj.stg_regular),
    stg_monthly_bazar: normOne(obj.stg_monthly_bazar),
    stg_wholesale: normOne(obj.stg_wholesale),
  };
}

export const DEFAULT_STG_PROJECT_CONTROLS: Record<StgProjectId, StgProjectControlConfig> =
  normalizeStgProjectControls();

export const DEFAULT_STG_SETTINGS: StgSettingsRecord = {
  settingId: STG_SETTINGS_GLOBAL_DOC_ID,
  deliveryChargeBdt: DEFAULT_STG_DELIVERY_CHARGE_BDT,
  projectControls: DEFAULT_STG_PROJECT_CONTROLS,
  updatedAt: STARTER_CREATED_AT,
};

// ============================================================================
// 1. CANONICAL STG PROJECT CONFIGURATIONS & PRICING POLICY
// ============================================================================

export interface StgProjectPolicyConfig {
  projectId: StgProjectId;
  routePath: KnownRoutePath;
  nameBn: string;
  nameEn: string;
  headerTitleBn: string;
  orderHistoryHeaderBn: string;
  orderTypeLabelBn: string;
  orderTypeShortBn: string;
  searchPlaceholderBn: string;
  minimumOrderBdt: number;
  discountRatePercent: number;
  wholesaleBonusRatePercent: number;
  orderIdPrefix: 'STG-REG' | 'STG-MBZ' | 'STG-WHL';
  policySummaryBn: string;
}

export const STG_PROJECT_CONFIGS: Record<StgProjectId, StgProjectPolicyConfig> = {
  stg_regular: {
    projectId: 'stg_regular',
    routePath: '/services/stg-regular',
    nameBn: 'STG Regular',
    nameEn: 'STG Regular',
    headerTitleBn: 'এস টি জি রেগুলার প্যাকেজ অর্ডার',
    orderHistoryHeaderBn: 'আমার এস টি জি রেগুলার অর্ডার',
    orderTypeLabelBn: 'STG Regular Package',
    orderTypeShortBn: 'Regular Order',
    searchPlaceholderBn: 'প্রোডাক্ট খুঁজুন...',
    minimumOrderBdt: 500,
    discountRatePercent: 10,
    wholesaleBonusRatePercent: 0,
    orderIdPrefix: 'STG-REG',
    policySummaryBn: 'সর্বনিম্ন অর্ডার ৳৫০০ • Main Price থেকে সরাসরি ১০% সাশ্রয়',
  },
  stg_monthly_bazar: {
    projectId: 'stg_monthly_bazar',
    routePath: '/services/stg-monthly-bazar',
    nameBn: 'STG মাসের বাজার',
    nameEn: 'STG Monthly Bazar',
    headerTitleBn: 'এস টি জি মাসিক প্যাকেজ অর্ডার',
    orderHistoryHeaderBn: 'আমার এস টি জি মাসিক অর্ডার',
    orderTypeLabelBn: 'STG মাসের বাজার Package',
    orderTypeShortBn: 'Monthly Package Order',
    searchPlaceholderBn: 'প্রোডাক্ট খুঁজুন...',
    minimumOrderBdt: 1500,
    discountRatePercent: 14,
    wholesaleBonusRatePercent: 0,
    orderIdPrefix: 'STG-MBZ',
    policySummaryBn: 'সর্বনিম্ন অর্ডার ৳১,৫০০ • Main Price থেকে সরাসরি ১৪% সাশ্রয়',
  },
  stg_wholesale: {
    projectId: 'stg_wholesale',
    routePath: '/services/stg-wholesale',
    nameBn: 'STG Wholesale',
    nameEn: 'STG Wholesale',
    headerTitleBn: 'এস টি জি হোলসেল প্যাকেজ অর্ডার',
    orderHistoryHeaderBn: 'আমার এস টি জি হোলসেল অর্ডার',
    orderTypeLabelBn: 'STG Wholesale Package',
    orderTypeShortBn: 'Wholesale Order',
    searchPlaceholderBn: 'প্রোডাক্ট সার্চ করুন...',
    minimumOrderBdt: 10000,
    discountRatePercent: 0,
    wholesaleBonusRatePercent: 5,
    orderIdPrefix: 'STG-WHL',
    policySummaryBn:
      'সর্বনিম্ন অর্ডার ৳১০,০০০ • অর্ডার মূল্যের ৫% অতিরিক্ত পণ্য কোম্পানি সরবরাহ করবে (নগদ কমিশন নয়)',
  },
};

export const STG_PROJECT_LIST: StgProjectPolicyConfig[] = [
  STG_PROJECT_CONFIGS.stg_regular,
  STG_PROJECT_CONFIGS.stg_monthly_bazar,
  STG_PROJECT_CONFIGS.stg_wholesale,
];

/**
 * Formats an ISO timestamp into the exact reference screenshot format:
 * "YYYY-MM-DD hh:mm am/pm" (e.g., "2026-11-16 10:35 am")
 */
export function formatStgOrderDateScreenshotStyle(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) {
    return isoDate || '';
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'pm' : 'am';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const hh = String(hours).padStart(2, '0');
  return `${year}-${month}-${day} ${hh}:${minutes} ${ampm}`;
}

/**
 * Maps StgOrderStatus to the exact Bangla label shown under the "বিস্তারিত" button
 * in the Reference Screenshots.
 */
export function getStgOrderStatusBanglaLabel(status: StgOrderStatus): string {
  switch (status) {
    case 'pending':
      return 'পেন্ডিং';
    case 'confirmed':
    case 'processing':
    case 'shipped':
      return 'প্রক্রিয়াধীন';
    case 'delivered':
      return 'সম্পন্ন';
    case 'cancelled':
      return 'বাতিল';
    default:
      return 'পেন্ডিং';
  }
}

export function roundStgCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatStgAmount(value: number): string {
  const rounded = roundStgCurrency(value);
  if (Number.isInteger(rounded)) {
    return rounded.toLocaleString('en-IN');
  }
  return rounded.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export interface StgComputedProductPricing {
  projectId: StgProjectId;
  mainPriceBdt: number;
  discountRatePercent: number;
  discountAmountBdt: number;
  finalPayablePriceBdt: number;
  wholesaleBonusRatePercent: number;
  wholesaleBonusProductValueBdt: number;
  totalReceivableProductValueBdt: number;
  retailPriceBdt: number;
  shopkeeperPriceBdt: number;
  wholesaleRateBdt: number;
}

/**
 * Pure canonical pricing calculator for all 3 STG projects.
 * Accepts either a numeric price (legacy callers) or a full StgProductRecord (per-product flexible discount & 4-tier wholesale prices).
 * - STG Regular: Uses product.regularDiscountPercent (0-99, default 10). If 0, no discount.
 * - STG মাসের বাজার: Uses product.monthlyDiscountPercent (0-99, default 14). If 0, no discount.
 * - STG Wholesale: Payable = wholesaleRateBdt ?? mainPriceBdt, plus 4-tier display fields and 5% non-cash Extra Product Value.
 */
export function calculateStgProductPricing(
  productOrPrice: number | StgProductRecord,
  projectId: StgProjectId
): StgComputedProductPricing {
  const product = typeof productOrPrice === 'object' && productOrPrice !== null ? productOrPrice : null;
  const rawMainPrice = product ? product.mainPriceBdt : productOrPrice;
  const mainPriceBdt = roundStgCurrency(Math.max(0, Number(rawMainPrice) || 0));
  const config = STG_PROJECT_CONFIGS[projectId] || STG_PROJECT_CONFIGS.stg_regular;

  const retailPriceBdt =
    product && typeof product.retailPriceBdt === 'number' && product.retailPriceBdt > 0
      ? roundStgCurrency(product.retailPriceBdt)
      : mainPriceBdt;
  const shopkeeperPriceBdt =
    product && typeof product.shopkeeperPriceBdt === 'number' && product.shopkeeperPriceBdt > 0
      ? roundStgCurrency(product.shopkeeperPriceBdt)
      : roundStgCurrency(mainPriceBdt * 0.9);
  const wholesaleRateBdt =
    product && typeof product.wholesaleRateBdt === 'number' && product.wholesaleRateBdt > 0
      ? roundStgCurrency(product.wholesaleRateBdt)
      : mainPriceBdt;
  const wholesaleCommissionPercent =
    product &&
    typeof product.wholesaleCommissionPercent === 'number' &&
    Number.isFinite(product.wholesaleCommissionPercent) &&
    product.wholesaleCommissionPercent >= 0
      ? roundStgCurrency(product.wholesaleCommissionPercent)
      : 5;

  if (projectId === 'stg_regular') {
    const rate =
      product &&
      typeof product.regularDiscountPercent === 'number' &&
      Number.isFinite(product.regularDiscountPercent)
        ? Math.max(0, Math.min(99, roundStgCurrency(product.regularDiscountPercent)))
        : 10;
    const discountAmountBdt = rate > 0 ? roundStgCurrency((mainPriceBdt * rate) / 100) : 0;
    const finalPayablePriceBdt = roundStgCurrency(Math.max(0, mainPriceBdt - discountAmountBdt));
    return {
      projectId,
      mainPriceBdt,
      discountRatePercent: rate,
      discountAmountBdt,
      finalPayablePriceBdt,
      wholesaleBonusRatePercent: 0,
      wholesaleBonusProductValueBdt: 0,
      totalReceivableProductValueBdt: finalPayablePriceBdt,
      retailPriceBdt,
      shopkeeperPriceBdt,
      wholesaleRateBdt,
    };
  }

  if (projectId === 'stg_monthly_bazar') {
    const rate =
      product &&
      typeof product.monthlyDiscountPercent === 'number' &&
      Number.isFinite(product.monthlyDiscountPercent)
        ? Math.max(0, Math.min(99, roundStgCurrency(product.monthlyDiscountPercent)))
        : 14;
    const discountAmountBdt = rate > 0 ? roundStgCurrency((mainPriceBdt * rate) / 100) : 0;
    const finalPayablePriceBdt = roundStgCurrency(Math.max(0, mainPriceBdt - discountAmountBdt));
    return {
      projectId,
      mainPriceBdt,
      discountRatePercent: rate,
      discountAmountBdt,
      finalPayablePriceBdt,
      wholesaleBonusRatePercent: 0,
      wholesaleBonusProductValueBdt: 0,
      totalReceivableProductValueBdt: finalPayablePriceBdt,
      retailPriceBdt,
      shopkeeperPriceBdt,
      wholesaleRateBdt,
    };
  }

  // stg_wholesale
  const wholesaleBonusProductValueBdt = roundStgCurrency(
    (wholesaleRateBdt * wholesaleCommissionPercent) / 100
  );
  const totalReceivableProductValueBdt = roundStgCurrency(
    wholesaleRateBdt + wholesaleBonusProductValueBdt
  );
  return {
    projectId: config.projectId,
    mainPriceBdt: wholesaleRateBdt,
    discountRatePercent: 0,
    discountAmountBdt: 0,
    finalPayablePriceBdt: wholesaleRateBdt,
    wholesaleBonusRatePercent: wholesaleCommissionPercent,
    wholesaleBonusProductValueBdt,
    totalReceivableProductValueBdt,
    retailPriceBdt,
    shopkeeperPriceBdt,
    wholesaleRateBdt,
  };
}

export interface StgCartEntry {
  productId: string;
  quantity: number;
}

export interface StgCartComputedSummary {
  projectId: StgProjectId;
  projectNameBn: string;
  minimumOrderBdt: number;
  items: StgOrderItemSnapshot[];
  totalQuantity: number;
  totalMainPriceBdt: number;
  discountRatePercent: number;
  discountAmountBdt: number;
  wholesaleBonusRatePercent: number;
  wholesaleBonusProductValueBdt: number;
  totalReceivableProductValueBdt: number;
  finalPayableAmountBdt: number;
  meetsMinimumOrder: boolean;
  shortfallAmountBdt: number;
}

export function calculateStgCartSummary(
  cartEntries: StgCartEntry[],
  catalogProducts: StgProductRecord[],
  projectId: StgProjectId
): StgCartComputedSummary {
  const config = STG_PROJECT_CONFIGS[projectId] || STG_PROJECT_CONFIGS.stg_regular;
  const productById = new Map<string, StgProductRecord>();
  for (const p of catalogProducts) {
    productById.set(p.productId, p);
  }

  const items: StgOrderItemSnapshot[] = [];
  let totalQuantity = 0;
  let totalMainPriceBdt = 0;
  let discountAmountBdt = 0;
  let finalPayableAmountBdt = 0;
  let wholesaleBonusProductValueBdt = 0;

  for (const entry of cartEntries) {
    const qty = Math.max(0, Math.floor(Number(entry.quantity) || 0));
    if (qty <= 0) continue;
    const prod = productById.get(entry.productId);
    if (!prod || !prod.isActive || !prod.enabledProjects?.[projectId]) continue;

    const unitPricing = calculateStgProductPricing(prod, projectId);
    const lineMainPriceTotalBdt = roundStgCurrency(unitPricing.mainPriceBdt * qty);
    const lineDiscountTotalBdt =
      unitPricing.discountRatePercent > 0
        ? roundStgCurrency((lineMainPriceTotalBdt * unitPricing.discountRatePercent) / 100)
        : 0;
    const lineFinalPayableTotalBdt = roundStgCurrency(
      Math.max(0, lineMainPriceTotalBdt - lineDiscountTotalBdt)
    );
    const lineWholesaleBonusProductValueBdt =
      projectId === 'stg_wholesale'
        ? roundStgCurrency(
            (lineFinalPayableTotalBdt * unitPricing.wholesaleBonusRatePercent) / 100
          )
        : 0;

    items.push({
      productId: prod.productId,
      productName: prod.name,
      imageUrl: prod.mainImage || prod.images[0] || '',
      categoryId: prod.categoryId,
      categoryName: prod.categoryName,
      weightOrQuantity: prod.weightOrQuantity,
      quantity: qty,
      unitMainPriceBdt: unitPricing.mainPriceBdt,
      unitDiscountRatePercent: unitPricing.discountRatePercent,
      unitDiscountAmountBdt: unitPricing.discountAmountBdt,
      unitFinalPayablePriceBdt: unitPricing.finalPayablePriceBdt,
      lineMainPriceTotalBdt,
      lineDiscountTotalBdt,
      lineFinalPayableTotalBdt,
      lineWholesaleBonusProductValueBdt,
    });

    totalQuantity += qty;
    totalMainPriceBdt = roundStgCurrency(totalMainPriceBdt + lineMainPriceTotalBdt);
    discountAmountBdt = roundStgCurrency(discountAmountBdt + lineDiscountTotalBdt);
    finalPayableAmountBdt = roundStgCurrency(finalPayableAmountBdt + lineFinalPayableTotalBdt);
    wholesaleBonusProductValueBdt = roundStgCurrency(
      wholesaleBonusProductValueBdt + lineWholesaleBonusProductValueBdt
    );
  }

  const effectiveDiscountRatePercent =
    projectId === 'stg_wholesale'
      ? 0
      : totalMainPriceBdt > 0
      ? roundStgCurrency((discountAmountBdt / totalMainPriceBdt) * 100)
      : config.discountRatePercent;

  const totalReceivableProductValueBdt =
    projectId === 'stg_wholesale'
      ? roundStgCurrency(finalPayableAmountBdt + wholesaleBonusProductValueBdt)
      : finalPayableAmountBdt;

  const meetsMinimumOrder = finalPayableAmountBdt >= config.minimumOrderBdt;
  const shortfallAmountBdt = meetsMinimumOrder
    ? 0
    : roundStgCurrency(config.minimumOrderBdt - finalPayableAmountBdt);

  return {
    projectId,
    projectNameBn: config.nameBn,
    minimumOrderBdt: config.minimumOrderBdt,
    items,
    totalQuantity,
    totalMainPriceBdt,
    discountRatePercent: effectiveDiscountRatePercent,
    discountAmountBdt,
    wholesaleBonusRatePercent: config.wholesaleBonusRatePercent,
    wholesaleBonusProductValueBdt,
    totalReceivableProductValueBdt,
    finalPayableAmountBdt,
    meetsMinimumOrder,
    shortfallAmountBdt,
  };
}

export interface StgCheckoutBreakdownResult {
  projectId: StgProjectId;
  paymentOption: StgPaymentOption;
  productPayableAmountBdt: number;
  deliveryChargeBdt: number;
  totalOrderAmountBdt: number;
  advancePaidBdt: number;
  payNowBdt: number;
  remainingProductBdt: number;
  remainingCollectionBdt: number;
  paymentStatus: StgPaymentStatus;
  deliveryChargeCollectionTiming: 'paid_now' | 'with_courier_cod';
}

/**
 * Authoritative checkout breakdown shared between client preview & server validation:
 * - STG Regular:
 *    - advance_10: 10% advance strictly on discounted product amount (NOT delivery charge).
 *      Remaining product balance + Delivery Charge are collected via courier COD.
 *    - full_payment: 100% of product amount + Delivery Charge paid now, ৳0 remaining.
 * - STG মাসের বাজার & STG Wholesale:
 *    - Full Payment ONLY (product payable + delivery charge paid now, ৳0 remaining).
 *    - Delivery charge is added ONCE per order and defaults to ৳50.
 */
export function calculateStgCheckoutBreakdown(params: {
  projectId: StgProjectId;
  productPayableAmountBdt: number;
  deliveryChargeBdt: number;
  paymentOption?: StgPaymentOption;
}): StgCheckoutBreakdownResult {
  const productPayableAmountBdt = roundStgCurrency(
    Math.max(0, Number(params.productPayableAmountBdt) || 0)
  );
  const deliveryChargeBdt = roundStgCurrency(
    Math.max(0, Number(params.deliveryChargeBdt) || 0)
  );
  const totalOrderAmountBdt = roundStgCurrency(
    productPayableAmountBdt + deliveryChargeBdt
  );

  const effectiveOption: StgPaymentOption =
    params.projectId === 'stg_regular' && params.paymentOption === 'advance_10'
      ? 'advance_10'
      : 'full_payment';

  if (effectiveOption === 'advance_10') {
    const advancePaidBdt = roundStgCurrency(productPayableAmountBdt * 0.1);
    const remainingProductBdt = roundStgCurrency(
      Math.max(0, productPayableAmountBdt - advancePaidBdt)
    );
    const remainingCollectionBdt = roundStgCurrency(
      remainingProductBdt + deliveryChargeBdt
    );
    return {
      projectId: params.projectId,
      paymentOption: 'advance_10',
      productPayableAmountBdt,
      deliveryChargeBdt,
      totalOrderAmountBdt,
      advancePaidBdt,
      payNowBdt: advancePaidBdt,
      remainingProductBdt,
      remainingCollectionBdt,
      paymentStatus: 'partially_paid',
      deliveryChargeCollectionTiming: 'with_courier_cod',
    };
  }

  return {
    projectId: params.projectId,
    paymentOption: 'full_payment',
    productPayableAmountBdt,
    deliveryChargeBdt,
    totalOrderAmountBdt,
    advancePaidBdt: totalOrderAmountBdt,
    payNowBdt: totalOrderAmountBdt,
    remainingProductBdt: 0,
    remainingCollectionBdt: 0,
    paymentStatus: 'paid',
    deliveryChargeCollectionTiming: 'paid_now',
  };
}

/**
 * Admin Processing Rule:
 * - STG মাসের বাজার & STG Wholesale orders CANNOT move to Processing/Confirmed/Shipped/Delivered
 *   unless paymentStatus === 'paid'.
 */
export function canStgOrderMoveToProcessing(
  order: Pick<StgOrderRecord, 'projectId' | 'paymentStatus'>
): { allowed: boolean; reasonBn?: string } {
  if (order.projectId === 'stg_monthly_bazar' || order.projectId === 'stg_wholesale') {
    if (order.paymentStatus !== 'paid') {
      return {
        allowed: false,
        reasonBn: `${
          order.projectId === 'stg_wholesale' ? 'STG Wholesale' : 'STG মাসের বাজার'
        }-এর অর্ডার ফুল পেমেন্ট (Paid) নিশ্চিত না হওয়া পর্যন্ত Processing বা Shipped করা যাবে না।`,
      };
    }
  }
  return { allowed: true };
}

export function getStgPaymentStatusLabelBn(
  paymentStatus?: StgPaymentStatus,
  paymentOption?: StgPaymentOption
): string {
  if (paymentStatus === 'paid') return 'সম্পূর্ণ পরিশোধিত (Paid)';
  if (paymentStatus === 'partially_paid' || paymentOption === 'advance_10') {
    return '১০% অ্যাডভান্স পরিশোধিত';
  }
  if (paymentStatus === 'failed') return 'পেমেন্ট ব্যর্থ';
  return 'পেমেন্ট বকেয়া (Pending)';
}

// ============================================================================
// 2. STARTER CATEGORIES, PRODUCTS & BANNERS (MATCHING THE 3 SCREENSHOTS)
// ============================================================================

export const STARTER_STG_CATEGORIES: StgCategoryRecord[] = [
  {
    categoryId: 'stg-cat-foods',
    name: 'Foods',
    nameBn: 'ফুডস ও গ্রোসারি',
    imageUrl: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
    borderColorHex: '#2563eb',
    bgTintHex: '#dbeafe',
    displayOrder: 1,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'stg-cat-toiletries',
    name: 'Toiletries',
    nameBn: 'টয়লেট্রিজ',
    imageUrl: 'https://cdn-icons-png.flaticon.com/512/2553/2553642.png',
    borderColorHex: '#16a34a',
    bgTintHex: '#dcfce7',
    displayOrder: 2,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'stg-cat-cosmetics',
    name: 'Cosmetics',
    nameBn: 'কসমেটিকস',
    imageUrl: 'https://cdn-icons-png.flaticon.com/512/3163/3163203.png',
    borderColorHex: '#eab308',
    bgTintHex: '#fef9c3',
    displayOrder: 3,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'stg-cat-tools',
    name: 'Tools',
    nameBn: 'টুলস ও এক্সেসরিজ',
    imageUrl: 'https://cdn-icons-png.flaticon.com/512/3014/3014275.png',
    borderColorHex: '#2563eb',
    bgTintHex: '#eff6ff',
    displayOrder: 4,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
];

export const STARTER_STG_PRODUCTS: StgProductRecord[] = [
  {
    productId: 'stg-prod-turmeric-1kg',
    name: 'এসটিজি হলুদ গুড়া',
    mainImage: 'https://images.unsplash.com/photo-1615485500704-8e990f9900f7?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1615485500704-8e990f9900f7?auto=format&fit=crop&w=600&q=80',
    ],
    description: '১০০% খাঁটি ও প্রাকৃতিক বাছাইকৃত হলুদ থেকে প্রস্তুতকৃত এসটিজি প্রিমিয়াম হলুদের গুঁড়া (১ কেজি ফ্যামিলি প্যাক)।',
    mainPriceBdt: 510,
    categoryId: 'stg-cat-foods',
    categoryName: 'Foods',
    weightOrQuantity: '1 কেজি',
    stockQuantity: 100000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 1,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    productId: 'stg-prod-chili-1kg',
    name: 'এসটিজি মরিচ গুড়া',
    mainImage: 'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=600&q=80',
    ],
    description: 'কৃত্রিম রঙমুক্ত শতভাগ বিশুদ্ধ ও ঝাল লাল মরিচের গুঁড়া (১ কেজি প্যাক)।',
    mainPriceBdt: 520,
    categoryId: 'stg-cat-foods',
    categoryName: 'Foods',
    weightOrQuantity: '1 কেজি',
    stockQuantity: 100000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 2,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    productId: 'stg-prod-orange-drink-box',
    name: 'এসটিজি ডেইলি ড্রিংক (অরেঞ্জ) বক্স',
    mainImage: 'https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?auto=format&fit=crop&w=600&q=80',
    ],
    description: 'চুমুকেই সতেজ অনুভূতি — ভিটামিন সি সমৃদ্ধ এসটিজি ডেইলি ড্রিংক অরেঞ্জ বক্স (১৮ গ্রাম স্যাশে বক্স)।',
    mainPriceBdt: 200,
    categoryId: 'stg-cat-foods',
    categoryName: 'Foods',
    weightOrQuantity: '18 গ্রাম',
    stockQuantity: 100000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 3,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    productId: 'stg-prod-orange-drink-pack',
    name: 'এসটিজি ডেইলি ড্রিংক (অরেঞ্জ) প্যাক',
    mainImage: 'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=600&q=80',
    ],
    description: 'চুমুকেই সতেজ অনুভূতি — এসটিজি ডেইলি ড্রিংক অরেঞ্জ মিনি প্যাক (৯ গ্রাম)।',
    mainPriceBdt: 180,
    categoryId: 'stg-cat-foods',
    categoryName: 'Foods',
    weightOrQuantity: '9 গ্রাম',
    stockQuantity: 100000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 4,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    productId: 'stg-prod-coriander-500g',
    name: 'এসটিজি ধনিয়া গুড়া প্রিমিয়াম',
    mainImage: 'https://images.unsplash.com/photo-1532336414038-cf19250c5757?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1532336414038-cf19250c5757?auto=format&fit=crop&w=600&q=80',
    ],
    description: 'সুগন্ধি দেশি ধনিয়া থেকে তৈরি স্বাস্থ্যসম্মত এসটিজি ধনিয়া গুঁড়া (৫০০ গ্রাম)।',
    mainPriceBdt: 260,
    categoryId: 'stg-cat-foods',
    categoryName: 'Foods',
    weightOrQuantity: '500 গ্রাম',
    stockQuantity: 85000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 5,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    productId: 'stg-prod-mustard-oil-1l',
    name: 'এসটিজি খাঁটি ঘানি ভাঙা সরিষার তেল',
    mainImage: 'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?auto=format&fit=crop&w=600&q=80',
    ],
    description: 'দেশি সরিষা দানা থেকে প্রথম চাপে সংগৃহীত খাঁটি সরিষার তেল (১ লিটার বোতল)।',
    mainPriceBdt: 340,
    categoryId: 'stg-cat-foods',
    categoryName: 'Foods',
    weightOrQuantity: '1 লিটার',
    stockQuantity: 60000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 6,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    productId: 'stg-prod-power-shine-1kg',
    name: 'এসটিজি পাওয়ার শাইন ডিটারজেন্ট পাউডার',
    mainImage: 'https://images.unsplash.com/photo-1583947215259-38e31be8751f?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1583947215259-38e31be8751f?auto=format&fit=crop&w=600&q=80',
    ],
    description: 'কাপড়ের উজ্জ্বলতা ও গভীর দাগ দূর করার জন্য পাওয়ার শাইন ওয়াশিং পাউডার (১ কেজি)।',
    mainPriceBdt: 190,
    categoryId: 'stg-cat-toiletries',
    categoryName: 'Toiletries',
    weightOrQuantity: '1 কেজি',
    stockQuantity: 95000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 7,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    productId: 'stg-prod-dishwash-500ml',
    name: 'এসটিজি লেমন ডিশওয়াশ লিকুইড',
    mainImage: 'https://images.unsplash.com/photo-1585421514738-01798e348b17?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1585421514738-01798e348b17?auto=format&fit=crop&w=600&q=80',
    ],
    description: 'লেবুর শক্তিতে তেল-চর্বি পরিষ্কারক এসটিজি ডিশওয়াশ লিকুইড (৫০০ মিলি)।',
    mainPriceBdt: 150,
    categoryId: 'stg-cat-toiletries',
    categoryName: 'Toiletries',
    weightOrQuantity: '500 মিলি',
    stockQuantity: 80000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 8,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    productId: 'stg-prod-herbal-facewash',
    name: 'এসটিজি ন্যাচারাল হারবাল ফেসওয়াশ',
    mainImage: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=600&q=80',
    ],
    description: 'ত্বকের উজ্জ্বলতা ও সতেজতা বজায় রাখতে নিম ও অ্যালোভেরা সমৃদ্ধ ফেসওয়াশ (১০০ মিলি)।',
    mainPriceBdt: 240,
    categoryId: 'stg-cat-cosmetics',
    categoryName: 'Cosmetics',
    weightOrQuantity: '100 মিলি',
    stockQuantity: 70000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 9,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    productId: 'stg-prod-kitchen-scale',
    name: 'এসটিজি ডিজিটাল প্যাকিং ও কিচেন স্কেল',
    mainImage: 'https://images.unsplash.com/photo-1590794056226-79ef3a8147e1?auto=format&fit=crop&w=600&q=80',
    images: [
      'https://images.unsplash.com/photo-1590794056226-79ef3a8147e1?auto=format&fit=crop&w=600&q=80',
    ],
    description: 'নির্ভুল ওজন পরিমাপের জন্য হাই-প্রিসিশন ডিজিটাল স্কেল (১ পিস)।',
    mainPriceBdt: 650,
    categoryId: 'stg-cat-tools',
    categoryName: 'Tools',
    weightOrQuantity: '1 পিস',
    stockQuantity: 25000,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
    displayOrder: 10,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
];

export const STARTER_STG_BANNERS: StgBannerRecord[] = [
  {
    bannerId: 'stg-banner-monthly-1',
    projectId: 'stg_monthly_bazar',
    titleBn: 'এস টি জি মাসিক প্যাকেজ',
    subtitleBn: 'ন্যূনতম ১,৫০০ টাকার অর্ডারে গ্রাহকের সরাসরি সাশ্রয় ১৪%',
    badgeTextBn: 'পরিবারের নিত্যদিনের প্রয়োজনের সবকিছু এক জায়গায়',
    bulletLinesBn: [
      'ন্যূনতম ১,৫০০ টাকার অর্ডারে গ্রাহকের সাশ্রয় ১৪%',
      'প্রতিটি পণ্যে Main Price থেকে ১৪% ডিসকাউন্ট সুবিধা',
      'খাদ্যপণ্য, টয়লেট্রিজ, কসমেটিকস ও টুলস এক প্যাকেজে',
    ],
    themeStyle: 'purple_monthly',
    displayOrder: 1,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    bannerId: 'stg-banner-wholesale-1',
    projectId: 'stg_wholesale',
    titleBn: 'এস টি জি হোলসেল প্যাকেজ',
    subtitleBn: 'ন্যূনতম ১০,০০০ টাকার অর্ডারে ৫% অতিরিক্ত পণ্য বোনাস সুবিধা',
    badgeTextBn: 'পরিবারের নিত্যদিনের প্রয়োজনের সবকিছু এক জায়গায়',
    bulletLinesBn: [
      'ন্যূনতম ১০,০০০ টাকার অর্ডারে মোট পণ্যমূল্যের ৫% অতিরিক্ত পণ্য কোম্পানি দেবে',
      'উদাহরণ: ৳১০,০০০ অর্ডারে ৳৫০০ মূল্যের অতিরিক্ত পণ্যসহ মোট ৳১০,৫০০ মূল্যের পণ্য সরবরাহ',
      'অতিরিক্ত সুবিধা সম্পূর্ণ পণ্যের মূল্য হিসেবে প্রদান করা হয়',
    ],
    themeStyle: 'amber_wholesale',
    displayOrder: 1,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    bannerId: 'stg-banner-regular-1',
    projectId: 'stg_regular',
    titleBn: 'এস টি জি রেগুলার প্যাকেজ',
    subtitleBn: 'ন্যূনতম ৫০০ টাকার অর্ডারে Main Price থেকে ১০% ডিসকাউন্ট',
    badgeTextBn: 'প্রতিদিনের কেনাকাটায় নিশ্চিত ১০% সাশ্রয়',
    bulletLinesBn: [
      'ন্যূনতম ৫০০ টাকার অর্ডারে গ্রাহকের সাশ্রয় ১০%',
      'সকল ক্যাটাগরির পণ্যে Main Price থেকে ১০% ছাড়',
    ],
    themeStyle: 'red_regular',
    displayOrder: 1,
    isActive: false,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
];

// ============================================================================
// 3. NORMALIZATION & MAPPING HELPERS
// ============================================================================

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function toIsoStringSafe(value: unknown, fallback = new Date().toISOString()): string {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

export function sanitizeStgDocId(prefix: string, nameOrTitle: string): string {
  const slug = String(nameOrTitle || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${slug || 'item'}-${Date.now().toString(36)}-${rand}`.replace(
    /[^a-zA-Z0-9_-]/g,
    '-'
  );
}

function normalizeProjectToggleMap(
  raw: unknown,
  fallback: StgProjectToggleMap = {
    stg_regular: true,
    stg_monthly_bazar: true,
    stg_wholesale: true,
  }
): StgProjectToggleMap {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const obj = raw as Record<string, unknown>;
  return {
    stg_regular:
      typeof obj.stg_regular === 'boolean' ? obj.stg_regular : fallback.stg_regular,
    stg_monthly_bazar:
      typeof obj.stg_monthly_bazar === 'boolean'
        ? obj.stg_monthly_bazar
        : fallback.stg_monthly_bazar,
    stg_wholesale:
      typeof obj.stg_wholesale === 'boolean' ? obj.stg_wholesale : fallback.stg_wholesale,
  };
}

function stripUndefinedDeep<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return obj;
}

export function mapDocToStgCategory(
  docId: string,
  data: Record<string, unknown>
): StgCategoryRecord {
  const starter = STARTER_STG_CATEGORIES.find((c) => c.categoryId === docId);
  const createdIso = toIsoStringSafe(
    data.createdAt,
    starter?.createdAt || new Date().toISOString()
  );
  const updatedIso = toIsoStringSafe(data.updatedAt, createdIso);
  const orderRaw = Number(data.displayOrder ?? starter?.displayOrder ?? 1);

  return {
    categoryId: docId,
    name: clampString(data.name ?? starter?.name, 120) || 'Category',
    nameBn: clampString(data.nameBn ?? starter?.nameBn ?? data.name, 160),
    imageUrl:
      clampString(data.imageUrl ?? starter?.imageUrl, 900000) ||
      'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
    borderColorHex: clampString(data.borderColorHex ?? starter?.borderColorHex, 30) || '#2563eb',
    bgTintHex: clampString(data.bgTintHex ?? starter?.bgTintHex, 30) || '#dbeafe',
    displayOrder: Number.isFinite(orderRaw)
      ? Math.min(1000, Math.max(1, Math.round(orderRaw)))
      : 1,
    isActive: typeof data.isActive === 'boolean' ? data.isActive : (starter?.isActive ?? true),
    enabledProjects: normalizeProjectToggleMap(
      data.enabledProjects,
      starter?.enabledProjects
    ),
    isStarterSeed: Boolean(data.isStarterSeed ?? starter?.isStarterSeed),
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

export function normalizeStgImageUrl(raw: unknown): string {
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return normalizeStgImageUrl(
      obj.url ?? obj.src ?? obj.downloadURL ?? obj.imageUrl ?? ''
    );
  }
  let clean = clampString(raw, 900000);
  if (
    !clean ||
    clean === 'undefined' ||
    clean === 'null' ||
    clean === '[object Object]'
  ) {
    return '';
  }
  if (
    clean.startsWith('data:image/') ||
    clean.startsWith('blob:') ||
    clean.startsWith('file:')
  ) {
    return '';
  }
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/uploads\//i.test(clean)) {
    clean = clean.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i, '');
  }
  if (clean.startsWith('/public/uploads/')) {
    clean = clean.slice('/public'.length);
  } else if (clean.startsWith('public/uploads/')) {
    clean = `/${clean.slice('public/'.length)}`;
  } else if (clean.startsWith('uploads/')) {
    clean = `/${clean}`;
  }
  if (!clean.startsWith('/') && !/^https?:\/\//i.test(clean)) {
    return '';
  }
  return clean;
}

export function resolveStgProductImages(
  productLike: unknown,
  fallbackImages: string[] = []
): string[] {
  const obj =
    productLike && typeof productLike === 'object'
      ? (productLike as Record<string, unknown>)
      : {};
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: unknown) => {
    const normalized = normalizeStgImageUrl(candidate);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  };

  add(obj.mainImage);
  if (Array.isArray(obj.images)) {
    for (const item of obj.images) add(item);
  }
  add(obj.image);
  add(obj.imageUrl);
  add(obj.img);
  add(obj.thumbnail);
  add(obj.photoUrl);
  add(obj.coverImage);
  if (Array.isArray(obj.imageMetadata)) {
    for (const meta of obj.imageMetadata) add(meta);
  }

  if (out.length === 0) {
    for (const fb of fallbackImages) add(fb);
  }
  return out.slice(0, 10);
}

export function resolveStgProductPrimaryImage(
  productLike: unknown,
  fallbackImages: string[] = []
): string {
  return resolveStgProductImages(productLike, fallbackImages)[0] || '';
}

export function mapDocToStgProduct(
  docId: string,
  data: Record<string, unknown>
): StgProductRecord {
  const starter = STARTER_STG_PRODUCTS.find((p) => p.productId === docId);
  const createdIso = toIsoStringSafe(
    data.createdAt,
    starter?.createdAt || new Date().toISOString()
  );
  const updatedIso = toIsoStringSafe(data.updatedAt, createdIso);
  const orderRaw = Number(data.displayOrder ?? starter?.displayOrder ?? 1);
  const mainPriceRaw = Number(data.mainPriceBdt ?? starter?.mainPriceBdt ?? 100);
  const stockRaw = Number(data.stockQuantity ?? starter?.stockQuantity ?? 0);

  const defaultStarterFallback =
    starter?.images && starter.images.length > 0
      ? starter.images
      : starter?.mainImage
        ? [starter.mainImage]
        : [
            'https://images.unsplash.com/photo-1615485500704-8e990f9900f7?auto=format&fit=crop&w=600&q=80',
          ];

  const resolvedImages = resolveStgProductImages(data, defaultStarterFallback);
  const mainImg = resolvedImages[0] || defaultStarterFallback[0];

  const imageMetadata: StgProductImageMeta[] | undefined = Array.isArray(data.imageMetadata)
    ? data.imageMetadata
        .map((metaRaw) => {
          const obj = (metaRaw && typeof metaRaw === 'object' ? metaRaw : {}) as Record<
            string,
            unknown
          >;
          const url = normalizeStgImageUrl(obj.url);
          if (!url) return null;
          return {
            url,
            ...(typeof obj.storagePath === 'string' && obj.storagePath
              ? { storagePath: clampString(obj.storagePath, 500) }
              : {}),
            ...(typeof obj.fileName === 'string' && obj.fileName
              ? { fileName: clampString(obj.fileName, 240) }
              : {}),
            ...(typeof obj.mimeType === 'string' && obj.mimeType
              ? { mimeType: clampString(obj.mimeType, 100) }
              : {}),
            ...(typeof obj.fileSize === 'number' && Number.isFinite(obj.fileSize)
              ? { fileSize: obj.fileSize }
              : {}),
          } as StgProductImageMeta;
        })
        .filter((m): m is StgProductImageMeta => m !== null)
    : undefined;

  const parseOptPercent = (val: unknown): number | undefined => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
    if (val < 0 || val > 99) return undefined;
    return roundStgCurrency(val);
  };
  const parseOptPositive = (val: unknown): number | undefined => {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return undefined;
    return roundStgCurrency(val);
  };

  return {
    productId: docId,
    name: clampString(data.name ?? starter?.name, 240) || 'এসটিজি পণ্য',
    mainImage: mainImg,
    images: resolvedImages.length > 0 ? resolvedImages : [mainImg],
    ...(imageMetadata && imageMetadata.length > 0 ? { imageMetadata } : {}),
    description: clampString(data.description ?? starter?.description, 2000),
    mainPriceBdt: Number.isFinite(mainPriceRaw) && mainPriceRaw > 0
      ? roundStgCurrency(mainPriceRaw)
      : 100,
    regularDiscountPercent: parseOptPercent(data.regularDiscountPercent ?? starter?.regularDiscountPercent),
    monthlyDiscountPercent: parseOptPercent(data.monthlyDiscountPercent ?? starter?.monthlyDiscountPercent),
    retailPriceBdt: parseOptPositive(data.retailPriceBdt ?? starter?.retailPriceBdt),
    shopkeeperPriceBdt: parseOptPositive(data.shopkeeperPriceBdt ?? starter?.shopkeeperPriceBdt),
    wholesaleRateBdt: parseOptPositive(data.wholesaleRateBdt ?? starter?.wholesaleRateBdt),
    wholesaleCommissionPercent: parseOptPercent(
      data.wholesaleCommissionPercent ?? starter?.wholesaleCommissionPercent
    ),
    categoryId: clampString(data.categoryId ?? starter?.categoryId, 128) || 'stg-cat-foods',
    categoryName: clampString(data.categoryName ?? starter?.categoryName, 120) || 'Foods',
    weightOrQuantity: clampString(data.weightOrQuantity ?? starter?.weightOrQuantity, 80) || '1 কেজি',
    stockQuantity: Number.isFinite(stockRaw) ? Math.max(0, Math.floor(stockRaw)) : 0,
    isActive: typeof data.isActive === 'boolean' ? data.isActive : (starter?.isActive ?? true),
    enabledProjects: normalizeProjectToggleMap(
      data.enabledProjects,
      starter?.enabledProjects
    ),
    displayOrder: Number.isFinite(orderRaw)
      ? Math.min(1000, Math.max(1, Math.round(orderRaw)))
      : 1,
    isStarterSeed: Boolean(data.isStarterSeed ?? starter?.isStarterSeed),
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

export function mapDocToStgBanner(
  docId: string,
  data: Record<string, unknown>
): StgBannerRecord {
  const starter = STARTER_STG_BANNERS.find((b) => b.bannerId === docId);
  const createdIso = toIsoStringSafe(
    data.createdAt,
    starter?.createdAt || new Date().toISOString()
  );
  const updatedIso = toIsoStringSafe(data.updatedAt, createdIso);
  const rawProj = String(data.projectId ?? starter?.projectId ?? 'stg_monthly_bazar');
  const projectId: StgProjectId =
    rawProj === 'stg_regular' || rawProj === 'stg_monthly_bazar' || rawProj === 'stg_wholesale'
      ? rawProj
      : 'stg_monthly_bazar';

  const bulletLinesBn = Array.isArray(data.bulletLinesBn)
    ? data.bulletLinesBn.map((b) => clampString(b, 300)).filter(Boolean)
    : starter?.bulletLinesBn || [];

  const rawTheme = String(data.themeStyle ?? starter?.themeStyle ?? 'purple_monthly');
  const themeStyle: StgBannerRecord['themeStyle'] =
    rawTheme === 'amber_wholesale' || rawTheme === 'red_regular' || rawTheme === 'purple_monthly'
      ? rawTheme
      : projectId === 'stg_wholesale'
      ? 'amber_wholesale'
      : projectId === 'stg_regular'
      ? 'red_regular'
      : 'purple_monthly';

  const rawImg =
    typeof data.imageUrl === 'string'
      ? clampString(data.imageUrl, 900000)
      : clampString(starter?.imageUrl, 900000);

  return {
    bannerId: docId,
    projectId,
    titleBn: clampString(data.titleBn ?? starter?.titleBn, 200) || 'এস টি জি প্যাকেজ',
    subtitleBn: clampString(data.subtitleBn ?? starter?.subtitleBn, 300),
    badgeTextBn: clampString(data.badgeTextBn ?? starter?.badgeTextBn, 200),
    bulletLinesBn,
    imageUrl: rawImg || undefined,
    storagePath: typeof data.storagePath === 'string' ? clampString(data.storagePath, 500) : undefined,
    fileName: typeof data.fileName === 'string' ? clampString(data.fileName, 240) : undefined,
    fileSize: typeof data.fileSize === 'number' && Number.isFinite(data.fileSize) ? data.fileSize : undefined,
    mimeType: typeof data.mimeType === 'string' ? clampString(data.mimeType, 100) : undefined,
    themeStyle,
    displayOrder: Math.max(1, Math.round(Number(data.displayOrder ?? starter?.displayOrder ?? 1))),
    isActive: typeof data.isActive === 'boolean' ? data.isActive : (starter?.isActive ?? true),
    isStarterSeed: Boolean(data.isStarterSeed ?? starter?.isStarterSeed),
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toStgBanglaDigits(value: number | string): string {
  return String(value ?? '').replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

export function getStgOrderTypeSystemLabel(projectId: StgProjectId): string {
  if (projectId === 'stg_regular') return '1. STG Regular Order';
  if (projectId === 'stg_monthly_bazar') return '2. STG মাসের বাজার Order';
  return '3. STG Wholesale Order';
}

export function getStgOrderMemoSerialNumber(
  order: Pick<StgOrderRecord, 'orderId' | 'memoSerialNumber' | 'projectId'>,
  serialIndex?: number
): string {
  if (order.memoSerialNumber && order.memoSerialNumber.trim()) {
    return order.memoSerialNumber.trim();
  }
  const digitsOnly = String(order.orderId || '').replace(/\D/g, '');
  const prefix =
    order.projectId === 'stg_wholesale'
      ? 'MEMO-WHL'
      : order.projectId === 'stg_monthly_bazar'
      ? 'MEMO-MTH'
      : 'MEMO-REG';
  if (digitsOnly.length >= 6) {
    return `${prefix}-${digitsOnly.slice(-6)}`;
  }
  const seq = typeof serialIndex === 'number' && serialIndex > 0 ? serialIndex : 1;
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

export function validateStgCourierTrackingUrl(rawUrl: unknown): {
  valid: boolean;
  normalizedUrl: string;
  errorBn?: string;
} {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: '' };
  }
  if (trimmed.length > 1000 || /\s/.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: '',
      errorBn: 'কুরিয়ার ট্র্যাকিং লিংকে কোনো স্পেস বা অতিরিক্ত অক্ষর থাকতে পারবে না।',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedUrl: '',
        errorBn: 'শুধুমাত্র বৈধ http:// অথবা https:// কুরিয়ার ট্র্যাকিং লিংক গ্রহণযোগ্য।',
      };
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes('.') || host.startsWith('.') || host.endsWith('.')) {
      return {
        valid: false,
        normalizedUrl: '',
        errorBn: 'কুরিয়ার ট্র্যাকিং ওয়েবসাইটের ডোমেইন নাম সঠিক নয়।',
      };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      errorBn: 'অনুগ্রহ করে একটি বৈধ কুরিয়ার ট্র্যাকিং URL (যেমন: https://steadfast.com.bd/t/...) দিন।',
    };
  }
}

export function mapDocToStgOrder(
  docId: string,
  data: Record<string, unknown>
): StgOrderRecord {
  const rawProj = String(data.projectId || 'stg_regular');
  const projectId: StgProjectId =
    rawProj === 'stg_regular' || rawProj === 'stg_monthly_bazar' || rawProj === 'stg_wholesale'
      ? rawProj
      : 'stg_regular';
  const config = STG_PROJECT_CONFIGS[projectId];
  const createdIso = toIsoStringSafe(data.createdAt);
  const updatedIso = toIsoStringSafe(data.updatedAt, createdIso);

  const rawStatus = String(data.status || 'pending');
  const validStatuses: StgOrderStatus[] = [
    'pending',
    'confirmed',
    'processing',
    'shipped',
    'delivered',
    'cancelled',
  ];
  const status: StgOrderStatus = validStatuses.includes(rawStatus as StgOrderStatus)
    ? (rawStatus as StgOrderStatus)
    : 'pending';

  const items: StgOrderItemSnapshot[] = Array.isArray(data.items)
    ? data.items.map((itemRaw) => {
        const obj = (itemRaw && typeof itemRaw === 'object' ? itemRaw : {}) as Record<
          string,
          unknown
        >;
        return {
          productId: clampString(obj.productId, 128),
          productName: clampString(obj.productName, 240),
          imageUrl: clampString(obj.imageUrl, 1000),
          categoryId: clampString(obj.categoryId, 128),
          categoryName: clampString(obj.categoryName, 120),
          weightOrQuantity: clampString(obj.weightOrQuantity, 80),
          quantity: Math.max(1, Math.floor(Number(obj.quantity) || 1)),
          unitMainPriceBdt: roundStgCurrency(Number(obj.unitMainPriceBdt) || 0),
          ...(typeof obj.unitDiscountRatePercent === 'number' &&
          Number.isFinite(obj.unitDiscountRatePercent)
            ? { unitDiscountRatePercent: roundStgCurrency(obj.unitDiscountRatePercent) }
            : {}),
          unitDiscountAmountBdt: roundStgCurrency(Number(obj.unitDiscountAmountBdt) || 0),
          unitFinalPayablePriceBdt: roundStgCurrency(Number(obj.unitFinalPayablePriceBdt) || 0),
          lineMainPriceTotalBdt: roundStgCurrency(Number(obj.lineMainPriceTotalBdt) || 0),
          lineDiscountTotalBdt: roundStgCurrency(Number(obj.lineDiscountTotalBdt) || 0),
          lineFinalPayableTotalBdt: roundStgCurrency(Number(obj.lineFinalPayableTotalBdt) || 0),
          lineWholesaleBonusProductValueBdt: roundStgCurrency(
            Number(obj.lineWholesaleBonusProductValueBdt) || 0
          ),
        };
      })
    : [];

  const customerName = clampString(data.customerName, 160);
  const customerPhone = clampString(data.customerPhone, 30);
  const resellerName = clampString(data.resellerName, 160) || customerName;
  const resellerPhone = clampString(data.resellerPhone, 30) || customerPhone;
  const rawMemoSerial = clampString(data.memoSerialNumber, 64);
  const memoSerialNumber =
    rawMemoSerial ||
    getStgOrderMemoSerialNumber({
      orderId: docId,
      memoSerialNumber: undefined,
      projectId,
    });

  const urlCheck = validateStgCourierTrackingUrl(data.courierTrackingUrl);
  const deliveryChargeRaw = Number(data.deliveryChargeBdt);
  const deliveryChargeBdt =
    Number.isFinite(deliveryChargeRaw) && deliveryChargeRaw >= 0
      ? roundStgCurrency(deliveryChargeRaw)
      : 0;

  const rawPaymentOption = String(data.paymentOption || '').trim();
  const paymentOption: StgPaymentOption | undefined =
    rawPaymentOption === 'advance_10' || rawPaymentOption === 'full_payment'
      ? rawPaymentOption
      : undefined;

  const rawPaymentMethod = String(data.paymentMethod || '').trim();
  const paymentMethod: StgPaymentMethod | undefined =
    rawPaymentMethod === 'reseller_wallet' ||
    rawPaymentMethod === 'zinipay' ||
    rawPaymentMethod === 'legacy_cod'
      ? rawPaymentMethod
      : undefined;

  const rawPaymentStatus = String(data.paymentStatus || '').trim();
  const paymentStatus: StgPaymentStatus | undefined =
    rawPaymentStatus === 'pending' ||
    rawPaymentStatus === 'partially_paid' ||
    rawPaymentStatus === 'paid' ||
    rawPaymentStatus === 'failed'
      ? rawPaymentStatus
      : undefined;

  const paymentSources: StgPaymentSourceEntry[] | undefined = Array.isArray(data.paymentSources)
    ? data.paymentSources
        .map((src) => {
          const obj = (src && typeof src === 'object' ? src : {}) as Record<string, unknown>;
          const methodStr = String(obj.method || '').trim();
          const method: StgPaymentMethod =
            methodStr === 'zinipay' || methodStr === 'legacy_cod'
              ? methodStr
              : 'reseller_wallet';
          return {
            method,
            labelBn: clampString(obj.labelBn, 120) || 'অ্যাকাউন্ট ব্যালেন্স',
            amountBdt: roundStgCurrency(Number(obj.amountBdt) || 0),
            referenceId: clampString(obj.referenceId, 128) || undefined,
          };
        })
        .filter((s) => s.amountBdt > 0)
    : undefined;

  const rawOrderMode = String(data.orderMode || '').trim();
  const orderMode: StgOrderMode | undefined =
    rawOrderMode === 'for_customer' || rawOrderMode === 'for_self'
      ? rawOrderMode
      : undefined;

  const advancePaidRaw = Number(data.advancePaidBdt);
  const remainingCollectionRaw = Number(data.remainingCollectionBdt);

  return {
    orderId: docId,
    memoSerialNumber,
    projectId,
    projectNameBn: clampString(data.projectNameBn, 120) || config.nameBn,
    orderTypeLabelBn: clampString(data.orderTypeLabelBn, 120) || config.orderTypeLabelBn,
    customerUid: clampString(data.customerUid, 128) || 'guest',
    orderMode,
    resellerName,
    resellerPhone,
    customerName,
    customerPhone,
    alternatePhone: clampString(data.alternatePhone, 30) || undefined,
    customerEmail: clampString(data.customerEmail, 180) || undefined,
    deliveryAddress: clampString(data.deliveryAddress, 500),
    district: clampString(data.district, 100) || undefined,
    notes: clampString(data.notes, 500) || undefined,
    items,
    totalQuantity: Math.max(1, Math.floor(Number(data.totalQuantity) || 1)),
    totalMainPriceBdt: roundStgCurrency(Number(data.totalMainPriceBdt) || 0),
    discountRatePercent: Number(data.discountRatePercent ?? config.discountRatePercent),
    discountAmountBdt: roundStgCurrency(Number(data.discountAmountBdt) || 0),
    wholesaleBonusRatePercent: Number(
      data.wholesaleBonusRatePercent ?? config.wholesaleBonusRatePercent
    ),
    wholesaleBonusProductValueBdt: roundStgCurrency(
      Number(data.wholesaleBonusProductValueBdt) || 0
    ),
    totalReceivableProductValueBdt: roundStgCurrency(
      Number(data.totalReceivableProductValueBdt) || 0
    ),
    deliveryChargeBdt,
    finalPayableAmountBdt: roundStgCurrency(Number(data.finalPayableAmountBdt) || 0),
    paymentOption,
    paymentMethod,
    paymentMethodLabelBn: clampString(data.paymentMethodLabelBn, 160) || undefined,
    paymentSources: paymentSources && paymentSources.length > 0 ? paymentSources : undefined,
    paymentStatus,
    advancePaidBdt:
      Number.isFinite(advancePaidRaw) && advancePaidRaw >= 0
        ? roundStgCurrency(advancePaidRaw)
        : undefined,
    remainingCollectionBdt:
      Number.isFinite(remainingCollectionRaw) && remainingCollectionRaw >= 0
        ? roundStgCurrency(remainingCollectionRaw)
        : undefined,
    deliveryChargeCollectionTiming:
      data.deliveryChargeCollectionTiming === 'paid_now' ||
      data.deliveryChargeCollectionTiming === 'with_courier_cod'
        ? data.deliveryChargeCollectionTiming
        : undefined,
    paymentTransactionId: clampString(data.paymentTransactionId, 128) || undefined,
    zinipayInvoiceId: clampString(data.zinipayInvoiceId, 128) || undefined,
    idempotencyKey: clampString(data.idempotencyKey, 160) || undefined,
    status,
    courierName: clampString(data.courierName, 120) || undefined,
    courierTrackingUrl: urlCheck.valid && urlCheck.normalizedUrl ? urlCheck.normalizedUrl : undefined,
    courierTrackingId: clampString(data.courierTrackingId, 120) || undefined,
    courierBookingDate: clampString(data.courierBookingDate, 64) || undefined,
    courierStatus: clampString(data.courierStatus, 120) || undefined,
    courierUpdatedAt: clampString(data.courierUpdatedAt, 64) || undefined,
    adminNote: clampString(data.adminNote, 500) || undefined,
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

// ============================================================================
// 4. MERGING STARTER SEED + FIRESTORE LIVE DATA
// ============================================================================

export function mergeStgCategories(
  firestoreCategories: StgCategoryRecord[] = [],
  deletedIds: string[] = []
): StgCategoryRecord[] {
  const deletedSet = new Set(deletedIds);
  const byId = new Map<string, StgCategoryRecord>();

  for (const starter of STARTER_STG_CATEGORIES) {
    if (!deletedSet.has(starter.categoryId)) {
      byId.set(starter.categoryId, { ...starter });
    }
  }

  for (const docItem of firestoreCategories) {
    if (!docItem || !docItem.categoryId || docItem.categoryId === STG_META_REGISTRY_DOC_ID) {
      continue;
    }
    if (deletedSet.has(docItem.categoryId) && docItem.isStarterSeed) {
      continue;
    }
    byId.set(docItem.categoryId, docItem);
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
    return a.name.localeCompare(b.name);
  });
}

export function mergeStgProducts(
  firestoreProducts: StgProductRecord[] = [],
  deletedIds: string[] = [],
  categories: StgCategoryRecord[] = STARTER_STG_CATEGORIES
): StgProductRecord[] {
  const deletedSet = new Set(deletedIds);
  const byId = new Map<string, StgProductRecord>();

  for (const starter of STARTER_STG_PRODUCTS) {
    if (!deletedSet.has(starter.productId)) {
      byId.set(starter.productId, { ...starter });
    }
  }

  for (const docItem of firestoreProducts) {
    if (!docItem || !docItem.productId || docItem.productId === STG_META_REGISTRY_DOC_ID) {
      continue;
    }
    if (deletedSet.has(docItem.productId) && docItem.isStarterSeed) {
      continue;
    }
    byId.set(docItem.productId, docItem);
  }

  const catNameById = new Map<string, string>();
  for (const c of categories) {
    catNameById.set(c.categoryId, c.name);
  }

  return Array.from(byId.values())
    .map((p) => ({
      ...p,
      categoryName: catNameById.get(p.categoryId) || p.categoryName,
    }))
    .sort((a, b) => {
      if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
      return a.name.localeCompare(b.name);
    });
}

export function mergeStgBanners(
  firestoreBanners: StgBannerRecord[] = [],
  deletedIds: string[] = []
): StgBannerRecord[] {
  const deletedSet = new Set(deletedIds);
  const byId = new Map<string, StgBannerRecord>();

  for (const starter of STARTER_STG_BANNERS) {
    if (!deletedSet.has(starter.bannerId)) {
      byId.set(starter.bannerId, { ...starter });
    }
  }

  for (const docItem of firestoreBanners) {
    if (!docItem || !docItem.bannerId || docItem.bannerId === STG_META_REGISTRY_DOC_ID) {
      continue;
    }
    if (deletedSet.has(docItem.bannerId) && docItem.isStarterSeed) {
      continue;
    }
    byId.set(docItem.bannerId, docItem);
  }

  return Array.from(byId.values()).sort((a, b) => a.displayOrder - b.displayOrder);
}

/**
 * Filter products & categories visible on a specific STG User Website project
 */
export function getProjectVisibleStgCategories(
  allCategories: StgCategoryRecord[],
  projectId: StgProjectId
): StgCategoryRecord[] {
  return allCategories.filter(
    (cat) => cat.isActive && Boolean(cat.enabledProjects?.[projectId])
  );
}

export function getProjectVisibleStgProducts(
  allProducts: StgProductRecord[],
  allCategories: StgCategoryRecord[],
  projectId: StgProjectId
): StgProductRecord[] {
  const activeCatIds = new Set(
    getProjectVisibleStgCategories(allCategories, projectId).map((c) => c.categoryId)
  );
  return allProducts.filter(
    (prod) =>
      prod.isActive &&
      Boolean(prod.enabledProjects?.[projectId]) &&
      activeCatIds.has(prod.categoryId)
  );
}

// ============================================================================
// 5. LOCAL STORAGE CACHES & ISOLATED PROJECT CARTS
// ============================================================================

function readCacheArray<T>(key: string, mapper: (id: string, raw: Record<string, unknown>) => T, idField: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((d) => mapper(String(d?.[idField] || ''), d || {}));
  } catch {
    return [];
  }
}

function writeCacheArray<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore
  }
}

function readCachedDeletedStarters(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_STARTERS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeCachedDeletedStarters(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DELETED_STARTERS_CACHE_KEY,
      JSON.stringify(Array.from(new Set(ids)))
    );
  } catch {
    // ignore
  }
}

export function readStgProjectCart(projectId: StgProjectId): StgCartEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${CART_STORAGE_PREFIX}${projectId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => ({
        productId: String(item?.productId || ''),
        quantity: Math.max(0, Math.floor(Number(item?.quantity) || 0)),
      }))
      .filter((item) => item.productId && item.quantity > 0);
  } catch {
    return [];
  }
}

export function writeStgProjectCart(
  projectId: StgProjectId,
  entries: StgCartEntry[]
): StgCartEntry[] {
  const cleaned = entries
    .map((item) => ({
      productId: String(item.productId || '').trim(),
      quantity: Math.max(0, Math.floor(Number(item.quantity) || 0)),
    }))
    .filter((item) => item.productId && item.quantity > 0);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${CART_STORAGE_PREFIX}${projectId}`,
        JSON.stringify(cleaned)
      );
    } catch {
      // ignore
    }
  }
  return cleaned;
}

export function clearStgProjectCart(projectId: StgProjectId): void {
  writeStgProjectCart(projectId, []);
}

// ============================================================================
// 6. REAL-TIME FIRESTORE SUBSCRIPTIONS
// ============================================================================

export function subscribeToStgCategories(
  onData: (categories: StgCategoryRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs = readCacheArray(CATEGORIES_CACHE_KEY, mapDocToStgCategory, 'categoryId');
  let deletedIds = readCachedDeletedStarters();

  const compute = () => mergeStgCategories(latestDocs, deletedIds);

  return createSharedMulticastSubscription<StgCategoryRecord[]>({
    key: 'stg:categories:all',
    getInitialValue: () => compute(),
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(compute());
        return () => {};
      }

      const unsub = onSnapshot(
        collection(db, STG_CATEGORIES_COLLECTION),
        (snapshot) => {
          const docs: StgCategoryRecord[] = [];
          let nextDeleted = [...deletedIds];
          for (const d of snapshot.docs) {
            const raw = d.data() as Record<string, unknown>;
            if (d.id === STG_META_REGISTRY_DOC_ID) {
              nextDeleted = Array.isArray(raw.deletedStarterIds)
                ? raw.deletedStarterIds.filter((x): x is string => typeof x === 'string')
                : nextDeleted;
              writeCachedDeletedStarters(nextDeleted);
              continue;
            }
            docs.push(mapDocToStgCategory(d.id, raw));
          }
          deletedIds = nextDeleted;
          latestDocs = docs;
          writeCacheArray(CATEGORIES_CACHE_KEY, docs);
          emit(compute());
        },
        (error) => {
          emit(compute());
          if (!isFirestoreQuotaError(error) && !isOfflineOrTokenServiceError(error)) {
            emitError(error instanceof Error ? error : new Error(String(error)));
          }
        }
      );

      return () => unsub();
    },
  });
}

const STG_PRODUCTS_LOCAL_SYNC_EVENT = 'alfatiha:stg-products-synced';

function mergeProductSourcesByTimestamp(
  baseList: StgProductRecord[],
  incomingList: StgProductRecord[]
): StgProductRecord[] {
  const byId = new Map<string, StgProductRecord>();
  for (const item of baseList) {
    if (item && item.productId) byId.set(item.productId, item);
  }
  for (const item of incomingList) {
    if (!item || !item.productId) continue;
    const prev = byId.get(item.productId);
    if (!prev) {
      byId.set(item.productId, item);
      continue;
    }
    const prevTs = prev.updatedAt ? Date.parse(prev.updatedAt) : 0;
    const nextTs = item.updatedAt ? Date.parse(item.updatedAt) : 0;
    if (nextTs >= prevTs) {
      byId.set(item.productId, item);
    }
  }
  return Array.from(byId.values());
}

export async function fetchStgProductsFromServer(): Promise<StgProductRecord[]> {
  try {
    const res = await fetch('/api/stg/products', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && Array.isArray(data.products)) {
      return data.products
        .map((raw: Record<string, unknown>) => {
          const id = String(raw?.productId || '').trim();
          return id ? mapDocToStgProduct(id, raw) : null;
        })
        .filter((p: StgProductRecord | null): p is StgProductRecord => p !== null);
    }
  } catch {
    // ignore offline/network errors
  }
  return [];
}

export function subscribeToStgProducts(
  onData: (products: StgProductRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs = readCacheArray(PRODUCTS_CACHE_KEY, mapDocToStgProduct, 'productId');
  let serverDocs: StgProductRecord[] = [];
  let deletedIds = readCachedDeletedStarters();
  let latestCategories = mergeStgCategories(
    readCacheArray(CATEGORIES_CACHE_KEY, mapDocToStgCategory, 'categoryId'),
    deletedIds
  );

  const compute = () => {
    const combinedDocs = mergeProductSourcesByTimestamp(latestDocs, serverDocs);
    return mergeStgProducts(combinedDocs, deletedIds, latestCategories);
  };

  return createSharedMulticastSubscription<StgProductRecord[]>({
    key: 'stg:products:all',
    getInitialValue: () => compute(),
    onData,
    onError,
    startListener: (emit, emitError) => {
      let disposed = false;

      const refreshFromServer = () => {
        fetchStgProductsFromServer().then((srvProds) => {
          if (disposed || srvProds.length === 0) return;
          serverDocs = srvProds;
          const merged = mergeProductSourcesByTimestamp(latestDocs, serverDocs);
          writeCacheArray(PRODUCTS_CACHE_KEY, merged);
          emit(compute());
        });
      };

      refreshFromServer();

      const handleLocalSync = () => {
        latestDocs = readCacheArray(PRODUCTS_CACHE_KEY, mapDocToStgProduct, 'productId');
        emit(compute());
        refreshFromServer();
      };
      if (typeof window !== 'undefined') {
        window.addEventListener(STG_PRODUCTS_LOCAL_SYNC_EVENT, handleLocalSync);
      }

      if (isQuotaCircuitOpen()) {
        emit(compute());
        return () => {
          disposed = true;
          if (typeof window !== 'undefined') {
            window.removeEventListener(STG_PRODUCTS_LOCAL_SYNC_EVENT, handleLocalSync);
          }
        };
      }

      const unsubCats = subscribeToStgCategories((cats) => {
        latestCategories = cats;
        emit(compute());
      });

      const unsubProds = onSnapshot(
        collection(db, STG_PRODUCTS_COLLECTION),
        (snapshot) => {
          const docs: StgProductRecord[] = [];
          let nextDeleted = [...deletedIds];
          for (const d of snapshot.docs) {
            const raw = d.data() as Record<string, unknown>;
            if (d.id === STG_META_REGISTRY_DOC_ID) {
              nextDeleted = Array.isArray(raw.deletedStarterIds)
                ? raw.deletedStarterIds.filter((x): x is string => typeof x === 'string')
                : nextDeleted;
              writeCachedDeletedStarters(nextDeleted);
              continue;
            }
            docs.push(mapDocToStgProduct(d.id, raw));
          }
          deletedIds = nextDeleted;
          latestDocs = docs;
          const mergedCache = mergeProductSourcesByTimestamp(docs, serverDocs);
          writeCacheArray(PRODUCTS_CACHE_KEY, mergedCache);
          emit(compute());
        },
        (error) => {
          emit(compute());
          if (!isFirestoreQuotaError(error) && !isOfflineOrTokenServiceError(error)) {
            emitError(error instanceof Error ? error : new Error(String(error)));
          }
        }
      );

      return () => {
        disposed = true;
        if (typeof window !== 'undefined') {
          window.removeEventListener(STG_PRODUCTS_LOCAL_SYNC_EVENT, handleLocalSync);
        }
        unsubCats();
        unsubProds();
      };
    },
  });
}

export function subscribeToStgBanners(
  onData: (banners: StgBannerRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs = readCacheArray(BANNERS_CACHE_KEY, mapDocToStgBanner, 'bannerId');
  let deletedIds = readCachedDeletedStarters();

  const compute = () => mergeStgBanners(latestDocs, deletedIds);

  return createSharedMulticastSubscription<StgBannerRecord[]>({
    key: 'stg:banners:all',
    getInitialValue: () => compute(),
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(compute());
        return () => {};
      }

      const unsub = onSnapshot(
        collection(db, STG_BANNERS_COLLECTION),
        (snapshot) => {
          const docs: StgBannerRecord[] = [];
          for (const d of snapshot.docs) {
            if (d.id === STG_META_REGISTRY_DOC_ID) continue;
            docs.push(mapDocToStgBanner(d.id, d.data() as Record<string, unknown>));
          }
          latestDocs = docs;
          writeCacheArray(BANNERS_CACHE_KEY, docs);
          emit(compute());
        },
        (error) => {
          emit(compute());
          if (!isFirestoreQuotaError(error) && !isOfflineOrTokenServiceError(error)) {
            emitError(error instanceof Error ? error : new Error(String(error)));
          }
        }
      );

      return () => unsub();
    },
  });
}

export function subscribeToAllStgOrdersForAdmin(
  onData: (orders: StgOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestOrders = readCacheArray(ORDERS_CACHE_KEY, mapDocToStgOrder, 'orderId');

  const sortOrders = (list: StgOrderRecord[]) =>
    [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return createSharedMulticastSubscription<StgOrderRecord[]>({
    key: 'stg:orders:admin',
    getInitialValue: () => sortOrders(latestOrders),
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(sortOrders(latestOrders));
        return () => {};
      }

      const unsub = onSnapshot(
        collection(db, STG_ORDERS_COLLECTION),
        (snapshot) => {
          const docs: StgOrderRecord[] = [];
          for (const d of snapshot.docs) {
            docs.push(mapDocToStgOrder(d.id, d.data() as Record<string, unknown>));
          }
          latestOrders = sortOrders(docs);
          writeCacheArray(ORDERS_CACHE_KEY, latestOrders);
          emit(latestOrders);
        },
        (error) => {
          emit(sortOrders(latestOrders));
          if (!isFirestoreQuotaError(error) && !isOfflineOrTokenServiceError(error)) {
            emitError(error instanceof Error ? error : new Error(String(error)));
          }
        }
      );

      return () => unsub();
    },
  });
}

export function subscribeToUserStgOrders(
  customerUid: string | null | undefined,
  onData: (orders: StgOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanUid = String(customerUid || '').trim();
  if (!cleanUid) {
    onData([]);
    return () => {};
  }

  return createSharedMulticastSubscription<StgOrderRecord[]>({
    key: `stg:orders:user:${cleanUid}`,
    getInitialValue: () => stgUserOrdersPrivateCache.get(cleanUid) ?? undefined,
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(stgUserOrdersPrivateCache.get(cleanUid) || []);
        return () => {};
      }

      const q = query(
        collection(db, STG_ORDERS_COLLECTION),
        where('customerUid', '==', cleanUid)
      );

      return onSnapshot(
        q,
        (snapshot) => {
          const docs: StgOrderRecord[] = snapshot.docs
            .map((d) => mapDocToStgOrder(d.id, d.data() as Record<string, unknown>))
            .filter((o) => o.customerUid === cleanUid);
          docs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          stgUserOrdersPrivateCache.set(cleanUid, docs);
          emit(docs);
        },
        (error) => {
          emit(stgUserOrdersPrivateCache.get(cleanUid) || []);
          if (!isFirestoreQuotaError(error) && !isOfflineOrTokenServiceError(error)) {
            emitError(error instanceof Error ? error : new Error(String(error)));
          }
        }
      );
    },
  });
}

/**
 * Safe cursor-paginated Admin STG Orders loader (0 data loss, uses automatic single-field createdAt index).
 */
export async function fetchStgOrdersPageForAdmin(params?: {
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  forceRefresh?: boolean;
}): Promise<CursorPageResult<StgOrderRecord, QueryDocumentSnapshot<DocumentData>>> {
  const safePageSize = normalizeSafePageSize(params?.pageSize, 50, 10, 100);
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      pageSize: safePageSize,
      fromCache: false,
      quotaBlocked: false,
    };
  }
  const cursorDoc = params?.cursorDoc ?? null;
  const cacheKey = `stg:orders:admin:page:${safePageSize}:${cursorDoc?.id || 'first'}`;

  if (params?.forceRefresh) {
    stgAdminOrdersPagePrivateCache.invalidatePrefix('stg:orders:admin:page:');
  } else {
    const cached = stgAdminOrdersPagePrivateCache.get(cacheKey);
    if (cached) {
      return { ...cached, fromCache: true };
    }
  }

  if (isQuotaCircuitOpen()) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      pageSize: safePageSize,
      fromCache: false,
      quotaBlocked: true,
    };
  }

  return stgReadCoalescer.coalesce(cacheKey, async () => {
    const q = cursorDoc
      ? query(
          collection(db, STG_ORDERS_COLLECTION),
          orderBy('createdAt', 'desc'),
          startAfter(cursorDoc),
          limit(safePageSize + 1)
        )
      : query(
          collection(db, STG_ORDERS_COLLECTION),
          orderBy('createdAt', 'desc'),
          limit(safePageSize + 1)
        );
    try {
      const snap = await getDocs(q);
      const { pageDocs, hasMore, nextCursor } = sliceCursorPageDocs(snap.docs, safePageSize);
      const items = pageDocs.map((docSnap) =>
        mapDocToStgOrder(docSnap.id, docSnap.data() as Record<string, unknown>)
      );
      const result: CursorPageResult<StgOrderRecord, QueryDocumentSnapshot<DocumentData>> = {
        items,
        nextCursor,
        hasMore,
        pageSize: safePageSize,
        fromCache: false,
        quotaBlocked: false,
      };
      stgAdminOrdersPagePrivateCache.set(cacheKey, result);
      return result;
    } catch (error) {
      if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
        return {
          items: [],
          nextCursor: null,
          hasMore: false,
          pageSize: safePageSize,
          fromCache: false,
          quotaBlocked: true,
        };
      }
      throw error;
    }
  });
}

function readCachedStgSettings(): StgSettingsRecord {
  if (typeof window === 'undefined') return { ...DEFAULT_STG_SETTINGS };
  try {
    const raw = window.localStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return { ...DEFAULT_STG_SETTINGS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const charge = Number(parsed?.deliveryChargeBdt);
    return {
      settingId: STG_SETTINGS_GLOBAL_DOC_ID,
      deliveryChargeBdt:
        Number.isFinite(charge) && charge >= 0
          ? roundStgCurrency(charge)
          : DEFAULT_STG_DELIVERY_CHARGE_BDT,
      projectControls: normalizeStgProjectControls(parsed?.projectControls),
      updatedByUid: typeof parsed?.updatedByUid === 'string' ? parsed.updatedByUid : undefined,
      updatedByEmail:
        typeof parsed?.updatedByEmail === 'string' ? parsed.updatedByEmail : undefined,
      updatedAt: toIsoStringSafe(parsed?.updatedAt, STARTER_CREATED_AT),
    };
  } catch {
    return { ...DEFAULT_STG_SETTINGS };
  }
}

function writeCachedStgSettings(settings: StgSettingsRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export async function fetchStgSettingsFromServer(): Promise<StgSettingsRecord> {
  const cached = stgSettingsPublicCache.get('global');
  if (cached) return cached;

  return stgReadCoalescer.coalesce('stg:settings:server', async () => {
    try {
      const res = await fetch('/api/stg/settings');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && data?.settings) {
        const charge = Number(data.settings.deliveryChargeBdt);
        const normalized: StgSettingsRecord = {
          settingId: STG_SETTINGS_GLOBAL_DOC_ID,
          deliveryChargeBdt:
            Number.isFinite(charge) && charge >= 0
              ? roundStgCurrency(charge)
              : DEFAULT_STG_DELIVERY_CHARGE_BDT,
          projectControls: normalizeStgProjectControls(data.settings.projectControls),
          updatedByUid: data.settings.updatedByUid,
          updatedByEmail: data.settings.updatedByEmail,
          updatedAt: String(data.settings.updatedAt || new Date().toISOString()),
        };
        stgSettingsPublicCache.set('global', normalized);
        writeCachedStgSettings(normalized);
        return normalized;
      }
    } catch {
      // fall through
    }
    return readCachedStgSettings();
  });
}

export function subscribeToStgSettings(
  onData: (settings: StgSettingsRecord) => void,
  onError?: (err: Error) => void
): () => void {
  return createSharedMulticastSubscription<StgSettingsRecord>({
    key: 'stg:settings:global',
    getInitialValue: () => stgSettingsPublicCache.get('global') || readCachedStgSettings(),
    onData,
    onError,
    startListener: (emit) => {
      let disposed = false;

      if (isQuotaCircuitOpen()) {
        emit(stgSettingsPublicCache.get('global') || readCachedStgSettings());
        return () => {
          disposed = true;
        };
      }

      const unsub = onSnapshot(
        doc(db, STG_SETTINGS_COLLECTION, STG_SETTINGS_GLOBAL_DOC_ID),
        (snapshot) => {
          if (!snapshot.exists()) return;
          const raw = snapshot.data() as Record<string, unknown>;
          const charge = Number(raw.deliveryChargeBdt);
          const cached = readCachedStgSettings();
          const mapped: StgSettingsRecord = {
            settingId: STG_SETTINGS_GLOBAL_DOC_ID,
            deliveryChargeBdt:
              Number.isFinite(charge) && charge >= 0
                ? roundStgCurrency(charge)
                : DEFAULT_STG_DELIVERY_CHARGE_BDT,
            projectControls: raw.projectControls
              ? normalizeStgProjectControls(raw.projectControls)
              : normalizeStgProjectControls(cached.projectControls),
            updatedByUid: typeof raw.updatedByUid === 'string' ? raw.updatedByUid : undefined,
            updatedByEmail:
              typeof raw.updatedByEmail === 'string' ? raw.updatedByEmail : undefined,
            updatedAt: toIsoStringSafe(raw.updatedAt, new Date().toISOString()),
          };
          stgSettingsPublicCache.set('global', mapped);
          writeCachedStgSettings(mapped);
          emit(mapped);
        },
        (error) => {
          if (isFirestoreQuotaError(error)) {
            emit(stgSettingsPublicCache.get('global') || readCachedStgSettings());
            return;
          }
          // Fallback to coalesced server API only when client onSnapshot fails
          fetchStgSettingsFromServer().then((srvSettings) => {
            if (!disposed) emit(srvSettings);
          });
        }
      );

      return () => {
        disposed = true;
        unsub();
      };
    },
  });
}

export async function adminSaveStgDeliveryCharge(
  rawCharge: number
): Promise<StgSettingsRecord> {
  const deliveryChargeBdt = roundStgCurrency(Number(rawCharge));
  if (!Number.isFinite(deliveryChargeBdt) || deliveryChargeBdt < 0 || deliveryChargeBdt > 10000) {
    throw new Error('ডেলিভারি চার্জ ০ থেকে ১০,০০০ টাকার মধ্যে হতে হবে।');
  }

  const cached = readCachedStgSettings();
  const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
  const nowIso = new Date().toISOString();
  let payload: StgSettingsRecord = stripUndefinedDeep({
    settingId: STG_SETTINGS_GLOBAL_DOC_ID,
    deliveryChargeBdt,
    projectControls: normalizeStgProjectControls(cached.projectControls),
    updatedByUid: auth.currentUser?.uid || 'admin',
    updatedByEmail: auth.currentUser?.email || 'smhasibur01324@gmail.com',
    updatedAt: nowIso,
  });

  if (token) {
    const res = await fetch('/api/admin/stg/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ deliveryChargeBdt }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'STG ডেলিভারি চার্জ সংরক্ষণ ব্যর্থ হয়েছে।');
    }
    if (data.settings) {
      payload = {
        ...payload,
        projectControls: normalizeStgProjectControls(data.settings.projectControls),
      };
    }
  }

  try {
    await setDoc(doc(db, STG_SETTINGS_COLLECTION, STG_SETTINGS_GLOBAL_DOC_ID), payload);
  } catch {
    // Server endpoint handles authoritative write & persistence
  }

  writeCachedStgSettings(payload);
  return payload;
}

export async function adminSaveStgProjectControl(
  projectId: StgProjectId,
  controlInput: {
    enabled: boolean;
    maintenanceTitleBn?: string;
    maintenanceMessageBn?: string;
  }
): Promise<StgSettingsRecord> {
  const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
  const cached = readCachedStgSettings();
  const nowIso = new Date().toISOString();

  const nextControls: Record<StgProjectId, StgProjectControlConfig> = {
    ...normalizeStgProjectControls(cached.projectControls),
    [projectId]: {
      enabled: Boolean(controlInput.enabled),
      maintenanceTitleBn:
        clampString(controlInput.maintenanceTitleBn, 140) || DEFAULT_STG_MAINTENANCE_TITLE_BN,
      maintenanceMessageBn:
        clampString(controlInput.maintenanceMessageBn, 500) || DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
      updatedAt: nowIso,
      updatedByEmail: auth.currentUser?.email || 'smhasibur01324@gmail.com',
    },
  };

  let payload: StgSettingsRecord = stripUndefinedDeep({
    settingId: STG_SETTINGS_GLOBAL_DOC_ID,
    deliveryChargeBdt: cached.deliveryChargeBdt ?? DEFAULT_STG_DELIVERY_CHARGE_BDT,
    projectControls: nextControls,
    updatedByUid: auth.currentUser?.uid || 'admin',
    updatedByEmail: auth.currentUser?.email || 'smhasibur01324@gmail.com',
    updatedAt: nowIso,
  });

  if (token) {
    const res = await fetch('/api/admin/stg/project-control', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        projectId,
        enabled: nextControls[projectId].enabled,
        maintenanceTitleBn: nextControls[projectId].maintenanceTitleBn,
        maintenanceMessageBn: nextControls[projectId].maintenanceMessageBn,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'প্রজেক্ট অন/অফ সেটিং সংরক্ষণ ব্যর্থ হয়েছে।');
    }
    if (data.settings) {
      payload = {
        settingId: STG_SETTINGS_GLOBAL_DOC_ID,
        deliveryChargeBdt: Number(data.settings.deliveryChargeBdt ?? payload.deliveryChargeBdt),
        projectControls: normalizeStgProjectControls(data.settings.projectControls),
        updatedByUid: data.settings.updatedByUid || payload.updatedByUid,
        updatedByEmail: data.settings.updatedByEmail || payload.updatedByEmail,
        updatedAt: String(data.settings.updatedAt || nowIso),
      };
    }
  }

  try {
    await setDoc(doc(db, STG_SETTINGS_COLLECTION, STG_SETTINGS_GLOBAL_DOC_ID), payload);
  } catch {
    // Server handles authoritative persistence
  }

  writeCachedStgSettings(payload);
  return payload;
}

// ============================================================================
// 7. ADMIN CRUD OPERATIONS (PRODUCTS, CATEGORIES, BANNERS, ORDERS)
// ============================================================================

export interface AdminSaveStgProductInput {
  productId?: string;
  name: string;
  mainImage: string;
  images?: string[];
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
  displayOrder?: number;
  isStarterSeed?: boolean;
  createdAt?: string;
}

export async function adminSaveStgProduct(
  input: AdminSaveStgProductInput
): Promise<StgProductRecord> {
  const cleanName = clampString(input.name, 240);
  if (cleanName.length < 2) {
    throw new Error('পণ্যের নাম কমপক্ষে ২ অক্ষরের হতে হবে।');
  }
  const mainPriceBdt = roundStgCurrency(Number(input.mainPriceBdt));
  if (!Number.isFinite(mainPriceBdt) || mainPriceBdt <= 0) {
    throw new Error('পণ্যের Main Price অবশ্যই শূন্যের বেশি হতে হবে।');
  }

  const user = auth.currentUser;
  const nowIso = new Date().toISOString();
  const productId =
    input.productId && /^[a-zA-Z0-9_-]{2,128}$/.test(input.productId)
      ? input.productId
      : sanitizeStgDocId('stg-prod', cleanName);

  const starter = STARTER_STG_PRODUCTS.find((p) => p.productId === productId);
  const rawMain = clampString(input.mainImage, 900000);
  const rawImagesList = Array.isArray(input.images)
    ? input.images.map((i) => clampString(i, 900000)).filter(Boolean)
    : [];

  if (
    rawMain.startsWith('data:image/') ||
    rawImagesList.some((u) => u.startsWith('data:image/'))
  ) {
    throw new Error('Firestore-এ Base64 ছবি সংরক্ষণ অনুমোদিত নয়। অনুগ্রহ করে গ্যালারি থেকে ফাইল আপলোড করুন।');
  }

  const starterImagesFallback =
    starter?.images && starter.images.length > 0
      ? starter.images
      : starter?.mainImage
        ? [starter.mainImage]
        : [
            'https://images.unsplash.com/photo-1615485500704-8e990f9900f7?auto=format&fit=crop&w=600&q=80',
          ];

  const resolvedImages = resolveStgProductImages(
    { mainImage: rawMain, images: rawImagesList, imageMetadata: input.imageMetadata },
    starterImagesFallback
  );
  const mainImg = resolvedImages[0] || starterImagesFallback[0];
  const images = resolvedImages.length > 0 ? resolvedImages : [mainImg];

  const normalizeOptPercent = (val: unknown): number | undefined => {
    if (val === undefined || val === null || val === '') return undefined;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0 || num > 99) return undefined;
    return roundStgCurrency(num);
  };
  const normalizeOptPositive = (val: unknown): number | undefined => {
    if (val === undefined || val === null || val === '') return undefined;
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return undefined;
    return roundStgCurrency(num);
  };

  const normalizedMeta = Array.isArray(input.imageMetadata)
    ? input.imageMetadata
        .map((m) => ({
          ...m,
          url: normalizeStgImageUrl(m.url) || m.url,
        }))
        .filter((m) => Boolean(m.url) && !m.url.startsWith('data:image/'))
        .slice(0, 10)
    : [];

  const payload: StgProductRecord = stripUndefinedDeep({
    productId,
    name: cleanName,
    mainImage: mainImg,
    images,
    ...(normalizedMeta.length > 0 ? { imageMetadata: normalizedMeta } : {}),
    description: clampString(input.description, 2000),
    mainPriceBdt,
    regularDiscountPercent: normalizeOptPercent(input.regularDiscountPercent),
    monthlyDiscountPercent: normalizeOptPercent(input.monthlyDiscountPercent),
    retailPriceBdt: normalizeOptPositive(input.retailPriceBdt),
    shopkeeperPriceBdt: normalizeOptPositive(input.shopkeeperPriceBdt),
    wholesaleRateBdt: normalizeOptPositive(input.wholesaleRateBdt),
    wholesaleCommissionPercent: normalizeOptPercent(input.wholesaleCommissionPercent ?? 5),
    categoryId: clampString(input.categoryId, 128) || 'stg-cat-foods',
    categoryName: clampString(input.categoryName, 120) || 'Foods',
    weightOrQuantity: clampString(input.weightOrQuantity, 80) || '1 কেজি',
    stockQuantity: Math.max(0, Math.floor(Number(input.stockQuantity) || 0)),
    isActive: Boolean(input.isActive),
    enabledProjects: normalizeProjectToggleMap(input.enabledProjects),
    displayOrder: Math.max(1, Math.round(Number(input.displayOrder ?? starter?.displayOrder ?? 1))),
    isStarterSeed: Boolean(input.isStarterSeed ?? starter?.isStarterSeed),
    updatedByUid: clampString(user?.uid || 'admin', 128),
    updatedByEmail: clampString(user?.email || 'smhasibur01324@gmail.com', 180),
    createdAt: input.createdAt || starter?.createdAt || nowIso,
    updatedAt: nowIso,
  });

  const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
  let savedDirect = false;
  try {
    await setDoc(doc(db, STG_PRODUCTS_COLLECTION, productId), payload);
    savedDirect = true;
  } catch (clientErr) {
    if (!token) throw clientErr;
  }

  // Always sync to server catalog override so authoritative server checkout uses updated discounts & wholesale rates
  if (token) {
    const res = await fetch('/api/admin/stg/products', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ product: payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!savedDirect && (!res.ok || !data?.ok)) {
      throw new Error(data?.messageBn || 'পণ্য সংরক্ষণ করতে ব্যর্থ হয়েছে।');
    }
  }

  // Immediately sync local cache and notify active storefronts/admin tables
  const existingCached = readCacheArray(PRODUCTS_CACHE_KEY, mapDocToStgProduct, 'productId');
  const updatedCache = mergeProductSourcesByTimestamp(existingCached, [payload]);
  writeCacheArray(PRODUCTS_CACHE_KEY, updatedCache);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STG_PRODUCTS_LOCAL_SYNC_EVENT));
  }

  return payload;
}

export async function adminDeleteStgProduct(product: StgProductRecord): Promise<void> {
  const isStarter = STARTER_STG_PRODUCTS.some((p) => p.productId === product.productId);
  const nextDeleted = Array.from(new Set([...readCachedDeletedStarters(), product.productId]));
  if (isStarter) {
    writeCachedDeletedStarters(nextDeleted);
  }

  try {
    if (isStarter) {
      await setDoc(
        doc(db, STG_PRODUCTS_COLLECTION, STG_META_REGISTRY_DOC_ID),
        {
          productId: STG_META_REGISTRY_DOC_ID,
          name: 'STG Registry',
          mainImage: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
          images: ['https://cdn-icons-png.flaticon.com/512/3081/3081840.png'],
          description: 'System registry',
          mainPriceBdt: 100,
          categoryId: 'stg-cat-foods',
          categoryName: 'Foods',
          weightOrQuantity: '1 কেজি',
          stockQuantity: 0,
          isActive: false,
          enabledProjects: { stg_regular: false, stg_monthly_bazar: false, stg_wholesale: false },
          displayOrder: 999,
          deletedStarterIds: nextDeleted,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
      );
    } else {
      await deleteDoc(doc(db, STG_PRODUCTS_COLLECTION, product.productId));
    }
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;
    const res = await fetch(
      `/api/admin/stg/products/${encodeURIComponent(product.productId)}`,
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isStarter }),
      }
    );
    if (!res.ok) {
      throw new Error('পণ্য মুছে ফেলতে ব্যর্থ হয়েছে।');
    }
  }
}

export interface AdminSaveStgCategoryInput {
  categoryId?: string;
  name: string;
  nameBn?: string;
  imageUrl: string;
  borderColorHex?: string;
  bgTintHex?: string;
  displayOrder: number;
  isActive: boolean;
  enabledProjects: StgProjectToggleMap;
  isStarterSeed?: boolean;
  createdAt?: string;
}

export async function adminSaveStgCategory(
  input: AdminSaveStgCategoryInput
): Promise<StgCategoryRecord> {
  const cleanName = clampString(input.name, 120);
  if (cleanName.length < 2) {
    throw new Error('ক্যাটাগরির নাম কমপক্ষে ২ অক্ষরের হতে হবে।');
  }

  const user = auth.currentUser;
  const nowIso = new Date().toISOString();
  const categoryId =
    input.categoryId && /^[a-zA-Z0-9_-]{2,128}$/.test(input.categoryId)
      ? input.categoryId
      : sanitizeStgDocId('stg-cat', cleanName);
  const starter = STARTER_STG_CATEGORIES.find((c) => c.categoryId === categoryId);

  const payload: StgCategoryRecord = stripUndefinedDeep({
    categoryId,
    name: cleanName,
    nameBn: clampString(input.nameBn || cleanName, 160),
    imageUrl:
      clampString(input.imageUrl, 900000) ||
      starter?.imageUrl ||
      'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
    borderColorHex: clampString(input.borderColorHex ?? starter?.borderColorHex, 30) || '#2563eb',
    bgTintHex: clampString(input.bgTintHex ?? starter?.bgTintHex, 30) || '#dbeafe',
    displayOrder: Math.max(1, Math.round(Number(input.displayOrder) || 1)),
    isActive: Boolean(input.isActive),
    enabledProjects: normalizeProjectToggleMap(input.enabledProjects),
    isStarterSeed: Boolean(input.isStarterSeed ?? starter?.isStarterSeed),
    updatedByUid: clampString(user?.uid || 'admin', 128),
    updatedByEmail: clampString(user?.email || 'smhasibur01324@gmail.com', 180),
    createdAt: input.createdAt || starter?.createdAt || nowIso,
    updatedAt: nowIso,
  });

  try {
    await setDoc(doc(db, STG_CATEGORIES_COLLECTION, categoryId), payload);
    return payload;
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;
    const res = await fetch('/api/admin/stg/categories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ category: payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'ক্যাটাগরি সংরক্ষণ করতে ব্যর্থ হয়েছে।');
    }
    return payload;
  }
}

export async function adminDeleteStgCategory(category: StgCategoryRecord): Promise<void> {
  const isStarter = STARTER_STG_CATEGORIES.some((c) => c.categoryId === category.categoryId);
  const nextDeleted = Array.from(new Set([...readCachedDeletedStarters(), category.categoryId]));
  if (isStarter) {
    writeCachedDeletedStarters(nextDeleted);
  }

  try {
    if (isStarter) {
      await setDoc(doc(db, STG_CATEGORIES_COLLECTION, STG_META_REGISTRY_DOC_ID), {
        categoryId: STG_META_REGISTRY_DOC_ID,
        name: 'STG Category Registry',
        nameBn: 'STG Category Registry',
        imageUrl: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
        displayOrder: 999,
        isActive: false,
        enabledProjects: { stg_regular: false, stg_monthly_bazar: false, stg_wholesale: false },
        deletedStarterIds: nextDeleted,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } else {
      await deleteDoc(doc(db, STG_CATEGORIES_COLLECTION, category.categoryId));
    }
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;
    const res = await fetch(
      `/api/admin/stg/categories/${encodeURIComponent(category.categoryId)}`,
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isStarter }),
      }
    );
    if (!res.ok) {
      throw new Error('ক্যাটাগরি মুছে ফেলতে ব্যর্থ হয়েছে।');
    }
  }
}

export interface StgUploadedBannerImageResult {
  imageUrl: string;
  storagePath: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

let stgFirebaseStorageUnavailable = false;
const stgSessionUploadedFileCache = new Map<string, StgUploadedProductImageResult>();

function readFileAsDataUrlForServerUpload(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইলটি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
}

async function prepareImagePayloadForServerUpload(file: File): Promise<{
  base64Data: string;
  mimeType: string;
}> {
  const mime = (file.type || 'image/jpeg').toLowerCase();
  if (file.size <= 1.5 * 1024 * 1024 || typeof document === 'undefined') {
    return {
      base64Data: await readFileAsDataUrlForServerUpload(file),
      mimeType: mime,
    };
  }
  try {
    const dataUrl = await readFileAsDataUrlForServerUpload(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
      el.src = dataUrl;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { base64Data: dataUrl, mimeType: mime };
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const outMime = mime.includes('png') ? 'image/png' : 'image/jpeg';
    const compressedUrl = canvas.toDataURL(outMime, 0.86);
    if (compressedUrl.length > 0 && compressedUrl.length < dataUrl.length) {
      return { base64Data: compressedUrl, mimeType: outMime };
    }
    return { base64Data: dataUrl, mimeType: mime };
  } catch {
    return {
      base64Data: await readFileAsDataUrlForServerUpload(file),
      mimeType: mime,
    };
  }
}

export interface StgUploadedProductImageResult {
  url: string;
  storagePath: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

export async function uploadStgProductImagesToStorage(
  files: File[],
  productIdHint = 'product',
  onProgress?: (progressPercent: number) => void
): Promise<StgUploadedProductImageResult[]> {
  if (!files || files.length === 0) {
    throw new Error('আপলোড করার জন্য কমপক্ষে একটি ছবি নির্বাচন করুন।');
  }

  const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  const maxBytes = 10 * 1024 * 1024;
  const cleanProductId =
    String(productIdHint || 'product')
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 64) || 'product';

  // Deduplicate identical files selected in the same upload batch
  const uniqueFiles: File[] = [];
  const batchSeen = new Set<string>();
  for (const file of files) {
    const mime = (file.type || '').toLowerCase();
    if (!allowedMimeTypes.includes(mime)) {
      throw new Error(
        `"${file.name}" ফাইলটি সঠিক নয়। শুধুমাত্র JPG, PNG অথবা WEBP ছবি আপলোড করা যাবে।`
      );
    }
    if (file.size <= 0 || file.size > maxBytes) {
      throw new Error(
        `"${file.name}" ছবির সাইজ সর্বোচ্চ ১০ মেগাবাইট (10MB) হতে পারবে।`
      );
    }
    const sig = `${file.name}:${file.size}:${file.lastModified}`;
    if (!batchSeen.has(sig)) {
      batchSeen.add(sig);
      uniqueFiles.push(file);
    }
  }

  const results: StgUploadedProductImageResult[] = [];
  const total = uniqueFiles.length;

  for (let i = 0; i < total; i++) {
    const file = uniqueFiles[i];
    const sigKey = `${cleanProductId}:${file.name}:${file.size}:${file.lastModified}`;
    const cachedResult = stgSessionUploadedFileCache.get(sigKey);
    if (cachedResult) {
      results.push(cachedResult);
      onProgress?.(Math.round(((i + 1) / total) * 100));
      continue;
    }

    const safeFileName =
      file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || `product_${i + 1}.jpg`;
    const storagePath = `products/stg-${cleanProductId}/${Date.now()}_${i}_${safeFileName}`;

    const emitFileProgress = (filePct: number) => {
      const overall = Math.round(((i + filePct / 100) / total) * 100);
      onProgress?.(Math.max(5, Math.min(99, overall)));
    };
    emitFileProgress(15);

    let uploadedItem: StgUploadedProductImageResult | null = null;

    if (!stgFirebaseStorageUnavailable) {
      try {
        const storage = getStorage(app);
        const storageRef = ref(storage, storagePath);
        const uploadTask = uploadBytesResumable(storageRef, file, {
          contentType: file.type || 'image/jpeg',
        });

        const downloadUrl = await new Promise<string>((resolve, reject) => {
          const timeoutId = setTimeout(() => {
            uploadTask.cancel();
            reject(new Error('STORAGE_UPLOAD_TIMEOUT'));
          }, 3500);

          uploadTask.on(
            'state_changed',
            (snapshot) => {
              if (snapshot.totalBytes > 0) {
                const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
                emitFileProgress(Math.max(15, Math.min(95, pct)));
              }
            },
            (err) => {
              clearTimeout(timeoutId);
              reject(err);
            },
            async () => {
              clearTimeout(timeoutId);
              try {
                const url = await getDownloadURL(uploadTask.snapshot.ref);
                resolve(url);
              } catch (urlErr) {
                reject(urlErr);
              }
            }
          );
        });

        const normUrl = normalizeStgImageUrl(downloadUrl);
        if (normUrl) {
          uploadedItem = {
            url: normUrl,
            storagePath,
            fileName: safeFileName,
            fileSize: file.size,
            mimeType: file.type || 'image/jpeg',
          };
        }
      } catch {
        stgFirebaseStorageUnavailable = true;
      }
    }

    if (!uploadedItem) {
      emitFileProgress(45);
      const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
      if (!token) {
        throw new Error('অ্যাডমিন সেশন যাচাই করা যায়নি। অনুগ্রহ করে আবার লগইন করুন।');
      }
      const prepared = await prepareImagePayloadForServerUpload(file);
      emitFileProgress(75);
      const res = await fetch('/api/admin/stg/upload-product-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          productId: cleanProductId,
          fileName: safeFileName,
          mimeType: prepared.mimeType,
          base64Data: prepared.base64Data,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const normUrl = normalizeStgImageUrl(data?.imageUrl);
      if (!res.ok || !data?.ok || !normUrl) {
        throw new Error(data?.messageBn || 'প্রোডাক্ট ছবি আপলোড করতে ব্যর্থ হয়েছে।');
      }
      uploadedItem = {
        url: normUrl,
        storagePath: String(data.storagePath || storagePath),
        fileName: String(data.fileName || safeFileName),
        fileSize: Number(data.fileSize || file.size),
        mimeType: String(data.mimeType || prepared.mimeType),
      };
    }

    stgSessionUploadedFileCache.set(sigKey, uploadedItem);
    results.push(uploadedItem);
  }

  onProgress?.(100);
  return results;
}

export async function uploadStgBannerImageToStorage(
  file: File,
  projectId: StgProjectId,
  onProgress?: (progressPercent: number) => void
): Promise<StgUploadedBannerImageResult> {
  if (!file) {
    throw new Error('আপলোড করার জন্য একটি ব্যানার ছবি নির্বাচন করুন।');
  }
  const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  const mime = (file.type || '').toLowerCase();
  if (!allowedMimeTypes.includes(mime)) {
    throw new Error('শুধুমাত্র JPG, PNG অথবা WEBP ফরম্যাটের ব্যানার ছবি আপলোড করা যাবে।');
  }
  const maxBytes = 10 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('ব্যানার ছবির সাইজ সর্বোচ্চ ১০ মেগাবাইট (10MB) হতে পারবে।');
  }

  const safeFileName =
    file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'stg_banner.jpg';
  const storagePath = `banners/stg-${projectId}/${Date.now()}_${safeFileName}`;

  onProgress?.(15);

  if (!stgFirebaseStorageUnavailable) {
    try {
      const storage = getStorage(app);
      const storageRef = ref(storage, storagePath);
      const uploadTask = uploadBytesResumable(storageRef, file, {
        contentType: file.type || 'image/jpeg',
      });

      const downloadUrl = await new Promise<string>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
          uploadTask.cancel();
          reject(new Error('STORAGE_UPLOAD_TIMEOUT'));
        }, 3500);

        uploadTask.on(
          'state_changed',
          (snapshot) => {
            if (snapshot.totalBytes > 0) {
              const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
              onProgress?.(Math.max(15, Math.min(95, pct)));
            }
          },
          (err) => {
            clearTimeout(timeoutId);
            reject(err);
          },
          async () => {
            clearTimeout(timeoutId);
            try {
              const url = await getDownloadURL(uploadTask.snapshot.ref);
              resolve(url);
            } catch (urlErr) {
              reject(urlErr);
            }
          }
        );
      });

      const normUrl = normalizeStgImageUrl(downloadUrl);
      if (normUrl) {
        onProgress?.(100);
        return {
          imageUrl: normUrl,
          storagePath,
          fileName: safeFileName,
          fileSize: file.size,
          mimeType: file.type || 'image/jpeg',
        };
      }
    } catch {
      stgFirebaseStorageUnavailable = true;
    }
  }

  onProgress?.(45);
  const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
  if (!token) {
    throw new Error('অ্যাডমিন সেশন যাচাই করা যায়নি। অনুগ্রহ করে আবার লগইন করুন।');
  }
  const prepared = await prepareImagePayloadForServerUpload(file);
  onProgress?.(75);
  const res = await fetch('/api/admin/stg/upload-banner-image', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      projectId,
      fileName: safeFileName,
      mimeType: prepared.mimeType,
      base64Data: prepared.base64Data,
    }),
  });
  const data = await res.json().catch(() => ({}));
  const normUrl = normalizeStgImageUrl(data?.imageUrl);
  if (!res.ok || !data?.ok || !normUrl) {
    throw new Error(data?.messageBn || 'ব্যানার ছবি আপলোড করতে ব্যর্থ হয়েছে।');
  }
  onProgress?.(100);
  return {
    imageUrl: normUrl,
    storagePath: String(data.storagePath || storagePath),
    fileName: String(data.fileName || safeFileName),
    fileSize: Number(data.fileSize || file.size),
    mimeType: String(data.mimeType || prepared.mimeType),
  };
}

export async function adminSaveStgBanner(
  input: Omit<StgBannerRecord, 'createdAt' | 'updatedAt'> & {
    createdAt?: string;
  }
): Promise<StgBannerRecord> {
  const user = auth.currentUser;
  const nowIso = new Date().toISOString();
  const bannerId =
    input.bannerId && /^[a-zA-Z0-9_-]{2,128}$/.test(input.bannerId)
      ? input.bannerId
      : sanitizeStgDocId('stg-banner', input.titleBn || input.projectId);
  const starter = STARTER_STG_BANNERS.find((b) => b.bannerId === bannerId);

  const cleanImageUrl = clampString(input.imageUrl, 900000);
  if (cleanImageUrl.startsWith('data:image/')) {
    throw new Error('Firestore-এ Base64 ছবি সংরক্ষণ অনুমোদিত নয়। অনুগ্রহ করে ফাইল আপলোড ব্যবহার করুন।');
  }

  const payload: StgBannerRecord = stripUndefinedDeep({
    bannerId,
    projectId: input.projectId,
    titleBn: clampString(input.titleBn, 200) || STG_PROJECT_CONFIGS[input.projectId]?.nameBn || 'এস টি জি ব্যানার',
    subtitleBn: clampString(input.subtitleBn, 300),
    badgeTextBn: clampString(input.badgeTextBn, 200),
    bulletLinesBn: (input.bulletLinesBn || []).map((b) => clampString(b, 300)).filter(Boolean),
    imageUrl: cleanImageUrl || undefined,
    storagePath: input.storagePath ? clampString(input.storagePath, 500) : undefined,
    fileName: input.fileName ? clampString(input.fileName, 240) : undefined,
    fileSize: typeof input.fileSize === 'number' && Number.isFinite(input.fileSize) ? input.fileSize : undefined,
    mimeType: input.mimeType ? clampString(input.mimeType, 100) : undefined,
    themeStyle: input.themeStyle || 'purple_monthly',
    displayOrder: Math.max(1, Math.round(Number(input.displayOrder) || 1)),
    isActive: Boolean(input.isActive),
    isStarterSeed: Boolean(input.isStarterSeed ?? starter?.isStarterSeed),
    updatedByUid: clampString(user?.uid || 'admin', 128),
    updatedByEmail: clampString(user?.email || 'smhasibur01324@gmail.com', 180),
    createdAt: input.createdAt || starter?.createdAt || nowIso,
    updatedAt: nowIso,
  });

  const updateLocalBannerCache = (saved: StgBannerRecord) => {
    const existing = readCacheArray(BANNERS_CACHE_KEY, mapDocToStgBanner, 'bannerId');
    const filtered = existing.filter((b) => b.bannerId !== saved.bannerId);
    writeCacheArray(BANNERS_CACHE_KEY, [saved, ...filtered]);
  };

  try {
    await setDoc(doc(db, STG_BANNERS_COLLECTION, bannerId), payload);
    updateLocalBannerCache(payload);
    return payload;
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;
    const res = await fetch('/api/admin/stg/banners', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ banner: payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'ব্যানার সংরক্ষণ করতে ব্যর্থ হয়েছে।');
    }
    updateLocalBannerCache(payload);
    return payload;
  }
}

export async function adminDeleteStgBanner(banner: StgBannerRecord): Promise<void> {
  if (banner.storagePath && !banner.imageUrl?.startsWith('/uploads/')) {
    try {
      const storage = getStorage(app);
      await deleteObject(ref(storage, banner.storagePath));
    } catch {
      // Ignore storage object deletion failure if already removed
    }
  }

  const user = auth.currentUser;
  const nowIso = new Date().toISOString();
  const deactivatedPayload: StgBannerRecord = stripUndefinedDeep({
    bannerId: banner.bannerId,
    projectId: banner.projectId,
    titleBn: banner.titleBn || STG_PROJECT_CONFIGS[banner.projectId]?.nameBn || 'এস টি জি ব্যানার',
    subtitleBn: '',
    badgeTextBn: '',
    bulletLinesBn: [],
    imageUrl: '',
    themeStyle: banner.themeStyle || 'purple_monthly',
    displayOrder: banner.displayOrder || 1,
    isActive: false,
    isStarterSeed: Boolean(banner.isStarterSeed),
    updatedByUid: clampString(user?.uid || 'admin', 128),
    updatedByEmail: clampString(user?.email || 'smhasibur01324@gmail.com', 180),
    createdAt: banner.createdAt || nowIso,
    updatedAt: nowIso,
  });

  const updateLocalCacheOnDelete = () => {
    const existing = readCacheArray(BANNERS_CACHE_KEY, mapDocToStgBanner, 'bannerId');
    const filtered = existing.filter((b) => b.bannerId !== banner.bannerId);
    writeCacheArray(BANNERS_CACHE_KEY, [deactivatedPayload, ...filtered]);
  };

  try {
    await setDoc(doc(db, STG_BANNERS_COLLECTION, banner.bannerId), deactivatedPayload);
    updateLocalCacheOnDelete();
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;
    const res = await fetch(
      `/api/admin/stg/banners/${encodeURIComponent(banner.bannerId)}`,
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ projectId: banner.projectId }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'ব্যানার মুছে ফেলতে ব্যর্থ হয়েছে।');
    }
    updateLocalCacheOnDelete();
  }
}

export interface AdminUpdateStgOrderAndCourierInput {
  order: StgOrderRecord;
  status?: StgOrderStatus;
  courierName?: string;
  courierTrackingUrl?: string;
  courierTrackingId?: string;
  courierBookingDate?: string;
  courierStatus?: string;
  deliveryChargeBdt?: number;
  adminNote?: string;
}

export async function adminSaveStgOrderCourierAndStatus(
  input: AdminUpdateStgOrderAndCourierInput
): Promise<StgOrderRecord> {
  const { order } = input;
  const user = auth.currentUser;
  const nowIso = new Date().toISOString();

  const nextStatus: StgOrderStatus = input.status ?? order.status;

  // Enforce payment guard on STG মাসের বাজার & STG Wholesale before Processing/Shipped/Delivered
  if (
    nextStatus === 'confirmed' ||
    nextStatus === 'processing' ||
    nextStatus === 'shipped' ||
    nextStatus === 'delivered'
  ) {
    const guard = canStgOrderMoveToProcessing(order);
    if (!guard.allowed) {
      throw new Error(
        guard.reasonBn ||
          'এই অর্ডারের ফুল পেমেন্ট সম্পন্ন না হওয়া পর্যন্ত Processing বা Shipped করা যাবে না।'
      );
    }
  }

  const rawTrackingUrl =
    input.courierTrackingUrl !== undefined
      ? input.courierTrackingUrl
      : order.courierTrackingUrl || '';
  const urlValidation = validateStgCourierTrackingUrl(rawTrackingUrl);
  if (!urlValidation.valid) {
    throw new Error(
      urlValidation.errorBn ||
        'অনুগ্রহ করে একটি বৈধ কুরিয়ার ট্র্যাকিং লিংক (https:// বা http:// সহ) প্রদান করুন।'
    );
  }

  const nextCourierName =
    input.courierName !== undefined
      ? clampString(input.courierName, 120)
      : order.courierName || '';
  const nextCourierTrackingId =
    input.courierTrackingId !== undefined
      ? clampString(input.courierTrackingId, 120)
      : order.courierTrackingId || '';
  const nextCourierBookingDate =
    input.courierBookingDate !== undefined
      ? clampString(input.courierBookingDate, 64)
      : order.courierBookingDate || '';
  const nextCourierStatus =
    input.courierStatus !== undefined
      ? clampString(input.courierStatus, 120)
      : order.courierStatus || '';
  const nextAdminNote =
    input.adminNote !== undefined
      ? clampString(input.adminNote, 500)
      : order.adminNote || '';

  const deliveryChargeBdt =
    input.deliveryChargeBdt !== undefined && Number.isFinite(Number(input.deliveryChargeBdt))
      ? Math.max(0, roundStgCurrency(Number(input.deliveryChargeBdt)))
      : order.deliveryChargeBdt ?? 0;

  const hasCourierMutation =
    input.courierName !== undefined ||
    input.courierTrackingUrl !== undefined ||
    input.courierTrackingId !== undefined ||
    input.courierBookingDate !== undefined ||
    input.courierStatus !== undefined;

  const memoSerialNumber = getStgOrderMemoSerialNumber(order);

  const updated: StgOrderRecord = stripUndefinedDeep({
    ...order,
    memoSerialNumber,
    resellerName: order.resellerName || order.customerName,
    resellerPhone: order.resellerPhone || order.customerPhone,
    deliveryChargeBdt,
    status: nextStatus,
    courierName: nextCourierName || undefined,
    courierTrackingUrl: urlValidation.normalizedUrl || undefined,
    courierTrackingId: nextCourierTrackingId || undefined,
    courierBookingDate: nextCourierBookingDate || undefined,
    courierStatus: nextCourierStatus || undefined,
    courierUpdatedAt: hasCourierMutation ? nowIso : order.courierUpdatedAt,
    adminNote: nextAdminNote || undefined,
    updatedByUid: clampString(user?.uid || 'admin', 128),
    updatedByEmail: clampString(user?.email || 'smhasibur01324@gmail.com', 180),
    updatedAt: nowIso,
  });

  const updateLocalOrderCache = (saved: StgOrderRecord) => {
    const existing = readCacheArray(ORDERS_CACHE_KEY, mapDocToStgOrder, 'orderId');
    const filtered = existing.filter((o) => o.orderId !== saved.orderId);
    writeCacheArray(ORDERS_CACHE_KEY, [saved, ...filtered]);
  };

  const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
  let directSaved = false;
  try {
    await setDoc(doc(db, STG_ORDERS_COLLECTION, order.orderId), updated);
    directSaved = true;
    updateLocalOrderCache(updated);
  } catch (clientErr) {
    if (!token) throw clientErr;
  }

  // Always sync with authoritative server route when status changes (or fallback if direct setDoc failed)
  if (!directSaved || (updated.projectId === 'stg_wholesale' && updated.status === 'delivered')) {
    if (token) {
      const res = await fetch('/api/admin/stg/orders/status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          orderId: order.orderId,
          status: nextStatus,
          adminNote: nextAdminNote,
          courierName: nextCourierName,
          courierTrackingUrl: urlValidation.normalizedUrl,
          courierTrackingId: nextCourierTrackingId,
          courierBookingDate: nextCourierBookingDate,
          courierStatus: nextCourierStatus,
          deliveryChargeBdt,
          orderSnapshot: updated,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!directSaved && (!res.ok || !data?.ok)) {
        throw new Error(
          data?.messageBn || 'অর্ডার মেমো ও কুরিয়ার তথ্য আপডেট করতে ব্যর্থ হয়েছে।'
        );
      }
      updateLocalOrderCache(updated);
    }
  }
  return updated;
}

export async function adminUpdateStgOrderStatus(
  order: StgOrderRecord,
  nextStatus: StgOrderStatus,
  adminNote?: string
): Promise<StgOrderRecord> {
  return adminSaveStgOrderCourierAndStatus({
    order,
    status: nextStatus,
    adminNote,
  });
}

// ============================================================================
// 8. CUSTOMER ORDER SUBMISSION (ISOLATED PER STG PROJECT + MINIMUM ORDER GATE)
// ============================================================================

export interface SubmitStgOrderInput {
  projectId: StgProjectId;
  customerUid?: string | null;
  resellerName?: string | null;
  resellerPhone?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  deliveryAddress: string;
  district?: string;
  notes?: string;
  cartEntries: StgCartEntry[];
  catalogProducts: StgProductRecord[];
}

export async function submitStgProjectOrder(
  input: SubmitStgOrderInput
): Promise<StgOrderRecord> {
  const config = STG_PROJECT_CONFIGS[input.projectId];
  if (!config) {
    throw new Error('অবৈধ STG প্রজেক্ট নির্বাচন করা হয়েছে।');
  }

  const cleanName = clampString(input.customerName, 160);
  const cleanPhone = clampString(input.customerPhone, 30);
  const cleanAddress = clampString(input.deliveryAddress, 500);

  if (cleanName.length < 2) {
    throw new Error('অনুগ্রহ করে গ্রাহকের পূর্ণ নাম লিখুন।');
  }
  if (!/^01[3-9]\d{8}$/.test(cleanPhone.replace(/[\s-]/g, ''))) {
    throw new Error('অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নাম্বার (01XXXXXXXXX) দিন।');
  }
  if (cleanAddress.length < 5) {
    throw new Error('অনুগ্রহ করে ডেলিভারির সম্পূর্ণ ঠিকানা লিখুন।');
  }

  const summary = calculateStgCartSummary(
    input.cartEntries,
    input.catalogProducts,
    input.projectId
  );

  if (summary.items.length === 0 || summary.totalQuantity <= 0) {
    throw new Error('আপনার কার্টে কোনো পণ্য নেই।');
  }

  if (!summary.meetsMinimumOrder) {
    throw new Error(
      `${config.nameBn}-এ সর্বনিম্ন অর্ডার ৳${formatStgAmount(
        config.minimumOrderBdt
      )} হতে হবে। আরও ৳${formatStgAmount(summary.shortfallAmountBdt)} মূল্যের পণ্য যোগ করুন।`
    );
  }

  // Verify stock availability
  const prodById = new Map<string, StgProductRecord>(
    input.catalogProducts.map((p) => [p.productId, p])
  );
  for (const item of summary.items) {
    const prod = prodById.get(item.productId);
    if (!prod || prod.stockQuantity < item.quantity) {
      throw new Error(
        `"${item.productName}" পণ্যের পর্যাপ্ত স্টক নেই (বর্তমান স্টক: ${prod?.stockQuantity ?? 0})।`
      );
    }
  }

  const nowIso = new Date().toISOString();
  const shortRand = Math.floor(1000 + Math.random() * 9000);
  const orderId = `${config.orderIdPrefix}-${Date.now().toString().slice(-6)}-${shortRand}`;
  const memoSerialNumber = getStgOrderMemoSerialNumber({
    orderId,
    memoSerialNumber: undefined,
    projectId: input.projectId,
  });

  const cleanResellerName =
    clampString(input.resellerName || auth.currentUser?.displayName || cleanName, 160) ||
    cleanName;
  const cleanResellerPhone =
    clampString(input.resellerPhone || cleanPhone, 30).replace(/[\s-]/g, '') ||
    cleanPhone.replace(/[\s-]/g, '');

  const orderRecord: StgOrderRecord = stripUndefinedDeep({
    orderId,
    memoSerialNumber,
    projectId: input.projectId,
    projectNameBn: config.nameBn,
    orderTypeLabelBn: config.orderTypeLabelBn,
    customerUid: clampString(input.customerUid || auth.currentUser?.uid || 'guest', 128),
    resellerName: cleanResellerName,
    resellerPhone: cleanResellerPhone,
    customerName: cleanName,
    customerPhone: cleanPhone.replace(/[\s-]/g, ''),
    customerEmail: clampString(input.customerEmail || auth.currentUser?.email || '', 180) || undefined,
    deliveryAddress: cleanAddress,
    district: clampString(input.district, 100) || undefined,
    notes: clampString(input.notes, 500) || undefined,
    items: summary.items,
    totalQuantity: summary.totalQuantity,
    totalMainPriceBdt: summary.totalMainPriceBdt,
    discountRatePercent: summary.discountRatePercent,
    discountAmountBdt: summary.discountAmountBdt,
    wholesaleBonusRatePercent: summary.wholesaleBonusRatePercent,
    wholesaleBonusProductValueBdt: summary.wholesaleBonusProductValueBdt,
    totalReceivableProductValueBdt: summary.totalReceivableProductValueBdt,
    deliveryChargeBdt: 0,
    finalPayableAmountBdt: summary.finalPayableAmountBdt,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  try {
    await setDoc(doc(db, STG_ORDERS_COLLECTION, orderId), orderRecord);
    // Best-effort stock decrement (decoupled from order creation so customer order never fails on product permissions)
    try {
      const batch = writeBatch(db);
      for (const item of summary.items) {
        const prod = prodById.get(item.productId);
        if (prod) {
          const updatedProd: StgProductRecord = stripUndefinedDeep({
            ...prod,
            stockQuantity: Math.max(0, prod.stockQuantity - item.quantity),
            updatedAt: nowIso,
          });
          batch.set(doc(db, STG_PRODUCTS_COLLECTION, prod.productId), updatedProd);
        }
      }
      await batch.commit();
    } catch {
      // Stock decrement is handled best-effort or by admin/server
    }
  } catch {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    const res = await fetch('/api/stg/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ order: orderRecord }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'অর্ডার সাবমিট করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    }
  }

  // Update local order cache immediately
  const existingCached = readCacheArray(ORDERS_CACHE_KEY, mapDocToStgOrder, 'orderId');
  writeCacheArray(ORDERS_CACHE_KEY, [orderRecord, ...existingCached]);

  // Clear only this STG project's cart
  clearStgProjectCart(input.projectId);

  return orderRecord;
}

// ============================================================================
// 9. THREE-STEP CHECKOUT & AUTHORITATIVE SERVER PAYMENT ACTIONS
// ============================================================================

export const STG_PENDING_GATEWAY_CHECKOUT_STORAGE_KEY =
  'alfatiha_stg_pending_gateway_checkout_v1';
export const STG_CONFIRMED_GATEWAY_ORDER_STORAGE_KEY =
  'alfatiha_stg_confirmed_gateway_order_v1';

export interface StgServerCheckoutPayload {
  projectId: StgProjectId;
  orderMode: StgOrderMode;
  paymentOption: StgPaymentOption;
  customerName: string;
  customerPhone: string;
  alternatePhone?: string;
  district: string;
  deliveryAddress: string;
  notes?: string;
  resellerName?: string;
  resellerPhone?: string;
  cartEntries: StgCartEntry[];
  idempotencyKey: string;
}

function appendOrderToLocalCache(order: StgOrderRecord): void {
  const existing = readCacheArray(ORDERS_CACHE_KEY, mapDocToStgOrder, 'orderId').filter(
    (o) => o.orderId !== order.orderId
  );
  writeCacheArray(ORDERS_CACHE_KEY, [order, ...existing]);
}

export async function payStgOrderWithWalletServer(
  payload: StgServerCheckoutPayload
): Promise<{
  ok: boolean;
  alreadyProcessed?: boolean;
  order: StgOrderRecord;
  walletBalanceAfterBdt?: number;
  messageBn: string;
}> {
  const token = await getValidIdTokenSafe(auth.currentUser);
  if (!token) {
    throw new Error('অ্যাকাউন্ট ব্যালেন্স দিয়ে পেমেন্ট করতে অনুগ্রহ করে লগইন করুন।');
  }

  const res = await fetch('/api/stg/checkout/pay-with-wallet', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.order) {
    throw new Error(
      data?.messageBn || 'অ্যাকাউন্ট ব্যালেন্স থেকে পেমেন্ট সম্পন্ন করা যায়নি।'
    );
  }

  const mappedOrder = mapDocToStgOrder(String(data.order.orderId || ''), data.order);
  appendOrderToLocalCache(mappedOrder);
  clearStgProjectCart(mappedOrder.projectId);

  return {
    ok: true,
    alreadyProcessed: Boolean(data.alreadyProcessed),
    order: mappedOrder,
    walletBalanceAfterBdt:
      typeof data.walletBalanceAfterBdt === 'number'
        ? data.walletBalanceAfterBdt
        : undefined,
    messageBn: String(data.messageBn || 'অর্ডার ও পেমেন্ট সফলভাবে সম্পন্ন হয়েছে!'),
  };
}

export async function initiateStgOrderGatewayCheckout(
  payload: StgServerCheckoutPayload & { preferredMethod?: string }
): Promise<{
  ok: boolean;
  invoiceId: string;
  paymentUrl: string;
  payNowBdt: number;
  orderId: string;
}> {
  const token = await getValidIdTokenSafe(auth.currentUser);
  if (!token) {
    throw new Error('অনলাইন পেমেন্ট শুরু করতে অনুগ্রহ করে লগইন করুন।');
  }

  const res = await fetch('/api/stg/checkout/initiate-gateway', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.paymentUrl || !data?.invoiceId) {
    throw new Error(
      data?.messageBn || 'পেমেন্ট গেটওয়ে ইনভয়েস তৈরি করা যায়নি। আবার চেষ্টা করুন।'
    );
  }

  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(
        STG_PENDING_GATEWAY_CHECKOUT_STORAGE_KEY,
        JSON.stringify({
          invoiceId: data.invoiceId,
          projectId: payload.projectId,
          orderId: data.orderId,
          payNowBdt: data.payNowBdt,
          createdAt: new Date().toISOString(),
        })
      );
    } catch {
      // ignore
    }
  }

  return {
    ok: true,
    invoiceId: String(data.invoiceId),
    paymentUrl: String(data.paymentUrl),
    payNowBdt: Number(data.payNowBdt || 0),
    orderId: String(data.orderId || ''),
  };
}

export async function completeStgOrderGatewayCheckout(
  invoiceId: string
): Promise<{
  ok: boolean;
  alreadySettled: boolean;
  order?: StgOrderRecord;
  messageBn: string;
}> {
  const token = await getValidIdTokenSafe(auth.currentUser);
  if (!token) {
    return {
      ok: false,
      alreadySettled: false,
      messageBn: 'পেমেন্ট যাচাই করতে অনুগ্রহ করে লগইন করুন।',
    };
  }

  const res = await fetch('/api/stg/checkout/complete-gateway', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ invoice_id: invoiceId }),
  });
  const data = await res.json().catch(() => ({}));

  if (!res.ok || !data?.ok || !data?.order) {
    return {
      ok: false,
      alreadySettled: Boolean(data?.alreadySettled),
      messageBn:
        data?.messageBn || 'অনলাইন পেমেন্ট যাচাই সম্পন্ন হয়নি। কোনো অর্ডার তৈরি হয়নি।',
    };
  }

  const mappedOrder = mapDocToStgOrder(String(data.order.orderId || ''), data.order);
  appendOrderToLocalCache(mappedOrder);
  clearStgProjectCart(mappedOrder.projectId);

  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(STG_PENDING_GATEWAY_CHECKOUT_STORAGE_KEY);
      window.sessionStorage.setItem(
        STG_CONFIRMED_GATEWAY_ORDER_STORAGE_KEY,
        JSON.stringify(mappedOrder)
      );
    } catch {
      // ignore
    }
  }

  return {
    ok: true,
    alreadySettled: Boolean(data.alreadySettled),
    order: mappedOrder,
    messageBn: String(data.messageBn || 'পেমেন্ট যাচাই ও অর্ডার সফলভাবে সম্পন্ন হয়েছে!'),
  };
}

// ============================================================================
// 10. STG WHOLESALE 5% EXTRA-PRODUCT COMMISSION (STRICTLY NON-CASH)
// ============================================================================

export function mapDocToStgWholesaleCommission(
  docId: string,
  data: Record<string, unknown>
): StgWholesaleCommissionRecord {
  const createdIso = toIsoStringSafe(data.createdAt);
  const updatedIso = toIsoStringSafe(data.updatedAt, createdIso);
  const rawCommStatus = String(data.commissionStatus || 'calculated');
  const validComm: StgWholesaleCommissionStatus[] = [
    'pending',
    'eligible',
    'calculated',
    'fulfilled',
  ];
  const commissionStatus: StgWholesaleCommissionStatus = validComm.includes(
    rawCommStatus as StgWholesaleCommissionStatus
  )
    ? (rawCommStatus as StgWholesaleCommissionStatus)
    : 'calculated';

  const rawFulfil = String(data.fulfilmentStatus || 'ready_to_fulfill');
  const validFulfil: StgWholesaleFulfilmentStatus[] = [
    'awaiting_order_completion',
    'ready_to_fulfill',
    'fulfilled',
  ];
  const fulfilmentStatus: StgWholesaleFulfilmentStatus = validFulfil.includes(
    rawFulfil as StgWholesaleFulfilmentStatus
  )
    ? (rawFulfil as StgWholesaleFulfilmentStatus)
    : commissionStatus === 'fulfilled'
      ? 'fulfilled'
      : 'ready_to_fulfill';

  const subtotal = roundStgCurrency(Math.max(0, Number(data.wholesaleSubtotalBdt) || 0));
  const commissionPercent = roundStgCurrency(Number(data.commissionPercent ?? 5) || 5);
  const extraProductValueBdt =
    typeof data.extraProductValueBdt === 'number' && Number.isFinite(data.extraProductValueBdt)
      ? roundStgCurrency(Math.max(0, data.extraProductValueBdt))
      : roundStgCurrency((subtotal * commissionPercent) / 100);

  return {
    commissionId: docId || clampString(data.commissionId, 160),
    orderId: clampString(data.orderId, 128),
    memoSerialNumber: clampString(data.memoSerialNumber, 64) || undefined,
    projectId: 'stg_wholesale',
    resellerUid: clampString(data.resellerUid, 128) || 'guest',
    resellerName: clampString(data.resellerName, 160) || 'Reseller',
    resellerPhone: clampString(data.resellerPhone, 30) || '',
    orderDate: toIsoStringSafe(data.orderDate, createdIso),
    wholesaleSubtotalBdt: subtotal,
    commissionPercent,
    extraProductValueBdt,
    orderCompletedAt: data.orderCompletedAt ? toIsoStringSafe(data.orderCompletedAt) : undefined,
    commissionStatus,
    fulfilmentStatus,
    adminNote: clampString(data.adminNote, 500) || undefined,
    fulfilledAt: data.fulfilledAt ? toIsoStringSafe(data.fulfilledAt) : undefined,
    fulfilledByUid: typeof data.fulfilledByUid === 'string' ? data.fulfilledByUid : undefined,
    fulfilledByEmail: typeof data.fulfilledByEmail === 'string' ? data.fulfilledByEmail : undefined,
    isCashCommission: false,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

/**
 * Computes consistent STG Wholesale commission overview by merging:
 * 1) Persisted stgWholesaleCommissions docs (authoritative calculated / fulfilled records)
 * 2) Delivered wholesale orders not yet materialized in stgWholesaleCommissions
 * 3) Pending / Processing wholesale orders (shown as pending with ৳0 earned commission until delivered)
 */
export function buildMergedWholesaleCommissionList(
  persistedCommissions: StgWholesaleCommissionRecord[],
  wholesaleOrders: StgOrderRecord[]
): StgWholesaleCommissionRecord[] {
  const byOrderId = new Map<string, StgWholesaleCommissionRecord>();

  for (const c of persistedCommissions) {
    if (c && c.orderId) {
      byOrderId.set(c.orderId, c);
    }
  }

  for (const ord of wholesaleOrders) {
    if (!ord || ord.projectId !== 'stg_wholesale') continue;
    const subtotal = roundStgCurrency(Math.max(0, Number(ord.finalPayableAmountBdt) || 0));
    if (subtotal <= 0) continue;

    if (ord.status === 'delivered') {
      if (!byOrderId.has(ord.orderId)) {
        const extraVal = roundStgCurrency(subtotal * 0.05);
        byOrderId.set(ord.orderId, {
          commissionId: `WCOMM-${ord.orderId}`,
          orderId: ord.orderId,
          memoSerialNumber: ord.memoSerialNumber || getStgOrderMemoSerialNumber(ord),
          projectId: 'stg_wholesale',
          resellerUid: ord.customerUid,
          resellerName: ord.resellerName || ord.customerName || 'Reseller',
          resellerPhone: ord.resellerPhone || ord.customerPhone || '',
          orderDate: ord.createdAt,
          wholesaleSubtotalBdt: subtotal,
          commissionPercent: 5,
          extraProductValueBdt: extraVal,
          orderCompletedAt: ord.updatedAt,
          commissionStatus: 'calculated',
          fulfilmentStatus: 'ready_to_fulfill',
          isCashCommission: false,
          createdAt: ord.updatedAt || ord.createdAt,
          updatedAt: ord.updatedAt || ord.createdAt,
        });
      }
    } else if (ord.status !== 'cancelled') {
      if (!byOrderId.has(ord.orderId)) {
        byOrderId.set(ord.orderId, {
          commissionId: `WCOMM-${ord.orderId}`,
          orderId: ord.orderId,
          memoSerialNumber: ord.memoSerialNumber || getStgOrderMemoSerialNumber(ord),
          projectId: 'stg_wholesale',
          resellerUid: ord.customerUid,
          resellerName: ord.resellerName || ord.customerName || 'Reseller',
          resellerPhone: ord.resellerPhone || ord.customerPhone || '',
          orderDate: ord.createdAt,
          wholesaleSubtotalBdt: subtotal,
          commissionPercent: 5,
          extraProductValueBdt: 0,
          commissionStatus: 'pending',
          fulfilmentStatus: 'awaiting_order_completion',
          isCashCommission: false,
          createdAt: ord.createdAt,
          updatedAt: ord.updatedAt,
        });
      }
    }
  }

  return Array.from(byOrderId.values()).sort((a, b) =>
    String(b.orderDate || b.createdAt).localeCompare(String(a.orderDate || a.createdAt))
  );
}

export function subscribeToAdminStgWholesaleCommissions(
  onData: (commissions: StgWholesaleCommissionRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const fetchFallbackFromServer = async (): Promise<StgWholesaleCommissionRecord[] | null> => {
    return stgReadCoalescer.coalesce('stg:wholesale_commissions:admin:api', async () => {
      const token = await getValidIdTokenSafe(auth.currentUser);
      if (!token) return null;
      const res = await fetch('/api/admin/stg/wholesale-commissions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && Array.isArray(data.commissions)) {
        return data.commissions.map((d: Record<string, unknown>) =>
          mapDocToStgWholesaleCommission(String(d.commissionId || ''), d)
        );
      }
      return null;
    });
  };

  return createSharedMulticastSubscription<StgWholesaleCommissionRecord[]>({
    key: 'stg:wholesale_commissions:admin',
    getInitialValue: () => stgAdminCommissionsPrivateCache.get('admin') ?? undefined,
    onData,
    onError,
    startListener: (emit, emitError) => {
      let disposed = false;

      if (isQuotaCircuitOpen()) {
        emit(stgAdminCommissionsPrivateCache.get('admin') || []);
        return () => {
          disposed = true;
        };
      }

      const unsub = onSnapshot(
        collection(db, STG_WHOLESALE_COMMISSIONS_COLLECTION),
        (snapshot) => {
          const docs = snapshot.docs.map((d) =>
            mapDocToStgWholesaleCommission(d.id, d.data() as Record<string, unknown>)
          );
          docs.sort((a, b) =>
            String(b.orderDate || b.createdAt).localeCompare(String(a.orderDate || a.createdAt))
          );
          stgAdminCommissionsPrivateCache.set('admin', docs);
          emit(docs);
        },
        (error) => {
          if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
            emit(stgAdminCommissionsPrivateCache.get('admin') || []);
            return;
          }
          // Fallback to coalesced server API only when client onSnapshot errors
          fetchFallbackFromServer()
            .then((mapped) => {
              if (!disposed && mapped) {
                stgAdminCommissionsPrivateCache.set('admin', mapped);
                emit(mapped);
              } else if (!disposed) {
                emit(stgAdminCommissionsPrivateCache.get('admin') || []);
                emitError(error instanceof Error ? error : new Error(String(error)));
              }
            })
            .catch(() => {
              if (!disposed) {
                emit(stgAdminCommissionsPrivateCache.get('admin') || []);
                emitError(error instanceof Error ? error : new Error(String(error)));
              }
            });
        }
      );

      return () => {
        disposed = true;
        unsub();
      };
    },
  });
}

export function subscribeToUserStgWholesaleCommissions(
  resellerUid: string | null | undefined,
  onData: (commissions: StgWholesaleCommissionRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanUid = String(resellerUid || '').trim();
  if (!cleanUid) {
    onData([]);
    return () => {};
  }

  return createSharedMulticastSubscription<StgWholesaleCommissionRecord[]>({
    key: `stg:wholesale_commissions:user:${cleanUid}`,
    getInitialValue: () => stgUserCommissionsPrivateCache.get(cleanUid) ?? undefined,
    onData,
    onError,
    startListener: (emit, emitError) => {
      let disposed = false;

      if (isQuotaCircuitOpen()) {
        emit(stgUserCommissionsPrivateCache.get(cleanUid) || []);
        return () => {
          disposed = true;
        };
      }

      const q = query(
        collection(db, STG_WHOLESALE_COMMISSIONS_COLLECTION),
        where('resellerUid', '==', cleanUid)
      );

      const unsub = onSnapshot(
        q,
        (snapshot) => {
          const docs = snapshot.docs
            .map((d) => mapDocToStgWholesaleCommission(d.id, d.data() as Record<string, unknown>))
            .filter((c) => c.resellerUid === cleanUid);
          docs.sort((a, b) =>
            String(b.orderDate || b.createdAt).localeCompare(String(a.orderDate || a.createdAt))
          );
          stgUserCommissionsPrivateCache.set(cleanUid, docs);
          emit(docs);
        },
        (error) => {
          if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
            emit(stgUserCommissionsPrivateCache.get(cleanUid) || []);
            return;
          }
          // Fallback to coalesced server API only when client onSnapshot errors
          stgReadCoalescer
            .coalesce(`stg:wholesale_commissions:user:${cleanUid}:api`, async () => {
              const token = await getValidIdTokenSafe(auth.currentUser);
              if (!token) return null;
              const res = await fetch('/api/stg/my-wholesale-commissions', {
                headers: { Authorization: `Bearer ${token}` },
              });
              const data = await res.json().catch(() => ({}));
              if (res.ok && data?.ok && Array.isArray(data.commissions)) {
                return data.commissions
                  .map((d: Record<string, unknown>) =>
                    mapDocToStgWholesaleCommission(String(d.commissionId || ''), d)
                  )
                  .filter((c: StgWholesaleCommissionRecord) => c.resellerUid === cleanUid);
              }
              return null;
            })
            .then((mapped) => {
              if (!disposed && mapped) {
                stgUserCommissionsPrivateCache.set(cleanUid, mapped);
                emit(mapped);
              } else if (!disposed) {
                emit(stgUserCommissionsPrivateCache.get(cleanUid) || []);
                emitError(error instanceof Error ? error : new Error(String(error)));
              }
            })
            .catch(() => {
              if (!disposed) {
                emit(stgUserCommissionsPrivateCache.get(cleanUid) || []);
                emitError(error instanceof Error ? error : new Error(String(error)));
              }
            });
        }
      );

      return () => {
        disposed = true;
        unsub();
      };
    },
  });
}

export async function adminUpdateStgWholesaleCommission(params: {
  commission: StgWholesaleCommissionRecord;
  status: 'calculated' | 'fulfilled';
  adminNote?: string;
}): Promise<StgWholesaleCommissionRecord> {
  const { commission, status, adminNote } = params;
  const user = auth.currentUser;
  const nowIso = new Date().toISOString();
  const cleanNote = clampString(adminNote ?? commission.adminNote ?? '', 500);

  const updated: StgWholesaleCommissionRecord = stripUndefinedDeep({
    ...commission,
    commissionStatus: status === 'fulfilled' ? 'fulfilled' : 'calculated',
    fulfilmentStatus: status === 'fulfilled' ? 'fulfilled' : 'ready_to_fulfill',
    ...(cleanNote ? { adminNote: cleanNote } : {}),
    ...(status === 'fulfilled'
      ? {
          fulfilledAt: commission.fulfilledAt || nowIso,
          fulfilledByUid: clampString(user?.uid || 'admin', 128),
          fulfilledByEmail: clampString(user?.email || 'smhasibur01324@gmail.com', 180),
        }
      : {}),
    isCashCommission: false,
    updatedAt: nowIso,
  });

  const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
  let directSaved = false;
  try {
    await setDoc(
      doc(db, STG_WHOLESALE_COMMISSIONS_COLLECTION, commission.commissionId),
      updated,
      { merge: true }
    );
    directSaved = true;
  } catch (clientErr) {
    if (!token) throw clientErr;
  }

  if (token) {
    const res = await fetch(
      `/api/admin/stg/wholesale-commissions/${encodeURIComponent(commission.commissionId)}/status`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status,
          adminNote: cleanNote,
          snapshot: updated,
        }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!directSaved && (!res.ok || !data?.ok)) {
      throw new Error(data?.messageBn || 'হোলসেল কমিশন আপডেট করতে ব্যর্থ হয়েছে।');
    }
  }

  const existing = readCacheArray(
    WHOLESALE_COMMISSIONS_CACHE_KEY,
    mapDocToStgWholesaleCommission,
    'commissionId'
  ).filter((c) => c.commissionId !== updated.commissionId);
  writeCacheArray(WHOLESALE_COMMISSIONS_CACHE_KEY, [updated, ...existing]);

  return updated;
}


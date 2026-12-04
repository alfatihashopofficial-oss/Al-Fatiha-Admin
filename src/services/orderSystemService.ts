import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  createSharedMulticastSubscription,
  db,
  getCachedLocalOrders,
  getValidIdTokenSafe,
  isFirestoreQuotaError,
  isOfflineOrTokenServiceError,
  isQuotaCircuitOpen,
  saveLocalOrderRecord,
} from './firebaseClient';
import {
  BestSellingProductRank,
  CourierCustomerHistoryReport,
  CourierIntegrationConfig,
  CustomerReportResult,
  CustomerRiskLevel,
  DeliveryZoneType,
  FreeDeliveryEligibilityStatus,
  OrderCartItem,
  OrderLifecycleStatus,
  OrderPaymentType,
  OrderRecord,
  PaymentGatewayConfig,
  ProductItem,
  ResellerOrderType,
  StoreSettingsConfig,
} from '../types/commerce';
import { getZoneForDistrict } from './bangladeshLocations';
import {
  compactOrderImageForFirestore,
  extractValidProductImageUrl,
  formatSelectedVariant,
  isValidOrderImageUrl,
  resolveProductColorVariantImage,
  sanitizeOrderRecordForFirestore,
} from '../utils/orderImageResolver';

const CUSTOMER_REPORTS_CACHE_KEY = 'alfatiha_customer_reports_cache_v1';
const PAYMENT_GATEWAYS_CACHE_KEY = 'alfatiha_payment_gateways_cache_v1';
const COURIER_SETTINGS_CACHE_KEY = 'alfatiha_courier_settings_cache_v1';

function readCachedCustomerReports(): Record<string, CustomerReportResult> {
  try {
    const raw = localStorage.getItem(CUSTOMER_REPORTS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCachedCustomerReport(report: CustomerReportResult): void {
  if (!report.mobile) return;
  try {
    const existing = readCachedCustomerReports();
    existing[report.mobile] = report;
    localStorage.setItem(CUSTOMER_REPORTS_CACHE_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage quota errors
  }
}

function computeReportFromCounts(params: {
  mobile: string;
  deliveredCount: number;
  returnedCount: number;
  cancelledCount: number;
  otherCount: number;
  totalOrdersCount?: number;
  lastOrderDate?: string;
}): CustomerReportResult {
  const {
    mobile,
    deliveredCount,
    returnedCount,
    cancelledCount,
    otherCount,
    lastOrderDate,
  } = params;
  const totalOrdersCount =
    params.totalOrdersCount !== undefined
      ? Math.max(
          params.totalOrdersCount,
          deliveredCount + returnedCount + cancelledCount + otherCount
        )
      : deliveredCount + returnedCount + cancelledCount + otherCount;

  let riskLevel: CustomerRiskLevel = 'Low';
  let warningMessageBn: string | undefined;

  if (returnedCount >= 2) {
    riskLevel = 'High';
    warningMessageBn = `উচ্চ ঝুঁকি (High Risk): এই গ্রাহকের পূর্বে ${returnedCount}টি অর্ডার রিটার্ন হয়েছে। পার্সেল পাঠানোর আগে ডেলিভারি চার্জ বা অগ্রিম নিশ্চিতকরণ নিন।`;
  } else if (returnedCount === 1) {
    riskLevel = 'Medium';
    warningMessageBn = `মাঝারি সতর্কতা (Medium Risk): এই গ্রাহকের পূর্বে ১টি অর্ডার রিটার্ন রেকর্ড রয়েছে। ডেলিভারি নিশ্চিত করতে ফোনে কথা বলুন।`;
  } else if (totalOrdersCount > 0 && deliveredCount === totalOrdersCount) {
    riskLevel = 'Low';
  }

  const deliverySuccessRate =
    totalOrdersCount > 0
      ? Math.round((deliveredCount / totalOrdersCount) * 100)
      : 100;

  return {
    mobile,
    totalOrdersCount,
    deliveredCount,
    returnedCount,
    cancelledCount,
    otherCount,
    riskLevel,
    deliverySuccessRate,
    hasPreviousReturns: returnedCount > 0,
    warningMessageBn,
    lastOrderDate,
  };
}

function buildFallbackCustomerReportFromLocal(normalized: string): CustomerReportResult {
  const cachedMap = readCachedCustomerReports();
  if (cachedMap[normalized]) {
    return cachedMap[normalized];
  }

  const localOrders = getCachedLocalOrders().filter(
    (ord) => normalizeBdPhoneNumber(ord.customerMobile) === normalized
  );
  if (localOrders.length > 0) {
    let deliveredCount = 0;
    let returnedCount = 0;
    let cancelledCount = 0;
    let otherCount = 0;
    let lastOrderDate: string | undefined;

    for (const ord of localOrders) {
      if (ord.status === 'delivered') deliveredCount++;
      else if (ord.status === 'returned') returnedCount++;
      else if (ord.status === 'cancelled') cancelledCount++;
      else otherCount++;
      if (!lastOrderDate || ord.createdAt > lastOrderDate) {
        lastOrderDate = ord.createdAt;
      }
    }

    const result = computeReportFromCounts({
      mobile: normalized,
      deliveredCount,
      returnedCount,
      cancelledCount,
      otherCount,
      totalOrdersCount: localOrders.length,
      lastOrderDate,
    });
    writeCachedCustomerReport(result);
    return result;
  }

  return {
    mobile: normalized,
    totalOrdersCount: 0,
    deliveredCount: 0,
    returnedCount: 0,
    cancelledCount: 0,
    otherCount: 0,
    riskLevel: 'Low',
    deliverySuccessRate: 100,
    hasPreviousReturns: false,
  };
}

/**
 * Normalizes a Bangladeshi mobile number into standard 11-digit format: 01XXXXXXXXX
 */
export function normalizeBdPhoneNumber(rawPhone: string): string {
  if (!rawPhone) return '';
  let digits = rawPhone.replace(/\D/g, '');
  if (digits.startsWith('880')) {
    digits = digits.slice(2);
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    digits = `0${digits}`;
  }
  return digits;
}

/**
 * Validates whether string is a valid 11-digit Bangladeshi mobile number
 */
export function isValidBdPhoneNumber(rawPhone: string): boolean {
  const normalized = normalizeBdPhoneNumber(rawPhone);
  return /^01[3-9]\d{8}$/.test(normalized);
}

/**
 * Queries customer order and return history from Firestore (with offline / cache fallback).
 * Calculates delivered count, returned count, success rate, and risk assessment level.
 */
export async function checkCustomerReport(
  rawPhone: string,
  userUid?: string
): Promise<CustomerReportResult> {
  const normalized = normalizeBdPhoneNumber(rawPhone);
  if (!normalized || normalized.length < 11) {
    return {
      mobile: normalized,
      totalOrdersCount: 0,
      deliveredCount: 0,
      returnedCount: 0,
      cancelledCount: 0,
      otherCount: 0,
      riskLevel: 'Low',
      deliverySuccessRate: 100,
      hasPreviousReturns: false,
    };
  }

  if (isQuotaCircuitOpen()) {
    return buildFallbackCustomerReportFromLocal(normalized);
  }

  try {
    const reportRef = doc(db, 'customerReports', normalized);
    let reportSnap;
    try {
      reportSnap = await getDoc(reportRef);
    } catch (getErr) {
      if (isFirestoreQuotaError(getErr)) {
        return buildFallbackCustomerReportFromLocal(normalized);
      }
      if (isOfflineOrTokenServiceError(getErr)) {
        try {
          reportSnap = await getDocFromCache(reportRef);
        } catch {
          return buildFallbackCustomerReportFromLocal(normalized);
        }
      } else {
        return buildFallbackCustomerReportFromLocal(normalized);
      }
    }

    let deliveredCount = 0;
    let returnedCount = 0;
    let cancelledCount = 0;
    let otherCount = 0;
    let totalOrdersCount = 0;
    let lastOrderDate: string | undefined;

    if (reportSnap && reportSnap.exists()) {
      const data = reportSnap.data();
      deliveredCount = Number(data.deliveredCount || 0);
      returnedCount = Number(data.returnedCount || 0);
      cancelledCount = Number(data.cancelledCount || 0);
      otherCount = Number(data.otherCount || 0);
      totalOrdersCount = Number(
        data.totalOrdersCount ||
          deliveredCount + returnedCount + cancelledCount + otherCount
      );
      lastOrderDate = data.lastOrderDate || undefined;
    } else {
      // Fallback: Search orders visible to current user (own orders or all if admin)
      try {
        const ordersRef = collection(db, 'orders');
        const effectiveUid = userUid || auth.currentUser?.uid || '';
        const q = effectiveUid
          ? query(
              ordersRef,
              where('ownerUid', '==', effectiveUid),
              where('customerMobile', '==', normalized)
            )
          : null;

        if (q) {
          const snap = await getDocs(q);
          snap.forEach((docSnap) => {
            const order = docSnap.data();
            totalOrdersCount++;
            if (order.status === 'delivered') deliveredCount++;
            else if (order.status === 'returned') returnedCount++;
            else if (order.status === 'cancelled') cancelledCount++;
            else otherCount++;
          });
        }
      } catch {
        return buildFallbackCustomerReportFromLocal(normalized);
      }
    }

    if (totalOrdersCount === 0) {
      const fallback = buildFallbackCustomerReportFromLocal(normalized);
      if (fallback.totalOrdersCount > 0) {
        return fallback;
      }
    }

    const result = computeReportFromCounts({
      mobile: normalized,
      deliveredCount,
      returnedCount,
      cancelledCount,
      otherCount,
      totalOrdersCount,
      lastOrderDate,
    });
    writeCachedCustomerReport(result);
    return result;
  } catch {
    return buildFallbackCustomerReportFromLocal(normalized);
  }
}

/**
 * Authoritative helper: Delivery charge must NEVER become 0 / free.
 * Every order always accounts for its applicable courier delivery charge:
 * - Inside Dhaka: ৳80 (or configured positive fee)
 * - Outside Dhaka: ৳130 (or configured positive fee)
 */
export function resolveApplicableDeliveryChargeBdt(
  orderOrParams?:
    | {
        deliveryChargeBdt?: number;
        deliveryZone?: DeliveryZoneType | string;
        district?: string;
      }
    | null,
  storeSettings?: StoreSettingsConfig | null
): number {
  const explicitFee = Math.round(Number(orderOrParams?.deliveryChargeBdt || 0));
  if (explicitFee > 0) {
    return explicitFee;
  }
  const zone: DeliveryZoneType =
    orderOrParams?.deliveryZone === 'inside_dhaka' ||
    orderOrParams?.deliveryZone === 'outside_dhaka'
      ? orderOrParams.deliveryZone
      : orderOrParams?.district
        ? getZoneForDistrict(String(orderOrParams.district))
        : 'outside_dhaka';

  const insideFee = Math.max(1, Math.round(Number(storeSettings?.insideDhakaDeliveryFeeBdt) || 80));
  const outsideFee = Math.max(1, Math.round(Number(storeSettings?.outsideDhakaDeliveryFeeBdt) || 130));
  return zone === 'inside_dhaka' ? insideFee : outsideFee;
}

/**
 * Authoritative helper: Determines whether the reseller has already paid the applicable
 * courier delivery charge to the store.
 *
 * CRITICAL RULES:
 * - Never treats `freeDeliveryApplied === true` or `deliveryChargePaymentStatus === 'waived'` as paid.
 * - Never treats `customerDeliveryChargeCollected === true` ("হ্যাঁ — নিয়েছি") as proof that the reseller
 *   paid the courier charge to the store.
 * - Only returns `true` when the delivery charge payment has been genuinely paid/verified via wallet,
 *   SSLCOMMERZ gateway, or verified bKash/Nagad transaction.
 */
export function isOrderDeliveryChargePrepaid(
  order?:
    | {
        deliveryChargePaid?: boolean;
        deliveryChargePaymentStatus?: string;
        paymentStatus?: string;
        paymentType?: string;
        paymentVerificationStatus?: string;
        deliveryChargeTransactionId?: string;
        sslValId?: string;
        paymentMethod?: string;
        deliveryChargePaymentMethod?: string;
        advancePaidAmountBdt?: number;
        deliveryChargeBdt?: number;
        deliveryZone?: DeliveryZoneType | string;
      }
    | null
): boolean {
  if (!order) return false;

  if (order.deliveryChargePaid === true) {
    return true;
  }

  const normalizedDcStatus = String(order.deliveryChargePaymentStatus || '')
    .trim()
    .toLowerCase();
  const normalizedPayStatus = String(order.paymentStatus || '')
    .trim()
    .toLowerCase();
  const normalizedPayType = String(order.paymentType || '')
    .trim()
    .toLowerCase();
  const normalizedVerifStatus = String(order.paymentVerificationStatus || '')
    .trim()
    .toLowerCase();

  if (normalizedDcStatus === 'verified' || normalizedDcStatus === 'paid') {
    return true;
  }

  if (normalizedVerifStatus === 'verified') {
    return true;
  }

  // Note: When an unpaid COD order is marked Delivered by Admin, paymentStatus becomes 'paid' for COD collection.
  // Therefore, paymentStatus === 'paid' or 'verified' counts as reseller-prepaid ONLY when accompanied by a
  // verified advance payment record (wallet_balance, SSLCOMMERZ, TrxID, or explicit advance payment > 0).
  if (normalizedPayStatus === 'paid' || normalizedPayStatus === 'verified') {
    const hasVerifiedPaymentInstrument = Boolean(
      order.paymentMethod === 'wallet_balance' ||
        order.deliveryChargePaymentMethod === 'wallet_balance' ||
        order.paymentMethod === 'sslcommerz' ||
        Boolean(order.sslValId) ||
        Boolean(order.deliveryChargeTransactionId && String(order.deliveryChargeTransactionId).trim().length >= 3) ||
        (Number(order.advancePaidAmountBdt || 0) >= resolveApplicableDeliveryChargeBdt(order) &&
          (normalizedPayType === 'full_100' ||
            normalizedPayType === 'partial_50' ||
            normalizedPayType === 'delivery_advance_only'))
    );
    if (hasVerifiedPaymentInstrument) {
      return true;
    }
  }

  return false;
}

export interface OrderProfitSettlementBreakdown {
  orderType: ResellerOrderType;
  deliveryZone: DeliveryZoneType;
  applicableDeliveryChargeBdt: number;
  customerDeliveryChargeCollected: boolean;
  deliveryChargePaid: boolean;
  productCostBdt: number;
  sellingPriceSubtotalBdt: number;
  grossProfitBdt: number;
  deliveryChargeDeductionBdt: number;
  profitAfterDeliveryDeductionBdt: number;
  returnLiabilityOffsetBdt: number;
  finalWalletCreditBdt: number;
}

/**
 * Canonical Profit & Delivery Charge Settlement Calculator:
 *
 * 1. Personal-Use Orders (`orderType === 'personal_use'`):
 *    - Sold at reseller base price (`sellingPriceSubtotalBdt = productCostBdt`).
 *    - Generates ৳0 gross profit, ৳0 delivery deduction from profit, and ৳0 wallet credit.
 *
 * 2. Customer Resale Orders (`orderType === 'customer_resale'`):
 *    - Gross Profit = `sellingPriceSubtotalBdt - productCostBdt`.
 *    - Case A (`deliveryChargePaid === false`):
 *      Deduct applicable delivery charge (৳80 Inside Dhaka / ৳130 Outside Dhaka) from Gross Profit:
 *      `profitAfterDeliveryDeductionBdt = Math.max(0, grossProfitBdt - applicableDeliveryChargeBdt)`.
 *    - Case B (`deliveryChargePaid === true`):
 *      Do NOT deduct delivery charge again:
 *      `profitAfterDeliveryDeductionBdt = grossProfitBdt`.
 *    - Case C (`customerDeliveryChargeCollected`):
 *      Recorded separately for customer COD calculation and Admin Panel visibility; never treated as
 *      proof that the reseller prepaid the courier fee to the store.
 *    - Return Liability Offset:
 *      Any `outstandingReturnChargesBdt` on the reseller's wallet is offset against
 *      `profitAfterDeliveryDeductionBdt` before crediting `finalWalletCreditBdt`.
 */
export function calculateOrderProfitSettlementBreakdown(
  order:
    | {
        orderType?: ResellerOrderType | string;
        deliveryZone?: DeliveryZoneType | string;
        district?: string;
        deliveryChargeBdt?: number;
        customerDeliveryChargeCollected?: boolean;
        deliveryChargePayer?: 'customer' | 'reseller' | string;
        deliveryChargePaid?: boolean;
        deliveryChargePaymentStatus?: string;
        paymentStatus?: string;
        paymentType?: string;
        paymentVerificationStatus?: string;
        deliveryChargeTransactionId?: string;
        sslValId?: string;
        paymentMethod?: string;
        deliveryChargePaymentMethod?: string;
        advancePaidAmountBdt?: number;
        quantity?: number;
        basePricePerUnitBdt?: number;
        sellingPricePerUnitBdt?: number;
        productBaseCostBdt?: number;
        quantitySubtotalBdt?: number;
        potentialGrossMarginBdt?: number;
      }
    | null
    | undefined,
  currentOutstandingReturnLiabilityBdt = 0
): OrderProfitSettlementBreakdown {
  const orderType: ResellerOrderType = 'customer_resale';

  const deliveryZone: DeliveryZoneType =
    order?.deliveryZone === 'inside_dhaka' || order?.deliveryZone === 'outside_dhaka'
      ? order.deliveryZone
      : order?.district
        ? getZoneForDistrict(String(order.district))
        : 'outside_dhaka';

  const applicableDeliveryChargeBdt = resolveApplicableDeliveryChargeBdt({
    deliveryChargeBdt: order?.deliveryChargeBdt,
    deliveryZone,
    district: order?.district,
  });

  const customerDeliveryChargeCollected =
    typeof order?.customerDeliveryChargeCollected === 'boolean'
      ? order.customerDeliveryChargeCollected
      : order?.deliveryChargePayer === 'reseller';

  const deliveryChargePaid = isOrderDeliveryChargePrepaid(order);

  const qty = Math.max(1, Math.round(Number(order?.quantity) || 1));
  const baseUnit = Math.max(0, Math.round(Number(order?.basePricePerUnitBdt) || 0));
  const sellUnit = Math.max(
    baseUnit,
    Math.round(Number(order?.sellingPricePerUnitBdt) || baseUnit)
  );

  const productCostBdt =
    Number(order?.productBaseCostBdt || 0) > 0
      ? Math.round(Number(order?.productBaseCostBdt))
      : baseUnit * qty;

  const sellingPriceSubtotalBdt =
    Number(order?.quantitySubtotalBdt || 0) > 0
      ? Math.round(Number(order?.quantitySubtotalBdt))
      : sellUnit * qty;

  const grossProfitBdt = Math.max(0, sellingPriceSubtotalBdt - productCostBdt);

  // Requirement 4: For orders sold at Admin Price (grossProfit === 0), credit ৳0 reseller profit.
  if (grossProfitBdt <= 0) {
    return {
      orderType: 'customer_resale',
      deliveryZone,
      applicableDeliveryChargeBdt,
      customerDeliveryChargeCollected,
      deliveryChargePaid,
      productCostBdt,
      sellingPriceSubtotalBdt,
      grossProfitBdt: 0,
      deliveryChargeDeductionBdt: 0,
      profitAfterDeliveryDeductionBdt: 0,
      returnLiabilityOffsetBdt: 0,
      finalWalletCreditBdt: 0,
    };
  }

  const deliveryChargeDeductionBdt = deliveryChargePaid ? 0 : applicableDeliveryChargeBdt;
  const profitAfterDeliveryDeductionBdt = Math.max(
    0,
    grossProfitBdt - deliveryChargeDeductionBdt
  );
  const cleanOutstandingReturn = Math.max(
    0,
    Math.round(Number(currentOutstandingReturnLiabilityBdt) || 0)
  );
  const returnLiabilityOffsetBdt = Math.min(
    cleanOutstandingReturn,
    profitAfterDeliveryDeductionBdt
  );
  const finalWalletCreditBdt = Math.max(
    0,
    profitAfterDeliveryDeductionBdt - returnLiabilityOffsetBdt
  );

  return {
    orderType: 'customer_resale',
    deliveryZone,
    applicableDeliveryChargeBdt,
    customerDeliveryChargeCollected,
    deliveryChargePaid,
    productCostBdt,
    sellingPriceSubtotalBdt,
    grossProfitBdt,
    deliveryChargeDeductionBdt,
    profitAfterDeliveryDeductionBdt,
    returnLiabilityOffsetBdt,
    finalWalletCreditBdt,
  };
}

/**
 * Computes the reseller's First-3 Qualifying Orders status.
 *
 * CRITICAL BUSINESS RULE:
 * - Preserve the qualification rule requiring the first 3 successful qualifying deliveries.
 * - After 3 successful deliveries, unlock Cash on Delivery (COD) eligibility.
 * - COD eligibility does NOT mean free delivery (`isEligibleForFreeDelivery: false`).
 *   Delivery charges (৳80 Inside Dhaka / ৳130 Outside Dhaka) are never waived.
 */
export async function getResellerFreeDeliveryStatus(
  resellerUid: string,
  storeSettings?: StoreSettingsConfig | null
): Promise<FreeDeliveryEligibilityStatus> {
  const policyEnabled = storeSettings?.freeDeliveryAfterThreeOrdersEnabled !== false;

  if (!resellerUid) {
    return {
      qualifyingDeliveredCount: 0,
      requiredOrdersCount: 3,
      isEligibleForFreeDelivery: false,
      isAdvancePaymentOptional: true,
      advanceDeliveryRequired: false,
      remainingOrdersNeeded: 3,
      policyEnabled,
    };
  }

  const localDeliveredIds = new Set(
    getCachedLocalOrders(resellerUid)
      .filter((o) => o.status === 'delivered')
      .map((o) => o.orderId)
  );

  if (!isQuotaCircuitOpen()) {
    try {
      const ordersRef = collection(db, 'orders');
      const q = query(
        ordersRef,
        where('ownerUid', '==', resellerUid),
        where('status', '==', 'delivered')
      );
      const snap = await getDocs(q);
      snap.forEach((d) => localDeliveredIds.add(d.id));
    } catch (err) {
      isFirestoreQuotaError(err);
      // Offline/quota fallback uses localDeliveredIds
    }
  }

  const qualifyingDeliveredCount = localDeliveredIds.size;
  const requiredOrdersCount = 3;
  const remainingOrdersNeeded = Math.max(
    0,
    requiredOrdersCount - qualifyingDeliveredCount
  );

  return {
    qualifyingDeliveredCount,
    requiredOrdersCount,
    // Delivery charge is NEVER free (৳0); 3 delivered orders unlock COD eligibility only.
    // Scenario B (Selling Price > Admin Price) advance payment is optional both before and after 3 deliveries.
    isEligibleForFreeDelivery: false,
    isAdvancePaymentOptional: true,
    advanceDeliveryRequired: false,
    remainingOrdersNeeded,
    policyEnabled,
  };
}

/**
 * ----------------------------------------------------------------------------
 * FINAL PAYMENT RULE CALCULATION:
 * 1. Partial Payment is ALWAYS 50% of Total Order Amount.
 *    Total Order Amount = Reseller Selling Price + Delivery Charge
 *    Partial Payment = 50% of Total Order Amount (whole BDT rounded).
 * 2. Full Payment = 100% of (Reseller Selling Price + Delivery Charge).
 * 3. Dynamic recalculation whenever selling price or delivery charge changes.
 * ----------------------------------------------------------------------------
 */
export const FIXED_PARTIAL_PAYMENT_PERCENTAGE = 50;

export interface OrderPaymentBreakdown {
  sellingPriceSubtotal: number;
  deliveryCharge: number;
  totalOrderAmount: number;
  partialPaymentPercentage: 50;
  partialPaymentAmount: number;
  fullPaymentAmount: number;
  paymentType: OrderPaymentType;
  advancePaidAmount: number;
  dueAmountOnDelivery: number;
}

export function calculateOrderPaymentBreakdown(params: {
  sellingPriceSubtotal: number;
  deliveryCharge: number;
  paymentType?: OrderPaymentType | string;
}): OrderPaymentBreakdown {
  const sellingPriceSubtotal = Math.max(0, Math.round(Number(params.sellingPriceSubtotal) || 0));
  const deliveryCharge = Math.max(0, Math.round(Number(params.deliveryCharge) || 0));
  const totalOrderAmount = sellingPriceSubtotal + deliveryCharge;
  const partialPaymentPercentage = 50;
  const partialPaymentAmount = Math.round(totalOrderAmount * 0.5);
  const fullPaymentAmount = totalOrderAmount;

  const paymentType: OrderPaymentType =
    params.paymentType === 'full_100' ? 'full_100' : 'partial_50';

  const advancePaidAmount =
    paymentType === 'full_100' ? fullPaymentAmount : partialPaymentAmount;
  const dueAmountOnDelivery = Math.max(0, totalOrderAmount - advancePaidAmount);

  return {
    sellingPriceSubtotal,
    deliveryCharge,
    totalOrderAmount,
    partialPaymentPercentage,
    partialPaymentAmount,
    fullPaymentAmount,
    paymentType,
    advancePaidAmount,
    dueAmountOnDelivery,
  };
}

export interface ResellerOrderPaymentButtonVisibility {
  isOrderPending: boolean;
  isDeliveryChargePaid: boolean;
  isFullyPaid: boolean;
  isPartialPaid: boolean;
  showPaymentSection: boolean;
  showDeliveryChargeButton: boolean;
  showFullPaymentButton: boolean;
  showPartialPaymentButton: boolean;
  showAnyPaymentButton: boolean;
  deliveryChargeAmountBdt: number;
  fullPaymentAmountBdt: number;
  remainingFullPaymentAmountBdt: number;
  partialPaymentAmountBdt: number;
  verifiedPaidAmountBdt: number;
  deliveryChargeButtonLabelBn: string;
  fullPaymentButtonLabelBn: string;
  partialPaymentButtonLabelBn: string;
  deliveryChargePaidStatusBn: string;
  adminApprovedClosedMessageBn: string;
}

/**
 * Determines exact visibility of the Reseller Order Details Payment Section and its 3 buttons:
 * 1. ডেলিভারি চার্জ পেমেন্ট করুন » (delivery_charge)
 * 2. ফুল পেমেন্ট করুন » (full_100)
 * 3. আংশিক পেমেন্ট করুন » (partial_50)
 */
export function getResellerOrderPaymentButtonVisibility(
  order:
    | {
        status?: OrderLifecycleStatus | string;
        orderType?: ResellerOrderType | string;
        deliveryZone?: DeliveryZoneType | string;
        district?: string;
        deliveryChargePaid?: boolean;
        deliveryChargePaymentStatus?: string;
        paymentStatus?: string;
        paymentType?: string;
        paymentVerificationStatus?: string;
        deliveryChargeTransactionId?: string;
        sslValId?: string;
        paymentMethod?: string;
        deliveryChargePaymentMethod?: string;
        deliveryChargeBdt?: number;
        quantitySubtotalBdt?: number;
        customerPayableTotalBdt?: number;
        freeDeliveryApplied?: boolean;
        advancePaidAmountBdt?: number;
      }
    | null
    | undefined
): ResellerOrderPaymentButtonVisibility {
  const defaultClosed: ResellerOrderPaymentButtonVisibility = {
    isOrderPending: false,
    isDeliveryChargePaid: false,
    isFullyPaid: false,
    isPartialPaid: false,
    showPaymentSection: false,
    showDeliveryChargeButton: false,
    showFullPaymentButton: false,
    showPartialPaymentButton: false,
    showAnyPaymentButton: false,
    deliveryChargeAmountBdt: 0,
    fullPaymentAmountBdt: 0,
    remainingFullPaymentAmountBdt: 0,
    partialPaymentAmountBdt: 0,
    verifiedPaidAmountBdt: 0,
    deliveryChargeButtonLabelBn: 'ডেলিভারি চার্জ পেমেন্ট করুন »',
    fullPaymentButtonLabelBn: 'ফুল পেমেন্ট করুন »',
    partialPaymentButtonLabelBn: 'আংশিক পেমেন্ট করুন »',
    deliveryChargePaidStatusBn: 'ডেলিভারি চার্জ পরিশোধিত ✓',
    adminApprovedClosedMessageBn:
      'আপনার অর্ডারটি অনুমোদিত হয়েছে। নতুন পেমেন্টের অপশন বন্ধ রয়েছে।',
  };

  if (!order) {
    return defaultClosed;
  }

  const normalizedStatus = String(order.status || '')
    .trim()
    .toLowerCase();

  const isOrderPending = normalizedStatus === 'pending';

  const normalizedPayStatus = String(order.paymentStatus || '')
    .trim()
    .toLowerCase();
  const normalizedPayType = String(order.paymentType || '')
    .trim()
    .toLowerCase();

  const isDeliveryChargePaid = isOrderDeliveryChargePrepaid(order);

  const isFullyPaid =
    isDeliveryChargePaid &&
    (normalizedPayStatus === 'paid' || normalizedPayStatus === 'verified') &&
    normalizedPayType === 'full_100';

  const isPartialPaid =
    isDeliveryChargePaid &&
    (normalizedPayStatus === 'paid' || normalizedPayStatus === 'verified') &&
    normalizedPayType === 'partial_50';

  const deliveryChargeAmountBdt = resolveApplicableDeliveryChargeBdt(order);
  const sellingPriceSubtotalBdt = Math.max(
    0,
    Math.round(
      Number(order.quantitySubtotalBdt) ||
        Math.max(0, Number(order.customerPayableTotalBdt || 0) - deliveryChargeAmountBdt)
    )
  );
  const fullPaymentAmountBdt = sellingPriceSubtotalBdt + deliveryChargeAmountBdt;

  const verifiedPaidAmountBdt = isDeliveryChargePaid
    ? Math.max(
        Math.round(Number(order.advancePaidAmountBdt || 0)),
        deliveryChargeAmountBdt
      )
    : 0;

  const remainingFullPaymentAmountBdt = Math.max(
    0,
    fullPaymentAmountBdt - verifiedPaidAmountBdt
  );

  const partialPaymentAmountBdt = Math.round(fullPaymentAmountBdt * 0.5);

  if (!isOrderPending) {
    return {
      ...defaultClosed,
      isOrderPending: false,
      isDeliveryChargePaid,
      isFullyPaid,
      isPartialPaid,
      showPaymentSection: false,
      showDeliveryChargeButton: false,
      showFullPaymentButton: false,
      showPartialPaymentButton: false,
      showAnyPaymentButton: false,
      deliveryChargeAmountBdt,
      fullPaymentAmountBdt,
      remainingFullPaymentAmountBdt,
      partialPaymentAmountBdt,
      verifiedPaidAmountBdt,
    };
  }

  const isDeliveryPendingVerification =
    String(order.deliveryChargePaymentStatus || '').trim().toLowerCase() === 'pending_verification' ||
    Boolean(order.deliveryChargeTransactionId && String(order.deliveryChargeTransactionId).trim().length >= 3);

  const showPaymentSection = !isFullyPaid;
  const showDeliveryChargeButton =
    showPaymentSection && !isDeliveryChargePaid && !isDeliveryPendingVerification;
  const showFullPaymentButton = showPaymentSection;
  const showPartialPaymentButton = showPaymentSection && !isPartialPaid;
  const showAnyPaymentButton =
    showDeliveryChargeButton || showFullPaymentButton || showPartialPaymentButton;

  return {
    ...defaultClosed,
    isOrderPending: true,
    isDeliveryChargePaid,
    isFullyPaid,
    isPartialPaid,
    showPaymentSection,
    showDeliveryChargeButton,
    showFullPaymentButton,
    showPartialPaymentButton,
    showAnyPaymentButton,
    deliveryChargeAmountBdt,
    fullPaymentAmountBdt,
    remainingFullPaymentAmountBdt,
    partialPaymentAmountBdt,
    verifiedPaidAmountBdt,
  };
}

/**
 * Trusted backend/service eligibility validator for Reseller Order payments.
 */
export function validateResellerOrderPaymentEligibility(params: {
  order:
    | {
        orderId?: string;
        status?: OrderLifecycleStatus | string;
        orderType?: ResellerOrderType | string;
        deliveryZone?: DeliveryZoneType | string;
        district?: string;
        deliveryChargePaid?: boolean;
        deliveryChargePaymentStatus?: string;
        paymentStatus?: string;
        paymentType?: string;
        paymentVerificationStatus?: string;
        deliveryChargeTransactionId?: string;
        sslValId?: string;
        paymentMethod?: string;
        deliveryChargePaymentMethod?: string;
        quantitySubtotalBdt?: number;
        deliveryChargeBdt?: number;
        customerPayableTotalBdt?: number;
        freeDeliveryApplied?: boolean;
        advancePaidAmountBdt?: number;
      }
    | null
    | undefined;
  requestedPaymentType: 'delivery_charge' | 'full_100' | 'partial_50' | string;
}): {
  eligible: boolean;
  verifiedAmountBdt: number;
  breakdown: OrderPaymentBreakdown;
} {
  const { order, requestedPaymentType } = params;

  if (!order || !order.orderId) {
    throw new Error('অর্ডার তথ্য পাওয়া যায়নি।');
  }

  const normalizedStatus = String(order.status || '')
    .trim()
    .toLowerCase();

  if (normalizedStatus !== 'pending') {
    throw new Error(
      'আপনার অর্ডারটি ইতিমধ্যে অনুমোদিত হয়েছে। নতুন পেমেন্টের অপশন বন্ধ রয়েছে। শুধুমাত্র Pending অর্ডারে পেমেন্ট গ্রহণযোগ্য।'
    );
  }

  const visibility = getResellerOrderPaymentButtonVisibility(order);

  if (
    (requestedPaymentType === 'delivery_charge' ||
      requestedPaymentType === 'delivery_advance_only') &&
    visibility.isDeliveryChargePaid
  ) {
    throw new Error(
      'এই অর্ডারের ডেলিভারি চার্জ ইতিমধ্যে পরিশোধিত হয়েছে। একই ডেলিভারি চার্জ দ্বিতীয়বার পরিশোধ করা যাবে না।'
    );
  }

  if (
    (requestedPaymentType === 'full_100' || requestedPaymentType === 'partial_50') &&
    visibility.isFullyPaid
  ) {
    throw new Error('এই অর্ডারের সম্পূর্ণ মূল্য (১০০%) ইতিমধ্যে পরিশোধিত হয়েছে।');
  }

  if (requestedPaymentType === 'partial_50' && visibility.isPartialPaid) {
    throw new Error('এই অর্ডারের ৫০% আংশিক পেমেন্ট ইতিমধ্যে পরিশোধিত হয়েছে।');
  }

  const sellingPriceSubtotal = Math.max(
    0,
    Math.round(
      Number(order.quantitySubtotalBdt) ||
        Math.max(
          0,
          Number(order.customerPayableTotalBdt || 0) - visibility.deliveryChargeAmountBdt
        )
    )
  );
  const deliveryCharge = visibility.deliveryChargeAmountBdt;

  const breakdown = calculateOrderPaymentBreakdown({
    sellingPriceSubtotal,
    deliveryCharge,
    paymentType: requestedPaymentType === 'full_100' ? 'full_100' : 'partial_50',
  });

  let verifiedAmountBdt = 0;
  if (
    requestedPaymentType === 'delivery_charge' ||
    requestedPaymentType === 'delivery_advance_only'
  ) {
    verifiedAmountBdt = visibility.deliveryChargeAmountBdt;
  } else if (requestedPaymentType === 'full_100') {
    verifiedAmountBdt = visibility.remainingFullPaymentAmountBdt;
  } else if (requestedPaymentType === 'partial_50') {
    verifiedAmountBdt = visibility.partialPaymentAmountBdt;
  } else {
    throw new Error('অবৈধ পেমেন্ট টাইপ নির্বাচন করা হয়েছে।');
  }

  if (verifiedAmountBdt <= 0) {
    throw new Error('পরিশোধযোগ্য কোনো বকেয়া অ্যামাউন্ট নেই।');
  }

  return {
    eligible: true,
    verifiedAmountBdt,
    breakdown,
  };
}


export interface SubmitUpgradedOrderInput {
  items: OrderCartItem[];
  customerFullName: string;
  customerMobile: string;
  deliveryAddress: string;
  district: string;
  thana: string;
  villageArea?: string;
  deliveryInstructions?: string;
  deliveryZone?: DeliveryZoneType;
  deliveryChargePayer: 'customer' | 'reseller';
  orderType?: ResellerOrderType;
  /** Required answer to "আপনি কি কাস্টমারের কাছ থেকে ডেলিভারি চার্জ নিয়েছেন?" (true = হ্যাঁ — নিয়েছি, false = না — নেইনি) */
  customerDeliveryChargeCollected?: boolean;
  /** Whether the applicable delivery charge has already been paid and verified */
  deliveryChargePaid?: boolean;
  orderNotes: string;
  storeSettings?: StoreSettingsConfig | null;
  resellerEligibility: FreeDeliveryEligibilityStatus;
  resellerName?: string;
  idempotencyKey?: string;
  /** Final Payment Rules: 50% partial payment vs 100% full payment */
  paymentType?: OrderPaymentType;
  deliveryChargePaymentStatus?: 'pending_verification' | 'verified' | 'waived' | 'none';
  deliveryChargeTransactionId?: string;
  deliveryChargePaymentMethod?: string;
  deliveryChargeProofUrl?: string;
  paymentVerificationStatus?: 'pending_verification' | 'verified' | 'rejected' | 'none';
  paymentMethod?: string;
  paymentStatus?: 'unpaid_cod' | 'pending_verification' | 'verified' | 'paid' | 'failed' | 'refunded';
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

const inFlightOrderSubmissions = new Map<string, Promise<OrderRecord>>();

function withFirestoreWriteTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 6500
): Promise<{ timedOut: boolean; value?: T }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      resolve({ timedOut: true });
    }, timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve({ timedOut: false, value });
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
  * Creates and submits an upgraded reseller order with multi-item cart support,
  * idempotency protection, never-free delivery charge accounting, customer delivery charge
  * collection choice, Scenario A (Admin Price mandatory advance delivery charge) vs Scenario B
  * (Above Admin Price optional advance delivery charge), and customer report updating.
  */
export async function submitUpgradedResellerOrder(
  input: SubmitUpgradedOrderInput
): Promise<OrderRecord> {
  const cleanIdempotencyKey = (input.idempotencyKey || '').trim().slice(0, 120);

  if (cleanIdempotencyKey) {
    const existingInFlight = inFlightOrderSubmissions.get(cleanIdempotencyKey);
    if (existingInFlight) {
      return existingInFlight;
    }
    const existingSaved = getCachedLocalOrders().find(
      (o) => o.idempotencyKey && o.idempotencyKey === cleanIdempotencyKey
    );
    if (existingSaved) {
      return existingSaved;
    }
  }

  const executionPromise = (async (): Promise<OrderRecord> => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('অনুগ্রহ করে অর্ডার করার পূর্বে লগইন করুন।');
    }

    if (!input.items || input.items.length === 0) {
      throw new Error('অর্ডারে কোনো পণ্য নির্বাচন করা হয়নি।');
    }

    // Requirement 1: Personal-use ordering is removed; all orders follow normal workflow
    const orderType: ResellerOrderType = 'customer_resale';

    // Requirement 3: "আপনি কি কাস্টমারের কাছ থেকে ডেলিভারি চার্জ নিয়েছেন?" must be answered
    if (typeof input.customerDeliveryChargeCollected !== 'boolean') {
      throw new Error(
        'অনুগ্রহ করে "আপনি কি কাস্টমারের কাছ থেকে ডেলিভারি চার্জ নিয়েছেন?" (হ্যাঁ — নিয়েছি / না — নেইনি) অপশনটি নির্বাচন করুন।'
      );
    }

    const customerDeliveryChargeCollected = Boolean(input.customerDeliveryChargeCollected);

    const cleanCustomerName = (input.customerFullName || '').trim();
    if (cleanCustomerName.length < 2) {
      throw new Error('অনুগ্রহ করে কাস্টমারের পূর্ণ নাম লিখুন (কমপক্ষে ২ অক্ষর)।');
    }

    const normalizedMobile = normalizeBdPhoneNumber(input.customerMobile);
    if (!isValidBdPhoneNumber(normalizedMobile)) {
      throw new Error('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
    }

    const cleanDistrict = (input.district || '').trim();
    const cleanThana = (input.thana || '').trim();
    const cleanAddress = (input.deliveryAddress || '').trim();
    if (!cleanDistrict || !cleanThana || cleanAddress.length < 3) {
      throw new Error('কাস্টমারের জেলা, থানা/উপজেলা এবং সম্পূর্ণ ডেলিভারি ঠিকানা সঠিকভাবে লিখুন।');
    }

    for (const item of input.items) {
      if (!item.productId || item.quantity < 1) {
        throw new Error(`"${item.productName || 'পণ্য'}"-এর পরিমাণ কমপক্ষে ১ হতে হবে।`);
      }
      const itemBasePrice = Math.round(Number(item.basePricePerUnitBdt ?? item.resellerPrice) || 0);
      const itemSellPrice = Math.round(
        Number(item.sellingPricePerUnitBdt ?? item.sellingPrice ?? item.unitPrice) || 0
      );
      if (itemSellPrice < itemBasePrice) {
        throw new Error(
          `"${item.productName}"-এর বিক্রয়মূল্য (৳${itemSellPrice}) নির্ধারিত মূল্যের (৳${itemBasePrice}) কম হতে পারবে না।`
        );
      }
    }

    const determinedZone: DeliveryZoneType =
      input.deliveryZone || getZoneForDistrict(cleanDistrict);

    const baseDeliveryFee = Math.max(
      1,
      Math.round(
        determinedZone === 'inside_dhaka'
          ? Number(input.storeSettings?.insideDhakaDeliveryFeeBdt) || 80
          : Number(input.storeSettings?.outsideDhakaDeliveryFeeBdt) || 130
      )
    );

    const actualCourierCost =
      determinedZone === 'inside_dhaka'
        ? input.storeSettings?.actualCourierCostInsideDhakaBdt ?? 60
        : input.storeSettings?.actualCourierCostOutsideDhakaBdt ?? 110;

    const qualifyingDeliveredCount = Math.max(
      0,
      Math.round(Number(input.resellerEligibility?.qualifyingDeliveredCount) || 0)
    );

    const deliveryChargeBdt = baseDeliveryFee;
    const deliveryChargeWaivedBdt = 0;

    const cleanTrxId = (input.deliveryChargeTransactionId || '')
      .trim()
      .toUpperCase()
      .slice(0, 60);

    if (cleanTrxId.length > 0 && cleanTrxId.length < 3) {
      throw new Error(
        'ডেলিভারি চার্জ পরিশোধের সঠিক ট্রানজেকশন/রেফারেন্স আইডি (TrxID) প্রদান করুন।'
      );
    }

    const sanitizedCartItems: OrderCartItem[] = await Promise.all(
      input.items.map(async (item) => {
        const cleanProductId = String(item.productId || 'prod').trim().slice(0, 80);
        const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
        let baseUnit = Math.max(
          1,
          Math.round(Number(item.basePricePerUnitBdt ?? item.resellerPrice) || 1)
        );
        let sellUnit = Math.max(
          baseUnit,
          Math.round(
            Number(item.sellingPricePerUnitBdt ?? item.sellingPrice ?? item.unitPrice) ||
              baseUnit
          )
        );

        let validImageUrl = '';
        if (isValidOrderImageUrl(item.colorImage)) {
          validImageUrl = item.colorImage.trim();
        } else if (isValidOrderImageUrl(item.productImageUrl)) {
          validImageUrl = item.productImageUrl.trim();
        } else if (isValidOrderImageUrl(item.mainImage)) {
          validImageUrl = item.mainImage.trim();
        }

        // Revalidate live stock status and trusted current product price from Firestore before order creation
        if (cleanProductId) {
          try {
            let snap = await getDoc(doc(db, 'products', cleanProductId));
            if (!snap.exists() && item.parentProductId && item.parentProductId !== cleanProductId) {
              snap = await getDoc(doc(db, 'products', item.parentProductId));
            }
            if (snap.exists()) {
              const rawProd = snap.data() as Partial<ProductItem>;
              if (
                rawProd.stockStatus === 'out_of_stock' ||
                (typeof rawProd.stockQuantity === 'number' && rawProd.stockQuantity <= 0)
              ) {
                throw new Error(
                  `"${rawProd.name || item.productName}" বর্তমানে স্টক আউট রয়েছে। অনুগ্রহ করে কার্ট থেকে পণ্যটি সরিয়ে অর্ডার করুন।`
                );
              }
              if (
                typeof rawProd.stockQuantity === 'number' &&
                rawProd.stockQuantity > 0 &&
                qty > rawProd.stockQuantity
              ) {
                throw new Error(
                  `"${rawProd.name || item.productName}"-এর বর্তমান স্টক ${rawProd.stockQuantity} পিস। অনুগ্রহ করে পরিমাণ কমিয়ে অর্ডার করুন।`
                );
              }
              const liveBasePrice = Math.round(Number(rawProd.resellerBasePriceBdt) || 0);
              if (liveBasePrice > 0) {
                baseUnit = liveBasePrice;
                if (sellUnit < baseUnit) {
                  throw new Error(
                    `"${rawProd.name || item.productName}"-এর বর্তমান নির্ধারিত রিসেলার মূল্য ৳${baseUnit}। বিক্রয়মূল্য কমপক্ষে ৳${baseUnit} হতে হবে।`
                  );
                }
              }
              if (!validImageUrl) {
                validImageUrl =
                  resolveProductColorVariantImage(rawProd, item.selectedColor) ||
                  extractValidProductImageUrl(rawProd);
              }
            }
          } catch (revalErr) {
            if (
              revalErr instanceof Error &&
              (revalErr.message.includes('স্টক') || revalErr.message.includes('রিসেলার মূল্য'))
            ) {
              throw revalErr;
            }
          }
        }

        const preservedImageUrl = await compactOrderImageForFirestore(
          validImageUrl,
          Math.min(18000, Math.floor(160000 / Math.max(1, input.items.length)))
        );
        const cleanSku = String(item.productSKU || item.productSku || 'AF-SKU')
          .trim()
          .slice(0, 50);
        const cleanColor = String(item.selectedColor || 'Default')
          .trim()
          .slice(0, 50);
        const cleanSize = String(item.selectedSize || 'Free Size')
          .trim()
          .slice(0, 50);
        const cleanVariantId = String(
          item.variantId || `${cleanProductId}:${cleanColor}:${cleanSize}`
        )
          .trim()
          .slice(0, 120);
        const cleanParentProductId = String(
          item.parentProductId || cleanProductId
        )
          .trim()
          .slice(0, 80);
        const cleanVariantProductId = String(
          item.variantProductId || cleanProductId
        )
          .trim()
          .slice(0, 80);
        const cleanVariant = formatSelectedVariant(
          cleanSize,
          cleanColor,
          item.selectedVariant
        ).slice(0, 120);

        return {
          productId: cleanProductId,
          parentProductId: cleanParentProductId,
          variantProductId: cleanVariantProductId,
          variantId: cleanVariantId,
          productName: String(item.productName || 'Product').trim().slice(0, 160),
          productSku: cleanSku,
          productSKU: cleanSku,
          mainImage: preservedImageUrl,
          productImageUrl: preservedImageUrl,
          colorImage: preservedImageUrl,
          selectedColor: cleanColor,
          selectedSize: cleanSize,
          selectedVariant: cleanVariant,
          quantity: qty,
          unitPrice: sellUnit,
          unitAdminPriceBdt: baseUnit,
          resellerPrice: baseUnit,
          sellingPrice: sellUnit,
          basePricePerUnitBdt: baseUnit,
          sellingPricePerUnitBdt: sellUnit,
          itemTotalBdt: sellUnit * qty,
          lineTotalBdt: sellUnit * qty,
          itemGrossMarginBdt: (sellUnit - baseUnit) * qty,
          productCategorySnapshot: String(
            item.productCategorySnapshot || 'General'
          ).slice(0, 60),
        };
      })
    );

    let totalQuantity = 0;
    let totalBaseCost = 0;
    let totalSellingSubtotal = 0;

    sanitizedCartItems.forEach((item) => {
      totalQuantity += item.quantity;
      totalBaseCost += item.basePricePerUnitBdt * item.quantity;
      totalSellingSubtotal += item.sellingPricePerUnitBdt * item.quantity;
    });

    const potentialGrossMarginBdt = Math.max(0, totalSellingSubtotal - totalBaseCost);

    // Requirement 2: Two Different Pricing Scenarios
    // Scenario A: Selling Price Equals Admin Price (totalSellingSubtotal === totalBaseCost, i.e., potentialGrossMarginBdt === 0)
    // Scenario B: Selling Price Is Above Admin Price (totalSellingSubtotal > totalBaseCost, i.e., potentialGrossMarginBdt > 0)
    const isScenarioAAdminPrice = totalSellingSubtotal <= totalBaseCost;

    // In Scenario A (Selling Price === Admin Price), advance delivery charge payment is MANDATORY at checkout
    // regardless of Yes/No customer delivery-charge selection and regardless of whether the reseller has completed 3 deliveries.
    // In Scenario B (Selling Price > Admin Price), the reseller is NOT required to pay the delivery charge at checkout.
    const advanceDeliveryRequired = isScenarioAAdminPrice;

    const hasAdvanceDeliveryPayment =
      cleanTrxId.length >= 3 ||
      input.deliveryChargePaymentStatus === 'verified' ||
      input.paymentStatus === 'paid' ||
      input.paymentStatus === 'verified' ||
      input.deliveryChargePaid === true;

    if (isScenarioAAdminPrice && !hasAdvanceDeliveryPayment) {
      throw new Error(
        `নির্ধারিত মূল্যে (৳${totalBaseCost}) অর্ডার করার ক্ষেত্রে অর্ডার সাবমিট করার পূর্বেই প্রযোজ্য সম্পূর্ণ ডেলিভারি চার্জ (৳${deliveryChargeBdt}) পরিশোধ করা বাধ্যতামূলক। মোট অর্ডার অ্যামাউন্ট: ৳${totalBaseCost + deliveryChargeBdt}।`
      );
    }

    // In Scenario A (Selling Price === Admin Price), total order amount is always Admin Price + Delivery Charge (e.g. 500 + 80 = 580 or 500 + 130 = 630).
    // In Scenario B (Selling Price > Admin Price):
    //   - If customerDeliveryChargeCollected === true ("হ্যাঁ — নিয়েছি"): customer payable on COD is totalSellingSubtotal.
    //   - If customerDeliveryChargeCollected === false ("না — নেইনি"): customer payable on COD is totalSellingSubtotal + deliveryChargeBdt.
    const customerPayableTotalBdt = isScenarioAAdminPrice
      ? totalBaseCost + deliveryChargeBdt
      : customerDeliveryChargeCollected
        ? totalSellingSubtotal
        : totalSellingSubtotal + deliveryChargeBdt;

    const deliveryChargeCollectedBdt = isScenarioAAdminPrice
      ? deliveryChargeBdt
      : customerDeliveryChargeCollected
        ? 0
        : deliveryChargeBdt;

    const paymentBreakdown = calculateOrderPaymentBreakdown({
      sellingPriceSubtotal: totalSellingSubtotal,
      deliveryCharge: deliveryChargeBdt,
      paymentType: input.paymentType,
    });

    const nowIso = new Date().toISOString();
    const randomSuffix = Math.random().toString(36).substring(2, 7).toUpperCase();
    const orderId = `AF-${Date.now().toString().slice(-6)}-${randomSuffix}`;

    const primaryItem = sanitizedCartItems[0];

    const deliveryChargePaymentStatus =
      input.deliveryChargePaid === true || input.deliveryChargePaymentStatus === 'verified'
        ? 'verified'
        : cleanTrxId.length >= 3
          ? 'pending_verification'
          : 'none';

    const paymentVerificationStatus =
      input.deliveryChargePaid === true || input.paymentVerificationStatus === 'verified'
        ? 'verified'
        : cleanTrxId.length >= 3
          ? 'pending_verification'
          : 'none';

    const paymentStatus =
      input.paymentStatus ||
      (cleanTrxId.length >= 3 ? 'pending_verification' : 'unpaid_cod');

    const isInitialPaid =
      input.deliveryChargePaid === true ||
      deliveryChargePaymentStatus === 'verified' ||
      paymentStatus === 'paid' ||
      paymentStatus === 'verified';

    const resolvedPaymentType: OrderPaymentType =
      input.paymentType === 'full_100'
        ? 'full_100'
        : input.paymentType === 'partial_50'
          ? 'partial_50'
          : 'delivery_advance_only';

    const cleanResellerName = (
      input.resellerName ||
      currentUser.displayName ||
      currentUser.email?.split('@')[0] ||
      'রিসেলার সদস্য'
    )
      .trim()
      .slice(0, 120);

    const cleanOwnerEmail = (
      currentUser.email || 'reseller@alfatiha.shop'
    )
      .trim()
      .slice(0, 120);

    const primaryImageUrl = (
      primaryItem.productImageUrl ||
      primaryItem.mainImage ||
      ''
    ).slice(0, 600000);

    const summaryProductName = (
      sanitizedCartItems.length > 1
        ? `${primaryItem.productName} (+${sanitizedCartItems.length - 1}টি পণ্য)`
        : primaryItem.productName
    ).slice(0, 160);

    const summarySelectedColor = (
      sanitizedCartItems.length > 1
        ? sanitizedCartItems
            .map((i) => `${i.selectedColor}(${i.quantity})`)
            .join(', ')
        : primaryItem.selectedColor
    ).slice(0, 58);

    const summarySelectedVariant = (
      sanitizedCartItems.length > 1
        ? sanitizedCartItems
            .map((i) => `${i.selectedColor} × ${i.quantity} (${i.selectedSize})`)
            .join(' | ')
        : primaryItem.selectedVariant ||
          formatSelectedVariant(primaryItem.selectedSize, primaryItem.selectedColor)
    ).slice(0, 118);

    const initialAdvancePaidAmount = isInitialPaid
      ? resolvedPaymentType === 'full_100'
        ? paymentBreakdown.fullPaymentAmount
        : resolvedPaymentType === 'partial_50'
          ? paymentBreakdown.partialPaymentAmount
          : deliveryChargeBdt
      : 0;

    const initialDueOnDelivery = isInitialPaid
      ? resolvedPaymentType === 'full_100'
        ? 0
        : resolvedPaymentType === 'partial_50'
          ? paymentBreakdown.dueAmountOnDelivery
          : isScenarioAAdminPrice
            ? totalBaseCost
            : customerDeliveryChargeCollected
              ? totalSellingSubtotal
              : Math.max(0, customerPayableTotalBdt - deliveryChargeBdt)
      : customerPayableTotalBdt;

    const orderDoc: OrderRecord = {
      orderId,
      ownerUid: currentUser.uid,
      ownerEmail: cleanOwnerEmail,
      ownerName: cleanResellerName,
      resellerName: cleanResellerName,
      mainImageSnapshot: primaryImageUrl,
      productImageUrl: primaryImageUrl,
      idempotencyKey: cleanIdempotencyKey || `idem-${orderId}`,
      orderType,
      customerDeliveryChargeCollected,
      deliveryChargePaid: isInitialPaid,
      advanceDeliveryRequired,
      productId: primaryItem.productId.slice(0, 80),
      productSkuSnapshot: primaryItem.productSku.slice(0, 40),
      productSKU: primaryItem.productSku.slice(0, 40),
      productNameSnapshot: summaryProductName,
      productName: summaryProductName,
      productCategorySnapshot: (
        primaryItem.productCategorySnapshot || 'General'
      ).slice(0, 60),
      selectedColor: summarySelectedColor,
      selectedSize: primaryItem.selectedSize.slice(0, 40),
      selectedVariant: summarySelectedVariant,
      customerFullName: cleanCustomerName.slice(0, 100),
      customerMobile: normalizedMobile,
      deliveryAddress: cleanAddress.slice(0, 350),
      district: cleanDistrict.slice(0, 60),
      area: cleanThana.slice(0, 100),
      customerThana: cleanThana.slice(0, 80),
      villageArea: (input.villageArea || '').trim().slice(0, 120),
      deliveryInstructions: (input.deliveryInstructions || '').trim().slice(0, 300),
      deliveryZone: determinedZone,
      deliveryChargePayer: customerDeliveryChargeCollected ? 'reseller' : 'customer',
      freeDeliveryApplied: false,
      deliveryChargeWaivedBdt,
      deliveryChargeCollectedBdt,
      actualCourierCostBdt: actualCourierCost,
      resellerQualifyingDeliveredOrdersCount: qualifyingDeliveredCount,
      cartItems: sanitizedCartItems,
      quantity: totalQuantity,
      unitPrice: primaryItem.sellingPricePerUnitBdt,
      resellerPrice: primaryItem.basePricePerUnitBdt,
      sellingPrice: primaryItem.sellingPricePerUnitBdt,
      basePricePerUnitBdt: primaryItem.basePricePerUnitBdt,
      sellingPricePerUnitBdt: primaryItem.sellingPricePerUnitBdt,
      quantitySubtotalBdt: totalSellingSubtotal,
      productBaseCostBdt: totalBaseCost,
      potentialGrossMarginBdt,
      deliveryChargeBdt,
      customerPayableTotalBdt,
      paymentType: resolvedPaymentType,
      partialPaymentPercentage: 50,
      partialPaymentAmountBdt: paymentBreakdown.partialPaymentAmount,
      fullPaymentAmountBdt: paymentBreakdown.fullPaymentAmount,
      advancePaidAmountBdt: initialAdvancePaidAmount,
      dueAmountOnDeliveryBdt: initialDueOnDelivery,
      deliveryChargePaymentStatus,
      deliveryChargeTransactionId: cleanTrxId,
      deliveryChargePaymentMethod: (
        input.deliveryChargePaymentMethod || (cleanTrxId ? 'bkash' : '')
      ).slice(0, 40),
      deliveryChargeProofUrl: (input.deliveryChargeProofUrl || '').slice(0, 450),
      paymentVerificationStatus,
      paymentMethod:
        input.paymentMethod &&
        ['cash_on_delivery', 'bkash', 'nagad', 'bank', 'sslcommerz', 'manual', 'wallet_balance'].includes(
          input.paymentMethod
        )
          ? input.paymentMethod
          : 'cash_on_delivery',
      paymentStatus,
      status: 'pending',
      orderNotes: (input.orderNotes || '').trim().slice(0, 450),
      cancelReason: '',
      cancelRequestStatus: 'none',
      returnReason: '',
      returnRequestStatus: 'none',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const safeFirestoreDoc = sanitizeOrderRecordForFirestore({
      ...orderDoc,
      sourceProject: input.sourceProject || 'all_products',
      isCustomOrder: Boolean(input.isCustomOrder),
    });

    const statusNote =
      isScenarioAAdminPrice
        ? `নির্ধারিত মূল্যে (৳${totalBaseCost} + অগ্রিম ডেলিভারি চার্জ ৳${deliveryChargeBdt} = মোট ৳${customerPayableTotalBdt}, TrxID: ${cleanTrxId}) অর্ডার সাবমিট করা হয়েছে।`
        : cleanTrxId
          ? `ডেলিভারি চার্জ (${input.deliveryChargePaymentMethod?.toUpperCase() || 'MFS'}, TrxID: ${cleanTrxId}) তথ্যসহ রিসেলার অর্ডার সাবমিট করা হয়েছে (কাস্টমার থেকে ডেলিভারি চার্জ: ${customerDeliveryChargeCollected ? 'হ্যাঁ — নিয়েছি' : 'না — নেইনি'})।`
          : `রিসেলার কর্তৃক নতুন অর্ডার প্লেস করা হয়েছে (ডেলিভারি চার্জ: ৳${deliveryChargeBdt}, কাস্টমার থেকে ডেলিভারি চার্জ: ${customerDeliveryChargeCollected ? 'হ্যাঁ — নিয়েছি' : 'না — নেইনি'})।`;

    const resolvedSourceProject = input.sourceProject || 'all_products';
    const orderProductIds = sanitizedCartItems
      .map((item) => String(item.productId || '').trim())
      .filter(Boolean);

    const idToken = await currentUser.getIdToken();
    const tokenResp = await fetch('/api/orders/source-token', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        sourceProject: resolvedSourceProject,
        productIds: orderProductIds,
      }),
    });
    const tokenData = await tokenResp.json().catch(() => null);
    if (!tokenResp.ok || !tokenData?.ok || !tokenData?.sourceToken) {
      throw new Error(
        tokenData?.messageBn ||
          'এই প্রজেক্টটি বর্তমানে বন্ধ আছে অথবা অর্ডার সোর্স যাচাই ব্যর্থ হয়েছে।'
      );
    }

    const createResp = await fetch('/api/orders/create', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        sourceProject: resolvedSourceProject,
        sourceToken: tokenData.sourceToken,
        isCustomOrder: Boolean(input.isCustomOrder),
        customText: input.customText || '',
        customDesignDataUrl: input.customDesignDataUrl || '',
        initialStatusNote: statusNote.slice(0, 380),
        order: safeFirestoreDoc,
      }),
    });
    const createData = await createResp.json().catch(() => null);
    if (!createResp.ok || !createData?.ok) {
      throw new Error(
        createData?.messageBn ||
          'সার্ভারে অর্ডার সংরক্ষণ ব্যর্থ হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।'
      );
    }

    if (createData.order && typeof createData.order === 'object') {
      orderDoc.sourceProject = createData.order.sourceProject || resolvedSourceProject;
      orderDoc.orderSourceVerifiedBy = createData.order.orderSourceVerifiedBy || 'server';
      orderDoc.sourceVerifiedAt = createData.order.sourceVerifiedAt || nowIso;
      orderDoc.isCustomOrder = Boolean(createData.order.isCustomOrder);
    }

    // Save to local orders & dispatch live update event after server confirmation
    saveLocalOrderRecord(orderDoc);

    const existingLocalReport = buildFallbackCustomerReportFromLocal(normalizedMobile);
    writeCachedCustomerReport(
      computeReportFromCounts({
        mobile: normalizedMobile,
        deliveredCount: existingLocalReport.deliveredCount,
        returnedCount: existingLocalReport.returnedCount,
        cancelledCount: existingLocalReport.cancelledCount,
        otherCount: existingLocalReport.otherCount + 1,
        totalOrdersCount: existingLocalReport.totalOrdersCount + 1,
        lastOrderDate: nowIso,
      })
    );

    // Fire-and-forget update to customerReports collection (never blocks order confirmation UI)
    void (async () => {
      try {
        const reportRef = doc(db, 'customerReports', normalizedMobile);
        const snapRes = await withFirestoreWriteTimeout(getDoc(reportRef), 3500);
        if (!snapRes.timedOut && snapRes.value && snapRes.value.exists()) {
          const d = snapRes.value.data();
          await withFirestoreWriteTimeout(
            setDoc(
              reportRef,
              {
                totalOrdersCount: (Number(d.totalOrdersCount) || 0) + 1,
                lastOrderDate: nowIso,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ),
            3500
          );
        } else if (!snapRes.timedOut) {
          await withFirestoreWriteTimeout(
            setDoc(reportRef, {
              mobile: normalizedMobile,
              totalOrdersCount: 1,
              deliveredCount: 0,
              returnedCount: 0,
              cancelledCount: 0,
              otherCount: 1,
              riskLevel: 'Low',
              deliverySuccessRate: 100,
              hasPreviousReturns: false,
              lastOrderDate: nowIso,
              updatedAt: serverTimestamp(),
            }),
            3500
          );
        }
      } catch {
        // Non-fatal background stats update
      }
    })();

    return orderDoc;
  })();

  if (cleanIdempotencyKey) {
    inFlightOrderSubmissions.set(cleanIdempotencyKey, executionPromise);
  }

  try {
    return await executionPromise;
  } finally {
    if (cleanIdempotencyKey) {
      inFlightOrderSubmissions.delete(cleanIdempotencyKey);
    }
  }
}

// -------------------------------------------------------------
// PAYMENT GATEWAY & VERIFICATION MANAGEMENT (FIRESTORE)
// -------------------------------------------------------------

export const DEFAULT_PAYMENT_GATEWAYS: PaymentGatewayConfig[] = [
  {
    id: 'gateway-bkash',
    name: 'bKash (বিকাশ)',
    type: 'bkash',
    enabled: false,
    merchantNumber: '',
    merchantType: 'personal',
    environment: 'live',
    instructionsBn:
      'উপরের নির্ধারিত বিকাশ নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'gateway-nagad',
    name: 'Nagad (নগদ)',
    type: 'nagad',
    enabled: false,
    merchantNumber: '',
    merchantType: 'personal',
    environment: 'live',
    instructionsBn:
      'উপরের নির্ধারিত নগদ নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'gateway-rocket',
    name: 'Rocket (রকেট)',
    type: 'rocket',
    enabled: false,
    merchantNumber: '',
    merchantType: 'personal',
    environment: 'live',
    instructionsBn:
      'উপরের নির্ধারিত রকেট নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'gateway-upay',
    name: 'Upay (উপায়)',
    type: 'upay',
    enabled: false,
    merchantNumber: '',
    merchantType: 'personal',
    environment: 'live',
    instructionsBn:
      'উপরের নির্ধারিত উপায় নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং পেমেন্ট স্ক্রিনশট নিচে প্রদান করুন।',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

function readCachedPaymentGateways(): PaymentGatewayConfig[] | null {
  try {
    const raw = localStorage.getItem(PAYMENT_GATEWAYS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedPaymentGateways(list: PaymentGatewayConfig[]): void {
  try {
    localStorage.setItem(PAYMENT_GATEWAYS_CACHE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Merges raw list of payment gateways with defaults.
 * Centralized Single Source of Truth: Integrates documents from Deposit Management
 * (deposit-bkash, deposit-nagad, deposit-rocket, deposit-bank) into gateway configurations.
 */
export function mergeWithDefaultGateways(
  rawList: Array<Partial<PaymentGatewayConfig> & { id?: string; receivingNumber?: string; accountType?: string }>
): PaymentGatewayConfig[] {
  const map = new Map<string, PaymentGatewayConfig>();

  // 1. Seed standard defaults first
  for (const def of DEFAULT_PAYMENT_GATEWAYS) {
    map.set(def.id, { ...def });
  }

  // 2. Overlay Firestore documents by matching id or normalized type
  // Sort so gateway-* is processed first and deposit-* is processed second (making Admin Deposit Management the authoritative winner)
  if (Array.isArray(rawList)) {
    const sortedList = [...rawList].sort((a, b) => {
      const aIsDep = String(a?.id || '').startsWith('deposit-') ? 1 : 0;
      const bIsDep = String(b?.id || '').startsWith('deposit-') ? 1 : 0;
      return aIsDep - bIsDep;
    });
    for (const item of sortedList) {
      if (!item || !item.id) continue;
      const cleanType = String(item.type || '').trim().toLowerCase();

      const targetId =
        item.id === 'deposit-bkash' || item.id === 'gateway-bkash' || cleanType === 'bkash'
          ? 'gateway-bkash'
          : item.id === 'deposit-nagad' || item.id === 'gateway-nagad' || cleanType === 'nagad'
          ? 'gateway-nagad'
          : item.id === 'deposit-rocket' || item.id === 'gateway-rocket' || cleanType === 'rocket'
          ? 'gateway-rocket'
          : item.id === 'deposit-bank' || item.id === 'gateway-bank' || cleanType === 'bank'
          ? 'gateway-bank'
          : String(item.id);

      const base = map.get(targetId) || {
        id: targetId,
        name:
          targetId === 'gateway-bkash'
            ? 'bKash (বিকাশ)'
            : targetId === 'gateway-nagad'
            ? 'Nagad (নগদ)'
            : targetId === 'gateway-rocket'
            ? 'Rocket (রকেট)'
            : targetId === 'gateway-bank'
            ? 'Bank Transfer (ব্যাংক ট্রান্সফার)'
            : String(item.name || 'Gateway'),
        type:
          targetId === 'gateway-bkash'
            ? 'bkash'
            : targetId === 'gateway-nagad'
            ? 'nagad'
            : targetId === 'gateway-rocket'
            ? 'rocket'
            : targetId === 'gateway-bank'
            ? 'bank'
            : cleanType || 'custom',
        enabled: false,
        merchantNumber: '',
        merchantType: 'personal',
        environment: 'live' as const,
        instructionsBn: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const resolvedNumber = String(
        item.merchantNumber ?? item.receivingNumber ?? base.merchantNumber ?? ''
      )
        .replace(/\s+/g, '')
        .trim();

      const rawMerchantType = String(
        item.merchantType ?? item.accountType ?? base.merchantType ?? 'personal'
      )
        .trim()
        .toLowerCase();
      const resolvedMerchantType: 'personal' | 'merchant' | 'agent' =
        rawMerchantType === 'merchant'
          ? 'merchant'
          : rawMerchantType === 'agent'
          ? 'agent'
          : 'personal';

      const isEnabled =
        item.enabled !== undefined
          ? Boolean(item.enabled) && resolvedNumber.length > 0
          : base.enabled;

      map.set(targetId, {
        ...base,
        ...(item as unknown as PaymentGatewayConfig),
        id: targetId,
        name:
          targetId === 'gateway-bkash'
            ? item.name || 'bKash (বিকাশ)'
            : targetId === 'gateway-nagad'
            ? item.name || 'Nagad (নগদ)'
            : targetId === 'gateway-rocket'
            ? item.name || 'Rocket (রকেট)'
            : targetId === 'gateway-bank'
            ? item.name || 'Bank Transfer (ব্যাংক ট্রান্সফার)'
            : item.name || base.name,
        type:
          targetId === 'gateway-bkash'
            ? 'bkash'
            : targetId === 'gateway-nagad'
            ? 'nagad'
            : targetId === 'gateway-rocket'
            ? 'rocket'
            : targetId === 'gateway-bank'
            ? 'bank'
            : item.type || cleanType || base.type,
        merchantNumber: resolvedNumber,
        merchantType: resolvedMerchantType,
        enabled: isEnabled,
        instructionsBn:
          typeof item.instructionsBn === 'string'
            ? item.instructionsBn
            : base.instructionsBn,
      });
    }
  }

  return Array.from(map.values());
}

/**
 * Subscribes to real-time payment gateway configurations from Firestore.
 */
export function subscribeToPaymentGateways(
  callback: (gateways: PaymentGatewayConfig[]) => void
): () => void {
  const getInitialGateways = (): PaymentGatewayConfig[] => {
    const cached = readCachedPaymentGateways();
    if (cached && cached.length > 0) {
      return mergeWithDefaultGateways(cached);
    }
    return DEFAULT_PAYMENT_GATEWAYS;
  };

  if (isQuotaCircuitOpen()) {
    callback(getInitialGateways());
    return () => {};
  }

  return createSharedMulticastSubscription<PaymentGatewayConfig[]>({
    key: 'query:paymentGateways',
    getInitialValue: getInitialGateways,
    onData: callback,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitialGateways());
        return () => {};
      }
      const colRef = collection(db, 'paymentGateways');
      return onSnapshot(
        colRef,
        (snapshot) => {
          if (!snapshot.empty) {
            const list: Array<Partial<PaymentGatewayConfig> & { id: string; receivingNumber?: string; accountType?: string }> = [];
            snapshot.forEach((d) => {
              list.push({ ...(d.data() as PaymentGatewayConfig), id: d.id });
            });
            const merged = mergeWithDefaultGateways(list);
            writeCachedPaymentGateways(merged);
            emit(merged);
          } else {
            emit(getInitialGateways());
          }
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(getInitialGateways());
        }
      );
    },
  });
}

let lastGatewaysFetchAtMs = 0;
const GATEWAYS_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Gets active payment gateways for checkout / delivery charge payment.
 * Guarantees that disabled gateways or gateways with no numbers are excluded.
 */
export async function getActivePaymentGateways(): Promise<PaymentGatewayConfig[]> {
  const cached = readCachedPaymentGateways();
  if (
    cached &&
    cached.length > 0 &&
    (isQuotaCircuitOpen() || Date.now() - lastGatewaysFetchAtMs < GATEWAYS_CACHE_TTL_MS)
  ) {
    const merged = mergeWithDefaultGateways(cached);
    const activeCached = merged.filter(
      (g) => g.enabled !== false && Boolean(g.merchantNumber && g.merchantNumber.trim())
    );
    if (activeCached.length > 0) return activeCached;
  }

  if (!isQuotaCircuitOpen()) {
    try {
      const colRef = collection(db, 'paymentGateways');
      const snap = await getDocs(colRef);
      lastGatewaysFetchAtMs = Date.now();
      if (!snap.empty) {
        const allList: Array<Partial<PaymentGatewayConfig> & { id: string; receivingNumber?: string; accountType?: string }> = [];
        snap.forEach((d) => {
          const data = d.data() as PaymentGatewayConfig;
          allList.push({ ...data, id: d.id });
        });
        const merged = mergeWithDefaultGateways(allList);
        writeCachedPaymentGateways(merged);
        const activeList = merged.filter(
          (g) => g.enabled !== false && Boolean(g.merchantNumber && g.merchantNumber.trim())
        );
        if (activeList.length > 0) return activeList;
      }
    } catch (err) {
      isFirestoreQuotaError(err);
      // Fallback to cached or default payment gateways
    }
  }

  if (cached) {
    const merged = mergeWithDefaultGateways(cached);
    const activeCached = merged.filter(
      (g) => g.enabled !== false && Boolean(g.merchantNumber && g.merchantNumber.trim())
    );
    if (activeCached.length > 0) return activeCached;
  }
  return DEFAULT_PAYMENT_GATEWAYS.filter(
    (g) => g.enabled && Boolean(g.merchantNumber && g.merchantNumber.trim())
  );
}

/**
 * Admin: Independently updates ONLY the payment number for a specific gateway.
 * Preserves gateway name, type, live/test environment, enabled status, and configuration.
 * Saving bKash never modifies or deletes Nagad.
 * Saving Nagad never modifies or deletes bKash.
 */
export async function adminUpdateGatewayNumber(
  gatewayId: string,
  merchantNumber: string
): Promise<void> {
  const targetId = gatewayId.trim();
  if (!targetId) {
    throw new Error('পেমেন্ট গেটওয়ে আইডি প্রদান করা হয়নি।');
  }

  const cleanNumber = merchantNumber.trim();
  const nowIso = new Date().toISOString();

  // 1. Update cache safely by targeting ONLY the specific gateway ID
  const existingList = readCachedPaymentGateways() || [...DEFAULT_PAYMENT_GATEWAYS];
  const mergedList = mergeWithDefaultGateways(existingList);
  const updatedList = mergedList.map((g) =>
    g.id === targetId ? { ...g, merchantNumber: cleanNumber, updatedAt: nowIso } : g
  );
  writeCachedPaymentGateways(updatedList);
  lastGatewaysFetchAtMs = Date.now();

  // 2. Ensure sister gateway exists in Firestore using cached state with { merge: true } (no extra getDoc read)
  try {
    const sisterId =
      targetId === 'gateway-bkash'
        ? 'gateway-nagad'
        : targetId === 'gateway-nagad'
        ? 'gateway-bkash'
        : null;
    if (sisterId && !isQuotaCircuitOpen()) {
      const sisterObj =
        updatedList.find((g) => g.id === sisterId) ||
        DEFAULT_PAYMENT_GATEWAYS.find((d) => d.id === sisterId);
      if (sisterObj) {
        const sisterRef = doc(db, 'paymentGateways', sisterId);
        await setDoc(sisterRef, sisterObj, { merge: true });
      }
    }
  } catch (err) {
    isFirestoreQuotaError(err);
  }

  // 3. Atomically update ONLY the selected gateway document in Firestore
  try {
    const gatewayRef = doc(db, 'paymentGateways', targetId);
    await setDoc(
      gatewayRef,
      {
        id: targetId,
        merchantNumber: cleanNumber,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch (err) {
    if (!isOfflineOrTokenServiceError(err)) {
      throw err;
    }
  }
}

/**
 * Admin: saves or updates a payment gateway configuration.
 * Ensures independent documents in Firestore and preserves other gateways.
 */
export async function adminSavePaymentGateway(
  gateway: Partial<PaymentGatewayConfig> & { id: string }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const rawTargetId = gateway.id.trim();
  const cleanType = String(gateway.type || '').trim().toLowerCase();
  const targetId =
    rawTargetId === 'gateway-bkash' || cleanType === 'bkash'
      ? 'gateway-bkash'
      : rawTargetId === 'gateway-nagad' || cleanType === 'nagad'
      ? 'gateway-nagad'
      : rawTargetId;

  const existingList = readCachedPaymentGateways() || [...DEFAULT_PAYMENT_GATEWAYS];
  const mergedList = mergeWithDefaultGateways(existingList);
  const idx = mergedList.findIndex((g) => g.id === targetId);
  if (idx >= 0) {
    mergedList[idx] = {
      ...mergedList[idx],
      ...gateway,
      id: targetId,
      updatedAt: nowIso,
    };
  } else {
    mergedList.push({
      id: targetId,
      name: gateway.name || 'Gateway',
      type: gateway.type || 'bkash',
      enabled: gateway.enabled ?? true,
      merchantNumber: gateway.merchantNumber || '',
      merchantType: gateway.merchantType || 'personal',
      environment: gateway.environment || 'live',
      instructionsBn: gateway.instructionsBn || '',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  writeCachedPaymentGateways(mergedList);

  // Ensure sister gateway exists in Firestore so saving one never isolates the other
  try {
    const sisterId =
      targetId === 'gateway-bkash'
        ? 'gateway-nagad'
        : targetId === 'gateway-nagad'
        ? 'gateway-bkash'
        : null;
    if (sisterId) {
      const sisterRef = doc(db, 'paymentGateways', sisterId);
      const sisterSnap = await getDoc(sisterRef);
      if (!sisterSnap.exists()) {
        const sisterDef = DEFAULT_PAYMENT_GATEWAYS.find((d) => d.id === sisterId);
        if (sisterDef) {
          await setDoc(sisterRef, sisterDef, { merge: true });
        }
      }
    }
  } catch {
    // Non-fatal
  }

  try {
    const gatewayRef = doc(db, 'paymentGateways', targetId);
    await setDoc(
      gatewayRef,
      {
        ...gateway,
        id: targetId,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch (err) {
    if (!isOfflineOrTokenServiceError(err)) {
      throw err;
    }
  }
}

/**
 * Admin: toggles payment gateway enabled/disabled status.
 */
export async function adminTogglePaymentGateway(
  gatewayId: string,
  isEnabled: boolean
): Promise<void> {
  const nowIso = new Date().toISOString();
  const existingList = readCachedPaymentGateways() || [...DEFAULT_PAYMENT_GATEWAYS];
  const mergedList = mergeWithDefaultGateways(existingList);
  const updatedList = mergedList.map((g) =>
    g.id === gatewayId ? { ...g, enabled: isEnabled, updatedAt: nowIso } : g
  );
  writeCachedPaymentGateways(updatedList);

  try {
    const gatewayRef = doc(db, 'paymentGateways', gatewayId);
    await setDoc(
      gatewayRef,
      {
        enabled: isEnabled,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch (err) {
    if (!isOfflineOrTokenServiceError(err)) {
      throw err;
    }
  }
}

/**
 * Admin: deletes a payment gateway configuration.
 */
export async function adminDeletePaymentGateway(gatewayId: string): Promise<void> {
  const existingList = readCachedPaymentGateways() || [...DEFAULT_PAYMENT_GATEWAYS];
  writeCachedPaymentGateways(existingList.filter((g) => g.id !== gatewayId));

  try {
    const gatewayRef = doc(db, 'paymentGateways', gatewayId);
    await deleteDoc(gatewayRef);
  } catch (err) {
    if (!isOfflineOrTokenServiceError(err)) {
      throw err;
    }
  }
}

/**
 * Admin: manually verifies or rejects an order's delivery charge payment.
 */
export async function adminVerifyOrderDeliveryPayment(
  orderId: string,
  verified: boolean,
  adminNote?: string
): Promise<void> {
  const currentUser = auth.currentUser;
  const nowIso = new Date().toISOString();
  const orderRef = doc(db, 'orders', orderId);

  const updatePayload = {
    deliveryChargePaid: verified,
    deliveryChargePaymentStatus: verified ? 'verified' : 'rejected',
    paymentVerificationStatus: verified ? 'verified' : 'rejected',
    paymentStatus: verified ? 'paid' : 'failed',
    paymentVerificationNote: (adminNote || '').trim().slice(0, 200),
    paymentVerifiedAt: nowIso,
    paymentVerifiedBy: (currentUser?.email || 'admin').slice(0, 100),
    updatedAt: serverTimestamp(),
  };

  const historyPayload = {
    eventId: `payment-verify-${Date.now()}`,
    orderId,
    ownerUid: currentUser?.uid || 'admin',
    status: verified ? 'confirmed' : 'pending',
    note: verified
      ? `অ্যাডমিন কর্তৃক ডেলিভারি চার্জ পেমেন্ট সফলভাবে ভেরিফাই ও গ্রহণ করা হয়েছে।${adminNote ? ` নোট: ${adminNote}` : ''}`
      : `অ্যাডমিন কর্তৃক ডেলিভারি চার্জ পেমেন্ট প্রত্যাখ্যাত (Rejected)।${adminNote ? ` কারণ: ${adminNote}` : ''}`,
    actorRole: 'admin',
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.update(orderRef, updatePayload);
    batch.set(
      doc(db, 'orders', orderId, 'statusHistory', historyPayload.eventId),
      historyPayload
    );

    await batch.commit();
  } catch (err) {
    if (!isOfflineOrTokenServiceError(err)) {
      throw err;
    }
  }
}

// -------------------------------------------------------------
// COURIER API SETTINGS & COURIER CUSTOMER PARCEL VERIFICATION
// -------------------------------------------------------------

export const DEFAULT_COURIER_INTEGRATIONS: CourierIntegrationConfig[] = [
  {
    id: 'courier-steadfast',
    name: 'Steadfast Courier',
    provider: 'steadfast',
    enabled: true,
    merchantId: '',
    storeId: '',
    baseUrl: 'https://portal.packzy.com/api/v1',
    environment: 'live',
    notesBn: 'Steadfast Courier মার্চেন্ট পোর্টাল এপিআই ইন্টিগ্রেশন',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'courier-redx',
    name: 'REDX Courier',
    provider: 'redx',
    enabled: true,
    merchantId: '',
    storeId: '',
    baseUrl: 'https://openapi.redx.com.bd/v1.0.0-beta',
    environment: 'live',
    notesBn: 'REDX ওপেন এপিআই মার্চেন্ট কুরিয়ার সার্ভিস',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'courier-pathao',
    name: 'Pathao Courier',
    provider: 'pathao',
    enabled: true,
    merchantId: '',
    storeId: '',
    baseUrl: 'https://api-hermes.pathao.com',
    environment: 'live',
    notesBn: 'Pathao Hermes কুরিয়ার মার্চেন্ট সার্ভিস',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

function readCachedCourierSettings(): CourierIntegrationConfig[] | null {
  try {
    const raw = localStorage.getItem(COURIER_SETTINGS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedCourierSettings(list: CourierIntegrationConfig[]): void {
  try {
    localStorage.setItem(COURIER_SETTINGS_CACHE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribeToCourierSettings(
  callback: (couriers: CourierIntegrationConfig[]) => void
): () => void {
  const getInitialCouriers = (): CourierIntegrationConfig[] =>
    readCachedCourierSettings() || DEFAULT_COURIER_INTEGRATIONS;

  if (isQuotaCircuitOpen()) {
    callback(getInitialCouriers());
    return () => {};
  }

  return createSharedMulticastSubscription<CourierIntegrationConfig[]>({
    key: 'query:courierSettings',
    getInitialValue: getInitialCouriers,
    onData: callback,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitialCouriers());
        return () => {};
      }
      const colRef = collection(db, 'courierSettings');
      return onSnapshot(
        colRef,
        (snapshot) => {
          if (!snapshot.empty) {
            const list: CourierIntegrationConfig[] = [];
            snapshot.forEach((d) => {
              list.push({ ...(d.data() as CourierIntegrationConfig), id: d.id });
            });
            writeCachedCourierSettings(list);
            emit(list);
          } else {
            emit(getInitialCouriers());
          }
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(getInitialCouriers());
        }
      );
    },
  });
}

let lastCouriersFetchAtMs = 0;
const COURIERS_CACHE_TTL_MS = 5 * 60 * 1000;

export async function getActiveCourierSettings(): Promise<CourierIntegrationConfig[]> {
  const cached = readCachedCourierSettings();
  if (
    cached &&
    cached.length > 0 &&
    (isQuotaCircuitOpen() || Date.now() - lastCouriersFetchAtMs < COURIERS_CACHE_TTL_MS)
  ) {
    return cached;
  }

  if (!isQuotaCircuitOpen()) {
    try {
      const colRef = collection(db, 'courierSettings');
      const snap = await getDocs(colRef);
      lastCouriersFetchAtMs = Date.now();
      if (!snap.empty) {
        const allList: CourierIntegrationConfig[] = [];
        snap.forEach((d) => {
          const data = d.data() as CourierIntegrationConfig;
          allList.push({ ...data, id: d.id });
        });
        if (allList.length > 0) {
          writeCachedCourierSettings(allList);
          return allList;
        }
      }
    } catch (err) {
      isFirestoreQuotaError(err);
    }
  }
  return cached || DEFAULT_COURIER_INTEGRATIONS;
}

export async function adminSaveCourierSetting(
  courier: Partial<CourierIntegrationConfig> & { id: string }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const existingList = readCachedCourierSettings() || [...DEFAULT_COURIER_INTEGRATIONS];
  const idx = existingList.findIndex((c) => c.id === courier.id);
  if (idx >= 0) {
    existingList[idx] = { ...existingList[idx], ...courier, updatedAt: nowIso };
  } else {
    existingList.push({
      id: courier.id,
      name: courier.name || 'Courier Service',
      provider: courier.provider || 'steadfast',
      enabled: courier.enabled ?? true,
      merchantId: courier.merchantId || '',
      storeId: courier.storeId || '',
      baseUrl: courier.baseUrl || '',
      environment: courier.environment || 'live',
      notesBn: courier.notesBn || '',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  writeCachedCourierSettings(existingList);

  try {
    const courierRef = doc(db, 'courierSettings', courier.id);
    await setDoc(
      courierRef,
      {
        ...courier,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch (err) {
    if (!isOfflineOrTokenServiceError(err)) {
      throw err;
    }
  }
}

export async function adminToggleCourierSetting(
  courierId: string,
  isEnabled: boolean
): Promise<void> {
  const nowIso = new Date().toISOString();
  const existingList = readCachedCourierSettings() || [...DEFAULT_COURIER_INTEGRATIONS];
  const updatedList = existingList.map((c) =>
    c.id === courierId ? { ...c, enabled: isEnabled, updatedAt: nowIso } : c
  );
  writeCachedCourierSettings(updatedList);

  try {
    const courierRef = doc(db, 'courierSettings', courierId);
    await setDoc(
      courierRef,
      {
        enabled: isEnabled,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch (err) {
    if (!isOfflineOrTokenServiceError(err)) {
      throw err;
    }
  }
}

export async function adminDeleteCourierSetting(courierId: string): Promise<void> {
  const existingList = readCachedCourierSettings() || [...DEFAULT_COURIER_INTEGRATIONS];
  writeCachedCourierSettings(existingList.filter((c) => c.id !== courierId));

  try {
    const courierRef = doc(db, 'courierSettings', courierId);
    await deleteDoc(courierRef);
  } catch (err) {
    if (!isOfflineOrTokenServiceError(err)) {
      throw err;
    }
  }
}

export interface CourierEnvStatusMap {
  steadfast: { configured: boolean; defaultBaseUrl: string };
  redx: { configured: boolean; defaultBaseUrl: string };
  pathao: { configured: boolean; defaultBaseUrl: string };
}

export async function fetchCourierEnvStatus(): Promise<CourierEnvStatusMap | null> {
  try {
    const res = await fetch('/api/couriers/env-status');
    if (!res.ok) return null;
    const data = await res.json();
    return data?.providers || null;
  } catch {
    return null;
  }
}

export async function testCourierApiConnection(
  courier: CourierIntegrationConfig
): Promise<{
  ok: boolean;
  status: 'connected' | 'missing_credentials' | 'failed';
  messageBn: string;
}> {
  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/couriers/test-connection', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        provider: courier.provider,
        baseUrl: courier.baseUrl,
        environment: courier.environment,
        merchantId: courier.merchantId,
        storeId: courier.storeId,
      }),
    });
    const data = await res.json();
    const result = {
      ok: Boolean(data?.ok),
      status: (data?.status || 'failed') as 'connected' | 'missing_credentials' | 'failed',
      messageBn:
        data?.messageBn ||
        (data?.ok
          ? 'কুরিয়ার এপিআই সংযোগ সফল হয়েছে।'
          : 'কুরিয়ার এপিআই সংযোগ যাচাই করা যায়নি।'),
    };
    await adminSaveCourierSetting({
      id: courier.id,
      lastTestedAt: new Date().toISOString(),
      lastTestStatus: result.status,
      lastTestMessage: result.messageBn,
    });
    return result;
  } catch {
    return {
      ok: false,
      status: 'failed',
      messageBn: 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। পুনরায় চেষ্টা করুন।',
    };
  }
}

/**
 * Checks courier-based customer parcel history from connected merchant courier accounts
 * via the server-side proxy (`/api/couriers/customer-lookup`).
 * Never uses Al Fatiha's internal order counts as a substitute for courier history,
 * and never fabricates courier records.
 */
export async function checkCourierCustomerHistory(
  rawPhone: string
): Promise<CourierCustomerHistoryReport> {
  const normalized = normalizeBdPhoneNumber(rawPhone);
  const nowIso = new Date().toISOString();

  if (!isValidBdPhoneNumber(normalized)) {
    throw new Error('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
  }

  const allCourierSettings = await getActiveCourierSettings();
  const enabledCouriers = allCourierSettings.filter((c) => c.enabled !== false);

  try {
    const res = await fetch('/api/couriers/customer-lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: normalized,
        couriers: enabledCouriers.map((c) => ({
          id: c.id,
          name: c.name,
          provider: c.provider,
          enabled: c.enabled,
          baseUrl: c.baseUrl,
          environment: c.environment,
          merchantId: c.merchantId,
          storeId: c.storeId,
        })),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data && typeof data.phone === 'string') {
        return data as CourierCustomerHistoryReport;
      }
    }
  } catch {
    // Fallback to truthful empty courier report if server route unreachable
  }

  return {
    phone: normalized,
    retrievedAt: nowIso,
    hasRecords: false,
    totalParcels: 0,
    totalDelivered: 0,
    totalCancelled: 0,
    totalReturned: 0,
    deliverySuccessRate: 0,
    riskLevel: 'Low',
    sourceSummary:
      enabledCouriers.length > 0
        ? enabledCouriers.map((c) => c.name).join(', ')
        : 'কোনো সক্রিয় কুরিয়ার সংযুক্ত নেই',
    noRecordsMessageBn:
      'এই নম্বরে সংযুক্ত কুরিয়ার অ্যাকাউন্টে কোনো পূর্ববর্তী পার্সেল তথ্য পাওয়া যায়নি।',
    couriers: enabledCouriers.map((c) => ({
      courierId: c.id,
      courierName: c.name,
      provider: c.provider,
      status: 'not_configured',
      totalParcels: 0,
      deliveredCount: 0,
      cancelledCount: 0,
      returnedCount: 0,
      sourceLabel: `${c.name} (${c.environment === 'sandbox' ? 'Sandbox' : 'Live'})`,
      messageBn:
        'এই নম্বরে সংযুক্ত কুরিয়ার অ্যাকাউন্টে কোনো পূর্ববর্তী পার্সেল তথ্য পাওয়া যায়নি।',
    })),
  };
}

// -------------------------------------------------------------
// REAL 10 BEST-SELLING PRODUCTS CALCULATION (NO FAKE RANKINGS)
// -------------------------------------------------------------

/**
 * Calculates top best-selling products based strictly on actual order data
 * (combining passed orders + cached local orders + published products).
 * Never uses fake or hardcoded sales numbers.
 */
export function calculateRealBestSellingProducts(
  products: ProductItem[],
  orders: OrderRecord[] = [],
  limit = 10
): Array<{
  product: ProductItem;
  totalUnitsSold: number;
  totalOrdersCount: number;
}> {
  const publishedProducts = products.filter(
    (p) => p && p.publicationStatus !== 'draft' && p.id
  );
  if (publishedProducts.length === 0) return [];

  // Deduplicate orders by orderId across passed orders and local orders cache
  const orderMap = new Map<string, OrderRecord>();
  for (const ord of getCachedLocalOrders()) {
    if (ord && ord.orderId) {
      orderMap.set(ord.orderId, ord);
    }
  }
  for (const ord of orders) {
    if (ord && ord.orderId) {
      orderMap.set(ord.orderId, ord);
    }
  }

  const salesByProductId = new Map<string, BestSellingProductRank>();

  orderMap.forEach((order) => {
    // Exclude cancelled orders from best-selling count
    if (order.status === 'cancelled') return;

    if (Array.isArray(order.cartItems) && order.cartItems.length > 0) {
      const seenProductIdsInOrder = new Set<string>();
      for (const item of order.cartItems) {
        if (!item?.productId) continue;
        const current = salesByProductId.get(item.productId) || {
          productId: item.productId,
          totalUnitsSold: 0,
          totalOrdersCount: 0,
        };
        current.totalUnitsSold += Math.max(1, Number(item.quantity || 1));
        if (!seenProductIdsInOrder.has(item.productId)) {
          current.totalOrdersCount += 1;
          seenProductIdsInOrder.add(item.productId);
        }
        salesByProductId.set(item.productId, current);
      }
    } else if (order.productId) {
      const current = salesByProductId.get(order.productId) || {
        productId: order.productId,
        totalUnitsSold: 0,
        totalOrdersCount: 0,
      };
      current.totalUnitsSold += Math.max(1, Number(order.quantity || 1));
      current.totalOrdersCount += 1;
      salesByProductId.set(order.productId, current);
    }
  });

  const ranked = publishedProducts.map((product) => {
    const stat = salesByProductId.get(product.id);
    return {
      product,
      totalUnitsSold: stat ? stat.totalUnitsSold : 0,
      totalOrdersCount: stat ? stat.totalOrdersCount : 0,
    };
  });

  ranked.sort((a, b) => {
    if (b.totalUnitsSold !== a.totalUnitsSold) {
      return b.totalUnitsSold - a.totalUnitsSold;
    }
    if (b.totalOrdersCount !== a.totalOrdersCount) {
      return b.totalOrdersCount - a.totalOrdersCount;
    }
    // Deterministic tie-breaker: featured products first, then newest updated
    if (Boolean(b.product.featured) !== Boolean(a.product.featured)) {
      return b.product.featured ? 1 : -1;
    }
    return (b.product.updatedAt || '').localeCompare(a.product.updatedAt || '');
  });

  return ranked.slice(0, limit);
}

// -------------------------------------------------------------
// SSLCOMMERZ & STEADFAST COURIER SECURE SERVER API INTEGRATIONS
// -------------------------------------------------------------

export interface ApiIntegrationsStatusResponse {
  ok: boolean;
  retrievedAt: string;
  sslcommerz: {
    provider: 'sslcommerz';
    configured: boolean;
    environment: 'sandbox' | 'live';
    baseUrl: string;
    hasStoreId: boolean;
    hasStorePassword: boolean;
    callbackUrls: {
      successUrl: string;
      failUrl: string;
      cancelUrl: string;
      ipnUrl: string;
    };
  };
  steadfast: {
    provider: 'steadfast';
    configured: boolean;
    environment: 'sandbox' | 'live';
    baseUrl: string;
    hasApiKey: boolean;
    hasSecretKey: boolean;
    hasWebhookToken: boolean;
    webhookUrl: string;
  };
  recentLogs: Array<{
    timestamp: string;
    provider: 'sslcommerz' | 'steadfast' | 'system';
    action: string;
    level: 'info' | 'warn' | 'error';
    message: string;
    meta?: Record<string, string | number | boolean>;
  }>;
}

export async function fetchApiIntegrationsStatus(): Promise<ApiIntegrationsStatusResponse | null> {
  try {
    const res = await fetch('/api/integrations/status');
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.ok ? (data as ApiIntegrationsStatusResponse) : null;
  } catch {
    return null;
  }
}

export async function testSslCommerzConnection(
  environment?: 'sandbox' | 'live'
): Promise<{
  ok: boolean;
  status: 'connected' | 'missing_credentials' | 'failed';
  environment: 'sandbox' | 'live';
  messageBn: string;
}> {
  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/integrations/sslcommerz/test-connection', {
      method: 'POST',
      headers,
      body: JSON.stringify({ environment }),
    });
    const data = await res.json();
    return {
      ok: Boolean(data?.ok),
      status: (data?.status || 'failed') as 'connected' | 'missing_credentials' | 'failed',
      environment: data?.environment === 'live' ? 'live' : 'sandbox',
      messageBn:
        data?.messageBn ||
        (data?.ok
          ? 'SSLCOMMERZ সংযোগ সফলভাবে যাচাই হয়েছে।'
          : 'SSLCOMMERZ সংযোগ যাচাই করা যায়নি।'),
    };
  } catch {
    return {
      ok: false,
      status: 'failed',
      environment: environment === 'live' ? 'live' : 'sandbox',
      messageBn: 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। পুনরায় চেষ্টা করুন।',
    };
  }
}

export async function initiateSslCommerzPaymentSession(params: {
  orderId: string;
  amountBdt: number;
  customerName: string;
  customerEmail?: string;
  customerPhone: string;
  customerAddress: string;
  customerCity?: string;
  productName?: string;
  productCategory?: string;
  isTestMode?: boolean;
}): Promise<{
  ok: boolean;
  status: 'session_created' | 'missing_credentials' | 'failed';
  environment?: 'sandbox' | 'live';
  isTestTransaction?: boolean;
  tranId?: string;
  sessionKey?: string;
  gatewayPageUrl?: string;
  messageBn: string;
}> {
  try {
    const res = await fetch('/api/integrations/sslcommerz/init-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    return {
      ok: Boolean(data?.ok && data?.gatewayPageUrl),
      status: (data?.status || 'failed') as 'session_created' | 'missing_credentials' | 'failed',
      environment: data?.environment === 'live' ? 'live' : 'sandbox',
      isTestTransaction: Boolean(data?.isTestTransaction),
      tranId: data?.tranId ? String(data.tranId) : undefined,
      sessionKey: data?.sessionKey ? String(data.sessionKey) : undefined,
      gatewayPageUrl: data?.gatewayPageUrl ? String(data.gatewayPageUrl) : undefined,
      messageBn:
        data?.messageBn ||
        (data?.ok
          ? 'SSLCOMMERZ পেমেন্ট সেশন তৈরি হয়েছে।'
          : 'SSLCOMMERZ পেমেন্ট সেশন তৈরি করা যায়নি।'),
    };
  } catch {
    return {
      ok: false,
      status: 'failed',
      messageBn: 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে। পুনরায় চেষ্টা করুন।',
    };
  }
}

/**
 * Validates an SSLCOMMERZ callback / transaction strictly via the official server-side
 * Order Validation API (`/api/integrations/sslcommerz/validate`).
 * Never marks an order paid based solely on browser redirect parameters.
 */
export async function validateAndSyncSslCommerzOrderPayment(params: {
  orderId: string;
  tranId: string;
  valId?: string;
  callbackStatus?: 'validated' | 'unverified_callback' | 'validation_failed' | 'failed' | 'cancelled';
}): Promise<{
  ok: boolean;
  verified: boolean;
  paymentStatus: OrderRecord['paymentStatus'];
  isTestTransaction: boolean;
  messageBn: string;
}> {
  const { orderId, tranId, valId, callbackStatus } = params;
  if (!orderId || !tranId) {
    return {
      ok: false,
      verified: false,
      paymentStatus: 'pending',
      isTestTransaction: tranId?.startsWith('AFSSL-TEST-') || false,
      messageBn: 'অর্ডার আইডি অথবা ট্রানজেকশন আইডি পাওয়া যায়নি।',
    };
  }

  // Handle explicit fail or cancel callback statuses without marking order paid
  if (callbackStatus === 'failed' || callbackStatus === 'cancelled') {
    const targetPaymentStatus: OrderRecord['paymentStatus'] =
      callbackStatus === 'cancelled' ? 'cancelled' : 'failed';
    await syncOrderPaymentStatusToFirestore(orderId, {
      paymentMethod: 'sslcommerz',
      paymentStatus: targetPaymentStatus,
      sslTransactionId: tranId,
      isTestPayment: tranId.startsWith('AFSSL-TEST-'),
      paymentVerificationNote:
        callbackStatus === 'cancelled'
          ? 'SSLCOMMERZ পেমেন্ট কাস্টমার/রিসেলার কর্তৃক বাতিল (Cancelled) করা হয়েছে।'
          : 'SSLCOMMERZ পেমেন্ট ব্যর্থ (Failed) হয়েছে।',
    });
    return {
      ok: false,
      verified: false,
      paymentStatus: targetPaymentStatus,
      isTestTransaction: tranId.startsWith('AFSSL-TEST-'),
      messageBn:
        callbackStatus === 'cancelled'
          ? 'SSLCOMMERZ পেমেন্ট বাতিল করা হয়েছে। অর্ডারটি আনপেইড অবস্থায় রয়েছে।'
          : 'SSLCOMMERZ পেমেন্ট সম্পন্ন হয়নি (Failed)। অর্ডারটি আনপেইড অবস্থায় রয়েছে।',
    };
  }

  try {
    const res = await fetch('/api/integrations/sslcommerz/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, tranId, valId }),
    });
    const data = await res.json();

    if (data?.ok && data?.verified) {
      const isTest = Boolean(data.isTestTransaction || tranId.startsWith('AFSSL-TEST-'));
      // Prevent test transactions from becoming real 'paid' orders: mark as 'test_paid'
      const nextPaymentStatus: OrderRecord['paymentStatus'] = isTest ? 'test_paid' : 'paid';

      await syncOrderPaymentStatusToFirestore(orderId, {
        paymentMethod: 'sslcommerz',
        paymentStatus: nextPaymentStatus,
        deliveryChargePaymentStatus: 'verified',
        deliveryChargeTransactionId: tranId,
        deliveryChargePaymentMethod: 'sslcommerz',
        paymentVerificationStatus: 'verified',
        paymentVerificationNote: isTest
          ? `[TEST SANDBOX] SSLCOMMERZ Order Validation API দ্বারা যাচাইকৃত (val_id: ${data.valId || valId || ''})`
          : `SSLCOMMERZ Order Validation API দ্বারা যাচাইকৃত (val_id: ${data.valId || valId || ''})`,
        sslTransactionId: tranId,
        sslValId: String(data.valId || valId || ''),
        sslBankTranId: String(data.bankTranId || ''),
        sslCardType: String(data.cardType || ''),
        sslValidatedAt: String(data.validatedAt || new Date().toISOString()),
        sslEnvironment: data.environment === 'live' ? 'live' : 'sandbox',
        isTestPayment: isTest,
      });

      return {
        ok: true,
        verified: true,
        paymentStatus: nextPaymentStatus,
        isTestTransaction: isTest,
        messageBn:
          data.messageBn ||
          (isTest
            ? '[TEST] স্যান্ডবক্স পেমেন্ট সফলভাবে যাচাই হয়েছে (আসল পেইড অর্ডার হিসেবে গণ্য হবে না)।'
            : 'SSLCOMMERZ পেমেন্ট সফলভাবে যাচাই ও নিশ্চিত করা হয়েছে।'),
      };
    }

    return {
      ok: false,
      verified: false,
      paymentStatus: 'pending',
      isTestTransaction: Boolean(data?.isTestTransaction || tranId.startsWith('AFSSL-TEST-')),
      messageBn:
        data?.messageBn ||
        'SSLCOMMERZ Order Validation API দ্বারা পেমেন্ট যাচাই সম্পন্ন হয়নি। ব্রাউজার রিডাইরেক্টের ভিত্তিতে অর্ডার পেইড করা হয়নি।',
    };
  } catch {
    return {
      ok: false,
      verified: false,
      paymentStatus: 'pending',
      isTestTransaction: tranId.startsWith('AFSSL-TEST-'),
      messageBn: 'সার্ভারের মাধ্যমে পেমেন্ট যাচাই করা যায়নি। পুনরায় চেষ্টা করুন।',
    };
  }
}

async function syncOrderPaymentStatusToFirestore(
  orderId: string,
  fields: Partial<OrderRecord>
): Promise<void> {
  const orderRef = doc(db, 'orders', orderId);
  let existingOrder: OrderRecord | null = null;

  const localOrders = getCachedLocalOrders();
  const cachedMatch = localOrders.find((o) => o.orderId === orderId);
  if (cachedMatch) {
    existingOrder = cachedMatch;
  }

  try {
    const snap = await getDoc(orderRef);
    if (snap.exists()) {
      existingOrder = {
        ...(snap.data() as unknown as OrderRecord),
        orderId,
      };
    }
  } catch {
    // Fallback to cached local order if offline
  }

  if (!existingOrder) return;

  // Idempotency guard: if already verified with the same sslValId, skip duplicate write
  if (
    (existingOrder.paymentStatus === 'paid' || existingOrder.paymentStatus === 'test_paid') &&
    existingOrder.sslValId &&
    fields.sslValId &&
    existingOrder.sslValId === fields.sslValId
  ) {
    return;
  }

  const updatedLocal: OrderRecord = {
    ...existingOrder,
    ...fields,
    updatedAt: new Date().toISOString(),
  };
  saveLocalOrderRecord(updatedLocal);

  try {
    await setDoc(
      orderRef,
      {
        ...fields,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    if (!isOfflineOrTokenServiceError(err)) {
      // Non-fatal if rules restrict unauthenticated callback sync
    }
  }
}

/**
 * Admin: Books a parcel in Steadfast Courier via the secure server endpoint (`/api/integrations/steadfast/create-parcel`).
 * Never claims a parcel was booked or invents tracking codes unless the real Steadfast API confirms success.
 */
export async function adminBookSteadfastParcelForOrder(
  order: OrderRecord,
  note?: string
): Promise<{
  ok: boolean;
  booked: boolean;
  consignmentId?: string;
  trackingCode?: string;
  courierStatus?: string;
  trackingUrl?: string;
  messageBn: string;
}> {
  if (!order || !order.orderId) {
    return {
      ok: false,
      booked: false,
      messageBn: 'বৈধ অর্ডার তথ্য পাওয়া যায়নি।',
    };
  }

  // Compute COD amount to collect: if order is already genuinely paid ('paid'), COD is 0; otherwise customerPayableTotalBdt
  const codAmountBdt =
    order.paymentStatus === 'paid' ? 0 : Math.max(0, Math.round(order.customerPayableTotalBdt || 0));

  const fullAddress = [
    order.deliveryAddress,
    order.villageArea,
    order.customerThana || order.area,
    order.district,
  ]
    .filter(Boolean)
    .join(', ');

  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/integrations/steadfast/create-parcel', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        orderId: order.orderId,
        recipientName: order.customerFullName,
        recipientPhone: order.customerMobile,
        recipientAddress: fullAddress || order.deliveryAddress,
        codAmountBdt,
        note: note || order.deliveryInstructions || order.orderNotes || '',
      }),
    });

    const data = await res.json();

    // Strictly verify that the real API confirmed parcel booking with genuine consignmentId & trackingCode
    if (!data?.ok || !data?.booked || !data?.consignmentId || !data?.trackingCode) {
      return {
        ok: false,
        booked: false,
        messageBn:
          data?.messageBn ||
          'Steadfast API পার্সেল বুকিং নিশ্চিত করেনি। কোনো ভুয়া ট্র্যাকিং কোড তৈরি করা হয়নি।',
      };
    }

    const consignmentId = String(data.consignmentId);
    const trackingCode = String(data.trackingCode);
    const courierStatus = String(data.courierStatus || 'in_review');
    const trackingUrl = String(
      data.trackingUrl || `https://steadfast.com.bd/t/${encodeURIComponent(trackingCode)}`
    );
    const bookedAt = String(data.bookedAt || new Date().toISOString());
    const environment: 'sandbox' | 'live' = data.environment === 'sandbox' ? 'sandbox' : 'live';

    const orderRef = doc(db, 'orders', order.orderId);
    const currentUser = auth.currentUser;
    const eventId = `stdf-book-${Date.now()}`;

    const courierUpdateFields: Partial<OrderRecord> = {
      courierProvider: 'steadfast',
      courierName: 'Steadfast Courier',
      consignmentId,
      trackingCode,
      trackingNumber: trackingCode,
      trackingUrl,
      courierStatus,
      courierEnvironment: environment,
      courierBookedAt: bookedAt,
      courierStatusUpdatedAt: bookedAt,
    };

    const updatedLocal: OrderRecord = {
      ...order,
      ...courierUpdateFields,
      updatedAt: new Date().toISOString(),
    };
    saveLocalOrderRecord(updatedLocal);

    try {
      const batch = writeBatch(db);
      batch.set(
        orderRef,
        {
          ...courierUpdateFields,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(doc(db, 'orders', order.orderId, 'statusHistory', eventId), {
        eventId,
        orderId: order.orderId,
        ownerUid: order.ownerUid || currentUser?.uid || 'admin',
        status: order.status,
        note: `Steadfast Courier-এ পার্সেল বুক করা হয়েছে (Consignment ID: ${consignmentId}, Tracking: ${trackingCode}, স্ট্যাটাস: ${courierStatus})।`,
        actorRole: 'admin',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      if (!isOfflineOrTokenServiceError(err)) {
        throw err;
      }
    }

    return {
      ok: true,
      booked: true,
      consignmentId,
      trackingCode,
      courierStatus,
      trackingUrl,
      messageBn:
        data.messageBn ||
        `Steadfast Courier-এ পার্সেল সফলভাবে বুক হয়েছে (Consignment: ${consignmentId}, Tracking: ${trackingCode})।`,
    };
  } catch {
    return {
      ok: false,
      booked: false,
      messageBn: 'সার্ভারের সাথে সংযোগ ব্যর্থ হওয়ায় পার্সেল বুক করা যায়নি।',
    };
  }
}

/**
 * Admin / Reseller: Queries live parcel delivery status from Steadfast Courier (`/api/integrations/steadfast/track`)
 * and updates `courierStatus` + `courierStatusUpdatedAt` on the order record while keeping `paymentStatus` separate.
 */
export async function adminSyncSteadfastTrackingForOrder(
  order: OrderRecord
): Promise<{
  ok: boolean;
  courierStatus?: string;
  updatedAt?: string;
  messageBn: string;
}> {
  if (!order || !order.orderId) {
    return {
      ok: false,
      messageBn: 'অর্ডার তথ্য পাওয়া যায়নি।',
    };
  }

  const consignmentId = (order.consignmentId || '').trim();
  const trackingCode = (order.trackingCode || order.trackingNumber || '').trim();

  if (!consignmentId && !trackingCode) {
    return {
      ok: false,
      messageBn: 'এই অর্ডারে কোনো Steadfast Consignment ID বা Tracking Code সংযুক্ত নেই।',
    };
  }

  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/integrations/steadfast/track', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        consignmentId: consignmentId || undefined,
        trackingCode: trackingCode || undefined,
        invoice: order.orderId,
      }),
    });
    const data = await res.json();

    if (!data?.ok || !data?.courierStatus) {
      return {
        ok: false,
        messageBn:
          data?.messageBn || 'Steadfast API থেকে কুরিয়ার স্ট্যাটাস পাওয়া যায়নি।',
      };
    }

    const courierStatus = String(data.courierStatus);
    const retrievedAt = String(data.retrievedAt || new Date().toISOString());

    const updatedLocal: OrderRecord = {
      ...order,
      courierStatus,
      courierStatusUpdatedAt: retrievedAt,
      updatedAt: new Date().toISOString(),
    };
    saveLocalOrderRecord(updatedLocal);

    try {
      const orderRef = doc(db, 'orders', order.orderId);
      await setDoc(
        orderRef,
        {
          courierStatus,
          courierStatusUpdatedAt: retrievedAt,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      if (!isOfflineOrTokenServiceError(err)) {
        // Non-fatal
      }
    }

    return {
      ok: true,
      courierStatus,
      updatedAt: retrievedAt,
      messageBn:
        data.messageBn || `Steadfast কুরিয়ার বর্তমান স্ট্যাটাস: ${courierStatus}`,
    };
  } catch {
    return {
      ok: false,
      messageBn: 'সার্ভারের মাধ্যমে কুরিয়ার ট্র্যাকিং তথ্য আনা যায়নি।',
    };
  }
}

// -------------------------------------------------------------
// AUTOMATED API CONNECTION & CONFIGURATION SYSTEM (ALL PROVIDERS)
// -------------------------------------------------------------

export type AutomatedProviderConnectionStatus =
  | 'Not Configured'
  | 'Credentials Saved'
  | 'Authenticating'
  | 'Permission Required'
  | 'Manual Action Required'
  | 'Sandbox Connected'
  | 'Live Connected'
  | 'Connection Failed'
  | 'Disabled';

export interface AutomatedProviderFieldSchema {
  key: string;
  labelBn: string;
  required: boolean;
  isSecret: boolean;
  placeholder?: string;
}

export interface AutomatedProviderSetupStep {
  stepId: string;
  titleBn: string;
  status: 'success' | 'warning' | 'error' | 'skipped';
  detailBn: string;
  timestamp: string;
}

export interface AutomatedProviderManualAction {
  id: string;
  titleBn: string;
  missingWhatBn: string;
  whyRequiredBn: string;
  whereToCompleteBn: string;
  portalName: string;
  portalUrl: string;
  contactSupportRequired: boolean;
  supportContactInfo?: string;
  copyValueLabel?: string;
  copyValue?: string;
}

export interface AutomatedProviderView {
  providerId: string;
  category: 'payment' | 'courier';
  displayName: string;
  enabled: boolean;
  environment: 'sandbox' | 'live';
  baseUrl: string;
  connectionStatus: AutomatedProviderConnectionStatus;
  statusMessageBn: string;
  hasSavedCredentials: boolean;
  configuredFields: Record<string, boolean>;
  maskedPreviews: Record<string, string>;
  fieldSchema: AutomatedProviderFieldSchema[];
  autoDiscovered: {
    storeId?: string;
    storeName?: string;
    merchantId?: string;
    currentBalanceBdt?: number;
    webhookBearerToken?: string;
    availableStores?: Array<{ storeId: string; storeName: string; address?: string }>;
    availableAreasCount?: number;
    callbackUrls?: {
      successUrl?: string;
      failUrl?: string;
      cancelUrl?: string;
      ipnUrl?: string;
      callbackUrl?: string;
      webhookUrl?: string;
    };
  };
  secretStorageBackend: 'encrypted_vault' | 'gcp_secret_manager_and_vault';
  lastSavedAt: string;
  lastVerifiedAt: string | null;
  lastSavedBy: string | null;
  lastSetupSteps: AutomatedProviderSetupStep[];
  manualActions: AutomatedProviderManualAction[];
}

export interface AutomatedProvidersListResponse {
  ok: boolean;
  retrievedAt: string;
  firebaseProjectId: string;
  firestoreDatabaseId: string;
  providers: AutomatedProviderView[];
  recentLogs: Array<{
    timestamp: string;
    provider: string;
    action: string;
    level: 'info' | 'warn' | 'error';
    message: string;
    meta?: Record<string, string | number | boolean>;
  }>;
}

async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      const idToken = await getValidIdTokenSafe(currentUser);
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    } catch {
      // Ignore token fetch errors
    }
  }
  return headers;
}

export async function fetchAutomatedProvidersConfig(): Promise<AutomatedProvidersListResponse | null> {
  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/integrations/providers', {
      headers,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.ok ? (data as AutomatedProvidersListResponse) : null;
  } catch {
    return null;
  }
}

/**
 * Admin: Sends provider credentials to the backend, stores them in the encrypted server secret vault,
 * and runs every official authentication, token generation, store discovery, and callback configuration step.
 */
export async function adminSaveAndConnectProvider(params: {
  providerId: string;
  category: 'payment' | 'courier';
  displayName?: string;
  environment: 'sandbox' | 'live';
  enabled?: boolean;
  baseUrl?: string;
  credentials: Record<string, string>;
}): Promise<{
  ok: boolean;
  verifiedConnected: boolean;
  provider?: AutomatedProviderView;
  messageBn: string;
}> {
  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/integrations/save-and-connect', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const data = await res.json();
    return {
      ok: Boolean(data?.ok),
      verifiedConnected: Boolean(data?.verifiedConnected),
      provider: data?.provider as AutomatedProviderView | undefined,
      messageBn:
        data?.messageBn ||
        (data?.ok
          ? 'ক্রেডেনশিয়াল সংরক্ষণ ও স্বয়ংক্রিয় সেটআপ সম্পন্ন হয়েছে।'
          : 'ক্রেডেনশিয়াল সংরক্ষণ বা সংযোগ যাচাই ব্যর্থ হয়েছে।'),
    };
  } catch {
    return {
      ok: false,
      verifiedConnected: false,
      messageBn: 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। পুনরায় চেষ্টা করুন।',
    };
  }
}

export async function adminTestAutomatedProvider(
  providerId: string,
  environment?: 'sandbox' | 'live'
): Promise<{
  ok: boolean;
  provider?: AutomatedProviderView;
  messageBn: string;
}> {
  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/integrations/test-provider', {
      method: 'POST',
      headers,
      body: JSON.stringify({ providerId, environment }),
    });
    const data = await res.json();
    return {
      ok: Boolean(data?.ok),
      provider: data?.provider as AutomatedProviderView | undefined,
      messageBn:
        data?.messageBn ||
        (data?.ok ? 'সংযোগ পরীক্ষা সফল হয়েছে।' : 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে।'),
    };
  } catch {
    return {
      ok: false,
      messageBn: 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
    };
  }
}

export async function adminToggleAutomatedProvider(
  providerId: string,
  enabled: boolean
): Promise<{
  ok: boolean;
  provider?: AutomatedProviderView;
  messageBn: string;
}> {
  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/integrations/toggle-provider', {
      method: 'POST',
      headers,
      body: JSON.stringify({ providerId, enabled }),
    });
    const data = await res.json();
    return {
      ok: Boolean(data?.ok),
      provider: data?.provider as AutomatedProviderView | undefined,
      messageBn: data?.messageBn || 'প্রোভাইডার স্ট্যাটাস আপডেট হয়েছে।',
    };
  } catch {
    return {
      ok: false,
      messageBn: 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
    };
  }
}

export async function adminDeleteProviderCredentials(providerId: string): Promise<{
  ok: boolean;
  provider?: AutomatedProviderView;
  messageBn: string;
}> {
  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/integrations/delete-credentials', {
      method: 'POST',
      headers,
      body: JSON.stringify({ providerId }),
    });
    const data = await res.json();
    return {
      ok: Boolean(data?.ok),
      provider: data?.provider as AutomatedProviderView | undefined,
      messageBn: data?.messageBn || 'ক্রেডেনশিয়াল মুছে ফেলা হয়েছে।',
    };
  } catch {
    return {
      ok: false,
      messageBn: 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
    };
  }
}

/**
 * Unified Multi-Courier Parcel Booking for an Order (`steadfast`, `pathao`, `redx`).
 */
export async function adminBookCourierParcelForOrder(
  order: OrderRecord,
  provider: 'steadfast' | 'pathao' | 'redx',
  note?: string
): Promise<{
  ok: boolean;
  booked: boolean;
  consignmentId?: string;
  trackingCode?: string;
  courierStatus?: string;
  trackingUrl?: string;
  messageBn: string;
}> {
  if (provider === 'steadfast') {
    return adminBookSteadfastParcelForOrder(order, note);
  }

  if (!order || !order.orderId) {
    return {
      ok: false,
      booked: false,
      messageBn: 'বৈধ অর্ডার তথ্য পাওয়া যায়নি।',
    };
  }

  const codAmountBdt =
    order.paymentStatus === 'paid'
      ? 0
      : Math.max(0, Math.round(order.customerPayableTotalBdt || 0));

  const fullAddress = [
    order.deliveryAddress,
    order.villageArea,
    order.customerThana || order.area,
    order.district,
  ]
    .filter(Boolean)
    .join(', ');

  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/integrations/courier/create-parcel', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        provider,
        orderId: order.orderId,
        recipientName: order.customerFullName,
        recipientPhone: order.customerMobile,
        recipientAddress: fullAddress || order.deliveryAddress,
        deliveryArea: order.customerThana || order.area || order.district || 'Dhaka',
        codAmountBdt,
        note: note || order.deliveryInstructions || order.orderNotes || '',
      }),
    });

    const data = await res.json();
    if (!data?.ok || !data?.booked || !data?.consignmentId) {
      return {
        ok: false,
        booked: false,
        messageBn:
          data?.messageBn ||
          `${provider.toUpperCase()} API পার্সেল বুকিং নিশ্চিত করেনি। কোনো ভুয়া ট্র্যাকিং কোড তৈরি করা হয়নি।`,
      };
    }

    const consignmentId = String(data.consignmentId);
    const trackingCode = String(data.trackingCode || consignmentId);
    const courierStatus = String(data.courierStatus || 'Pending');
    const trackingUrl = String(data.trackingUrl || '');
    const bookedAt = String(data.bookedAt || new Date().toISOString());
    const environment: 'sandbox' | 'live' =
      data.environment === 'sandbox' ? 'sandbox' : 'live';
    const courierDisplayName =
      provider === 'pathao' ? 'Pathao Courier' : 'REDX Courier';

    const orderRef = doc(db, 'orders', order.orderId);
    const currentUser = auth.currentUser;
    const eventId = `courier-book-${Date.now()}`;

    const courierUpdateFields: Partial<OrderRecord> = {
      courierProvider: provider,
      courierName: courierDisplayName,
      consignmentId,
      trackingCode,
      trackingNumber: trackingCode,
      trackingUrl,
      courierStatus,
      courierEnvironment: environment,
      courierBookedAt: bookedAt,
      courierStatusUpdatedAt: bookedAt,
    };

    saveLocalOrderRecord({
      ...order,
      ...courierUpdateFields,
      updatedAt: new Date().toISOString(),
    });

    try {
      const batch = writeBatch(db);
      batch.set(
        orderRef,
        {
          ...courierUpdateFields,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(doc(db, 'orders', order.orderId, 'statusHistory', eventId), {
        eventId,
        orderId: order.orderId,
        ownerUid: order.ownerUid || currentUser?.uid || 'admin',
        status: order.status,
        note: `${courierDisplayName}-এ পার্সেল বুক করা হয়েছে (Consignment/Tracking: ${trackingCode}, স্ট্যাটাস: ${courierStatus})।`,
        actorRole: 'admin',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      if (!isOfflineOrTokenServiceError(err)) {
        // Non-fatal
      }
    }

    return {
      ok: true,
      booked: true,
      consignmentId,
      trackingCode,
      courierStatus,
      trackingUrl,
      messageBn:
        data.messageBn ||
        `${courierDisplayName}-এ পার্সেল সফলভাবে বুক হয়েছে (Tracking: ${trackingCode})।`,
    };
  } catch {
    return {
      ok: false,
      booked: false,
      messageBn: 'সার্ভারের সাথে সংযোগ ব্যর্থ হওয়ায় পার্সেল বুক করা যায়নি।',
    };
  }
}

/**
 * Unified Multi-Courier Tracking Sync (`steadfast`, `pathao`, `redx`).
 */
export async function adminSyncCourierTrackingForOrder(
  order: OrderRecord,
  overrideProvider?: 'steadfast' | 'pathao' | 'redx'
): Promise<{
  ok: boolean;
  courierStatus?: string;
  updatedAt?: string;
  messageBn: string;
}> {
  const provider =
    overrideProvider ||
    (order.courierProvider as 'steadfast' | 'pathao' | 'redx') ||
    'steadfast';

  if (provider === 'steadfast') {
    return adminSyncSteadfastTrackingForOrder(order);
  }

  const consignmentId = (
    order.consignmentId ||
    order.trackingCode ||
    order.trackingNumber ||
    ''
  ).trim();

  if (!consignmentId) {
    return {
      ok: false,
      messageBn: 'এই অর্ডারে কোনো কুরিয়ার Consignment ID বা Tracking Code সংযুক্ত নেই।',
    };
  }

  try {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/integrations/courier/track-parcel', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        provider,
        consignmentId,
        trackingCode: consignmentId,
      }),
    });
    const data = await res.json();
    if (!data?.ok || !data?.courierStatus) {
      return {
        ok: false,
        messageBn:
          data?.messageBn || `${provider.toUpperCase()} API থেকে কুরিয়ার স্ট্যাটাস পাওয়া যায়নি।`,
      };
    }

    const courierStatus = String(data.courierStatus);
    const retrievedAt = String(data.retrievedAt || new Date().toISOString());

    saveLocalOrderRecord({
      ...order,
      courierStatus,
      courierStatusUpdatedAt: retrievedAt,
      updatedAt: new Date().toISOString(),
    });

    try {
      const orderRef = doc(db, 'orders', order.orderId);
      await setDoc(
        orderRef,
        {
          courierStatus,
          courierStatusUpdatedAt: retrievedAt,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Non-fatal
    }

    return {
      ok: true,
      courierStatus,
      updatedAt: retrievedAt,
      messageBn: data.messageBn || `কুরিয়ার বর্তমান স্ট্যাটাস: ${courierStatus}`,
    };
  } catch {
    return {
      ok: false,
      messageBn: 'সার্ভারের মাধ্যমে কুরিয়ার ট্র্যাকিং তথ্য আনা যায়নি।',
    };
  }
}

/**
 * Authoritative running workflow statuses displayed in Active Orders (/active-orders):
 * - Pending ('pending')
 * - Confirmed / Approved ('confirmed', 'approved')
 * - Processing ('processing')
 * - Shipped / In Courier ('shipped', 'in_courier')
 * - Out for Delivery / Delivery in Progress ('out_for_delivery', 'delivery_in_progress')
 */
export const ACTIVE_RUNNING_ORDER_STATUSES: readonly string[] = [
  'pending',
  'approved',
  'confirmed',
  'processing',
  'shipped',
  'in_courier',
  'out_for_delivery',
  'delivery_in_progress',
] as const;

/**
 * Completed or terminated statuses that must immediately disappear from Active Orders
 * while remaining permanently accessible in Order List (/order-history):
 * - Delivered / Delivery Complete ('delivered', 'delivery_complete', 'completed')
 * - Cancelled ('cancelled', 'canceled')
 * - Returned ('returned')
 */
export const TERMINATED_OR_COMPLETED_ORDER_STATUSES: readonly string[] = [
  'delivered',
  'delivery_complete',
  'completed',
  'cancelled',
  'canceled',
  'returned',
] as const;

export const ALL_ORDER_LIST_STATUSES: readonly string[] = [
  ...ACTIVE_RUNNING_ORDER_STATUSES,
  ...TERMINATED_OR_COMPLETED_ORDER_STATUSES,
] as const;

/**
 * Normalizes any current or historical order status value to a canonical OrderLifecycleStatus.
 */
export function normalizeOrderLifecycleStatus(
  rawStatus: unknown
): OrderLifecycleStatus {
  const cleaned = String(rawStatus || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  switch (cleaned) {
    case 'pending':
      return 'pending';
    case 'approved':
      return 'approved';
    case 'confirmed':
    case 'confirmed_/_approved':
    case 'confirmed_approved':
      return 'confirmed';
    case 'processing':
      return 'processing';
    case 'shipped':
    case 'in_courier':
    case 'shipped_/_in_courier':
    case 'courier':
      return 'shipped';
    case 'out_for_delivery':
    case 'delivery_in_progress':
      return 'out_for_delivery';
    case 'delivered':
    case 'delivery_complete':
    case 'completed':
    case 'delivered_/_delivery_complete':
      return 'delivered';
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    case 'returned':
      return 'returned';
    default:
      return 'pending';
  }
}

/**
 * Determines whether an order's delivery workflow is currently running (Active Order).
 * Returns true ONLY for Pending, Confirmed/Approved, Processing, Shipped/In Courier,
 * and Out for Delivery/Delivery in Progress.
 * Returns false immediately for Delivered/Delivery Complete, Cancelled, or Returned.
 */
export function isActiveRunningOrder(
  orderOrStatus: OrderRecord | string | null | undefined
): boolean {
  if (!orderOrStatus) return false;
  const rawStatus =
    typeof orderOrStatus === 'string' ? orderOrStatus : orderOrStatus.status;
  if (!rawStatus) return false;

  const cleaned = String(rawStatus)
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  if (TERMINATED_OR_COMPLETED_ORDER_STATUSES.includes(cleaned)) {
    return false;
  }

  const normalized = normalizeOrderLifecycleStatus(rawStatus);
  return (
    normalized === 'pending' ||
    normalized === 'approved' ||
    normalized === 'confirmed' ||
    normalized === 'processing' ||
    normalized === 'shipped' ||
    normalized === 'out_for_delivery'
  );
}

/**
 * Deduplicates an array of OrderRecord objects by orderId (keeping the latest updated record
 * when duplicate snapshots exist) and normalizes status without mutating or deleting stored records.
 */
export function deduplicateOrdersList(orders: OrderRecord[]): OrderRecord[] {
  if (!Array.isArray(orders) || orders.length === 0) return [];
  const byId = new Map<string, OrderRecord>();

  for (const item of orders) {
    if (!item || !item.orderId) continue;
    const normalizedItem: OrderRecord = {
      ...item,
      status: normalizeOrderLifecycleStatus(item.status),
    };
    const existing = byId.get(normalizedItem.orderId);
    if (!existing) {
      byId.set(normalizedItem.orderId, normalizedItem);
    } else {
      const existingTime = String(existing.updatedAt || existing.createdAt || '');
      const nextTime = String(
        normalizedItem.updatedAt || normalizedItem.createdAt || ''
      );
      if (nextTime >= existingTime) {
        byId.set(normalizedItem.orderId, normalizedItem);
      }
    }
  }

  const list = Array.from(byId.values());
  list.sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  return list;
}

/**
 * Filtered view of currently running orders for Active Orders (/active-orders).
 * Automatically excludes Delivered, Cancelled, and Returned orders.
 */
export function filterActiveRunningOrders(orders: OrderRecord[]): OrderRecord[] {
  return deduplicateOrdersList(orders).filter((order) =>
    isActiveRunningOrder(order)
  );
}

/**
 * Complete historical view of all orders for Order List (/order-history),
 * preserving Pending, Confirmed/Approved, Processing, Shipped/In Courier,
 * Out for Delivery/Delivery in Progress, Delivered/Delivery Complete, Cancelled, and Returned.
 */
export function filterCompleteOrderHistoryList(
  orders: OrderRecord[]
): OrderRecord[] {
  return deduplicateOrdersList(orders);
}

/**
 * Fetches server-mediated public catalog products for a specific dropshipping catalog project
 * via `GET /api/catalog/public/:projectId`.
 * Enforces server-side project ON/OFF availability and per-project product filtering.
 */
export async function fetchPublicCatalogForProject(
  projectId:
    | 'all_products'
    | 'new_products'
    | 'boosting_products'
    | 'search_products'
    | 'top_selling'
    | 'customizable_products'
): Promise<{
  ok: boolean;
  products: ProductItem[];
  errorCode?: string;
  messageBn?: string;
}> {
  try {
    const res = await fetch(`/api/catalog/public/${encodeURIComponent(projectId)}`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        products: [],
        errorCode: 'UNEXPECTED_RESPONSE',
        messageBn: `সার্ভার থেকে অপ্রত্যাশিত রেসপন্স (HTTP ${res.status})।`,
      };
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        products: [],
        errorCode: String(data?.errorCode || `HTTP_${res.status}`),
        messageBn: String(data?.messageBn || 'ক্যাটালগ লোড করা সম্ভব হয়নি।'),
      };
    }
    return {
      ok: true,
      products: Array.isArray(data.products) ? (data.products as ProductItem[]) : [],
    };
  } catch {
    return {
      ok: false,
      products: [],
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে সার্ভার ক্যাটালগ লোড করা যায়নি।',
    };
  }
}

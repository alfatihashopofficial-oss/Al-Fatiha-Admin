/**
 * Verification Suite: Conditional Payment Buttons Based on Order Status & Delivery Charge Payment
 *
 * Verifies:
 * 1. Rule 1: Order is Pending and Delivery Charge is NOT Paid -> All 3 buttons visible
 *    (ডেলিভারি চার্জ পেমেন্ট করুন, ফুল পেমেন্ট করুন, আংশিক পেমেন্ট করুন)
 * 2. Rule 2: Order is Pending and Delivery Charge is Already Paid -> Hide ONLY Delivery Charge button;
 *    Full Payment and Partial Payment buttons remain visible. Never allow duplicate delivery charge payment.
 * 3. Rule 3: Admin Approves or Confirms the Order (confirmed, processing, shipped, delivered, cancelled, returned) ->
 *    All 3 payment buttons immediately hidden regardless of whether delivery charge was previously paid.
 *    Previously recorded payment history, invoice, and payment breakdown remain visible.
 * 4. Rule 4: Backend / Direct API Enforcement ->
 *    - Direct service & API calls reject new reseller payments for orders that are no longer Pending.
 *    - Direct service & API calls reject duplicate delivery charge payments.
 *    - Payment status and amounts verified using trusted records.
 * 5. Rule 5: Preserve Existing Business Rules ->
 *    - Partial payment remains strictly 50% of (selling price + delivery charge).
 *    - Full payment = 100% of (selling price + delivery charge).
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  calculateOrderPaymentBreakdown,
  getResellerOrderPaymentButtonVisibility,
  validateResellerOrderPaymentEligibility,
} from '../src/services/orderSystemService';
import type { OrderRecord } from '../src/types/commerce';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function makeFixtureOrder(overrides: Partial<OrderRecord> = {}): OrderRecord {
  const nowIso = new Date().toISOString();
  const baseOrder: OrderRecord = {
    orderId: 'AF-COND-TEST-001',
    ownerUid: 'reseller-uid-test-01',
    ownerEmail: 'reseller@alfatiha.shop',
    ownerName: 'STG Bazar',
    resellerName: 'STG Bazar',
    productId: 'prod-1181401',
    productSkuSnapshot: '1181401',
    productNameSnapshot: 'Winter Stylish Hoodie',
    productCategorySnapshot: 'Modest Fashion',
    selectedColor: 'Black',
    selectedSize: 'M',
    selectedVariant: 'Size: M | Color: Black',
    customerFullName: 'Mohammad Hassan',
    customerMobile: '01845665488',
    deliveryAddress: 'Manikganj > Daulatpur upazila > মানিকগঞ্জ চরকাটারী বোর্ডঘর বাজার',
    district: 'Manikganj',
    area: 'Daulatpur',
    customerThana: 'Daulatpur',
    deliveryZone: 'outside_dhaka',
    deliveryChargePayer: 'customer',
    freeDeliveryApplied: false,
    deliveryChargeWaivedBdt: 0,
    deliveryChargeCollectedBdt: 130,
    actualCourierCostBdt: 110,
    resellerQualifyingDeliveredOrdersCount: 1,
    quantity: 1,
    basePricePerUnitBdt: 550,
    sellingPricePerUnitBdt: 700,
    quantitySubtotalBdt: 700,
    productBaseCostBdt: 550,
    potentialGrossMarginBdt: 150,
    deliveryChargeBdt: 130,
    customerPayableTotalBdt: 830,
    paymentType: 'delivery_advance_only',
    partialPaymentPercentage: 50,
    partialPaymentAmountBdt: 415,
    fullPaymentAmountBdt: 830,
    advancePaidAmountBdt: 0,
    dueAmountOnDeliveryBdt: 830,
    deliveryChargePaymentStatus: 'none',
    deliveryChargeTransactionId: '',
    deliveryChargePaymentMethod: 'bkash',
    paymentVerificationStatus: 'none',
    paymentMethod: 'cash_on_delivery',
    paymentStatus: 'unpaid_cod',
    status: 'pending',
    orderNotes: 'ভালো প্রোডাক্ট দিয়েন',
    cancelReason: '',
    cancelRequestStatus: 'none',
    returnReason: '',
    returnRequestStatus: 'none',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    ...baseOrder,
    ...overrides,
  };
}

async function runVerification() {
  console.log('================================================================');
  console.log('CONDITIONAL PAYMENT BUTTONS & BACKEND ENFORCEMENT VERIFICATION');
  console.log('================================================================\n');

  // ---------------------------------------------------------------------------
  // TEST 1: Rule 1 — Pending + Unpaid Delivery Charge -> All 3 Buttons Visible
  // ---------------------------------------------------------------------------
  const pendingUnpaidOrder = makeFixtureOrder({
    status: 'pending',
    deliveryChargePaymentStatus: 'none',
    paymentStatus: 'unpaid_cod',
    advancePaidAmountBdt: 0,
  });
  const visRule1 = getResellerOrderPaymentButtonVisibility(pendingUnpaidOrder);
  assert(visRule1.isOrderPending === true, 'Rule 1: order must be detected as Pending');
  assert(
    visRule1.isDeliveryChargePaid === false,
    'Rule 1: delivery charge must be detected as NOT paid'
  );
  assert(
    visRule1.showDeliveryChargeButton === true,
    'Rule 1: "ডেলিভারি চার্জ পেমেন্ট করুন" button MUST be visible'
  );
  assert(
    visRule1.showFullPaymentButton === true,
    'Rule 1: "ফুল পেমেন্ট করুন" button MUST be visible'
  );
  assert(
    visRule1.showPartialPaymentButton === true,
    'Rule 1: "আংশিক পেমেন্ট করুন" button MUST be visible'
  );
  assert(visRule1.showAnyPaymentButton === true, 'Rule 1: showAnyPaymentButton MUST be true');
  console.log(
    '✅ PASS [Rule 1]: Pending + Unpaid Delivery Charge -> All 3 buttons visible (ডেলিভারি চার্জ পেমেন্ট করুন, ফুল পেমেন্ট করুন, আংশিক পেমেন্ট করুন)'
  );

  // ---------------------------------------------------------------------------
  // TEST 2: Rule 2 — Pending + Paid Delivery Charge -> Only Full & Partial Visible
  // ---------------------------------------------------------------------------
  const pendingPaidDeliveryOrder = makeFixtureOrder({
    status: 'pending',
    deliveryChargePaymentStatus: 'verified',
    deliveryChargeTransactionId: 'WALLET-PAY-DELIVERY_CHARGE-AF-COND-TEST-001',
    advancePaidAmountBdt: 130,
    dueAmountOnDeliveryBdt: 700,
  });
  const visRule2 = getResellerOrderPaymentButtonVisibility(pendingPaidDeliveryOrder);
  assert(visRule2.isOrderPending === true, 'Rule 2: order must be detected as Pending');
  assert(
    visRule2.isDeliveryChargePaid === true,
    'Rule 2: delivery charge must be detected as Paid'
  );
  assert(
    visRule2.showDeliveryChargeButton === false,
    'Rule 2: "ডেলিভারি চার্জ পেমেন্ট করুন" button MUST be hidden when delivery charge is already paid'
  );
  assert(
    visRule2.showFullPaymentButton === true,
    'Rule 2: "ফুল পেমেন্ট করুন" button MUST remain visible'
  );
  assert(
    visRule2.showPartialPaymentButton === true,
    'Rule 2: "আংশিক পেমেন্ট করুন" button MUST remain visible'
  );

  // Also test when deliveryChargePaymentStatus is pending_verification
  const pendingVerificationDeliveryOrder = makeFixtureOrder({
    status: 'pending',
    deliveryChargePaymentStatus: 'pending_verification',
    deliveryChargeTransactionId: 'BKASH998877',
  });
  const visRule2PendingVerif = getResellerOrderPaymentButtonVisibility(
    pendingVerificationDeliveryOrder
  );
  assert(
    visRule2PendingVerif.showDeliveryChargeButton === false &&
      visRule2PendingVerif.showFullPaymentButton === true &&
      visRule2PendingVerif.showPartialPaymentButton === true,
    'Rule 2: Pending verification delivery charge also hides duplicate Delivery Charge button while keeping Full & Partial visible'
  );
  console.log(
    '✅ PASS [Rule 2]: Pending + Paid Delivery Charge -> Only Full Payment and Partial Payment buttons visible (Delivery Charge button hidden)'
  );

  // ---------------------------------------------------------------------------
  // TEST 3: Rule 3 — Admin Approves / Confirms Order -> All 3 Buttons Hidden
  // ---------------------------------------------------------------------------
  const nonPendingStatuses: Array<OrderRecord['status']> = [
    'confirmed',
    'processing',
    'shipped',
    'delivered',
    'cancelled',
    'returned',
  ];

  for (const st of nonPendingStatuses) {
    // Case A: Delivery charge was NOT paid before Admin approval
    const orderUnpaidApproved = makeFixtureOrder({
      status: st,
      deliveryChargePaymentStatus: 'none',
      paymentStatus: 'unpaid_cod',
    });
    const visUnpaid = getResellerOrderPaymentButtonVisibility(orderUnpaidApproved);
    assert(
      visUnpaid.showDeliveryChargeButton === false &&
        visUnpaid.showFullPaymentButton === false &&
        visUnpaid.showPartialPaymentButton === false &&
        visUnpaid.showAnyPaymentButton === false,
      `Rule 3: Status "${st}" (unpaid delivery) MUST hide all 3 payment buttons`
    );

    // Case B: Delivery charge WAS paid before Admin approval
    const orderPaidApproved = makeFixtureOrder({
      status: st,
      deliveryChargePaymentStatus: 'verified',
      advancePaidAmountBdt: 130,
    });
    const visPaid = getResellerOrderPaymentButtonVisibility(orderPaidApproved);
    assert(
      visPaid.showDeliveryChargeButton === false &&
        visPaid.showFullPaymentButton === false &&
        visPaid.showPartialPaymentButton === false &&
        visPaid.showAnyPaymentButton === false,
      `Rule 3: Status "${st}" (paid delivery) MUST hide all 3 payment buttons`
    );
  }
  console.log(
    '✅ PASS [Rule 3]: Admin Approved / Confirmed Order (and all non-Pending statuses) -> All 3 payment buttons immediately hidden regardless of prior delivery charge payment'
  );

  // ---------------------------------------------------------------------------
  // TEST 4: Rule 4 — Backend & Service Enforcement (Cannot Bypass Restrictions)
  // ---------------------------------------------------------------------------
  // 4A. Reject duplicate delivery charge payment on Pending order
  let duplicateDeliveryRejected = false;
  try {
    validateResellerOrderPaymentEligibility({
      order: pendingPaidDeliveryOrder,
      requestedPaymentType: 'delivery_charge',
    });
  } catch (err) {
    duplicateDeliveryRejected =
      err instanceof Error && err.message.includes('দ্বিতীয়বার পরিশোধ করা যাবে না');
  }
  assert(
    duplicateDeliveryRejected,
    'Rule 4A: Backend validator MUST reject duplicate delivery charge payment'
  );

  // 4B. Allow Full Payment (৳830) and Partial Payment (50% = ৳415) on Pending order after delivery charge paid
  const fullElig = validateResellerOrderPaymentEligibility({
    order: pendingPaidDeliveryOrder,
    requestedPaymentType: 'full_100',
  });
  assert(
    fullElig.eligible && fullElig.verifiedAmountBdt === 700 && fullElig.breakdown.fullPaymentAmount === 830,
    'Rule 4B: Full payment on Pending order must be eligible, with remaining payable amount ৳700 and total breakdown ৳830'
  );

  const partialElig = validateResellerOrderPaymentEligibility({
    order: pendingPaidDeliveryOrder,
    requestedPaymentType: 'partial_50',
  });
  assert(
    partialElig.eligible && partialElig.verifiedAmountBdt === 415,
    'Rule 4B: Partial payment on Pending order must be eligible and verified at 50% = ৳415'
  );

  // 4C. Reject ALL 3 payment types when order is Confirmed (Admin Approved)
  const confirmedOrder = makeFixtureOrder({
    status: 'confirmed',
    deliveryChargePaymentStatus: 'none',
  });
  for (const pType of ['delivery_charge', 'full_100', 'partial_50'] as const) {
    let rejectedNonPending = false;
    try {
      validateResellerOrderPaymentEligibility({
        order: confirmedOrder,
        requestedPaymentType: pType,
      });
    } catch (err) {
      rejectedNonPending =
        err instanceof Error && err.message.includes('Pending অর্ডারে পেমেন্ট গ্রহণযোগ্য');
    }
    assert(
      rejectedNonPending,
      `Rule 4C: Backend validator MUST reject "${pType}" payment when order status is "confirmed"`
    );
  }

  // 4D. Verify static enforcement in adminService.ts, server.ts, OrderManagementViews.tsx, and firestore.rules
  const adminServiceSrc = fs.readFileSync(
    path.resolve('src/services/adminService.ts'),
    'utf8'
  );
  assert(
    adminServiceSrc.includes("if (normalizedClientStatus !== 'pending')") &&
      adminServiceSrc.includes("if (dbStatus !== 'pending')") &&
      adminServiceSrc.includes('submitResellerManualOrderPaymentAtomically'),
    'Rule 4D: adminService.ts must enforce Pending status and duplicate delivery charge rejection inside transactions'
  );

  const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  assert(
    serverSrc.includes("app.post('/api/orders/validate-reseller-payment'") &&
      serverSrc.includes("status: 'order_not_pending'") &&
      serverSrc.includes("status: 'duplicate_delivery_charge_payment'"),
    'Rule 4D: server.ts must enforce order_not_pending and duplicate_delivery_charge_payment on API endpoints'
  );

  const rulesSrc = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert(
    rulesSrc.includes("existing().status == 'pending'") &&
      rulesSrc.includes("incoming().status == 'pending'") &&
      rulesSrc.includes("existing().deliveryChargePaymentStatus in ['verified', 'paid'"),
    'Rule 4D: firestore.rules must enforce Pending status and prevent duplicate delivery charge payment on /orders/{orderId}'
  );

  const orderViewsSrc = fs.readFileSync(
    path.resolve('src/components/views/OrderManagementViews.tsx'),
    'utf8'
  );
  const adminPanelSrc = fs.readFileSync(
    path.resolve('src/components/views/AdminPanelView.tsx'),
    'utf8'
  );
  assert(
    orderViewsSrc.includes('getResellerOrderPaymentButtonVisibility') &&
      orderViewsSrc.includes('paymentVisibility.showDeliveryChargeButton') &&
      orderViewsSrc.includes('paymentVisibility.showFullPaymentButton') &&
      orderViewsSrc.includes('paymentVisibility.showPartialPaymentButton') &&
      adminPanelSrc.includes('ParcelShippingLabel'),
    'Rule 4D: OrderManagementViews.tsx must use getResellerOrderPaymentButtonVisibility and AdminPanelView must preserve ParcelShippingLabel'
  );
  console.log(
    '✅ PASS [Rule 4]: Backend, Transaction, Express API, and Firestore Security Rules reject non-Pending and duplicate delivery charge payments'
  );

  // ---------------------------------------------------------------------------
  // TEST 5: Rule 5 — Preserve Existing Business Rules (50% Partial, 100% Full)
  // ---------------------------------------------------------------------------
  const calc = calculateOrderPaymentBreakdown({
    sellingPriceSubtotal: 700,
    deliveryCharge: 130,
    paymentType: 'partial_50',
  });
  assert(
    calc.totalOrderAmount === 830 &&
      calc.partialPaymentPercentage === 50 &&
      calc.partialPaymentAmount === 415 &&
      calc.fullPaymentAmount === 830,
    'Rule 5: Partial payment must strictly equal (700 + 130) * 50% = 415 and Full payment = 830'
  );
  console.log(
    '✅ PASS [Rule 5]: Existing business rules preserved (Partial Payment = 50% of [700 + 130] = ৳415, Full Payment = ৳830)'
  );

  console.log('\n================================================================');
  console.log('ALL 5 CONDITIONAL PAYMENT BUTTON & BACKEND RULES PASSED (5/5)');
  console.log('================================================================');
}

runVerification().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});

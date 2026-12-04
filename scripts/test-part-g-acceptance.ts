/**
 * PART G — MANDATORY ACCEPTANCE TESTS
 *
 * Verifies all 11 status × delivery-charge combinations in the Part G Acceptance Matrix
 * plus all 6 behavioral & backend security tests:
 * 1. Paying delivery charge while Pending immediately hides the Delivery Charge button and keeps Full + Partial visible (STATE 1 -> STATE 2).
 * 2. Attempting a second delivery-charge payment is rejected by backend and Firestore rules.
 * 3. Admin approving/confirming the order immediately hides the ENTIRE Payment Section (`showPaymentSection === false`) and shows the closed message (STATE 3).
 * 4. Attempting any payment (Delivery Charge, Full, or Partial) after Admin approval or any non-Pending status is rejected by the backend.
 * 5. Partial payment strictly equals 50% of (selling price + delivery charge): (700 + 130) * 50% = ৳415.
 * 6. Full payment equals remaining verified payable amount: (selling price + delivery charge) - verifiedPaidAmount.
 */

import {
  getResellerOrderPaymentButtonVisibility,
  validateResellerOrderPaymentEligibility,
  calculateOrderPaymentBreakdown,
} from '../src/services/orderSystemService';

interface AcceptanceTestResult {
  id: string;
  title: string;
  status: 'PASS' | 'FAIL';
  details: string;
}

const results: AcceptanceTestResult[] = [];

function recordTest(
  id: string,
  title: string,
  condition: boolean,
  details: string
) {
  results.push({
    id,
    title,
    status: condition ? 'PASS' : 'FAIL',
    details,
  });
  if (!condition) {
    console.error(`❌ [FAIL] ${id}: ${title} — ${details}`);
  } else {
    console.log(`✅ [PASS] ${id}: ${title} — ${details}`);
  }
}

async function runAcceptanceSuite() {
  console.log('================================================================');
  console.log('PART G — MANDATORY CONDITIONAL PAYMENT & BACKEND ACCEPTANCE SUITE');
  console.log('================================================================\n');

  // ---------------------------------------------------------------------------
  // SECTION 1: 12-ROW STATUS × DELIVERY CHARGE VISIBILITY MATRIX
  // ---------------------------------------------------------------------------
  const matrixCases: Array<{
    id: string;
    orderStatus: string;
    deliveryChargePaid: boolean;
    deliveryChargePaymentStatus: string;
    expectedDeliveryBtn: boolean;
    expectedFullBtn: boolean;
    expectedPartialBtn: boolean;
    expectedShowSection: boolean;
    label: string;
  }> = [
    {
      id: 'MATRIX-01',
      orderStatus: 'pending',
      deliveryChargePaid: false,
      deliveryChargePaymentStatus: 'none',
      expectedDeliveryBtn: true,
      expectedFullBtn: true,
      expectedPartialBtn: true,
      expectedShowSection: true,
      label: 'Pending | Delivery Charge Unpaid -> Show Delivery, Show Full, Show Partial',
    },
    {
      id: 'MATRIX-02',
      orderStatus: 'pending',
      deliveryChargePaid: true,
      deliveryChargePaymentStatus: 'verified',
      expectedDeliveryBtn: false,
      expectedFullBtn: true,
      expectedPartialBtn: true,
      expectedShowSection: true,
      label: 'Pending | Delivery Charge Paid -> Hide Delivery, Show Full, Show Partial',
    },
    {
      id: 'MATRIX-03',
      orderStatus: 'approved',
      deliveryChargePaid: false,
      deliveryChargePaymentStatus: 'none',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Approved | Delivery Charge Unpaid -> Hide All 3 & Hide Payment Section',
    },
    {
      id: 'MATRIX-04',
      orderStatus: 'approved',
      deliveryChargePaid: true,
      deliveryChargePaymentStatus: 'verified',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Approved | Delivery Charge Paid -> Hide All 3 & Hide Payment Section',
    },
    {
      id: 'MATRIX-05',
      orderStatus: 'confirmed',
      deliveryChargePaid: false,
      deliveryChargePaymentStatus: 'none',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Confirmed | Delivery Charge Unpaid -> Hide All 3 & Hide Payment Section',
    },
    {
      id: 'MATRIX-06',
      orderStatus: 'confirmed',
      deliveryChargePaid: true,
      deliveryChargePaymentStatus: 'verified',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Confirmed | Delivery Charge Paid -> Hide All 3 & Hide Payment Section',
    },
    {
      id: 'MATRIX-07',
      orderStatus: 'processing',
      deliveryChargePaid: true,
      deliveryChargePaymentStatus: 'verified',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Processing | Any -> Hide All 3 & Hide Payment Section',
    },
    {
      id: 'MATRIX-08',
      orderStatus: 'shipped',
      deliveryChargePaid: true,
      deliveryChargePaymentStatus: 'verified',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Shipped | Any -> Hide All 3 & Hide Payment Section',
    },
    {
      id: 'MATRIX-09',
      orderStatus: 'out_for_delivery',
      deliveryChargePaid: true,
      deliveryChargePaymentStatus: 'verified',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Out for Delivery | Any -> Hide All 3 & Hide Payment Section',
    },
    {
      id: 'MATRIX-10',
      orderStatus: 'delivered',
      deliveryChargePaid: true,
      deliveryChargePaymentStatus: 'verified',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Delivered | Any -> Hide All 3 & Hide Payment Section',
    },
    {
      id: 'MATRIX-11',
      orderStatus: 'returned',
      deliveryChargePaid: true,
      deliveryChargePaymentStatus: 'verified',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Returned | Any -> Hide All 3 & Hide Payment Section',
    },
    {
      id: 'MATRIX-12',
      orderStatus: 'cancelled',
      deliveryChargePaid: false,
      deliveryChargePaymentStatus: 'none',
      expectedDeliveryBtn: false,
      expectedFullBtn: false,
      expectedPartialBtn: false,
      expectedShowSection: false,
      label: 'Cancelled | Any -> Hide All 3 & Hide Payment Section',
    },
  ];

  for (const tc of matrixCases) {
    const vis = getResellerOrderPaymentButtonVisibility({
      status: tc.orderStatus,
      deliveryChargePaymentStatus: tc.deliveryChargePaymentStatus,
      freeDeliveryApplied: false,
      paymentStatus: tc.deliveryChargePaid ? 'verified' : 'unpaid_cod',
      paymentType: tc.deliveryChargePaid ? 'delivery_advance_only' : undefined,
      deliveryChargeBdt: 130,
      quantitySubtotalBdt: 700,
      customerPayableTotalBdt: 830,
      advancePaidAmountBdt: tc.deliveryChargePaid ? 130 : 0,
    });

    const matches =
      vis.showDeliveryChargeButton === tc.expectedDeliveryBtn &&
      vis.showFullPaymentButton === tc.expectedFullBtn &&
      vis.showPartialPaymentButton === tc.expectedPartialBtn &&
      vis.showPaymentSection === tc.expectedShowSection;

    recordTest(
      tc.id,
      tc.label,
      matches,
      `showSection=${vis.showPaymentSection}, delivery=${vis.showDeliveryChargeButton}, full=${vis.showFullPaymentButton}, partial=${vis.showPartialPaymentButton}`
    );
  }

  // Also verify that an unverified 'pending_verification' payment field on a Confirmed/Approved order NEVER keeps the order in Pending or shows buttons
  const nonPendingWithPendingVerification = getResellerOrderPaymentButtonVisibility({
    status: 'confirmed',
    deliveryChargePaymentStatus: 'pending_verification',
    paymentStatus: 'pending_verification',
    deliveryChargeBdt: 130,
    quantitySubtotalBdt: 700,
    customerPayableTotalBdt: 830,
  });
  recordTest(
    'MATRIX-STRICT-STATUS',
    'Non-Pending order with paymentStatus="pending_verification" hides entire payment section',
    nonPendingWithPendingVerification.showPaymentSection === false &&
      nonPendingWithPendingVerification.showDeliveryChargeButton === false &&
      nonPendingWithPendingVerification.showFullPaymentButton === false &&
      nonPendingWithPendingVerification.showPartialPaymentButton === false,
    `status=confirmed + paymentStatus=pending_verification -> showPaymentSection=${nonPendingWithPendingVerification.showPaymentSection}`
  );

  // ---------------------------------------------------------------------------
  // SECTION 2: 6 BEHAVIORAL & BACKEND ENFORCEMENT ACCEPTANCE TESTS
  // ---------------------------------------------------------------------------

  // Behavior 1: Paying delivery charge while Pending immediately hides the Delivery Charge button and keeps Full + Partial visible.
  const orderBeforeDeliveryPay = {
    orderId: 'ORD-TEST-PART-G-001',
    status: 'pending',
    deliveryChargePaymentStatus: 'none',
    paymentStatus: 'unpaid_cod',
    deliveryChargeBdt: 130,
    quantitySubtotalBdt: 700,
    customerPayableTotalBdt: 830,
    advancePaidAmountBdt: 0,
  };
  const visState1 = getResellerOrderPaymentButtonVisibility(orderBeforeDeliveryPay);

  const orderAfterDeliveryPay = {
    ...orderBeforeDeliveryPay,
    deliveryChargePaymentStatus: 'verified',
    paymentStatus: 'verified',
    paymentType: 'delivery_advance_only',
    advancePaidAmountBdt: 130,
  };
  const visState2 = getResellerOrderPaymentButtonVisibility(orderAfterDeliveryPay);

  recordTest(
    'BEHAVIOR-01',
    'Paying delivery charge while Pending immediately transitions STATE 1 -> STATE 2 (hides Delivery Charge button, keeps Full + Partial visible)',
    visState1.showDeliveryChargeButton === true &&
      visState1.showFullPaymentButton === true &&
      visState1.showPartialPaymentButton === true &&
      visState2.showDeliveryChargeButton === false &&
      visState2.showFullPaymentButton === true &&
      visState2.showPartialPaymentButton === true &&
      visState2.showPaymentSection === true,
    `Before: [D=${visState1.showDeliveryChargeButton}, F=${visState1.showFullPaymentButton}, P=${visState1.showPartialPaymentButton}] -> After: [D=${visState2.showDeliveryChargeButton}, F=${visState2.showFullPaymentButton}, P=${visState2.showPartialPaymentButton}]`
  );

  // Behavior 2: Attempting a second delivery-charge payment is rejected.
  let duplicateDeliveryRejected = false;
  let duplicateDeliveryMsg = '';
  try {
    validateResellerOrderPaymentEligibility({
      order: orderAfterDeliveryPay,
      requestedPaymentType: 'delivery_charge',
    });
  } catch (err) {
    duplicateDeliveryRejected = true;
    duplicateDeliveryMsg = err instanceof Error ? err.message : String(err);
  }

  let duplicateDeliveryAdvanceRejected = false;
  try {
    validateResellerOrderPaymentEligibility({
      order: orderAfterDeliveryPay,
      requestedPaymentType: 'delivery_advance_only',
    });
  } catch {
    duplicateDeliveryAdvanceRejected = true;
  }

  recordTest(
    'BEHAVIOR-02',
    'Attempting a second delivery-charge payment on an order with verified delivery charge is rejected',
    duplicateDeliveryRejected && duplicateDeliveryAdvanceRejected,
    `Rejected with error: "${duplicateDeliveryMsg}"`
  );

  // Behavior 3: Admin approving/confirming the order immediately hides all three buttons and the entire payment section.
  const orderAfterAdminApproval = {
    ...orderAfterDeliveryPay,
    status: 'approved',
  };
  const orderAfterAdminConfirmation = {
    ...orderAfterDeliveryPay,
    status: 'confirmed',
  };
  const visApproved = getResellerOrderPaymentButtonVisibility(orderAfterAdminApproval);
  const visConfirmed = getResellerOrderPaymentButtonVisibility(orderAfterAdminConfirmation);
  recordTest(
    'BEHAVIOR-03',
    'Admin approving or confirming the order immediately hides all three buttons and the entire payment section',
    visApproved.showPaymentSection === false &&
      visApproved.showDeliveryChargeButton === false &&
      visApproved.showFullPaymentButton === false &&
      visApproved.showPartialPaymentButton === false &&
      visConfirmed.showPaymentSection === false &&
      visConfirmed.showDeliveryChargeButton === false &&
      visConfirmed.showFullPaymentButton === false &&
      visConfirmed.showPartialPaymentButton === false,
    `Approved: showSection=${visApproved.showPaymentSection}; Confirmed: showSection=${visConfirmed.showPaymentSection}`
  );

  // Behavior 4: Attempting any payment after Admin approval/confirmation or any non-Pending status is rejected by the backend.
  const nonPendingStatuses = [
    'approved',
    'confirmed',
    'processing',
    'shipped',
    'out_for_delivery',
    'delivered',
    'returned',
    'cancelled',
  ];
  const paymentTypesToTest: Array<
    'delivery_charge' | 'delivery_advance_only' | 'full_100' | 'partial_50'
  > = ['delivery_charge', 'delivery_advance_only', 'full_100', 'partial_50'];

  let allNonPendingRejected = true;
  for (const st of nonPendingStatuses) {
    for (const pt of paymentTypesToTest) {
      let rejected = false;
      try {
        validateResellerOrderPaymentEligibility({
          order: {
            ...orderBeforeDeliveryPay,
            status: st,
          },
          requestedPaymentType: pt,
        });
      } catch {
        rejected = true;
      }
      if (!rejected) {
        allNonPendingRejected = false;
      }
    }
  }
  recordTest(
    'BEHAVIOR-04',
    'Attempting any payment (Delivery Charge, Full, or Partial) on any non-Pending status is rejected by backend validator',
    allNonPendingRejected,
    `Tested ${nonPendingStatuses.length} non-Pending statuses × ${paymentTypesToTest.length} payment types = ${nonPendingStatuses.length * paymentTypesToTest.length} combinations rejected`
  );

  // Behavior 5: Partial payment equals 50% of (selling price + delivery charge): (700 + 130) * 50% = 415.
  const breakdownPartial = calculateOrderPaymentBreakdown({
    sellingPriceSubtotal: 700,
    deliveryCharge: 130,
    paymentType: 'partial_50',
  });

  const partialElig = validateResellerOrderPaymentEligibility({
    order: orderBeforeDeliveryPay,
    requestedPaymentType: 'partial_50',
  });

  recordTest(
    'BEHAVIOR-05',
    'Partial payment strictly equals 50% of (selling price + delivery charge): (700 + 130) × 50% = ৳415',
    breakdownPartial.partialPaymentAmount === 415 &&
      visState1.partialPaymentAmountBdt === 415 &&
      partialElig.verifiedAmountBdt === 415,
    `breakdown=${breakdownPartial.partialPaymentAmount}, visibility=${visState1.partialPaymentAmountBdt}, backendValidator=${partialElig.verifiedAmountBdt}`
  );

  // Behavior 6: Full payment equals remaining verified payable amount ((700 + 130) = 830 when unpaid; 830 - 130 = 700 after delivery charge paid).
  const fullEligUnpaid = validateResellerOrderPaymentEligibility({
    order: orderBeforeDeliveryPay,
    requestedPaymentType: 'full_100',
  });
  const fullEligAfterDeliveryPaid = validateResellerOrderPaymentEligibility({
    order: orderAfterDeliveryPay,
    requestedPaymentType: 'full_100',
  });

  recordTest(
    'BEHAVIOR-06',
    'Full payment equals verified remaining payable amount (৳830 when unpaid; ৳700 after ৳130 delivery charge is verified)',
    fullEligUnpaid.verifiedAmountBdt === 830 &&
      visState1.remainingFullPaymentAmountBdt === 830 &&
      fullEligAfterDeliveryPaid.verifiedAmountBdt === 700 &&
      visState2.remainingFullPaymentAmountBdt === 700,
    `Unpaid full=${fullEligUnpaid.verifiedAmountBdt} (expected 830), After ৳130 delivery paid full=${fullEligAfterDeliveryPaid.verifiedAmountBdt} (expected 700)`
  );

  console.log('\n================================================================');
  const passedCount = results.filter((r) => r.status === 'PASS').length;
  console.log(`SUMMARY: ${passedCount}/${results.length} ACCEPTANCE TESTS PASSED`);
  console.log('================================================================');

  if (passedCount !== results.length) {
    process.exit(1);
  }
}

runAcceptanceSuite().catch((err) => {
  console.error('Fatal error in acceptance suite:', err);
  process.exit(1);
});

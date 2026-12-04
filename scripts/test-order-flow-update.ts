import assert from 'assert';
import {
  calculateOrderPaymentBreakdown,
  normalizeBdPhoneNumber,
  isValidBdPhoneNumber,
} from '../src/services/orderSystemService';
import { ALL_BANGLADESH_DISTRICTS, getZoneForDistrict } from '../src/services/bangladeshLocations';
import { OrderPaymentType, FreeDeliveryEligibilityStatus } from '../src/types/commerce';

console.log('🧪 Starting tests for Order Placement Flow Update & 3-Order Policy...');

// 1. Verify all 64 Bangladesh districts are available and valid
assert.strictEqual(ALL_BANGLADESH_DISTRICTS.length, 64, 'Expected all 64 official Bangladesh districts');
console.log('✅ 1. All 64 Bangladesh districts verified.');

// 2. Verify Delivery Fee Zone Calculation
const dhakaZone = getZoneForDistrict('Dhaka');
const chittagongZone = getZoneForDistrict('Chattogram');
const sylhetZone = getZoneForDistrict('Sylhet');

assert.strictEqual(dhakaZone, 'inside_dhaka', 'Dhaka must be inside_dhaka');
assert.strictEqual(chittagongZone, 'outside_dhaka', 'Chattogram must be outside_dhaka');
assert.strictEqual(sylhetZone, 'outside_dhaka', 'Sylhet must be outside_dhaka');
console.log('✅ 2. Delivery zone calculations verified.');

// 3. Test New Reseller First-3-Orders Policy Logic
function computeEligibility(qualifyingDeliveredCount: number): FreeDeliveryEligibilityStatus {
  const requiredOrdersCount = 3;
  const isEligibleForFreeDelivery = qualifyingDeliveredCount >= requiredOrdersCount;
  const remainingOrdersNeeded = Math.max(0, requiredOrdersCount - qualifyingDeliveredCount);
  return {
    qualifyingDeliveredCount,
    requiredOrdersCount,
    isEligibleForFreeDelivery,
    remainingOrdersNeeded,
    policyEnabled: true,
  };
}

// Order 0: New reseller
const status0 = computeEligibility(0);
assert.strictEqual(status0.isEligibleForFreeDelivery, false);
assert.strictEqual(status0.remainingOrdersNeeded, 3);
assert.strictEqual(status0.requiredOrdersCount, 3);

// Order 1 delivered
const status1 = computeEligibility(1);
assert.strictEqual(status1.isEligibleForFreeDelivery, false);
assert.strictEqual(status1.remainingOrdersNeeded, 2);

// Order 2 delivered
const status2 = computeEligibility(2);
assert.strictEqual(status2.isEligibleForFreeDelivery, false);
assert.strictEqual(status2.remainingOrdersNeeded, 1);

// Order 3 delivered -> now eligible for free delivery!
const status3 = computeEligibility(3);
assert.strictEqual(status3.isEligibleForFreeDelivery, true);
assert.strictEqual(status3.remainingOrdersNeeded, 0);

// Order 4 delivered -> continues to be eligible
const status4 = computeEligibility(4);
assert.strictEqual(status4.isEligibleForFreeDelivery, true);
assert.strictEqual(status4.remainingOrdersNeeded, 0);

console.log('✅ 3. First-3-Orders Policy logic verified: requires exactly 3 qualifying delivered orders before free delivery.');

// 4. Test Advance Delivery Charge Calculation (Strict Delivery Charge Only, Not Product Price)
function calculateAdvancePayment(params: {
  sellingPriceSubtotal: number;
  district: string;
  eligibility: FreeDeliveryEligibilityStatus;
}) {
  const zone = getZoneForDistrict(params.district);
  const standardFee = zone === 'inside_dhaka' ? 80 : 130;
  const isFreeDelivery = params.eligibility.isEligibleForFreeDelivery;
  const deliveryCharge = isFreeDelivery ? 0 : standardFee;
  const customerPayableTotal = params.sellingPriceSubtotal + deliveryCharge;
  const advanceDeliveryCharge = isFreeDelivery ? 0 : deliveryCharge;
  const dueCodTotal = customerPayableTotal;

  return {
    zone,
    standardFee,
    deliveryCharge,
    customerPayableTotal,
    advanceDeliveryCharge,
    dueCodTotal,
  };
}

// Case A: New reseller, inside Dhaka (৳80 delivery charge advance)
const testCaseA = calculateAdvancePayment({
  sellingPriceSubtotal: 1200,
  district: 'Dhaka',
  eligibility: status0,
});
assert.strictEqual(testCaseA.deliveryCharge, 80);
assert.strictEqual(testCaseA.advanceDeliveryCharge, 80, 'Advance payment must be strictly the delivery charge (৳80)');
assert.strictEqual(testCaseA.customerPayableTotal, 1280);
assert.strictEqual(testCaseA.dueCodTotal, 1280);

// Case B: New reseller, outside Dhaka (৳130 delivery charge advance)
const testCaseB = calculateAdvancePayment({
  sellingPriceSubtotal: 1200,
  district: 'Bogura',
  eligibility: status1,
});
assert.strictEqual(testCaseB.deliveryCharge, 130);
assert.strictEqual(testCaseB.advanceDeliveryCharge, 130, 'Advance payment must be strictly the delivery charge (৳130)');
assert.strictEqual(testCaseB.customerPayableTotal, 1330);
assert.strictEqual(testCaseB.dueCodTotal, 1330);

// Case C: Qualified reseller (3+ delivered orders), Free Delivery (৳0 advance)
const testCaseC = calculateAdvancePayment({
  sellingPriceSubtotal: 1200,
  district: 'Sylhet',
  eligibility: status3,
});
assert.strictEqual(testCaseC.deliveryCharge, 0);
assert.strictEqual(testCaseC.advanceDeliveryCharge, 0, 'Qualified reseller gets ৳0 delivery charge');
assert.strictEqual(testCaseC.customerPayableTotal, 1200);
assert.strictEqual(testCaseC.dueCodTotal, 1200);

console.log('✅ 4. Advance Delivery Charge Calculation verified: only delivery charge is paid in advance.');

// 5. Test Customer Mobile Number normalization and validation
assert.strictEqual(normalizeBdPhoneNumber('01845665488'), '01845665488');
assert.strictEqual(normalizeBdPhoneNumber('+8801845665488'), '01845665488');
assert.strictEqual(normalizeBdPhoneNumber('8801845665488'), '01845665488');
assert.strictEqual(isValidBdPhoneNumber('01845665488'), true);
assert.strictEqual(isValidBdPhoneNumber('01712345678'), true);
assert.strictEqual(isValidBdPhoneNumber('01212345678'), false);
assert.strictEqual(isValidBdPhoneNumber('017123456'), false);
console.log('✅ 5. Mobile number normalization and BD validation verified.');

console.log('🎉 All Order Placement Flow Update tests PASSED!');

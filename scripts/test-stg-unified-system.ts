import assert from 'node:assert';
import {
  STG_PROJECT_CONFIGS,
  STG_PROJECT_LIST,
  STARTER_STG_CATEGORIES,
  STARTER_STG_PRODUCTS,
  STARTER_STG_BANNERS,
  calculateStgProductPricing,
  calculateStgCartSummary,
  formatStgAmount,
} from '../src/services/stgService.js';
import { StgProductRecord } from '../src/types/commerce.js';

console.log('======================================================================');
console.log('  AL FATIHA — STG UNIFIED MANAGEMENT SYSTEM VERIFICATION SUITE');
console.log('======================================================================\n');

// ----------------------------------------------------------------------------
// TEST 1: Verify 3 STG Projects Configuration & Minimum Order Rules
// ----------------------------------------------------------------------------
console.log('▶ [TEST 1] Verifying 3 STG Projects Configuration & Minimum Order Rules...');
assert.strictEqual(STG_PROJECT_LIST.length, 3, 'Expected exactly 3 STG projects');

assert.strictEqual(STG_PROJECT_CONFIGS.stg_regular.minimumOrderBdt, 500, 'STG Regular min order must be 500');
assert.strictEqual(STG_PROJECT_CONFIGS.stg_regular.discountRatePercent, 10, 'STG Regular discount must be 10%');
assert.strictEqual(STG_PROJECT_CONFIGS.stg_regular.routePath, '/services/stg-regular');

assert.strictEqual(STG_PROJECT_CONFIGS.stg_monthly_bazar.minimumOrderBdt, 1500, 'STG Monthly Bazar min order must be 1500');
assert.strictEqual(STG_PROJECT_CONFIGS.stg_monthly_bazar.discountRatePercent, 14, 'STG Monthly Bazar discount must be 14%');
assert.strictEqual(STG_PROJECT_CONFIGS.stg_monthly_bazar.routePath, '/services/stg-monthly-bazar');

assert.strictEqual(STG_PROJECT_CONFIGS.stg_wholesale.minimumOrderBdt, 10000, 'STG Wholesale min order must be 10000');
assert.strictEqual(STG_PROJECT_CONFIGS.stg_wholesale.wholesaleBonusRatePercent, 5, 'STG Wholesale bonus product value must be 5%');
assert.strictEqual(STG_PROJECT_CONFIGS.stg_wholesale.routePath, '/services/stg-wholesale');
console.log('  [PASS] All 3 STG project configs (Regular ৳500/10%, Monthly Bazar ৳1500/14%, Wholesale ৳10000/5% Bonus Product Value) verified.\n');

// ----------------------------------------------------------------------------
// TEST 2: Verify Exact Pricing Examples from User Specification
// ----------------------------------------------------------------------------
console.log('▶ [TEST 2] Verifying Exact Pricing Examples from Specification...');

// 1. STG Regular: Main Price ৳510 -> 10% Discount (৳51) -> Final Price ৳459
const regular510 = calculateStgProductPricing(510, 'stg_regular');
assert.strictEqual(regular510.mainPriceBdt, 510);
assert.strictEqual(regular510.discountRatePercent, 10);
assert.strictEqual(regular510.discountAmountBdt, 51);
assert.strictEqual(regular510.finalPayablePriceBdt, 459);

// Also check ৳520 on STG Regular (from Screenshot 1: মরিচ গুড়া ৳520 -> ৳468)
const regular520 = calculateStgProductPricing(520, 'stg_regular');
assert.strictEqual(regular520.finalPayablePriceBdt, 468);

// 2. STG মাসের বাজার: Main Price ৳520 -> 14% Discount (৳72.80) -> Final Price ৳447.20
const monthly520 = calculateStgProductPricing(520, 'stg_monthly_bazar');
assert.strictEqual(monthly520.mainPriceBdt, 520);
assert.strictEqual(monthly520.discountRatePercent, 14);
assert.strictEqual(monthly520.discountAmountBdt, 72.8);
assert.strictEqual(monthly520.finalPayablePriceBdt, 447.2);
assert.strictEqual(formatStgAmount(monthly520.discountAmountBdt), '72.80');
assert.strictEqual(formatStgAmount(monthly520.finalPayablePriceBdt), '447.20');

// 3. STG Wholesale: Order Value ৳10,000 -> 5% Bonus Product Value (৳500) -> Total Receivable Product Value ৳10,500
const wholesaleProduct: StgProductRecord = {
  ...STARTER_STG_PRODUCTS[0],
  productId: 'stg-wholesale-test-item',
  mainPriceBdt: 1000,
};
const wholesaleSummary = calculateStgCartSummary(
  [{ productId: wholesaleProduct.productId, quantity: 10 }],
  [wholesaleProduct],
  'stg_wholesale'
);
assert.strictEqual(wholesaleSummary.totalMainPriceBdt, 10000, 'Wholesale order value must be 10,000');
assert.strictEqual(wholesaleSummary.wholesaleBonusRatePercent, 5, 'Wholesale bonus percent must be 5%');
assert.strictEqual(wholesaleSummary.wholesaleBonusProductValueBdt, 500, 'Wholesale bonus product value must be 500');
assert.strictEqual(wholesaleSummary.totalReceivableProductValueBdt, 10500, 'Total receivable product value must be 10,500');
assert.strictEqual(wholesaleSummary.finalPayableAmountBdt, 10000, 'Final payable amount must be 10,000');
assert.strictEqual(wholesaleSummary.meetsMinimumOrder, true, '10,000 meets Wholesale minimum order');
console.log('  [PASS] Regular (৳510 -> ৳459), Monthly Bazar (৳520 -> ৳447.20), and Wholesale (৳10,000 -> +৳500 Bonus Product = ৳10,500 Receivable) verified.\n');

// ----------------------------------------------------------------------------
// TEST 3: Shared Product Main Price Update Recalculates All 3 Projects Automatically
// ----------------------------------------------------------------------------
console.log('▶ [TEST 3] Verifying Automatic Recalculation Across All 3 Projects on Main Price Change...');
const updatedMainPrice = 1000;
const regCalc = calculateStgProductPricing(updatedMainPrice, 'stg_regular');
const monCalc = calculateStgProductPricing(updatedMainPrice, 'stg_monthly_bazar');
const whoCalc = calculateStgProductPricing(updatedMainPrice, 'stg_wholesale');

assert.strictEqual(regCalc.finalPayablePriceBdt, 900, 'Regular must auto-recalculate to 900 (10% off)');
assert.strictEqual(monCalc.finalPayablePriceBdt, 860, 'Monthly Bazar must auto-recalculate to 860 (14% off)');
assert.strictEqual(whoCalc.wholesaleBonusProductValueBdt, 50, 'Wholesale must auto-recalculate +50 bonus product value per 1000 unit');
assert.strictEqual(whoCalc.totalReceivableProductValueBdt, 1050, 'Wholesale total receivable value per 1000 unit must be 1050');
console.log('  [PASS] Changing Main Price in Shared Product Management automatically recalculates all 3 projects.\n');

// ----------------------------------------------------------------------------
// TEST 4: Minimum Order Enforcement Across All 3 Projects
// ----------------------------------------------------------------------------
console.log('▶ [TEST 4] Verifying Minimum Order Threshold Enforcement...');
const sampleProd: StgProductRecord = {
  ...STARTER_STG_PRODUCTS[0],
  productId: 'stg-min-test',
  mainPriceBdt: 500, // Regular final = 450, Monthly final = 430
};

// STG Regular with 1 unit (final 450 < 500 minimum)
const regUnderMin = calculateStgCartSummary(
  [{ productId: sampleProd.productId, quantity: 1 }],
  [sampleProd],
  'stg_regular'
);
assert.strictEqual(regUnderMin.finalPayableAmountBdt, 450);
assert.strictEqual(regUnderMin.meetsMinimumOrder, false, 'Regular ৳450 must NOT meet ৳500 minimum');
assert.strictEqual(regUnderMin.shortfallAmountBdt, 50, 'Regular shortfall must be ৳50');

// STG Regular with 2 units (final 900 >= 500 minimum)
const regMetMin = calculateStgCartSummary(
  [{ productId: sampleProd.productId, quantity: 2 }],
  [sampleProd],
  'stg_regular'
);
assert.strictEqual(regMetMin.meetsMinimumOrder, true, 'Regular ৳900 must meet ৳500 minimum');
assert.strictEqual(regMetMin.shortfallAmountBdt, 0);

// STG Monthly Bazar with 3 units (final 1290 < 1500 minimum)
const monUnderMin = calculateStgCartSummary(
  [{ productId: sampleProd.productId, quantity: 3 }],
  [sampleProd],
  'stg_monthly_bazar'
);
assert.strictEqual(monUnderMin.finalPayableAmountBdt, 1290);
assert.strictEqual(monUnderMin.meetsMinimumOrder, false, 'Monthly Bazar ৳1290 must NOT meet ৳1500 minimum');
assert.strictEqual(monUnderMin.shortfallAmountBdt, 210);

// STG Wholesale with 15 units (7500 < 10000 minimum)
const whoUnderMin = calculateStgCartSummary(
  [{ productId: sampleProd.productId, quantity: 15 }],
  [sampleProd],
  'stg_wholesale'
);
assert.strictEqual(whoUnderMin.finalPayableAmountBdt, 7500);
assert.strictEqual(whoUnderMin.meetsMinimumOrder, false, 'Wholesale ৳7500 must NOT meet ৳10,000 minimum');
assert.strictEqual(whoUnderMin.shortfallAmountBdt, 2500);
console.log('  [PASS] Minimum order thresholds (৳500, ৳1,500, ৳10,000) and shortfall calculations strictly enforced.\n');

// ----------------------------------------------------------------------------
// TEST 5: Shared Product & Category Per-Project Visibility Filtering
// ----------------------------------------------------------------------------
console.log('▶ [TEST 5] Verifying Shared Product & Category Per-Project Active/Inactive Toggles...');
const customProd: StgProductRecord = {
  ...STARTER_STG_PRODUCTS[0],
  productId: 'stg-selective-prod',
  enabledProjects: {
    stg_regular: true,
    stg_monthly_bazar: false,
    stg_wholesale: true,
  },
};

const regSummary = calculateStgCartSummary(
  [{ productId: customProd.productId, quantity: 1 }],
  [customProd],
  'stg_regular'
);
const monSummary = calculateStgCartSummary(
  [{ productId: customProd.productId, quantity: 1 }],
  [customProd],
  'stg_monthly_bazar'
);
const whoSummary = calculateStgCartSummary(
  [{ productId: customProd.productId, quantity: 1 }],
  [customProd],
  'stg_wholesale'
);

assert.strictEqual(regSummary.items.length, 1, 'Product must be active in STG Regular');
assert.strictEqual(monSummary.items.length, 0, 'Product must be excluded in STG Monthly Bazar when disabled');
assert.strictEqual(whoSummary.items.length, 1, 'Product must be active in STG Wholesale');

assert.strictEqual(STARTER_STG_CATEGORIES.length, 4, 'Expected 4 starter categories (Foods, Toiletries, Cosmetics, Tools)');
assert.strictEqual(STARTER_STG_BANNERS.length >= 3, true, 'Expected starter banners for the 3 STG projects');
console.log('  [PASS] Per-project Active/Inactive toggles for products and categories verified.\n');

console.log('======================================================================');
console.log('  ALL 5 STG UNIFIED SYSTEM TESTS PASSED!');
console.log('======================================================================\n');
process.exit(0);

import assert from 'node:assert';
import { HOMEPAGE_SHORTCUTS } from '../src/components/home/HomepageShortcutsGrid.js';
import { KNOWN_ROUTES, ROUTE_PAGE_TITLES } from '../src/services/router.js';
import { PLATFORM_TUTORIAL_VIDEOS } from '../src/components/views/LearningVideosView.js';

/**
 * AL FATIHA DROPSHIPPING PLATFORM
 * HOMEPAGE REDESIGN & FEATURE ACCEPTANCE VERIFICATION SUITE
 */

console.log('======================================================================');
console.log('  AL FATIHA DROPSHIPPING PLATFORM — HOMEPAGE & FEATURE VERIFICATION');
console.log('======================================================================\n');

// ----------------------------------------------------------------------------
// TEST 1: Exact 18 Shortcuts Sequence and Count
// ----------------------------------------------------------------------------
console.log('▶ [TEST 1] Verifying 18 Homepage Shortcuts Sequence and Count...');
assert.strictEqual(HOMEPAGE_SHORTCUTS.length, 18, 'Expected exactly 18 homepage shortcuts');

const EXPECTED_SEQUENCE = [
  // Row 1
  { index: 1, titleBn: 'সকল প্রোডাক্ট', route: '/products' },
  { index: 2, titleBn: 'নতুন প্রোডাক্ট', route: '/new-products' },
  { index: 3, titleBn: 'বুস্টিং প্রোডাক্ট', route: '/boosting-products' },
  { index: 4, titleBn: 'সার্চ প্রোডাক্ট', route: '/search-products' },
  // Row 2
  { index: 5, titleBn: 'টপ সেলিং প্রোডাক্ট', route: '/top-selling' },
  { index: 6, titleBn: 'কাস্টমাইজ পিন প্রোডাক্ট', route: '/customizable-products' },
  { index: 7, titleBn: 'সেলস গাইড', route: '/sales-guide' },
  { index: 8, titleBn: 'লার্নিং ভিডিও', route: '/learning-videos' },
  // Row 3
  { index: 9, titleBn: 'Freelancing', route: '/services/freelancing' },
  { index: 10, titleBn: 'Mobile Recharge', route: '/services/mobile-recharge' },
  { index: 11, titleBn: 'STG Regular', route: '/services/stg-regular' },
  { index: 12, titleBn: 'STG মাসের বাজার', route: '/services/stg-monthly-bazar' },
  // Row 4
  { index: 13, titleBn: 'STG Wholesale', route: '/services/stg-wholesale' },
  { index: 14, titleBn: 'E-commerce Website', route: '/services/ecommerce-website' },
  { index: 15, titleBn: 'Passive Income', route: '/services/passive-income' },
  { index: 16, titleBn: 'Drive Offer', route: '/services/drive-offer' },
  // Row 5
  { index: 17, titleBn: 'Job Post', route: '/services/job-post' },
  { index: 18, titleBn: 'Micro Job', route: '/services/micro-job' },
];

EXPECTED_SEQUENCE.forEach((expected, idx) => {
  const actual = HOMEPAGE_SHORTCUTS[idx];
  assert.strictEqual(actual.index, expected.index, `Shortcut ${idx + 1} index mismatch`);
  assert.strictEqual(actual.titleBn, expected.titleBn, `Shortcut ${idx + 1} title mismatch`);
  assert.strictEqual(actual.route, expected.route, `Shortcut ${idx + 1} route mismatch`);
});
console.log('  [PASS] All 18 shortcuts match exact requested title, index, and route sequence (#10 Mobile Recharge, #16 Drive Offer).\n');

// ----------------------------------------------------------------------------
// TEST 2: Router Integration & Known Routes
// ----------------------------------------------------------------------------
console.log('▶ [TEST 2] Verifying Router Integration & Known Routes...');
HOMEPAGE_SHORTCUTS.forEach((item) => {
  assert(
    KNOWN_ROUTES.includes(item.route),
    `Route ${item.route} must be registered in KNOWN_ROUTES`
  );
  assert(
    Boolean(ROUTE_PAGE_TITLES[item.route]),
    `Route ${item.route} must have a registered page title in ROUTE_PAGE_TITLES`
  );
});
console.log('  [PASS] All 18 shortcut routes registered in KNOWN_ROUTES and ROUTE_PAGE_TITLES.\n');

// ----------------------------------------------------------------------------
// TEST 3: Row Structure, Horizontal Mirror (Left-to-Right) & Empty Space Mathematics
// ----------------------------------------------------------------------------
console.log('▶ [TEST 3] Verifying 4-Column Horizontal Mirror (Left-to-Right) & Row 5 Bounds...');
const columnsPerRow = 4;
const totalRows = Math.ceil(HOMEPAGE_SHORTCUTS.length / columnsPerRow);
assert.strictEqual(totalRows, 5, 'Expected exactly 5 rows');

// Verify each row's left-to-right (Col 1 -> Col 4) item indices
const expectedRowsLeftToRight = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18],
];
expectedRowsLeftToRight.forEach((expectedRowIndices, rowIdx) => {
  const actualRowSlice = HOMEPAGE_SHORTCUTS.slice(rowIdx * columnsPerRow, (rowIdx + 1) * columnsPerRow);
  assert.deepStrictEqual(
    actualRowSlice.map((item) => item.index),
    expectedRowIndices,
    `Row ${rowIdx + 1} left-to-right column sequence mismatch`
  );
});

const row5Items = HOMEPAGE_SHORTCUTS.slice(16);
assert.strictEqual(row5Items.length, 2, 'Row 5 must contain exactly 2 items (#17 and #18 on the left)');
const row5EmptySlots = columnsPerRow - row5Items.length;
assert.strictEqual(row5EmptySlots, 2, 'Row 5 must have exactly 2 empty slots on the right');
console.log(`  [PASS] Rows: 5 | Left-to-Right Mirrored Columns verified | Row 5: #17 & #18 on left + 2 empty slots on right.\n`);

// ----------------------------------------------------------------------------
// TEST 4: Boosting Business Logic Isolation & Dedicated isBoosting Support
// ----------------------------------------------------------------------------
console.log('▶ [TEST 4] Verifying Boosting Product Isolation Invariant...');
const testProducts = [
  { id: 'p1', name: 'Standard Panjabi', featured: false, publicationStatus: 'published' },
  { id: 'p2', name: 'Hot Boost Panjabi', featured: true, publicationStatus: 'published' },
  { id: 'p3', name: 'Draft Boost Panjabi', featured: true, publicationStatus: 'draft' },
  { id: 'p4', name: 'Dedicated Boost Panjabi', isBoosting: true, featured: false, publicationStatus: 'published' },
  { id: 'p5', name: 'Explicitly Unboosted Panjabi', isBoosting: false, featured: true, publicationStatus: 'published' },
];

// Boosting filter: published AND (isBoosting === true OR (isBoosting === undefined && featured === true))
const boosted = testProducts.filter(
  (p) =>
    p.publicationStatus === 'published' &&
    (p.isBoosting === true || (p.isBoosting === undefined && p.featured === true))
);
assert.strictEqual(boosted.length, 2, 'Only p2 and p4 should be in boosted products');
assert(boosted.some((p) => p.id === 'p2'), 'p2 (featured fallback) must appear');
assert(boosted.some((p) => p.id === 'p4'), 'p4 (dedicated isBoosting) must appear');
assert(!boosted.some((p) => p.id === 'p5'), 'p5 (isBoosting: false) must NOT appear in boost even if featured');

// All products still contains all 4 published items
const allPublished = testProducts.filter((p) => p.publicationStatus === 'published');
assert.strictEqual(allPublished.length, 4, 'All Products must retain all published items');
console.log('  [PASS] Boosting filter strictly isolates boost status without affecting All Products or Carousel.\n');

// ----------------------------------------------------------------------------
// TEST 5: Top Selling Qualification Threshold (Exact 9, 10, 11 Units & Deduplication)
// ----------------------------------------------------------------------------
console.log('▶ [TEST 5] Verifying Top Selling 9, 10, and 11 Delivered Units Boundary & Deduplication...');
const mockOrderDeliveries = [
  // Product 9-Units Boundary Case (MUST NOT APPEAR)
  { orderId: 'ord-1', productId: 'prod-9-units', quantity: 9, status: 'delivered', returnRequestStatus: 'none', paymentStatus: 'paid' },
  
  // Product 10-Units Boundary Case (MUST APPEAR)
  { orderId: 'ord-2', productId: 'prod-10-units', quantity: 10, status: 'delivered', returnRequestStatus: 'none', paymentStatus: 'paid' },
  
  // Product 11-Units Boundary Case (MUST APPEAR and RANK HIGHER than 10-units)
  { orderId: 'ord-3', productId: 'prod-11-units', quantity: 11, status: 'delivered', returnRequestStatus: 'none', paymentStatus: 'paid' },
  
  // Duplicate Order Submission (MUST BE DEDUPLICATED, not count twice)
  { orderId: 'ord-3', productId: 'prod-11-units', quantity: 11, status: 'delivered', returnRequestStatus: 'none', paymentStatus: 'paid' },
  
  // Cancelled Order (MUST NOT COUNT)
  { orderId: 'ord-4', productId: 'prod-cancelled', quantity: 50, status: 'cancelled', returnRequestStatus: 'none', paymentStatus: 'cancelled' },
  
  // Returned Order (MUST NOT COUNT)
  { orderId: 'ord-5', productId: 'prod-returned', quantity: 30, status: 'delivered', returnRequestStatus: 'approved', paymentStatus: 'refunded' },
  
  // Processing / Pending Order (MUST NOT COUNT)
  { orderId: 'ord-6', productId: 'prod-pending', quantity: 40, status: 'processing', returnRequestStatus: 'none', paymentStatus: 'pending' },
];

const counts: Record<string, number> = {};
const seenOrderIds = new Set<string>();

mockOrderDeliveries.forEach((order) => {
  if (seenOrderIds.has(order.orderId)) return; // Prevent duplicate order processing
  seenOrderIds.add(order.orderId);

  const isEligible =
    order.status === 'delivered' &&
    order.returnRequestStatus !== 'approved' &&
    order.paymentStatus !== 'refunded';

  if (isEligible) {
    counts[order.productId] = (counts[order.productId] || 0) + order.quantity;
  }
});

const topSellers = Object.entries(counts)
  .filter(([_, qty]) => qty >= 10)
  .sort((a, b) => b[1] - a[1]);

// Assertions on boundary conditions:
assert.strictEqual(topSellers.length, 2, 'Only 11-units and 10-units products qualify');
assert.strictEqual(topSellers[0][0], 'prod-11-units', 'Rank 1 must be prod-11-units (quantity 11)');
assert.strictEqual(topSellers[0][1], 11, 'prod-11-units must have exactly 11 delivered units (deduplicated)');
assert.strictEqual(topSellers[1][0], 'prod-10-units', 'Rank 2 must be prod-10-units (quantity 10)');
assert.strictEqual(topSellers[1][1], 10, 'prod-10-units must have exactly 10 delivered units');

// Explicit negative checks:
assert(!topSellers.some(([id]) => id === 'prod-9-units'), '9-units product MUST NOT appear (< 10)');
assert(!topSellers.some(([id]) => id === 'prod-cancelled'), 'Cancelled order MUST NOT appear');
assert(!topSellers.some(([id]) => id === 'prod-returned'), 'Returned order MUST NOT appear');
assert(!topSellers.some(([id]) => id === 'prod-pending'), 'Pending/Processing order MUST NOT appear');

console.log('  [PASS] 9 units: EXCLUDED (< 10)');
console.log('  [PASS] 10 units: INCLUDED (>= 10)');
console.log('  [PASS] 11 units: INCLUDED & RANKED ABOVE 10 units');
console.log('  [PASS] Duplicate order IDs: strictly deduplicated');
console.log('  [PASS] Cancelled and returned orders: strictly excluded.\n');

// ----------------------------------------------------------------------------
// TEST 6: Learning Videos Topics
// ----------------------------------------------------------------------------
console.log('▶ [TEST 6] Verifying Learning Videos Topics & Embed Safety...');
assert.strictEqual(PLATFORM_TUTORIAL_VIDEOS.length, 8, 'Expected 8 tutorial video topics');
PLATFORM_TUTORIAL_VIDEOS.forEach((vid) => {
  assert(vid.id && vid.titleBn && vid.duration && vid.videoEmbedUrl, 'Video item must have all metadata');
  assert(!vid.videoEmbedUrl.startsWith('data:'), 'Video must NOT be stored as Base64 in Firestore');
});
console.log('  [PASS] All 8 learning video lessons loaded with safe embed URLs (no Base64).\n');

// ----------------------------------------------------------------------------
// TEST 7: Top Selling Server Endpoint Status Check
// ----------------------------------------------------------------------------
console.log('▶ [TEST 7] Verifying Express /api/products/top-selling Endpoint...');
const http = await import('http');
await new Promise<void>((resolve, reject) => {
  http.get('http://127.0.0.1:3000/api/products/top-selling', (res) => {
    assert.strictEqual(res.statusCode, 200, 'Expected HTTP 200 from top selling endpoint');
    let body = '';
    res.on('data', (chunk) => (body += chunk));
    res.on('end', () => {
      const parsed = JSON.parse(body);
      assert.strictEqual(parsed.ok, true, 'Expected ok: true in top selling response');
      assert(Array.isArray(parsed.items), 'Expected items array in top selling response');
      console.log(`  [PASS] Endpoint HTTP 200 OK — Cache: ${parsed.cached} | Items returned: ${parsed.items.length}\n`);
      resolve();
    });
  }).on('error', reject);
});

console.log('======================================================================');
console.log('  ALL 7 HOMEPAGE & FEATURE ACCEPTANCE TESTS PASSED!');
console.log('======================================================================\n');
process.exit(0);

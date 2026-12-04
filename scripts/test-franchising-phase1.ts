import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  STARTER_FRANCHISING_CATEGORIES,
  STARTER_FRANCHISING_ITEMS,
  computeFranchisingDiscountPercent,
  filterVisibleFranchisingItems,
  getEffectiveFranchisingItemPrices,
} from '../src/services/franchisingService.js';
import { HOMEPAGE_SHORTCUTS } from '../src/components/home/HomepageShortcutsGrid.js';
import { KNOWN_ROUTES, ROUTE_PAGE_TITLES } from '../src/services/router.js';
import { resolveServerAdminAuthorization } from '../server.js';
import { FranchisingItem } from '../src/types/commerce.js';

console.log('======================================================================');
console.log('  PHASE 1 + UPGRADE — FRANCHISING FINAL AUDIT & VERIFICATION SUITE');
console.log('======================================================================\n');

// ----------------------------------------------------------------------------
// TEST 1: Strict Separation of /services/freelancing vs /services/franchising
// ----------------------------------------------------------------------------
console.log('▶ [TEST 1] Verifying /services/freelancing vs /services/franchising Separation & Shortcut #9...');
assert.strictEqual(HOMEPAGE_SHORTCUTS.length, 18, 'Expected 18 homepage shortcuts intact');
const shortcut9 = HOMEPAGE_SHORTCUTS.find((s) => s.index === 9);
assert(shortcut9, 'Shortcut #9 must exist');
assert.strictEqual(shortcut9.titleBn, 'Freelancing', 'Shortcut #9 title must remain Freelancing');
assert.strictEqual(shortcut9.route, '/services/freelancing', 'Shortcut #9 route must remain /services/freelancing');

assert(KNOWN_ROUTES.includes('/services/freelancing'), '/services/freelancing route must exist');
assert(KNOWN_ROUTES.includes('/services/franchising'), '/services/franchising route must exist');
assert.strictEqual(
  ROUTE_PAGE_TITLES['/services/freelancing'],
  'Freelancing — Al Fatiha Dropshipping Platform',
  'Freelancing route title must remain distinct from Franchising'
);
assert(
  ROUTE_PAGE_TITLES['/services/franchising'].includes('Franchising'),
  'Franchising route title must be dedicated to Franchising'
);

const appTsx = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
const franchisingSwitchBlock = appTsx.match(/case '\/services\/franchising':[\s\S]*?return \([\s\S]*?<([A-Za-z0-9_]+)/);
assert(franchisingSwitchBlock && franchisingSwitchBlock[1] === 'FranchisingView', '/services/franchising must render FranchisingView');
const freelancingSwitchBlock = appTsx.match(/case '\/services\/freelancing':[\s\S]*?<([A-Za-z0-9_]+)/);
assert(
  freelancingSwitchBlock && freelancingSwitchBlock[1] === 'UnderDevelopmentServiceView',
  '/services/freelancing must remain on UnderDevelopmentServiceView and NOT share FranchisingView'
);
console.log('  [PASS] /services/freelancing and /services/franchising are completely separated; Shortcut #9 unchanged.\n');

// ----------------------------------------------------------------------------
// TEST 2: Server verifyAdminRequest Policy vs Firestore isAdmin() Parity
// ----------------------------------------------------------------------------
console.log('▶ [TEST 2] Verifying Server-Side Admin Policy Parity with Firestore isAdmin()...');

// Case A: Verified Super Admin -> Authorized (super_admin)
const superAdminRes = await resolveServerAdminAuthorization({
  uid: 'uid-super-admin',
  email: 'smhasibur01324@gmail.com',
  emailVerified: true,
  idToken: 'tok-super',
  lookupAdminsDoc: async () => null,
});
assert.strictEqual(superAdminRes.isAdmin, true);
assert.strictEqual(superAdminRes.isSuperAdmin, true);
assert.strictEqual(superAdminRes.verificationMethod, 'super_admin');

// Case B: Super Admin email with emailVerified: false -> Rejected
const unverifiedSuperAdminRes = await resolveServerAdminAuthorization({
  uid: 'uid-super-unverified',
  email: 'smhasibur01324@gmail.com',
  emailVerified: false,
  idToken: 'tok-unverified',
  lookupAdminsDoc: async () => null,
});
assert.strictEqual(unverifiedSuperAdminRes.isAdmin, false);
assert.strictEqual(unverifiedSuperAdminRes.reasonCode, 'SUPER_ADMIN_EMAIL_UNVERIFIED');

// Case C: Authorized Admin registered in /admins/{uid} -> Authorized (admins_collection)
const delegatedAdminRes = await resolveServerAdminAuthorization({
  uid: 'uid-delegated-admin',
  email: 'staff.admin@example.com',
  emailVerified: true,
  idToken: 'tok-delegated',
  lookupAdminsDoc: async (uid) => ({ uid, email: 'staff.admin@example.com' }),
});
assert.strictEqual(delegatedAdminRes.isAdmin, true);
assert.strictEqual(delegatedAdminRes.isSuperAdmin, false);
assert.strictEqual(delegatedAdminRes.verificationMethod, 'admins_collection');

// Case D: Regular Reseller (not Super Admin & not in /admins/{uid}) -> Rejected
const resellerRes = await resolveServerAdminAuthorization({
  uid: 'uid-reseller',
  email: 'reseller@example.com',
  emailVerified: true,
  idToken: 'tok-reseller',
  lookupAdminsDoc: async () => null,
});
assert.strictEqual(resellerRes.isAdmin, false);
assert.strictEqual(resellerRes.reasonCode, 'NOT_ADMIN');

// Case E: Forged admin doc UID mismatch -> Rejected
const forgedAdminDocRes = await resolveServerAdminAuthorization({
  uid: 'uid-attacker',
  email: 'attacker@example.com',
  emailVerified: true,
  idToken: 'tok-attacker',
  lookupAdminsDoc: async () => ({ uid: 'uid-someone-else', email: 'attacker@example.com' }),
});
assert.strictEqual(forgedAdminDocRes.isAdmin, false);
console.log('  [PASS] Server resolveServerAdminAuthorization matches Firestore isAdmin() across Super Admin, /admins/{uid}, unverified, and non-admin callers.\n');

// ----------------------------------------------------------------------------
// TEST 3: Reseller Visibility Rules (Published + Enabled + Enabled Category)
// ----------------------------------------------------------------------------
console.log('▶ [TEST 3] Verifying Reseller Published-Only, Enabled-Only, Featured & Package Pricing...');
const sampleItems: FranchisingItem[] = [
  {
    itemId: 'item-pub-1',
    categoryId: 'cat-digital-products',
    categoryName: 'Digital Products',
    name: 'Canva Pro Team',
    shortDescription: 'Design tool',
    description: 'Full Canva Pro access',
    imageUrl: '',
    regularPriceBdt: 500,
    sellingPriceBdt: 450,
    resellerPriceBdt: 200,
    packages: [
      {
        packageId: 'pkg-1yr',
        label: '1 Year Access',
        durationLabel: '12 Months',
        regularPriceBdt: 1200,
        sellingPriceBdt: 990,
        resellerPriceBdt: 499,
        enabled: true,
      },
    ],
    availabilityStatus: 'available',
    enabled: true,
    featured: true,
    displayOrder: 1,
    publicationStatus: 'published',
    createdByUid: 'admin-1',
    createdByEmail: 'smhasibur01324@gmail.com',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    itemId: 'item-draft-2',
    categoryId: 'cat-digital-products',
    categoryName: 'Digital Products',
    name: 'Draft Unpublished Tool',
    shortDescription: 'Draft only',
    description: 'Should not show',
    imageUrl: '',
    regularPriceBdt: 400,
    resellerPriceBdt: 150,
    availabilityStatus: 'available',
    enabled: true,
    publicationStatus: 'draft',
    createdByUid: 'admin-1',
    createdByEmail: 'smhasibur01324@gmail.com',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    itemId: 'item-disabled-3',
    categoryId: 'cat-social-media-services',
    categoryName: 'Social Media Services',
    name: 'Disabled Follower Service',
    shortDescription: 'Disabled',
    description: 'Should not show',
    imageUrl: '',
    regularPriceBdt: 700,
    resellerPriceBdt: 400,
    availabilityStatus: 'available',
    enabled: false,
    publicationStatus: 'published',
    createdByUid: 'admin-1',
    createdByEmail: 'smhasibur01324@gmail.com',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    itemId: 'item-disabled-cat-4',
    categoryId: 'cat-disabled-category',
    categoryName: 'Disabled Cat',
    name: 'Hidden Category Item',
    shortDescription: 'Disabled category',
    description: 'Should not show when category disabled',
    imageUrl: '',
    regularPriceBdt: 800,
    resellerPriceBdt: 500,
    availabilityStatus: 'available',
    enabled: true,
    publicationStatus: 'published',
    createdByUid: 'admin-1',
    createdByEmail: 'smhasibur01324@gmail.com',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const enabledCatIds = new Set(['cat-digital-products', 'cat-social-media-services']);
const visible = filterVisibleFranchisingItems(sampleItems, {
  enabledCategoryIds: enabledCatIds,
});
assert.strictEqual(visible.length, 1);
assert.strictEqual(visible[0].itemId, 'item-pub-1');
assert.strictEqual(computeFranchisingDiscountPercent(500, 200), 60);
assert.strictEqual(computeFranchisingDiscountPercent(200, 300), 0);

const pkgPrice = getEffectiveFranchisingItemPrices(sampleItems[0], 'pkg-1yr');
assert.strictEqual(pkgPrice.resellerPriceBdt, 499);
assert.strictEqual(pkgPrice.selectedPackage?.label, '1 Year Access');
console.log('  [PASS] Draft, disabled items, and disabled categories strictly excluded; package pricing verified.\n');

// ----------------------------------------------------------------------------
// TEST 4: Starter Categories A/B/C/D, Independent Banners & Security Rules
// ----------------------------------------------------------------------------
console.log('▶ [TEST 4] Verifying Blueprint, 4 Core Categories, Independent Banners & Franchising Security Rules...');
const catIds = STARTER_FRANCHISING_CATEGORIES.map((c) => c.categoryId);
assert(catIds.includes('cat-digital-products'), 'Category A (Digital Products) required');
assert(catIds.includes('cat-social-media-services'), 'Category B (SMM Services) required');
assert(catIds.includes('cat-page-design-services'), 'Category C (Page Design Services) required');
assert(catIds.includes('cat-other-digital-services'), 'Category D (Other Digital Services) required');
for (const cat of STARTER_FRANCHISING_CATEGORIES) {
  assert(cat.banner && cat.banner.imageUrl, `Category ${cat.categoryId} must have its own independent banner config`);
}
assert(STARTER_FRANCHISING_ITEMS.length >= 9);

const blueprintRaw = fs.readFileSync(path.join(process.cwd(), 'firebase-blueprint.json'), 'utf8');
const blueprint = JSON.parse(blueprintRaw);
assert(blueprint.entities.FranchisingCategory);
assert(blueprint.entities.FranchisingItem);
assert(blueprint.entities.FranchisingOrder);
assert(blueprint.entities.FranchisingPrivateSecret);
assert(blueprint.firestore['/franchisingCategories/{categoryId}']);
assert(blueprint.firestore['/franchisingItems/{itemId}']);
assert(blueprint.firestore['/franchisingOrders/{orderId}']);
assert(blueprint.firestore['/franchisingPrivateSecrets/{itemId}']);

const rulesRaw = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
const orderMatchIdx = rulesRaw.indexOf('match /franchisingOrders/{orderId}');
assert(orderMatchIdx !== -1, 'franchisingOrders rule block must exist');
const orderRuleSection = rulesRaw.slice(orderMatchIdx);
assert(orderRuleSection.includes('resource.data.ownerUid == request.auth.uid'), 'Reseller order read scoped to ownerUid');
assert(orderRuleSection.includes('isActiveAccount()'), 'Suspended/blocked user order creation blocked');
assert(orderRuleSection.includes("incoming().status == 'pending'"), 'Initial status forced to pending');
assert(orderRuleSection.includes('incoming().ownerUid == request.auth.uid'), 'Owner spoofing blocked');
assert(orderRuleSection.includes('incoming().resellerUnitPriceBdt == get('), 'Unit price anchored to server item doc');
assert(orderRuleSection.includes('incoming().regularPriceBdt == get('), 'Regular price anchored to server item doc');
assert(orderRuleSection.includes("incoming().adminNote == ''"), 'Initial adminNote locked empty');
assert(orderRuleSection.includes('allow update: if isAdmin()'), 'Only admin can update Franchising order');
assert(orderRuleSection.includes('incoming().totalAmountBdt == existing().totalAmountBdt'), 'Financial snapshot immutable on update');
assert(orderRuleSection.includes('allow delete: if false;'), 'Order deletion disabled');
assert(rulesRaw.includes('match /franchisingPrivateSecrets/{itemId}'), 'Admin-only private secrets rules must exist');
assert(rulesRaw.includes('match /franchisingIdempotency/{idemId}'), 'Server-only idempotency rules must exist');
console.log('  [PASS] Rules enforce owner-only reads, admin-only private secrets, independent category banners, and server-anchored pricing.\n');

// ----------------------------------------------------------------------------
// TEST 5: Server-Side Authorization & Tampering Checks on Port 3000
// ----------------------------------------------------------------------------
console.log('▶ [TEST 5] Verifying Live Express Server Endpoints on Port 3000...');

function postJson(
  endpointPath: string,
  payload: Record<string, unknown>,
  headers: Record<string, string> = {}
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3000,
        path: endpointPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          try {
            resolve({
              statusCode: res.statusCode || 0,
              body: raw ? JSON.parse(raw) : {},
            });
          } catch {
            resolve({ statusCode: res.statusCode || 0, body: { raw } });
          }
        });
      }
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

// 5a: Unauthenticated order placement MUST return 401
const unauthOrderRes = await postJson('/api/franchising/orders', {
  itemId: 'frn-canva-pro-subscription',
  customerName: 'Test Reseller',
  customerPhone: '01700000000',
  targetUrlOrAccount: 'test@example.com',
  quantity: 1,
});
assert.strictEqual(unauthOrderRes.statusCode, 401);

// 5b: Unauthenticated admin order status update MUST return 401
const unauthStatusRes = await postJson('/api/admin/franchising/orders/status', {
  orderId: 'FRN-123',
  status: 'completed',
});
assert.strictEqual(unauthStatusRes.statusCode, 401);

// 5c: Forged Bearer token MUST return 401
const forgedStatusRes = await postJson(
  '/api/admin/franchising/orders/status',
  {
    orderId: 'FRN-123',
    status: 'completed',
  },
  { Authorization: 'Bearer invalid.forged.token' }
);
assert.strictEqual(forgedStatusRes.statusCode, 401);

// 5d: Existing /api/products/top-selling endpoint still responds cleanly
const topSellingRes = await new Promise<{ statusCode: number; ok: boolean }>((resolve, reject) => {
  http
    .get('http://127.0.0.1:3000/api/products/top-selling', (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve({ statusCode: res.statusCode || 0, ok: Boolean(parsed.ok) });
        } catch {
          resolve({ statusCode: res.statusCode || 0, ok: false });
        }
      });
    })
    .on('error', reject);
});
assert.strictEqual(topSellingRes.statusCode, 200);
assert.strictEqual(topSellingRes.ok, true);

console.log('  [PASS] Express APIs reject unauthenticated/forged calls with 401; existing APIs intact.\n');
console.log('======================================================================');
console.log('  ALL FRANCHISING FINAL AUDIT & VERIFICATION CHECKS PASSED!');
console.log('======================================================================');

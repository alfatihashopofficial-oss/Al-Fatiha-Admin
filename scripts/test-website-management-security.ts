/**
 * Automated Verification Suite — E-commerce Website Management User Website
 *
 * Validates:
 * 1. Dynamic Package Catalog (published + enabled only, zero hardcoded items)
 * 2. Unauthenticated Order Rejection (401)
 * 3. Server-Authoritative Price Verification (client-tampered prices rejected with 409)
 * 4. Unpublished / Disabled Package Order Blocking (403)
 * 5. Unique Order ID Generation & Forced Initial Status ('Pending')
 * 6. Idempotency / Duplicate Order Prevention
 * 7. Strict Cross-User Order Ownership Isolation
 * 8. Frontend & Firestore Rules Separation from Dropshipping / Payment Gateway Workflows
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server.ts';
import type {
  WebsiteManagementRestAdapter,
  WebsiteOrderIdempotencyRecord,
} from '../src/server/websiteManagementStore.ts';
import type {
  WebsiteOrderRecord,
  WebsitePackageRecord,
} from '../src/types/websiteManagement.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function createInMemoryWebsiteAdapter(
  seedPackages: WebsitePackageRecord[]
): WebsiteManagementRestAdapter & {
  packagesMap: Map<string, WebsitePackageRecord>;
  ordersMap: Map<string, WebsiteOrderRecord>;
  idemMap: Map<string, WebsiteOrderIdempotencyRecord>;
} {
  const packagesMap = new Map<string, WebsitePackageRecord>();
  const ordersMap = new Map<string, WebsiteOrderRecord>();
  const idemMap = new Map<string, WebsiteOrderIdempotencyRecord>();

  for (const pkg of seedPackages) {
    packagesMap.set(pkg.packageId, pkg);
  }

  return {
    packagesMap,
    ordersMap,
    idemMap,

    async listPublishedPackages() {
      const list = Array.from(packagesMap.values())
        .filter((p) => p.publicationStatus === 'published' && p.isEnabled === true)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      return { ok: true, packages: list };
    },

    async getPackageById(packageId: string) {
      return { ok: true, pkg: packagesMap.get(packageId) || null };
    },

    async getOrderById(orderId: string) {
      return { ok: true, order: ordersMap.get(orderId) || null };
    },

    async getIdempotencyLock(idemId: string) {
      return { ok: true, lock: idemMap.get(idemId) || null };
    },

    async commitOrderAndIdempotency({ order, idempotency }) {
      const livePkg = packagesMap.get(order.packageId);
      if (!livePkg) {
        return { ok: false, status: 404, errorCode: 'PACKAGE_NOT_FOUND', errorMessage: 'Missing' };
      }
      if (livePkg.publicationStatus !== 'published' || !livePkg.isEnabled) {
        return { ok: false, status: 403, errorCode: 'PACKAGE_UNAVAILABLE', errorMessage: 'Disabled' };
      }
      if (livePkg.priceBdt !== order.packagePriceBdt) {
        return {
          ok: false,
          status: 409,
          errorCode: 'PACKAGE_PRICE_MISMATCH',
          errorMessage: `PACKAGE_PRICE_MISMATCH:${livePkg.priceBdt}`,
        };
      }
      if (idemMap.has(idempotency.idemId)) {
        return { ok: false, status: 409, errorCode: 'DUPLICATE_IDEMPOTENCY', errorMessage: 'Dup' };
      }
      if (ordersMap.has(order.orderId)) {
        return { ok: false, status: 409, errorCode: 'ORDER_ID_COLLISION', errorMessage: 'Dup' };
      }
      ordersMap.set(order.orderId, order);
      idemMap.set(idempotency.idemId, idempotency);
      return { ok: true, status: 200 };
    },

    async listOrdersByOwnerUid(ownerUid: string) {
      const items = Array.from(ordersMap.values())
        .filter((o) => o.ownerUid === ownerUid)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return { ok: true, orders: items };
    },
  };
}

function requestJson(
  port: number,
  method: 'GET' | 'POST',
  urlPath: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          Accept: 'application/json',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 500, json: raw ? JSON.parse(raw) : {} });
          } catch {
            resolve({ status: res.statusCode || 500, json: { raw } });
          }
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runTests(): Promise<void> {
  console.log('======================================================================');
  console.log(' E-COMMERCE WEBSITE MANAGEMENT — SECURITY & INTEGRATION TEST SUITE');
  console.log('======================================================================');

  // Seed test packages simulating Admin Panel database writes
  const adapter = createInMemoryWebsiteAdapter([
    {
      packageId: 'pkg-business-pro',
      name: 'বিজনেস প্রো ই-কমার্স',
      category: 'কাস্টম ব্র্যান্ড',
      shortDescription: 'সম্পূর্ণ আধুনিক অনলাইন স্টোর ও অ্যাডমিন ম্যানেজমেন্ট',
      description: 'বিস্তারিত ফিচারসমূহসহ কাস্টম ই-কমার্স ওয়েবসাইট।',
      features: ['মোবাইল রেসপন্সিভ', 'প্রোডাক্ট ক্যাটালগ', 'অর্ডার ট্র্যাকিং'],
      priceBdt: 18500,
      thumbnailImage: '',
      previewImages: [],
      publicationStatus: 'published',
      isEnabled: true,
      sortOrder: 1,
      createdAt: '2026-11-18T01:00:00.000Z',
      updatedAt: '2026-11-18T01:00:00.000Z',
    },
    {
      packageId: 'pkg-draft-hidden',
      name: 'ড্রাফট প্যাকেজ (অপ্রকাশিত)',
      shortDescription: 'এখনো প্রকাশিত হয়নি',
      description: 'ড্রাফট বিবরণ',
      features: ['Test'],
      priceBdt: 9900,
      thumbnailImage: '',
      previewImages: [],
      publicationStatus: 'draft',
      isEnabled: true,
      sortOrder: 2,
      createdAt: '2026-11-18T01:00:00.000Z',
      updatedAt: '2026-11-18T01:00:00.000Z',
    },
    {
      packageId: 'pkg-disabled-store',
      name: 'নিষ্ক্রিয় প্যাকেজ',
      shortDescription: 'অ্যাডমিন বন্ধ করে দিয়েছেন',
      description: 'নিষ্ক্রিয় বিবরণ',
      features: ['Test'],
      priceBdt: 14000,
      thumbnailImage: '',
      previewImages: [],
      publicationStatus: 'published',
      isEnabled: false,
      sortOrder: 3,
      createdAt: '2026-11-18T01:00:00.000Z',
      updatedAt: '2026-11-18T01:00:00.000Z',
    },
  ]);

  // Seed mock verified user tokens via test mock server
  // Wait: verifyAuthenticatedUserRequest checks Identity Toolkit API unless verifiedTokenCache seeded.
  // So let's start a tiny local Identity Toolkit mock OR test placeAuthoritativeWebsiteOrder + HTTP routes cleanly!
  // Let's check: process.env.FIREBASE_AUTH_EMULATOR_HOST redirects verifyAuthenticatedUserRequest to our local stub auth server!
  const mockTokens = new Map<string, { localId: string; email: string }>([
    ['token-user-alpha', { localId: 'user_alpha_001', email: 'alpha@example.com' }],
    ['token-user-beta', { localId: 'user_beta_002', email: 'beta@example.com' }],
  ]);

  const mockAuthServer = http.createServer((req, res) => {
    if (req.url?.includes('/v1/accounts:lookup')) {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const match = mockTokens.get(String(parsed.idToken || ''));
          if (!match) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              users: [
                {
                  localId: match.localId,
                  email: match.email,
                  emailVerified: true,
                  disabled: false,
                },
              ],
            })
          );
        } catch {
          res.writeHead(400);
          res.end();
        }
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => mockAuthServer.listen(0, '127.0.0.1', resolve));
  const mockAuthPort = (mockAuthServer.address() as any).port;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = `127.0.0.1:${mockAuthPort}`;

  const started = await startServer({
    port: 0,
    skipVite: true,
    websiteManagementAdapter: adapter,
    lookupAdminsDoc: async () => null,
  });

  const serverPort = (started.server.address() as any).port;

  try {
    // T1: Dynamic Package Listing excludes draft & disabled packages
    const listRes = await requestJson(serverPort, 'GET', '/api/website-packages');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.ok, true);
    assert.equal(listRes.json.packages.length, 1);
    assert.equal(listRes.json.packages[0].packageId, 'pkg-business-pro');
    assert.equal(listRes.json.packages[0].priceBdt, 18500);
    console.log('[PASS] T1: GET /api/website-packages returns only published & enabled DB packages');

    // T1b: Direct package fetch blocks draft and disabled packages
    const draftDetail = await requestJson(serverPort, 'GET', '/api/website-packages/pkg-draft-hidden');
    assert.equal(draftDetail.status, 404);
    const disabledDetail = await requestJson(serverPort, 'GET', '/api/website-packages/pkg-disabled-store');
    assert.equal(disabledDetail.status, 404);
    console.log('[PASS] T1b: Unpublished & disabled packages blocked on GET /api/website-packages/:id');

    // T2: Unauthenticated order creation rejected
    const unauthOrder = await requestJson(serverPort, 'POST', '/api/website-orders/create', {
      customerName: 'Guest User',
      mobileNumber: '01711112222',
      businessName: 'Guest Store',
      businessType: 'Fashion',
      packageId: 'pkg-business-pro',
      idempotencyKey: 'guest_idem_1234567890',
    });
    assert.equal(unauthOrder.status, 401);
    console.log('[PASS] T2: Unauthenticated order creation rejected with HTTP 401');

    // T3: Client-tampered price rejected (409 PACKAGE_PRICE_MISMATCH)
    const tamperedPriceOrder = await requestJson(
      serverPort,
      'POST',
      '/api/website-orders/create',
      {
        customerName: 'Attacker User',
        mobileNumber: '01711223344',
        businessName: 'Tamper Shop',
        businessType: 'Fashion',
        packageId: 'pkg-business-pro',
        expectedPriceBdt: 100, // tampered! real price is 18500
        idempotencyKey: 'alpha_tamper_123456789',
      },
      { Authorization: 'Bearer token-user-alpha' }
    );
    assert.equal(tamperedPriceOrder.status, 409);
    assert.equal(tamperedPriceOrder.json.errorCode, 'PACKAGE_PRICE_MISMATCH');
    assert.equal(tamperedPriceOrder.json.latestPriceBdt, 18500);
    console.log('[PASS] T3: Tampered client price rejected with 409 + authoritative price returned');

    // T4: Disabled / draft package order blocked
    const disabledOrder = await requestJson(
      serverPort,
      'POST',
      '/api/website-orders/create',
      {
        customerName: 'Alpha User',
        mobileNumber: '01711223344',
        businessName: 'Alpha Shop',
        businessType: 'Fashion',
        packageId: 'pkg-disabled-store',
        idempotencyKey: 'alpha_disabled_123456',
      },
      { Authorization: 'Bearer token-user-alpha' }
    );
    assert.equal(disabledOrder.status, 403);
    assert.equal(disabledOrder.json.errorCode, 'PACKAGE_UNAVAILABLE');
    console.log('[PASS] T4: Ordering disabled package blocked with 403 PACKAGE_UNAVAILABLE');

    // T5: Valid authoritative order creation forces DB price, status='Pending', Unique Order ID
    const validOrderRes = await requestJson(
      serverPort,
      'POST',
      '/api/website-orders/create',
      {
        customerName: 'তানভীর হাসান',
        mobileNumber: '+8801711223344',
        email: 'tanvir@shop.com',
        businessName: 'স্বপ্নকুটিরের অনলাইন শপ',
        businessType: 'ফ্যাশন ও ক্লোথিং',
        packageId: 'pkg-business-pro',
        status: 'Completed', // hostile attempt to bypass Pending -> server MUST ignore & force Pending!
        adminNote: 'fake admin approval', // server MUST strip!
        idempotencyKey: 'alpha_order_key_001',
      },
      { Authorization: 'Bearer token-user-alpha' }
    );
    assert.equal(validOrderRes.status, 201);
    assert.equal(validOrderRes.json.ok, true);
    const createdOrder = validOrderRes.json.order as WebsiteOrderRecord;
    assert.match(createdOrder.orderId, /^WEB-\d{8}-[A-F0-9]{6}$/);
    assert.equal(createdOrder.ownerUid, 'user_alpha_001');
    assert.equal(createdOrder.packagePriceBdt, 18500);
    assert.equal(createdOrder.status, 'Pending');
    assert.equal(createdOrder.mobileNumber, '01711223344');
    assert.equal(createdOrder.adminNote, undefined);
    console.log(`[PASS] T5: Valid order created (${createdOrder.orderId}) with DB price ৳18500 & forced status Pending`);

    // T6: Duplicate submission / idempotency lock check
    const replayRes = await requestJson(
      serverPort,
      'POST',
      '/api/website-orders/create',
      {
        customerName: 'তানভীর হাসান',
        mobileNumber: '01711223344',
        email: 'tanvir@shop.com',
        businessName: 'স্বপ্নকুটিরের অনলাইন শপ',
        businessType: 'ফ্যাশন ও ক্লোথিং',
        packageId: 'pkg-business-pro',
        idempotencyKey: 'alpha_order_key_001',
      },
      { Authorization: 'Bearer token-user-alpha' }
    );
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.json.deduplicated, true);
    assert.equal(replayRes.json.order.orderId, createdOrder.orderId);
    assert.equal(adapter.ordersMap.size, 1);

    const conflictKeyRes = await requestJson(
      serverPort,
      'POST',
      '/api/website-orders/create',
      {
        customerName: 'Different Person',
        mobileNumber: '01811223344',
        businessName: 'Other Business',
        businessType: 'Electronics',
        packageId: 'pkg-business-pro',
        idempotencyKey: 'alpha_order_key_001',
      },
      { Authorization: 'Bearer token-user-alpha' }
    );
    assert.equal(conflictKeyRes.status, 409);
    assert.equal(conflictKeyRes.json.errorCode, 'IDEMPOTENCY_CONFLICT');
    console.log('[PASS] T6: Duplicate submit idempotency replay deduplicated & conflicting key blocked');

    // T7: Dynamic Admin Price Update reflects immediately on packages & new orders
    const pkgToUpdate = adapter.packagesMap.get('pkg-business-pro')!;
    adapter.packagesMap.set('pkg-business-pro', { ...pkgToUpdate, priceBdt: 22000 });
    const updatedList = await requestJson(serverPort, 'GET', '/api/website-packages');
    assert.equal(updatedList.json.packages[0].priceBdt, 22000);
    console.log('[PASS] T7: Admin package price change reflects dynamically in real-time API');

    // T8: Cross-User Isolation on GET /api/website-orders/my
    const alphaOrders = await requestJson(serverPort, 'GET', '/api/website-orders/my', undefined, {
      Authorization: 'Bearer token-user-alpha',
    });
    assert.equal(alphaOrders.status, 200);
    assert.equal(alphaOrders.json.orders.length, 1);
    assert.equal(alphaOrders.json.orders[0].orderId, createdOrder.orderId);

    const betaOrders = await requestJson(serverPort, 'GET', '/api/website-orders/my', undefined, {
      Authorization: 'Bearer token-user-beta',
    });
    assert.equal(betaOrders.status, 200);
    assert.equal(betaOrders.json.orders.length, 0);
    console.log('[PASS] T8: Cross-user isolation enforced (Beta sees 0 of Alpha orders)');

    // T9: Static Security Rules & Clean UI Separation Assertions
    const rulesText = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');
    assert.ok(rulesText.includes('function isValidWebsitePackage(data)'));
    assert.ok(rulesText.includes('function isValidWebsiteOrder(data)'));
    assert.ok(rulesText.includes('match /websitePackages/{packageId}'));
    assert.ok(rulesText.includes('match /websiteOrders/{orderId}'));
    assert.ok(rulesText.includes("incoming().status == 'Pending'"));
    assert.ok(
      rulesText.includes(
        'incoming().packagePriceBdt == get(/databases/$(database)/documents/websitePackages/$(incoming().packageId)).data.priceBdt'
      )
    );

    const appTsx = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');
    const forbiddenMixTerms = [
      'ResellerDashboard',
      'MobileRecharge',
      'ZiniPay',
      'SSLCOMMERZ',
      'Dropshipping',
      'CartView',
    ];
    for (const term of forbiddenMixTerms) {
      assert.equal(
        appTsx.includes(term),
        false,
        `User Website src/App.tsx must not expose dropshipping/payment term: ${term}`
      );
    }
    console.log('[PASS] T9: Firestore Rules invariants & User Website separation audit verified');
    console.log('----------------------------------------------------------------------');
    console.log('ALL WEBSITE MANAGEMENT SECURITY & INTEGRATION TESTS PASSED!');
    console.log('======================================================================');
  } finally {
    delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
    await new Promise<void>((resolve) => started.server.close(() => resolve()));
    await new Promise<void>((resolve) => mockAuthServer.close(() => resolve()));
  }
}

runTests().catch((err) => {
  console.error('[FAIL] Test suite error:', err);
  process.exit(1);
});

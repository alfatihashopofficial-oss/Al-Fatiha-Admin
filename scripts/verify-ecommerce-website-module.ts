import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  deleteAuthoritativeWebsitePackage,
  placeAuthoritativeWebsiteOrder,
  saveAuthoritativeWebsitePackage,
  sortWebsiteOrdersNewestFirst,
  sortWebsitePackages,
  updateAuthoritativeWebsiteOrderStatus,
  type WebsiteManagementRestAdapter,
  type WebsiteOrderIdempotencyRecord,
} from '../src/server/websiteManagementStore';
import type {
  WebsiteOrderRecord,
  WebsitePackageRecord,
} from '../src/types/websiteManagement';

function createInMemoryWebsiteAdapter(): {
  adapter: WebsiteManagementRestAdapter;
  packagesMap: Map<string, WebsitePackageRecord>;
  ordersMap: Map<string, WebsiteOrderRecord>;
  idemMap: Map<string, WebsiteOrderIdempotencyRecord>;
} {
  const packagesMap = new Map<string, WebsitePackageRecord>();
  const ordersMap = new Map<string, WebsiteOrderRecord>();
  const idemMap = new Map<string, WebsiteOrderIdempotencyRecord>();

  const adapter: WebsiteManagementRestAdapter = {
    async listPublishedPackages() {
      const items = Array.from(packagesMap.values()).filter(
        (p) => p.publicationStatus === 'published' && p.isEnabled
      );
      return { ok: true, packages: sortWebsitePackages(items) };
    },
    async listAllPackagesForAdmin() {
      return {
        ok: true,
        packages: sortWebsitePackages(Array.from(packagesMap.values())),
      };
    },
    async getPackageById(packageId: string) {
      return { ok: true, pkg: packagesMap.get(packageId) || null };
    },
    async upsertPackageForAdmin({ pkg }) {
      packagesMap.set(pkg.packageId, { ...pkg });
      return { ok: true, status: 200 };
    },
    async deletePackageForAdmin({ packageId }) {
      packagesMap.delete(packageId);
      return { ok: true, status: 200 };
    },
    async getOrderById(orderId: string) {
      return { ok: true, order: ordersMap.get(orderId) || null };
    },
    async getIdempotencyLock(idemId: string) {
      return { ok: true, lock: idemMap.get(idemId) || null };
    },
    async commitOrderAndIdempotency({ order, idempotency }) {
      if (idemMap.has(idempotency.idemId)) {
        return {
          ok: false,
          status: 409,
          errorCode: 'DUPLICATE_IDEMPOTENCY',
          errorMessage: 'DUPLICATE_IDEMPOTENCY',
        };
      }
      ordersMap.set(order.orderId, { ...order });
      idemMap.set(idempotency.idemId, { ...idempotency });
      return { ok: true, status: 200 };
    },
    async listOrdersByOwnerUid(ownerUid: string) {
      const own = Array.from(ordersMap.values()).filter(
        (o) => o.ownerUid === ownerUid
      );
      return { ok: true, orders: sortWebsiteOrdersNewestFirst(own) };
    },
    async listAllOrdersForAdmin() {
      return {
        ok: true,
        orders: sortWebsiteOrdersNewestFirst(Array.from(ordersMap.values())),
      };
    },
    async updateOrderForAdmin({ order }) {
      ordersMap.set(order.orderId, { ...order });
      return { ok: true, status: 200 };
    },
  };

  return { adapter, packagesMap, ordersMap, idemMap };
}

async function runTests() {
  console.log('======================================================================');
  console.log(' E-COMMERCE WEBSITE MODULE — 11-POINT VERIFICATION SUITE');
  console.log('======================================================================');

  const rootDir = process.cwd();
  const appTsx = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
  const shortcutsTsx = fs.readFileSync(
    path.join(rootDir, 'src/components/home/HomepageShortcutsGrid.tsx'),
    'utf8'
  );
  const adminPanelTsx = fs.readFileSync(
    path.join(rootDir, 'src/components/views/AdminPanelView.tsx'),
    'utf8'
  );
  const firestoreRules = fs.readFileSync(
    path.join(rootDir, 'firestore.rules'),
    'utf8'
  );

  // Test 1: Homepage remains intact
  assert.ok(
    appTsx.includes('<HeroBannerCarousel') &&
      appTsx.includes('<ScrollingNoticeBar') &&
      appTsx.includes('<HomepageShortcutsGrid') &&
      appTsx.includes('<ProductGrid'),
    'Main Dropshipping Homepage components must remain intact on /'
  );
  console.log('[PASS] [TEST-01] Main Al Fatiha Dropshipping Homepage is intact.');

  // Test 2: Shortcut #14 opens /services/ecommerce-website
  assert.ok(
    shortcutsTsx.includes("id: 'ecommerce-website'") &&
      shortcutsTsx.includes('index: 14') &&
      shortcutsTsx.includes("route: '/services/ecommerce-website'"),
    'Shortcut #14 must point to /services/ecommerce-website'
  );
  assert.ok(
    appTsx.includes("case '/services/ecommerce-website':") &&
      appTsx.includes('<EcommerceWebsiteServiceView'),
    '/services/ecommerce-website must render EcommerceWebsiteServiceView'
  );
  console.log('[PASS] [TEST-02] Shortcut #14 routes to /services/ecommerce-website -> EcommerceWebsiteServiceView.');

  const { adapter, ordersMap } = createInMemoryWebsiteAdapter();
  const adminUid = 'admin_super_01';
  const adminEmail = 'smhasibur01324@gmail.com';
  const adminToken = 'token_admin_01';

  // Test 3: Admin creates a package -> visible in User Interface (listPublishedPackages)
  const createPkgRes = await saveAuthoritativeWebsitePackage({
    adminUid,
    adminEmail,
    idToken: adminToken,
    adapter,
    input: {
      packageId: 'WEBPKG-FASHION-PRO',
      name: 'প্রিমিয়াম ফ্যাশন ই-কমার্স ওয়েবসাইট',
      category: 'ফ্যাশন ও ক্লোথিং',
      shortDescription: 'ফ্যাশন ও বুটিক ব্যবসার জন্য সম্পূর্ণ রেডিমেড অনলাইন স্টোর।',
      description: 'মোবাইল ফ্রেন্ডলি চেকআউট, কুরিয়ার ট্র্যাকিং ও অ্যাডমিন ড্যাশবোর্ডসহ পূর্ণাঙ্গ ওয়েবসাইট।',
      priceBdt: 12500,
      thumbnailImage: 'https://example.com/preview-main.jpg',
      previewImages: [
        'https://example.com/preview-main.jpg',
        'https://example.com/preview-2.jpg',
      ],
      features: [
        'আনলিমিটেড প্রোডাক্ট আপলোড',
        'অ্যাডমিন প্যানেল ও অর্ডার ট্র্যাকিং',
        'কুরিয়ার ইন্টিগ্রেশন সুবিধা',
      ],
      publicationStatus: 'published',
      isEnabled: true,
      sortOrder: 1,
    },
  });
  assert.equal(createPkgRes.statusCode, 201);
  assert.equal(createPkgRes.body.ok, true);

  const userPackagesAfterCreate = await adapter.listPublishedPackages();
  assert.equal(userPackagesAfterCreate.packages.length, 1);
  assert.equal(userPackagesAfterCreate.packages[0].name, 'প্রিমিয়াম ফ্যাশন ই-কমার্স ওয়েবসাইট');
  assert.equal(userPackagesAfterCreate.packages[0].priceBdt, 12500);
  console.log('[PASS] [TEST-03] Package added from Admin Panel is visible in User Interface.');

  // Test 4: Admin updates package price -> new price reflected in User Interface
  const updatePriceRes = await saveAuthoritativeWebsitePackage({
    adminUid,
    adminEmail,
    idToken: adminToken,
    adapter,
    input: {
      ...createPkgRes.body.package,
      priceBdt: 14900,
    },
  });
  assert.equal(updatePriceRes.statusCode, 200);
  const userPackagesAfterPriceChange = await adapter.listPublishedPackages();
  assert.equal(userPackagesAfterPriceChange.packages[0].priceBdt, 14900);
  console.log('[PASS] [TEST-04] Admin price update (12500 -> 14900 BDT) is immediately reflected.');

  // Test 5: Unpublished package cannot be ordered
  await saveAuthoritativeWebsitePackage({
    adminUid,
    adminEmail,
    idToken: adminToken,
    adapter,
    input: {
      ...updatePriceRes.body.package,
      publicationStatus: 'draft',
      isEnabled: false,
    },
  });
  const unpubList = await adapter.listPublishedPackages();
  assert.equal(unpubList.packages.length, 0);

  const orderOnUnpublishedRes = await placeAuthoritativeWebsiteOrder({
    callerUid: 'user_customer_01',
    callerEmail: 'customer1@example.com',
    idToken: 'token_user_01',
    adapter,
    input: {
      customerName: 'মোঃ রফিকুল ইসলাম',
      mobileNumber: '01712345678',
      email: 'customer1@example.com',
      businessName: 'রফিক ফ্যাশন হাউস',
      businessType: 'ফ্যাশন ও ক্লোথিং',
      websiteDescription: 'পাঞ্জাবি ও শাড়ি বিক্রির জন্য ওয়েবসাইট প্রয়োজন।',
      packageId: 'WEBPKG-FASHION-PRO',
      expectedPriceBdt: 14900,
      notes: 'সবুজ থিম হলে ভালো হয়।',
      idempotencyKey: 'user01_WEBPKGFASH_idemkey_unpub_001',
    },
  });
  assert.equal(orderOnUnpublishedRes.statusCode, 403);
  assert.equal(orderOnUnpublishedRes.body.errorCode, 'PACKAGE_UNAVAILABLE');
  console.log('[PASS] [TEST-05] Unpublished package is hidden from storefront and rejects new orders (403).');

  // Re-publish package for ordering tests
  await saveAuthoritativeWebsitePackage({
    adminUid,
    adminEmail,
    idToken: adminToken,
    adapter,
    input: {
      ...updatePriceRes.body.package,
      publicationStatus: 'published',
      isEnabled: true,
    },
  });

  // Test 6: User submits a valid order -> Unique Order ID generated & saved
  const validOrderRes = await placeAuthoritativeWebsiteOrder({
    callerUid: 'user_customer_01',
    callerEmail: 'customer1@example.com',
    idToken: 'token_user_01',
    adapter,
    input: {
      customerName: 'মোঃ রফিকুল ইসলাম',
      mobileNumber: '+8801712345678',
      email: 'customer1@example.com',
      businessName: 'রফিক ফ্যাশন হাউস',
      businessType: 'ফ্যাশন ও ক্লোথিং',
      websiteDescription: 'পাঞ্জাবি ও শাড়ি বিক্রির জন্য ওয়েবসাইট প্রয়োজন।',
      packageId: 'WEBPKG-FASHION-PRO',
      expectedPriceBdt: 14900,
      notes: 'সবুজ থিম হলে ভালো হয়।',
      idempotencyKey: 'user01_WEBPKGFASH_idemkey_valid_001',
    },
  });
  assert.equal(validOrderRes.statusCode, 201);
  assert.equal(validOrderRes.body.ok, true);
  assert.ok(validOrderRes.body.order?.orderId.startsWith('WEB-'));
  assert.equal(validOrderRes.body.order?.packagePriceBdt, 14900);
  assert.equal(validOrderRes.body.order?.status, 'Pending');
  assert.ok(
    validOrderRes.body.order?.notes?.includes('পাঞ্জাবি ও শাড়ি বিক্রির জন্য ওয়েবসাইট প্রয়োজন।')
  );
  const createdOrderId = validOrderRes.body.order!.orderId;
  console.log(`[PASS] [TEST-06] User order submitted with Unique Order ID (${createdOrderId}) and authoritative price 14900 BDT.`);

  // Test 7: Duplicate order prevention on repeated submit with same idempotencyKey
  const duplicateSubmitRes = await placeAuthoritativeWebsiteOrder({
    callerUid: 'user_customer_01',
    callerEmail: 'customer1@example.com',
    idToken: 'token_user_01',
    adapter,
    input: {
      customerName: 'মোঃ রফিকুল ইসলাম',
      mobileNumber: '01712345678',
      email: 'customer1@example.com',
      businessName: 'রফিক ফ্যাশন হাউস',
      businessType: 'ফ্যাশন ও ক্লোথিং',
      websiteDescription: 'পাঞ্জাবি ও শাড়ি বিক্রির জন্য ওয়েবসাইট প্রয়োজন।',
      packageId: 'WEBPKG-FASHION-PRO',
      expectedPriceBdt: 14900,
      notes: 'সবুজ থিম হলে ভালো হয়।',
      idempotencyKey: 'user01_WEBPKGFASH_idemkey_valid_001',
    },
  });
  assert.equal(duplicateSubmitRes.statusCode, 200);
  assert.equal(duplicateSubmitRes.body.deduplicated, true);
  assert.equal(duplicateSubmitRes.body.order?.orderId, createdOrderId);
  assert.equal(ordersMap.size, 1, 'Must not create a second order document');
  console.log('[PASS] [TEST-07] Duplicate submission prevented via idempotency lock (1 order in DB).');

  // Test 8: User cannot see another user's orders
  const otherUserOrders = await adapter.listOrdersByOwnerUid('user_customer_02', 'token_user_02');
  assert.equal(otherUserOrders.orders.length, 0);
  const firstUserOrders = await adapter.listOrdersByOwnerUid('user_customer_01', 'token_user_01');
  assert.equal(firstUserOrders.orders.length, 1);
  assert.ok(
    firestoreRules.includes('resource.data.ownerUid == request.auth.uid || isAdmin()'),
    'Firestore rules must restrict websiteOrders read/list to ownerUid or Admin'
  );
  console.log('[PASS] [TEST-08] User isolation verified: User 2 sees 0 orders of User 1.');

  // Test 9: User cannot tamper with Package Price or Order Status
  const tamperedPriceRes = await placeAuthoritativeWebsiteOrder({
    callerUid: 'user_customer_01',
    callerEmail: 'customer1@example.com',
    idToken: 'token_user_01',
    adapter,
    input: {
      customerName: 'মোঃ রফিকুল ইসলাম',
      mobileNumber: '01712345678',
      businessName: 'রফিক ফ্যাশন হাউস',
      businessType: 'ফ্যাশন ও ক্লোথিং',
      websiteDescription: 'টেস্ট',
      packageId: 'WEBPKG-FASHION-PRO',
      expectedPriceBdt: 500, // Tampered price (actual is 14900)
      status: 'Completed', // Tampered status
      idempotencyKey: 'user01_WEBPKGFASH_tampered_price_002',
    },
  });
  assert.equal(tamperedPriceRes.statusCode, 409);
  assert.equal(tamperedPriceRes.body.errorCode, 'PACKAGE_PRICE_MISMATCH');

  const unauthStatusUpdate = await updateAuthoritativeWebsiteOrderStatus({
    adminUid: '', // Non-admin
    idToken: 'token_user_01',
    adapter,
    input: {
      orderId: createdOrderId,
      status: 'Completed',
    },
  });
  assert.equal(unauthStatusUpdate.statusCode, 403);
  assert.ok(
    firestoreRules.includes("incoming().status == 'Pending'") &&
      firestoreRules.includes('allow update: if isAdmin()'),
    'Firestore rules must enforce Pending status on create and Admin-only update'
  );
  console.log('[PASS] [TEST-09] Price tampering (409) and unauthorized status manipulation (403) blocked.');

  // Test 10: Admin manages Order Status (Pending -> Confirmed -> In Progress -> Completed) and safely deletes package while preserving order history
  assert.ok(
    adminPanelTsx.includes("id: 'ecommerce_website_management'") &&
      adminPanelTsx.includes('<EcommerceWebsiteManagementTab'),
    'AdminPanelView must include E-commerce Website Management tab'
  );

  for (const nextStatus of ['Confirmed', 'In Progress', 'Completed'] as const) {
    const statusRes = await updateAuthoritativeWebsiteOrderStatus({
      adminUid,
      idToken: adminToken,
      adapter,
      input: {
        orderId: createdOrderId,
        status: nextStatus,
        adminNote: `অর্ডার এখন ${nextStatus} ধাপে রয়েছে।`,
      },
    });
    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.body.order?.status, nextStatus);
    assert.equal(statusRes.body.order?.packagePriceBdt, 14900);
  }

  const safeDeleteRes = await deleteAuthoritativeWebsitePackage({
    adminUid,
    packageId: 'WEBPKG-FASHION-PRO',
    idToken: adminToken,
    adapter,
  });
  assert.equal(safeDeleteRes.statusCode, 200);
  const allPackagesAfterDelete = await adapter.listAllPackagesForAdmin!(adminToken);
  assert.equal(allPackagesAfterDelete.packages.length, 0);

  // Verify existing order history remains 100% intact after package deletion
  const preservedOrders = await adapter.listAllOrdersForAdmin!(adminToken);
  assert.equal(preservedOrders.orders.length, 1);
  assert.equal(preservedOrders.orders[0].orderId, createdOrderId);
  assert.equal(preservedOrders.orders[0].packageNameSnapshot, 'প্রিমিয়াম ফ্যাশন ই-কমার্স ওয়েবসাইট');
  assert.equal(preservedOrders.orders[0].packagePriceBdt, 14900);
  assert.equal(preservedOrders.orders[0].status, 'Completed');
  console.log('[PASS] [TEST-10] Admin Package CRUD, Order Status progression, and Safe Delete (preserving order history) verified.');

  console.log('----------------------------------------------------------------------');
  console.log('SUMMARY: All 10 E-commerce Website Module Functional & Security Tests PASSED.');
  console.log('======================================================================');
}

runTests().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});

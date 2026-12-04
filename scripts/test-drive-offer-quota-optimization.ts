/**
 * Automated Verification Suite — Drive Offer & Drive Management Firestore Read Quota Optimization
 *
 * NOTE: Runs entirely locally using unit tests + an isolated in-memory Express server adapter.
 * Zero live Firebase writes, zero Rules/Index deploys, zero production mutations.
 *
 * Validates:
 * 1. Duplicate Request Coalescing (unit + concurrent HTTP requests -> 1 adapter read)
 * 2. Cursor Pagination (startAfter, 15/page, zero overlap across pages, filters, 10..20 clamping)
 * 3. KPI Aggregation Summary (count() adapter called once, 0 full-collection scans, exact counts)
 * 4. Cache Expiry & Mutation Invalidation (mock clock strict expiry, instant invalidation on writes)
 * 5. Security & User Isolation Under Caching (401/403 even with warm admin cache, strict per-UID keys)
 * 6. Listener Cleanup, Debounce Teardown & Storage Safety Audit (no permanent Drive onSnapshot, no PII in localStorage)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server.ts';
import {
  computeDriveManagementSummaryFromRecords,
  paginateDriveOffersInMemory,
  paginateDriveOrdersInMemory,
  type DriveOfferRestAdapter,
  type DriveOrderIdempotencyRecord,
} from '../src/server/driveOfferStore.ts';
import {
  InFlightRequestCoalescer,
  TtlMemoryCache,
  clampDrivePageSize,
  decodeDriveCursor,
  encodeDriveCursor,
} from '../src/utils/driveReadCache.ts';
import type {
  DriveOfferRecord,
  DriveOperatorRecord,
  DriveOrderRecord,
  DriveOrderStatus,
} from '../src/types/driveOffer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

interface AdapterCallCounters {
  listAllOperators: number;
  listAllOffers: number;
  listAllOrdersForAdmin: number;
  listOrdersByOwnerUid: number;
  listOffersPageForAdmin: number;
  listOrdersPageForAdmin: number;
  getManagementSummaryForAdmin: number;
}

function createInstrumentedDriveAdapter(delayMs = 20): DriveOfferRestAdapter & {
  operatorsMap: Map<string, DriveOperatorRecord>;
  offersMap: Map<string, DriveOfferRecord>;
  ordersMap: Map<string, DriveOrderRecord>;
  idemMap: Map<string, DriveOrderIdempotencyRecord>;
  counters: AdapterCallCounters;
  resetCounters: () => void;
} {
  const operatorsMap = new Map<string, DriveOperatorRecord>();
  const offersMap = new Map<string, DriveOfferRecord>();
  const ordersMap = new Map<string, DriveOrderRecord>();
  const idemMap = new Map<string, DriveOrderIdempotencyRecord>();

  const counters: AdapterCallCounters = {
    listAllOperators: 0,
    listAllOffers: 0,
    listAllOrdersForAdmin: 0,
    listOrdersByOwnerUid: 0,
    listOffersPageForAdmin: 0,
    listOrdersPageForAdmin: 0,
    getManagementSummaryForAdmin: 0,
  };

  const pause = () => new Promise((resolve) => setTimeout(resolve, delayMs));

  return {
    operatorsMap,
    offersMap,
    ordersMap,
    idemMap,
    counters,
    resetCounters() {
      counters.listAllOperators = 0;
      counters.listAllOffers = 0;
      counters.listAllOrdersForAdmin = 0;
      counters.listOrdersByOwnerUid = 0;
      counters.listOffersPageForAdmin = 0;
      counters.listOrdersPageForAdmin = 0;
      counters.getManagementSummaryForAdmin = 0;
    },

    async listAllOperators() {
      counters.listAllOperators += 1;
      await pause();
      return {
        ok: true,
        operators: Array.from(operatorsMap.values()).sort(
          (a, b) => a.sortOrder - b.sortOrder
        ),
      };
    },

    async getOperatorById(operatorId: string) {
      return { ok: true, operator: operatorsMap.get(operatorId) || null };
    },

    async upsertOperatorForAdmin({ operator }) {
      operatorsMap.set(operator.operatorId, operator);
      return { ok: true, status: 200 };
    },

    async deleteOperatorForAdmin({ operatorId }) {
      operatorsMap.delete(operatorId);
      return { ok: true, status: 200 };
    },

    async listAllOffers() {
      counters.listAllOffers += 1;
      await pause();
      return {
        ok: true,
        offers: Array.from(offersMap.values()).sort(
          (a, b) => a.sortOrder - b.sortOrder
        ),
      };
    },

    async getOfferById(offerId: string) {
      return { ok: true, offer: offersMap.get(offerId) || null };
    },

    async upsertOfferForAdmin({ offer }) {
      offersMap.set(offer.offerId, offer);
      return { ok: true, status: 200 };
    },

    async deleteOfferForAdmin({ offerId }) {
      offersMap.delete(offerId);
      return { ok: true, status: 200 };
    },

    async getOrderById(orderId: string) {
      return { ok: true, order: ordersMap.get(orderId) || null };
    },

    async getIdempotencyLock(idemId: string) {
      return { ok: true, lock: idemMap.get(idemId) || null };
    },

    async commitOrderAndIdempotency({ order, idempotency }) {
      ordersMap.set(order.orderId, order);
      idemMap.set(idempotency.idemId, idempotency);
      return { ok: true, status: 200 };
    },

    async listOrdersByOwnerUid(ownerUid: string) {
      counters.listOrdersByOwnerUid += 1;
      await pause();
      const list = Array.from(ordersMap.values())
        .filter((o) => o.ownerUid === ownerUid)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return { ok: true, orders: list };
    },

    async listAllOrdersForAdmin() {
      counters.listAllOrdersForAdmin += 1;
      await pause();
      return {
        ok: true,
        orders: Array.from(ordersMap.values()).sort((a, b) =>
          String(b.createdAt).localeCompare(String(a.createdAt))
        ),
      };
    },

    async listOffersPageForAdmin(params) {
      counters.listOffersPageForAdmin += 1;
      await pause();
      const page = paginateDriveOffersInMemory(Array.from(offersMap.values()), {
        pageSize: params.pageSize,
        cursor: params.cursor,
        operatorId: params.operatorId,
        category: params.category,
        status: params.status,
      });
      return {
        ok: true,
        items: page.items,
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
      };
    },

    async listOrdersPageForAdmin(params) {
      counters.listOrdersPageForAdmin += 1;
      await pause();
      const page = paginateDriveOrdersInMemory(Array.from(ordersMap.values()), {
        pageSize: params.pageSize,
        cursor: params.cursor,
        status: params.status,
        operatorId: params.operatorId,
        sortDir: params.sortDir,
      });
      return {
        ok: true,
        items: page.items,
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
      };
    },

    async getManagementSummaryForAdmin() {
      counters.getManagementSummaryForAdmin += 1;
      await pause();
      const computed = computeDriveManagementSummaryFromRecords(
        Array.from(offersMap.values()),
        Array.from(ordersMap.values())
      );
      return {
        ok: true,
        summary: {
          ...computed,
          source: 'aggregation_count',
        },
      };
    },

    async updateOrderForAdmin({ order }) {
      if (!ordersMap.has(order.orderId)) {
        return { ok: false, status: 404, errorCode: 'ORDER_NOT_FOUND' };
      }
      ordersMap.set(order.orderId, order);
      return { ok: true, status: 200 };
    },
  };
}

function seedFixtureData(adapter: ReturnType<typeof createInstrumentedDriveAdapter>) {
  const nowBase = Date.parse('2026-11-18T10:00:00.000Z');
  const ops: DriveOperatorRecord[] = [
    {
      operatorId: 'robi',
      name: 'Robi',
      nameBn: 'রবি',
      shortCode: 'ROBI',
      slug: 'robi',
      logoUrl: '',
      brandColor: '#E11D48',
      isActive: true,
      sortOrder: 1,
      createdAt: new Date(nowBase).toISOString(),
      updatedAt: new Date(nowBase).toISOString(),
    },
    {
      operatorId: 'gp',
      name: 'Grameenphone',
      nameBn: 'গ্রামীণফোন',
      shortCode: 'GP',
      slug: 'gp',
      logoUrl: '',
      brandColor: '#0284C7',
      isActive: true,
      sortOrder: 2,
      createdAt: new Date(nowBase).toISOString(),
      updatedAt: new Date(nowBase).toISOString(),
    },
  ];
  ops.forEach((op) => adapter.operatorsMap.set(op.operatorId, op));

  // 35 offers: 25 active, 10 inactive; split across robi & gp
  for (let i = 1; i <= 35; i += 1) {
    const isRobi = i % 2 === 1;
    const isActive = i <= 25;
    const offerId = `OFF-${String(i).padStart(3, '0')}`;
    const createdAt = new Date(nowBase + i * 60_000).toISOString();
    adapter.offersMap.set(offerId, {
      offerId,
      operatorId: isRobi ? 'robi' : 'gp',
      operatorNameSnapshot: isRobi ? 'Robi' : 'Grameenphone',
      operatorLogoSnapshot: '',
      category: i % 3 === 0 ? 'minute' : i % 2 === 0 ? 'internet' : 'bundle',
      offerName: `Drive Pack #${i}`,
      internetAmount: `${10 + i} GB`,
      minuteAmount: `${100 + i * 10} Min`,
      smsAmount: '',
      validity: '30 দিন',
      cashbackText: '50 টাকা',
      packageCode: `PKG-${String(i).padStart(3, '0')}`,
      sellingPriceBdt: 300 + i * 10,
      simType: 'prepaid',
      description: 'Test offer description',
      isActive,
      sortOrder: i,
      createdAt,
      updatedAt: createdAt,
    });
  }

  // 35 orders across all 5 statuses & 2 users (uid_user_a, uid_user_b)
  const statuses: DriveOrderStatus[] = [
    'Pending',
    'Processing',
    'Completed',
    'Failed',
    'Cancelled',
  ];
  for (let i = 1; i <= 35; i += 1) {
    const orderId = `DRVORD-${String(i).padStart(3, '0')}`;
    const status = statuses[(i - 1) % statuses.length];
    const ownerUid = i % 2 === 1 ? 'uid_user_a' : 'uid_user_b';
    const isRobi = i % 2 === 1;
    const createdAt = new Date(nowBase + i * 60_000).toISOString();
    adapter.ordersMap.set(orderId, {
      orderId,
      ownerUid,
      ownerName: ownerUid === 'uid_user_a' ? 'User A' : 'User B',
      ownerEmail: ownerUid === 'uid_user_a' ? 'a@example.com' : 'b@example.com',
      customerMobile: `01700000${String(i).padStart(3, '0')}`,
      operatorId: isRobi ? 'robi' : 'gp',
      operatorNameSnapshot: isRobi ? 'Robi' : 'Grameenphone',
      operatorLogoSnapshot: '',
      offerId: 'OFF-001',
      offerNameSnapshot: 'Drive Pack #1',
      categorySnapshot: 'bundle',
      internetAmountSnapshot: '11 GB',
      minuteAmountSnapshot: '110 Min',
      smsAmountSnapshot: '',
      validitySnapshot: '30 দিন',
      cashbackSnapshot: '50 টাকা',
      packageCodeSnapshot: 'PKG-001',
      descriptionSnapshot: 'Test',
      simType: 'prepaid',
      orderAmountBdt: 310,
      paymentMethod: 'platform_wallet_request',
      paymentMethodLabelBn: 'ওয়ালেট',
      paymentStatus: status === 'Completed' ? 'Paid' : 'Pending',
      paymentInfoSnapshot: 'ওয়ালেট',
      status,
      statusHistory: [],
      adminNote: '',
      idempotencyKey: `idem_seed_${String(i).padStart(8, '0')}`,
      createdAt,
      updatedAt: createdAt,
    });
  }
}

async function reqJson(
  baseUrl: string,
  method: string,
  route: string,
  token?: string,
  body?: Record<string, unknown>
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  let passed = 0;
  const runCheck = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  };

  console.log('\n=== Drive Offer Firestore Quota Optimization Verification (Local/Mock) ===\n');

  // -------------------------------------------------------------------------
  // 1. Unit Tests: TTL Cache Expiry, Coalescing, Cursor Codec & Clamping
  // -------------------------------------------------------------------------
  await runCheck('Cache Expiry Test (unit): hit before TTL, strict eviction at/after TTL (never serves stale)', () => {
    let fakeNow = 1_000_000;
    const cache = new TtlMemoryCache<{ count: number }>({
      defaultTtlMs: 30_000,
      nowFn: () => fakeNow,
    });

    cache.set('k1', { count: 42 }, 10_000);
    const before = cache.get('k1');
    assert.equal(before.hit, true);
    assert.equal(before.value?.count, 42);

    // Advance 9.999s -> still valid
    fakeNow += 9_999;
    assert.equal(cache.get('k1').hit, true);

    // Advance 1ms -> exact expiry boundary -> MUST miss & evict
    fakeNow += 1;
    const expired = cache.get('k1');
    assert.equal(expired.hit, false);
    assert.equal(expired.value, undefined);
    assert.equal(cache.size(), 0);
  });

  await runCheck('Duplicate Request Test (unit): InFlightRequestCoalescer deduplicates 10 concurrent calls into 1', async () => {
    const coalescer = new InFlightRequestCoalescer();
    let executions = 0;
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        coalescer.run('same-key', async () => {
          executions += 1;
          await new Promise((r) => setTimeout(r, 25));
          return { ok: true, seq: executions };
        })
      )
    );
    assert.equal(executions, 1, 'Expected exactly 1 underlying execution for 10 concurrent identical calls');
    assert.equal(coalescer.activeCount(), 0, 'Coalescer must clean up pending entry in finally');
    results.forEach((r) => assert.equal(r.seq, 1));
  });

  await runCheck('Pagination Cursor & PageSize Clamp Test (unit): round-trip codec + 10..20 clamp', () => {
    const token = encodeDriveCursor({ v: 15, id: 'OFF-015', f: 'sortOrder' });
    const decoded = decodeDriveCursor(token);
    assert.deepEqual(decoded, { v: 15, id: 'OFF-015', f: 'sortOrder' });
    assert.equal(decodeDriveCursor('invalid!!!token'), null);
    assert.equal(clampDrivePageSize(undefined), 15);
    assert.equal(clampDrivePageSize(3), 10);
    assert.equal(clampDrivePageSize(100), 20);
    assert.equal(clampDrivePageSize(15), 15);
  });

  // -------------------------------------------------------------------------
  // 2. Integration Tests: Isolated Express Server + Instrumented Mock Adapter
  // -------------------------------------------------------------------------
  const adapter = createInstrumentedDriveAdapter(25);
  seedFixtureData(adapter);

  const mockTokens = new Map<string, { localId: string; email: string }>([
    ['TOKEN_ADMIN', { localId: 'uid_admin', email: 'ops-admin@alfatiha.test' }],
    ['TOKEN_USER_A', { localId: 'uid_user_a', email: 'a@example.com' }],
    ['TOKEN_USER_B', { localId: 'uid_user_b', email: 'b@example.com' }],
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

  await new Promise<void>((resolve) =>
    mockAuthServer.listen(0, '127.0.0.1', resolve)
  );
  const mockAuthPort = (mockAuthServer.address() as any).port;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = `127.0.0.1:${mockAuthPort}`;

  const serverInfo = await startServer({
    port: 0,
    skipVite: true,
    driveOfferAdapter: adapter,
    lookupAdminsDoc: async (uid: string) =>
      uid === 'uid_admin'
        ? { uid: 'uid_admin', email: 'ops-admin@alfatiha.test', active: true }
        : null,
  });

  const server = serverInfo.server as http.Server;
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await runCheck('Duplicate Request Test (API): 8 concurrent /api/drive-offer/catalog -> 1 adapter read + subsequent cache hit', async () => {
      adapter.resetCounters();
      const responses = await Promise.all(
        Array.from({ length: 8 }, () => reqJson(baseUrl, 'GET', '/api/drive-offer/catalog'))
      );
      responses.forEach((r) => {
        assert.equal(r.status, 200);
        assert.equal(r.data.ok, true);
        assert.equal(r.data.operators.length, 2);
        assert.equal(r.data.offers.length, 25); // active only
      });
      assert.equal(adapter.counters.listAllOperators, 1, 'Expected 1 operator read across 8 concurrent requests');
      assert.equal(adapter.counters.listAllOffers, 1, 'Expected 1 offer read across 8 concurrent requests');

      // Follow-up within TTL -> 0 new adapter reads!
      const cachedRes = await reqJson(baseUrl, 'GET', '/api/drive-offer/catalog');
      assert.equal(cachedRes.status, 200);
      assert.equal(cachedRes.data.fromCache, true);
      assert.equal(adapter.counters.listAllOperators, 1);
      assert.equal(adapter.counters.listAllOffers, 1);
    });

    await runCheck('KPI Aggregation Test (API): 6 concurrent /api/admin/drive-offer/summary -> 1 aggregation call, 0 full scans, exact counts', async () => {
      adapter.resetCounters();
      const responses = await Promise.all(
        Array.from({ length: 6 }, () =>
          reqJson(baseUrl, 'GET', '/api/admin/drive-offer/summary', 'TOKEN_ADMIN')
        )
      );
      responses.forEach((r) => {
        assert.equal(r.status, 200);
        assert.equal(r.data.ok, true);
        assert.equal(r.data.summary.totalOffers, 35);
        assert.equal(r.data.summary.activeOffers, 25);
        assert.equal(r.data.summary.inactiveOffers, 10);
        assert.equal(r.data.summary.totalOrders, 35);
        assert.equal(r.data.summary.pendingOrders, 7);
        assert.equal(r.data.summary.processingOrders, 7);
        assert.equal(r.data.summary.completedOrders, 7);
        assert.equal(r.data.summary.failedOrders, 7);
        assert.equal(r.data.summary.cancelledOrders, 7);
        assert.equal(r.data.summary.source, 'aggregation_count');
      });
      assert.equal(adapter.counters.getManagementSummaryForAdmin, 1);
      assert.equal(adapter.counters.listAllOffers, 0, 'Summary must NOT scan full driveOffers');
      assert.equal(adapter.counters.listAllOrdersForAdmin, 0, 'Summary must NOT scan full driveOrders');
    });

    await runCheck('Pagination Test (API Orders): 35 orders -> Page 1 (15), Page 2 (15), Page 3 (5) with 0 overlap + clamping', async () => {
      adapter.resetCounters();
      const p1 = await reqJson(baseUrl, 'GET', '/api/admin/drive-offer/orders?pageSize=15', 'TOKEN_ADMIN');
      assert.equal(p1.status, 200);
      assert.equal(p1.data.items.length, 15);
      assert.equal(p1.data.hasMore, true);
      assert.ok(p1.data.nextCursor);

      const p2 = await reqJson(
        baseUrl,
        'GET',
        `/api/admin/drive-offer/orders?pageSize=15&cursor=${encodeURIComponent(p1.data.nextCursor)}`,
        'TOKEN_ADMIN'
      );
      assert.equal(p2.status, 200);
      assert.equal(p2.data.items.length, 15);
      assert.equal(p2.data.hasMore, true);
      assert.ok(p2.data.nextCursor);

      const p3 = await reqJson(
        baseUrl,
        'GET',
        `/api/admin/drive-offer/orders?pageSize=15&cursor=${encodeURIComponent(p2.data.nextCursor)}`,
        'TOKEN_ADMIN'
      );
      assert.equal(p3.status, 200);
      assert.equal(p3.data.items.length, 5);
      assert.equal(p3.data.hasMore, false);
      assert.equal(p3.data.nextCursor, null);

      const allIds = [...p1.data.items, ...p2.data.items, ...p3.data.items].map((o: any) => o.orderId);
      assert.equal(new Set(allIds).size, 35, 'All 35 orders must be unique with zero page overlap');
      assert.equal(adapter.counters.listAllOrdersForAdmin, 0, 'Paginated route must NOT run full-collection listAllOrdersForAdmin');

      // Verify clamping: requesting pageSize=500 is capped to 20
      const clamped = await reqJson(baseUrl, 'GET', '/api/admin/drive-offer/orders?pageSize=500', 'TOKEN_ADMIN');
      assert.equal(clamped.data.items.length, 20);
      assert.equal(clamped.data.pageSize, 20);

      // Verify filtered pagination: status=Pending -> 7 items total
      const pendingOnly = await reqJson(
        baseUrl,
        'GET',
        '/api/admin/drive-offer/orders?pageSize=15&status=Pending',
        'TOKEN_ADMIN'
      );
      assert.equal(pendingOnly.data.items.length, 7);
      assert.equal(pendingOnly.data.hasMore, false);
      pendingOnly.data.items.forEach((o: any) => assert.equal(o.status, 'Pending'));
    });

    await runCheck('Pagination Test (API Offers): 35 offers -> 15 + 15 + 5 with 0 overlap + operator filter', async () => {
      adapter.resetCounters();
      const p1 = await reqJson(baseUrl, 'GET', '/api/admin/drive-offer/offers?pageSize=15', 'TOKEN_ADMIN');
      const p2 = await reqJson(
        baseUrl,
        'GET',
        `/api/admin/drive-offer/offers?pageSize=15&cursor=${encodeURIComponent(p1.data.nextCursor)}`,
        'TOKEN_ADMIN'
      );
      const p3 = await reqJson(
        baseUrl,
        'GET',
        `/api/admin/drive-offer/offers?pageSize=15&cursor=${encodeURIComponent(p2.data.nextCursor)}`,
        'TOKEN_ADMIN'
      );
      assert.equal(p1.data.items.length, 15);
      assert.equal(p2.data.items.length, 15);
      assert.equal(p3.data.items.length, 5);
      assert.equal(p3.data.hasMore, false);
      const ids = [...p1.data.items, ...p2.data.items, ...p3.data.items].map((o: any) => o.offerId);
      assert.equal(new Set(ids).size, 35);
      assert.equal(adapter.counters.listAllOffers, 0, 'Paginated route must NOT run full-collection listAllOffers');

      // Filter by status=inactive -> 10 items
      const inactive = await reqJson(
        baseUrl,
        'GET',
        '/api/admin/drive-offer/offers?pageSize=15&status=inactive',
        'TOKEN_ADMIN'
      );
      assert.equal(inactive.data.items.length, 10);
      inactive.data.items.forEach((o: any) => assert.equal(o.isActive, false));
    });

    await runCheck('Cache Invalidation on Mutations Test: save offer & update order status immediately invalidate caches', async () => {
      // Warm summary + user A orders cache
      const warmSummary = await reqJson(baseUrl, 'GET', '/api/admin/drive-offer/summary', 'TOKEN_ADMIN');
      assert.equal(warmSummary.data.fromCache, true);
      assert.equal(warmSummary.data.summary.totalOffers, 35);

      const userAWarm1 = await reqJson(baseUrl, 'GET', '/api/drive-offer/orders/my', 'TOKEN_USER_A');
      assert.equal(userAWarm1.status, 200);
      const userAWarm2 = await reqJson(baseUrl, 'GET', '/api/drive-offer/orders/my', 'TOKEN_USER_A');
      assert.equal(userAWarm2.data.fromCache, true);

      // Admin adds offer #36 -> summary & catalog cache MUST invalidate
      const saveOffer = await reqJson(baseUrl, 'POST', '/api/admin/drive-offer/offers/save', 'TOKEN_ADMIN', {
        operatorId: 'robi',
        category: 'bundle',
        offerName: 'Fresh Offer 36',
        sellingPriceBdt: 599,
        simType: 'prepaid',
        isActive: true,
        sortOrder: 36,
      });
      assert.equal(saveOffer.status, 200);
      const freshSummary = await reqJson(baseUrl, 'GET', '/api/admin/drive-offer/summary', 'TOKEN_ADMIN');
      assert.equal(freshSummary.data.fromCache, false);
      assert.equal(freshSummary.data.summary.totalOffers, 36);
      assert.equal(freshSummary.data.summary.activeOffers, 26);

      // Admin updates User A's DRVORD-001 (Pending -> Completed) -> summary & user A cache MUST invalidate
      const updRes = await reqJson(
        baseUrl,
        'POST',
        '/api/admin/drive-offer/orders/update-status',
        'TOKEN_ADMIN',
        { orderId: 'DRVORD-001', status: 'Completed', adminNote: 'Activated' }
      );
      assert.equal(updRes.status, 200);

      const afterUpdUserA = await reqJson(baseUrl, 'GET', '/api/drive-offer/orders/my', 'TOKEN_USER_A');
      assert.equal(afterUpdUserA.data.fromCache, false, 'User A cache must be invalidated after admin status update');
      const updatedOrder = afterUpdUserA.data.orders.find((o: any) => o.orderId === 'DRVORD-001');
      assert.equal(updatedOrder?.status, 'Completed');
    });

    await runCheck('Security & User Isolation Under Caching Test: 401/403 enforced even with warm cache + per-UID isolation', async () => {
      // Warm admin summary & orders cache
      await reqJson(baseUrl, 'GET', '/api/admin/drive-offer/summary', 'TOKEN_ADMIN');
      await reqJson(baseUrl, 'GET', '/api/admin/drive-offer/orders?pageSize=15', 'TOKEN_ADMIN');

      // Unauthenticated -> 401
      const unauthSummary = await reqJson(baseUrl, 'GET', '/api/admin/drive-offer/summary');
      assert.equal(unauthSummary.status, 401);

      // Non-admin user -> 403 (must NEVER get cached admin data!)
      const forbiddenSummary = await reqJson(baseUrl, 'GET', '/api/admin/drive-offer/summary', 'TOKEN_USER_A');
      assert.equal(forbiddenSummary.status, 403);
      const forbiddenOrders = await reqJson(
        baseUrl,
        'GET',
        '/api/admin/drive-offer/orders?pageSize=15',
        'TOKEN_USER_A'
      );
      assert.equal(forbiddenOrders.status, 403);

      // User A vs User B order cache isolation
      const userAOrders = await reqJson(baseUrl, 'GET', '/api/drive-offer/orders/my', 'TOKEN_USER_A');
      const userBOrders = await reqJson(baseUrl, 'GET', '/api/drive-offer/orders/my', 'TOKEN_USER_B');
      assert.ok(userAOrders.data.orders.length > 0);
      assert.ok(userBOrders.data.orders.length > 0);
      userAOrders.data.orders.forEach((o: any) => assert.equal(o.ownerUid, 'uid_user_a'));
      userBOrders.data.orders.forEach((o: any) => assert.equal(o.ownerUid, 'uid_user_b'));
    });

    // -------------------------------------------------------------------------
    // 3. Static Listener Cleanup, Debounce & Storage Safety Verification
    // -------------------------------------------------------------------------
    await runCheck('Listener Cleanup & Anti-Double-Fetch Audit: zero permanent Drive onSnapshot listeners in views', () => {
      const adminTabSrc = fs.readFileSync(
        path.join(ROOT_DIR, 'src/components/admin/DriveManagementTab.tsx'),
        'utf8'
      );
      const userViewSrc = fs.readFileSync(
        path.join(ROOT_DIR, 'src/components/views/DriveOfferView.tsx'),
        'utf8'
      );
      const cacheUtilSrc = fs.readFileSync(
        path.join(ROOT_DIR, 'src/utils/driveReadCache.ts'),
        'utf8'
      );
      const rulesSrc = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');

      // DriveManagementTab checks
      assert.equal(adminTabSrc.includes('subscribeToAllDriveOperatorsForAdmin'), false);
      assert.equal(adminTabSrc.includes('subscribeToAllDriveOffersForAdmin'), false);
      assert.equal(adminTabSrc.includes('subscribeToAllDriveOrdersForAdmin'), false);
      assert.equal(adminTabSrc.includes('onSnapshot'), false);
      assert.ok(adminTabSrc.includes('fetchAdminDriveSummaryCached'));
      assert.ok(adminTabSrc.includes('fetchAdminDriveOffersPage'));
      assert.ok(adminTabSrc.includes('fetchAdminDriveOrdersPage'));
      assert.ok(adminTabSrc.includes('window.clearTimeout(timer)'));
      assert.ok(adminTabSrc.includes('isMountedRef.current = false'));

      // DriveOfferView checks
      assert.equal(userViewSrc.includes('subscribeToActiveDriveOperators'), false);
      assert.equal(userViewSrc.includes('subscribeToActiveDriveOffers'), false);
      assert.equal(userViewSrc.includes('subscribeToMyDriveOrders'), false);
      assert.ok(userViewSrc.includes('fetchDriveCatalogCached'));
      assert.ok(userViewSrc.includes('fetchMyDriveOrdersCached'));
      assert.ok(userViewSrc.includes('clearPrivateDriveOrderCache()'));
      assert.ok(userViewSrc.includes('isQuotaCircuitOpen()'));
      assert.ok(userViewSrc.includes('if (unsubWallet) unsubWallet()'));
      assert.ok(userViewSrc.includes('window.clearTimeout(timer)'));

      // Zero browser storage persistence for PII in driveReadCache.ts (executable code)
      const cacheCodeWithoutComments = cacheUtilSrc
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      assert.equal(/\blocalStorage\b/.test(cacheCodeWithoutComments), false);
      assert.equal(/\bsessionStorage\b/.test(cacheCodeWithoutComments), false);

      // Security rules intact
      assert.ok(rulesSrc.includes('match /driveOperators/{operatorId}'));
      assert.ok(rulesSrc.includes('match /driveOffers/{offerId}'));
      assert.ok(rulesSrc.includes('match /driveOrders/{orderId}'));
      assert.ok(rulesSrc.includes('match /driveOrderIdempotency/{idemId}'));
    });

    console.log(`\nALL ${passed} DRIVE OFFER QUOTA OPTIMIZATION CHECKS PASSED (LOCAL/MOCK).\n`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockAuthServer.close(() => resolve()));
  }
}

main().catch((err) => {
  console.error('\n[FAIL]', err);
  process.exit(1);
});

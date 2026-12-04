/**
 * Complete System Integration & Regression Verification Suite
 * Exercises live Express backend routes, auth/authz, HMAC source-token order creation,
 * public catalog mediation, wallet & tiered withdrawal fees, ZiniPay sandbox 15 scenarios,
 * 16-project ON/OFF enforcement, STG independence, Micro Job/Job Post integration,
 * Affiliate settings, and CORS allowlist behavior.
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { startServer } from '../server.ts';
import type { DropshippingOrderPersistenceAdapter } from '../src/server/dropshippingOrderBackend.ts';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function record(id: string, name: string, passed: boolean, detail: string) {
  results.push({ id, name, passed, detail });
  console.log(`${passed ? 'PASS' : 'FAIL'} [${id}] ${name} — ${detail}`);
}

async function jsonReq(
  baseUrl: string,
  method: string,
  route: string,
  opts?: { token?: string; body?: unknown; headers?: Record<string, string> }
) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(opts?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(opts?.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    ...(opts?.headers || {}),
  };
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, json, text };
}

async function run() {
  const tempStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-int-test-'));
  process.env.ORDER_SOURCE_TOKEN_SECRET = 'test-shared-hmac-secret-32-chars-minimum-ok';
  process.env.ALLOWED_FRONTEND_ORIGINS = 'https://ais-pre-zf2l7oudgsmqn3prhtckew-29914230661.asia-southeast1.run.app';
  process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED = 'false';

  const seededOrders = new Map<string, Record<string, any>>();
  const seededProducts = new Map<string, Record<string, any>>([
    [
      'PRD-STD-1',
      {
        id: 'PRD-STD-1',
        name: 'Standard Shirt',
        publicationStatus: 'published',
        resellerBasePriceBdt: 350,
        isBoosting: false,
        featured: false,
      },
    ],
    [
      'PRD-BOOST-1',
      {
        id: 'PRD-BOOST-1',
        name: 'Boosting Watch',
        publicationStatus: 'published',
        resellerBasePriceBdt: 500,
        isBoosting: true,
        featured: true,
      },
    ],
    [
      'PRD-CUSTOM-1',
      {
        id: 'PRD-CUSTOM-1',
        name: 'Custom Mug',
        publicationStatus: 'published',
        resellerBasePriceBdt: 250,
        isCustomizable: true,
      },
    ],
  ]);

  const mockOrderAdapter: DropshippingOrderPersistenceAdapter = {
    async getUserAccountStatus(uid: string) {
      return uid === 'uid-suspended' ? 'suspended' : 'active';
    },
    async getProductById(productId: string) {
      return seededProducts.get(productId) || null;
    },
    async getExistingOrderById(orderId: string) {
      return seededOrders.get(orderId) || null;
    },
    async persistOrderAtomically({ orderId, orderDoc }) {
      seededOrders.set(orderId, { ...orderDoc });
    },
  };

  const makeTestToken = (uid: string, email: string) => {
    const h = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const p = Buffer.from(
      JSON.stringify({
        user_id: uid,
        sub: uid,
        email,
        email_verified: true,
        iat: Math.floor(Date.now() / 1000) - 60,
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString('base64url');
    return `${h}.${p}.sig`;
  };

  const ADMIN_TOKEN = makeTestToken('uid-super-admin', 'smhasibur01324@gmail.com');
  const RESELLER_TOKEN = makeTestToken('uid-reseller-1', 'reseller1@example.com');
  const SUSPENDED_TOKEN = makeTestToken('uid-suspended', 'suspended@example.com');

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    if (url.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const parsedBody = JSON.parse(String(init?.body || '{}'));
      const tok = String(parsedBody.idToken || '');
      const parts = tok.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        return new Response(
          JSON.stringify({
            users: [
              {
                localId: payload.sub || payload.user_id,
                email: payload.email,
                emailVerified: payload.email_verified !== false,
                disabled: false,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return realFetch(input, init);
  }) as typeof fetch;

  const { server } = await startServer({
    port: 0,
    skipVite: true,
    platformStateDir: tempStateDir,
    dropshippingOrderAdapter: mockOrderAdapter,
    lookupAdminsDoc: async (uid: string) =>
      uid === 'uid-super-admin' ? { uid, email: 'smhasibur01324@gmail.com' } : null,
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 3000;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health & readiness diagnostics
    const health = await jsonReq(baseUrl, 'GET', '/api/health');
    record(
      'INT-01',
      'GET /api/health returns readiness flags without leaking secrets',
      health.status === 200 &&
        health.json?.ok === true &&
        health.json?.orderSourceTokenSecretConfigured === true &&
        health.json?.microJobAutoPayoutsEnabled === false,
      `status=${health.status}, orderSecret=${health.json?.orderSourceTokenSecretConfigured}, autoPayout=${health.json?.microJobAutoPayoutsEnabled}`
    );

    // 2. ZiniPay public config (Job Post fix)
    const ziniPub = await jsonReq(baseUrl, 'GET', '/api/zinipay/public-config');
    record(
      'INT-02',
      'GET /api/zinipay/public-config returns valid JSON config object',
      ziniPub.status === 200 &&
        ziniPub.json?.ok === true &&
        typeof ziniPub.json?.config?.enabled === 'boolean' &&
        Array.isArray(ziniPub.json?.config?.enabledMethods),
      `status=${ziniPub.status}, enabled=${ziniPub.json?.config?.enabled}, mode=${ziniPub.json?.config?.mode}`
    );

    // 3. Unknown API route returns JSON 404 (never HTML HTTP 200)
    const unknownApi = await jsonReq(baseUrl, 'GET', '/api/does-not-exist-check');
    record(
      'INT-03',
      'Unknown /api/* returns structured JSON 404 (never HTML HTTP 200)',
      unknownApi.status === 404 && unknownApi.json?.ok === false && unknownApi.json?.errorCode === 'API_ROUTE_NOT_FOUND',
      `status=${unknownApi.status}, errorCode=${unknownApi.json?.errorCode}`
    );

    // 4. CORS allowlist check
    const corsOk = await jsonReq(baseUrl, 'OPTIONS', '/api/health', {
      headers: {
        Origin: 'https://ais-pre-zf2l7oudgsmqn3prhtckew-29914230661.asia-southeast1.run.app',
      },
    });
    const corsBlocked = await jsonReq(baseUrl, 'GET', '/api/health', {
      headers: { Origin: 'https://evil-untrusted-origin.example' },
    });
    record(
      'INT-04',
      'Strict CORS allowlist allows configured origin and omits header for untrusted origin',
      corsOk.status === 204 &&
        corsOk.headers.get('access-control-allow-origin') ===
          'https://ais-pre-zf2l7oudgsmqn3prhtckew-29914230661.asia-southeast1.run.app' &&
        corsBlocked.headers.get('access-control-allow-origin') === null,
      `allowedStatus=${corsOk.status}, blockedAcao=${corsBlocked.headers.get('access-control-allow-origin')}`
    );

    // 5. Auth/Authz enforcement on admin & protected routes
    const unauthAdmin = await jsonReq(baseUrl, 'POST', '/api/admin/platform/project-availability', {
      body: { projectId: 'new_products', enabled: false },
    });
    const nonAdminPost = await jsonReq(baseUrl, 'POST', '/api/admin/platform/project-availability', {
      token: RESELLER_TOKEN,
      body: { projectId: 'new_products', enabled: false },
    });
    record(
      'INT-05',
      'Admin project-availability endpoint rejects unauthenticated & non-admin callers',
      unauthAdmin.status === 401 && nonAdminPost.status === 403,
      `unauth=${unauthAdmin.status}, nonAdmin=${nonAdminPost.status}`
    );

    // 6. STG independence on global project availability API
    const stgAttempt = await jsonReq(baseUrl, 'POST', '/api/admin/platform/project-availability', {
      token: ADMIN_TOKEN,
      body: { projectId: 'stg_regular', enabled: false },
    });
    record(
      'INT-06',
      'Global 16-project availability API rejects STG project IDs (STG managed separately)',
      stgAttempt.status === 400 && stgAttempt.json?.errorCode === 'STG_MANAGED_SEPARATELY',
      `status=${stgAttempt.status}, errorCode=${stgAttempt.json?.errorCode}`
    );

    // 7. Dropshipping order flow with HMAC source-token & idempotent replay
    const srcTokRes = await jsonReq(baseUrl, 'POST', '/api/orders/source-token', {
      token: RESELLER_TOKEN,
      body: { sourceProject: 'new_products', productIds: ['PRD-STD-1'] },
    });
    const orderPayload = {
      orderId: 'ORD-INT-1001',
      productId: 'PRD-STD-1',
      quantity: 2,
      basePricePerUnitBdt: 350,
      sellingPricePerUnitBdt: 500,
      deliveryChargeBdt: 80,
      customerFullName: 'Karim Uddin',
      customerMobile: '01711223344',
      idempotencyKey: 'idem-int-1001',
    };
    const createRes = await jsonReq(baseUrl, 'POST', '/api/orders/create', {
      token: RESELLER_TOKEN,
      body: {
        sourceProject: 'new_products',
        sourceToken: srcTokRes.json?.sourceToken,
        order: orderPayload,
      },
    });
    const replayRes = await jsonReq(baseUrl, 'POST', '/api/orders/create', {
      token: RESELLER_TOKEN,
      body: {
        sourceProject: 'new_products',
        sourceToken: srcTokRes.json?.sourceToken,
        order: orderPayload,
      },
    });
    record(
      'INT-07',
      'Authoritative dropshipping order creation + HMAC verification + idempotent replay',
      srcTokRes.status === 200 &&
        createRes.status === 201 &&
        createRes.json?.order?.orderSourceVerifiedBy === 'server' &&
        replayRes.status === 200 &&
        replayRes.json?.idempotentReplay === true,
      `tok=${srcTokRes.status}, create=${createRes.status}, replay=${replayRes.status}/${replayRes.json?.idempotentReplay}`
    );

    // 8. Tampered source token & price floor tamper blocked
    const tamperedTokRes = await jsonReq(baseUrl, 'POST', '/api/orders/create', {
      token: RESELLER_TOKEN,
      body: {
        sourceProject: 'new_products',
        sourceToken: `${srcTokRes.json?.sourceToken}tamper`,
        order: { ...orderPayload, orderId: 'ORD-INT-1002' },
      },
    });
    const lowPriceRes = await jsonReq(baseUrl, 'POST', '/api/orders/create', {
      token: RESELLER_TOKEN,
      body: {
        sourceProject: 'new_products',
        sourceToken: srcTokRes.json?.sourceToken,
        order: { ...orderPayload, orderId: 'ORD-INT-1003', basePricePerUnitBdt: 100, sellingPricePerUnitBdt: 200 },
      },
    });
    record(
      'INT-08',
      'Tampered HMAC token (403) and below-catalog price manipulation (400) rejected',
      tamperedTokRes.status === 403 &&
        tamperedTokRes.json?.errorCode === 'TAMPERED_SOURCE_TOKEN' &&
        lowPriceRes.status === 400 &&
        lowPriceRes.json?.errorCode === 'PRICE_BELOW_CATALOG_BASE',
      `tamper=${tamperedTokRes.status}/${tamperedTokRes.json?.errorCode}, lowPrice=${lowPriceRes.status}/${lowPriceRes.json?.errorCode}`
    );

    // 9. Turn OFF customizable_products -> custom order signal claiming all_products MUST fail closed
    const offCustom = await jsonReq(baseUrl, 'POST', '/api/admin/platform/project-availability', {
      token: ADMIN_TOKEN,
      body: { projectId: 'customizable_products', enabled: false },
    });
    const allProdTok = await jsonReq(baseUrl, 'POST', '/api/orders/source-token', {
      token: RESELLER_TOKEN,
      body: { sourceProject: 'all_products', productIds: ['PRD-CUSTOM-1'] },
    });
    const spoofCustomOrder = await jsonReq(baseUrl, 'POST', '/api/orders/create', {
      token: RESELLER_TOKEN,
      body: {
        sourceProject: 'all_products',
        sourceToken: allProdTok.json?.sourceToken,
        order: {
          ...orderPayload,
          orderId: 'ORD-INT-CUSTOM-SPOOF',
          productId: 'PRD-CUSTOM-1',
          basePricePerUnitBdt: 250,
          sellingPricePerUnitBdt: 400,
        },
      },
    });
    // Also verify public catalog endpoint rejects disabled project
    const disabledCatalog = await jsonReq(baseUrl, 'GET', '/api/catalog/public/customizable_products');
    record(
      'INT-09',
      'Disabling customizable_products blocks custom-product order spoofing AND public catalog read',
      offCustom.status === 200 &&
        spoofCustomOrder.status === 403 &&
        spoofCustomOrder.json?.errorCode === 'PROJECT_UNAVAILABLE' &&
        disabledCatalog.status === 403 &&
        disabledCatalog.json?.errorCode === 'PROJECT_UNAVAILABLE',
      `off=${offCustom.status}, spoof=${spoofCustomOrder.status}/${spoofCustomOrder.json?.errorCode}, catalog=${disabledCatalog.status}`
    );

    // 10. STG remains 100% operational even when non-STG projects are toggled OFF
    const stgSettings = await jsonReq(baseUrl, 'GET', '/api/stg/settings');
    const stgProducts = await jsonReq(baseUrl, 'GET', '/api/stg/products');
    record(
      'INT-10',
      'STG settings & products endpoints remain operational independently of 16-project toggles',
      stgSettings.status === 200 &&
        stgSettings.json?.ok === true &&
        stgProducts.status === 200 &&
        stgProducts.json?.ok === true,
      `stgSettings=${stgSettings.status}, stgProducts=${stgProducts.status}`
    );

    // 11. Wallet withdrawal tiered fee regression (min ৳50, <=৳5,000 2%, >৳5,000 0%, unlimited high amount)
    const wdUnderMin = await jsonReq(baseUrl, 'POST', '/api/wallet/withdrawals/validate-fee', {
      token: RESELLER_TOKEN,
      body: { amountBdt: 49 },
    });
    const wd50 = await jsonReq(baseUrl, 'POST', '/api/wallet/withdrawals/validate-fee', {
      token: RESELLER_TOKEN,
      body: { amountBdt: 50, feeBdt: 0, netAmountBdt: 50 }, // client tamper attempt
    });
    const wd5000 = await jsonReq(baseUrl, 'POST', '/api/wallet/withdrawals/validate-fee', {
      token: RESELLER_TOKEN,
      body: { amountBdt: 5000 },
    });
    const wd5001 = await jsonReq(baseUrl, 'POST', '/api/wallet/withdrawals/validate-fee', {
      token: RESELLER_TOKEN,
      body: { amountBdt: 5001 },
    });
    const wd250000 = await jsonReq(baseUrl, 'POST', '/api/wallet/withdrawals/validate-fee', {
      token: RESELLER_TOKEN,
      body: { amountBdt: 250000 },
    });
    record(
      'INT-11',
      'Main Wallet withdrawal tiered fee policy enforced server-side (min ৳50, <=৳5k 2%, >৳5k 0%, no artificial cap)',
      wdUnderMin.status === 400 &&
        wd50.status === 200 &&
        wd50.json?.feeBdt === 1 &&
        wd50.json?.netAmountBdt === 49 &&
        wd5000.status === 200 &&
        wd5000.json?.feeBdt === 100 &&
        wd5000.json?.netAmountBdt === 4900 &&
        wd5001.status === 200 &&
        wd5001.json?.feeBdt === 0 &&
        wd5001.json?.netAmountBdt === 5001 &&
        wd250000.status === 200 &&
        wd250000.json?.feeBdt === 0 &&
        wd250000.json?.netAmountBdt === 250000,
      `49=${wdUnderMin.status}, 50=fee:${wd50.json?.feeBdt}/net:${wd50.json?.netAmountBdt}, 5000=fee:${wd5000.json?.feeBdt}, 5001=fee:${wd5001.json?.feeBdt}, 250k=fee:${wd250000.json?.feeBdt}`
    );

    // 12. ZiniPay Sandbox 15-Scenario Verification Suite
    const ziniSuite = await jsonReq(baseUrl, 'POST', '/api/admin/zinipay/run-sandbox-tests', {
      token: ADMIN_TOKEN,
      body: {},
    });
    record(
      'INT-12',
      'ZiniPay Sandbox 15-Scenario Verification Suite passes 15/15',
      ziniSuite.status === 200 &&
        ziniSuite.json?.ok === true &&
        ziniSuite.json?.report?.allPassed === true &&
        ziniSuite.json?.report?.passedCount === 15,
      `status=${ziniSuite.status}, passed=${ziniSuite.json?.report?.passedCount}/${ziniSuite.json?.report?.totalCount}`
    );

    // 13. Affiliate project settings + server-side commission math
    const affGet = await jsonReq(baseUrl, 'GET', '/api/affiliate/project-settings');
    const affCalc = await jsonReq(baseUrl, 'POST', '/api/admin/affiliate/calculate-project-commission', {
      token: ADMIN_TOKEN,
      body: { projectId: 'dropshipping', baseAmountBdt: 1000 },
    });
    record(
      'INT-13',
      'Affiliate project settings GET & server commission calculation operational',
      affGet.status === 200 &&
        affGet.json?.ok === true &&
        affCalc.status === 200 &&
        affCalc.json?.ok === true,
      `get=${affGet.status}, calc=${affCalc.status}`
    );

    // 14. Suspended reseller blocked from order creation
    const suspTok = await jsonReq(baseUrl, 'POST', '/api/orders/source-token', {
      token: SUSPENDED_TOKEN,
      body: { sourceProject: 'all_products', productIds: ['PRD-STD-1'] },
    });
    const suspOrder = await jsonReq(baseUrl, 'POST', '/api/orders/create', {
      token: SUSPENDED_TOKEN,
      body: {
        sourceProject: 'all_products',
        sourceToken: suspTok.json?.sourceToken,
        order: { ...orderPayload, orderId: 'ORD-INT-SUSP' },
      },
    });
    record(
      'INT-14',
      'Suspended account blocked from authoritative dropshipping order creation',
      suspOrder.status === 403 && suspOrder.json?.errorCode === 'ACCOUNT_SUSPENDED',
      `status=${suspOrder.status}, errorCode=${suspOrder.json?.errorCode}`
    );

    // Re-enable customizable_products to leave clean state
    await jsonReq(baseUrl, 'POST', '/api/admin/platform/project-availability', {
      token: ADMIN_TOKEN,
      body: { projectId: 'customizable_products', enabled: true },
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tempStateDir, { recursive: true, force: true });
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\n=== COMPLETE SYSTEM INTEGRATION SUITE: ${passedCount}/${results.length} PASSED ===`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal integration test error:', err);
  process.exit(1);
});

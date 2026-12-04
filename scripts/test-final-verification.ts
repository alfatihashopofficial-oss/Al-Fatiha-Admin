import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { startServer } from '../server.ts';
import { createInMemoryMicroJobAdapter } from '../src/server/microJobStore.ts';
import {
  PLATFORM_MANAGED_PROJECTS,
  STG_EXCLUDED_PROJECT_IDS,
  getPlatformManagedProjectByRoute,
  isPlatformProjectEnabled,
} from '../src/shared/platformProjects.ts';
import { calculateWithdrawalFeeBreakdown } from '../src/shared/withdrawalFee.ts';
import {
  AFFILIATE_NUMERIC_ID_REGEX,
  AFFILIATE_LEGACY_CODE_REGEX,
} from '../src/shared/affiliateConfig.ts';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000) - 60,
      email_verified: true,
      ...payload,
    })
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

async function main() {
  const tmpStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-final-verify-'));
  const microJobAdapter = createInMemoryMicroJobAdapter();
  process.env.ALLOW_TEST_JWT_BYPASS = 'true';

  const adminToken = makeFakeJwt({
    user_id: 'uid_super_admin_verify',
    sub: 'uid_super_admin_verify',
    email: 'smhasibur01324@gmail.com',
  });
  const u1Token = makeFakeJwt({
    user_id: 'reseller-verify-1',
    sub: 'reseller-verify-1',
    email: 'affiliate1@example.com',
  });
  const u2Token = makeFakeJwt({
    user_id: 'reseller-verify-2',
    sub: 'reseller-verify-2',
    email: 'affiliate2@example.com',
  });
  const legacyToken = makeFakeJwt({
    user_id: 'legacy-aff-uid',
    sub: 'legacy-aff-uid',
    email: 'legacy@example.com',
  });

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

  const port = 3900 + Math.floor(Math.random() * 400);
  const started = await startServer({
    port,
    skipVite: true,
    platformStateDir: tmpStateDir,
    microJobAdapter,
    probeAdminFirestoreAccess: async () => false,
    lookupAdminsDoc: async (uid: string) =>
      uid === 'uid_super_admin_verify'
        ? { uid, email: 'smhasibur01324@gmail.com' }
        : null,
  });
  const server: Server = started.server;
  const baseUrl = `http://127.0.0.1:${port}`;

  const api = async (
    method: string,
    urlPath: string,
    token?: string,
    body?: Record<string, unknown>
  ) => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await realFetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { rawText: text };
    }
    return { status: res.status, json };
  };

  try {
    // 1. Freelancing Project vs Digital Product
    await runTest(
      '1. Admin & Homepage show Digital Product cleanly without user-facing Freelancing duplicate',
      () => {
        const adminSrc = fs.readFileSync(
          path.resolve('src/components/views/AdminPanelView.tsx'),
          'utf8'
        );
        const gridSrc = fs.readFileSync(
          path.resolve('src/components/home/HomepageShortcutsGrid.tsx'),
          'utf8'
        );
        const tabSrc = fs.readFileSync(
          path.resolve('src/components/admin/FreelancingManagementTab.tsx'),
          'utf8'
        );

        assert.ok(adminSrc.includes("labelEn: 'Digital Product Management'"));
        assert.ok(!adminSrc.includes("labelEn: 'Freelancing Hub Management'"));
        assert.ok(tabSrc.includes('Digital Product Marketplace Control'));
        assert.ok(gridSrc.includes("displayLabel: 'Digital Product'"));
        assert.ok(!gridSrc.includes("titleBn: 'Freelancing'"));
        assert.equal(getPlatformManagedProjectByRoute('/services/freelancing')?.id, 'digital_product');
        assert.equal(getPlatformManagedProjectByRoute('/services/franchising')?.id, 'digital_product');
      }
    );

    // 2. Withdrawal Limits & Rules
    await runTest(
      '2. Withdrawal min ৳50, <=৳5,000 2%, >৳5,000 0%, safe ceiling & local firestore.rules guard',
      () => {
        assert.equal(calculateWithdrawalFeeBreakdown(49).ok, false);
        const w50 = calculateWithdrawalFeeBreakdown(50);
        assert.equal(w50.ok, true);
        assert.equal(w50.feeBdt, 1);
        assert.equal(w50.netAmountBdt, 49);

        const w5000 = calculateWithdrawalFeeBreakdown(5000);
        assert.equal(w5000.ok, true);
        assert.equal(w5000.feeBdt, 100);
        assert.equal(w5000.netAmountBdt, 4900);

        const w5001 = calculateWithdrawalFeeBreakdown(5001);
        assert.equal(w5001.ok, true);
        assert.equal(w5001.feeBdt, 0);
        assert.equal(w5001.netAmountBdt, 5001);

        const w500k = calculateWithdrawalFeeBreakdown(500_000);
        assert.equal(w500k.ok, true);
        assert.equal(w500k.feeBdt, 0);
        assert.equal(w500k.netAmountBdt, 500_000);

        const w1cr = calculateWithdrawalFeeBreakdown(10_000_000);
        assert.equal(w1cr.ok, true);
        assert.equal(w1cr.feeBdt, 0);

        const wOver = calculateWithdrawalFeeBreakdown(10_000_001);
        assert.equal(wOver.ok, false);
        assert.equal(wOver.errorCode, 'EXCEEDS_SAFE_SYSTEM_LIMIT');

        const rulesSrc = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
        assert.ok(rulesSrc.includes('data.amountBdt >= 50 && data.amountBdt <= 10000000'));
        assert.ok(rulesSrc.includes('data.amountBdt > 5000 && data.feeBdt == 0'));
      }
    );

    // 3. Affiliate ID numeric + legacy compatibility + registration attribution + deduplication + project disable
    await runTest(
      '3. Affiliate ID numeric/unique, legacy AFHxxxxx valid, attribution, dedup & project-disable guard',
      async () => {
        const regA = await api('POST', '/api/referral/register-or-sync-node', u1Token, {
          uid: 'reseller-verify-1',
          displayName: 'Affiliate One',
          isNewRegistration: true,
        });
        assert.equal(regA.status, 200);
        assert.equal(regA.json.ok, true);
        const codeA = String(regA.json.referralCode);
        assert.ok(AFFILIATE_NUMERIC_ID_REGEX.test(codeA), `Expected numeric Affiliate ID, got ${codeA}`);

        const regLegacy = await api('POST', '/api/referral/register-or-sync-node', legacyToken, {
          uid: 'legacy-aff-uid',
          displayName: 'Legacy Partner',
          existingReferralCode: 'AFH7K9M2',
        });
        assert.equal(regLegacy.status, 200);
        assert.equal(regLegacy.json.referralCode, 'AFH7K9M2');
        assert.ok(AFFILIATE_LEGACY_CODE_REGEX.test(regLegacy.json.referralCode));

        const valNum = await api('POST', '/api/affiliate/validate-id', undefined, {
          affiliateId: codeA,
        });
        assert.equal(valNum.status, 200);
        assert.equal(valNum.json.valid, true);
        assert.equal(valNum.json.referrerUid, 'reseller-verify-1');

        const valLegacy = await api('POST', '/api/affiliate/validate-id', undefined, {
          affiliateId: 'AFH7K9M2',
        });
        assert.equal(valLegacy.status, 200);
        assert.equal(valLegacy.json.valid, true);
        assert.equal(valLegacy.json.referrerUid, 'legacy-aff-uid');

        const valEmpty = await api('POST', '/api/affiliate/validate-id', undefined, {
          affiliateId: '',
        });
        assert.equal(valEmpty.status, 400);
        const valFake = await api('POST', '/api/affiliate/validate-id', undefined, {
          affiliateId: '99998888',
        });
        assert.equal(valFake.status, 404);

        const regB = await api('POST', '/api/referral/register-or-sync-node', u2Token, {
          uid: 'reseller-verify-2',
          displayName: 'Affiliate Two',
          isNewRegistration: true,
          referralCodeUsedOnRegistration: codeA,
        });
        assert.equal(regB.status, 200);
        assert.equal(regB.json.referredByUid, 'reseller-verify-1');
        assert.equal(regB.json.referredByCode, codeA);
        assert.notEqual(regB.json.referralCode, codeA);
        assert.ok(AFFILIATE_NUMERIC_ID_REGEX.test(String(regB.json.referralCode)));

        const orderPayload = {
          order: {
            orderId: 'ORD-VERIFY-9001',
            ownerUid: 'reseller-verify-2',
            status: 'delivered',
            quantity: 2,
            basePricePerUnitBdt: 500,
            sellingPricePerUnitBdt: 1000,
            deliveryChargeDeductedFromProfitBdt: 0,
          },
        };
        const settle1 = await api(
          'POST',
          '/api/admin/referral/settle-order-commissions',
          adminToken,
          orderPayload
        );
        assert.equal(settle1.status, 200);
        assert.equal(settle1.json.settled, true);
        assert.equal(settle1.json.createdCommissions.length, 1);
        assert.equal(settle1.json.createdCommissions[0].beneficiaryUid, 'reseller-verify-1');
        assert.equal(settle1.json.createdCommissions[0].commissionAmountBdt, 50);

        const settleDup = await api(
          'POST',
          '/api/admin/referral/settle-order-commissions',
          adminToken,
          orderPayload
        );
        assert.equal(settleDup.status, 200);
        assert.equal(settleDup.json.settled, false);
        assert.equal(settleDup.json.createdCommissions.length, 0);

        const disableProj = await api(
          'POST',
          '/api/admin/affiliate/project-settings',
          adminToken,
          { projectId: 'all_products', enabled: false }
        );
        assert.equal(disableProj.status, 200);

        const settleDisabled = await api(
          'POST',
          '/api/admin/referral/settle-order-commissions',
          adminToken,
          { order: { ...orderPayload.order, orderId: 'ORD-VERIFY-9002' } }
        );
        assert.equal(settleDisabled.status, 200);
        assert.equal(settleDisabled.json.settled, false);
        assert.equal(settleDisabled.json.reasonCode, 'PROJECT_AFFILIATE_DISABLED');

        await api('POST', '/api/admin/affiliate/project-settings', adminToken, {
          projectId: 'all_products',
          enabled: true,
        });
      }
    );

    // 4. Payment Verification (Manual 2-step, Auto anti-tamper, duplicate TrxID, API secrets server-side)
    await runTest(
      '4. Manual 2-step verification, Auto Payment anti-tamper & server-only API secrets',
      async () => {
        const fakeAuto = await api('POST', '/api/micro-jobs/payment/verify-and-submit', u1Token, {
          invoiceId: 'ZINI-TESTSUITE-FORGED-999',
          paymentStatus: 'COMPLETED',
          verified: true,
          title: 'Spoofed Auto Payment Job Test',
          jobLink: 'https://example.com/spoof',
          totalBudgetBdt: 1000,
          rewardPerTaskBdt: 10,
          jobLimit: 98,
          imageUrl: 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=800',
          descriptionHtml: '<p>Testing auto payment server-side verification security.</p>',
          proofInstructions: 'Submit screenshot proof.',
          termsAccepted: true,
        });
        assert.equal(fakeAuto.status, 400);
        assert.equal(fakeAuto.json.ok, false);

        const manualBody = {
          title: 'Verified Manual Payment 2-Step Campaign',
          jobLink: 'https://example.com/manual-verify',
          totalBudgetBdt: 20000,
          rewardPerTaskBdt: 20,
          jobLimit: 980,
          imageUrl: 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=800',
          descriptionHtml: '<p>Manual payment verification campaign test body content.</p>',
          proofInstructions: 'Upload clear completion screenshot.',
          termsAccepted: true,
          manualPaymentMethod: 'bkash',
          manualPaymentNumber: '01711223344',
          manualTransactionId: 'TRXVERIFY2026A',
          manualPaymentScreenshotUrl:
            'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=800',
          idempotencyKey: 'manual_verify_idem_1',
        };
        const subRes = await api(
          'POST',
          '/api/micro-jobs/payment/manual-submit',
          u1Token,
          manualBody
        );
        assert.equal(subRes.status, 201);
        const jobId = subRes.json.job.jobId;
        assert.equal(subRes.json.job.paymentMode, 'manual');
        assert.equal(subRes.json.job.manualPaymentStatus, 'pending_verification');
        assert.equal(subRes.json.job.status, 'pending');
        assert.equal(subRes.json.job.isPublished, false);

        const dupTrx = await api('POST', '/api/micro-jobs/payment/manual-submit', u2Token, {
          ...manualBody,
          idempotencyKey: 'manual_verify_idem_dup_trx',
        });
        assert.equal(dupTrx.status, 409);
        assert.equal(dupTrx.json.errorCode, 'DUPLICATE_TRANSACTION_ID');

        const earlyApprove = await api(
          'POST',
          `/api/admin/micro-jobs/${jobId}/approve`,
          adminToken,
          {}
        );
        assert.equal(earlyApprove.status, 400);
        assert.equal(earlyApprove.json.errorCode, 'MANUAL_PAYMENT_VERIFICATION_REQUIRED');

        const step1 = await api(
          'POST',
          `/api/admin/micro-jobs/${jobId}/verify-manual-payment`,
          adminToken,
          { decision: 'approve' }
        );
        assert.equal(step1.status, 200);
        assert.equal(step1.json.job.manualPaymentStatus, 'approved');
        assert.equal(step1.json.job.status, 'pending');
        assert.equal(step1.json.job.isPublished, false);

        const step2 = await api(
          'POST',
          `/api/admin/micro-jobs/${jobId}/approve`,
          adminToken,
          {}
        );
        assert.equal(step2.status, 200);
        assert.equal(step2.json.job.status, 'approved');
        assert.equal(step2.json.job.isPublished, true);

        const pgAdminSrc = fs.readFileSync(
          path.resolve('src/components/admin/PaymentGatewayAdminSection.tsx'),
          'utf8'
        );
        const saveGatewayBlock = pgAdminSrc.slice(
          pgAdminSrc.indexOf('await adminSavePaymentGateway({'),
          pgAdminSrc.indexOf('const credsToSave')
        );
        assert.ok(!saveGatewayBlock.includes('storePassword'));
        assert.ok(!saveGatewayBlock.includes('appSecret'));
        assert.ok(!saveGatewayBlock.includes('privateKey'));
        assert.ok(pgAdminSrc.includes('adminSaveAndConnectProvider'));
      }
    );

    // 5. Project ON/OFF — ALL 16 non-STG projects tested individually + STG exclusion & Coming Soon check
    await runTest(
      '5. All 16 non-STG projects toggle OFF/ON independently, block routes & APIs, STG preserved',
      async () => {
        assert.equal(PLATFORM_MANAGED_PROJECTS.length, 16);

        const serverChecksByProject: Partial<
          Record<
            string,
            Array<{
              method: string;
              path: string;
              token?: string;
              body?: Record<string, unknown>;
            }>
          >
        > = {
          all_products: [
            {
              method: 'POST',
              path: '/api/orders/validate-reseller-payment',
              body: { orderId: 'ORD-1' },
            },
            {
              method: 'POST',
              path: '/api/integrations/payment/create-session',
              body: { orderId: 'ORD-1' },
            },
            {
              method: 'POST',
              path: '/api/integrations/sslcommerz/init-session',
              body: { orderId: 'ORD-1' },
            },
          ],
          top_selling: [{ method: 'GET', path: '/api/products/top-selling' }],
          digital_product: [
            { method: 'POST', path: '/api/freelancing/orders', token: u1Token, body: {} },
            { method: 'POST', path: '/api/franchising/orders', token: u1Token, body: {} },
          ],
          mobile_recharge: [
            { method: 'POST', path: '/api/mobile-recharge/orders', token: u1Token, body: {} },
          ],
          ecommerce_website: [
            { method: 'GET', path: '/api/website-packages' },
            { method: 'POST', path: '/api/website-orders/create', token: u1Token, body: {} },
          ],
          drive_offer: [
            { method: 'GET', path: '/api/drive-offer/catalog' },
            { method: 'POST', path: '/api/drive-offer/orders/create', token: u1Token, body: {} },
          ],
          job_post: [
            {
              method: 'POST',
              path: '/api/micro-jobs/payment/manual-submit',
              token: u1Token,
              body: {},
            },
            {
              method: 'POST',
              path: '/api/micro-jobs/payment/create-invoice',
              token: u1Token,
              body: {},
            },
          ],
          micro_job: [
            { method: 'GET', path: '/api/micro-jobs/public' },
            { method: 'POST', path: '/api/micro-jobs/JOB-TEST/claim', token: u1Token, body: {} },
          ],
        };

        for (const proj of PLATFORM_MANAGED_PROJECTS) {
          const offRes = await api(
            'POST',
            '/api/admin/platform/project-availability',
            adminToken,
            { projectId: proj.id, enabled: false }
          );
          assert.equal(offRes.status, 200, `Failed turning OFF ${proj.id}`);

          const getOff = await api('GET', '/api/platform/project-availability');
          assert.equal(getOff.status, 200);
          const stateOff = getOff.json.availability;

          assert.equal(isPlatformProjectEnabled(stateOff, proj.id), false);
          const matched = getPlatformManagedProjectByRoute(proj.route);
          assert.equal(matched?.id, proj.id);

          for (const other of PLATFORM_MANAGED_PROJECTS) {
            if (other.id !== proj.id) {
              assert.equal(
                isPlatformProjectEnabled(stateOff, other.id),
                true,
                `Turning OFF ${proj.id} affected ${other.id}`
              );
            }
          }

          const checks = serverChecksByProject[proj.id] || [];
          for (const chk of checks) {
            const blockedRes = await api(chk.method, chk.path, chk.token, chk.body);
            assert.equal(
              blockedRes.status,
              403,
              `Expected 403 for ${chk.method} ${chk.path} while ${proj.id} OFF, got ${blockedRes.status}`
            );
            assert.equal(blockedRes.json.errorCode, 'PROJECT_UNAVAILABLE');
          }

          const onRes = await api(
            'POST',
            '/api/admin/platform/project-availability',
            adminToken,
            { projectId: proj.id, enabled: true }
          );
          assert.equal(onRes.status, 200, `Failed turning ON ${proj.id}`);
          assert.equal(isPlatformProjectEnabled(onRes.json.availability, proj.id), true);

          for (const chk of checks) {
            const restoredRes = await api(chk.method, chk.path, chk.token, chk.body);
            assert.notEqual(
              restoredRes.json?.errorCode,
              'PROJECT_UNAVAILABLE',
              `Route ${chk.path} still blocked after turning ${proj.id} ON`
            );
          }
        }

        for (const stgId of STG_EXCLUDED_PROJECT_IDS) {
          const stgReject = await api(
            'POST',
            '/api/admin/platform/project-availability',
            adminToken,
            { projectId: stgId, enabled: false }
          );
          assert.equal(stgReject.status, 400);
          assert.equal(stgReject.json.errorCode, 'STG_MANAGED_SEPARATELY');
        }

        const stgViewSrc = fs.readFileSync(
          path.resolve('src/components/views/StgPackageStorefrontView.tsx'),
          'utf8'
        );
        const comingSoonSrc = fs.readFileSync(
          path.resolve('src/components/common/ProjectComingSoonView.tsx'),
          'utf8'
        );
        const comingSoonRendered = comingSoonSrc.replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
        assert.ok(!stgViewSrc.includes('অর্ডার হিস্টরি দেখুন'));
        assert.ok(!comingSoonRendered.includes('অর্ডার হিস্টরি'));
        assert.ok(!comingSoonRendered.toLowerCase().includes('order history'));
        assert.ok(stgViewSrc.includes('{isProjectEnabled && ('));
      }
    );
  } finally {
    globalThis.fetch = realFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpStateDir, { recursive: true, force: true });
  }

  console.log(`\nFINAL VERIFICATION SUMMARY: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { startServer } from '../server.ts';
import { createInMemoryMicroJobAdapter } from '../src/server/microJobStore.ts';
import { calculateMicroJobBudgetBreakdown } from '../src/types/microJob.ts';
import { calculateWithdrawalFeeBreakdown } from '../src/shared/withdrawalFee.ts';
import {
  AFFILIATE_MANAGED_PROJECTS,
  AFFILIATE_NUMERIC_ID_REGEX,
  calculateProjectAffiliateCommissionPoisha,
  generateUniqueNumericAffiliateId,
  isValidAffiliateIdFormat,
} from '../src/shared/affiliateConfig.ts';
import {
  PLATFORM_MANAGED_PROJECTS,
  STG_EXCLUDED_PROJECT_IDS,
  isPlatformManagedProjectId,
  isStgExcludedProjectId,
} from '../src/shared/platformProjects.ts';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function makeFakeJwt(payload: Record<string, any>): string {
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

async function runTests() {
  let passed = 0;
  const failures: string[] = [];

  async function test(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      passed += 1;
      console.log(`PASS: ${name}`);
    } catch (err: any) {
      failures.push(`${name}: ${err?.message || String(err)}`);
      console.error(`FAIL: ${name}\n  -> ${err?.message || String(err)}`);
    }
  }

  // Setup isolated test server + temp persistence directory
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-system-update-'));
  const microJobAdapter = createInMemoryMicroJobAdapter();

  // Seed a test affiliate sponsor in referral-network-state.json inside tempDir
  const sponsorUid = 'uid_sponsor_001';
  const sponsorNumericId = '48291034';
  const legacySponsorUid = 'uid_sponsor_legacy';
  const legacySponsorCode = 'AFH72951';
  fs.writeFileSync(
    path.join(tempDir, 'referral-network-state.json'),
    JSON.stringify(
      {
        nodes: {
          [sponsorUid]: {
            uid: sponsorUid,
            displayName: 'Sponsor One',
            referralCode: sponsorNumericId,
            referredByUid: null,
            referredByCode: null,
            referralAssignedAt: null,
            joinedAt: new Date().toISOString(),
            accountStatus: 'active',
          },
          [legacySponsorUid]: {
            uid: legacySponsorUid,
            displayName: 'Legacy Sponsor',
            referralCode: legacySponsorCode,
            referredByUid: null,
            referredByCode: null,
            referralAssignedAt: null,
            joinedAt: new Date().toISOString(),
            accountStatus: 'active',
          },
        },
        codeToUid: {
          [sponsorNumericId]: sponsorUid,
          [legacySponsorCode]: legacySponsorUid,
        },
        settings: {},
        commissions: {},
        auditLogs: [],
      },
      null,
      2
    ),
    'utf8'
  );

  // Enable local unsigned test JWT verification for local automated testing ONLY
  process.env.ALLOW_TEST_JWT_BYPASS = 'true';

  const userToken = makeFakeJwt({
    user_id: 'uid_reseller_test_1',
    sub: 'uid_reseller_test_1',
    email: 'reseller1@example.com',
  });
  const workerToken = makeFakeJwt({
    user_id: 'uid_worker_test_2',
    sub: 'uid_worker_test_2',
    email: 'worker2@example.com',
  });
  const adminToken = makeFakeJwt({
    user_id: 'uid_super_admin_test',
    sub: 'uid_super_admin_test',
    email: 'smhasibur01324@gmail.com',
  });

  // Patch global fetch for Firebase Auth identitytoolkit lookup ONLY for our local fake tokens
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

  const port = 3456 + Math.floor(Math.random() * 400);
  const started = await startServer({
    port,
    skipVite: true,
    platformStateDir: tempDir,
    microJobAdapter,
    probeAdminFirestoreAccess: async () => false,
    lookupAdminsDoc: async (uid) =>
      uid === 'uid_super_admin_test'
        ? { uid, email: 'smhasibur01324@gmail.com' }
        : null,
  });
  let serverRef: Server = started.server;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // =========================================================================
    // GROUP 1: JOB POST PAYMENT, 2% FEE, LARGE BUDGETS, 2-STEP APPROVAL & BRAND HYGIENE
    // =========================================================================
    await test('1.1 Job Post UI uses strictly "Post Job" button & Manual/Auto modal with zero gateway brand leaks', () => {
      const jobPostSrc = readProjectFile('src/components/views/JobPostView.tsx');
      assert.ok(jobPostSrc.includes('Post Job'), 'Expected Post Job button label');
      assert.ok(jobPostSrc.includes('Manual Payment'), 'Expected Manual Payment option');
      assert.ok(jobPostSrc.includes('Auto Payment'), 'Expected Auto Payment option');
      assert.ok(jobPostSrc.includes('Copy Number'), 'Expected Copy Number button');
      assert.ok(
        !/[>'"`][^<>\n]*ZiniPay[^<>\n]*[<'"`]/i.test(
          jobPostSrc.replace(/\/\/.*$/gm, '').replace(/paid_via_zinipay|zinipay_callback/g, '')
        ),
        'JobPostView must not display ZiniPay brand name to users'
      );
      assert.ok(!/SSLCOMMERZ/i.test(jobPostSrc), 'JobPostView must not display SSLCOMMERZ');

      for (const file of [
        'src/components/views/ResellerDashboardView.tsx',
        'src/components/views/OrderManagementViews.tsx',
        'src/components/views/StgOrderHistoryView.tsx',
        'src/components/views/StgPackageStorefrontView.tsx',
      ]) {
        const src = readProjectFile(file);
        const visibleTextHits = src
          .split('\n')
          .filter(
            (line) =>
              !line.trim().startsWith('//') &&
              !line.trim().startsWith('import') &&
              !line.includes('ZiniPayPublicConfig') &&
              !line.includes('ZiniPaySupportedMethod') &&
              !line.includes('fetchZiniPayPublicConfig') &&
              !line.includes('initiateZiniPayCheckout') &&
              !line.includes('handleZiniPayDepositOrRepayment') &&
              !line.includes('/*') &&
              /(ZiniPay|SSLCOMMERZ)/.test(line)
          );
        assert.equal(
          visibleTextHits.length,
          0,
          `Unexpected user-facing gateway brand string in ${file}: ${visibleTextHits.join(' | ')}`
        );
      }
    });

    await test('1.2 Job Post 2% company charge works accurately for ৳100, ৳10,000, ৳20,000, and ৳100,000', () => {
      const cases = [
        { total: 100, reward: 2, limit: 49, expectedFee: 2, expectedNet: 98 },
        { total: 10_000, reward: 5, limit: 1_960, expectedFee: 200, expectedNet: 9_800 },
        { total: 20_000, reward: 10, limit: 1_960, expectedFee: 400, expectedNet: 19_600 },
        { total: 100_000, reward: 10, limit: 9_800, expectedFee: 2_000, expectedNet: 98_000 },
      ];
      for (const c of cases) {
        const res = calculateMicroJobBudgetBreakdown({
          totalBudgetBdt: c.total,
          rewardPerTaskBdt: c.reward,
          jobLimit: c.limit,
        });
        assert.equal(res.ok, true, `Budget ৳${c.total} should be valid: ${res.errorMessageBn}`);
        assert.equal(res.companyChargeBdt, c.expectedFee);
        assert.equal(res.netBudgetBdt, c.expectedNet);
      }
    });

    let createdManualJobId = '';
    await test('1.3 Manual Payment Job Post submission + Duplicate TrxID block + 2-Step Admin Separation', async () => {
      const payload = {
        title: 'YouTube Channel Subscribe Task 20K',
        jobLink: 'https://example.com/campaign/20k',
        totalBudgetBdt: 20_000,
        rewardPerTaskBdt: 10,
        jobLimit: 1960,
        imageUrl: 'https://example.com/cover.jpg',
        descriptionHtml: '<p>Follow instructions and upload screenshot proof.</p>',
        proofInstructions: 'Submit channel screenshot',
        termsAccepted: true,
        manualPaymentMethod: 'bkash',
        manualReceivingNumber: '01711000001',
        manualTransactionId: 'TRX99887766AA',
        manualScreenshotUrl: 'https://example.com/manual-proof.jpg',
      };

      const res1 = await realFetch(`${baseUrl}/api/micro-jobs/payment/manual-submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data1: any = await res1.json();
      assert.equal(res1.status, 201, `Manual submit failed: ${JSON.stringify(data1)}`);
      assert.equal(data1.ok, true);
      assert.equal(data1.job.status, 'pending');
      assert.equal(data1.job.isPublished, false);
      assert.equal(data1.job.paymentMode, 'manual');
      assert.equal(data1.job.paymentStatus, 'awaiting_admin_verification');
      assert.equal(data1.job.manualPaymentStatus, 'pending_verification');
      assert.equal(data1.job.companyChargeBdt, 400);
      assert.equal(data1.job.netBudgetBdt, 19_600);
      createdManualJobId = data1.job.jobId;

      // Duplicate TrxID must be rejected
      const dupRes = await realFetch(`${baseUrl}/api/micro-jobs/payment/manual-submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({
          ...payload,
          title: 'Another Job Trying Same TrxID',
          idempotencyKey: 'different_idem_key_dup_trx',
        }),
      });
      const dupData: any = await dupRes.json();
      assert.equal(dupRes.status, 409, `Expected 409 duplicate TrxID, got ${dupRes.status}`);
      assert.equal(dupData.errorCode, 'DUPLICATE_TRANSACTION_ID');

      // Step 2 Job Approval MUST BE BLOCKED before Step 1 Payment Verification
      const blockedApprove = await realFetch(
        `${baseUrl}/api/admin/micro-jobs/${encodeURIComponent(createdManualJobId)}/approve`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      const blockedData: any = await blockedApprove.json();
      assert.equal(blockedApprove.status, 400);
      assert.equal(blockedData.errorCode, 'MANUAL_PAYMENT_VERIFICATION_REQUIRED');

      // Step 1: Approve Manual Payment -> MUST keep status='pending' and isPublished=false
      const step1Res = await realFetch(
        `${baseUrl}/api/admin/micro-jobs/${encodeURIComponent(createdManualJobId)}/verify-manual-payment`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ decision: 'approve', note: 'Verified in bKash app' }),
        }
      );
      const step1Data: any = await step1Res.json();
      assert.equal(step1Res.status, 200);
      assert.equal(step1Data.job.paymentStatus, 'manual_payment_verified');
      assert.equal(step1Data.job.manualPaymentStatus, 'approved');
      assert.equal(step1Data.job.status, 'pending', 'Step 1 MUST NOT auto-publish job');
      assert.equal(step1Data.job.isPublished, false, 'Step 1 MUST NOT set isPublished=true');

      // Step 2: Now Approve & Publish Job succeeds
      const step2Res = await realFetch(
        `${baseUrl}/api/admin/micro-jobs/${encodeURIComponent(createdManualJobId)}/approve`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      const step2Data: any = await step2Res.json();
      assert.equal(step2Res.status, 200);
      assert.equal(step2Data.job.status, 'approved');
      assert.equal(step2Data.job.isPublished, true);
    });

    // =========================================================================
    // GROUP 2: MAIN WALLET TIERED WITHDRAWAL FEE & SERVER ANTI-TAMPER
    // =========================================================================
    await test('2.1 Tiered Withdrawal Fee math (min ৳50, <=৳5,000 => 2%, >৳5,000 => 0%, unlimited)', () => {
      assert.equal(calculateWithdrawalFeeBreakdown(49).ok, false);
      assert.equal(calculateWithdrawalFeeBreakdown(49).errorCode, 'BELOW_MINIMUM_WITHDRAWAL');

      const c50 = calculateWithdrawalFeeBreakdown(50);
      assert.equal(c50.ok, true);
      assert.equal(c50.feeBdt, 1);
      assert.equal(c50.netAmountBdt, 49);

      const c1000 = calculateWithdrawalFeeBreakdown(1000);
      assert.equal(c1000.feeBdt, 20);
      assert.equal(c1000.netAmountBdt, 980);
      assert.equal(c1000.feePercent, 2);

      const c5000 = calculateWithdrawalFeeBreakdown(5000);
      assert.equal(c5000.feeBdt, 100);
      assert.equal(c5000.netAmountBdt, 4900);
      assert.equal(c5000.feePercent, 2);

      const c5001 = calculateWithdrawalFeeBreakdown(5001);
      assert.equal(c5001.feeBdt, 0);
      assert.equal(c5001.netAmountBdt, 5001);
      assert.equal(c5001.feePercent, 0);
      assert.equal(c5001.feeWaived, true);

      const c6000 = calculateWithdrawalFeeBreakdown(6000);
      assert.equal(c6000.feeBdt, 0);
      assert.equal(c6000.netAmountBdt, 6000);

      const c10000 = calculateWithdrawalFeeBreakdown(10000);
      assert.equal(c10000.feeBdt, 0);
      assert.equal(c10000.netAmountBdt, 10000);

      const c250000 = calculateWithdrawalFeeBreakdown(250000);
      assert.equal(c250000.ok, true);
      assert.equal(c250000.feeBdt, 0);
      assert.equal(c250000.netAmountBdt, 250000);
    });

    await test('2.2 Server withdrawal endpoints ignore client-tampered feeBdt/netAmountBdt & keep auto payout OFF', async () => {
      const res = await realFetch(`${baseUrl}/api/wallet/withdrawals/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({
          paymentMethod: 'bkash',
          accountNumber: '01712345678',
          amountBdt: 1000,
          availableBalanceBdt: 5000,
          feeBdt: 0, // tampered!
          netAmountBdt: 1000, // tampered!
        }),
      });
      const data: any = await res.json();
      assert.equal(res.status, 200);
      assert.equal(data.feeBdt, 20, 'Server must compute authoritative 2% fee (৳20)');
      assert.equal(data.netAmountBdt, 980, 'Server must compute authoritative net payout (৳980)');
      assert.equal(data.automaticPayoutTriggered, false);

      const resZero = await realFetch(`${baseUrl}/api/wallet/withdrawals/validate-fee`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({ amountBdt: 5001, availableBalanceBdt: 10000 }),
      });
      const dataZero: any = await resZero.json();
      assert.equal(resZero.status, 200);
      assert.equal(dataZero.feeBdt, 0);
      assert.equal(dataZero.netAmountBdt, 5001);
    });

    // =========================================================================
    // GROUP 3: AFFILIATE SYSTEM RENAME, MANDATORY NUMERIC ID & PROJECT-WISE COMMISSIONS
    // =========================================================================
    await test('3.1 Registration uses exact "Affiliate ID দিন" label (zero Optional/Required words) & Referral renamed', () => {
      const authSrc = readProjectFile('src/components/views/AuthAndProfileViews.tsx');
      assert.ok(authSrc.includes('Affiliate ID দিন'), 'Expected exact label "Affiliate ID দিন"');
      const idx = authSrc.indexOf('Affiliate ID দিন');
      const surroundingLabel = authSrc.slice(Math.max(0, idx - 60), idx + 80);
      assert.ok(
        !/(Optional|Required|ঐচ্ছিক|বাধ্যতামূলক)/i.test(surroundingLabel),
        `Label must not contain Optional/Required wording: ${surroundingLabel}`
      );

      for (const file of [
        'src/components/views/MyNetworkView.tsx',
        'src/components/views/UnderDevelopmentServiceView.tsx',
        'src/components/admin/ReferralSettingsAdminSection.tsx',
      ]) {
        const src = readProjectFile(file);
        assert.ok(!src.includes('রেফারেল'), `${file} still contains Bengali "রেফারেল"`);
      }
    });

    await test('3.2 Unique Numeric Affiliate ID generation & mandatory validation API (/api/affiliate/validate-id)', async () => {
      const generated = new Set<string>();
      for (let i = 0; i < 20; i += 1) {
        const id = generateUniqueNumericAffiliateId(generated, `uid_new_${i}`);
        assert.ok(AFFILIATE_NUMERIC_ID_REGEX.test(id), `Expected numeric ID, got ${id}`);
        assert.equal(generated.has(id), false);
        generated.add(id);
      }
      assert.equal(isValidAffiliateIdFormat('48291034'), true);
      assert.equal(isValidAffiliateIdFormat('AFH72951'), true);
      assert.equal(isValidAffiliateIdFormat('INVALID!'), false);

      // Empty must fail on mandatory /api/affiliate/validate-id
      const emptyRes = await realFetch(`${baseUrl}/api/affiliate/validate-id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ affiliateId: '' }),
      });
      assert.equal(emptyRes.status, 400);

      // Invalid format must fail
      const badFmt = await realFetch(`${baseUrl}/api/affiliate/validate-id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ affiliateId: 'ABC' }),
      });
      assert.equal(badFmt.status, 400);

      // Unknown numeric ID must fail with 404
      const notFound = await realFetch(`${baseUrl}/api/affiliate/validate-id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ affiliateId: '99999999' }),
      });
      assert.equal(notFound.status, 404);

      // Existing numeric Affiliate ID passes
      const okNum = await realFetch(`${baseUrl}/api/affiliate/validate-id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ affiliateId: sponsorNumericId }),
      });
      const okNumData: any = await okNum.json();
      assert.equal(okNum.status, 200);
      assert.equal(okNumData.valid, true);
      assert.equal(okNumData.referrerUid, sponsorUid);

      // Legacy AFH code remains backward-compatible
      const okLegacy = await realFetch(`${baseUrl}/api/affiliate/validate-id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ affiliateId: legacySponsorCode }),
      });
      assert.equal(okLegacy.status, 200);
    });

    await test('3.3 Project-Wise Affiliate Settings: Fixed, Percentage, Disabled block & Lead Generation unsupported', async () => {
      // Non-admin blocked
      const unauth = await realFetch(`${baseUrl}/api/admin/affiliate/project-settings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({ projects: { drive_offer: { enabled: true } } }),
      });
      assert.equal(unauth.status, 403);

      // Lead Generation MUST be rejected if trying to enable
      const leadRes = await realFetch(`${baseUrl}/api/admin/affiliate/project-settings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ projects: { lead_generation: { enabled: true } } }),
      });
      const leadData: any = await leadRes.json();
      assert.equal(leadRes.status, 400);
      assert.equal(leadData.errorCode, 'UNSUPPORTED_AFFILIATE_PROJECT');

      // Admin enables drive_offer (Fixed ৳25) and digital_product (Percentage 10%), disables micro_job
      const saveRes = await realFetch(`${baseUrl}/api/admin/affiliate/project-settings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          projects: {
            drive_offer: { enabled: true, stage: 'order_completed', commissionType: 'fixed', value: 25 },
            digital_product: { enabled: true, stage: 'order_completed', commissionType: 'percentage', value: 10 },
            micro_job: { enabled: false, stage: 'task_approved_and_paid', commissionType: 'percentage', value: 5 },
          },
        }),
      });
      assert.equal(saveRes.status, 200);

      // Verify Fixed calculation
      const calcFixed = await realFetch(`${baseUrl}/api/admin/affiliate/calculate-project-commission`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ projectId: 'drive_offer', baseAmountBdt: 500, stage: 'order_completed' }),
      });
      const fixedData: any = await calcFixed.json();
      assert.equal(fixedData.eligible, true);
      assert.equal(fixedData.commissionBdt, 25);

      // Verify Percentage calculation
      const calcPct = await realFetch(`${baseUrl}/api/admin/affiliate/calculate-project-commission`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ projectId: 'digital_product', baseAmountBdt: 1250, stage: 'order_completed' }),
      });
      const pctData: any = await calcPct.json();
      assert.equal(pctData.eligible, true);
      assert.equal(pctData.commissionBdt, 125);

      // Verify Disabled project blocks commission
      const calcDisabled = await realFetch(`${baseUrl}/api/admin/affiliate/calculate-project-commission`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ projectId: 'micro_job', baseAmountBdt: 1000, stage: 'task_approved_and_paid' }),
      });
      const disData: any = await calcDisabled.json();
      assert.equal(disData.eligible, false);
      assert.equal(disData.commissionPoisha, 0);
      assert.equal(disData.reason, 'PROJECT_DISABLED');

      // Direct unit check on Lead Generation
      const leadDef = AFFILIATE_MANAGED_PROJECTS.find((p) => p.projectId === 'lead_generation');
      assert.equal(leadDef?.supported, false);
      const leadCalc = calculateProjectAffiliateCommissionPoisha({
        rule: {
          projectId: 'lead_generation',
          enabled: true,
          stage: 'unsupported',
          commissionType: 'fixed',
          value: 10,
          updatedAt: '',
        },
        baseAmountPoisha: 10_000,
      });
      assert.equal(leadCalc.eligible, false);
      assert.equal(leadCalc.reason, 'PROJECT_UNSUPPORTED');
    });

    // =========================================================================
    // GROUP 4: DIGITAL PRODUCT & STG ISOLATION + GLOBAL PROJECT ON/OFF + COMING SOON
    // =========================================================================
    await test('4.1 16 non-STG managed projects include Digital Product & strictly exclude all 3 STG sections', () => {
      assert.equal(PLATFORM_MANAGED_PROJECTS.length, 16);
      assert.equal(isPlatformManagedProjectId('digital_product'), true);
      for (const stgId of STG_EXCLUDED_PROJECT_IDS) {
        assert.equal(isStgExcludedProjectId(stgId), true);
        assert.equal(isPlatformManagedProjectId(stgId), false);
      }
      // Verify STG Coming Soon screen has zero Order History buttons/links
      const stgView = readProjectFile('src/components/views/StgPackageStorefrontView.tsx');
      assert.ok(!stgView.includes('আমার অর্ডার হিস্ট্রি দেখুন'), 'STG Coming Soon must not show Order History button');
      const comingSoon = readProjectFile('src/components/common/ProjectComingSoonView.tsx')
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
        .replace(/\/\/.*$/gm, '');
      assert.ok(!/order history|অর্ডার হিস্ট্রি/i.test(comingSoon), 'ProjectComingSoonView must have zero order history links');
    });

    await test('4.2 Project ON/OFF API enforces Admin auth, rejects STG IDs, blocks OFF API routes (403) & persists across restart', async () => {
      // Non-admin blocked
      const nonAdmin = await realFetch(`${baseUrl}/api/admin/platform/project-availability`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({ projectId: 'job_post', enabled: false }),
      });
      assert.equal(nonAdmin.status, 403);

      // STG section rejected
      const stgReject = await realFetch(`${baseUrl}/api/admin/platform/project-availability`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ projectId: 'stg_regular', enabled: false }),
      });
      const stgRejectData: any = await stgReject.json();
      assert.equal(stgReject.status, 400);
      assert.equal(stgRejectData.errorCode, 'STG_MANAGED_SEPARATELY');

      // Turn job_post OFF while leaving micro_job ON
      const offRes = await realFetch(`${baseUrl}/api/admin/platform/project-availability`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ projectId: 'job_post', enabled: false }),
      });
      assert.equal(offRes.status, 200);

      // job_post submit MUST now return 403 PROJECT_UNAVAILABLE
      const blockedSubmit = await realFetch(`${baseUrl}/api/micro-jobs/payment/manual-submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({ title: 'Should be blocked' }),
      });
      const blockedSubmitData: any = await blockedSubmit.json();
      assert.equal(blockedSubmit.status, 403);
      assert.equal(blockedSubmitData.errorCode, 'PROJECT_UNAVAILABLE');
      assert.equal(blockedSubmitData.projectId, 'job_post');

      // micro_job claim is STILL allowed (independent!)
      const allowedClaim = await realFetch(
        `${baseUrl}/api/micro-jobs/${encodeURIComponent(createdManualJobId)}/claim`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${workerToken}`,
          },
          body: JSON.stringify({ workerName: 'Worker Two' }),
        }
      );
      assert.equal(allowedClaim.status, 201, 'micro_job must stay unaffected when only job_post is OFF');

      // Turn micro_job OFF too and verify claim returns 403 PROJECT_UNAVAILABLE
      await realFetch(`${baseUrl}/api/admin/platform/project-availability`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ projectId: 'micro_job', enabled: false }),
      });
      const blockedClaim = await realFetch(
        `${baseUrl}/api/micro-jobs/${encodeURIComponent(createdManualJobId)}/claim`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${workerToken}` },
          body: JSON.stringify({ workerName: 'Worker Two' }),
        }
      );
      const blockedClaimData: any = await blockedClaim.json();
      assert.equal(blockedClaim.status, 403);
      assert.equal(blockedClaimData.errorCode, 'PROJECT_UNAVAILABLE');

      // Verify persistence across server restart
      await new Promise<void>((resolve) => serverRef.close(() => resolve()));
      const restarted = await startServer({
        port,
        skipVite: true,
        platformStateDir: tempDir,
        microJobAdapter,
        probeAdminFirestoreAccess: async () => false,
        lookupAdminsDoc: async (uid) =>
          uid === 'uid_super_admin_test' ? { uid, email: 'smhasibur01324@gmail.com' } : null,
      });
      serverRef = restarted.server;

      const afterRestart = await realFetch(`${baseUrl}/api/platform/project-availability`);
      const afterRestartData: any = await afterRestart.json();
      assert.equal(afterRestartData.availability.projects.job_post.enabled, false);
      assert.equal(afterRestartData.availability.projects.micro_job.enabled, false);
      assert.equal(afterRestartData.availability.projects.digital_product.enabled, true);

      // Restore job_post & micro_job back ON
      const restoreRes = await realFetch(`${baseUrl}/api/admin/platform/project-availability`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          projects: {
            job_post: { enabled: true },
            micro_job: { enabled: true },
          },
        }),
      });
      const restoreData: any = await restoreRes.json();
      assert.equal(restoreRes.status, 200);
      assert.equal(restoreData.availability.projects.job_post.enabled, true);
      assert.equal(restoreData.availability.projects.micro_job.enabled, true);
    });
  } finally {
    globalThis.fetch = realFetch;
    await new Promise<void>((resolve) => serverRef.close(() => resolve()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failures.length} failed.`);
  if (failures.length > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

/**
 * Real Firestore Emulator Test Suite — Micro Job Wallet Payout & Post-Reward Compatibility
 *
 * Uses `firebase-admin` (pointing at local FIRESTORE_EMULATOR_HOST) AND `@firebase/rules-unit-testing`
 * against the real `firestore.rules` on synthetic project `demo-alfatiha-microjob-rules`
 * (ZERO live Firebase traffic or mutation).
 *
 * Run via:
 *   npx firebase emulators:exec --only firestore --project demo-alfatiha-microjob-rules \
 *     "npx tsx scripts/test-micro-job-payout-emulator.ts"
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import {
  MICRO_JOBS_COLLECTION,
  MICRO_JOB_CLAIMS_COLLECTION,
  buildAdminFirestoreMicroJobAdapter,
  buildAdminFirestoreMicroJobWorkerPayoutAdapter,
} from '../src/server/microJobStore.ts';
import { buildInitialWalletFields } from '../src/server/walletDepositBackend.ts';

const DEMO_PROJECT_ID = 'demo-alfatiha-microjob-rules';
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const ALLOWED_WALLET_KEYS = new Set([
  'resellerUid',
  'ownerUid',
  'hasWalletDocument',
  'availableBalanceBdt',
  'pendingProfitBdt',
  'settledProfitBdt',
  'totalCreditedEarningsBdt',
  'reservedWithdrawalBdt',
  'totalWithdrawnBdt',
  'totalAdjustedBdt',
  'outstandingReturnChargesBdt',
  'totalReturnChargesBdt',
  'totalDeliveryRefundsBdt',
  'totalDepositsBdt',
  'zinipayLastSettledInvoiceId',
  'zinipayLastDepositId',
  'lastDeliveryRefundOrderId',
  'lastMobileRechargeOrderId',
  'lastStgOrderId',
  'lastOrderPaymentTxnId',
  'currency',
  'updatedAt',
]);

const ALLOWED_TXN_KEYS = new Set([
  'transactionId',
  'resellerUid',
  'orderId',
  'withdrawalRequestId',
  'type',
  'direction',
  'amount',
  'balanceAfterBdt',
  'currency',
  'status',
  'description',
  'processedBy',
  'idempotencyKey',
  'referralGeneration',
  'referredResellerUid',
  'commissionSource',
  'commissionPercentage',
  'createdAt',
  'updatedAt',
]);

function assertOnlyWhitelistedKeys(obj: Record<string, unknown>, allowed: Set<string>, label: string) {
  for (const key of Object.keys(obj)) {
    assert.ok(allowed.has(key), `${label} contains non-whitelisted key: ${key}`);
  }
}

function makeFundedJobDoc(overrides: Record<string, any> = {}) {
  const now = '2026-11-20T08:00:00.000Z';
  return {
    jobId: 'MJ-21001-FUND01',
    numericJobId: 21001,
    resellerUid: 'reseller_owner_1',
    resellerName: 'Owner One',
    resellerEmail: 'owner1@example.com',
    title: 'Funded Micro Job Task',
    jobLink: 'https://example.com/funded-task',
    imageUrl: TINY_PNG,
    descriptionHtml: '<p>Complete this funded micro job.</p>',
    descriptionText: 'Complete this funded micro job.',
    proofInstructions: 'Submit screenshot proof',
    totalBudgetPoisha: 10000,
    companyChargePoisha: 200,
    netBudgetPoisha: 9800,
    rewardPerTaskPoisha: 2500, // 25.00 BDT
    totalPromisedPayoutPoisha: 7500,
    remainingBudgetPoisha: 9800,
    paidOutPoisha: 0,
    totalBudgetBdt: 100,
    companyChargeBdt: 2,
    netBudgetBdt: 98,
    rewardPerTaskBdt: 25,
    jobLimit: 3,
    claimedTasksCount: 1,
    completedTasksCount: 1,
    remainingTasksCount: 2,
    status: 'approved',
    isPublished: true,
    termsAccepted: true,
    idempotencyKey: 'zpay_ZINI_FUND_001',
    walletReservationStatus: 'not_required',
    paymentStatus: 'paid_via_zinipay',
    paymentProvider: 'zinipay',
    paymentInvoiceId: 'ZINI-FUND-001',
    paymentRef: 'MJZPAY-FUND-001',
    paidAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeClaimDoc(overrides: Record<string, any> = {}) {
  const now = '2026-11-20T08:10:00.000Z';
  return {
    claimId: 'MJC-21001-CLM001',
    jobId: 'MJ-21001-FUND01',
    numericJobId: 21001,
    jobTitle: 'Funded Micro Job Task',
    jobLink: 'https://example.com/funded-task',
    resellerUid: 'reseller_owner_1',
    workerUid: 'worker_fresh_1',
    workerName: 'Fresh Worker',
    workerEmail: 'worker1@example.com',
    rewardPerTaskPoisha: 2500,
    rewardPerTaskBdt: 25,
    status: 'verified_pending_payout',
    payoutEligible: true,
    payoutStatus: 'awaiting_future_payout_system',
    proofText: 'Completed with screenshot',
    proofUrl: 'https://example.com/proof-1',
    proofImageUrl: TINY_PNG,
    proofImages: [TINY_PNG],
    claimedAt: now,
    submittedAt: now,
    autoApproveAt: '2026-11-21T08:10:00.000Z',
    autoApproved: false,
    reviewedByUid: 'reseller_owner_1',
    reviewedByEmail: 'owner1@example.com',
    reviewedByRole: 'owner',
    reviewedAt: now,
    auditHistory: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      'FIRESTORE_EMULATOR_HOST is not set. Run via firebase emulators:exec --only firestore.'
    );
  }
  const [host, portStr] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  const port = Number(portStr || 8080);

  const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: DEMO_PROJECT_ID,
    firestore: {
      host,
      port,
      rules: rulesContent,
    },
  });

  const adminApp =
    getApps().find((a) => a.name === 'payout-emulator-admin') ||
    initializeApp({ projectId: DEMO_PROJECT_ID }, 'payout-emulator-admin');
  const adminDb = getAdminFirestore(adminApp);
  const payoutAdapter = buildAdminFirestoreMicroJobWorkerPayoutAdapter(adminDb);
  const microJobAdapter = buildAdminFirestoreMicroJobAdapter(adminDb, undefined, payoutAdapter);

  let passed = 0;
  async function runScenario(name: string, fn: () => Promise<void>) {
    await testEnv.clearFirestore();
    await fn();
    passed += 1;
    console.log(`PASS [${passed}] ${name}`);
  }

  try {
    // Scenario 1: First-time worker wallet creation
    await runScenario('1. First-time worker wallet creation (authoritative schema + rules valid)', async () => {
      await adminDb.collection('zinipayInvoices').doc('ZINI-FUND-001').set({
        invoiceId: 'ZINI-FUND-001',
        userId: 'reseller_owner_1',
        purpose: 'micro_job_post_payment',
        status: 'COMPLETED',
        amountBdt: 100,
        verifiedAmountBdt: 100,
      });
      await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21001-FUND01').set(makeFundedJobDoc());
      await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21001-CLM001').set(makeClaimDoc());

      const res = await payoutAdapter.creditWorkerRewardAtomically({
        workerUid: 'worker_fresh_1',
        jobId: 'MJ-21001-FUND01',
        claimId: 'MJC-21001-CLM001',
        numericJobId: 21001,
        jobTitle: 'Funded Micro Job Task',
        amountPoisha: 2500,
        source: 'owner_manual_approve',
        actorUid: 'reseller_owner_1',
      });
      assert.equal(res.ok, true);
      assert.equal(res.alreadyPaid, false);
      assert.equal(res.walletTxnId, 'MJPAY-MJC-21001-CLM001');

      const walletSnap = await adminDb.collection('resellerWallets').doc('worker_fresh_1').get();
      assert.equal(walletSnap.exists, true);
      const wallet = walletSnap.data()!;
      assertOnlyWhitelistedKeys(wallet, ALLOWED_WALLET_KEYS, 'resellerWallets');
      assert.equal(wallet.resellerUid, 'worker_fresh_1');
      assert.equal(wallet.ownerUid, 'worker_fresh_1');
      assert.equal(wallet.hasWalletDocument, true);
      assert.equal(wallet.availableBalanceBdt, 25);
      assert.equal(wallet.totalCreditedEarningsBdt, 25);
      assert.equal(wallet.currency, 'BDT');
      assert.equal(typeof wallet.updatedAt?.toMillis, 'function');

      const txnSnap = await adminDb.collection('walletTransactions').doc('MJPAY-MJC-21001-CLM001').get();
      assert.equal(txnSnap.exists, true);
      const txn = txnSnap.data()!;
      assertOnlyWhitelistedKeys(txn, ALLOWED_TXN_KEYS, 'walletTransactions');
      assert.equal(txn.type, 'micro_job_reward');
      assert.equal(txn.direction, 'credit');
      assert.equal(txn.amount, 25);
      assert.equal(txn.balanceAfterBdt, 25);
      assert.equal(txn.currency, 'BDT');
      assert.equal(txn.status, 'completed');
      assert.equal(typeof txn.createdAt?.toMillis, 'function');

      const jobSnap = await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21001-FUND01').get();
      assert.equal(jobSnap.data()!.paidOutPoisha, 2500);
    });

    // Scenario 2: Existing worker wallet credit (exact integer poisha, preserves all balances)
    await runScenario('2. Existing worker wallet credit preserves existing balances & poisha precision', async () => {
      await adminDb.collection('resellerWallets').doc('worker_existing_1').set({
        ...buildInitialWalletFields('worker_existing_1'),
        availableBalanceBdt: 120.5,
        totalCreditedEarningsBdt: 300.25,
        totalWithdrawnBdt: 150,
        reservedWithdrawalBdt: 29.75,
        totalDepositsBdt: 50,
        updatedAt: new Date(),
      });
      await adminDb.collection('zinipayInvoices').doc('ZINI-FUND-002').set({
        invoiceId: 'ZINI-FUND-002',
        userId: 'reseller_owner_1',
        purpose: 'micro_job_post_payment',
        status: 'COMPLETED',
        amountBdt: 100,
        verifiedAmountBdt: 100,
      });
      await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21002-FUND02').set(
        makeFundedJobDoc({
          jobId: 'MJ-21002-FUND02',
          numericJobId: 21002,
          paymentInvoiceId: 'ZINI-FUND-002',
          rewardPerTaskPoisha: 75,
          rewardPerTaskBdt: 0.75,
        })
      );
      await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21002-CLM002').set(
        makeClaimDoc({
          claimId: 'MJC-21002-CLM002',
          jobId: 'MJ-21002-FUND02',
          numericJobId: 21002,
          workerUid: 'worker_existing_1',
          rewardPerTaskPoisha: 75,
          rewardPerTaskBdt: 0.75,
        })
      );

      const res = await payoutAdapter.creditWorkerRewardAtomically({
        workerUid: 'worker_existing_1',
        jobId: 'MJ-21002-FUND02',
        claimId: 'MJC-21002-CLM002',
        numericJobId: 21002,
        jobTitle: 'Funded Micro Job Task',
        amountPoisha: 75,
        source: 'auto_24h_approve',
      });
      assert.equal(res.ok, true);
      const wallet = (await adminDb.collection('resellerWallets').doc('worker_existing_1').get()).data()!;
      assert.equal(wallet.availableBalanceBdt, 121.25);
      assert.equal(wallet.totalCreditedEarningsBdt, 301);
      assert.equal(wallet.totalWithdrawnBdt, 150);
      assert.equal(wallet.reservedWithdrawalBdt, 29.75);
      assert.equal(wallet.totalDepositsBdt, 50);
    });

    // Scenario 3: Duplicate payout prevention
    await runScenario('3. Duplicate payout prevention returns alreadyPaid with zero double-credit', async () => {
      await adminDb.collection('zinipayInvoices').doc('ZINI-FUND-001').set({
        invoiceId: 'ZINI-FUND-001',
        userId: 'reseller_owner_1',
        purpose: 'micro_job_post_payment',
        status: 'COMPLETED',
        amountBdt: 100,
        verifiedAmountBdt: 100,
      });
      await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21001-FUND01').set(makeFundedJobDoc());
      await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21001-CLM001').set(makeClaimDoc());

      const first = await payoutAdapter.creditWorkerRewardAtomically({
        workerUid: 'worker_fresh_1',
        jobId: 'MJ-21001-FUND01',
        claimId: 'MJC-21001-CLM001',
        numericJobId: 21001,
        jobTitle: 'Funded Micro Job Task',
        amountPoisha: 2500,
        source: 'owner_manual_approve',
      });
      assert.equal(first.ok, true);
      assert.equal(first.alreadyPaid, false);

      const second = await payoutAdapter.creditWorkerRewardAtomically({
        workerUid: 'worker_fresh_1',
        jobId: 'MJ-21001-FUND01',
        claimId: 'MJC-21001-CLM001',
        numericJobId: 21001,
        jobTitle: 'Funded Micro Job Task',
        amountPoisha: 2500,
        source: 'owner_manual_approve',
      });
      assert.equal(second.ok, true);
      assert.equal(second.alreadyPaid, true);

      const wallet = (await adminDb.collection('resellerWallets').doc('worker_fresh_1').get()).data()!;
      assert.equal(wallet.availableBalanceBdt, 25);
      const job = (await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21001-FUND01').get()).data()!;
      assert.equal(job.paidOutPoisha, 2500);
    });

    // Scenario 4: Insufficient funded job budget (unfunded manual job & exhausted net budget)
    await runScenario('4. Insufficient funded job budget & unfunded manual job blocked cleanly', async () => {
      // 4A: Unfunded manual verification job
      await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21003-UNFUND').set(
        makeFundedJobDoc({
          jobId: 'MJ-21003-UNFUND',
          numericJobId: 21003,
          paymentStatus: 'pending_admin_verification',
          paymentInvoiceId: undefined,
          walletReservationStatus: 'not_required',
        })
      );
      await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21003-CLM1').set(
        makeClaimDoc({
          claimId: 'MJC-21003-CLM1',
          jobId: 'MJ-21003-UNFUND',
          numericJobId: 21003,
        })
      );
      const unfundedRes = await payoutAdapter.creditWorkerRewardAtomically({
        workerUid: 'worker_fresh_1',
        jobId: 'MJ-21003-UNFUND',
        claimId: 'MJC-21003-CLM1',
        numericJobId: 21003,
        jobTitle: 'Unfunded',
        amountPoisha: 2500,
        source: 'owner_manual_approve',
      });
      assert.equal(unfundedRes.ok, false);
      assert.equal(unfundedRes.errorCode, 'INSUFFICIENT_FUNDED_JOB_BUDGET');

      // 4B: Funded job whose paidOutPoisha + reward > netBudgetPoisha
      await adminDb.collection('zinipayInvoices').doc('ZINI-FUND-004').set({
        invoiceId: 'ZINI-FUND-004',
        userId: 'reseller_owner_1',
        purpose: 'micro_job_post_payment',
        status: 'COMPLETED',
        amountBdt: 100,
        verifiedAmountBdt: 100,
      });
      await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21004-EXHAUST').set(
        makeFundedJobDoc({
          jobId: 'MJ-21004-EXHAUST',
          numericJobId: 21004,
          paymentInvoiceId: 'ZINI-FUND-004',
          netBudgetPoisha: 9800,
          paidOutPoisha: 8000,
          rewardPerTaskPoisha: 2500,
          rewardPerTaskBdt: 25,
        })
      );
      await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21004-CLM1').set(
        makeClaimDoc({
          claimId: 'MJC-21004-CLM1',
          jobId: 'MJ-21004-EXHAUST',
          numericJobId: 21004,
          rewardPerTaskPoisha: 2500,
          rewardPerTaskBdt: 25,
        })
      );
      const exhaustRes = await payoutAdapter.creditWorkerRewardAtomically({
        workerUid: 'worker_fresh_1',
        jobId: 'MJ-21004-EXHAUST',
        claimId: 'MJC-21004-CLM1',
        numericJobId: 21004,
        jobTitle: 'Exhausted',
        amountPoisha: 2500,
        source: 'auto_24h_approve',
      });
      assert.equal(exhaustRes.ok, false);
      assert.equal(exhaustRes.errorCode, 'INSUFFICIENT_FUNDED_JOB_BUDGET');
      const walletSnap = await adminDb.collection('resellerWallets').doc('worker_fresh_1').get();
      assert.equal(walletSnap.exists, false);
    });

    // Scenario 5: Normal withdrawal after Micro Job reward (verified against REAL firestore.rules)
    await runScenario('5. Normal withdrawal after Micro Job reward passes live firestore.rules', async () => {
      await adminDb.collection('zinipayInvoices').doc('ZINI-FUND-005').set({
        invoiceId: 'ZINI-FUND-005',
        userId: 'reseller_owner_1',
        purpose: 'micro_job_post_payment',
        status: 'COMPLETED',
        amountBdt: 200,
        verifiedAmountBdt: 200,
      });
      await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21005-WD').set(
        makeFundedJobDoc({
          jobId: 'MJ-21005-WD',
          numericJobId: 21005,
          paymentInvoiceId: 'ZINI-FUND-005',
          totalBudgetPoisha: 20000,
          companyChargePoisha: 400,
          netBudgetPoisha: 19600,
          totalBudgetBdt: 200,
          companyChargeBdt: 4,
          netBudgetBdt: 196,
          rewardPerTaskPoisha: 15000,
          rewardPerTaskBdt: 150,
          jobLimit: 1,
        })
      );
      await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21005-WD').set(
        makeClaimDoc({
          claimId: 'MJC-21005-WD',
          jobId: 'MJ-21005-WD',
          numericJobId: 21005,
          workerUid: 'worker_wd_1',
          rewardPerTaskPoisha: 15000,
          rewardPerTaskBdt: 150,
        })
      );

      const creditRes = await payoutAdapter.creditWorkerRewardAtomically({
        workerUid: 'worker_wd_1',
        jobId: 'MJ-21005-WD',
        claimId: 'MJC-21005-WD',
        numericJobId: 21005,
        jobTitle: 'Withdrawal Test Job',
        amountPoisha: 15000,
        source: 'owner_manual_approve',
      });
      assert.equal(creditRes.ok, true);

      // Now authenticate as worker_wd_1 via RulesTestEnvironment and perform a normal withdrawal reserve update
      const workerDb = testEnv.authenticatedContext('worker_wd_1', {
        email: 'worker_wd_1@example.com',
        email_verified: true,
      }).firestore();

      const walletRef = doc(workerDb, 'resellerWallets', 'worker_wd_1');
      const walletBefore = await assertSucceeds(getDoc(walletRef));
      assert.equal(walletBefore.data()!.availableBalanceBdt, 150);

      await assertSucceeds(
        updateDoc(walletRef, {
          availableBalanceBdt: 50,
          reservedWithdrawalBdt: 100,
          updatedAt: serverTimestamp(),
        })
      );
      await assertSucceeds(
        setDoc(doc(workerDb, 'walletTransactions', 'WD-REQ-1001'), {
          transactionId: 'WD-REQ-1001',
          resellerUid: 'worker_wd_1',
          orderId: '',
          withdrawalRequestId: 'WDR-1001',
          type: 'withdrawal_request',
          direction: 'debit',
          amount: 100,
          balanceAfterBdt: 50,
          currency: 'BDT',
          status: 'reserved',
          description: 'Reseller withdrawal request',
          processedBy: 'worker_wd_1',
          idempotencyKey: 'WD-REQ-1001',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    });

    // Scenario 6: Normal order payment after Micro Job reward + client cannot forge micro_job_reward
    await runScenario('6. Normal order payment after Micro Job reward passes rules & forged client reward fails', async () => {
      await adminDb.collection('zinipayInvoices').doc('ZINI-FUND-006').set({
        invoiceId: 'ZINI-FUND-006',
        userId: 'reseller_owner_1',
        purpose: 'micro_job_post_payment',
        status: 'COMPLETED',
        amountBdt: 200,
        verifiedAmountBdt: 200,
      });
      await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21006-ORD').set(
        makeFundedJobDoc({
          jobId: 'MJ-21006-ORD',
          numericJobId: 21006,
          paymentInvoiceId: 'ZINI-FUND-006',
          totalBudgetPoisha: 20000,
          companyChargePoisha: 400,
          netBudgetPoisha: 19600,
          totalBudgetBdt: 200,
          companyChargeBdt: 4,
          netBudgetBdt: 196,
          rewardPerTaskPoisha: 12000,
          rewardPerTaskBdt: 120,
          jobLimit: 1,
        })
      );
      await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21006-ORD').set(
        makeClaimDoc({
          claimId: 'MJC-21006-ORD',
          jobId: 'MJ-21006-ORD',
          numericJobId: 21006,
          workerUid: 'worker_ord_1',
          rewardPerTaskPoisha: 12000,
          rewardPerTaskBdt: 120,
        })
      );

      const creditRes = await payoutAdapter.creditWorkerRewardAtomically({
        workerUid: 'worker_ord_1',
        jobId: 'MJ-21006-ORD',
        claimId: 'MJC-21006-ORD',
        numericJobId: 21006,
        jobTitle: 'Order Payment Test Job',
        amountPoisha: 12000,
        source: 'owner_manual_approve',
      });
      assert.equal(creditRes.ok, true);

      const workerDb = testEnv.authenticatedContext('worker_ord_1', {
        email: 'worker_ord_1@example.com',
        email_verified: true,
      }).firestore();

      // Normal order delivery payment deduction works seamlessly on the credited wallet
      await assertSucceeds(
        updateDoc(doc(workerDb, 'resellerWallets', 'worker_ord_1'), {
          availableBalanceBdt: 60,
          lastOrderPaymentTxnId: 'ORDPAY-9001',
          updatedAt: serverTimestamp(),
        })
      );
      await assertSucceeds(
        setDoc(doc(workerDb, 'walletTransactions', 'ORDPAY-9001'), {
          transactionId: 'ORDPAY-9001',
          resellerUid: 'worker_ord_1',
          orderId: 'ORD-9001',
          withdrawalRequestId: '',
          type: 'order_delivery_payment',
          direction: 'debit',
          amount: 60,
          balanceAfterBdt: 60,
          currency: 'BDT',
          status: 'completed',
          description: 'Delivery charge payment from wallet',
          processedBy: 'worker_ord_1',
          idempotencyKey: 'ORDPAY-9001',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      // Client CANNOT directly mint a micro_job_reward credit transaction
      await assertFails(
        setDoc(doc(workerDb, 'walletTransactions', 'MJPAY-FORGED-999'), {
          transactionId: 'MJPAY-FORGED-999',
          resellerUid: 'worker_ord_1',
          orderId: 'MJ-21006-ORD',
          withdrawalRequestId: '',
          type: 'micro_job_reward',
          direction: 'credit',
          amount: 500,
          balanceAfterBdt: 560,
          currency: 'BDT',
          status: 'completed',
          description: 'Forged credit',
          processedBy: 'worker_ord_1',
          idempotencyKey: 'MJPAY-FORGED-999',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      // Client CANNOT read or write microJobPendingDrafts
      await assertFails(getDoc(doc(workerDb, 'microJobPendingDrafts', 'ZINI-FUND-006')));
      await assertFails(
        setDoc(doc(workerDb, 'microJobPendingDrafts', 'ZINI-FORGED-001'), {
          invoiceId: 'ZINI-FORGED-001',
        })
      );
    });

    // Scenario 7: Concurrent payout attempts
    await runScenario('7. Concurrent payout attempts credit worker wallet exactly once', async () => {
      await adminDb.collection('zinipayInvoices').doc('ZINI-FUND-007').set({
        invoiceId: 'ZINI-FUND-007',
        userId: 'reseller_owner_1',
        purpose: 'micro_job_post_payment',
        status: 'COMPLETED',
        amountBdt: 100,
        verifiedAmountBdt: 100,
      });
      await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21007-CONC').set(
        makeFundedJobDoc({
          jobId: 'MJ-21007-CONC',
          numericJobId: 21007,
          paymentInvoiceId: 'ZINI-FUND-007',
        })
      );
      await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21007-CONC').set(
        makeClaimDoc({
          claimId: 'MJC-21007-CONC',
          jobId: 'MJ-21007-CONC',
          numericJobId: 21007,
          workerUid: 'worker_conc_1',
        })
      );

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          payoutAdapter.creditWorkerRewardAtomically({
            workerUid: 'worker_conc_1',
            jobId: 'MJ-21007-CONC',
            claimId: 'MJC-21007-CONC',
            numericJobId: 21007,
            jobTitle: 'Concurrent Job',
            amountPoisha: 2500,
            source: 'auto_24h_approve',
          })
        )
      );

      assert.ok(results.every((r) => r.ok));
      const freshCredits = results.filter((r) => !r.alreadyPaid);
      assert.equal(freshCredits.length, 1);

      const wallet = (await adminDb.collection('resellerWallets').doc('worker_conc_1').get()).data()!;
      assert.equal(wallet.availableBalanceBdt, 25);
      const job = (await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21007-CONC').get()).data()!;
      assert.equal(job.paidOutPoisha, 2500);
    });

    // Scenario 8: Crash and retry recovery (wallet credited, crash before claim updated to paid)
    await runScenario('8. Crash and retry recovery reconciles claim to paid without double credit', async () => {
      await adminDb.collection('zinipayInvoices').doc('ZINI-FUND-008').set({
        invoiceId: 'ZINI-FUND-008',
        userId: 'reseller_owner_1',
        purpose: 'micro_job_post_payment',
        status: 'COMPLETED',
        amountBdt: 100,
        verifiedAmountBdt: 100,
      });
      await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21008-CRASH').set(
        makeFundedJobDoc({
          jobId: 'MJ-21008-CRASH',
          numericJobId: 21008,
          paymentInvoiceId: 'ZINI-FUND-008',
        })
      );
      await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21008-CRASH').set(
        makeClaimDoc({
          claimId: 'MJC-21008-CRASH',
          jobId: 'MJ-21008-CRASH',
          numericJobId: 21008,
          workerUid: 'worker_crash_1',
          status: 'verified_pending_payout',
          payoutStatus: 'pending',
        })
      );

      // Step 1: Wallet credit commits, simulating crash right before claim transitions to 'paid'
      const preCrashCredit = await payoutAdapter.creditWorkerRewardAtomically({
        workerUid: 'worker_crash_1',
        jobId: 'MJ-21008-CRASH',
        claimId: 'MJC-21008-CRASH',
        numericJobId: 21008,
        jobTitle: 'Crash Recovery Job',
        amountPoisha: 2500,
        source: 'owner_manual_approve',
      });
      assert.equal(preCrashCredit.ok, true);
      assert.equal(preCrashCredit.alreadyPaid, false);

      // Claim is STILL verified_pending_payout (simulating process crash between wallet commit and claim update)
      const claimBeforeRetry = (
        await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc('MJC-21008-CRASH').get()
      ).data()!;
      assert.equal(claimBeforeRetry.status, 'verified_pending_payout');

      // Step 2: Retry reconciliation via retryClaimPayoutForAdmin
      const retryRes = await microJobAdapter.retryClaimPayoutForAdmin!({
        claimId: 'MJC-21008-CRASH',
        adminUid: 'super_admin_1',
        adminEmail: 'smhasibur01324@gmail.com',
        idToken: '',
      });
      assert.equal(retryRes.ok, true);
      assert.equal(retryRes.claim?.status, 'paid');
      assert.equal(retryRes.claim?.payoutStatus, 'paid');
      assert.equal(retryRes.claim?.walletTxnId, 'MJPAY-MJC-21008-CRASH');

      // Wallet balance MUST still be 25 (NOT 50!)
      const walletAfterRetry = (
        await adminDb.collection('resellerWallets').doc('worker_crash_1').get()
      ).data()!;
      assert.equal(walletAfterRetry.availableBalanceBdt, 25);
      const jobAfterRetry = (
        await adminDb.collection(MICRO_JOBS_COLLECTION).doc('MJ-21008-CRASH').get()
      ).data()!;
      assert.equal(jobAfterRetry.paidOutPoisha, 2500);
    });

    console.log(`\nALL ${passed}/8 REAL FIRESTORE EMULATOR PAYOUT SCENARIOS PASSED!`);
  } finally {
    await testEnv.cleanup();
    await deleteApp(adminApp);
  }
}

run().catch((err) => {
  console.error('EMULATOR PAYOUT TEST SUITE FAILED:', err);
  process.exit(1);
});

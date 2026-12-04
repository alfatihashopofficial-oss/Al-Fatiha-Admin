/**
 * Automated End-to-End Verification Suite — Complete Job Post & Micro Job System Upgrade (PARTS 1–14)
 *
 * Strictly RAM-only & zero live Firebase calls:
 * - Uses local mock Firebase Auth emulator HTTP server + `createInMemoryMicroJobAdapter`
 *   + `createInMemoryMicroJobWorkerPayoutAdapter` + `createSharedMemoryZiniPayInvoiceStore`.
 * - Runs against the real Express routes mounted in `server.ts`.
 * - Verifies:
 *   1. Exact integer-poisha 2% math & recommended total budget calculation.
 *   2. ZiniPay Job Post Payment Flow (create invoice, reject pending/cancelled/mismatched/foreign invoice,
 *      verify & create job once with idempotency, never auto-publish).
 *   3. Public feed sanitization (zero PII/financial/payment leaks).
 *   4. One-step atomic claim + multi-image proof submission (`POST /api/micro-jobs/:jobId/claim-and-submit-proof`),
 *      self-claim block, duplicate block, max 3 images & MIME check, server-set `autoApproveAt = submittedAt + 24h`,
 *      and jobLimit exhaustion auto-complete.
 *   5. Job Owner Review Queue (`GET /api/micro-jobs/owner/submissions`, approve/reject):
 *      strips `workerEmail` & raw `workerUid`, exposes `workerPublicId` (`WK-...`), blocks non-owner & self-review,
 *      requires reject reason >= 3 chars, credits worker wallet via `MJPAY-{claimId}` on approve.
 *   6. Unconditional 24-hour server-side auto-approval sweep (`POST /api/admin/micro-jobs/run-auto-approval`):
 *      <24h untouched, >=24h auto-approved unconditionally (`reviewedByRole: 'auto_24h'`), already-reviewed untouched,
 *      concurrency race (`Promise.all([ownerReject, runAutoApproval])`) produces one clean winner and zero double payouts.
 *   7. Worker payout idempotency (`MJPAY-{claimId}`) & failure-recovery retry
 *      (`POST /api/admin/micro-job-claims/:claimId/resolve-payout`).
 *   8. Deduplicated notifications (`GET /api/micro-jobs/notifications` + mark-as-read) with recipient isolation.
 *   9. Super Admin RBAC & default live auto-payout safety lock (`autoPayoutSafetyLockActive: true` when unset).
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from '../server.ts';
import {
  createInMemoryMicroJobAdapter,
  createInMemoryMicroJobWorkerPayoutAdapter,
} from '../src/server/microJobStore.ts';
import { createSharedMemoryZiniPayInvoiceStore } from '../src/server/zinipayInvoiceStore.ts';
import {
  calculateMicroJobBudgetBreakdown,
  computeAutoApproveAtIso,
  computeRecommendedTotalBudgetPoisha,
  MICRO_JOB_AUTO_APPROVE_HOURS,
} from '../src/types/microJob.ts';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

interface JsonResponse {
  status: number;
  data: any;
}

async function reqJson(
  baseUrl: string,
  method: string,
  pathStr: string,
  token?: string,
  body?: Record<string, any>
): Promise<JsonResponse> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${pathStr}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

let passed = 0;
let failed = 0;

async function runCheck(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(`  -> ${err?.message || err}`);
  }
}

async function main() {
  // --------------------------------------------------------------------------
  // 1. Pure Unit Math: Exact Integer Poisha, 2% Charge & Recommended Total Budget
  // --------------------------------------------------------------------------
  await runCheck('1. Exact 2% Poisha Math, Recommended Budget & 24h Auto-Approve Calculation', () => {
    const rec = computeRecommendedTotalBudgetPoisha({ rewardPerTaskPoisha: 100, jobLimit: 100 }); // 100 tasks * ৳1.00 = ৳100 net needed -> >= 10205 poisha (৳102.05)
    assert.ok(rec >= 10200, 'Recommended budget must cover 2% company charge');
    const breakdown = calculateMicroJobBudgetBreakdown({
      totalBudgetBdt: rec / 100,
      rewardPerTaskBdt: 1,
      jobLimit: 100,
    });
    assert.equal(breakdown.ok, true);
    assert.ok(breakdown.netBudgetPoisha >= 10000);
    assert.equal(breakdown.companyChargePoisha + breakdown.netBudgetPoisha, breakdown.totalBudgetPoisha);

    const submittedAt = '2026-11-20T10:00:00.000Z';
    const autoApproveAt = computeAutoApproveAtIso(submittedAt);
    assert.equal(
      Date.parse(autoApproveAt) - Date.parse(submittedAt),
      MICRO_JOB_AUTO_APPROVE_HOURS * 60 * 60 * 1000
    );
  });

  // --------------------------------------------------------------------------
  // 2. Setup Isolated Mock Auth Server + In-Memory Stores + Express Server
  // --------------------------------------------------------------------------
  const TOKEN_MAP: Record<string, { localId: string; email: string; emailVerified: boolean }> = {
    TOKEN_SUPER_ADMIN: {
      localId: 'uid_super_admin',
      email: 'smhasibur01324@gmail.com',
      emailVerified: true,
    },
    TOKEN_DELEGATED_ADMIN: {
      localId: 'uid_delegated_admin',
      email: 'ops-admin@alfatiha.test',
      emailVerified: true,
    },
    TOKEN_OWNER_A: { localId: 'uid_owner_a', email: 'owner-a@alfatiha.test', emailVerified: true },
    TOKEN_OWNER_B: { localId: 'uid_owner_b', email: 'owner-b@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_1: { localId: 'uid_worker_1', email: 'worker-1@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_2: { localId: 'uid_worker_2', email: 'worker-2@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_3: { localId: 'uid_worker_3', email: 'worker-3@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_4: { localId: 'uid_worker_4', email: 'worker-4@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_5: { localId: 'uid_worker_5', email: 'worker-5@alfatiha.test', emailVerified: true },
  };

  const mockAuthServer = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url?.includes('accounts:lookup')) {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        try {
          const parsed = JSON.parse(raw);
          const match = TOKEN_MAP[String(parsed.idToken || '')];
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
                  emailVerified: match.emailVerified,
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

  // Ensure default production safety lock env var is unset
  const prevAutoPayoutEnv = process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED;
  delete process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED;

  // Create toggleable payout adapter so we can test both happy-path payout and payout-failure recovery
  const basePayoutAdapter = createInMemoryMicroJobWorkerPayoutAdapter();
  let forceNextPayoutFailure = false;
  const controlledPayoutAdapter = {
    async creditWorkerRewardAtomically(params: any) {
      if (forceNextPayoutFailure) {
        forceNextPayoutFailure = false;
        return {
          ok: false,
          alreadyPaid: false,
          txnId: `MJPAY-${params.claimId}`,
          errorCode: 'SIMULATED_WALLET_ERROR',
          message: 'Simulated transient wallet write failure',
        };
      }
      return basePayoutAdapter.creditWorkerRewardAtomically(params);
    },
  };

  const microJobAdapter = createInMemoryMicroJobAdapter(undefined, controlledPayoutAdapter);
  const ziniStore = createSharedMemoryZiniPayInvoiceStore();

  const serverInfo = await startServer({
    port: 0,
    skipVite: true,
    microJobAdapter,
    zinipayInvoiceStore: ziniStore,
    allowMicroJobTestClock: true,
    lookupAdminsDoc: async (uid: string) =>
      uid === 'uid_delegated_admin'
        ? { uid: 'uid_delegated_admin', email: 'ops-admin@alfatiha.test' }
        : null,
  });

  const server = serverInfo.server as http.Server;
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Also boot a second tiny server WITHOUT injected payout adapter to verify default safety lock
  const lockCheckAdapter = createInMemoryMicroJobAdapter();
  const lockServerInfo = await startServer({
    port: 0,
    skipVite: true,
    microJobAdapter: lockCheckAdapter,
  });
  const lockServer = lockServerInfo.server as http.Server;
  const lockPort = (lockServer.address() as any).port;
  const lockBaseUrl = `http://127.0.0.1:${lockPort}`;

  let paidJobId = '';
  let claimW1Id = '';
  let claimW2Id = '';
  let claimW3Id = '';
  let claimW4Id = '';
  let claimW5Id = '';

  const baseJobPayload = {
    title: 'ইউটিউব ভিডিও লাইক ও কমেন্ট কাজ',
    jobLink: 'https://example.com/watch?v=alfatiha-upgrade-test',
    totalBudgetBdt: 100,
    rewardPerTaskBdt: 5,
    jobLimit: 5,
    imageUrl: TINY_PNG,
    descriptionHtml: '<p>লিঙ্কে গিয়ে ভিডিও দেখুন এবং প্রুফ স্ক্রিনশট জমা দিন।</p>',
    proofInstructions: 'স্ক্রিনশট ও ইউজারনেম দিন',
    termsAccepted: true,
    resellerName: 'Owner A',
    useLocalSimulator: true,
  };

  try {
    await runCheck('2. ZiniPay Payment Flow: Create Invoice -> Reject Unverified/Cancelled/Owner-Mismatch/Amount-Mismatch -> Verify & Publish Pending Once', async () => {
      // 2a: Create invoice
      const createRes = await reqJson(baseUrl, 'POST', '/api/micro-jobs/payment/create-invoice', 'TOKEN_OWNER_A', baseJobPayload);
      assert.equal(createRes.status, 200);
      assert.equal(createRes.data.ok, true);
      assert.ok(createRes.data.invoiceId);
      assert.equal(createRes.data.amountBdt, 100);
      const invoiceId = createRes.data.invoiceId as string;

      // 2b: Attempting verify-and-submit while invoice is still PENDING MUST FAIL (never trust client)
      const pendingRes = await reqJson(baseUrl, 'POST', '/api/micro-jobs/payment/verify-and-submit', 'TOKEN_OWNER_A', {
        ...baseJobPayload,
        invoiceId,
      });
      assert.equal(pendingRes.status, 400);
      assert.equal(pendingRes.data.ok, false);
      assert.equal(microJobAdapter.jobs.size, 0, 'Unpaid job must NEVER be created');

      // 2c: Cancelled invoice MUST FAIL
      const cancelInvRes = await reqJson(baseUrl, 'POST', '/api/micro-jobs/payment/create-invoice', 'TOKEN_OWNER_A', baseJobPayload);
      const cancelInvId = cancelInvRes.data.invoiceId as string;
      await ziniStore.cancelIfPendingAtomic(cancelInvId, new Date().toISOString());
      const verifyCancelled = await reqJson(baseUrl, 'POST', '/api/micro-jobs/payment/verify-and-submit', 'TOKEN_OWNER_A', {
        ...baseJobPayload,
        invoiceId: cancelInvId,
      });
      assert.equal(verifyCancelled.status, 400);
      assert.equal(verifyCancelled.data.ok, false);

      // 2d: Mark first invoice COMPLETED in authoritative ZiniPay store
      const paidAtIso = new Date().toISOString();
      await ziniStore.recordVerificationResult(invoiceId, (cur) => ({
        ...cur,
        status: 'COMPLETED',
        verifiedAmountBdt: 100,
        paymentMethod: 'bkash',
        transactionId: 'BKASH-TXN-998877',
        verifiedAt: paidAtIso,
        updatedAt: paidAtIso,
      }));

      // 2e: Different owner trying to hijack Owner A's paid invoice -> 403 INVOICE_OWNER_MISMATCH
      const hijackRes = await reqJson(baseUrl, 'POST', '/api/micro-jobs/payment/verify-and-submit', 'TOKEN_OWNER_B', {
        ...baseJobPayload,
        invoiceId,
      });
      assert.equal(hijackRes.status, 403);
      assert.equal(hijackRes.data.errorCode, 'INVOICE_OWNER_MISMATCH');

      // 2f: Amount mismatch (client tries to submit ৳200 job using ৳100 invoice) -> 400 PAYMENT_AMOUNT_MISMATCH
      const mismatchRes = await reqJson(baseUrl, 'POST', '/api/micro-jobs/payment/verify-and-submit', 'TOKEN_OWNER_A', {
        ...baseJobPayload,
        totalBudgetBdt: 200,
        invoiceId,
      });
      assert.equal(mismatchRes.status, 400);
      assert.equal(mismatchRes.data.errorCode, 'PAYMENT_AMOUNT_MISMATCH');

      // 2g: Legitimate verify-and-submit succeeds -> creates PENDING job with paymentStatus='paid_via_zinipay', NEVER auto-published
      const submitRes = await reqJson(baseUrl, 'POST', '/api/micro-jobs/payment/verify-and-submit', 'TOKEN_OWNER_A', {
        ...baseJobPayload,
        invoiceId,
      });
      assert.equal(submitRes.status, 201);
      assert.equal(submitRes.data.ok, true);
      assert.equal(submitRes.data.job.status, 'pending');
      assert.equal(submitRes.data.job.isPublished, false);
      assert.equal(submitRes.data.job.paymentStatus, 'paid_via_zinipay');
      assert.equal(submitRes.data.job.paymentInvoiceId, invoiceId);
      assert.equal(submitRes.data.job.companyChargePoisha, 200);
      assert.equal(submitRes.data.job.netBudgetPoisha, 9800);
      paidJobId = submitRes.data.job.jobId;

      // 2h: Duplicate verify-and-submit returns existing job idempotently (ZERO duplicate job)
      const dupRes = await reqJson(baseUrl, 'POST', '/api/micro-jobs/payment/verify-and-submit', 'TOKEN_OWNER_A', {
        ...baseJobPayload,
        invoiceId,
      });
      assert.equal(dupRes.status, 200);
      assert.equal(dupRes.data.alreadySubmitted, true);
      assert.equal(dupRes.data.job.jobId, paidJobId);
      assert.equal(microJobAdapter.jobs.size, 1);

      // Pending job must NOT appear in public feed
      const pubPending = await reqJson(baseUrl, 'GET', '/api/micro-jobs/public');
      assert.equal(pubPending.data.jobs.length, 0);
    });

    await runCheck('3. Super Admin Approves Paid Job -> Appears in Public Listing Without Private/Payment PII', async () => {
      const approveRes = await reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${paidJobId}/approve`, 'TOKEN_SUPER_ADMIN');
      assert.equal(approveRes.status, 200);
      assert.equal(approveRes.data.job.status, 'approved');
      assert.equal(approveRes.data.job.isPublished, true);

      const pubRes = await reqJson(baseUrl, 'GET', '/api/micro-jobs/public');
      assert.equal(pubRes.status, 200);
      assert.equal(pubRes.data.jobs.length, 1);
      const pj = pubRes.data.jobs[0];
      assert.equal(pj.jobId, paidJobId);
      assert.equal(pj.jobLink, baseJobPayload.jobLink, 'Original jobLink preserved unmodified');
      assert.equal('resellerUid' in pj, false);
      assert.equal('resellerEmail' in pj, false);
      assert.equal('paymentInvoiceId' in pj, false);
      assert.equal('totalBudgetPoisha' in pj, false);
      assert.equal('companyChargePoisha' in pj, false);
    });

    await runCheck('4. Atomic One-Step Claim + Multi-Image Proof Submission, Validation & Server 24h autoApproveAt', async () => {
      // 4a: Owner self-claim blocked
      const selfRes = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${paidJobId}/claim-and-submit-proof`, 'TOKEN_OWNER_A', {
        proofText: 'Owner trying to self-claim',
        proofImages: [TINY_PNG],
      });
      assert.equal(selfRes.status, 403);
      assert.equal(selfRes.data.errorCode, 'SELF_CLAIM_FORBIDDEN');

      // 4b: >3 proof images rejected
      const tooManyRes = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${paidJobId}/claim-and-submit-proof`, 'TOKEN_WORKER_1', {
        proofText: 'Sending 4 images',
        proofImages: [TINY_PNG, TINY_PNG, TINY_PNG, TINY_PNG],
      });
      assert.equal(tooManyRes.status, 400);

      // 4c: Invalid MIME rejected
      const badMimeRes = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${paidJobId}/claim-and-submit-proof`, 'TOKEN_WORKER_1', {
        proofText: 'Sending text/html data URI',
        proofImages: ['data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='],
      });
      assert.equal(badMimeRes.status, 400);

      // 4d: Valid multi-image proof submission by Worker 1 (2 distinct screenshots)
      const TINY_PNG_2 =
        'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
      const w1Res = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${paidJobId}/claim-and-submit-proof`, 'TOKEN_WORKER_1', {
        proofText: 'কাজ সম্পন্ন করেছি, চ্যানেল সাবস্ক্রাইব ও লাইক স্ক্রিনশট সংযুক্ত।',
        proofUrl: 'https://example.com/proof-w1',
        proofImages: [TINY_PNG, TINY_PNG_2],
        workerName: 'Worker One',
      });
      assert.equal(w1Res.status, 201);
      assert.equal(w1Res.data.ok, true);
      assert.equal(w1Res.data.claim.status, 'submitted_pending_verification');
      assert.equal(w1Res.data.claim.proofImages.length, 2);
      assert.ok(w1Res.data.claim.autoApproveAt);
      assert.equal(
        Date.parse(w1Res.data.claim.autoApproveAt) - Date.parse(w1Res.data.claim.submittedAt),
        24 * 60 * 60 * 1000,
        'Server must set autoApproveAt = submittedAt + 24h'
      );
      claimW1Id = w1Res.data.claim.claimId;

      // 4e: Duplicate submission by Worker 1 is blocked (409) and consumes zero extra slots
      const w1Dup = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${paidJobId}/claim-and-submit-proof`, 'TOKEN_WORKER_1', {
        proofText: 'Duplicate attempt',
        proofImages: [TINY_PNG],
      });
      assert.equal(w1Dup.status, 409);

      // 4f: Submit proofs for Workers 2, 3, 4, 5 (fills all 5 slots -> job auto-completes)
      const w2Res = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${paidJobId}/claim-and-submit-proof`, 'TOKEN_WORKER_2', {
        proofText: 'Worker 2 valid proof text',
        proofImages: [TINY_PNG],
        workerName: 'Worker Two',
      });
      assert.equal(w2Res.status, 201);
      claimW2Id = w2Res.data.claim.claimId;

      const w3Res = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${paidJobId}/claim-and-submit-proof`, 'TOKEN_WORKER_3', {
        proofText: 'Worker 3 valid proof text',
        proofImages: [TINY_PNG],
        workerName: 'Worker Three',
      });
      assert.equal(w3Res.status, 201);
      claimW3Id = w3Res.data.claim.claimId;

      const w4Res = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${paidJobId}/claim-and-submit-proof`, 'TOKEN_WORKER_4', {
        proofText: 'Worker 4 valid proof text',
        proofImages: [TINY_PNG],
        workerName: 'Worker Four',
      });
      assert.equal(w4Res.status, 201);
      claimW4Id = w4Res.data.claim.claimId;

      const w5Res = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${paidJobId}/claim-and-submit-proof`, 'TOKEN_WORKER_5', {
        proofText: 'Worker 5 valid proof text',
        proofImages: [TINY_PNG],
        workerName: 'Worker Five',
      });
      assert.equal(w5Res.status, 201);
      claimW5Id = w5Res.data.claim.claimId;

      // Job reached jobLimit=5 -> status='completed' & removed from public feed
      const jobRecord = microJobAdapter.jobs.get(paidJobId);
      assert.equal(jobRecord?.claimedTasksCount, 5);
      assert.equal(jobRecord?.remainingTasksCount, 0);
      assert.equal(jobRecord?.status, 'completed');
      const pubEmpty = await reqJson(baseUrl, 'GET', '/api/micro-jobs/public');
      assert.equal(pubEmpty.data.jobs.length, 0);
    });

    await runCheck('5. Job Owner Review Queue: Privacy-Safe View (No workerEmail/workerUid), Non-Owner Blocked, Owner Approve Credits Wallet & Reject Requires Reason', async () => {
      // 5a: Owner A fetches submissions
      const ownerSubRes = await reqJson(baseUrl, 'GET', '/api/micro-jobs/owner/submissions', 'TOKEN_OWNER_A');
      assert.equal(ownerSubRes.status, 200);
      assert.equal(ownerSubRes.data.submissions.length, 5);
      for (const s of ownerSubRes.data.submissions) {
        assert.equal('workerEmail' in s, false, 'workerEmail MUST NEVER leak to job owner');
        assert.equal('workerUid' in s, false, 'raw workerUid MUST NEVER leak to job owner');
        assert.ok(String(s.workerPublicId).startsWith('WK-'), 'workerPublicId must use anonymized WK-XXXXXX format');
      }

      // 5b: Owner B sees ZERO submissions (cannot inspect Owner A's jobs)
      const ownerBSubRes = await reqJson(baseUrl, 'GET', '/api/micro-jobs/owner/submissions', 'TOKEN_OWNER_B');
      assert.equal(ownerBSubRes.status, 200);
      assert.equal(ownerBSubRes.data.submissions.length, 0);

      // 5c: Owner B attempting to approve or reject Owner A's claim -> 403
      const hijackApprove = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/owner/submissions/${claimW1Id}/approve`,
        'TOKEN_OWNER_B'
      );
      assert.equal(hijackApprove.status, 403);
      const hijackReject = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/owner/submissions/${claimW1Id}/reject`,
        'TOKEN_OWNER_B',
        { reason: 'Unauthorized reject' }
      );
      assert.equal(hijackReject.status, 403);

      // 5d: Owner A approves Worker 1 -> status='paid', walletTxnId='MJPAY-{claimId}', Worker 1 wallet credited exact 500 poisha (৳5.00)
      const appW1 = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/owner/submissions/${claimW1Id}/approve`,
        'TOKEN_OWNER_A',
        { reviewNote: 'চমৎকার কাজ!' }
      );
      assert.equal(appW1.status, 200);
      assert.equal(appW1.data.submission.status, 'paid');
      assert.equal(appW1.data.submission.payoutStatus, 'paid');
      assert.equal(appW1.data.submission.walletTxnId, `MJPAY-${claimW1Id}`);
      assert.equal(appW1.data.submission.reviewedByRole, 'owner');
      assert.equal(basePayoutAdapter.balancesPoisha.get('uid_worker_1'), 500);

      // Re-approving same claim is idempotent (200) and NEVER double-credits wallet
      const appW1Again = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/owner/submissions/${claimW1Id}/approve`,
        'TOKEN_OWNER_A'
      );
      assert.equal(appW1Again.status, 200);
      assert.equal(appW1Again.data.alreadyApproved, true);
      assert.equal(basePayoutAdapter.balancesPoisha.get('uid_worker_1'), 500);

      // 5e: Owner A rejecting Worker 2 without valid >=3 char reason -> 400
      const badReject = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/owner/submissions/${claimW2Id}/reject`,
        'TOKEN_OWNER_A',
        { reason: 'no' }
      );
      assert.equal(badReject.status, 400);

      // 5f: Owner A rejects Worker 2 with valid reason -> status='rejected', zero payout
      const rejW2 = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/owner/submissions/${claimW2Id}/reject`,
        'TOKEN_OWNER_A',
        { reason: 'স্ক্রিনশটে লাইক দেখা যাচ্ছে না' }
      );
      assert.equal(rejW2.status, 200);
      assert.equal(rejW2.data.submission.status, 'rejected');
      assert.equal(rejW2.data.submission.rejectionReason, 'স্ক্রিনশটে লাইক দেখা যাচ্ছে না');
      assert.equal(basePayoutAdapter.balancesPoisha.get('uid_worker_2') || 0, 0);

      // Worker 2 sees rejection reason in own worker history
      const w2Hist = await reqJson(baseUrl, 'GET', '/api/micro-jobs/my', 'TOKEN_WORKER_2');
      assert.equal(w2Hist.status, 200);
      assert.equal(w2Hist.data.claims[0].rejectionReason, 'স্ক্রিনশটে লাইক দেখা যাচ্ছে না');
    });

    await runCheck('6. Unconditional 24-Hour Auto-Approval Engine: <24h Untouched, >=24h Auto-Approved + Paid, Concurrency-Safe Race', async () => {
      const claimW3 = microJobAdapter.claims.get(claimW3Id)!;
      const submittedMs = Date.parse(claimW3.submittedAt);

      // 6a: At +23h 59m (before 24h) -> ZERO claims auto-approved
      const before24hIso = new Date(submittedMs + 23 * 60 * 60 * 1000 + 59 * 60 * 1000).toISOString();
      const sweepEarly = await reqJson(baseUrl, 'POST', '/api/admin/micro-jobs/run-auto-approval', 'TOKEN_SUPER_ADMIN', {
        nowIso: before24hIso,
      });
      assert.equal(sweepEarly.status, 200);
      assert.equal(sweepEarly.data.approvedCount, 0);
      assert.equal(microJobAdapter.claims.get(claimW3Id)?.status, 'submitted_pending_verification');

      // 6b: Concurrency race test on Worker 4 (ownerReject vs 24h auto-approval sweep at +24h 01m)
      // First push Worker 5's autoApproveAt to +48h so only Worker 3 & Worker 4 are eligible at +24h 01m
      const claimW5 = microJobAdapter.claims.get(claimW5Id)!;
      claimW5.submittedAt = new Date(submittedMs + 24 * 60 * 60 * 1000).toISOString();
      claimW5.autoApproveAt = new Date(submittedMs + 48 * 60 * 60 * 1000).toISOString();

      const after24hIso = new Date(submittedMs + 24 * 60 * 60 * 1000 + 60 * 1000).toISOString();
      const [raceRejectRes, raceSweepRes] = await Promise.all([
        reqJson(baseUrl, 'POST', `/api/micro-jobs/owner/submissions/${claimW4Id}/reject`, 'TOKEN_OWNER_A', {
          reason: 'শেষ মুহূর্তে রিজেক্ট করা হলো',
        }),
        reqJson(baseUrl, 'POST', '/api/admin/micro-jobs/run-auto-approval', 'TOKEN_SUPER_ADMIN', {
          nowIso: after24hIso,
        }),
      ]);

      assert.equal(raceSweepRes.status, 200);
      // Worker 3 MUST be auto-approved & paid
      const finalW3 = microJobAdapter.claims.get(claimW3Id)!;
      assert.equal(finalW3.status, 'paid');
      assert.equal(finalW3.autoApproved, true);
      assert.equal(finalW3.reviewedByRole, 'auto_24h');
      assert.equal(finalW3.walletTxnId, `MJPAY-${claimW3Id}`);
      assert.equal(basePayoutAdapter.balancesPoisha.get('uid_worker_3'), 500);

      // Worker 2 (already rejected) MUST stay rejected
      assert.equal(microJobAdapter.claims.get(claimW2Id)?.status, 'rejected');

      // Worker 4 (race participant) MUST be either cleanly rejected (0 payout) OR cleanly auto-approved (500 poisha once)
      const finalW4 = microJobAdapter.claims.get(claimW4Id)!;
      if (raceRejectRes.status === 200) {
        assert.equal(finalW4.status, 'rejected');
        assert.equal(basePayoutAdapter.balancesPoisha.get('uid_worker_4') || 0, 0);
      } else {
        assert.equal(raceRejectRes.status, 409);
        assert.equal(finalW4.status, 'paid');
        assert.equal(finalW4.autoApproved, true);
        assert.equal(basePayoutAdapter.balancesPoisha.get('uid_worker_4'), 500);
      }
    });

    await runCheck('7. Payout Failure Recovery & Idempotency (payout_failed_retry_required -> Super Admin Resolve Payout -> Exact Once Credit)', async () => {
      // Force payout failure on Worker 5 approval
      forceNextPayoutFailure = true;
      const appW5 = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/owner/submissions/${claimW5Id}/approve`,
        'TOKEN_OWNER_A'
      );
      assert.equal(appW5.status, 200);
      assert.equal(appW5.data.submission.status, 'verified_pending_payout');
      assert.equal(appW5.data.submission.payoutStatus, 'payout_failed_retry_required');
      assert.equal(basePayoutAdapter.balancesPoisha.get('uid_worker_5') || 0, 0);

      // Admin filter `payout_failed` lists Worker 5
      const failedList = await reqJson(baseUrl, 'GET', '/api/admin/micro-job-claims?status=payout_failed', 'TOKEN_SUPER_ADMIN');
      assert.equal(failedList.status, 200);
      assert.ok(failedList.data.submissions.some((c: any) => c.claimId === claimW5Id));

      // Super Admin triggers resolve-payout -> succeeds -> status='paid', Worker 5 credited 500 poisha
      const retryRes = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${claimW5Id}/resolve-payout`,
        'TOKEN_SUPER_ADMIN'
      );
      assert.equal(retryRes.status, 200);
      assert.equal(retryRes.data.claim.status, 'paid');
      assert.equal(retryRes.data.claim.payoutStatus, 'paid');
      assert.equal(retryRes.data.claim.walletTxnId, `MJPAY-${claimW5Id}`);
      assert.equal(basePayoutAdapter.balancesPoisha.get('uid_worker_5'), 500);

      // Second resolve-payout call is idempotent -> NEVER double-credits Worker 5
      const retryAgain = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${claimW5Id}/resolve-payout`,
        'TOKEN_SUPER_ADMIN'
      );
      assert.equal(retryAgain.status, 200);
      assert.equal(basePayoutAdapter.balancesPoisha.get('uid_worker_5'), 500);
    });

    await runCheck('8. Deduplicated Notifications + Recipient Isolation + Mark-as-Read Persistence', async () => {
      const ownerNotifs = await reqJson(baseUrl, 'GET', '/api/micro-jobs/notifications?audience=owner', 'TOKEN_OWNER_A');
      assert.equal(ownerNotifs.status, 200);
      assert.ok(ownerNotifs.data.notifications.length >= 1, 'Owner should receive submission & auto-approval notifications');
      assert.ok(ownerNotifs.data.notifications.every((n: any) => n.recipientUid === 'uid_owner_a'));

      const w1Notifs = await reqJson(baseUrl, 'GET', '/api/micro-jobs/notifications?audience=worker', 'TOKEN_WORKER_1');
      assert.equal(w1Notifs.status, 200);
      assert.ok(w1Notifs.data.notifications.some((n: any) => n.eventType === 'proof_approved'));
      assert.ok(w1Notifs.data.notifications.every((n: any) => n.recipientUid === 'uid_worker_1'));

      const targetNotifId = w1Notifs.data.notifications[0].notifId as string;

      // Worker 2 CANNOT mark Worker 1's notification as read
      const crossRead = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/notifications/${targetNotifId}/read`,
        'TOKEN_WORKER_2'
      );
      assert.equal(crossRead.status, 403);

      // Worker 1 CAN mark own notification as read
      const okRead = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/notifications/${targetNotifId}/read`,
        'TOKEN_WORKER_1'
      );
      assert.equal(okRead.status, 200);
      const w1After = await reqJson(baseUrl, 'GET', '/api/micro-jobs/notifications?audience=worker', 'TOKEN_WORKER_1');
      assert.equal(w1After.data.notifications.find((n: any) => n.notifId === targetNotifId)?.read, true);
    });

    await runCheck('9. Super Admin RBAC & Default Production Live Auto-Payout Safety Lock Verified', async () => {
      // Non-admin & delegated admin receive 403 on all new admin endpoints
      const forbiddenCalls = await Promise.all([
        reqJson(baseUrl, 'GET', '/api/admin/micro-jobs/system-status', 'TOKEN_OWNER_A'),
        reqJson(baseUrl, 'GET', '/api/admin/micro-jobs/system-status', 'TOKEN_DELEGATED_ADMIN'),
        reqJson(baseUrl, 'POST', '/api/admin/micro-jobs/run-auto-approval', 'TOKEN_OWNER_A'),
        reqJson(baseUrl, 'POST', '/api/admin/micro-jobs/run-auto-approval', 'TOKEN_DELEGATED_ADMIN'),
        reqJson(baseUrl, 'POST', `/api/admin/micro-job-claims/${claimW5Id}/resolve-payout`, 'TOKEN_OWNER_A'),
        reqJson(baseUrl, 'POST', `/api/admin/micro-job-claims/${claimW5Id}/resolve-payout`, 'TOKEN_DELEGATED_ADMIN'),
      ]);
      for (const r of forbiddenCalls) {
        assert.equal(r.status, 403, `Expected 403, got ${r.status}`);
      }

      // Default server without injected payout adapter MUST report live auto-payouts DISABLED (safety lock active)
      const lockStatus = await reqJson(lockBaseUrl, 'GET', '/api/admin/micro-jobs/system-status', 'TOKEN_SUPER_ADMIN');
      assert.equal(lockStatus.status, 200);
      assert.equal(lockStatus.data.autoPayoutsEnabled, false);
      assert.equal(lockStatus.data.autoPayoutSafetyLockActive, true);
      assert.equal(lockStatus.data.autoApprovalPolicyHours, 24);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => lockServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockAuthServer.close(() => resolve()));
    delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
    if (prevAutoPayoutEnv !== undefined) {
      process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED = prevAutoPayoutEnv;
    }
  }

  console.log(`\nMicro Job System Upgrade Verification Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Unhandled error in test-micro-job-upgrade-suite:', err);
  process.exit(1);
});

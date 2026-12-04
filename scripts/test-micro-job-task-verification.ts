/**
 * Automated Verification Suite — Phase 2.2: Micro Job Admin Task Proof Review System
 *
 * Strictly RAM-only & zero live Firebase calls:
 * - Uses a local mock Firebase Auth emulator + `createInMemoryMicroJobAdapter`.
 * - Executes against real Express routes mounted in `server.ts`.
 * - Verifies RBAC, self-review block, proof immutability, mandatory rejection reason,
 *   worker visibility of rejection reasons, idempotency, state guards, audit trail,
 *   and ZERO wallet balance mutations or payouts.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from '../server.ts';
import {
  createInMemoryMicroJobAdapter,
  type MicroJobWalletAdapter,
} from '../src/server/microJobStore.ts';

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

// Minimal valid 1x1 PNG data URL for testing proof screenshot upload
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

async function main() {
  const TOKEN_MAP: Record<string, { localId: string; email: string; emailVerified: boolean }> = {
    TOKEN_SUPER_ADMIN: {
      localId: 'uid_super_admin',
      email: 'smhasibur01324@gmail.com',
      emailVerified: true,
    },
    TOKEN_DELEGATED_ADMIN: {
      localId: 'uid_delegated_admin',
      email: 'delegated-admin@alfatiha.test',
      emailVerified: true,
    },
    TOKEN_UNVERIFIED_SUPER_ADMIN: {
      localId: 'uid_super_admin_unverified',
      email: 'smhasibur01324@gmail.com',
      emailVerified: false,
    },
    TOKEN_RESELLER: { localId: 'uid_reseller', email: 'reseller@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_1: { localId: 'uid_worker_1', email: 'worker1@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_2: { localId: 'uid_worker_2', email: 'worker2@alfatiha.test', emailVerified: true },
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

  // Spy wallet adapter to guarantee ZERO wallet calls during proof submission / approval / rejection
  const walletCallsAfterApproval: Array<{ op: string; jobId: string }> = [];
  let trackWalletZeroPhase = false;
  const spyWalletAdapter: MicroJobWalletAdapter = {
    async reserveJobBudgetAtomically({ jobId }) {
      if (trackWalletZeroPhase) walletCallsAfterApproval.push({ op: 'reserve', jobId });
      return { ok: true, txnId: `WTX-RES-${jobId}` };
    },
    async refundJobBudgetAtomically({ jobId }) {
      if (trackWalletZeroPhase) walletCallsAfterApproval.push({ op: 'refund', jobId });
      return { ok: true, txnId: `WTX-REF-${jobId}` };
    },
  };

  const adapter = createInMemoryMicroJobAdapter(spyWalletAdapter);

  const serverInfo = await startServer({
    port: 0,
    skipVite: true,
    microJobAdapter: adapter,
    lookupAdminsDoc: async (uid: string) =>
      uid === 'uid_delegated_admin'
        ? { uid: 'uid_delegated_admin', email: 'delegated-admin@alfatiha.test' }
        : null,
  });

  const server = serverInfo.server as http.Server;
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  let approvedJobId = '';
  let worker1ClaimId = '';
  let worker2ClaimId = '';
  let adminSelfClaimId = '';

  try {
    // Setup: Reseller submits a job (limit 5, ৳1.00/task) & Admin 1 approves it
    const submitJob = await reqJson(baseUrl, 'POST', '/api/micro-jobs/submit', 'TOKEN_RESELLER', {
      title: 'ইউটিউব ভিডিও লাইক ও কমেন্ট ভেরিফিকেশন কাজ',
      jobLink: 'https://example.com/task-video',
      totalBudgetBdt: 100,
      rewardPerTaskBdt: 1.0,
      jobLimit: 5,
      imageUrl: TINY_PNG_DATA_URL,
      descriptionHtml: '<p>ভিডিও দেখে লাইক ও কমেন্ট করুন এবং স্ক্রিনশট দিন।</p>',
      proofInstructions: 'কমেন্টের ইউজারনেম ও স্ক্রিনশট জমা দিন।',
      termsAccepted: true,
      idempotencyKey: 'mj_phase22_setup_job_001',
      resellerName: 'Reseller Poster',
    });
    assert.equal(submitJob.status, 201);
    approvedJobId = submitJob.data.job.jobId;

    const approveJob = await reqJson(
      baseUrl,
      'POST',
      `/api/admin/micro-jobs/${encodeURIComponent(approvedJobId)}/approve`,
      'TOKEN_SUPER_ADMIN'
    );
    assert.equal(approveJob.status, 200);

    // Enable strict zero-wallet-mutation assertion for all task claim/proof/review flows below
    trackWalletZeroPhase = true;

    await runCheck('1. Worker 1 claims job & submits proof (text + url + screenshot) -> appears in Admin Pending Verification queue', async () => {
      const claimRes = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/${encodeURIComponent(approvedJobId)}/claim`,
        'TOKEN_WORKER_1',
        { workerName: 'Worker One' }
      );
      assert.equal(claimRes.status, 201);
      worker1ClaimId = claimRes.data.claim.claimId;
      assert.equal(claimRes.data.claim.status, 'claimed');
      assert.equal(claimRes.data.claim.payoutEligible, false);

      // Before proof submission, unsubmitted 'claimed' record must NOT clutter Admin Task Verification queue
      const preQueue = await reqJson(baseUrl, 'GET', '/api/admin/micro-job-claims?status=pending', 'TOKEN_SUPER_ADMIN');
      assert.equal(preQueue.status, 200);
      assert.equal(preQueue.data.submissions.length, 0);

      // Submit proof with text, URL, and screenshot data URL
      const proofRes = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/${encodeURIComponent(approvedJobId)}/submit-proof`,
        'TOKEN_WORKER_1',
        {
          proofText: 'Username: @worker_one_bd — Liked and commented "Great video!"',
          proofUrl: 'https://example.com/proof-link-1',
          proofImageUrl: TINY_PNG_DATA_URL,
        }
      );
      assert.equal(proofRes.status, 200);
      assert.equal(proofRes.data.ok, true);
      assert.equal(proofRes.data.claim.status, 'submitted_pending_verification');
      assert.equal(proofRes.data.claim.proofImageUrl, TINY_PNG_DATA_URL);
      assert.equal(proofRes.data.claim.payoutEligible, false);
      assert.equal(proofRes.data.claim.auditHistory.length, 2); // claimed + proof_submitted

      // Appears in Admin Pending Verification queue with full enriched details
      const pendingQueue = await reqJson(
        baseUrl,
        'GET',
        '/api/admin/micro-job-claims?status=pending&refresh=1',
        'TOKEN_SUPER_ADMIN'
      );
      assert.equal(pendingQueue.status, 200);
      assert.equal(pendingQueue.data.submissions.length, 1);
      const item = pendingQueue.data.submissions[0];
      assert.equal(item.claimId, worker1ClaimId);
      assert.equal(item.jobId, approvedJobId);
      assert.equal(item.workerUid, 'uid_worker_1');
      assert.equal(item.workerName, 'Worker One');
      assert.equal(item.jobLink, 'https://example.com/task-video');
      assert.equal(item.proofImageUrl, TINY_PNG_DATA_URL);
      assert.equal(item.rewardPerTaskPoisha, 100);
      assert.equal(pendingQueue.data.summary.pendingCount, 1);
    });

    await runCheck('2. Worker CANNOT edit an already-submitted proof (409 PROOF_ALREADY_SUBMITTED)', async () => {
      const editAttempt = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/${encodeURIComponent(approvedJobId)}/submit-proof`,
        'TOKEN_WORKER_1',
        {
          proofText: 'Tampered proof text trying to overwrite submission',
          proofUrl: 'https://example.com/tampered',
        }
      );
      assert.equal(editAttempt.status, 409);
      assert.equal(editAttempt.data.ok, false);
      assert.equal(editAttempt.data.errorCode, 'PROOF_ALREADY_SUBMITTED');

      // Verify original proof text remained untouched
      const myRes = await reqJson(baseUrl, 'GET', '/api/micro-jobs/my?refresh=1', 'TOKEN_WORKER_1');
      assert.equal(myRes.status, 200);
      const claim = myRes.data.claims.find((c: any) => c.claimId === worker1ClaimId);
      assert.ok(claim.proofText.includes('@worker_one_bd'));
    });

    await runCheck('3. Unauthenticated (401), Non-Admin, Delegated /admins/{uid}, and Unverified Super Admin (403) CANNOT list, approve, or reject task proofs', async () => {
      const noAuthList = await reqJson(baseUrl, 'GET', '/api/admin/micro-job-claims');
      assert.equal(noAuthList.status, 401);

      const workerList = await reqJson(baseUrl, 'GET', '/api/admin/micro-job-claims', 'TOKEN_WORKER_1');
      assert.equal(workerList.status, 403);

      const resellerList = await reqJson(baseUrl, 'GET', '/api/admin/micro-job-claims', 'TOKEN_RESELLER');
      assert.equal(resellerList.status, 403);

      const delegatedList = await reqJson(baseUrl, 'GET', '/api/admin/micro-job-claims', 'TOKEN_DELEGATED_ADMIN');
      assert.equal(delegatedList.status, 403);
      assert.equal(delegatedList.data.errorCode, 'FORBIDDEN_SUPER_ADMIN_ONLY');

      const delegatedApprove = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker1ClaimId)}/approve`,
        'TOKEN_DELEGATED_ADMIN'
      );
      assert.equal(delegatedApprove.status, 403);
      assert.equal(delegatedApprove.data.errorCode, 'FORBIDDEN_SUPER_ADMIN_ONLY');

      const unverifiedApprove = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker1ClaimId)}/approve`,
        'TOKEN_UNVERIFIED_SUPER_ADMIN'
      );
      assert.equal(unverifiedApprove.status, 403);

      const workerApprove = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker1ClaimId)}/approve`,
        'TOKEN_WORKER_1'
      );
      assert.equal(workerApprove.status, 403);

      const resellerReject = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker1ClaimId)}/reject`,
        'TOKEN_RESELLER',
        { rejectionReason: 'Unauthorized attempt' }
      );
      assert.equal(resellerReject.status, 403);
    });

    await runCheck('4. Verified Super Admin CANNOT approve or reject their own submitted task proof (403 SELF_REVIEW_FORBIDDEN)', async () => {
      // Verified Super Admin participates as a worker on Reseller's job
      const selfClaim = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/${encodeURIComponent(approvedJobId)}/claim`,
        'TOKEN_SUPER_ADMIN',
        { workerName: 'Super Admin As Worker' }
      );
      assert.equal(selfClaim.status, 201);
      adminSelfClaimId = selfClaim.data.claim.claimId;

      const selfProof = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/${encodeURIComponent(approvedJobId)}/submit-proof`,
        'TOKEN_SUPER_ADMIN',
        { proofText: 'Self submitted proof by Super Admin' }
      );
      assert.equal(selfProof.status, 200);

      // Super Admin tries to approve own submission -> 403 SELF_REVIEW_FORBIDDEN
      const selfApprove = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(adminSelfClaimId)}/approve`,
        'TOKEN_SUPER_ADMIN'
      );
      assert.equal(selfApprove.status, 403);
      assert.equal(selfApprove.data.errorCode, 'SELF_REVIEW_FORBIDDEN');

      // Super Admin tries to reject own submission -> 403 SELF_REVIEW_FORBIDDEN
      const selfReject = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(adminSelfClaimId)}/reject`,
        'TOKEN_SUPER_ADMIN',
        { rejectionReason: 'Trying to self reject' }
      );
      assert.equal(selfReject.status, 403);
      assert.equal(selfReject.data.errorCode, 'SELF_REVIEW_FORBIDDEN');
    });

    await runCheck('5. Reject WITHOUT reason or < 3 chars is blocked (400 REJECTION_REASON_REQUIRED)', async () => {
      const noReason = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker1ClaimId)}/reject`,
        'TOKEN_SUPER_ADMIN',
        { rejectionReason: '' }
      );
      assert.equal(noReason.status, 400);
      assert.equal(noReason.data.errorCode, 'REJECTION_REASON_REQUIRED');

      const shortReason = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker1ClaimId)}/reject`,
        'TOKEN_SUPER_ADMIN',
        { rejectionReason: 'no' }
      );
      assert.equal(shortReason.status, 400);
      assert.equal(shortReason.data.errorCode, 'REJECTION_REASON_REQUIRED');
    });

    await runCheck('6. Verified Super Admin Approve transitions claim to verified_pending_payout, increments completedTasksCount once (incl. microJobsPublic), and is strictly idempotent', async () => {
      const approve1 = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker1ClaimId)}/approve`,
        'TOKEN_SUPER_ADMIN',
        { reviewNote: 'Screenshot and username verified.' }
      );
      assert.equal(approve1.status, 200);
      assert.equal(approve1.data.ok, true);
      assert.equal(approve1.data.alreadyApproved, false);
      assert.equal(approve1.data.claim.status, 'verified_pending_payout');
      assert.equal(approve1.data.claim.payoutEligible, true);
      assert.equal(approve1.data.claim.payoutStatus, 'awaiting_future_payout_system');
      assert.equal(approve1.data.claim.reviewedByUid, 'uid_super_admin');
      assert.equal(approve1.data.claim.auditHistory.length, 3); // claimed + proof_submitted + approved

      // Job completedTasksCount must be incremented by exactly 1 in BOTH private & public projection
      const jobCheck1 = await adapter.getJobById(approvedJobId);
      assert.equal(jobCheck1.job?.completedTasksCount, 1);
      assert.equal(adapter.publicJobs.get(approvedJobId)?.completedTasksCount, 1);

      // Duplicate Approve -> idempotent (200, alreadyApproved: true, NO second increment, NO duplicate audit)
      const approve2 = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker1ClaimId)}/approve`,
        'TOKEN_SUPER_ADMIN'
      );
      assert.equal(approve2.status, 200);
      assert.equal(approve2.data.ok, true);
      assert.equal(approve2.data.alreadyApproved, true);
      assert.equal(approve2.data.claim.auditHistory.length, 3);

      const jobCheck2 = await adapter.getJobById(approvedJobId);
      assert.equal(jobCheck2.job?.completedTasksCount, 1);

      // Attempting to Reject an already-Approved claim -> 409 CLAIM_ALREADY_APPROVED
      const rejectAfterApprove = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker1ClaimId)}/reject`,
        'TOKEN_SUPER_ADMIN',
        { rejectionReason: 'Cannot reject already approved proof' }
      );
      assert.equal(rejectAfterApprove.status, 409);
      assert.equal(rejectAfterApprove.data.errorCode, 'CLAIM_ALREADY_APPROVED');

      // Filter check: Approved filter shows Worker 1
      const approvedList = await reqJson(
        baseUrl,
        'GET',
        '/api/admin/micro-job-claims?status=approved&refresh=1',
        'TOKEN_SUPER_ADMIN'
      );
      assert.equal(approvedList.status, 200);
      assert.equal(approvedList.data.submissions.length, 1);
      assert.equal(approvedList.data.submissions[0].claimId, worker1ClaimId);
    });

    await runCheck('7. Admin Reject with mandatory reason marks claim ineligible for payout, is visible to worker, is idempotent, and blocks re-approval', async () => {
      // Worker 2 claims & submits incomplete proof
      const claim2 = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/${encodeURIComponent(approvedJobId)}/claim`,
        'TOKEN_WORKER_2',
        { workerName: 'Worker Two' }
      );
      assert.equal(claim2.status, 201);
      worker2ClaimId = claim2.data.claim.claimId;

      const proof2 = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/${encodeURIComponent(approvedJobId)}/submit-proof`,
        'TOKEN_WORKER_2',
        { proofText: 'Done please pay' }
      );
      assert.equal(proof2.status, 200);

      // Verified Super Admin rejects with explicit reason
      const reason = 'প্রদত্ত প্রমাণে ইউজারনেম ও কমেন্টের স্ক্রিনশট নেই।';
      const reject1 = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker2ClaimId)}/reject`,
        'TOKEN_SUPER_ADMIN',
        { rejectionReason: reason }
      );
      assert.equal(reject1.status, 200);
      assert.equal(reject1.data.ok, true);
      assert.equal(reject1.data.alreadyRejected, false);
      assert.equal(reject1.data.claim.status, 'rejected');
      assert.equal(reject1.data.claim.payoutEligible, false);
      assert.equal(reject1.data.claim.payoutStatus, 'ineligible_rejected');
      assert.equal(reject1.data.claim.rejectionReason, reason);
      assert.equal(reject1.data.claim.auditHistory.length, 3);

      // Duplicate Reject -> idempotent (alreadyRejected: true, no duplicate audit)
      const reject2 = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker2ClaimId)}/reject`,
        'TOKEN_SUPER_ADMIN',
        { rejectionReason: 'Another reason ignored on duplicate' }
      );
      assert.equal(reject2.status, 200);
      assert.equal(reject2.data.alreadyRejected, true);
      assert.equal(reject2.data.claim.rejectionReason, reason);
      assert.equal(reject2.data.claim.auditHistory.length, 3);

      // Rejected task MUST NOT be approvable or receive payout (409 CLAIM_ALREADY_REJECTED)
      const approveRejected = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/micro-job-claims/${encodeURIComponent(worker2ClaimId)}/approve`,
        'TOKEN_SUPER_ADMIN'
      );
      assert.equal(approveRejected.status, 409);
      assert.equal(approveRejected.data.errorCode, 'CLAIM_ALREADY_REJECTED');

      // Worker 2 sees the exact rejection reason in their dashboard API (/api/micro-jobs/my)
      const worker2Dash = await reqJson(baseUrl, 'GET', '/api/micro-jobs/my?refresh=1', 'TOKEN_WORKER_2');
      assert.equal(worker2Dash.status, 200);
      const myClaim = worker2Dash.data.claims.find((c: any) => c.claimId === worker2ClaimId);
      assert.ok(myClaim);
      assert.equal(myClaim.status, 'rejected');
      assert.equal(myClaim.rejectionReason, reason);
      assert.equal(myClaim.payoutEligible, false);

      // Worker 2 CANNOT edit proof after rejection either
      const editAfterReject = await reqJson(
        baseUrl,
        'POST',
        `/api/micro-jobs/${encodeURIComponent(approvedJobId)}/submit-proof`,
        'TOKEN_WORKER_2',
        { proofText: 'Trying to overwrite rejected proof' }
      );
      assert.equal(editAfterReject.status, 409);
      assert.equal(editAfterReject.data.errorCode, 'PROOF_ALREADY_SUBMITTED');

      // Filter check: Rejected & All Submissions counts match exactly
      const allRes = await reqJson(
        baseUrl,
        'GET',
        '/api/admin/micro-job-claims?status=all&refresh=1',
        'TOKEN_SUPER_ADMIN'
      );
      assert.equal(allRes.status, 200);
      assert.equal(allRes.data.summary.totalSubmittedCount, 3); // worker1 (approved), worker2 (rejected), superAdmin (pending)
      assert.equal(allRes.data.summary.approvedCount, 1);
      assert.equal(allRes.data.summary.rejectedCount, 1);
      assert.equal(allRes.data.summary.pendingCount, 1);
    });

    await runCheck('8. ZERO wallet balance mutations, credits, deductions, or payouts occurred during task proof review', () => {
      assert.equal(
        walletCallsAfterApproval.length,
        0,
        `Expected 0 wallet calls during task verification, got ${walletCallsAfterApproval.length}`
      );
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockAuthServer.close(() => resolve()));
  }

  console.log(`\nPhase 2.2 Micro Job Task Verification Suite: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});

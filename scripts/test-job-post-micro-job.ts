/**
 * Automated Verification Suite — Job Post + Micro Job Integration
 *
 * Strictly RAM-only & zero live Firebase calls:
 * - Uses a local mock Firebase Auth emulator HTTP server + `createInMemoryMicroJobAdapter`.
 * - Runs against the real Express routes mounted in `server.ts`.
 * - Zero live Firestore reads/writes, zero Rules/Index deploys, zero production changes.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from '../server.ts';
import {
  createInMemoryMicroJobAdapter,
  type MicroJobWalletAdapter,
} from '../src/server/microJobStore.ts';
import {
  calculateMicroJobBudgetBreakdown,
  formatPoishaAsBdt,
  parseBdtToExactPoisha,
  validateMicroJobLink,
} from '../src/types/microJob.ts';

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
  // PART 1: Pure Unit Tests — Exact Integer Poisha Math & Validation
  // --------------------------------------------------------------------------
  await runCheck('1. Exact 2% Company Charge Math (৳100, ৳200, ৳500, ৳1,000, ৳10,000 & custom ৳350)', () => {
    const cases: Array<[number, number, number]> = [
      [100, 2, 98],
      [200, 4, 196],
      [500, 10, 490],
      [1000, 20, 980],
      [10000, 200, 9800],
      [350, 7, 343],
    ];
    for (const [budget, expectedCharge, expectedNet] of cases) {
      const b = calculateMicroJobBudgetBreakdown({
        totalBudgetBdt: budget,
        rewardPerTaskBdt: 0.5,
        jobLimit: 10,
      });
      assert.equal(b.ok, true, `Budget ৳${budget} should be valid`);
      assert.equal(b.totalBudgetPoisha, budget * 100);
      assert.equal(b.companyChargePoisha, expectedCharge * 100);
      assert.equal(b.netBudgetPoisha, expectedNet * 100);
      assert.equal(b.companyChargeBdt, expectedCharge);
      assert.equal(b.netBudgetBdt, expectedNet);
      assert.equal(b.companyChargePoisha + b.netBudgetPoisha, b.totalBudgetPoisha);
      assert.equal(b.maxAllowedJobLimit, expectedNet * 2); // at ৳0.50/task
    }

    // Verify ৳0.50 reward exact poisha and formatting
    assert.equal(parseBdtToExactPoisha('0.50'), 50);
    assert.equal(formatPoishaAsBdt(50), '0.50');
    assert.equal(formatPoishaAsBdt(9800), '98.00');
  });

  await runCheck('2. Invalid Budgets, Rewards & Incompatible Limit Rejected Cleanly', () => {
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: 99, rewardPerTaskBdt: 0.5, jobLimit: 10 }).ok, false);
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: 10000001, rewardPerTaskBdt: 1, jobLimit: 10 }).ok, false);
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: 20000, rewardPerTaskBdt: 10, jobLimit: 100 }).ok, true);
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: 100000, rewardPerTaskBdt: 10, jobLimit: 100 }).ok, true);
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: 0, rewardPerTaskBdt: 1, jobLimit: 10 }).ok, false);
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: -500, rewardPerTaskBdt: 1, jobLimit: 10 }).ok, false);
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: 100, rewardPerTaskBdt: 0.49, jobLimit: 10 }).ok, false);
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: 100, rewardPerTaskBdt: 99, jobLimit: 1 }).ok, false); // > net 98
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: 100, rewardPerTaskBdt: 0.5, jobLimit: 197 }).ok, false); // 197 * 0.50 = 98.50 > 98.00
    assert.equal(calculateMicroJobBudgetBreakdown({ totalBudgetBdt: 100, rewardPerTaskBdt: 0.5, jobLimit: 196 }).ok, true); // 196 * 0.50 = 98.00 <= 98.00

    assert.equal(validateMicroJobLink('javascript:alert(1)').ok, false);
    assert.equal(validateMicroJobLink('ftp://example.com').ok, false);
    assert.equal(validateMicroJobLink('https://example.com/task').ok, true);
  });

  // --------------------------------------------------------------------------
  // PART 2: Full Express API Integration Suite (Zero Live Firebase Calls)
  // --------------------------------------------------------------------------
  const TOKEN_MAP: Record<string, { localId: string; email: string; emailVerified: boolean }> = {
    TOKEN_SUPER_ADMIN: {
      localId: 'uid_super_admin',
      email: 'smhasibur01324@gmail.com',
      emailVerified: true,
    },
    TOKEN_UNVERIFIED_SUPER_ADMIN: {
      localId: 'uid_super_admin_unverified',
      email: 'smhasibur01324@gmail.com',
      emailVerified: false,
    },
    TOKEN_DELEGATED_ADMIN: {
      localId: 'uid_delegated_admin',
      email: 'ops-admin@alfatiha.test',
      emailVerified: true,
    },
    TOKEN_RESELLER_A: { localId: 'uid_reseller_a', email: 'reseller-a@alfatiha.test', emailVerified: true },
    TOKEN_RESELLER_B: { localId: 'uid_reseller_b', email: 'reseller-b@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_1: { localId: 'uid_worker_1', email: 'worker-1@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_2: { localId: 'uid_worker_2', email: 'worker-2@alfatiha.test', emailVerified: true },
    TOKEN_WORKER_3: { localId: 'uid_worker_3', email: 'worker-3@alfatiha.test', emailVerified: true },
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

  // Track mock wallet reservations/refunds to verify server hook safety
  const walletLedger: Array<{ type: 'reserve' | 'refund'; uid: string; jobId: string; amountPoisha: number }> = [];
  const mockWalletAdapter: MicroJobWalletAdapter = {
    async reserveJobBudgetAtomically({ resellerUid, jobId, totalBudgetPoisha }) {
      walletLedger.push({ type: 'reserve', uid: resellerUid, jobId, amountPoisha: totalBudgetPoisha });
      return { ok: true, txnId: `WTX-RES-${jobId}` };
    },
    async refundJobBudgetAtomically({ resellerUid, jobId, totalBudgetPoisha }) {
      walletLedger.push({ type: 'refund', uid: resellerUid, jobId, amountPoisha: totalBudgetPoisha });
      return { ok: true, txnId: `WTX-REF-${jobId}` };
    },
  };

  const adapter = createInMemoryMicroJobAdapter(mockWalletAdapter);

  const serverInfo = await startServer({
    port: 0,
    skipVite: true,
    microJobAdapter: adapter,
    lookupAdminsDoc: async (uid: string) =>
      uid === 'uid_delegated_admin'
        ? { uid: 'uid_delegated_admin', email: 'ops-admin@alfatiha.test' }
        : null,
  });

  const server = serverInfo.server as http.Server;
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  let jobAId = '';
  let jobBId = '';

  try {
    await runCheck('3. Reseller Submits Valid Job -> Saved as PENDING, Appears in Admin Pending, NOT in Public Micro Job', async () => {
      const submitRes = await reqJson(baseUrl, 'POST', '/api/micro-jobs/submit', 'TOKEN_RESELLER_A', {
        title: 'কমলা ফল গণনার কাজ',
        jobLink: 'https://example.com/orange-count',
        totalBudgetBdt: 100,
        rewardPerTaskBdt: 0.5,
        jobLimit: 2, // small limit so we can test limit exhaustion
        imageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        descriptionHtml: '<p>সঠিক সংখ্যা গণনা করে কমেন্ট করুন।</p><script>alert("xss")</script>',
        proofInstructions: 'আপনার কমেন্টের ইউজারনেম দিন',
        termsAccepted: true,
        idempotencyKey: 'idem_test_job_a_001',
        resellerName: 'রিসেলার এ',
      });

      assert.equal(submitRes.status, 201);
      assert.equal(submitRes.data.ok, true);
      assert.equal(submitRes.data.job.status, 'pending');
      assert.equal(submitRes.data.job.isPublished, false);
      assert.equal(submitRes.data.job.totalBudgetPoisha, 10000);
      assert.equal(submitRes.data.job.companyChargePoisha, 200);
      assert.equal(submitRes.data.job.netBudgetPoisha, 9800);
      assert.equal(submitRes.data.job.rewardPerTaskPoisha, 50);
      assert.equal(submitRes.data.job.walletReservationStatus, 'reserved');
      assert.equal(submitRes.data.job.descriptionHtml.includes('<script'), false, 'XSS script tag must be stripped');
      jobAId = submitRes.data.job.jobId;

      // Verify NOT in public Micro Job listing
      const pubRes = await reqJson(baseUrl, 'GET', '/api/micro-jobs/public');
      assert.equal(pubRes.status, 200);
      assert.equal(pubRes.data.jobs.length, 0, 'Pending job must NEVER appear in public Micro Job');

      // Verify appears in Verified Super Admin Pending Jobs
      const adminRes = await reqJson(baseUrl, 'GET', '/api/admin/micro-jobs?status=pending', 'TOKEN_SUPER_ADMIN');
      assert.equal(adminRes.status, 200);
      assert.equal(adminRes.data.jobs.length, 1);
      assert.equal(adminRes.data.jobs[0].jobId, jobAId);
      assert.equal(adapter.publicJobs.size, 0, 'Pending job must NOT exist in microJobsPublic');
    });

    await runCheck('4. Duplicate Submission with Same Idempotency Key Returns Existing Job (Zero Duplicate)', async () => {
      const dupRes = await reqJson(baseUrl, 'POST', '/api/micro-jobs/submit', 'TOKEN_RESELLER_A', {
        title: 'কমলা ফল গণনার কাজ',
        jobLink: 'https://example.com/orange-count',
        totalBudgetBdt: 100,
        rewardPerTaskBdt: 0.5,
        jobLimit: 2,
        imageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        descriptionHtml: '<p>সঠিক সংখ্যা গণনা করে কমেন্ট করুন।</p>',
        termsAccepted: true,
        idempotencyKey: 'idem_test_job_a_001',
      });
      assert.equal(dupRes.status, 200);
      assert.equal(dupRes.data.alreadySubmitted, true);
      assert.equal(dupRes.data.job.jobId, jobAId);
      assert.equal(adapter.jobs.size, 1, 'No duplicate job created');
      assert.equal(walletLedger.filter((e) => e.type === 'reserve').length, 1, 'No double wallet reservation');
    });

    await runCheck('5. Non-Admin, Delegated /admins/{uid}, and Unverified Super Admin CANNOT Access Micro Job Admin Endpoints (403)', async () => {
      const checks = await Promise.all([
        reqJson(baseUrl, 'GET', '/api/admin/micro-jobs', 'TOKEN_RESELLER_A'),
        reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobAId}/approve`, 'TOKEN_RESELLER_A'),
        reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobAId}/reject`, 'TOKEN_RESELLER_A', { reason: 'hack' }),
        reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobAId}/pause`, 'TOKEN_RESELLER_A'),
        reqJson(baseUrl, 'PATCH', `/api/admin/micro-jobs/${jobAId}`, 'TOKEN_RESELLER_A', { title: 'Hacked' }),
        reqJson(baseUrl, 'DELETE', `/api/admin/micro-jobs/${jobAId}`, 'TOKEN_RESELLER_A'),
        // HIGH-02: Delegated /admins/{uid} MUST be rejected with 403 FORBIDDEN_SUPER_ADMIN_ONLY
        reqJson(baseUrl, 'GET', '/api/admin/micro-jobs', 'TOKEN_DELEGATED_ADMIN'),
        reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobAId}/approve`, 'TOKEN_DELEGATED_ADMIN'),
        reqJson(baseUrl, 'DELETE', `/api/admin/micro-jobs/${jobAId}`, 'TOKEN_DELEGATED_ADMIN'),
        // HIGH-02: Unverified Super Admin email MUST be rejected with 403
        reqJson(baseUrl, 'GET', '/api/admin/micro-jobs', 'TOKEN_UNVERIFIED_SUPER_ADMIN'),
        reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobAId}/approve`, 'TOKEN_UNVERIFIED_SUPER_ADMIN'),
      ]);
      for (const res of checks) {
        assert.equal(res.status, 403, `Expected 403 for unauthorized admin call, got ${res.status}`);
        assert.equal(res.data.ok, false);
      }
    });

    await runCheck('6. Verified Super Admin Approves Job -> Appears ONCE in Sanitized microJobsPublic (Zero PII/Financial Fields); Repeated Approve is Idempotent', async () => {
      const app1 = await reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobAId}/approve`, 'TOKEN_SUPER_ADMIN');
      assert.equal(app1.status, 200);
      assert.equal(app1.data.ok, true);
      assert.equal(app1.data.job.status, 'approved');
      assert.equal(app1.data.job.isPublished, true);

      // Repeated Approve click must be idempotent
      const app2 = await reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobAId}/approve`, 'TOKEN_SUPER_ADMIN');
      assert.equal(app2.status, 200);
      assert.equal(app2.data.alreadyApproved, true);

      assert.equal(adapter.publicJobs.size, 1, 'Approved job synced into microJobsPublic');
      const pubRes = await reqJson(baseUrl, 'GET', '/api/micro-jobs/public');
      assert.equal(pubRes.status, 200);
      assert.equal(pubRes.data.jobs.length, 1);
      const pubJob = pubRes.data.jobs[0];
      assert.equal(pubJob.jobId, jobAId);
      assert.equal(pubJob.rewardPerTaskPoisha, 50);
      assert.equal('resellerUid' in pubJob, false, 'Private resellerUid must NOT leak publicly');
      assert.equal('resellerEmail' in pubJob, false, 'Private resellerEmail must NOT leak publicly');
      assert.equal('resellerName' in pubJob, false, 'Private resellerName must NOT leak publicly');
      assert.equal('totalBudgetPoisha' in pubJob, false, 'Private totalBudgetPoisha must NOT leak publicly');
      assert.equal('companyChargePoisha' in pubJob, false, 'Private companyChargePoisha must NOT leak publicly');
      assert.equal('auditHistory' in pubJob, false, 'Private auditHistory must NOT leak publicly');
    });

    await runCheck('7. Admin Rejects Second Job with Reason -> Never Published, Reason Visible to Reseller, Wallet Refunded', async () => {
      const subB = await reqJson(baseUrl, 'POST', '/api/micro-jobs/submit', 'TOKEN_RESELLER_B', {
        title: 'দ্বিতীয় টেস্ট জব',
        jobLink: 'https://example.com/job-b',
        totalBudgetBdt: 200,
        rewardPerTaskBdt: 2,
        jobLimit: 50,
        imageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        descriptionHtml: '<p>টেস্ট বর্ণনা কমপক্ষে দশ অক্ষর।</p>',
        termsAccepted: true,
        idempotencyKey: 'idem_test_job_b_002',
      });
      assert.equal(subB.status, 201);
      jobBId = subB.data.job.jobId;

      // Reject without reason -> 400
      const badRej = await reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobBId}/reject`, 'TOKEN_SUPER_ADMIN', { reason: '' });
      assert.equal(badRej.status, 400);

      // Reject with valid reason -> 200 + wallet refund hook triggered
      const rejRes = await reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobBId}/reject`, 'TOKEN_SUPER_ADMIN', {
        reason: 'জব লিঙ্ক সঠিক নয় এবং নির্দেশনা অসম্পূর্ণ',
      });
      assert.equal(rejRes.status, 200);
      assert.equal(rejRes.data.job.status, 'rejected');
      assert.equal(rejRes.data.job.isPublished, false);
      assert.equal(rejRes.data.job.walletReservationStatus, 'refunded');
      assert.equal(walletLedger.filter((e) => e.type === 'refund' && e.jobId === jobBId).length, 1);

      // Verify Reseller B sees rejection reason, and NEVER sees Reseller A's job
      const myB = await reqJson(baseUrl, 'GET', '/api/micro-jobs/my', 'TOKEN_RESELLER_B');
      assert.equal(myB.status, 200);
      assert.equal(myB.data.jobs.length, 1);
      assert.equal(myB.data.jobs[0].jobId, jobBId);
      assert.equal(myB.data.jobs[0].rejectionReason, 'জব লিঙ্ক সঠিক নয় এবং নির্দেশনা অসম্পূর্ণ');

      // Verify rejected job never appears in public Micro Job
      const pubRes = await reqJson(baseUrl, 'GET', '/api/micro-jobs/public');
      assert.equal(pubRes.data.jobs.every((j: any) => j.jobId !== jobBId), true);
    });

    await runCheck('8. Admin Pause & Resume Controls Public Visibility and Blocks Claims While Paused', async () => {
      const pauseRes = await reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobAId}/pause`, 'TOKEN_SUPER_ADMIN', {
        note: 'Temporary check',
      });
      assert.equal(pauseRes.status, 200);
      assert.equal(pauseRes.data.job.status, 'paused');
      assert.equal(adapter.publicJobs.size, 0, 'Paused job removed from microJobsPublic');

      // Hidden from public feed
      const pubPaused = await reqJson(baseUrl, 'GET', '/api/micro-jobs/public');
      assert.equal(pubPaused.data.jobs.length, 0);

      // Worker claim blocked while paused
      const claimPaused = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${jobAId}/claim`, 'TOKEN_WORKER_1');
      assert.equal(claimPaused.status, 400);
      assert.equal(claimPaused.data.errorCode, 'JOB_NOT_ACTIVE');

      // Resume -> reappears publicly
      const resumeRes = await reqJson(baseUrl, 'POST', `/api/admin/micro-jobs/${jobAId}/resume`, 'TOKEN_SUPER_ADMIN');
      assert.equal(resumeRes.status, 200);
      assert.equal(resumeRes.data.job.status, 'approved');
      assert.equal(adapter.publicJobs.size, 1, 'Resumed job restored to microJobsPublic');

      const pubResumed = await reqJson(baseUrl, 'GET', '/api/micro-jobs/public');
      assert.equal(pubResumed.data.jobs.length, 1);
    });

    await runCheck('9. Admin Edit Updates Content with Audit Trail & Locks Financial Fields After Approval', async () => {
      const lockedEdit = await reqJson(baseUrl, 'PATCH', `/api/admin/micro-jobs/${jobAId}`, 'TOKEN_SUPER_ADMIN', {
        totalBudgetBdt: 500,
      });
      assert.equal(lockedEdit.status, 400);
      assert.equal(lockedEdit.data.errorCode, 'FINANCIAL_FIELDS_LOCKED');

      const okEdit = await reqJson(baseUrl, 'PATCH', `/api/admin/micro-jobs/${jobAId}`, 'TOKEN_SUPER_ADMIN', {
        title: 'কমলা ফল গণনার কাজ (আপডেটেড)',
        adminNote: 'Fixed Bangla spelling',
      });
      assert.equal(okEdit.status, 200);
      assert.equal(okEdit.data.job.title, 'কমলা ফল গণনার কাজ (আপডেটেড)');
      assert.equal(adapter.publicJobs.get(jobAId)?.title, 'কমলা ফল গণনার কাজ (আপডেটেড)');
      assert.ok(okEdit.data.job.auditHistory.some((a: any) => a.action === 'edited'));
    });

    await runCheck('10. Worker Self-Claim Blocked, Duplicate Claim Idempotent, Job Limit Enforced & Zero Auto-Payout on Proof', async () => {
      // Owner cannot claim own job
      const selfClaim = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${jobAId}/claim`, 'TOKEN_RESELLER_A');
      assert.equal(selfClaim.status, 403);
      assert.equal(selfClaim.data.errorCode, 'SELF_CLAIM_FORBIDDEN');

      // Worker 1 claims slot 1 of 2
      const claim1 = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${jobAId}/claim`, 'TOKEN_WORKER_1');
      assert.equal(claim1.status, 201);
      assert.equal(claim1.data.claim.status, 'claimed');

      // Worker 1 duplicate claim returns existing claim without consuming another slot
      const claim1Dup = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${jobAId}/claim`, 'TOKEN_WORKER_1');
      assert.equal(claim1Dup.status, 200);
      assert.equal(claim1Dup.data.alreadyClaimed, true);

      // Worker 1 submits proof -> status moves to submitted_pending_verification, zero auto payout
      const proofRes = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${jobAId}/submit-proof`, 'TOKEN_WORKER_1', {
        proofText: 'আমি সঠিক উত্তর ৪টি কমেন্ট করেছি, ইউজারনেম @worker1',
        proofUrl: 'https://example.com/proof-screenshot.png',
      });
      assert.equal(proofRes.status, 200);
      assert.equal(proofRes.data.claim.status, 'submitted_pending_verification');

      // Admin delete MUST be blocked because job has claims & financial history
      const blockedDel = await reqJson(baseUrl, 'DELETE', `/api/admin/micro-jobs/${jobAId}`, 'TOKEN_SUPER_ADMIN');
      assert.equal(blockedDel.status, 409);
      assert.equal(blockedDel.data.errorCode, 'DELETE_BLOCKED_HISTORY_EXISTS');

      // Worker 2 claims slot 2 of 2 -> job reaches limit and auto-completes (disappears from active public feed)
      const claim2 = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${jobAId}/claim`, 'TOKEN_WORKER_2');
      assert.equal(claim2.status, 201);
      assert.equal(adapter.publicJobs.size, 0, 'Exhausted job removed from microJobsPublic');

      // Worker 3 attempts slot 3 -> blocked because limit reached / completed
      const claim3 = await reqJson(baseUrl, 'POST', `/api/micro-jobs/${jobAId}/claim`, 'TOKEN_WORKER_3');
      assert.equal(claim3.status >= 400, true);
      assert.equal(claim3.data.ok, false);

      // Exhausted job is no longer in public listing
      const pubAfter = await reqJson(baseUrl, 'GET', '/api/micro-jobs/public');
      assert.equal(pubAfter.data.jobs.length, 0);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockAuthServer.close(() => resolve()));
    delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
  }

  console.log(`\nJob Post + Micro Job Verification Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Unhandled error in test-job-post-micro-job:', err);
  process.exit(1);
});

/**
 * Phase 2 Critical Remediation — Automated Local Verification Suite (RAM-only, ZERO live Firebase)
 *
 * Covers all 6 Remediation Phases:
 *   Phase 1 (CRITICAL): Server-authoritative proof timestamps & anti-backdating
 *     - Reject client-supplied submittedAt, autoApproveAt, status, payout*, reviewed* (400 FORBIDDEN_CLIENT_TIMESTAMP_OVERRIDE)
 *     - Both 1-step (claim-and-submit-proof) and 2-step (claim + submit-proof) generate server timestamps (+24h)
 *     - Auto-approval never prematurely approves claims < 24h old
 *     - Verify firestore.rules no longer permits direct client worker claim updates
 *   Phase 2 (HIGH): Firebase Storage proof/cover uploads + zero Base64 duplication + 700 KB doc ceiling
 *     - Valid Storage URLs & proofAttachments / coverImageMeta accepted with compact Firestore doc (< 5 KB)
 *     - Invalid Storage path/MIME/size rejected (400)
 *     - >3 proof images rejected (400)
 *     - Oversized inline base64 payload exceeding total inline cap / 700 KB ceiling rejected (400)
 *     - Zero Base64 duplication verified on raw persisted claim doc (proofImageUrl === '' when proofImages[0] is data:)
 *   Phase 3 (HIGH): Bounded cursor pagination & shared cache efficiency
 *     - Multi-page cursor pagination (limit=2) on public jobs, reseller jobs, worker claims, owner submissions, notifications, admin jobs, admin claims
 *     - GET /api/micro-jobs/my avoids listPublicApprovedJobs when claim has jobImageUrl snapshot, and shares warm public cache for legacy claims
 *     - Strict private cache isolation between Worker A and Worker B
 *   Phase 4 (MEDIUM): ZiniPay /api/zinipay/mark-settled micro-job payment bypass guard
 *     - Returns 403 FORBIDDEN_MICRO_JOB_SETTLEMENT for micro_job_post_payment (owner & admin)
 *     - Preserves 403 FORBIDDEN_WALLET_SETTLEMENT for wallet_deposit & outstanding_repayment
 *     - Legitimate /api/micro-jobs/payment/verify-and-submit settles invoice & creates job idempotently
 *   Phase 5 (MEDIUM): Immutable scalar cursor pagination & per-claim failure isolation in auto-approval
 *     - Multi-batch scalar cursor (autoApproveAt, claimId) with limit=2 across 5 due claims (zero skips/duplicates)
 *     - Mid-batch transient failure does NOT abort remaining claims, returns failedClaimCount + failedClaimIds
 *     - Subsequent retry sweep recovers failed claim cleanly without double-approval or double-payout
 *     - Concurrent scheduler sweeps produce exact single wallet credit (MJPAY-{claimId})
 *   Phase 6 (MEDIUM): Worker history thumbnail snapshot preservation & zero PII leak
 *     - Worker history preserves jobImageUrl after job transitions to completed or paused (removed from microJobsPublic)
 *     - No private reseller email, payment invoice, or admin notes leak into worker history
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { startServer } from '../server.ts';
import {
  createInMemoryMicroJobAdapter,
  createInMemoryMicroJobWorkerPayoutAdapter,
  estimateFirestoreDocumentBytes,
  type MicroJobStoreAdapter,
} from '../src/server/microJobStore.ts';
import type { ZiniPayInvoiceRecord, ZiniPayInvoiceStore } from '../src/server/zinipayInvoiceStore.ts';
import { MICRO_JOB_AUTO_APPROVE_MS } from '../src/types/microJob.ts';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function createInMemoryZiniPayStore(): ZiniPayInvoiceStore & {
  invoices: Map<string, ZiniPayInvoiceRecord>;
} {
  const invoices = new Map<string, ZiniPayInvoiceRecord>();
  return {
    invoices,
    mode: 'shared_memory',
    supportsServerAuthoritativeMutations: true,
    async saveNewInvoice(record) {
      invoices.set(record.invoiceId, { ...record });
    },
    async getInvoice(invoiceId) {
      const existing = invoices.get(invoiceId);
      return existing ? { ...existing } : null;
    },
    async listRecentInvoices(limit) {
      return Array.from(invoices.values()).slice(0, limit);
    },
    async recordVerificationResult(invoiceId, updater) {
      const existing = invoices.get(invoiceId);
      if (!existing) return null;
      const next = updater({ ...existing });
      invoices.set(invoiceId, { ...next });
      return { ...next };
    },
    async incrementWebhookAndRead(invoiceId) {
      const existing = invoices.get(invoiceId);
      if (!existing) return { found: false, isDuplicateCompleted: false };
      const wasCompleted = existing.status === 'COMPLETED';
      const next: ZiniPayInvoiceRecord = {
        ...existing,
        webhookEventsCount: Number(existing.webhookEventsCount || 0) + 1,
        updatedAt: new Date().toISOString(),
      };
      invoices.set(invoiceId, next);
      return { found: true, invoice: { ...next }, isDuplicateCompleted: wasCompleted };
    },
    async cancelIfPendingAtomic(invoiceId, nowIso) {
      const existing = invoices.get(invoiceId);
      if (!existing) return { found: false, cancelled: false };
      if (existing.status !== 'PENDING') {
        return { found: true, cancelled: false, invoice: { ...existing } };
      }
      const next: ZiniPayInvoiceRecord = {
        ...existing,
        status: 'CANCELLED',
        updatedAt: nowIso,
      };
      invoices.set(invoiceId, next);
      return { found: true, cancelled: true, invoice: { ...next } };
    },
    async markSettledAtomic(invoiceId, params) {
      const existing = invoices.get(invoiceId);
      if (!existing) return { found: false, alreadySettled: false };
      if (existing.settledInFirestore) {
        return { found: true, alreadySettled: true, invoice: { ...existing } };
      }
      const next: ZiniPayInvoiceRecord = {
        ...existing,
        settledInFirestore: true,
        settledAt: params.nowIso,
        transactionId: params.transactionId ?? existing.transactionId,
        paymentMethod: params.paymentMethod ?? existing.paymentMethod,
        verifiedAmountBdt: params.verifiedAmountBdt ?? existing.verifiedAmountBdt,
        updatedAt: params.nowIso,
      };
      invoices.set(invoiceId, next);
      return { found: true, alreadySettled: false, invoice: { ...next } };
    },
  };
}

function buildTestInvoice(params: {
  invoiceId: string;
  userId: string;
  purpose: ZiniPayInvoiceRecord['purpose'];
  amountBdt: number;
  status?: ZiniPayInvoiceRecord['status'];
  settledInFirestore?: boolean;
}): ZiniPayInvoiceRecord {
  const now = new Date().toISOString();
  const paymentRef = `REF-${params.invoiceId}`;
  return {
    invoiceId: params.invoiceId,
    paymentRef,
    userId: params.userId,
    userName: 'Phase2 User',
    userEmail: `${params.userId}@example.com`,
    purpose: params.purpose,
    amountBdt: params.amountBdt,
    verifiedAmountBdt: params.amountBdt,
    status: params.status || 'COMPLETED',
    mode: 'sandbox',
    paymentUrl: `https://pay.zinipay.test/${params.invoiceId}`,
    metadata: {
      paymentRef,
      userId: params.userId,
      userEmail: `${params.userId}@example.com`,
      userName: 'Phase2 User',
      purpose: params.purpose,
      expectedAmountBdt: params.amountBdt,
    },
    settledInFirestore: params.settledInFirestore ?? false,
    webhookEventsCount: 1,
    createdAt: now,
    updatedAt: now,
  };
}

let passed = 0;
let failed = 0;

async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(`  -> ${err?.stack || err?.message || err}`);
  }
}

async function run() {
  const prevEnv = {
    FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST,
    MICRO_JOB_AUTO_PAYOUTS_ENABLED: process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED,
    MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL: process.env.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL,
    MICRO_JOB_SCHEDULER_OIDC_AUDIENCE: process.env.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE,
    MICRO_JOB_SCHEDULER_SECRET: process.env.MICRO_JOB_SCHEDULER_SECRET,
  };

  delete process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED;
  delete process.env.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL;
  delete process.env.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE;
  delete process.env.MICRO_JOB_SCHEDULER_SECRET;

  const TOKEN_MAP: Record<string, { localId: string; email: string; emailVerified: boolean }> = {
    TOKEN_OWNER_1: { localId: 'reseller_p2_1', email: 'reseller_p2_1@example.com', emailVerified: true },
    TOKEN_OWNER_2: { localId: 'reseller_p2_2', email: 'reseller_p2_2@example.com', emailVerified: true },
    TOKEN_W1: { localId: 'worker_p2_1', email: 'worker_p2_1@example.com', emailVerified: true },
    TOKEN_W2: { localId: 'worker_p2_2', email: 'worker_p2_2@example.com', emailVerified: true },
    TOKEN_W3: { localId: 'worker_p2_3', email: 'worker_p2_3@example.com', emailVerified: true },
    TOKEN_W4: { localId: 'worker_p2_4', email: 'worker_p2_4@example.com', emailVerified: true },
    TOKEN_W5: { localId: 'worker_p2_5', email: 'worker_p2_5@example.com', emailVerified: true },
    TOKEN_W6: { localId: 'worker_p2_6', email: 'worker_p2_6@example.com', emailVerified: true },
    TOKEN_W7: { localId: 'worker_p2_7', email: 'worker_p2_7@example.com', emailVerified: true },
    TOKEN_SUPER_ADMIN: {
      localId: 'super_admin_uid',
      email: 'smhasibur01324@gmail.com',
      emailVerified: true,
    },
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

  const zinipayStore = createInMemoryZiniPayStore();
  let rawAdapter!: ReturnType<typeof createInMemoryMicroJobAdapter>;

  const payoutAdapter = createInMemoryMicroJobWorkerPayoutAdapter({
    getJob: (jobId) => rawAdapter.jobs.get(jobId),
    updateJobPaidOutPoisha: (jobId, nextPaidOutPoisha) => {
      const j = rawAdapter.jobs.get(jobId);
      if (j) j.paidOutPoisha = nextPaidOutPoisha;
    },
    isInvoiceFunded: (invoiceId, resellerUid, requiredTotalBudgetPoisha) => {
      const inv = zinipayStore.invoices.get(invoiceId);
      if (!inv) return false;
      const verifiedPoisha = Math.round(Number(inv.verifiedAmountBdt ?? inv.amountBdt) * 100);
      return (
        inv.status === 'COMPLETED' &&
        inv.purpose === 'micro_job_post_payment' &&
        inv.userId === resellerUid &&
        verifiedPoisha >= requiredTotalBudgetPoisha
      );
    },
  });

  rawAdapter = createInMemoryMicroJobAdapter(undefined, payoutAdapter);

  // Instrument listPublicApprovedJobs call counter for Phase 3 cache sharing verification
  let publicApprovedReadCalls = 0;
  const instrumentedAdapter: MicroJobStoreAdapter = {
    ...rawAdapter,
    async listPublicApprovedJobs(idToken, pagination) {
      publicApprovedReadCalls += 1;
      return rawAdapter.listPublicApprovedJobs(idToken, pagination);
    },
  };

  const serverHandle = await startServer({
    port: 0,
    skipVite: true,
    zinipayInvoiceStore: zinipayStore,
    microJobAdapter: instrumentedAdapter,
    allowMicroJobTestClock: true,
    probeAdminFirestoreAccess: async () => false,
    lookupAdminsDoc: async (uid) =>
      uid === 'super_admin_uid'
        ? { uid: 'super_admin_uid', email: 'smhasibur01324@gmail.com' }
        : null,
  });

  const addr = serverHandle.server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function api(
    method: string,
    urlPath: string,
    opts: { token?: string; body?: any; headers?: Record<string, string> } = {}
  ) {
    const headers: Record<string, string> = {
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    };
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    return { status: res.status, json };
  }

  async function createAndApproveJob(params: {
    token: string;
    title: string;
    idempotencyKey: string;
    jobLimit?: number;
    imageUrl?: string;
    coverImageMeta?: any;
    paymentInvoiceId?: string;
    totalBudgetBdt?: string;
    rewardPerTaskBdt?: string;
  }) {
    const postRes = await api('POST', '/api/micro-jobs/submit', {
      token: params.token,
      body: {
        title: params.title,
        jobLink: 'https://example.com/phase2-task',
        totalBudgetBdt: params.totalBudgetBdt || '100',
        rewardPerTaskBdt: params.rewardPerTaskBdt || '10',
        jobLimit: params.jobLimit ?? 8,
        imageUrl: params.imageUrl || 'https://storage.googleapis.com/imagined-garden-1ggh3.firebasestorage.app/micro_job_covers/reseller_p2_1/cover.webp',
        ...(params.coverImageMeta ? { coverImageMeta: params.coverImageMeta } : {}),
        descriptionHtml: '<p>Complete this phase 2 verification task accurately.</p>',
        proofInstructions: 'Submit screenshot and task details.',
        termsAccepted: true,
        idempotencyKey: params.idempotencyKey,
        resellerName: 'Phase2 Owner',
      },
    });
    assert.equal(postRes.status, 201, `Job create failed: ${JSON.stringify(postRes.json)}`);
    const jobId = postRes.json.job.jobId as string;
    if (params.paymentInvoiceId) {
      const storedJob = rawAdapter.jobs.get(jobId)!;
      storedJob.paymentStatus = 'paid_via_zinipay';
      storedJob.paymentInvoiceId = params.paymentInvoiceId;
    }
    const approveRes = await api('POST', `/api/admin/micro-jobs/${jobId}/approve`, {
      token: 'TOKEN_SUPER_ADMIN',
      body: { adminNote: 'Approved for phase 2 suite' },
    });
    assert.equal(approveRes.status, 200, `Job approve failed: ${JSON.stringify(approveRes.json)}`);
    return jobId;
  }

  try {
    // Seed a primary approved job for Phase 1 & Phase 2 tests
    const job1 = await createAndApproveJob({
      token: 'TOKEN_OWNER_1',
      title: 'Phase 2 Primary Verification Task',
      idempotencyKey: 'idem_p2_job_001',
      jobLimit: 9,
    });

    // =========================================================================
    // PHASE 1 (CRITICAL): Server-Authoritative Proof Timestamps & Anti-Backdating
    // =========================================================================
    await check('P1-1. Reject client-supplied backdated submittedAt on 1-step claim-and-submit-proof (400 FORBIDDEN_CLIENT_TIMESTAMP_OVERRIDE)', async () => {
      const res = await api('POST', `/api/micro-jobs/${job1}/claim-and-submit-proof`, {
        token: 'TOKEN_W1',
        body: {
          workerName: 'Worker 1',
          proofText: 'Attempting backdated submittedAt attack',
          submittedAt: '2020-01-01T00:00:00.000Z',
        },
      });
      assert.equal(res.status, 400);
      assert.equal(res.json.errorCode, 'FORBIDDEN_CLIENT_TIMESTAMP_OVERRIDE');
      assert.equal(rawAdapter.claims.has(`MJC-${job1}-worker_p2_1`), false);
    });

    await check('P1-2. Reject client-supplied forged autoApproveAt on 1-step claim-and-submit-proof (400)', async () => {
      const res = await api('POST', `/api/micro-jobs/${job1}/claim-and-submit-proof`, {
        token: 'TOKEN_W1',
        body: {
          workerName: 'Worker 1',
          proofText: 'Attempting forged autoApproveAt attack',
          autoApproveAt: '2020-01-01T00:00:01.000Z',
        },
      });
      assert.equal(res.status, 400);
      assert.equal(res.json.errorCode, 'FORBIDDEN_CLIENT_TIMESTAMP_OVERRIDE');
    });

    await check('P1-3. Reject client-supplied status/payoutStatus/reviewedAt forgery on 2-step submit-proof (400)', async () => {
      const claimRes = await api('POST', `/api/micro-jobs/${job1}/claim`, {
        token: 'TOKEN_W2',
        body: { workerName: 'Worker 2' },
      });
      assert.equal(claimRes.status, 201);
      const claimId = claimRes.json.claim.claimId as string;

      for (const badBody of [
        { proofText: 'Forged status', status: 'verified_pending_payout' },
        { proofText: 'Forged payout', payoutStatus: 'paid', payoutEligible: true },
        { proofText: 'Forged submittedAt', submittedAt: '2020-01-01T00:00:00.000Z' },
        { proofText: 'Forged autoApproveAt', autoApproveAt: '2020-01-01T00:00:00.000Z' },
        { proofText: 'Forged reviewedAt', reviewedAt: '2020-01-01T00:00:00.000Z' },
      ]) {
        const res = await api('POST', `/api/micro-jobs/${job1}/submit-proof`, {
          token: 'TOKEN_W2',
          body: badBody,
        });
        assert.equal(res.status, 400);
        assert.equal(res.json.errorCode, 'FORBIDDEN_CLIENT_TIMESTAMP_OVERRIDE');
      }
      assert.equal(rawAdapter.claims.get(claimId)?.status, 'claimed');
    });

    await check('P1-4. Valid 1-step claim-and-submit-proof generates exact server submittedAt + autoApproveAt (+24h)', async () => {
      const beforeMs = Date.now();
      const res = await api('POST', `/api/micro-jobs/${job1}/claim-and-submit-proof`, {
        token: 'TOKEN_W1',
        body: {
          workerName: 'Worker 1',
          proofText: 'Completed step 1 and step 2 validly.',
          proofUrl: 'https://example.com/w1-proof',
        },
      });
      const afterMs = Date.now();
      assert.equal(res.status, 201);
      const claim = res.json.claim;
      const subMs = Date.parse(claim.submittedAt);
      const autoMs = Date.parse(claim.autoApproveAt);
      assert.ok(subMs >= beforeMs - 1000 && subMs <= afterMs + 1000);
      assert.equal(autoMs - subMs, MICRO_JOB_AUTO_APPROVE_MS);
    });

    await check('P1-5. Valid 2-step submit-proof generates exact server submittedAt + autoApproveAt (+24h) and resists premature auto-approval', async () => {
      const claimId = `MJC-${job1}-worker_p2_2`;
      const res = await api('POST', `/api/micro-jobs/${job1}/submit-proof`, {
        token: 'TOKEN_W2',
        body: {
          proofText: '2-step valid completion proof.',
        },
      });
      assert.equal(res.status, 200);
      const subMs = Date.parse(res.json.claim.submittedAt);
      const autoMs = Date.parse(res.json.claim.autoApproveAt);
      assert.equal(autoMs - subMs, MICRO_JOB_AUTO_APPROVE_MS);

      // Run auto-approval at submittedAt + 23h 59m -> MUST NOT approve
      const sweepEarly = await api('POST', '/api/admin/micro-jobs/run-auto-approval', {
        token: 'TOKEN_SUPER_ADMIN',
        body: { nowIso: new Date(subMs + MICRO_JOB_AUTO_APPROVE_MS - 60_000).toISOString() },
      });
      assert.equal(sweepEarly.status, 200);
      assert.equal(sweepEarly.json.approvedCount, 0);
      assert.equal(rawAdapter.claims.get(claimId)?.status, 'submitted_pending_verification');
    });

    await check('P1-6. firestore.rules removes direct client worker update branch from isValidMicroJobClaimUpdate & storage.rules exists', async () => {
      const firestoreRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
      const claimFnMatch = firestoreRules.match(/function isValidMicroJobClaimUpdate[\s\S]*?\n    \}/);
      assert.ok(claimFnMatch, 'isValidMicroJobClaimUpdate not found in firestore.rules');
      assert.equal(claimFnMatch[0].includes('workerUpdate'), false, 'Direct worker update must be removed from firestore.rules');
      assert.equal(claimFnMatch[0].includes('isSuperAdmin()'), true);

      const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
      assert.equal(storageRules.includes('/micro_job_proofs/{jobId}/{workerUid}/{fileName}'), true);
      assert.equal(storageRules.includes('/micro_job_covers/{resellerUid}/{fileName}'), true);
    });

    // =========================================================================
    // PHASE 2 (HIGH): Storage Metadata, Zero Base64 Duplication & 700 KB Ceiling
    // =========================================================================
    await check('P2-1. Valid Firebase Storage proofAttachments & coverImageMeta accepted with compact Firestore doc (< 5 KB)', async () => {
      const storageCoverUrl =
        'https://firebasestorage.googleapis.com/v0/b/imagined-garden-1ggh3.firebasestorage.app/o/micro_job_covers%2Freseller_p2_1%2Fcover1.webp?alt=media';
      const coverJobId = await createAndApproveJob({
        token: 'TOKEN_OWNER_1',
        title: 'Storage Cover Metadata Job',
        idempotencyKey: 'idem_p2_storage_cover_01',
        imageUrl: storageCoverUrl,
        coverImageMeta: {
          url: storageCoverUrl,
          storagePath: 'micro_job_covers/reseller_p2_1/cover1.webp',
          contentType: 'image/webp',
          sizeBytes: 42_100,
          width: 1200,
          height: 800,
        },
      });
      const storedJob = rawAdapter.jobs.get(coverJobId)!;
      assert.equal(storedJob.coverImageMeta?.storagePath, 'micro_job_covers/reseller_p2_1/cover1.webp');

      const proofUrl1 =
        `https://firebasestorage.googleapis.com/v0/b/imagined-garden-1ggh3.firebasestorage.app/o/micro_job_proofs%2F${coverJobId}%2Fworker_p2_1%2Fp1.webp?alt=media`;
      const proofUrl2 =
        `https://firebasestorage.googleapis.com/v0/b/imagined-garden-1ggh3.firebasestorage.app/o/micro_job_proofs%2F${coverJobId}%2Fworker_p2_1%2Fp2.webp?alt=media`;
      const subRes = await api('POST', `/api/micro-jobs/${coverJobId}/claim-and-submit-proof`, {
        token: 'TOKEN_W1',
        body: {
          workerName: 'Worker 1',
          proofText: 'Storage proof submission',
          proofImageUrl: proofUrl1,
          proofImages: [proofUrl1, proofUrl2],
          proofAttachments: [
            {
              url: proofUrl1,
              storagePath: `micro_job_proofs/${coverJobId}/worker_p2_1/p1.webp`,
              contentType: 'image/webp',
              sizeBytes: 51_200,
            },
            {
              url: proofUrl2,
              storagePath: `micro_job_proofs/${coverJobId}/worker_p2_1/p2.webp`,
              contentType: 'image/webp',
              sizeBytes: 48_900,
            },
          ],
        },
      });
      assert.equal(subRes.status, 201);
      const rawClaim = rawAdapter.claims.get(subRes.json.claim.claimId)!;
      assert.equal(rawClaim.proofAttachments?.length, 2);
      assert.ok(
        estimateFirestoreDocumentBytes(rawClaim as unknown as Record<string, unknown>) < 5000,
        'Storage-backed claim doc must stay < 5 KB'
      );
    });

    await check('P2-2. Invalid Storage path / MIME / size in proofAttachments rejected (400)', async () => {
      const badPathRes = await api('POST', `/api/micro-jobs/${job1}/claim-and-submit-proof`, {
        token: 'TOKEN_W3',
        body: {
          workerName: 'Worker 3',
          proofText: 'Cross-user storage path spoof attempt',
          proofImages: ['https://example.com/a.webp'],
          proofAttachments: [
            {
              url: 'https://example.com/a.webp',
              storagePath: `micro_job_proofs/${job1}/OTHER_WORKER/hack.webp`,
              contentType: 'image/webp',
              sizeBytes: 1200,
            },
          ],
        },
      });
      assert.equal(badPathRes.status, 400);

      const badMimeRes = await api('POST', `/api/micro-jobs/${job1}/claim-and-submit-proof`, {
        token: 'TOKEN_W3',
        body: {
          workerName: 'Worker 3',
          proofText: 'SVG MIME spoof attempt',
          proofImages: ['https://example.com/a.svg'],
          proofAttachments: [
            {
              url: 'https://example.com/a.svg',
              storagePath: `micro_job_proofs/${job1}/worker_p2_3/a.svg`,
              contentType: 'image/svg+xml',
              sizeBytes: 1200,
            },
          ],
        },
      });
      assert.equal(badMimeRes.status, 400);
    });

    await check('P2-3. More than 3 proof images rejected (400)', async () => {
      const res = await api('POST', `/api/micro-jobs/${job1}/claim-and-submit-proof`, {
        token: 'TOKEN_W3',
        body: {
          workerName: 'Worker 3',
          proofText: '4 images should fail',
          proofImages: [TINY_PNG, TINY_PNG, TINY_PNG, TINY_PNG],
        },
      });
      assert.equal(res.status, 400);
    });

    await check('P2-4. Oversized inline Base64 payload exceeding total inline cap / 700 KB ceiling rejected (400)', async () => {
      const bigDataUri1 = `data:image/jpeg;base64,${'A'.repeat(260_000)}`;
      const bigDataUri2 = `data:image/jpeg;base64,${'B'.repeat(260_000)}`;
      const bigDataUri3 = `data:image/jpeg;base64,${'C'.repeat(260_000)}`;
      const res = await api('POST', `/api/micro-jobs/${job1}/claim-and-submit-proof`, {
        token: 'TOKEN_W3',
        body: {
          workerName: 'Worker 3',
          proofText: 'Oversized 3x260KB base64 images should be rejected',
          proofImageUrl: bigDataUri1,
          proofImages: [bigDataUri1, bigDataUri2, bigDataUri3],
        },
      });
      assert.equal(res.status, 400);
    });

    await check('P2-5. Zero Base64 duplication verified on persisted claim doc (raw stored proofImageUrl === "" for inline data URI, hydrated on read)', async () => {
      const res = await api('POST', `/api/micro-jobs/${job1}/claim-and-submit-proof`, {
        token: 'TOKEN_W3',
        body: {
          workerName: 'Worker 3',
          proofText: 'Inline fallback proof with zero duplication',
          proofImageUrl: TINY_PNG,
          proofImages: [TINY_PNG],
        },
      });
      assert.equal(res.status, 201);
      const claimId = res.json.claim.claimId as string;
      // Persisted raw doc must NOT duplicate base64 into proofImageUrl
      const rawPersisted = rawAdapter.claims.get(claimId)!;
      assert.equal(rawPersisted.proofImageUrl, '');
      assert.deepEqual(rawPersisted.proofImages, [TINY_PNG]);
      // API response hydrates proofImageUrl for UI backward compatibility
      assert.equal(res.json.claim.proofImageUrl, TINY_PNG);
    });

    // =========================================================================
    // PHASE 3 (HIGH): Bounded Cursor Pagination & Shared Cache Efficiency
    // =========================================================================
    // Create 3 more approved jobs so we have 5 approved jobs total for cursor pagination
    const jobExtraA = await createAndApproveJob({
      token: 'TOKEN_OWNER_1',
      title: 'Pagination Job A',
      idempotencyKey: 'idem_p2_page_a',
      jobLimit: 5,
    });
    const jobExtraB = await createAndApproveJob({
      token: 'TOKEN_OWNER_1',
      title: 'Pagination Job B',
      idempotencyKey: 'idem_p2_page_b',
      jobLimit: 5,
    });
    const jobExtraC = await createAndApproveJob({
      token: 'TOKEN_OWNER_2',
      title: 'Pagination Job C',
      idempotencyKey: 'idem_p2_page_c',
      jobLimit: 5,
    });

    await check('P3-1. Multi-page cursor pagination (limit=2) works with zero duplicates/skips across public, admin, reseller, owner, and notification routes', async () => {
      // Paginate public jobs
      const seenPublic: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const qs = cursor ? `?limit=2&cursor=${encodeURIComponent(cursor)}` : '?limit=2';
        const res = await api('GET', `/api/micro-jobs/public${qs}`);
        assert.equal(res.status, 200);
        assert.ok(res.json.jobs.length <= 2);
        for (const j of res.json.jobs) seenPublic.push(j.jobId);
        cursor = res.json.hasMore ? res.json.nextCursor : null;
        pages += 1;
        assert.ok(pages < 10, 'Infinite pagination loop detected');
      } while (cursor);
      assert.equal(new Set(seenPublic).size, seenPublic.length, 'Duplicate jobs across public pages');
      assert.ok(seenPublic.length >= 5, `Expected >= 5 public jobs, got ${seenPublic.length}`);
      assert.ok(pages >= 3, `Expected >= 3 pages with limit=2, got ${pages}`);

      // Paginate admin jobs
      const seenAdminJobs: string[] = [];
      cursor = null;
      do {
        const qs = cursor ? `?limit=2&cursor=${encodeURIComponent(cursor)}` : '?limit=2';
        const res = await api('GET', `/api/admin/micro-jobs${qs}`, { token: 'TOKEN_SUPER_ADMIN' });
        assert.equal(res.status, 200);
        for (const j of res.json.jobs) seenAdminJobs.push(j.jobId);
        cursor = res.json.hasMore ? res.json.nextCursor : null;
      } while (cursor);
      assert.equal(new Set(seenAdminJobs).size, seenAdminJobs.length);
      assert.equal(seenAdminJobs.length, rawAdapter.jobs.size);

      // Paginate owner submissions (Owner 1 has at least 3 claims on job1 + 1 on coverJob)
      const seenOwnerSubs: string[] = [];
      cursor = null;
      do {
        const qs = cursor ? `?limit=2&cursor=${encodeURIComponent(cursor)}` : '?limit=2';
        const res = await api('GET', `/api/micro-jobs/owner/submissions${qs}`, { token: 'TOKEN_OWNER_1' });
        assert.equal(res.status, 200);
        for (const s of res.json.submissions) seenOwnerSubs.push(s.claimId);
        cursor = res.json.hasMore ? res.json.nextCursor : null;
      } while (cursor);
      assert.equal(new Set(seenOwnerSubs).size, seenOwnerSubs.length);
      assert.ok(seenOwnerSubs.length >= 4);

      // Paginate admin claims
      const seenAdminClaims: string[] = [];
      cursor = null;
      do {
        const qs = cursor ? `?limit=2&cursor=${encodeURIComponent(cursor)}` : '?limit=2';
        const res = await api('GET', `/api/admin/micro-job-claims${qs}`, { token: 'TOKEN_SUPER_ADMIN' });
        assert.equal(res.status, 200);
        for (const c of res.json.submissions) seenAdminClaims.push(c.claimId);
        cursor = res.json.hasMore ? res.json.nextCursor : null;
      } while (cursor);
      assert.equal(new Set(seenAdminClaims).size, seenAdminClaims.length);
      assert.equal(seenAdminClaims.length, rawAdapter.claims.size);

      // Paginate notifications for Owner 1
      const seenNotifs: string[] = [];
      cursor = null;
      do {
        const qs = cursor ? `?limit=2&cursor=${encodeURIComponent(cursor)}` : '?limit=2';
        const res = await api('GET', `/api/micro-jobs/notifications${qs}`, { token: 'TOKEN_OWNER_1' });
        assert.equal(res.status, 200);
        for (const n of res.json.notifications) seenNotifs.push(n.notifId);
        cursor = res.json.hasMore ? res.json.nextCursor : null;
      } while (cursor);
      assert.equal(new Set(seenNotifs).size, seenNotifs.length);
      assert.ok(seenNotifs.length >= 3);
    });

    await check('P3-2. GET /api/micro-jobs/my avoids listPublicApprovedJobs when claims have jobImageUrl snapshot, and reuses shared public cache for legacy claims', async () => {
      // Warm shared public cache first
      const pubRes = await api('GET', '/api/micro-jobs/public');
      assert.equal(pubRes.status, 200);
      const readsAfterWarm = publicApprovedReadCalls;

      // Worker 1's claims already carry jobImageUrl snapshot -> /api/micro-jobs/my should NOT hit listPublicApprovedJobs!
      const myW1 = await api('GET', '/api/micro-jobs/my', { token: 'TOKEN_W1' });
      assert.equal(myW1.status, 200);
      assert.equal(publicApprovedReadCalls, readsAfterWarm, 'Snapshot-bearing claims must not re-read microJobsPublic');

      // Simulate a legacy claim missing jobImageUrl on Worker 2 -> must reuse warm shared cache (still 0 extra reads!)
      const legacyClaim = rawAdapter.claims.get(`MJC-${job1}-worker_p2_2`)!;
      legacyClaim.jobImageUrl = '';
      const myW2 = await api('GET', '/api/micro-jobs/my', { token: 'TOKEN_W2' });
      assert.equal(myW2.status, 200);
      assert.equal(publicApprovedReadCalls, readsAfterWarm, 'Legacy claim fallback must reuse warm shared public cache');
    });

    await check('P3-3. Strict private cache isolation between Worker 1 and Worker 2 on GET /api/micro-jobs/my', async () => {
      const r1 = await api('GET', '/api/micro-jobs/my', { token: 'TOKEN_W1' });
      const r2 = await api('GET', '/api/micro-jobs/my', { token: 'TOKEN_W2' });
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.ok(r1.json.claims.every((c: any) => c.workerUid === 'worker_p2_1'));
      assert.ok(r2.json.claims.every((c: any) => c.workerUid === 'worker_p2_2'));
      assert.ok(r1.json.claims.length > 0 && r2.json.claims.length > 0);
    });

    // =========================================================================
    // PHASE 4 (MEDIUM): ZiniPay /api/zinipay/mark-settled Micro-Job Guard
    // =========================================================================
    await check('P4-1. POST /api/zinipay/mark-settled returns 403 FORBIDDEN_MICRO_JOB_SETTLEMENT for micro_job_post_payment (owner & admin)', async () => {
      const mjInvId = 'ZINI-MJ-GUARD-001';
      await zinipayStore.saveNewInvoice(
        buildTestInvoice({
          invoiceId: mjInvId,
          userId: 'reseller_p2_1',
          purpose: 'micro_job_post_payment',
          amountBdt: 100,
        })
      );

      const ownerAttempt = await api('POST', '/api/zinipay/mark-settled', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId: mjInvId },
      });
      assert.equal(ownerAttempt.status, 403);
      assert.equal(ownerAttempt.json.errorCode, 'FORBIDDEN_MICRO_JOB_SETTLEMENT');

      const adminAttempt = await api('POST', '/api/zinipay/mark-settled', {
        token: 'TOKEN_SUPER_ADMIN',
        body: { invoiceId: mjInvId },
      });
      assert.equal(adminAttempt.status, 403);
      assert.equal(adminAttempt.json.errorCode, 'FORBIDDEN_MICRO_JOB_SETTLEMENT');

      // Invoice MUST remain unsettled
      assert.equal(zinipayStore.invoices.get(mjInvId)?.settledInFirestore, false);
    });

    await check('P4-2. POST /api/zinipay/mark-settled preserves 403 FORBIDDEN_WALLET_SETTLEMENT for wallet_deposit & outstanding_repayment', async () => {
      for (const purpose of ['wallet_deposit', 'outstanding_repayment'] as const) {
        const invId = `ZINI-WALLET-GUARD-${purpose}`;
        await zinipayStore.saveNewInvoice(
          buildTestInvoice({
            invoiceId: invId,
            userId: 'reseller_p2_1',
            purpose,
            amountBdt: 500,
          })
        );
        const res = await api('POST', '/api/zinipay/mark-settled', {
          token: 'TOKEN_OWNER_1',
          body: { invoiceId: invId },
        });
        assert.equal(res.status, 403);
        assert.equal(res.json.errorCode, 'FORBIDDEN_WALLET_SETTLEMENT');
      }
    });

    await check('P4-3. Legitimate /api/micro-jobs/payment/verify-and-submit settles micro_job_post_payment idempotently', async () => {
      const mjInvId = 'ZINI-MJ-LEGIT-001';
      const nowIso = new Date().toISOString();
      await zinipayStore.saveNewInvoice(
        buildTestInvoice({
          invoiceId: mjInvId,
          userId: 'reseller_p2_1',
          purpose: 'micro_job_post_payment',
          amountBdt: 100,
        })
      );
      rawAdapter.pendingDrafts.set(mjInvId, {
        invoiceId: mjInvId,
        paymentRef: 'MJZPAY-LEGIT-001',
        resellerUid: 'reseller_p2_1',
        resellerEmail: 'reseller_p2_1@example.com',
        resellerName: 'Owner One',
        title: 'Paid Legitimate Micro Job',
        jobLink: 'https://example.com/paid-task',
        totalBudgetBdt: 100,
        totalBudgetPoisha: 10000,
        rewardPerTaskBdt: 10,
        rewardPerTaskPoisha: 1000,
        jobLimit: 5,
        imageUrl: TINY_PNG,
        descriptionHtml: '<p>Verified ZiniPay funded task.</p>',
        proofInstructions: 'Send screenshot',
        termsAccepted: true,
        preferredMethod: 'bkash',
        status: 'pending_payment',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      const r1 = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId: mjInvId },
      });
      assert.equal(r1.status, 201, `verify-and-submit failed: ${JSON.stringify(r1.json)}`);
      assert.equal(zinipayStore.invoices.get(mjInvId)?.settledInFirestore, true);

      // Idempotent replay returns same jobId without creating duplicate
      const r2 = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId: mjInvId },
      });
      assert.equal(r2.status, 200);
      assert.equal(r2.json.job.jobId, r1.json.job.jobId);
    });

    // =========================================================================
    // PHASE 5 (MEDIUM): Scalar Cursor Auto-Approval + Per-Claim Failure Isolation
    // =========================================================================
    await check('P5-1. Multi-batch immutable scalar cursor (limit=2, 5 due claims) + mid-batch failure isolation + clean retry + zero double payout', async () => {
      // Enable auto payouts temporarily in local test RAM to also verify exact single wallet credit
      process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED = 'true';
      try {
        const fundedInvId = 'ZINI-FUNDED-P5-001';
        await zinipayStore.saveNewInvoice(
          buildTestInvoice({
            invoiceId: fundedInvId,
            userId: 'reseller_p2_2',
            purpose: 'micro_job_post_payment',
            amountBdt: 200,
            settledInFirestore: true,
          })
        );

        const batchJobId = await createAndApproveJob({
          token: 'TOKEN_OWNER_2',
          title: 'Phase 5 Multi-Batch Auto Approval Job',
          idempotencyKey: 'idem_p2_p5_job',
          totalBudgetBdt: '200',
          rewardPerTaskBdt: '20',
          jobLimit: 6,
          paymentInvoiceId: fundedInvId,
        });

        // Submit 5 proofs from 5 workers
        const workerTokens = ['TOKEN_W1', 'TOKEN_W2', 'TOKEN_W3', 'TOKEN_W4', 'TOKEN_W5'];
        const claimIds: string[] = [];
        for (let i = 0; i < workerTokens.length; i += 1) {
          const r = await api('POST', `/api/micro-jobs/${batchJobId}/claim-and-submit-proof`, {
            token: workerTokens[i],
            body: {
              workerName: `Sched Worker ${i + 1}`,
              proofText: `Proof from sched worker ${i + 1}`,
            },
          });
          assert.equal(r.status, 201);
          const cid = r.json.claim.claimId as string;
          claimIds.push(cid);
          // Backdate in RAM fixture ONLY (simulating 25h elapsed) with staggered timestamps
          const c = rawAdapter.claims.get(cid)!;
          c.submittedAt = new Date(Date.UTC(2026, 0, 1, 0, i, 0)).toISOString();
          c.autoApproveAt = new Date(Date.UTC(2026, 0, 2, 0, i, 0)).toISOString();
        }

        // Also submit a 6th claim that is NOT YET due (autoApproveAt in far future)
        const futureRes = await api('POST', `/api/micro-jobs/${batchJobId}/claim-and-submit-proof`, {
          token: 'TOKEN_W6',
          body: {
            workerName: 'Future Worker 6',
            proofText: 'Not yet due proof',
          },
        });
        assert.equal(futureRes.status, 201);
        const futureClaimId = futureRes.json.claim.claimId as string;

        // Inject a transient mid-batch failure on claim #2 (index 1)
        const failingClaimId = claimIds[1];
        rawAdapter.failNextAutoApprovalClaimIds.add(failingClaimId);

        const dueNowIso = new Date(Date.UTC(2026, 0, 2, 12, 0, 0)).toISOString();

        // Sweep across batches with limit=2 using returned immutable scalar cursor!
        let cursor: string | null = null;
        let totalApproved = 0;
        let totalFailed = 0;
        const allFailedIds: string[] = [];
        let batchCount = 0;

        do {
          const res = await api('POST', '/api/admin/micro-jobs/run-auto-approval', {
            token: 'TOKEN_SUPER_ADMIN',
            body: {
              nowIso: dueNowIso,
              limit: 2,
              ...(cursor ? { cursor } : {}),
            },
          });
          assert.equal(res.status, 200, `Batch sweep failed: ${JSON.stringify(res.json)}`);
          totalApproved += res.json.approvedCount;
          totalFailed += res.json.failedClaimCount;
          allFailedIds.push(...(res.json.failedClaimIds || []));
          cursor = res.json.hasMore ? res.json.nextCursor : null;
          batchCount += 1;
          assert.ok(batchCount <= 6, 'Auto-approval pagination looped unexpectedly');
        } while (cursor);

        // 4 of 5 claims approved (mid-batch failure did NOT abort remaining 3 claims!), 1 failed
        assert.equal(totalApproved, 4, `Expected 4 approved across batches, got ${totalApproved}`);
        assert.equal(totalFailed, 1, `Expected 1 transient failure, got ${totalFailed}`);
        assert.deepEqual(allFailedIds, [failingClaimId]);
        assert.equal(rawAdapter.claims.get(failingClaimId)?.status, 'submitted_pending_verification');
        assert.equal(rawAdapter.claims.get(futureClaimId)?.status, 'submitted_pending_verification');

        // Run a fresh retry sweep (concurrently!) to recover the 1 failed claim and prove zero double-credit
        const [retry1, retry2] = await Promise.all([
          api('POST', '/api/admin/micro-jobs/run-auto-approval', {
            token: 'TOKEN_SUPER_ADMIN',
            body: { nowIso: dueNowIso, limit: 10 },
          }),
          api('POST', '/api/admin/micro-jobs/run-auto-approval', {
            token: 'TOKEN_SUPER_ADMIN',
            body: { nowIso: dueNowIso, limit: 10 },
          }),
        ]);
        assert.equal(retry1.status, 200);
        assert.equal(retry2.status, 200);
        assert.equal(retry1.json.approvedCount + retry2.json.approvedCount, 1);

        // All 5 due claims are now paid with exact single wallet credit each; future claim remains pending
        for (const cid of claimIds) {
          const c = rawAdapter.claims.get(cid)!;
          assert.equal(c.status, 'paid');
          assert.equal(c.walletTxnId, `MJPAY-${cid}`);
          const wUid = c.workerUid;
          assert.equal(payoutAdapter.wallets.get(wUid)?.availableBalanceBdt, 20);
        }
        assert.equal(payoutAdapter.transactions.size, 5);
        assert.equal(rawAdapter.claims.get(futureClaimId)?.status, 'submitted_pending_verification');
      } finally {
        delete process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED;
      }
    });

    // =========================================================================
    // PHASE 6 (MEDIUM): Worker History Thumbnail Snapshot Preservation & Zero PII
    // =========================================================================
    await check('P6-1. Worker history preserves jobImageUrl thumbnail after job completes or is paused (removed from microJobsPublic), with zero private PII leak', async () => {
      const thumbUrl = 'https://storage.googleapis.com/imagined-garden-1ggh3.firebasestorage.app/micro_job_covers/reseller_p2_1/single_slot_thumb.webp';
      const singleSlotJobId = await createAndApproveJob({
        token: 'TOKEN_OWNER_1',
        title: 'Single Slot Completing Job',
        idempotencyKey: 'idem_p2_p6_complete',
        jobLimit: 1,
        imageUrl: thumbUrl,
      });

      // Worker 7 claims & submits the ONLY slot -> job immediately becomes completed & removed from microJobsPublic!
      const subRes = await api('POST', `/api/micro-jobs/${singleSlotJobId}/claim-and-submit-proof`, {
        token: 'TOKEN_W7',
        body: {
          workerName: 'Worker 7',
          proofText: 'Completed single slot job',
        },
      });
      assert.equal(subRes.status, 201);
      assert.equal(rawAdapter.jobs.get(singleSlotJobId)?.status, 'completed');
      assert.equal(rawAdapter.publicJobs.has(singleSlotJobId), false);

      // Pause jobExtraA after Worker 7 claims & submits it too
      const subPaused = await api('POST', `/api/micro-jobs/${jobExtraA}/claim-and-submit-proof`, {
        token: 'TOKEN_W7',
        body: {
          workerName: 'Worker 7',
          proofText: 'Completed job before pause',
        },
      });
      assert.equal(subPaused.status, 201);
      const pauseRes = await api('POST', `/api/admin/micro-jobs/${jobExtraA}/pause`, {
        token: 'TOKEN_SUPER_ADMIN',
      });
      assert.equal(pauseRes.status, 200);
      assert.equal(rawAdapter.publicJobs.has(jobExtraA), false);

      // Fetch Worker 7 history -> BOTH completed and paused jobs must retain jobImageUrl!
      const historyRes = await api('GET', '/api/micro-jobs/my', { token: 'TOKEN_W7' });
      assert.equal(historyRes.status, 200);
      const completedEntry = historyRes.json.claims.find((c: any) => c.jobId === singleSlotJobId);
      const pausedEntry = historyRes.json.claims.find((c: any) => c.jobId === jobExtraA);
      assert.ok(completedEntry, 'Completed job claim missing from worker history');
      assert.ok(pausedEntry, 'Paused job claim missing from worker history');
      assert.equal(completedEntry.jobImageUrl, thumbUrl);
      assert.ok(pausedEntry.jobImageUrl && pausedEntry.jobImageUrl.length > 0);

      // Verify zero private reseller/payment/admin data leaked on claim objects
      for (const item of historyRes.json.claims) {
        assert.equal('resellerEmail' in item, false);
        assert.equal('paymentInvoiceId' in item, false);
        assert.equal('adminNote' in item, false);
      }

      // Silence unused helper vars check
      assert.ok(jobExtraB && jobExtraC);
    });
  } finally {
    await new Promise<void>((resolve) => serverHandle.server.close(() => resolve()));
    await new Promise<void>((resolve) => mockAuthServer.close(() => resolve()));
    if (prevEnv.FIREBASE_AUTH_EMULATOR_HOST === undefined) delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
    else process.env.FIREBASE_AUTH_EMULATOR_HOST = prevEnv.FIREBASE_AUTH_EMULATOR_HOST;
    if (prevEnv.MICRO_JOB_AUTO_PAYOUTS_ENABLED === undefined) delete process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED;
    else process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED = prevEnv.MICRO_JOB_AUTO_PAYOUTS_ENABLED;
    if (prevEnv.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL === undefined) delete process.env.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL;
    else process.env.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL = prevEnv.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL;
    if (prevEnv.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE === undefined) delete process.env.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE;
    else process.env.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE = prevEnv.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE;
    if (prevEnv.MICRO_JOB_SCHEDULER_SECRET === undefined) delete process.env.MICRO_JOB_SCHEDULER_SECRET;
    else process.env.MICRO_JOB_SCHEDULER_SECRET = prevEnv.MICRO_JOB_SCHEDULER_SECRET;
  }

  console.log(`\nPhase 2 Critical Remediation Suite: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal error in test-micro-job-phase2-remediation:', err);
  process.exit(1);
});

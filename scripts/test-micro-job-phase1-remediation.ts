/**
 * Phase 1 Critical Production Blocker Remediation — Automated Integration Verification Suite
 *
 * Runs purely in-memory against a local Express server instance (`startServer`) with synthetic
 * test adapters and a local mock Firebase Auth emulator server (ZERO live Firebase traffic,
 * ZERO production ZiniPay calls, ZERO deployments).
 *
 * Covers:
 *   A. All 12 ZiniPay Payment Flow & Pending Draft Persistence Scenarios
 *   B. Cloud Scheduler Auto-Approval Authentication (OIDC + Secret + Fail-Closed + Super Admin),
 *      Indexed Due-Only Cursor Pagination, Concurrency Guard (Manual Rejection vs Auto-Approval),
 *      and Zero Double-Credit Idempotency
 *   C. Authoritative Wallet Payout Schema, Verified Job Funding Gate, Exhausted Budget Guard,
 *      and Crash-After-Credit Recovery
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from '../server.ts';
import {
  createInMemoryMicroJobAdapter,
  createInMemoryMicroJobWorkerPayoutAdapter,
} from '../src/server/microJobStore.ts';
import type { ZiniPayInvoiceRecord, ZiniPayInvoiceStore } from '../src/server/zinipayInvoiceStore.ts';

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
    TOKEN_OWNER_1: { localId: 'reseller_1', email: 'reseller1@example.com', emailVerified: true },
    TOKEN_OWNER_2: { localId: 'reseller_2', email: 'reseller2@example.com', emailVerified: true },
    TOKEN_WORKER_1: { localId: 'worker_1', email: 'worker1@example.com', emailVerified: true },
    TOKEN_WORKER_CRASH: { localId: 'worker_crash_mem', email: 'crash@example.com', emailVerified: true },
    TOKEN_SCHED_W1: { localId: 'sched_w1', email: 'sched_w1@example.com', emailVerified: true },
    TOKEN_SCHED_W2: { localId: 'sched_w2', email: 'sched_w2@example.com', emailVerified: true },
    TOKEN_SCHED_W3: { localId: 'sched_w3', email: 'sched_w3@example.com', emailVerified: true },
    TOKEN_SCHED_W4: { localId: 'sched_w4', email: 'sched_w4@example.com', emailVerified: true },
    TOKEN_SCHED_W5: { localId: 'sched_w5', email: 'sched_w5@example.com', emailVerified: true },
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
  let adapterRef!: ReturnType<typeof createInMemoryMicroJobAdapter>;

  const payoutAdapter = createInMemoryMicroJobWorkerPayoutAdapter({
    getJob: (jobId) => adapterRef.jobs.get(jobId),
    updateJobPaidOutPoisha: (jobId, nextPaidOutPoisha) => {
      const j = adapterRef.jobs.get(jobId);
      if (j) {
        j.paidOutPoisha = nextPaidOutPoisha;
      }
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
  adapterRef = createInMemoryMicroJobAdapter(undefined, payoutAdapter);

  const serverHandle = await startServer({
    port: 0,
    skipVite: true,
    zinipayInvoiceStore: zinipayStore,
    microJobAdapter: adapterRef,
    allowMicroJobTestClock: true,
    probeAdminFirestoreAccess: async () => false,
    lookupAdminsDoc: async (uid) =>
      uid === 'super_admin_uid'
        ? { uid: 'super_admin_uid', email: 'smhasibur01324@gmail.com' }
        : null,
    verifySchedulerOidcToken: async (token, expectedAudience) => {
      if (token === 'VALID_OIDC_TOKEN') {
        return {
          ok: true,
          email: 'microjob-scheduler@imagined-garden-1ggh3.iam.gserviceaccount.com',
          emailVerified: true,
          aud: expectedAudience,
          iss: 'https://accounts.google.com',
        };
      }
      if (token === 'WRONG_EMAIL_OIDC_TOKEN') {
        return {
          ok: true,
          email: 'attacker@evil.iam.gserviceaccount.com',
          emailVerified: true,
          aud: expectedAudience,
          iss: 'https://accounts.google.com',
        };
      }
      if (token === 'WRONG_AUDIENCE_OIDC_TOKEN') {
        return {
          ok: true,
          email: 'microjob-scheduler@imagined-garden-1ggh3.iam.gserviceaccount.com',
          emailVerified: true,
          aud: 'https://wrong-audience.example.com',
          iss: 'https://accounts.google.com',
        };
      }
      return { ok: false, errorCode: 'SCHEDULER_OIDC_INVALID_SIGNATURE', message: 'Invalid signature' };
    },
  });

  const addr = serverHandle.server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function api(
    method: string,
    urlPath: string,
    opts: { token?: string; body?: any; headers?: Record<string, string>; redirect?: RequestRedirect } = {}
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    };
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      redirect: opts.redirect || 'manual',
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, headers: res.headers, json };
  }

  function makeJobPayload(titleSuffix: string, budget = 100, reward = 1, limit = 98) {
    return {
      title: `ZiniPay Micro Job ${titleSuffix}`,
      jobLink: `https://example.com/task-${titleSuffix.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      totalBudgetBdt: budget,
      rewardPerTaskBdt: reward,
      jobLimit: limit,
      imageUrl: TINY_PNG,
      descriptionHtml: `<p>Complete task ${titleSuffix} carefully.</p>`,
      proofInstructions: 'Upload screenshot',
      termsAccepted: true,
      resellerName: 'Reseller One',
      useLocalSimulator: true,
    };
  }

  let passed = 0;
  async function check(label: string, fn: () => Promise<void>) {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}] ${label}`);
  }

  try {
    // Enable ZiniPay sandbox mode via admin config
    const cfgRes = await api('POST', '/api/admin/zinipay/config', {
      token: 'TOKEN_SUPER_ADMIN',
      body: { enabled: true, mode: 'sandbox', enabledMethods: ['bkash', 'nagad'] },
    });
    assert.equal(cfgRes.status, 200);

    // =========================================================================
    // SECTION A — ALL 12 ZINIPAY PAYMENT FLOW & PENDING DRAFT SCENARIOS
    // =========================================================================

    await check('ZiniPay 1: Successful payment callback redirects to /services/job-post (NOT / active-orders)', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario1'),
      });
      assert.equal(created.status, 200);
      assert.equal(created.json.ok, true);
      assert.equal(created.json.draftPersisted, true);
      const invoiceId = created.json.invoiceId;
      assert.ok(adapterRef.pendingDrafts.has(invoiceId));

      const sbxRes = await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });
      assert.equal(sbxRes.status, 302);
      const step1Loc = sbxRes.headers.get('location') || '';
      assert.ok(step1Loc.includes('/api/zinipay/callback/success'));
      assert.ok(step1Loc.includes('flow=micro_job'));

      const cbRes = await api('GET', step1Loc);
      assert.equal(cbRes.status, 302);
      const finalLoc = cbRes.headers.get('location') || '';
      assert.ok(
        finalLoc.startsWith('/services/job-post?zinipay_callback=success&flow=micro_job&invoice_id='),
        `Unexpected redirect: ${finalLoc}`
      );
    });

    await check('ZiniPay 2: Cancel callback routes to /services/job-post & marks pending draft cancelled', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario2'),
      });
      const invoiceId = created.json.invoiceId;
      const cbRes = await api('GET', `/api/zinipay/callback/cancel?invoice_id=${encodeURIComponent(invoiceId)}`);
      assert.equal(cbRes.status, 302);
      const loc = cbRes.headers.get('location') || '';
      assert.ok(loc.startsWith('/services/job-post?zinipay_callback=cancel&flow=micro_job&invoice_id='));
      assert.equal(zinipayStore.invoices.get(invoiceId)?.status, 'CANCELLED');
      assert.equal(adapterRef.pendingDrafts.get(invoiceId)?.status, 'cancelled');
    });

    await check('ZiniPay 3: Failed payment redirects to /services/job-post?zinipay_callback=failed & blocks job creation', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario3'),
      });
      const invoiceId = created.json.invoiceId;
      const sbxRes = await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'FAILED', payment_method: 'bkash' },
      });
      assert.equal(sbxRes.status, 302);
      const loc = sbxRes.headers.get('location') || '';
      assert.ok(loc.startsWith('/services/job-post?zinipay_callback=failed&flow=micro_job&invoice_id='));
      assert.equal(adapterRef.pendingDrafts.get(invoiceId)?.status, 'failed');

      const verifyRes = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId },
      });
      assert.equal(verifyRes.status, 400);
      assert.equal(verifyRes.json.ok, false);
    });

    await check('ZiniPay 4: Browser refresh / cleared sessionStorage recovers via invoiceId-only verify-and-submit', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario4Refresh'),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });

      const verifyRes = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId },
      });
      assert.equal(verifyRes.status, 201);
      assert.equal(verifyRes.json.ok, true);
      assert.equal(verifyRes.json.job.title, 'ZiniPay Micro Job Scenario4Refresh');
      assert.equal(verifyRes.json.job.paymentStatus, 'paid_via_zinipay');
      assert.equal(verifyRes.json.job.status, 'pending');
      assert.equal(adapterRef.pendingDrafts.get(invoiceId)?.status, 'finalized');
    });

    await check('ZiniPay 5: Browser tab closed after payment — webhook creates paid pending job server-side', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario5TabClosed'),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'nagad' },
      });

      const jobsBefore = adapterRef.jobs.size;
      const hookRes = await api('POST', '/api/zinipay/webhook', {
        body: { invoice_id: invoiceId },
      });
      assert.equal(hookRes.status, 200);
      assert.equal(hookRes.json.ok, true);
      assert.equal(hookRes.json.microJobFinalized, true);
      assert.ok(hookRes.json.microJobId);
      assert.equal(adapterRef.jobs.size, jobsBefore + 1);
      const createdJob = adapterRef.jobs.get(hookRes.json.microJobId)!;
      assert.equal(createdJob.title, 'ZiniPay Micro Job Scenario5TabClosed');
      assert.equal(createdJob.paymentStatus, 'paid_via_zinipay');
      assert.equal(createdJob.status, 'pending');
      assert.equal(adapterRef.pendingDrafts.get(invoiceId)?.status, 'finalized');
    });

    await check('ZiniPay 6: Webhook arrives BEFORE browser return — zero duplicate job', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario6HookFirst'),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });

      const jobsBefore = adapterRef.jobs.size;
      const hookRes = await api('POST', '/api/zinipay/webhook', { body: { invoice_id: invoiceId } });
      assert.equal(hookRes.status, 200);
      assert.equal(hookRes.json.microJobFinalized, true);
      const firstJobId = hookRes.json.microJobId;

      const browserRes = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId },
      });
      assert.equal(browserRes.status, 200);
      assert.equal(browserRes.json.ok, true);
      assert.equal(browserRes.json.alreadySubmitted, true);
      assert.equal(browserRes.json.job.jobId, firstJobId);
      assert.equal(adapterRef.jobs.size, jobsBefore + 1);
    });

    await check('ZiniPay 7: Browser return arrives BEFORE webhook — zero duplicate job', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario7BrowserFirst'),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });

      const jobsBefore = adapterRef.jobs.size;
      const browserRes = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId },
      });
      assert.equal(browserRes.status, 201);
      const firstJobId = browserRes.json.job.jobId;

      const hookRes = await api('POST', '/api/zinipay/webhook', { body: { invoice_id: invoiceId } });
      assert.equal(hookRes.status, 200);
      assert.equal(hookRes.json.microJobFinalized, true);
      assert.equal(hookRes.json.microJobAlreadySubmitted, true);
      assert.equal(hookRes.json.microJobId, firstJobId);
      assert.equal(adapterRef.jobs.size, jobsBefore + 1);
    });

    await check('ZiniPay 8: Duplicate webhook calls are strictly idempotent', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario8DupHook'),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });

      const jobsBefore = adapterRef.jobs.size;
      const h1 = await api('POST', '/api/zinipay/webhook', { body: { invoice_id: invoiceId } });
      const h2 = await api('POST', '/api/zinipay/webhook', { body: { invoice_id: invoiceId } });
      const h3 = await api('POST', '/api/zinipay/webhook', { body: { invoice_id: invoiceId } });
      assert.equal(h1.json.microJobId, h2.json.microJobId);
      assert.equal(h2.json.microJobId, h3.json.microJobId);
      assert.equal(h2.json.microJobAlreadySubmitted, true);
      assert.equal(adapterRef.jobs.size, jobsBefore + 1);
    });

    await check('ZiniPay 9: Duplicate client verify-and-submit requests are strictly idempotent', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario9DupVerify'),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });

      const jobsBefore = adapterRef.jobs.size;
      const v1 = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId },
      });
      const v2 = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId },
      });
      assert.equal(v1.json.job.jobId, v2.json.job.jobId);
      assert.equal(v2.json.alreadySubmitted, true);
      assert.equal(adapterRef.jobs.size, jobsBefore + 1);
    });

    await check('ZiniPay 10: Owner mismatch rejected with 403 INVOICE_OWNER_MISMATCH', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario10Owner'),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });

      const hijack = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_2',
        body: { invoiceId },
      });
      assert.equal(hijack.status, 403);
      assert.equal(hijack.json.errorCode, 'INVOICE_OWNER_MISMATCH');
    });

    await check('ZiniPay 11: Amount mismatch rejected with 400 PAYMENT_AMOUNT_MISMATCH', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('Scenario11Amount', 100, 1, 98),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });

      const tampered = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: {
          invoiceId,
          ...makeJobPayload('Scenario11Amount', 500, 5, 98),
        },
      });
      assert.equal(tampered.status, 400);
      assert.equal(tampered.json.errorCode, 'PAYMENT_AMOUNT_MISMATCH');
    });

    await check('ZiniPay 12: Invoice purpose mismatch rejected with 400 INVOICE_PURPOSE_MISMATCH', async () => {
      const wrongPurposeInvId = 'ZINI-SBX-DEPOSIT-ONLY-999';
      const now = new Date().toISOString();
      await zinipayStore.saveNewInvoice({
        invoiceId: wrongPurposeInvId,
        paymentRef: 'DEP-999',
        userId: 'reseller_1',
        userName: 'Reseller One',
        userEmail: 'reseller1@example.com',
        purpose: 'wallet_deposit',
        amountBdt: 100,
        verifiedAmountBdt: 100,
        preferredMethod: 'bkash',
        status: 'COMPLETED',
        mode: 'sandbox',
        paymentUrl: 'http://localhost/sbx',
        metadata: {
          paymentRef: 'DEP-999',
          userId: 'reseller_1',
          userEmail: 'reseller1@example.com',
          userName: 'Reseller One',
          purpose: 'wallet_deposit',
          expectedAmountBdt: 100,
        },
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 1,
        verifiedAt: now,
        createdAt: now,
        updatedAt: now,
      });

      const wrongPurpose = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId: wrongPurposeInvId },
      });
      assert.equal(wrongPurpose.status, 400);
      assert.equal(wrongPurpose.json.errorCode, 'INVOICE_PURPOSE_MISMATCH');
    });

    // =========================================================================
    // SECTION B — CLOUD SCHEDULER ENDPOINT AUTH, PAGINATION & CONCURRENCY
    // =========================================================================

    await check('Scheduler 1: Fails closed (503) when neither OIDC nor internal secret is configured', async () => {
      const res = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        body: {},
      });
      assert.equal(res.status, 503);
      assert.equal(res.json.errorCode, 'SCHEDULER_AUTH_NOT_CONFIGURED');
    });

    process.env.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL =
      'microjob-scheduler@imagined-garden-1ggh3.iam.gserviceaccount.com';
    process.env.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE = 'https://alfatiha.example.com';
    process.env.MICRO_JOB_SCHEDULER_SECRET = 'super-strong-test-scheduler-secret-2026';

    await check('Scheduler 2: Rejects unauthenticated (401), invalid secret (403), invalid OIDC (401), wrong OIDC email (403), wrong OIDC audience (403)', async () => {
      const unauth = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', { body: {} });
      assert.equal(unauth.status, 401);

      const badSecret = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        headers: { 'X-MicroJob-Scheduler-Secret': 'wrong-secret-value-12345678901234' },
        body: {},
      });
      assert.equal(badSecret.status, 403);

      const badOidc = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        token: 'INVALID_SIGNATURE_TOKEN',
        body: {},
      });
      assert.equal(badOidc.status, 401);

      const wrongEmail = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        token: 'WRONG_EMAIL_OIDC_TOKEN',
        body: {},
      });
      assert.equal(wrongEmail.status, 403);
      assert.equal(wrongEmail.json.errorCode, 'SCHEDULER_OIDC_IDENTITY_MISMATCH');

      const wrongAud = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        token: 'WRONG_AUDIENCE_OIDC_TOKEN',
        body: {},
      });
      assert.equal(wrongAud.status, 403);
      assert.equal(wrongAud.json.errorCode, 'SCHEDULER_OIDC_AUDIENCE_MISMATCH');
    });

    await check('Scheduler 3: Accepts verified Google OIDC JWT & timing-safe internal secret; human Super Admin route preserved', async () => {
      const oidcRes = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        token: 'VALID_OIDC_TOKEN',
        body: { limit: 10 },
      });
      assert.equal(oidcRes.status, 200);
      assert.equal(oidcRes.json.ok, true);
      assert.equal(oidcRes.json.authMode, 'google_oidc');

      const secretRes = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        headers: { 'X-MicroJob-Scheduler-Secret': 'super-strong-test-scheduler-secret-2026' },
        body: { limit: 10 },
      });
      assert.equal(secretRes.status, 200);
      assert.equal(secretRes.json.ok, true);
      assert.equal(secretRes.json.authMode, 'internal_secret');

      const regularOnAdminRoute = await api('POST', '/api/admin/micro-jobs/run-auto-approval', {
        token: 'TOKEN_OWNER_1',
        body: {},
      });
      assert.equal(regularOnAdminRoute.status, 403);

      const superAdminOnAdminRoute = await api('POST', '/api/admin/micro-jobs/run-auto-approval', {
        token: 'TOKEN_SUPER_ADMIN',
        body: {},
      });
      assert.equal(superAdminOnAdminRoute.status, 200);
      assert.equal(superAdminOnAdminRoute.json.ok, true);
    });

    await check('Scheduler 4: Indexed due-only pagination across bounded batches + concurrency safety + zero double credit', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('SchedulerBatchJob', 100, 10, 5),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });
      const submitted = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId },
      });
      const jobId = submitted.json.job.jobId;

      const approveJobRes = await api('POST', `/api/admin/micro-jobs/${jobId}/approve`, {
        token: 'TOKEN_SUPER_ADMIN',
        body: {},
      });
      assert.equal(approveJobRes.status, 200);

      const workerTokens = [
        'TOKEN_SCHED_W1',
        'TOKEN_SCHED_W2',
        'TOKEN_SCHED_W3',
        'TOKEN_SCHED_W4',
        'TOKEN_SCHED_W5',
      ];
      const claimIds: string[] = [];
      for (let i = 0; i < workerTokens.length; i += 1) {
        const sub = await api('POST', `/api/micro-jobs/${jobId}/claim-and-submit-proof`, {
          token: workerTokens[i],
          body: {
            workerName: `Worker ${i + 1}`,
            proofText: `Valid proof submission number ${i + 1}`,
            proofUrl: `https://example.com/proof-${i + 1}`,
            proofImageUrl: TINY_PNG,
          },
        });
        assert.equal(sub.status, 201, `Submit proof failed: ${JSON.stringify(sub.json)}`);
        claimIds.push(sub.json.claim.claimId);
      }

      const baseSubmittedMs = Date.parse('2026-11-20T01:00:00.000Z');
      const baseDueMs = baseSubmittedMs + 24 * 60 * 60 * 1000;
      for (let i = 0; i < 4; i += 1) {
        const cl = adapterRef.claims.get(claimIds[i])!;
        cl.submittedAt = new Date(baseSubmittedMs + i * 60_000).toISOString();
        cl.autoApproveAt = new Date(baseDueMs + i * 60_000).toISOString();
      }
      adapterRef.claims.get(claimIds[4])!.submittedAt = '2026-11-24T00:00:00.000Z';
      adapterRef.claims.get(claimIds[4])!.autoApproveAt = '2026-11-25T00:00:00.000Z';

      // Concurrency check: Owner manually rejects claimIds[1] BEFORE scheduler runs
      const rejRes = await api('POST', `/api/micro-jobs/owner/submissions/${claimIds[1]}/reject`, {
        token: 'TOKEN_OWNER_1',
        body: { reason: 'Screenshot did not show username clearly' },
      });
      assert.equal(rejRes.status, 200);
      assert.equal(adapterRef.claims.get(claimIds[1])!.status, 'rejected');

      // Batch 1: limit = 2 -> processes first 2 due claims (claimIds[0], claimIds[2]) and reports hasMore = true
      const sweep1 = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        token: 'VALID_OIDC_TOKEN',
        body: { limit: 2, nowIso: '2026-11-21T05:00:00.000Z' },
      });
      assert.equal(sweep1.status, 200);
      assert.equal(sweep1.json.approvedCount, 2);
      assert.equal(sweep1.json.paidCount, 2);
      assert.equal(sweep1.json.hasMore, true);
      assert.ok(sweep1.json.nextCursor);

      // Batch 2: resume with nextCursor -> processes remaining 1 due claim (claimIds[3]) and reports hasMore = false
      const sweep2 = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        token: 'VALID_OIDC_TOKEN',
        body: { limit: 2, cursorClaimId: sweep1.json.nextCursor, nowIso: '2026-11-21T05:00:00.000Z' },
      });
      assert.equal(sweep2.status, 200);
      assert.equal(sweep2.json.approvedCount, 1);
      assert.equal(sweep2.json.paidCount, 1);
      assert.equal(sweep2.json.hasMore, false);

      assert.equal(adapterRef.claims.get(claimIds[1])!.status, 'rejected');
      assert.equal(payoutAdapter.wallets.has('sched_w2'), false);
      assert.equal(adapterRef.claims.get(claimIds[4])!.status, 'submitted_pending_verification');

      const sweep3 = await api('POST', '/api/internal/cron/micro-jobs-auto-approval', {
        token: 'VALID_OIDC_TOKEN',
        body: { limit: 50, nowIso: '2026-11-21T05:00:00.000Z' },
      });
      assert.equal(sweep3.status, 200);
      assert.equal(sweep3.json.approvedCount, 0);
      assert.equal(sweep3.json.paidCount, 0);

      for (const paidUid of ['sched_w1', 'sched_w3', 'sched_w4']) {
        const w = payoutAdapter.wallets.get(paidUid)!;
        assert.equal(w.availableBalanceBdt, 10);
        assert.equal(w.totalCreditedEarningsBdt, 10);
        assert.equal(w.currency, 'BDT');
        assert.equal(w.hasWalletDocument, true);
      }
      assert.equal(adapterRef.jobs.get(jobId)!.paidOutPoisha, 3000);
    });

    // =========================================================================
    // SECTION C — PAYOUT FUNDING GATE & CRASH-AFTER-CREDIT RECOVERY
    // =========================================================================

    await check('Payout Safety 1: Unfunded manual verification job blocks worker wallet payout cleanly', async () => {
      const subManual = await api('POST', '/api/micro-jobs/submit', {
        token: 'TOKEN_OWNER_1',
        body: {
          ...makeJobPayload('UnfundedManualJob', 100, 10, 5),
          idempotencyKey: 'manual_unfunded_test_1',
        },
      });
      assert.equal(subManual.status, 201);
      const manualJobId = subManual.json.job.jobId;

      await api('POST', `/api/admin/micro-jobs/${manualJobId}/approve`, {
        token: 'TOKEN_SUPER_ADMIN',
        body: {},
      });

      const subProof = await api('POST', `/api/micro-jobs/${manualJobId}/claim-and-submit-proof`, {
        token: 'TOKEN_WORKER_1',
        body: {
          workerName: 'Worker One',
          proofText: 'Completed manual job proof',
          proofImageUrl: TINY_PNG,
        },
      });
      assert.equal(subProof.status, 201);
      const claimId = subProof.json.claim.claimId;

      const ownerApprove = await api('POST', `/api/micro-jobs/owner/submissions/${claimId}/approve`, {
        token: 'TOKEN_OWNER_1',
        body: {},
      });
      assert.equal(ownerApprove.status, 200);
      assert.equal(ownerApprove.json.submission.status, 'verified_pending_payout');
      assert.equal(ownerApprove.json.submission.payoutStatus, 'payout_failed_retry_required');
      assert.equal(payoutAdapter.wallets.has('worker_1'), false);
    });

    await check('Payout Safety 2: Crash after wallet credit recovers cleanly on retry without double credit', async () => {
      const created = await api('POST', '/api/micro-jobs/payment/create-invoice', {
        token: 'TOKEN_OWNER_1',
        body: makeJobPayload('CrashRecoveryJob', 100, 20, 2),
      });
      const invoiceId = created.json.invoiceId;
      await api('POST', '/api/zinipay/sandbox-complete', {
        body: { invoice_id: invoiceId, outcome: 'COMPLETED', payment_method: 'bkash' },
      });
      const submitted = await api('POST', '/api/micro-jobs/payment/verify-and-submit', {
        token: 'TOKEN_OWNER_1',
        body: { invoiceId },
      });
      const jobId = submitted.json.job.jobId;
      await api('POST', `/api/admin/micro-jobs/${jobId}/approve`, {
        token: 'TOKEN_SUPER_ADMIN',
        body: {},
      });

      const proof = await api('POST', `/api/micro-jobs/${jobId}/claim-and-submit-proof`, {
        token: 'TOKEN_WORKER_CRASH',
        body: { workerName: 'Crash Worker', proofText: 'Valid crash test proof', proofImageUrl: TINY_PNG },
      });
      assert.equal(proof.status, 201);
      const claimId = proof.json.claim.claimId;

      payoutAdapter.simulateCrashAfterNextCredit = true;
      const ownerApprove = await api('POST', `/api/micro-jobs/owner/submissions/${claimId}/approve`, {
        token: 'TOKEN_OWNER_1',
        body: {},
      });
      assert.equal(ownerApprove.status, 200);
      assert.equal(ownerApprove.json.submission.status, 'verified_pending_payout');
      assert.equal(ownerApprove.json.submission.payoutStatus, 'payout_failed_retry_required');
      assert.equal(payoutAdapter.wallets.get('worker_crash_mem')!.availableBalanceBdt, 20);

      const retry = await api('POST', `/api/admin/micro-job-claims/${claimId}/resolve-payout`, {
        token: 'TOKEN_SUPER_ADMIN',
        body: {},
      });
      assert.equal(retry.status, 200);
      assert.equal(retry.json.claim.status, 'paid');
      assert.equal(retry.json.claim.payoutStatus, 'paid');
      assert.equal(payoutAdapter.wallets.get('worker_crash_mem')!.availableBalanceBdt, 20);
      assert.equal(adapterRef.jobs.get(jobId)!.paidOutPoisha, 2000);
    });

    console.log(`\nALL ${passed} PHASE 1 REMEDIATION INTEGRATION SCENARIOS PASSED!`);
  } finally {
    process.env.FIREBASE_AUTH_EMULATOR_HOST = prevEnv.FIREBASE_AUTH_EMULATOR_HOST;
    process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED = prevEnv.MICRO_JOB_AUTO_PAYOUTS_ENABLED;
    process.env.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL = prevEnv.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL;
    process.env.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE = prevEnv.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE;
    process.env.MICRO_JOB_SCHEDULER_SECRET = prevEnv.MICRO_JOB_SCHEDULER_SECRET;
    await new Promise<void>((resolve) => serverHandle.server.close(() => resolve()));
    await new Promise<void>((resolve) => mockAuthServer.close(() => resolve()));
  }
}

run().catch((err) => {
  console.error('PHASE 1 REMEDIATION TEST SUITE FAILED:', err);
  process.exit(1);
});

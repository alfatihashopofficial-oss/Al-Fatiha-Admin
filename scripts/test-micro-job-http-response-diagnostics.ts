/**
 * Micro Job HTTP 200 Unexpected Response, HTTP 403/503 Diagnostics & Pagination Contract Suite
 *
 * Strictly LOCAL & RAM-only (ZERO live Firebase/Firestore traffic, ZERO deployments, ZERO payouts).
 * Covers all 11 required diagnostic & pagination scenarios across both:
 *   - Client parser (`parseMicroJobApiResponse` & `fetchMicroJobJsonSafe` in src/services/microJobService.ts)
 *   - Express backend endpoints (`/api/micro-jobs/public`, `/api/micro-jobs/my`,
 *     `/api/micro-jobs/notifications`, `/api/micro-jobs/owner/submissions`,
 *     `/api/admin/micro-jobs`, `/api/admin/micro-job-claims`)
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from '../server.ts';
import {
  createInMemoryMicroJobAdapter,
  type MicroJobStoreAdapter,
} from '../src/server/microJobStore.ts';
import {
  fetchMicroJobJsonSafe,
  parseMicroJobApiResponse,
} from '../src/services/microJobService.ts';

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
  const prevAuthEmulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const prevAutoPayouts = process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED;
  delete process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED;

  // =========================================================================
  // PART A — Client Parser & Fetch Diagnostics (Mocked HTTP Responses)
  // =========================================================================

  await check('1. Client parser: HTTP 200 + valid JSON ({ ok: true } and { success: true }) succeeds with strict schema', async () => {
    const res = new Response(
      JSON.stringify({
        ok: true,
        jobs: [{ jobId: 'MJ-1', numericJobId: 100001, title: 'Follow Page' }],
        nextCursor: 'abc123',
        hasMore: true,
      }),
      { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } }
    );
    const parsed = await parseMicroJobApiResponse(res, '/api/micro-jobs/public');
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.ok, true);
    assert.equal(Array.isArray(parsed.body.jobs), true);
    assert.equal(parsed.body.jobs.length, 1);
    assert.equal(parsed.body.nextCursor, 'abc123');
    assert.equal(parsed.body.hasMore, true);

    const successStyleRes = new Response(
      JSON.stringify({
        success: true,
        jobs: [{ jobId: 'MJ-2', numericJobId: 100002, title: 'Like Video' }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
    const parsedSuccessStyle = await parseMicroJobApiResponse(
      successStyleRes,
      '/api/micro-jobs/public'
    );
    assert.equal(parsedSuccessStyle.status, 200);
    assert.equal(parsedSuccessStyle.body.ok, true);
    assert.equal(parsedSuccessStyle.body.success, true);
    assert.equal(parsedSuccessStyle.body.jobs.length, 1);
  });

  await check('2. Client parser: HTTP 200 + HTML (SPA/proxy fallback) fails cleanly with NON_JSON_HTML_RESPONSE', async () => {
    const htmlRes = new Response('<!DOCTYPE html><html><body><div id="root"></div></body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    const parsed = await parseMicroJobApiResponse(htmlRes, '/api/micro-jobs/public');
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.ok, false);
    assert.equal(parsed.body.errorCode, 'NON_JSON_HTML_RESPONSE');
    assert.match(String(parsed.body.messageBn), /HTML/);

    // Verify GET HTML warmup single-retry recovers if 2nd response is valid JSON
    const origFetch = globalThis.fetch;
    let callCount = 0;
    globalThis.fetch = (async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response('<html><body>Warming up...</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      return new Response(JSON.stringify({ ok: true, jobs: [], nextCursor: '', hasMore: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    try {
      const recovered = await fetchMicroJobJsonSafe('/api/micro-jobs/public', { method: 'GET' });
      assert.equal(callCount, 2, 'GET should retry once on transient text/html');
      assert.equal(recovered.body.ok, true);
      assert.deepEqual(recovered.body.jobs, []);
    } finally {
      globalThis.fetch = origFetch;
    }

    // Verify persistent HTML after retry STILL fails cleanly (never treated as success)
    let persistentCalls = 0;
    globalThis.fetch = (async () => {
      persistentCalls += 1;
      return new Response('<!doctype html><html><body>SPA Index</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }) as typeof fetch;
    try {
      const failedHtml = await fetchMicroJobJsonSafe('/api/micro-jobs/public', { method: 'GET' });
      assert.equal(persistentCalls, 2);
      assert.equal(failedHtml.body.ok, false);
      assert.equal(failedHtml.body.errorCode, 'NON_JSON_HTML_RESPONSE');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await check('3. Client parser: HTTP 200 + empty body fails cleanly with EMPTY_RESPONSE_BODY', async () => {
    const emptyRes = new Response('', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    const parsed = await parseMicroJobApiResponse(emptyRes, '/api/micro-jobs/public');
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.ok, false);
    assert.equal(parsed.body.errorCode, 'EMPTY_RESPONSE_BODY');
  });

  await check('4. Client parser: HTTP 200 + malformed JSON fails cleanly with MALFORMED_JSON_RESPONSE', async () => {
    const badJsonRes = new Response('{"ok": true, "jobs": [', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    const parsed = await parseMicroJobApiResponse(badJsonRes, '/api/micro-jobs/public');
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.ok, false);
    assert.equal(parsed.body.errorCode, 'MALFORMED_JSON_RESPONSE');
  });

  await check('5. Client parser: HTTP 200 + unexpected JSON schema (array or missing boolean ok) fails with UNEXPECTED_RESPONSE_SCHEMA', async () => {
    const arrayRes = new Response('[]', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    const parsedArr = await parseMicroJobApiResponse(arrayRes, '/api/micro-jobs/public');
    assert.equal(parsedArr.body.ok, false);
    assert.equal(parsedArr.body.errorCode, 'UNEXPECTED_RESPONSE_SCHEMA');

    const missingOkRes = new Response(JSON.stringify({ jobs: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    const parsedMissingOk = await parseMicroJobApiResponse(missingOkRes, '/api/micro-jobs/public');
    assert.equal(parsedMissingOk.body.ok, false);
    assert.equal(parsedMissingOk.body.errorCode, 'UNEXPECTED_RESPONSE_SCHEMA');
  });

  await check('6. Client parser: HTTP 401, 403, 503 status responses produce accurate diagnostic codes', async () => {
    const r401 = await parseMicroJobApiResponse(
      new Response(JSON.stringify({ ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'লগইন করুন।' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
      '/api/micro-jobs/my'
    );
    assert.equal(r401.status, 401);
    assert.equal(r401.body.ok, false);
    assert.equal(r401.body.errorCode, 'UNAUTHORIZED');

    const r403 = await parseMicroJobApiResponse(
      new Response(
        JSON.stringify({ ok: false, errorCode: 'FORBIDDEN_SUPER_ADMIN_ONLY', messageBn: 'শুধু সুপার অ্যাডমিন।' }),
        { status: 403, headers: { 'content-type': 'application/json' } }
      ),
      '/api/admin/micro-jobs'
    );
    assert.equal(r403.status, 403);
    assert.equal(r403.body.ok, false);
    assert.equal(r403.body.errorCode, 'FORBIDDEN_SUPER_ADMIN_ONLY');

    const r503Empty = await parseMicroJobApiResponse(new Response('', { status: 503 }), '/api/micro-jobs/public');
    assert.equal(r503Empty.status, 503);
    assert.equal(r503Empty.body.ok, false);
    assert.equal(r503Empty.body.errorCode, 'SERVICE_UNAVAILABLE');
  });

  // =========================================================================
  // PART B — Full Local Express API Contract & Security Verification
  // =========================================================================

  const TOKEN_MAP: Record<string, { localId: string; email: string; emailVerified: boolean }> = {
    TOKEN_RESELLER: { localId: 'reseller_diag_1', email: 'reseller_diag_1@example.com', emailVerified: true },
    TOKEN_WORKER: { localId: 'worker_diag_1', email: 'worker_diag_1@example.com', emailVerified: true },
    TOKEN_SUPER_ADMIN: { localId: 'super_admin_diag', email: 'smhasibur01324@gmail.com', emailVerified: true },
  };

  const mockAuthServer = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url?.includes('accounts:lookup')) {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        const parsed = JSON.parse(raw || '{}');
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
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => mockAuthServer.listen(0, '127.0.0.1', resolve));
  const mockAuthPort = (mockAuthServer.address() as any).port;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = `127.0.0.1:${mockAuthPort}`;

  const memAdapter = createInMemoryMicroJobAdapter();
  let injectedPublicError: { errorCode: string; errorMessage: string } | null = null;
  let injectedOwnerSubmissions503 = false;

  const wrappedAdapter: MicroJobStoreAdapter = {
    ...memAdapter,
    async listPublicApprovedJobs(idToken, pagination) {
      if (injectedPublicError) {
        return {
          ok: false,
          jobs: [],
          errorCode: injectedPublicError.errorCode,
          errorMessage: injectedPublicError.errorMessage,
        };
      }
      return memAdapter.listPublicApprovedJobs(idToken, pagination);
    },
    async listClaimsByResellerUid(resellerUid, idToken, pagination) {
      if (injectedOwnerSubmissions503) {
        return {
          ok: false,
          status: 503,
          claims: [],
          errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
          errorMessage: 'TRUSTED_SERVER_IAM_REQUIRED',
        };
      }
      return memAdapter.listClaimsByResellerUid!(resellerUid, idToken, pagination);
    },
  };

  const { server } = await startServer({
    port: 0,
    skipVite: true,
    microJobAdapter: wrappedAdapter,
    lookupAdminsDoc: async () => null,
  });
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await check('7. Empty public jobs returns HTTP 200 JSON with jobs:[], nextCursor:"", hasMore:false & no-store header', async () => {
      const res = await fetch(`${baseUrl}/api/micro-jobs/public`, {
        headers: { Accept: 'application/json' },
      });
      assert.equal(res.status, 200);
      assert.match(String(res.headers.get('content-type')), /application\/json/i);
      assert.match(String(res.headers.get('cache-control')), /no-store/i);
      const parsed = await parseMicroJobApiResponse(res, '/api/micro-jobs/public');
      assert.equal(parsed.body.ok, true);
      assert.deepEqual(parsed.body.jobs, []);
      assert.equal(parsed.body.nextCursor, '');
      assert.equal(parsed.body.hasMore, false);
    });

    await check('8. HTTP 401 on protected Micro Job routes without token (/my, /notifications, /owner/submissions)', async () => {
      for (const ep of [
        '/api/micro-jobs/my',
        '/api/micro-jobs/notifications',
        '/api/micro-jobs/owner/submissions',
      ]) {
        const res = await fetch(`${baseUrl}${ep}`, { headers: { Accept: 'application/json' } });
        assert.equal(res.status, 401, `${ep} must return 401`);
        assert.match(String(res.headers.get('content-type')), /application\/json/i);
        const parsed = await parseMicroJobApiResponse(res, ep);
        assert.equal(parsed.body.ok, false);
        assert.equal(parsed.body.errorCode, 'UNAUTHORIZED');
      }
    });

    await check('9. HTTP 403 security preserved: non-Super-Admin rejected on /api/admin/micro-jobs with structured server log & Firestore PERMISSION_DENIED maps to 403', async () => {
      const capturedWarnings: string[] = [];
      const origWarn = console.warn;
      console.warn = (...args: any[]) => {
        capturedWarnings.push(args.map((a) => String(a)).join(' '));
      };
      try {
        const adminRes = await fetch(`${baseUrl}/api/admin/micro-jobs`, {
          headers: { Accept: 'application/json', Authorization: 'Bearer TOKEN_RESELLER' },
        });
        assert.equal(adminRes.status, 403);
        const adminParsed = await parseMicroJobApiResponse(adminRes, '/api/admin/micro-jobs');
        assert.equal(adminParsed.body.ok, false);
        assert.equal(adminParsed.body.errorCode, 'FORBIDDEN_SUPER_ADMIN_ONLY');
        assert.ok(
          capturedWarnings.some(
            (line) =>
              line.includes('[MicroJobAuth403]') &&
              line.includes('gate=verifySuperAdminRequest') &&
              !line.includes('TOKEN_RESELLER')
          ),
          'HTTP 403 must emit structured [MicroJobAuth403] server diagnostic log without leaking bearer token'
        );

        injectedPublicError = {
          errorCode: 'PERMISSION_DENIED',
          errorMessage: 'Missing or insufficient permissions.',
        };
        try {
          const permRes = await fetch(`${baseUrl}/api/micro-jobs/public?refresh=1`, {
            headers: { Accept: 'application/json' },
          });
          assert.equal(permRes.status, 403);
          const permParsed = await parseMicroJobApiResponse(permRes, '/api/micro-jobs/public');
          assert.equal(permParsed.body.ok, false);
          assert.equal(permParsed.body.errorCode, 'PERMISSION_DENIED');
          assert.ok(
            capturedWarnings.some(
              (line) =>
                line.includes('[MicroJobAuth403]') &&
                line.includes('gate=firestore_security_rules_or_iam')
            ),
            'Firestore PERMISSION_DENIED 403 must log gate=firestore_security_rules_or_iam'
          );
        } finally {
          injectedPublicError = null;
        }
      } finally {
        console.warn = origWarn;
      }
    });

    await check('10. HTTP 503 backend unavailable & HTTP 429 quota classification accurately distinguished', async () => {
      // Simulate Firestore HTTP_429 -> must return 429 QUOTA_EXCEEDED (NOT misclassified as 503!)
      injectedPublicError = { errorCode: 'HTTP_429', errorMessage: 'Firestore HTTP 429' };
      try {
        const qRes = await fetch(`${baseUrl}/api/micro-jobs/public?refresh=1`, {
          headers: { Accept: 'application/json' },
        });
        assert.equal(qRes.status, 429);
        const qParsed = await parseMicroJobApiResponse(qRes, '/api/micro-jobs/public');
        assert.equal(qParsed.body.ok, false);
        assert.equal(qParsed.body.errorCode, 'QUOTA_EXCEEDED');
      } finally {
        injectedPublicError = null;
      }

      // Simulate backend outage -> must return 503
      injectedPublicError = { errorCode: 'REST_QUERY_FAILED', errorMessage: 'Upstream unreachable' };
      try {
        const outRes = await fetch(`${baseUrl}/api/micro-jobs/public?refresh=1`, {
          headers: { Accept: 'application/json' },
        });
        assert.equal(outRes.status, 503);
        const outParsed = await parseMicroJobApiResponse(outRes, '/api/micro-jobs/public');
        assert.equal(outParsed.body.ok, false);
        assert.equal(outParsed.body.errorCode, 'REST_QUERY_FAILED');
      } finally {
        injectedPublicError = null;
      }

      // Simulate missing Admin SDK IAM on owner submissions -> must return 503 TRUSTED_SERVER_IAM_REQUIRED
      injectedOwnerSubmissions503 = true;
      try {
        const iamRes = await fetch(`${baseUrl}/api/micro-jobs/owner/submissions`, {
          headers: { Accept: 'application/json', Authorization: 'Bearer TOKEN_RESELLER' },
        });
        assert.equal(iamRes.status, 503);
        const iamParsed = await parseMicroJobApiResponse(iamRes, '/api/micro-jobs/owner/submissions');
        assert.equal(iamParsed.body.ok, false);
        assert.equal(iamParsed.body.errorCode, 'TRUSTED_SERVER_IAM_REQUIRED');
      } finally {
        injectedOwnerSubmissions503 = false;
      }
    });

    // Seed 3 approved public jobs + 1 worker proof submission for pagination & authenticated reseller checks
    const createdJobIds: string[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const submitRes = await fetch(`${baseUrl}/api/micro-jobs/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: 'Bearer TOKEN_RESELLER',
        },
        body: JSON.stringify({
          title: `Micro Job Pagination Item ${i}`,
          descriptionHtml: `<p>Complete step ${i} cleanly.</p>`,
          jobLink: `https://example.com/task-${i}`,
          proofInstructions: 'Upload screenshot',
          imageUrl:
            'https://storage.googleapis.com/imagined-garden-1ggh3.firebasestorage.app/micro_job_covers/reseller_diag_1/cover.webp',
          totalBudgetBdt: '100',
          rewardPerTaskBdt: '10',
          jobLimit: 5,
          termsAccepted: true,
          idempotencyKey: `diag_idem_job_${i}`,
        }),
      });
      const submitBody = await submitRes.json();
      assert.equal(submitRes.status, 201);
      assert.equal(submitBody.ok, true);
      const jobId = submitBody.job.jobId;
      createdJobIds.push(jobId);

      // Slight delay so publishedAt timestamps are strictly ordered
      await new Promise((r) => setTimeout(r, 15));

      const appRes = await fetch(`${baseUrl}/api/admin/micro-jobs/${encodeURIComponent(jobId)}/approve`, {
        method: 'POST',
        headers: { Accept: 'application/json', Authorization: 'Bearer TOKEN_SUPER_ADMIN' },
      });
      const appBody = await appRes.json();
      assert.equal(appRes.status, 200);
      assert.equal(appBody.ok, true);
    }

    // Worker submits proof on first job
    const proofRes = await fetch(
      `${baseUrl}/api/micro-jobs/${encodeURIComponent(createdJobIds[0])}/claim-and-submit-proof`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: 'Bearer TOKEN_WORKER',
        },
        body: JSON.stringify({
          workerName: 'Diag Worker',
          proofText: 'Task completed and verified screenshot attached.',
        }),
      }
    );
    const proofBody = await proofRes.json();
    assert.equal(proofRes.status, 201);
    assert.equal(proofBody.ok, true);

    await check('11. Pagination response with nextCursor + fetching page 2 returns exact non-overlapping pages', async () => {
      const p1Res = await fetch(`${baseUrl}/api/micro-jobs/public?limit=2&refresh=1`, {
        headers: { Accept: 'application/json' },
      });
      assert.equal(p1Res.status, 200);
      const p1 = await parseMicroJobApiResponse(p1Res, '/api/micro-jobs/public');
      assert.equal(p1.body.ok, true);
      assert.equal(p1.body.jobs.length, 2);
      assert.equal(p1.body.hasMore, true);
      assert.ok(p1.body.nextCursor.length > 5, 'Page 1 must return non-empty nextCursor');

      const p2Res = await fetch(
        `${baseUrl}/api/micro-jobs/public?limit=2&cursor=${encodeURIComponent(p1.body.nextCursor)}`,
        { headers: { Accept: 'application/json' } }
      );
      assert.equal(p2Res.status, 200);
      const p2 = await parseMicroJobApiResponse(p2Res, '/api/micro-jobs/public');
      assert.equal(p2.body.ok, true);
      assert.equal(p2.body.jobs.length, 1);
      assert.equal(p2.body.hasMore, false);
      assert.equal(p2.body.nextCursor, '');

      const allIds = new Set([...p1.body.jobs, ...p2.body.jobs].map((j: any) => j.jobId));
      assert.equal(allIds.size, 3, 'All 3 jobs returned across 2 pages with zero duplicates');
    });

    await check('12. Invalid pagination cursor rejected with HTTP 400 INVALID_PAGINATION_CURSOR across all GET endpoints', async () => {
      const cases: Array<{ path: string; token?: string }> = [
        { path: '/api/micro-jobs/public?limit=2&cursor=!!!invalid_cursor!!!' },
        { path: '/api/micro-jobs/my?limit=2&cursor=not_base64_json', token: 'TOKEN_RESELLER' },
        { path: '/api/micro-jobs/owner/submissions?limit=2&cursor=bad_cursor', token: 'TOKEN_RESELLER' },
        { path: '/api/micro-jobs/notifications?limit=2&cursor=bad_cursor', token: 'TOKEN_RESELLER' },
        { path: '/api/admin/micro-jobs?limit=2&cursor=bad_cursor', token: 'TOKEN_SUPER_ADMIN' },
        { path: '/api/admin/micro-job-claims?limit=2&cursor=bad_cursor', token: 'TOKEN_SUPER_ADMIN' },
      ];
      for (const tc of cases) {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (tc.token) headers.Authorization = `Bearer ${tc.token}`;
        const res = await fetch(`${baseUrl}${tc.path}`, { headers });
        assert.equal(res.status, 400, `${tc.path} must return HTTP 400`);
        const parsed = await parseMicroJobApiResponse(res, tc.path);
        assert.equal(parsed.body.ok, false);
        assert.equal(parsed.body.errorCode, 'INVALID_PAGINATION_CURSOR');
      }
    });

    await check('13. Valid authenticated reseller & worker flows (/my, /owner/submissions, /notifications) return valid JSON contracts', async () => {
      // Reseller /my (posted jobs)
      const myOwnerRes = await fetch(`${baseUrl}/api/micro-jobs/my?refresh=1`, {
        headers: { Accept: 'application/json', Authorization: 'Bearer TOKEN_RESELLER' },
      });
      assert.equal(myOwnerRes.status, 200);
      const myOwner = await parseMicroJobApiResponse(myOwnerRes, '/api/micro-jobs/my');
      assert.equal(myOwner.body.ok, true);
      assert.equal(myOwner.body.jobs.length, 3);
      assert.equal(Array.isArray(myOwner.body.claims), true);
      assert.equal(typeof myOwner.body.jobsNextCursor, 'string');
      assert.equal(typeof myOwner.body.jobsHasMore, 'boolean');

      // Worker /my (worker history)
      const myWorkerRes = await fetch(`${baseUrl}/api/micro-jobs/my?refresh=1`, {
        headers: { Accept: 'application/json', Authorization: 'Bearer TOKEN_WORKER' },
      });
      assert.equal(myWorkerRes.status, 200);
      const myWorker = await parseMicroJobApiResponse(myWorkerRes, '/api/micro-jobs/my');
      assert.equal(myWorker.body.ok, true);
      assert.equal(myWorker.body.claims.length, 1);

      // Owner submitted proofs queue (privacy-safe: zero workerEmail / raw workerUid)
      const queueRes = await fetch(`${baseUrl}/api/micro-jobs/owner/submissions`, {
        headers: { Accept: 'application/json', Authorization: 'Bearer TOKEN_RESELLER' },
      });
      assert.equal(queueRes.status, 200);
      const queue = await parseMicroJobApiResponse(queueRes, '/api/micro-jobs/owner/submissions');
      assert.equal(queue.body.ok, true);
      assert.equal(queue.body.submissions.length, 1);
      assert.equal((queue.body.submissions[0] as any).workerEmail, undefined);
      assert.equal((queue.body.submissions[0] as any).workerUid, undefined);
      assert.equal(typeof queue.body.nextCursor, 'string');
      assert.equal(typeof queue.body.hasMore, 'boolean');

      // Notifications
      const notifRes = await fetch(`${baseUrl}/api/micro-jobs/notifications`, {
        headers: { Accept: 'application/json', Authorization: 'Bearer TOKEN_RESELLER' },
      });
      assert.equal(notifRes.status, 200);
      const notif = await parseMicroJobApiResponse(notifRes, '/api/micro-jobs/notifications');
      assert.equal(notif.body.ok, true);
      assert.equal(Array.isArray(notif.body.notifications), true);
      assert.equal(typeof notif.body.unreadCount, 'number');
      assert.equal(typeof notif.body.nextCursor, 'string');
      assert.equal(typeof notif.body.hasMore, 'boolean');
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockAuthServer.close(() => resolve()));
    if (prevAuthEmulator === undefined) delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
    else process.env.FIREBASE_AUTH_EMULATOR_HOST = prevAuthEmulator;
    if (prevAutoPayouts !== undefined) process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED = prevAutoPayouts;
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

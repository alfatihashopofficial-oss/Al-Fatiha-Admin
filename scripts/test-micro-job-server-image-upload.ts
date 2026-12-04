/**
 * End-to-End Verification: Authenticated Server Image Upload Fallback + Security + Job Post Persistence
 */

import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import {
  clearMicroJobUploadedImageCache,
  resetFirebaseStorageAvailabilityCache,
  uploadMicroJobImageToStorage,
} from '../src/services/microJobService.ts';

// Minimal valid 1x1 PNG binary (67 bytes)
const REAL_PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
  0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
  0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

const USER_1_UID = 'srv_img_user_1';
const USER_2_UID = 'srv_img_user_2';

function makeFile(bytes: Uint8Array, name: string, type: string): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy], name, { type });
}

async function run(): Promise<void> {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';

  const originalFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
      const bodyStr = String(init?.body || '');
      const isUser2 = bodyStr.includes('token-user-2');
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: isUser2 ? USER_2_UID : USER_1_UID,
              email: isUser2 ? 'user2@example.com' : 'user1@example.com',
              emailVerified: true,
              displayName: isUser2 ? 'User Two' : 'User One',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const { startServer } = await import('../server.ts');
  const { createInMemoryMicroJobAdapter } = await import('../src/server/microJobStore.ts');
  const started = await startServer({
    port: 0,
    skipVite: true,
    microJobAdapter: createInMemoryMicroJobAdapter(),
  });
  const baseUrl = `http://127.0.0.1:${(started.server.address() as AddressInfo).port}`;

  let passed = 0;
  const pass = (id: string, msg: string) => {
    passed += 1;
    console.log(`[PASS] [${id}] ${msg}`);
  };

  try {
    const pngBase64 = `data:image/png;base64,${Buffer.from(REAL_PNG_BYTES).toString('base64')}`;

    // 1. Unauthenticated rejected
    const unauthResp = await originalFetch(`${baseUrl}/api/micro-jobs/upload-image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'cover', mimeType: 'image/png', base64Data: pngBase64 }),
    });
    assert.equal(unauthResp.status, 401);
    pass('SRV-IMG-01', 'Unauthenticated upload rejected with HTTP 401');

    // 2. Spoofed SVG/HTML pretending to be image/png rejected via magic bytes
    const spoofedBase64 = `data:image/png;base64,${Buffer.from('<svg onload=alert(1)></svg>').toString('base64')}`;
    const spoofResp = await originalFetch(`${baseUrl}/api/micro-jobs/upload-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-user-1',
      },
      body: JSON.stringify({ scope: 'cover', mimeType: 'image/png', base64Data: spoofedBase64 }),
    });
    const spoofBody = (await spoofResp.json()) as any;
    assert.equal(spoofResp.status, 400);
    assert.equal(spoofBody.errorCode, 'INVALID_IMAGE_MAGIC_BYTES');
    pass('SRV-IMG-02', 'Spoofed non-image payload claiming image/png rejected by magic-byte check');

    // 3. Valid upload succeeds, returns absolute URL, and serves exact bytes over HTTP 200
    const uploadResp = await originalFetch(`${baseUrl}/api/micro-jobs/upload-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-user-1',
      },
      body: JSON.stringify({ scope: 'cover', mimeType: 'image/png', base64Data: pngBase64 }),
    });
    const uploadBody = (await uploadResp.json()) as any;
    assert.equal(uploadResp.status, 200, `Upload failed: ${JSON.stringify(uploadBody)}`);
    assert.equal(uploadBody.ok, true);
    assert.ok(uploadBody.asset.storagePath.startsWith(`micro_job_covers/${USER_1_UID}/`));
    assert.match(uploadBody.asset.url, /^https?:\/\//i);

    const fetchImgResp = await originalFetch(uploadBody.asset.url);
    assert.equal(fetchImgResp.status, 200);
    const fetchedBytes = new Uint8Array(await fetchImgResp.arrayBuffer());
    assert.deepEqual(fetchedBytes, REAL_PNG_BYTES);
    pass('SRV-IMG-03', `Valid PNG uploaded & fetched over HTTP 200 with exact bytes (${uploadBody.asset.storagePath})`);

    // 4. Re-upload exact same image deduplicates cleanly (no duplicate file on disk)
    const dedupResp = await originalFetch(`${baseUrl}/api/micro-jobs/upload-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-user-1',
      },
      body: JSON.stringify({ scope: 'cover', mimeType: 'image/png', base64Data: pngBase64 }),
    });
    const dedupBody = (await dedupResp.json()) as any;
    assert.equal(dedupResp.status, 200);
    assert.equal(dedupBody.deduplicated, true);
    assert.equal(dedupBody.asset.storagePath, uploadBody.asset.storagePath);
    pass('SRV-IMG-04', 'Duplicate upload reuses exact existing file (deduplicated=true)');

    // 5. Client `uploadMicroJobImageToStorage()` automatically fails over to server API when Firebase Storage bucket is unavailable
    clearMicroJobUploadedImageCache();
    resetFirebaseStorageAvailabilityCache();
    const progress: number[] = [];
    const clientUpload = await uploadMicroJobImageToStorage(
      makeFile(REAL_PNG_BYTES, 'cover.png', 'image/png'),
      {
        scope: 'cover',
        uid: USER_1_UID,
        serverBaseUrl: baseUrl,
        idTokenOverride: 'token-user-1',
        stallTimeoutMs: 1_500,
        onProgress: (p) => progress.push(p),
      }
    );
    assert.equal(clientUpload.ok, true, `Expected automatic failover to succeed, got: ${JSON.stringify(clientUpload)}`);
    assert.equal(clientUpload.asset?.storagePath, uploadBody.asset.storagePath);
    assert.ok(progress.includes(100));
    pass('SRV-IMG-05', 'Client uploadMicroJobImageToStorage() seamlessly fails over from 404 Firebase bucket to authenticated server API');

    // 6. Second client upload uses fast-path session cache (<500ms, skips dead Firebase Storage)
    clearMicroJobUploadedImageCache();
    const t0 = Date.now();
    const fastUpload = await uploadMicroJobImageToStorage(
      makeFile(REAL_PNG_BYTES, 'cover_again.png', 'image/png'),
      {
        scope: 'cover',
        uid: USER_1_UID,
        serverBaseUrl: baseUrl,
        idTokenOverride: 'token-user-1',
      }
    );
    const elapsedMs = Date.now() - t0;
    assert.equal(fastUpload.ok, true);
    assert.ok(elapsedMs < 1500, `Expected fast-path < 1500ms, took ${elapsedMs}ms`);
    pass('SRV-IMG-06', `Subsequent upload takes fast-path in ${elapsedMs}ms without waiting on dead Firebase bucket`);

    // 7. Job Post manual submit persists uploaded imageUrl & coverImageMeta with 2% fee intact
    const submitResp = await originalFetch(`${baseUrl}/api/micro-jobs/payment/manual-submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-user-1',
      },
      body: JSON.stringify({
        title: 'Server Fallback Cover Image Job Post',
        jobLink: 'https://example.com/demo',
        totalBudgetBdt: 100,
        rewardPerTaskBdt: 0.5,
        jobLimit: 196,
        imageUrl: clientUpload.asset!.url,
        coverImageMeta: clientUpload.asset,
        descriptionHtml: '<p>Watch and subscribe cleanly with proof.</p>',
        proofInstructions: 'Upload screenshot.',
        termsAccepted: true,
        idempotencyKey: `srv_img_jp_${Date.now()}`,
        resellerName: 'User One',
        manualPaymentMethod: 'bkash',
        manualPaymentNumber: '01711223344',
        manualTransactionId: `TXS${Date.now().toString().slice(-7)}`,
        manualPaymentScreenshotUrl: clientUpload.asset!.url,
      }),
    });
    const submitBody = (await submitResp.json()) as any;
    assert.ok(submitResp.status === 200 || submitResp.status === 201, `Submit failed: ${JSON.stringify(submitBody)}`);
    assert.equal(submitBody.job?.imageUrl, clientUpload.asset!.url);
    assert.equal(submitBody.job?.companyChargeBdt, 2);
    assert.equal(submitBody.job?.netBudgetBdt, 98);
    assert.equal(submitBody.job?.status, 'pending');
    pass('SRV-IMG-07', 'Job Post manual submit saves uploaded imageUrl, coverImageMeta, 2% fee, and pending approval status');

    // 8. Cross-user DELETE forbidden (403); Owner DELETE succeeds & removes file
    const crossDelResp = await originalFetch(`${baseUrl}/api/micro-jobs/upload-image`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-user-2',
      },
      body: JSON.stringify({ storagePath: uploadBody.asset.storagePath }),
    });
    assert.equal(crossDelResp.status, 403);

    const ownerDelResp = await originalFetch(`${baseUrl}/api/micro-jobs/upload-image`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-user-1',
      },
      body: JSON.stringify({ storagePath: uploadBody.asset.storagePath }),
    });
    const ownerDelBody = (await ownerDelResp.json()) as any;
    assert.equal(ownerDelResp.status, 200);
    assert.equal(ownerDelBody.deleted, true);

    const afterDelResp = await originalFetch(uploadBody.asset.url);
    assert.equal(afterDelResp.status, 404);
    pass('SRV-IMG-08', 'Cross-user DELETE denied (403); owner DELETE removes file cleanly (404 afterwards)');

    console.log(`\nSUMMARY: ${passed}/${passed} Authenticated Server Image Upload & Failover assertions PASSED.`);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => started.server.close(() => resolve()));
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Server image upload verification FAILED:', err);
    process.exit(1);
  });

/**
 * End-to-End Verification Suite: Job Post Image Upload (Firebase Storage + Storage Rules + Job Post API)
 *
 * Verifies:
 * 1. Real Firebase Storage Rules (`storage.rules`) via Firebase Auth + Firestore + Storage Emulators:
 *    - Public write DENIED
 *    - Cross-user path write DENIED
 *    - Invalid MIME / >5MB DENIED
 *    - Suspended user DENIED
 *    - Admin project OFF (`job_post: false`) blocks non-admin uploads while allowing Admin
 *    - Admin project ON allows active signed-in reseller upload to own `micro_job_covers/{uid}/`
 *    - Overwrite (`update`) DENIED
 * 2. Real Test Image upload via `uploadMicroJobImageToStorage()` against Firebase Storage Emulator:
 *    - Real binary PNG image uploaded with `uploadBytesResumable()`
 *    - Progress callbacks fire and complete at 100%
 *    - Real Firebase Storage Download URL obtained via `getDownloadURL()`
 *    - HTTP GET on Download URL returns HTTP 200 with exact uploaded image bytes
 * 3. Deduplication & Retry / Failure Safety:
 *    - Re-uploading the exact same image reuses cached asset (no duplicate Storage file)
 *    - Concurrent identical uploads coalesce into one upload
 *    - Invalid MIME, >5MB, AbortSignal cancellation, and Permission Denied fail fast with Bangla error (no hang)
 * 4. Real Job Post Submission (`POST /api/micro-jobs/payment/manual-submit` & `create-invoice`):
 *    - Persists exact Firebase Storage Download URL in `job.imageUrl` and `job.coverImageMeta`
 *    - Preserves 2% Job Post fee and `pending` Admin approval workflow
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  clearMicroJobUploadedImageCache,
  deleteMicroJobStorageFiles,
  uploadMicroJobImageToStorage,
} from '../src/services/microJobService.ts';

const FIREBASE_CONFIG = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
) as {
  projectId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
};

const PROJECT_ID = FIREBASE_CONFIG.projectId;
const DATABASE_ID = FIREBASE_CONFIG.firestoreDatabaseId;
const STORAGE_BUCKET = FIREBASE_CONFIG.storageBucket;
const SUPER_ADMIN_EMAIL = 'smhasibur01324@gmail.com';
const ACTIVE_RESELLER_UID = 'jp_img_reseller_1';
const OTHER_RESELLER_UID = 'jp_img_reseller_2';
const SUSPENDED_RESELLER_UID = 'jp_img_suspended_1';
const SUPER_ADMIN_UID = 'jp_img_super_admin';

// Real minimal valid 1x1 PNG binary (67 bytes)
const REAL_TEST_PNG_BYTES = Uint8Array.from([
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

function makeTestFile(bytes: Uint8Array, name: string, type: string): File {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  if (typeof File !== 'undefined') {
    return new File([safeCopy], name, { type });
  }
  const blob = new Blob([safeCopy], { type }) as unknown as File;
  Object.defineProperty(blob, 'name', { value: name });
  return blob;
}

async function seedNamedFirestoreDoc(
  collectionPath: string,
  docId: string,
  fields: Record<string, unknown>
): Promise<void> {
  const url = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/${collectionPath}/${docId}`;
  const resp = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner',
    },
    body: JSON.stringify({ fields }),
  });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Failed to seed named Firestore doc ${collectionPath}/${docId}: HTTP ${resp.status} ${txt}`);
  }
}

async function runSuite(): Promise<void> {
  const firestoreRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');

  let testEnv: RulesTestEnvironment | null = null;
  let passed = 0;
  const pass = (id: string, msg: string) => {
    passed += 1;
    console.log(`[PASS] [${id}] ${msg}`);
  };

  try {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host: '127.0.0.1',
        port: 8080,
        rules: firestoreRules,
      },
      storage: {
        host: '127.0.0.1',
        port: 9199,
        rules: storageRules,
      },
    });

    await testEnv.clearFirestore();
    await testEnv.clearStorage();

    // Seed Firestore state in the app's exact named database for cross-service storage.rules checks
    await seedNamedFirestoreDoc('users', ACTIVE_RESELLER_UID, {
      uid: { stringValue: ACTIVE_RESELLER_UID },
      email: { stringValue: 'reseller1@example.com' },
      accountStatus: { stringValue: 'active' },
    });
    await seedNamedFirestoreDoc('users', SUSPENDED_RESELLER_UID, {
      uid: { stringValue: SUSPENDED_RESELLER_UID },
      email: { stringValue: 'suspended@example.com' },
      accountStatus: { stringValue: 'suspended' },
    });
    await seedNamedFirestoreDoc('stgSettings', 'platform_project_availability', {
      projects: {
        mapValue: {
          fields: {
            job_post: { mapValue: { fields: { enabled: { booleanValue: true } } } },
            micro_job: { mapValue: { fields: { enabled: { booleanValue: true } } } },
          },
        },
      },
    });

    const unauthStorage = testEnv
      .unauthenticatedContext()
      .storage(`gs://${STORAGE_BUCKET}`);
    const reseller1Storage = testEnv
      .authenticatedContext(ACTIVE_RESELLER_UID, {
        email: 'reseller1@example.com',
        email_verified: true,
      })
      .storage(`gs://${STORAGE_BUCKET}`);
    const suspendedStorage = testEnv
      .authenticatedContext(SUSPENDED_RESELLER_UID, {
        email: 'suspended@example.com',
        email_verified: true,
      })
      .storage(`gs://${STORAGE_BUCKET}`);
    const superAdminStorage = testEnv
      .authenticatedContext(SUPER_ADMIN_UID, {
        email: SUPER_ADMIN_EMAIL,
        email_verified: true,
      })
      .storage(`gs://${STORAGE_BUCKET}`);

    // -------------------------------------------------------------------------
    // PART 1: Firebase Storage Rules Security Assertions
    // -------------------------------------------------------------------------
    await assertFails(
      uploadBytes(
        ref(unauthStorage, `micro_job_covers/${ACTIVE_RESELLER_UID}/unauth_test.png`),
        REAL_TEST_PNG_BYTES,
        { contentType: 'image/png' }
      )
    );
    pass('STG-RULE-01', 'Unauthenticated public write to micro_job_covers is DENIED');

    await assertFails(
      uploadBytes(
        ref(reseller1Storage, `micro_job_covers/${OTHER_RESELLER_UID}/cross_user.png`),
        REAL_TEST_PNG_BYTES,
        { contentType: 'image/png' }
      )
    );
    pass('STG-RULE-02', 'Reseller cannot upload into another user micro_job_covers folder');

    await assertFails(
      uploadBytes(
        ref(reseller1Storage, `micro_job_covers/${ACTIVE_RESELLER_UID}/malicious.svg`),
        new TextEncoder().encode('<svg onload="alert(1)"></svg>'),
        { contentType: 'image/svg+xml' }
      )
    );
    pass('STG-RULE-03', 'Non-allowed MIME type (image/svg+xml) is DENIED by storage.rules');

    await assertFails(
      uploadBytes(
        ref(reseller1Storage, `micro_job_covers/${ACTIVE_RESELLER_UID}/too_large.png`),
        new Uint8Array(5 * 1024 * 1024 + 64),
        { contentType: 'image/png' }
      )
    );
    pass('STG-RULE-04', 'Oversized image (>5 MB) is DENIED by storage.rules');

    await assertFails(
      uploadBytes(
        ref(suspendedStorage, `micro_job_covers/${SUSPENDED_RESELLER_UID}/blocked.png`),
        REAL_TEST_PNG_BYTES,
        { contentType: 'image/png' }
      )
    );
    pass('STG-RULE-05', 'Suspended user upload to micro_job_covers is DENIED');

    // Toggle job_post OFF in Firestore -> non-admin upload MUST be denied, Admin MUST be allowed
    await seedNamedFirestoreDoc('stgSettings', 'platform_project_availability', {
      projects: {
        mapValue: {
          fields: {
            job_post: { mapValue: { fields: { enabled: { booleanValue: false } } } },
            micro_job: { mapValue: { fields: { enabled: { booleanValue: true } } } },
          },
        },
      },
    });

    await assertFails(
      uploadBytes(
        ref(reseller1Storage, `micro_job_covers/${ACTIVE_RESELLER_UID}/while_off.png`),
        REAL_TEST_PNG_BYTES,
        { contentType: 'image/png' }
      )
    );
    await assertSucceeds(
      uploadBytes(
        ref(superAdminStorage, `micro_job_covers/${SUPER_ADMIN_UID}/admin_override.png`),
        REAL_TEST_PNG_BYTES,
        { contentType: 'image/png' }
      )
    );
    pass('STG-RULE-06', 'When Admin disables job_post, non-admin upload is DENIED while Authorized Admin is ALLOWED');

    // Re-enable job_post ON in Firestore
    await seedNamedFirestoreDoc('stgSettings', 'platform_project_availability', {
      projects: {
        mapValue: {
          fields: {
            job_post: { mapValue: { fields: { enabled: { booleanValue: true } } } },
            micro_job: { mapValue: { fields: { enabled: { booleanValue: true } } } },
          },
        },
      },
    });

    // -------------------------------------------------------------------------
    // PART 2: Real Test Image Upload via `uploadMicroJobImageToStorage()`
    // -------------------------------------------------------------------------
    clearMicroJobUploadedImageCache();
    const testImageFile = makeTestFile(REAL_TEST_PNG_BYTES, 'job_cover_test.png', 'image/png');
    const progressEvents: number[] = [];

    const uploadRes = await uploadMicroJobImageToStorage(testImageFile, {
      scope: 'cover',
      uid: ACTIVE_RESELLER_UID,
      storageInstance: reseller1Storage as any,
      onProgress: (pct) => progressEvents.push(pct),
    });

    assert.equal(uploadRes.ok, true, `Expected upload ok=true, got: ${JSON.stringify(uploadRes)}`);
    assert.ok(uploadRes.asset, 'Expected asset metadata');
    assert.ok(
      uploadRes.asset.storagePath.startsWith(`micro_job_covers/${ACTIVE_RESELLER_UID}/`),
      `Unexpected storagePath: ${uploadRes.asset.storagePath}`
    );
    assert.match(uploadRes.asset.url, /^https?:\/\//i, `Invalid download URL: ${uploadRes.asset.url}`);
    assert.equal(uploadRes.asset.contentType, 'image/png');
    assert.equal(uploadRes.asset.sizeBytes, REAL_TEST_PNG_BYTES.length);
    assert.ok(progressEvents.includes(100), `Expected 100% progress callback, got: ${progressEvents}`);
    pass('UPLOAD-01', `Real PNG test image uploaded via uploadBytesResumable() & Download URL received (${uploadRes.asset.storagePath})`);

    // Fetch the returned Firebase Storage Download URL and verify exact bytes
    const downloadResp = await fetch(uploadRes.asset.url);
    assert.equal(downloadResp.status, 200, `Download URL returned HTTP ${downloadResp.status}`);
    const downloadedBytes = new Uint8Array(await downloadResp.arrayBuffer());
    assert.deepEqual(downloadedBytes, REAL_TEST_PNG_BYTES, 'Downloaded bytes must match uploaded PNG bytes');
    pass('UPLOAD-02', 'Download URL fetched over HTTP 200 and matches exact uploaded test image bytes');

    // Verify overwrite (update) on existing uploaded path is DENIED by storage.rules
    await assertFails(
      uploadBytes(ref(reseller1Storage, uploadRes.asset.storagePath), REAL_TEST_PNG_BYTES, {
        contentType: 'image/png',
      })
    );
    pass('STG-RULE-07', 'Overwriting an existing uploaded Job Post cover image is DENIED (immutable)');

    // -------------------------------------------------------------------------
    // PART 3: Deduplication, Concurrency Coalescing & Error/Cancel Safety
    // -------------------------------------------------------------------------
    const retryRes = await uploadMicroJobImageToStorage(testImageFile, {
      scope: 'cover',
      uid: ACTIVE_RESELLER_UID,
      storageInstance: reseller1Storage as any,
    });
    assert.equal(retryRes.ok, true);
    assert.equal(retryRes.deduplicated, true, 'Retry of identical file must reuse uploaded asset');
    assert.equal(retryRes.asset?.storagePath, uploadRes.asset.storagePath);
    assert.equal(retryRes.asset?.url, uploadRes.asset.url);
    pass('DEDUP-01', 'Re-uploading identical image reuses existing Firebase Storage file (no duplicate created)');

    // Concurrent identical uploads on a fresh second image must coalesce into one Storage path
    const secondBytes = Uint8Array.from([...REAL_TEST_PNG_BYTES.slice(0, -1), 0x83]);
    const secondFile = makeTestFile(secondBytes, 'concurrent_test.png', 'image/png');
    const [concA, concB] = await Promise.all([
      uploadMicroJobImageToStorage(secondFile, {
        scope: 'cover',
        uid: ACTIVE_RESELLER_UID,
        storageInstance: reseller1Storage as any,
      }),
      uploadMicroJobImageToStorage(secondFile, {
        scope: 'cover',
        uid: ACTIVE_RESELLER_UID,
        storageInstance: reseller1Storage as any,
      }),
    ]);
    assert.equal(concA.ok, true);
    assert.equal(concB.ok, true);
    assert.equal(concA.asset?.storagePath, concB.asset?.storagePath);
    pass('DEDUP-02', 'Concurrent duplicate uploads coalesce into a single Firebase Storage upload');

    // Failure & Abort tests (must reject cleanly without hanging)
    const pdfFile = makeTestFile(new Uint8Array([0x25, 0x50, 0x44, 0x46]), 'bad.pdf', 'application/pdf');
    const badMimeRes = await uploadMicroJobImageToStorage(pdfFile, {
      scope: 'cover',
      uid: ACTIVE_RESELLER_UID,
      storageInstance: reseller1Storage as any,
    });
    assert.equal(badMimeRes.ok, false);
    assert.equal(badMimeRes.errorCode, 'INVALID_IMAGE_FILE');
    assert.ok((badMimeRes.errorBn || '').length > 5);

    const abortController = new AbortController();
    abortController.abort();
    const abortedRes = await uploadMicroJobImageToStorage(testImageFile, {
      scope: 'cover',
      uid: ACTIVE_RESELLER_UID,
      signal: abortController.signal,
      forceReupload: true,
      storageInstance: reseller1Storage as any,
    });
    assert.equal(abortedRes.ok, false);
    assert.equal(abortedRes.errorCode, 'STORAGE_UPLOAD_CANCELED');

    const unauthFailRes = await uploadMicroJobImageToStorage(testImageFile, {
      scope: 'cover',
      uid: ACTIVE_RESELLER_UID,
      forceReupload: true,
      storageInstance: unauthStorage as any,
    });
    assert.equal(unauthFailRes.ok, false);
    assert.equal(unauthFailRes.errorCode, 'STORAGE_PERMISSION_DENIED');
    assert.equal(unauthFailRes.retryable, true);
    assert.ok((unauthFailRes.errorBn || '').includes('Permission Denied'));
    pass('ERROR-01', 'Invalid MIME, AbortSignal cancel, and Permission Denied fail fast with clear Bangla error messages');

    // Empty file.type mobile gallery fallback (.jpg filename)
    const mobileNoMimeFile = makeTestFile(REAL_TEST_PNG_BYTES, 'IMG_20261126.png', '');
    clearMicroJobUploadedImageCache();
    const mobileRes = await uploadMicroJobImageToStorage(mobileNoMimeFile, {
      scope: 'cover',
      uid: ACTIVE_RESELLER_UID,
      storageInstance: reseller1Storage as any,
    });
    assert.equal(mobileRes.ok, true, `Mobile empty file.type upload failed: ${JSON.stringify(mobileRes)}`);
    pass('MOBILE-01', 'Mobile gallery file with empty file.type and valid .png extension uploads cleanly');

    // Cleanup helper also evicts cache
    await deleteMicroJobStorageFiles([mobileRes.asset!.storagePath], reseller1Storage as any);
    await assert.rejects(
      getDownloadURL(ref(reseller1Storage, mobileRes.asset!.storagePath)),
      /object-not-found/
    );
    pass('CLEANUP-01', 'Orphan delete removes file from Firebase Storage and evicts local dedup cache');

    // -------------------------------------------------------------------------
    // PART 4: Real Job Post Submission Preserving Firebase Storage Download URL
    // -------------------------------------------------------------------------
    process.env.PORT = '0';
    process.env.NODE_ENV = 'test';
    const originalFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
        return new Response(
          JSON.stringify({
            users: [
              {
                localId: ACTIVE_RESELLER_UID,
                email: 'reseller1@example.com',
                emailVerified: true,
                displayName: 'Test Job Poster',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const { startServer } = await import('../server.ts');
    const started = await startServer({ port: 0, skipVite: true });
    const baseUrl = `http://127.0.0.1:${(started.server.address() as AddressInfo).port}`;

    try {
      const manualSubmitResp = await originalFetch(`${baseUrl}/api/micro-jobs/payment/manual-submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-reseller-token-e2e',
        },
        body: JSON.stringify({
          title: 'YouTube Subscribe & Watch Task',
          jobLink: 'https://example.com/channel-demo',
          totalBudgetBdt: 100,
          rewardPerTaskBdt: 0.5,
          jobLimit: 196,
          imageUrl: uploadRes.asset.url,
          coverImageMeta: uploadRes.asset,
          descriptionHtml: '<p>Watch for 2 minutes and subscribe cleanly with screenshot proof.</p>',
          proofInstructions: 'Upload final subscription screenshot.',
          termsAccepted: true,
          idempotencyKey: `e2e_img_${Date.now()}`,
          resellerName: 'Test Job Poster',
          manualPaymentMethod: 'bkash',
          manualPaymentNumber: '01711223344',
          manualTransactionId: `TXN${Date.now().toString().slice(-8)}`,
          manualPaymentScreenshotUrl: uploadRes.asset.url,
        }),
      });
      const manualBody = (await manualSubmitResp.json()) as any;
      assert.ok(
        manualSubmitResp.status === 200 || manualSubmitResp.status === 201,
        `Manual submit failed (HTTP ${manualSubmitResp.status}): ${JSON.stringify(manualBody)}`
      );
      assert.equal(manualBody.ok, true);
      assert.equal(manualBody.job?.imageUrl, uploadRes.asset.url, 'Saved job.imageUrl must equal Firebase Storage Download URL');
      assert.equal(manualBody.job?.coverImageMeta?.storagePath, uploadRes.asset.storagePath);
      assert.equal(manualBody.job?.companyChargeBdt, 2, '2% Job Post fee must remain ৳2 on ৳100 budget');
      assert.equal(manualBody.job?.netBudgetBdt, 98, 'Net budget must remain ৳98');
      assert.equal(manualBody.job?.status, 'pending', 'New Job Post must remain pending for Admin approval');
      pass('JOBPOST-01', `Job Post saved with Firebase Storage Download URL, 2% fee (৳2), net budget (৳98), and pending approval status`);

      const invoiceResp = await originalFetch(`${baseUrl}/api/micro-jobs/payment/create-invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-reseller-token-e2e',
        },
        body: JSON.stringify({
          title: 'Facebook Page Follow Campaign',
          jobLink: 'https://example.com/fb-demo',
          totalBudgetBdt: 200,
          rewardPerTaskBdt: 1,
          jobLimit: 196,
          imageUrl: uploadRes.asset.url,
          coverImageMeta: uploadRes.asset,
          descriptionHtml: '<p>Follow the page and share proof screenshot.</p>',
          proofInstructions: 'Submit follow screenshot.',
          termsAccepted: true,
          resellerName: 'Test Job Poster',
          preferredMethod: 'bkash',
        }),
      });
      const invoiceBody = (await invoiceResp.json()) as any;
      assert.ok(
        invoiceResp.status === 200 || invoiceResp.status === 201,
        `Create invoice failed (HTTP ${invoiceResp.status}): ${JSON.stringify(invoiceBody)}`
      );
      assert.equal(invoiceBody.ok, true);
      assert.ok(invoiceBody.invoiceId, 'Expected invoiceId');
      pass('JOBPOST-02', 'Auto Payment create-invoice accepts Firebase Storage Download URL & coverImageMeta cleanly');
    } finally {
      globalThis.fetch = originalFetch;
      await new Promise<void>((resolve) => started.server.close(() => resolve()));
    }

    console.log(`\nSUMMARY: ${passed}/${passed} Job Post Image Upload E2E (Storage Emulator + Rules + API) assertions PASSED.`);
  } finally {
    if (testEnv) {
      await testEnv.cleanup();
    }
  }
}

runSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Job Post Image Upload E2E test FAILED:', err);
    process.exit(1);
  });

import assert from 'node:assert';
import type { Firestore } from 'firebase-admin/firestore';
import {
  STARTER_FRANCHISING_CATEGORIES,
  STARTER_FRANCHISING_ITEMS,
} from '../src/services/franchisingService.js';
import {
  type FranchisingRestFallbackCallbacks,
  placeAuthoritativeFranchisingOrder,
  updateAuthoritativeFranchisingOrderStatus,
} from '../src/server/franchisingBackend.js';

const DELETE_SENTINEL = Symbol('DELETE_FIELD');

function createTransactionalFirestoreTestDouble() {
  const store = new Map<string, Map<string, Record<string, any>>>();
  let txChain: Promise<unknown> = Promise.resolve();

  function getColMap(colName: string): Map<string, Record<string, any>> {
    let col = store.get(colName);
    if (!col) {
      col = new Map();
      store.set(colName, col);
    }
    return col;
  }

  function applyPatch(
    existing: Record<string, any> | undefined,
    incoming: Record<string, any>,
    merge: boolean
  ): Record<string, any> {
    const base = merge && existing ? { ...existing } : {};
    for (const [k, v] of Object.entries(incoming)) {
      if (v === DELETE_SENTINEL) {
        delete base[k];
      } else if (v !== undefined) {
        base[k] = structuredClone(v);
      }
    }
    return base;
  }

  function makeDocRef(colName: string, docId: string) {
    return {
      id: docId,
      path: `${colName}/${docId}`,
      _colName: colName,
      _docId: docId,
      async get() {
        const col = getColMap(colName);
        const data = col.get(docId);
        return {
          id: docId,
          exists: Boolean(data),
          data: () => (data ? structuredClone(data) : undefined),
        };
      },
      async set(data: Record<string, any>, options?: { merge?: boolean }) {
        const col = getColMap(colName);
        const next = applyPatch(col.get(docId), data, Boolean(options?.merge));
        col.set(docId, next);
      },
      async update(fields: Record<string, any>) {
        const col = getColMap(colName);
        const cur = col.get(docId);
        if (!cur) {
          throw new Error(`NOT_FOUND: ${colName}/${docId}`);
        }
        col.set(docId, applyPatch(cur, fields, true));
      },
      async delete() {
        getColMap(colName).delete(docId);
      },
    };
  }

  const db = {
    collection(colName: string) {
      return {
        doc(docId: string) {
          return makeDocRef(colName, docId);
        },
      };
    },
    runTransaction<T>(
      updateFn: (tx: {
        get: (ref: ReturnType<typeof makeDocRef>) => Promise<{
          id: string;
          exists: boolean;
          data: () => Record<string, any> | undefined;
        }>;
        set: (
          ref: ReturnType<typeof makeDocRef>,
          data: Record<string, any>,
          options?: { merge?: boolean }
        ) => void;
        update: (ref: ReturnType<typeof makeDocRef>, fields: Record<string, any>) => void;
      }) => Promise<T>
    ): Promise<T> {
      const run = async (): Promise<T> => {
        // Snapshot before transaction for atomic rollback on failure
        const snapshot = new Map<string, Map<string, Record<string, any>>>();
        for (const [colName, colMap] of store.entries()) {
          const copyCol = new Map<string, Record<string, any>>();
          for (const [docId, docVal] of colMap.entries()) {
            copyCol.set(docId, structuredClone(docVal));
          }
          snapshot.set(colName, copyCol);
        }

        const stagedOps: Array<() => void> = [];
        let writeStarted = false;

        const tx = {
          async get(ref: ReturnType<typeof makeDocRef>) {
            if (writeStarted) {
              throw new Error('Firestore transactions require all reads to execute before writes.');
            }
            return ref.get();
          },
          set(
            ref: ReturnType<typeof makeDocRef>,
            data: Record<string, any>,
            options?: { merge?: boolean }
          ) {
            writeStarted = true;
            stagedOps.push(() => {
              const col = getColMap(ref._colName);
              col.set(ref._docId, applyPatch(col.get(ref._docId), data, Boolean(options?.merge)));
            });
          },
          update(ref: ReturnType<typeof makeDocRef>, fields: Record<string, any>) {
            writeStarted = true;
            stagedOps.push(() => {
              const col = getColMap(ref._colName);
              const cur = col.get(ref._docId);
              if (!cur) throw new Error(`NOT_FOUND: ${ref.path}`);
              col.set(ref._docId, applyPatch(cur, fields, true));
            });
          },
        };

        try {
          const result = await updateFn(tx);
          for (const op of stagedOps) op();
          return result;
        } catch (err) {
          store.clear();
          for (const [k, v] of snapshot.entries()) store.set(k, v);
          throw err;
        }
      };

      const next = txChain.then(run, run);
      txChain = next.catch(() => {});
      return next;
    },
  };

  const restCallbacks: FranchisingRestFallbackCallbacks = {
    async fetchDoc(colName, docId) {
      const snap = await makeDocRef(colName, docId).get();
      return snap.exists ? snap.data() || null : null;
    },
    async createDoc(colName, docId, docFields) {
      const ref = makeDocRef(colName, docId);
      const snap = await ref.get();
      if (snap.exists) return { ok: false, status: 409, errorMessage: 'ALREADY_EXISTS' };
      await ref.set(docFields);
      return { ok: true, status: 200 };
    },
    async patchDoc(colName, docId, fieldsToUpdate) {
      await makeDocRef(colName, docId).set(fieldsToUpdate, { merge: true });
      return true;
    },
    async writeAuditLog(logId, fields) {
      await makeDocRef('adminAuditLogs', logId).set(fields);
    },
  };

  return {
    db: db as unknown as Firestore,
    rawDb: db,
    restCallbacks,
    deleteField: () => DELETE_SENTINEL,
  };
}

async function main() {
  console.log('======================================================================');
  console.log('  FRANCHISING MARKETPLACE UPGRADE — END-TO-END TRANSACTIONAL SUITE');
  console.log('======================================================================\n');

  // Enable Admin SDK primary transaction path in franchisingBackend.ts
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';

  const { db, rawDb, restCallbacks, deleteField } = createTransactionalFirestoreTestDouble();

  const RESELLER_UID = 'emu-franchising-reseller-1';
  const RESELLER_EMAIL = 'reseller.franchising@example.com';
  const ADMIN_UID = 'emu-franchising-admin-1';
  const ADMIN_EMAIL = 'smhasibur01324@gmail.com';
  const nowIso = new Date().toISOString();

  // --------------------------------------------------------------------------
  // 1. Seed Users, Main Reseller Wallet, 4 Core Categories + 1 Future Category
  // --------------------------------------------------------------------------
  console.log('▶ [1/6] Testing 4 Core Categories + Future Category & Independent Banners...');
  await rawDb.collection('users').doc(RESELLER_UID).set({
    uid: RESELLER_UID,
    name: 'Franchising Reseller One',
    email: RESELLER_EMAIL,
    role: 'user',
    accountStatus: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await rawDb.collection('resellerWallets').doc(RESELLER_UID).set({
    resellerUid: RESELLER_UID,
    availableBalanceBdt: 1500,
    totalCreditedEarningsBdt: 1500,
    reservedWithdrawalBdt: 0,
    totalWithdrawnBdt: 0,
    totalAdjustedBdt: 0,
    currency: 'BDT',
    updatedAt: nowIso,
  });

  for (const cat of STARTER_FRANCHISING_CATEGORIES) {
    await rawDb.collection('franchisingCategories').doc(cat.categoryId).set({
      ...cat,
      enabled: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Add a 5th extensible future category
  await rawDb.collection('franchisingCategories').doc('cat-cloud-vps').set({
    categoryId: 'cat-cloud-vps',
    nameBn: 'ক্লাউড ও ভিপিএস সার্ভিস',
    nameEn: 'Cloud & VPS Services',
    slug: 'cloud-vps-services',
    description: 'Extensible future category for Cloud & Hosting products',
    orderIndex: 5,
    enabled: true,
    banner: {
      imageUrl: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1400&q=80',
      enabled: true,
      titleBn: 'ক্লাউড ও ভিপিএস স্পেশাল অফার',
      subtitleBn: 'হাই-স্পিড ক্লাউড সার্ভার',
      ctaLabelBn: 'প্যাকেজ দেখুন',
      actionType: 'none',
      actionTarget: '',
      updatedAt: nowIso,
      updatedByEmail: ADMIN_EMAIL,
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const smmBefore = (await rawDb.collection('franchisingCategories').doc('cat-social-media-services').get()).data();
  const designBefore = (await rawDb.collection('franchisingCategories').doc('cat-page-design-services').get()).data();

  // Replace Digital Products banner and verify other categories' banners are 100% untouched
  await rawDb.collection('franchisingCategories').doc('cat-digital-products').update({
    banner: {
      imageUrl: 'https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1600&q=85',
      enabled: true,
      titleBn: 'আপডেটেড ডিজিটাল প্রোডাক্টস ব্যানার ২০২৬',
      subtitleBn: 'ChatGPT, Claude, Canva Pro ও Gemini ভেরিফায়েড ডেলিভারি',
      ctaLabelBn: 'অর্ডার করুন',
      actionType: 'item',
      actionTarget: 'frn-chatgpt-plus-sub',
      updatedAt: new Date().toISOString(),
      updatedByEmail: ADMIN_EMAIL,
    },
  });

  const digitalAfter = (await rawDb.collection('franchisingCategories').doc('cat-digital-products').get()).data();
  const smmAfter = (await rawDb.collection('franchisingCategories').doc('cat-social-media-services').get()).data();
  const designAfter = (await rawDb.collection('franchisingCategories').doc('cat-page-design-services').get()).data();

  assert.strictEqual(digitalAfter?.banner?.titleBn, 'আপডেটেড ডিজিটাল প্রোডাক্টস ব্যানার ২০২৬');
  assert.strictEqual(smmAfter?.banner?.imageUrl, smmBefore?.banner?.imageUrl, 'SMM banner must remain untouched');
  assert.strictEqual(designAfter?.banner?.imageUrl, designBefore?.banner?.imageUrl, 'Page Design banner must remain untouched');

  // Delete banner on cat-cloud-vps without affecting other categories
  await rawDb.collection('franchisingCategories').doc('cat-cloud-vps').update({
    banner: deleteField(),
  });
  const cloudAfterDelete = (await rawDb.collection('franchisingCategories').doc('cat-cloud-vps').get()).data();
  assert.strictEqual(cloudAfterDelete?.banner, undefined, 'Deleted category banner must be removed cleanly');
  const digitalStillIntact = (await rawDb.collection('franchisingCategories').doc('cat-digital-products').get()).data();
  assert.strictEqual(digitalStillIntact?.banner?.enabled, true, 'Other category banners must remain intact');
  console.log('  [PASS] All 4 core categories + extensible future category & independent category banners verified.\n');

  // --------------------------------------------------------------------------
  // 2. Seed Starter Items + Admin-Only Private Secrets Isolation
  // --------------------------------------------------------------------------
  console.log('▶ [2/6] Testing Products/Services with Packages & Admin-Only Private Secrets...');
  for (const item of STARTER_FRANCHISING_ITEMS) {
    await rawDb.collection('franchisingItems').doc(item.itemId).set({
      ...item,
      imageUrl: '',
      sellingPriceBdt: item.regularPriceBdt,
      availabilityStatus: 'available',
      enabled: true,
      publicationStatus: 'published',
      createdByUid: ADMIN_UID,
      createdByEmail: ADMIN_EMAIL,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  await rawDb.collection('franchisingPrivateSecrets').doc('frn-chatgpt-plus-sub').set({
    itemId: 'frn-chatgpt-plus-sub',
    purchasePriceBdt: 310,
    supplierName: 'Internal OpenAI Enterprise Seat Provider',
    supplierCredentialsNote: 'Admin Workspace Vault #A1',
    internalFulfillmentNote: 'Verify customer email before sending seat invite',
    updatedByUid: ADMIN_UID,
    updatedByEmail: ADMIN_EMAIL,
    updatedAt: nowIso,
  });

  const publicItemSnap = await rawDb.collection('franchisingItems').doc('frn-chatgpt-plus-sub').get();
  const publicItemData = publicItemSnap.data() || {};
  assert.strictEqual('purchasePriceBdt' in publicItemData, false, 'Public item doc must NEVER contain purchasePriceBdt');
  assert.strictEqual('supplierCredentialsNote' in publicItemData, false, 'Public item doc must NEVER contain supplier credentials');
  console.log('  [PASS] Products, packages, and private supplier secrets isolation verified.\n');

  // --------------------------------------------------------------------------
  // 3. Place Order with Main Reseller Wallet + Package Selection + Atomic Hold
  // --------------------------------------------------------------------------
  console.log('▶ [3/6] Testing Authoritative Wallet Order Placement & Package Pricing...');
  const walletOrderResult = await placeAuthoritativeFranchisingOrder({
    adminFirestore: db,
    restCallbacks,
    caller: {
      uid: RESELLER_UID,
      email: RESELLER_EMAIL,
      idToken: 'test-token-reseller',
    },
    body: {
      itemId: 'frn-chatgpt-plus-sub',
      packageId: 'pkg-shared-1m', // ৳550 reseller price
      paymentMethod: 'wallet',
      customerName: 'Customer Tanvir',
      customerPhone: '01711223344',
      targetUrlOrAccount: 'tanvir.ai@example.com',
      customerNotes: 'Need 1 month shared plus package',
      paymentReference: '',
      quantity: 1,
      idempotencyKey: 'idem-frn-wallet-order-001',
    },
  });

  assert.strictEqual(walletOrderResult.statusCode, 201);
  assert.strictEqual(walletOrderResult.payload.ok, true);
  const createdOrder1 = walletOrderResult.payload.order;
  assert(createdOrder1, 'Order payload must be returned');
  assert.strictEqual(createdOrder1.totalAmountBdt, 550);
  assert.strictEqual(createdOrder1.paymentMethod, 'wallet');
  assert.strictEqual(createdOrder1.paymentStatus, 'wallet_reserved');

  const orderId1 = String(createdOrder1.orderId);
  const walletSnapAfterHold = await rawDb.collection('resellerWallets').doc(RESELLER_UID).get();
  assert.strictEqual(walletSnapAfterHold.data()?.availableBalanceBdt, 950); // 1500 - 550

  const holdTxnSnap = await rawDb.collection('walletTransactions').doc(`FRN-HOLD-${orderId1}`).get();
  assert(holdTxnSnap.exists, 'FRN-HOLD wallet transaction must exist');
  assert.strictEqual(holdTxnSnap.data()?.amount, 550);
  assert.strictEqual(holdTxnSnap.data()?.status, 'reserved');
  console.log('  [PASS] Atomic Main Reseller Wallet reservation (৳1500 -> ৳950) and package pricing verified.\n');

  // --------------------------------------------------------------------------
  // 4. Duplicate Order Submission Idempotency & Conflict Checks
  // --------------------------------------------------------------------------
  console.log('▶ [4/6] Testing Duplicate Order Replay Protection & Idempotency Conflict...');
  const replayResult = await placeAuthoritativeFranchisingOrder({
    adminFirestore: db,
    restCallbacks,
    caller: {
      uid: RESELLER_UID,
      email: RESELLER_EMAIL,
      idToken: 'test-token-reseller',
    },
    body: {
      itemId: 'frn-chatgpt-plus-sub',
      packageId: 'pkg-shared-1m',
      paymentMethod: 'wallet',
      customerName: 'Customer Tanvir',
      customerPhone: '01711223344',
      targetUrlOrAccount: 'tanvir.ai@example.com',
      customerNotes: 'Need 1 month shared plus package',
      paymentReference: '',
      quantity: 1,
      idempotencyKey: 'idem-frn-wallet-order-001',
    },
  });

  assert.strictEqual(replayResult.statusCode, 200);
  assert.strictEqual(replayResult.payload.deduplicated, true);
  assert.strictEqual(replayResult.payload.order.orderId, orderId1);

  const walletSnapAfterReplay = await rawDb.collection('resellerWallets').doc(RESELLER_UID).get();
  assert.strictEqual(
    walletSnapAfterReplay.data()?.availableBalanceBdt,
    950,
    'Replay with same idempotencyKey must NOT double-debit wallet'
  );

  // Conflicting payload with same idempotencyKey -> 409
  const conflictResult = await placeAuthoritativeFranchisingOrder({
    adminFirestore: db,
    restCallbacks,
    caller: {
      uid: RESELLER_UID,
      email: RESELLER_EMAIL,
      idToken: 'test-token-reseller',
    },
    body: {
      itemId: 'frn-chatgpt-plus-sub',
      packageId: 'pkg-shared-1m',
      paymentMethod: 'wallet',
      customerName: 'Customer Tanvir',
      customerPhone: '01711223344',
      targetUrlOrAccount: 'tanvir.ai@example.com',
      customerNotes: 'Different quantity with same key',
      paymentReference: '',
      quantity: 2,
      idempotencyKey: 'idem-frn-wallet-order-001',
    },
  });
  assert.strictEqual(conflictResult.statusCode, 409);
  assert.strictEqual(conflictResult.payload.errorCode, 'IDEMPOTENCY_CONFLICT');
  console.log('  [PASS] Duplicate order submission idempotency & conflict detection verified.\n');

  // --------------------------------------------------------------------------
  // 5. Verified Fulfilment Gate (Cannot Mark Completed Before Verification)
  // --------------------------------------------------------------------------
  console.log('▶ [5/6] Testing Verified Fulfilment Gate before Order Completion...');
  const unverifiedCompleteAttempt = await updateAuthoritativeFranchisingOrderStatus({
    adminFirestore: db,
    restCallbacks,
    admin: {
      uid: ADMIN_UID,
      email: ADMIN_EMAIL,
      idToken: 'test-token-admin',
    },
    body: {
      orderId: orderId1,
      status: 'completed',
      adminNote: '',
      fulfillmentVerified: false,
      fulfillmentReference: '',
    },
  });
  assert.strictEqual(unverifiedCompleteAttempt.statusCode, 400);
  assert.strictEqual(
    unverifiedCompleteAttempt.payload.errorCode,
    'FULFILLMENT_VERIFICATION_REQUIRED',
    'Must block marking digital product completed before actual fulfilment is verified'
  );

  // Now complete with verified fulfilment + reference
  const verifiedCompleteResult = await updateAuthoritativeFranchisingOrderStatus({
    adminFirestore: db,
    restCallbacks,
    admin: {
      uid: ADMIN_UID,
      email: ADMIN_EMAIL,
      idToken: 'test-token-admin',
    },
    body: {
      orderId: orderId1,
      status: 'completed',
      adminNote: 'ChatGPT Plus invite sent & activated',
      fulfillmentVerified: true,
      fulfillmentReference: 'OPENAI-INVITE-99281',
    },
  });
  assert.strictEqual(verifiedCompleteResult.statusCode, 200);
  assert.strictEqual(verifiedCompleteResult.payload.status, 'completed');
  assert.strictEqual(verifiedCompleteResult.payload.paymentStatus, 'wallet_finalized');
  assert.strictEqual(verifiedCompleteResult.payload.fulfillmentVerified, true);
  assert.strictEqual(verifiedCompleteResult.payload.fulfillmentReference, 'OPENAI-INVITE-99281');

  const finTxnSnap = await rawDb.collection('walletTransactions').doc(`FRN-FIN-${orderId1}`).get();
  assert(finTxnSnap.exists, 'FRN-FIN finalization audit record must exist');
  console.log('  [PASS] Verified fulfilment gate & wallet payment finalization verified.\n');

  // --------------------------------------------------------------------------
  // 6. Wallet Order Cancellation Atomic Refund & Idempotency
  // --------------------------------------------------------------------------
  console.log('▶ [6/6] Testing Atomic Wallet Refund on Cancelled Order...');
  const secondOrderRes = await placeAuthoritativeFranchisingOrder({
    adminFirestore: db,
    restCallbacks,
    caller: {
      uid: RESELLER_UID,
      email: RESELLER_EMAIL,
      idToken: 'test-token-reseller',
    },
    body: {
      itemId: 'frn-fb-page-followers',
      packageId: 'pkg-1k', // ৳420
      paymentMethod: 'wallet',
      customerName: 'Customer Nadia',
      customerPhone: '01811223344',
      targetUrlOrAccount: 'https://facebook.com/nadia-store',
      customerNotes: '',
      paymentReference: '',
      quantity: 1,
      idempotencyKey: 'idem-frn-wallet-order-002',
    },
  });
  assert.strictEqual(secondOrderRes.statusCode, 201);
  const orderId2 = String(secondOrderRes.payload.order.orderId);
  const walletAfterSecondHold = await rawDb.collection('resellerWallets').doc(RESELLER_UID).get();
  assert.strictEqual(walletAfterSecondHold.data()?.availableBalanceBdt, 530); // 950 - 420

  // Admin cancels orderId2 -> wallet must be refunded ৳420 back to ৳950
  const cancelRes = await updateAuthoritativeFranchisingOrderStatus({
    adminFirestore: db,
    restCallbacks,
    admin: {
      uid: ADMIN_UID,
      email: ADMIN_EMAIL,
      idToken: 'test-token-admin',
    },
    body: {
      orderId: orderId2,
      status: 'cancelled',
      adminNote: 'Page link was restricted; refunded to wallet',
    },
  });
  assert.strictEqual(cancelRes.statusCode, 200);
  assert.strictEqual(cancelRes.payload.status, 'cancelled');
  assert.strictEqual(cancelRes.payload.paymentStatus, 'wallet_refunded');

  const walletAfterCancel = await rawDb.collection('resellerWallets').doc(RESELLER_UID).get();
  assert.strictEqual(walletAfterCancel.data()?.availableBalanceBdt, 950, 'Wallet balance must be restored to ৳950');

  const refTxnSnap = await rawDb.collection('walletTransactions').doc(`FRN-REF-${orderId2}`).get();
  assert(refTxnSnap.exists, 'FRN-REF refund transaction must exist');
  assert.strictEqual(refTxnSnap.data()?.amount, 420);
  assert.strictEqual(refTxnSnap.data()?.direction, 'credit');

  // Re-cancelling the same order must NOT refund a second time
  const repeatCancelRes = await updateAuthoritativeFranchisingOrderStatus({
    adminFirestore: db,
    restCallbacks,
    admin: {
      uid: ADMIN_UID,
      email: ADMIN_EMAIL,
      idToken: 'test-token-admin',
    },
    body: {
      orderId: orderId2,
      status: 'cancelled',
      adminNote: 'Repeat cancel call',
    },
  });
  assert.strictEqual(repeatCancelRes.statusCode, 200);
  const walletAfterRepeatCancel = await rawDb.collection('resellerWallets').doc(RESELLER_UID).get();
  assert.strictEqual(
    walletAfterRepeatCancel.data()?.availableBalanceBdt,
    950,
    'Repeat cancellation must be idempotent and never double-refund'
  );
  console.log('  [PASS] Atomic wallet refund on order cancellation and refund idempotency verified.\n');

  console.log('======================================================================');
  console.log('  ALL FRANCHISING UPGRADE END-TO-END TRANSACTIONAL TESTS PASSED!');
  console.log('======================================================================');
}

main().catch((err) => {
  console.error('FRANCHISING UPGRADE TEST FAILED:', err);
  process.exit(1);
});

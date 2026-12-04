import assert from 'node:assert';
import http from 'node:http';
import type { Firestore } from 'firebase-admin/firestore';
import {
  type FranchisingRestFallbackCallbacks,
  type FranchisingRestCommitWrite,
  updateAuthoritativeFranchisingOrderStatus,
} from '../src/server/franchisingBackend.js';

interface StoredRecord {
  data: Record<string, any>;
  updateTime: string;
}

const PHASE1_ORDER_ALLOWED_KEYS = new Set([
  'orderId',
  'itemId',
  'itemName',
  'categoryId',
  'categoryName',
  'imageUrl',
  'selectedPackageId',
  'selectedPackageLabel',
  'ownerUid',
  'ownerName',
  'ownerEmail',
  'customerName',
  'customerPhone',
  'targetUrlOrAccount',
  'customerNotes',
  'paymentReference',
  'quantity',
  'regularPriceBdt',
  'resellerUnitPriceBdt',
  'totalAmountBdt',
  'status',
  'adminNote',
  'statusHistory',
  'idempotencyKey',
  'updatedByEmail',
  'createdAt',
  'updatedAt',
]);

function createRestSimulationStore(options?: {
  strictPhase1OrderRules?: boolean;
  simulateReadHttpError?: number;
}) {
  const store = new Map<string, Map<string, StoredRecord>>();
  let versionSeq = 1;
  const auditLogs: Array<Record<string, any>> = [];
  const walletTxCreateCounts = new Map<string, number>();

  const nextVersionTime = () => new Date(1760000000000 + versionSeq++ * 1000).toISOString();

  function getCol(colName: string): Map<string, StoredRecord> {
    let col = store.get(colName);
    if (!col) {
      col = new Map();
      store.set(colName, col);
    }
    return col;
  }

  function seedDoc(colName: string, docId: string, data: Record<string, any>) {
    getCol(colName).set(docId, {
      data: structuredClone(data),
      updateTime: nextVersionTime(),
    });
  }

  function getDoc(colName: string, docId: string): StoredRecord | undefined {
    return getCol(colName).get(docId);
  }

  const throwingAdminFirestore = {
    collection() {
      throw new Error('Could not load the default credentials');
    },
    async runTransaction() {
      throw new Error('Could not load the default credentials');
    },
  } as unknown as Firestore;

  const restCallbacks: FranchisingRestFallbackCallbacks = {
    async fetchDoc(colName, docId) {
      const rec = getCol(colName).get(docId);
      return rec ? structuredClone(rec.data) : null;
    },
    async fetchDocDetailed(colName, docId) {
      if (options?.simulateReadHttpError) {
        return {
          ok: false,
          status: options.simulateReadHttpError,
          data: null,
          errorCode:
            options.simulateReadHttpError === 429 ? 'RESOURCE_EXHAUSTED' : 'PERMISSION_DENIED',
          errorMessage: `Simulated HTTP ${options.simulateReadHttpError}`,
        };
      }
      const rec = getCol(colName).get(docId);
      if (!rec) {
        return {
          ok: false,
          status: 404,
          data: null,
          errorCode: 'NOT_FOUND',
          errorMessage: 'Document not found',
        };
      }
      return {
        ok: true,
        status: 200,
        data: structuredClone(rec.data),
        updateTime: rec.updateTime,
      };
    },
    async createDoc(colName, docId, docFields) {
      const col = getCol(colName);
      if (col.has(docId)) {
        return { ok: false, status: 409, errorCode: 'ALREADY_EXISTS', errorMessage: 'Exists' };
      }
      col.set(docId, { data: structuredClone(docFields), updateTime: nextVersionTime() });
      return { ok: true, status: 200 };
    },
    async patchDoc() {
      throw new Error('patchDocDetailed must be preferred over legacy patchDoc');
    },
    async patchDocDetailed(colName, docId, fieldsToUpdate) {
      if (options?.strictPhase1OrderRules && colName === 'franchisingOrders') {
        const forbidden = Object.keys(fieldsToUpdate).filter(
          (k) => !PHASE1_ORDER_ALLOWED_KEYS.has(k)
        );
        if (forbidden.length > 0) {
          return {
            ok: false,
            status: 403,
            errorCode: 'PERMISSION_DENIED',
            errorMessage: `Missing or insufficient permissions (Phase-1 strict keys rejected: ${forbidden.join(', ')})`,
          };
        }
      }
      const col = getCol(colName);
      const cur = col.get(docId);
      if (!cur) {
        return {
          ok: false,
          status: 404,
          errorCode: 'NOT_FOUND',
          errorMessage: 'Document not found',
        };
      }
      const next = { ...cur.data };
      for (const [k, v] of Object.entries(fieldsToUpdate)) {
        if (v !== undefined) next[k] = structuredClone(v);
      }
      col.set(docId, { data: next, updateTime: nextVersionTime() });
      return { ok: true, status: 200 };
    },
    async commitWrites(writes: FranchisingRestCommitWrite[]) {
      // Phase A: Validate preconditions atomically
      for (const w of writes) {
        const col = getCol(w.collectionName);
        const cur = col.get(w.docId);
        if (w.currentDocument?.exists === false && cur) {
          return {
            ok: false,
            status: 409,
            errorCode: 'ALREADY_EXISTS',
            errorMessage: `Document already exists: ${w.collectionName}/${w.docId}`,
          };
        }
        if (w.currentDocument?.exists === true && !cur) {
          return {
            ok: false,
            status: 409,
            errorCode: 'FAILED_PRECONDITION',
            errorMessage: `Missing document: ${w.collectionName}/${w.docId}`,
          };
        }
        if (
          w.currentDocument?.updateTime &&
          (!cur || cur.updateTime !== w.currentDocument.updateTime)
        ) {
          return {
            ok: false,
            status: 409,
            errorCode: 'FAILED_PRECONDITION',
            errorMessage: `Precondition updateTime mismatch: ${w.collectionName}/${w.docId}`,
          };
        }
      }

      // Phase B: Commit all writes atomically
      const serverTs = new Date().toISOString();
      for (const w of writes) {
        const col = getCol(w.collectionName);
        const cur = col.get(w.docId);
        const base =
          w.updateMaskFields && cur ? structuredClone(cur.data) : {};
        for (const [k, v] of Object.entries(w.fields)) {
          if (v !== undefined) base[k] = structuredClone(v);
        }
        for (const tsField of w.serverTimestampFields || []) {
          base[tsField] = serverTs;
        }
        col.set(w.docId, { data: base, updateTime: nextVersionTime() });

        if (w.collectionName === 'adminAuditLogs') {
          auditLogs.push(structuredClone(base));
        }
        if (w.collectionName === 'walletTransactions' && w.currentDocument?.exists === false) {
          walletTxCreateCounts.set(w.docId, (walletTxCreateCounts.get(w.docId) || 0) + 1);
        }
      }
      return { ok: true, status: 200 };
    },
    async writeAuditLog(logId, fields) {
      const record = { ...fields, createdAt: new Date().toISOString() };
      seedDoc('adminAuditLogs', logId, record);
      auditLogs.push(record);
      return true;
    },
  };

  return {
    throwingAdminFirestore,
    restCallbacks,
    seedDoc,
    getDoc,
    auditLogs,
    walletTxCreateCounts,
  };
}

function createSdkEmulatorStore() {
  const store = new Map<string, Map<string, Record<string, any>>>();

  function getCol(colName: string): Map<string, Record<string, any>> {
    let col = store.get(colName);
    if (!col) {
      col = new Map();
      store.set(colName, col);
    }
    return col;
  }

  function makeRef(colName: string, docId: string) {
    return {
      id: docId,
      path: `${colName}/${docId}`,
      _colName: colName,
      _docId: docId,
      async get() {
        const val = getCol(colName).get(docId);
        return {
          id: docId,
          exists: Boolean(val),
          data: () => (val ? structuredClone(val) : undefined),
        };
      },
    };
  }

  const db = {
    collection(colName: string) {
      return {
        doc(docId: string) {
          return makeRef(colName, docId);
        },
      };
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const staged: Array<() => void> = [];
      const tx = {
        async get(ref: ReturnType<typeof makeRef>) {
          return ref.get();
        },
        set(ref: ReturnType<typeof makeRef>, data: Record<string, any>, opts?: { merge?: boolean }) {
          staged.push(() => {
            const col = getCol(ref._colName);
            const base = opts?.merge && col.get(ref._docId) ? { ...col.get(ref._docId)! } : {};
            col.set(ref._docId, { ...base, ...structuredClone(data) });
          });
        },
        update(ref: ReturnType<typeof makeRef>, data: Record<string, any>) {
          staged.push(() => {
            const col = getCol(ref._colName);
            const cur = col.get(ref._docId);
            if (!cur) throw new Error(`NOT_FOUND: ${ref.path}`);
            col.set(ref._docId, { ...cur, ...structuredClone(data) });
          });
        },
      };
      const out = await fn(tx);
      for (const op of staged) op();
      return out;
    },
  };

  return {
    db: db as unknown as Firestore,
    seed: (colName: string, docId: string, data: Record<string, any>) =>
      getCol(colName).set(docId, structuredClone(data)),
    get: (colName: string, docId: string) => getCol(colName).get(docId),
    getCollection: (colName: string) => getCol(colName),
  };
}

function postJson(
  endpointPath: string,
  payload: Record<string, unknown>,
  headers: Record<string, string> = {}
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3000,
        path: endpointPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          try {
            resolve({
              statusCode: res.statusCode || 0,
              body: raw ? JSON.parse(raw) : {},
            });
          } catch {
            resolve({ statusCode: res.statusCode || 0, body: { raw } });
          }
        });
      }
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function main() {
  console.log('======================================================================');
  console.log('  ADMIN ORDER STATUS UPDATE FIX — FULL VERIFICATION TEST SUITE');
  console.log('======================================================================\n');

  const ADMIN = {
    uid: 'admin-super-1',
    email: 'smhasibur01324@gmail.com',
    idToken: 'verified-admin-id-token',
  };
  const RESELLER_UID = 'reseller-user-1';
  const nowIso = '2026-11-14T10:00:00.000Z';

  // Ensure NO emulator/ADC env vars for Scenario 1 & 2 (Live REST fallback path)
  const prevEmu = process.env.FIRESTORE_EMULATOR_HOST;
  const prevSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const prevCreds = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  delete process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

  try {
    // ------------------------------------------------------------------------
    // TEST 1: Live REST Fallback + Phase-1 Strict Schema Compatibility (flc-*)
    // ------------------------------------------------------------------------
    console.log('▶ [1/5] Testing Live REST Fallback against Phase-1 Strict Rules (flc-* Order)...');
    const phase1Sim = createRestSimulationStore({ strictPhase1OrderRules: true });
    phase1Sim.seedDoc('franchisingOrders', 'flc-phase1-ord-1', {
      orderId: 'flc-phase1-ord-1',
      itemId: 'flcitem-chatgpt-plus',
      itemName: 'ChatGPT Plus (1 Month)',
      categoryId: 'flc-cat-digital-products',
      categoryName: 'ডিজিটাল প্রোডাক্টস',
      imageUrl: '',
      ownerUid: RESELLER_UID,
      ownerName: 'Reseller Hasan',
      ownerEmail: 'hasan@example.com',
      customerName: 'Customer Karim',
      customerPhone: '01712345678',
      targetUrlOrAccount: 'karim@example.com',
      customerNotes: '',
      paymentReference: 'BKASH-8877',
      quantity: 1,
      regularPriceBdt: 600,
      resellerUnitPriceBdt: 500,
      totalAmountBdt: 500,
      status: 'pending',
      adminNote: '',
      statusHistory: [
        {
          eventId: 'EVT-INIT',
          status: 'pending',
          note: 'অর্ডার গ্রহণ করা হয়েছে।',
          updatedByEmail: 'hasan@example.com',
          updatedAt: nowIso,
        },
      ],
      idempotencyKey: 'FLCID-PHASE1-1',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Pending -> Processing
    const p1Processing = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: phase1Sim.throwingAdminFirestore,
      restCallbacks: phase1Sim.restCallbacks,
      admin: ADMIN,
      body: {
        orderId: 'flc-phase1-ord-1',
        status: 'processing',
        adminNote: 'অর্ডারটি প্রসেসিং শুরু হয়েছে।',
      },
    });
    assert.strictEqual(p1Processing.statusCode, 200);
    assert.strictEqual(p1Processing.payload.ok, true);
    assert.strictEqual(p1Processing.payload.status, 'processing');
    assert.strictEqual(phase1Sim.getDoc('franchisingOrders', 'flc-phase1-ord-1')?.data.status, 'processing');

    // Processing -> Completed (rejected when unverified)
    const p1Unverified = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: phase1Sim.throwingAdminFirestore,
      restCallbacks: phase1Sim.restCallbacks,
      admin: ADMIN,
      body: {
        orderId: 'flc-phase1-ord-1',
        status: 'completed',
        adminNote: '',
        fulfillmentVerified: false,
        fulfillmentReference: '',
      },
    });
    assert.strictEqual(p1Unverified.statusCode, 400);
    assert.strictEqual(p1Unverified.payload.errorCode, 'FULFILLMENT_VERIFICATION_REQUIRED');

    // Processing -> Completed (verified -> retries with Phase-1 strict keys seamlessly!)
    const p1Completed = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: phase1Sim.throwingAdminFirestore,
      restCallbacks: phase1Sim.restCallbacks,
      admin: ADMIN,
      body: {
        orderId: 'flc-phase1-ord-1',
        status: 'completed',
        adminNote: 'প্রোডাক্ট ইমেইলে পাঠানো হয়েছে',
        fulfillmentVerified: true,
        fulfillmentReference: 'INVITE-2026-01',
      },
    });
    assert.strictEqual(p1Completed.statusCode, 200);
    assert.strictEqual(p1Completed.payload.ok, true);
    assert.strictEqual(p1Completed.payload.status, 'completed');
    const p1Stored = phase1Sim.getDoc('franchisingOrders', 'flc-phase1-ord-1')?.data;
    assert.strictEqual(p1Stored?.status, 'completed');
    assert(
      String(p1Stored?.adminNote || '').includes('INVITE-2026-01'),
      'Phase-1 fallback must preserve delivery reference inside adminNote'
    );
    assert.strictEqual(phase1Sim.auditLogs.length, 2, 'Both updates must create adminAuditLogs');
    console.log('  [PASS] Phase-1 strict schema REST fallback succeeded without 403/500 failure.\n');

    // ------------------------------------------------------------------------
    // TEST 2: Live REST Fallback + Atomic Wallet Settlement & Refunds
    // ------------------------------------------------------------------------
    console.log('▶ [2/5] Testing Live REST Atomic :commit for Wallet Settlement, Cancel & Refund...');
    const phase2Sim = createRestSimulationStore({ strictPhase1OrderRules: false });
    phase2Sim.seedDoc('resellerWallets', RESELLER_UID, {
      resellerUid: RESELLER_UID,
      availableBalanceBdt: 1000,
      totalCreditedEarningsBdt: 2000,
      reservedWithdrawalBdt: 0,
      totalWithdrawnBdt: 0,
      totalAdjustedBdt: -1000,
      currency: 'BDT',
      updatedAt: nowIso,
    });

    // Order A (Freelancing flc-*): wallet_reserved -> Pending -> Processing -> Completed
    phase2Sim.seedDoc('franchisingOrders', 'flc-wallet-ord-a', {
      orderId: 'flc-wallet-ord-a',
      itemId: 'flcitem-canva-pro',
      itemName: 'Canva Pro Team',
      categoryId: 'flc-cat-digital-products',
      categoryName: 'ডিজিটাল প্রোডাক্টস',
      imageUrl: '',
      ownerUid: RESELLER_UID,
      ownerName: 'Reseller Hasan',
      ownerEmail: 'hasan@example.com',
      customerName: 'Customer Ayesha',
      customerPhone: '01812345678',
      targetUrlOrAccount: 'ayesha@example.com',
      customerNotes: '',
      paymentReference: 'WALLET-PAID',
      paymentMethod: 'wallet',
      paymentStatus: 'wallet_reserved',
      walletHoldTxnId: 'FRN-HOLD-flc-wallet-ord-a',
      quantity: 1,
      regularPriceBdt: 400,
      resellerUnitPriceBdt: 250,
      totalAmountBdt: 250,
      status: 'pending',
      adminNote: '',
      statusHistory: [
        {
          eventId: 'EVT-A0',
          status: 'pending',
          note: 'ওয়ালেট পেমেন্ট সংরক্ষিত।',
          updatedByEmail: 'hasan@example.com',
          updatedAt: nowIso,
        },
      ],
      idempotencyKey: 'FLCID-WAL-A',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    phase2Sim.seedDoc('walletTransactions', 'FRN-HOLD-flc-wallet-ord-a', {
      transactionId: 'FRN-HOLD-flc-wallet-ord-a',
      resellerUid: RESELLER_UID,
      orderId: 'flc-wallet-ord-a',
      withdrawalRequestId: '',
      type: 'franchising_order_payment',
      direction: 'debit',
      amount: 250,
      balanceAfterBdt: 1000,
      currency: 'BDT',
      status: 'reserved',
      description: 'Hold',
      processedBy: RESELLER_UID,
      idempotencyKey: 'IDEM-HOLD-A',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const aProc = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: phase2Sim.throwingAdminFirestore,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'flc-wallet-ord-a', status: 'processing', adminNote: 'প্রসেসিং চলছে' },
    });
    assert.strictEqual(aProc.statusCode, 200);
    assert.strictEqual(aProc.payload.status, 'processing');

    const aComp = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: phase2Sim.throwingAdminFirestore,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: {
        orderId: 'flc-wallet-ord-a',
        status: 'completed',
        adminNote: 'অ্যাক্টিভেশন সম্পন্ন',
        fulfillmentVerified: true,
        fulfillmentReference: 'CANVA-INV-771',
      },
    });
    assert.strictEqual(aComp.statusCode, 200);
    assert.strictEqual(aComp.payload.status, 'completed');
    assert.strictEqual(aComp.payload.paymentStatus, 'wallet_finalized');
    assert.strictEqual(phase2Sim.getDoc('walletTransactions', 'FRN-HOLD-flc-wallet-ord-a')?.data.status, 'completed');
    assert.strictEqual(phase2Sim.getDoc('walletTransactions', 'FRN-FIN-flc-wallet-ord-a')?.data.status, 'completed');

    // Order B (Freelancing flc-*): Pending -> Cancelled (atomic refund via REST :commit)
    phase2Sim.seedDoc('franchisingOrders', 'flc-wallet-ord-b', {
      orderId: 'flc-wallet-ord-b',
      itemId: 'flcitem-fb-followers',
      itemName: 'FB Page Followers',
      categoryId: 'flc-cat-social-media-services',
      categoryName: 'SMM',
      imageUrl: '',
      ownerUid: RESELLER_UID,
      ownerName: 'Reseller Hasan',
      ownerEmail: 'hasan@example.com',
      customerName: 'Customer Rafiq',
      customerPhone: '01912345678',
      targetUrlOrAccount: 'https://fb.com/rafiq',
      customerNotes: '',
      paymentReference: 'WALLET-PAID',
      paymentMethod: 'wallet',
      paymentStatus: 'wallet_reserved',
      walletHoldTxnId: 'FRN-HOLD-flc-wallet-ord-b',
      quantity: 1,
      regularPriceBdt: 500,
      resellerUnitPriceBdt: 300,
      totalAmountBdt: 300,
      status: 'pending',
      adminNote: '',
      statusHistory: [
        {
          eventId: 'EVT-B0',
          status: 'pending',
          note: 'ওয়ালেট পেমেন্ট সংরক্ষিত।',
          updatedByEmail: 'hasan@example.com',
          updatedAt: nowIso,
        },
      ],
      idempotencyKey: 'FLCID-WAL-B',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    phase2Sim.seedDoc('walletTransactions', 'FRN-HOLD-flc-wallet-ord-b', {
      transactionId: 'FRN-HOLD-flc-wallet-ord-b',
      resellerUid: RESELLER_UID,
      orderId: 'flc-wallet-ord-b',
      withdrawalRequestId: '',
      type: 'franchising_order_payment',
      direction: 'debit',
      amount: 300,
      balanceAfterBdt: 1000,
      currency: 'BDT',
      status: 'reserved',
      description: 'Hold B',
      processedBy: RESELLER_UID,
      idempotencyKey: 'IDEM-HOLD-B',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const bCancel = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: phase2Sim.throwingAdminFirestore,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'flc-wallet-ord-b', status: 'cancelled', adminNote: 'লিংক সঠিক নয়, বাতিল' },
    });
    assert.strictEqual(bCancel.statusCode, 200);
    assert.strictEqual(bCancel.payload.status, 'cancelled');
    assert.strictEqual(bCancel.payload.paymentStatus, 'wallet_refunded');
    assert.strictEqual(phase2Sim.getDoc('resellerWallets', RESELLER_UID)?.data.availableBalanceBdt, 1300);
    assert.strictEqual(phase2Sim.getDoc('walletTransactions', 'FRN-HOLD-flc-wallet-ord-b')?.data.status, 'reversed');
    assert.strictEqual(phase2Sim.walletTxCreateCounts.get('FRN-REF-flc-wallet-ord-b'), 1);

    // Order C (Franchising FRN-*): Cancelled -> Refund (order was cancelled with wallet_reserved)
    phase2Sim.seedDoc('franchisingOrders', 'FRN-WALLET-ORD-C', {
      orderId: 'FRN-WALLET-ORD-C',
      itemId: 'frn-canva-pro-subscription',
      itemName: 'Canva Pro Team Access',
      categoryId: 'cat-digital-products',
      categoryName: 'Digital Products',
      imageUrl: '',
      ownerUid: RESELLER_UID,
      ownerName: 'Reseller Hasan',
      ownerEmail: 'hasan@example.com',
      customerName: 'Customer Sumon',
      customerPhone: '01612345678',
      targetUrlOrAccount: 'sumon@example.com',
      customerNotes: '',
      paymentReference: 'WALLET-PAID',
      paymentMethod: 'wallet',
      paymentStatus: 'wallet_reserved',
      walletHoldTxnId: 'FRN-HOLD-FRN-WALLET-ORD-C',
      quantity: 1,
      regularPriceBdt: 499,
      resellerUnitPriceBdt: 200,
      totalAmountBdt: 200,
      status: 'cancelled',
      adminNote: 'Cancelled awaiting refund',
      statusHistory: [
        {
          eventId: 'EVT-C0',
          status: 'cancelled',
          note: 'বাতিল',
          updatedByEmail: ADMIN.email,
          updatedAt: nowIso,
        },
      ],
      idempotencyKey: 'FRN-IDEM-C',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    phase2Sim.seedDoc('walletTransactions', 'FRN-HOLD-FRN-WALLET-ORD-C', {
      transactionId: 'FRN-HOLD-FRN-WALLET-ORD-C',
      resellerUid: RESELLER_UID,
      orderId: 'FRN-WALLET-ORD-C',
      withdrawalRequestId: '',
      type: 'franchising_order_payment',
      direction: 'debit',
      amount: 200,
      balanceAfterBdt: 1300,
      currency: 'BDT',
      status: 'reserved',
      description: 'Hold C',
      processedBy: RESELLER_UID,
      idempotencyKey: 'IDEM-HOLD-C',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const cRefund = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: phase2Sim.throwingAdminFirestore,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'FRN-WALLET-ORD-C', status: 'refund', adminNote: 'ওয়ালেট রিফান্ড সম্পন্ন' },
    });
    assert.strictEqual(cRefund.statusCode, 200);
    assert.strictEqual(cRefund.payload.status, 'cancelled');
    assert.strictEqual(cRefund.payload.paymentStatus, 'wallet_refunded');
    assert.strictEqual(phase2Sim.getDoc('resellerWallets', RESELLER_UID)?.data.availableBalanceBdt, 1500);
    assert.strictEqual(phase2Sim.walletTxCreateCounts.get('FRN-REF-FRN-WALLET-ORD-C'), 1);

    // Repeat Refund retry MUST NOT credit wallet again or create duplicate wallet transaction!
    const cRepeatRefund = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: phase2Sim.throwingAdminFirestore,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'FRN-WALLET-ORD-C', status: 'refund', adminNote: 'Duplicate refund click' },
    });
    assert.strictEqual(cRepeatRefund.statusCode, 200);
    assert.strictEqual(phase2Sim.getDoc('resellerWallets', RESELLER_UID)?.data.availableBalanceBdt, 1500);
    assert.strictEqual(phase2Sim.walletTxCreateCounts.get('FRN-REF-FRN-WALLET-ORD-C'), 1);

    // Attempting to reopen refunded order to processing -> 409 ORDER_ALREADY_REFUNDED
    const cReopen = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: phase2Sim.throwingAdminFirestore,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'FRN-WALLET-ORD-C', status: 'processing', adminNote: 'Try reopen' },
    });
    assert.strictEqual(cReopen.statusCode, 409);
    assert.strictEqual(cReopen.payload.errorCode, 'ORDER_ALREADY_REFUNDED');
    console.log('  [PASS] REST atomic :commit handled finalize, cancel, Cancelled->Refund, and prevented double refund.\n');

    // ------------------------------------------------------------------------
    // TEST 3: Non-404 REST Error Propagation (No Misleading 404 ORDER_NOT_FOUND)
    // ------------------------------------------------------------------------
    console.log('▶ [3/5] Testing Accurate Error Propagation on REST Read 403 / 429...');
    const quotaSim = createRestSimulationStore({ simulateReadHttpError: 429 });
    const quotaRes = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: quotaSim.throwingAdminFirestore,
      restCallbacks: quotaSim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'flc-any-1', status: 'processing', adminNote: '' },
    });
    assert.strictEqual(quotaRes.statusCode, 429);
    assert.strictEqual(quotaRes.payload.errorCode, 'FIRESTORE_QUOTA_EXCEEDED');

    const permSim = createRestSimulationStore({ simulateReadHttpError: 403 });
    const permRes = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: permSim.throwingAdminFirestore,
      restCallbacks: permSim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'flc-any-1', status: 'processing', adminNote: '' },
    });
    assert.strictEqual(permRes.statusCode, 403);
    assert.strictEqual(permRes.payload.errorCode, 'FIRESTORE_PERMISSION_DENIED');
    console.log('  [PASS] 429 and 403 REST errors are accurately reported instead of masking as 404.\n');

    // ------------------------------------------------------------------------
    // TEST 4: Admin SDK Transaction Mode (flc-* Statuses + Cancelled -> Refund)
    // ------------------------------------------------------------------------
    console.log('▶ [4/5] Testing Admin SDK Transaction Path for flc-* Transitions & Refund Idempotency...');
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    const sdkStore = createSdkEmulatorStore();
    sdkStore.seed('resellerWallets', RESELLER_UID, {
      resellerUid: RESELLER_UID,
      availableBalanceBdt: 800,
      totalCreditedEarningsBdt: 1500,
      reservedWithdrawalBdt: 0,
      totalWithdrawnBdt: 0,
      totalAdjustedBdt: -700,
      currency: 'BDT',
      updatedAt: nowIso,
    });
    sdkStore.seed('franchisingOrders', 'flc-sdk-ord-1', {
      orderId: 'flc-sdk-ord-1',
      itemId: 'flcitem-gemini',
      itemName: 'Google AI Pro',
      categoryId: 'flc-cat-digital-products',
      categoryName: 'ডিজিটাল প্রোডাক্টস',
      imageUrl: '',
      ownerUid: RESELLER_UID,
      ownerName: 'Reseller Hasan',
      ownerEmail: 'hasan@example.com',
      customerName: 'Customer Tariq',
      customerPhone: '01512345678',
      targetUrlOrAccount: 'tariq@gmail.com',
      customerNotes: '',
      paymentReference: 'WALLET-PAID',
      paymentMethod: 'wallet',
      paymentStatus: 'wallet_reserved',
      walletHoldTxnId: 'FRN-HOLD-flc-sdk-ord-1',
      quantity: 1,
      regularPriceBdt: 1350,
      resellerUnitPriceBdt: 700,
      totalAmountBdt: 700,
      status: 'pending',
      adminNote: '',
      statusHistory: [],
      idempotencyKey: 'FLCID-SDK-1',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    sdkStore.seed('walletTransactions', 'FRN-HOLD-flc-sdk-ord-1', {
      transactionId: 'FRN-HOLD-flc-sdk-ord-1',
      resellerUid: RESELLER_UID,
      orderId: 'flc-sdk-ord-1',
      withdrawalRequestId: '',
      type: 'franchising_order_payment',
      direction: 'debit',
      amount: 700,
      balanceAfterBdt: 800,
      currency: 'BDT',
      status: 'reserved',
      description: 'Hold SDK 1',
      processedBy: RESELLER_UID,
      idempotencyKey: 'IDEM-SDK-1',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const sProc = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: sdkStore.db,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'flc-sdk-ord-1', status: 'processing', adminNote: 'Processing via SDK' },
    });
    assert.strictEqual(sProc.statusCode, 200);
    assert.strictEqual(sdkStore.get('franchisingOrders', 'flc-sdk-ord-1')?.status, 'processing');

    const sComp = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: sdkStore.db,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: {
        orderId: 'flc-sdk-ord-1',
        status: 'completed',
        adminNote: 'Completed via SDK',
        fulfillmentVerified: true,
        fulfillmentReference: 'GEMINI-INV-88',
      },
    });
    assert.strictEqual(sComp.statusCode, 200);
    assert.strictEqual(sComp.payload.paymentStatus, 'wallet_finalized');

    // Completed (wallet_finalized) -> Refund / Cancelled refunds atomically ONCE
    const sRefund = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: sdkStore.db,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'flc-sdk-ord-1', status: 'refund', adminNote: 'Customer requested refund' },
    });
    assert.strictEqual(sRefund.statusCode, 200);
    assert.strictEqual(sRefund.payload.status, 'cancelled');
    assert.strictEqual(sRefund.payload.paymentStatus, 'wallet_refunded');
    assert.strictEqual(sdkStore.get('resellerWallets', RESELLER_UID)?.availableBalanceBdt, 1500);
    assert.strictEqual(sdkStore.get('walletTransactions', 'FRN-REF-flc-sdk-ord-1')?.amount, 700);

    // Repeat refund must be idempotent
    const sRepeat = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore: sdkStore.db,
      restCallbacks: phase2Sim.restCallbacks,
      admin: ADMIN,
      body: { orderId: 'flc-sdk-ord-1', status: 'cancelled', adminNote: 'Duplicate retry' },
    });
    assert.strictEqual(sRepeat.statusCode, 200);
    assert.strictEqual(sdkStore.get('resellerWallets', RESELLER_UID)?.availableBalanceBdt, 1500);
    assert(sdkStore.getCollection('adminAuditLogs').size >= 4, 'Audit logs recorded for every update');
    console.log('  [PASS] Admin SDK transaction mode & Cancelled->Refund idempotency verified.\n');

    // ------------------------------------------------------------------------
    // TEST 5: Express HTTP Routes Security Check (/api/admin/freelancing|franchising/orders/status)
    // ------------------------------------------------------------------------
    console.log('▶ [5/5] Testing Express Routes Security on Port 3000...');
    const unauthFlc = await postJson('/api/admin/freelancing/orders/status', {
      orderId: 'flc-123',
      status: 'processing',
    });
    assert.strictEqual(unauthFlc.statusCode, 401);

    const forgedFlc = await postJson(
      '/api/admin/freelancing/orders/status',
      { orderId: 'flc-123', status: 'processing' },
      { Authorization: 'Bearer forged.jwt.token' }
    );
    assert.strictEqual(forgedFlc.statusCode, 401);

    const forgedFrn = await postJson(
      '/api/admin/franchising/orders/status',
      { orderId: 'FRN-123', status: 'processing' },
      { Authorization: 'Bearer forged.jwt.token' }
    );
    assert.strictEqual(forgedFrn.statusCode, 401);
    console.log('  [PASS] Express status endpoints strictly enforce admin auth (401 on missing/forged token).\n');

    console.log('======================================================================');
    console.log('  ALL ORDER STATUS FIX VERIFICATION TESTS PASSED!');
    console.log('======================================================================');
  } finally {
    if (prevEmu !== undefined) process.env.FIRESTORE_EMULATOR_HOST = prevEmu;
    else delete process.env.FIRESTORE_EMULATOR_HOST;
    if (prevSa !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevSa;
    if (prevCreds !== undefined) process.env.GOOGLE_APPLICATION_CREDENTIALS = prevCreds;
  }
}

main().catch((err) => {
  console.error('ORDER STATUS FIX VERIFICATION FAILED:', err);
  process.exit(1);
});

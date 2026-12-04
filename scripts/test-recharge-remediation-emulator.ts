import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { Timestamp } from 'firebase-admin/firestore';
import {
  adminAuth,
  adminFirestore,
  startServer,
} from '../server.js';
import {
  computeCallbackHmacSignature,
  type RechargeProviderAdapter,
} from '../src/server/mobileRechargeEngine.js';
import { createFirestoreAdminRechargeBackend } from '../src/server/mobileRechargeFirestoreBackend.js';

const SUPER_ADMIN_EMAIL = 'smhasibur01324@gmail.com';
const PASSWORD = 'TestPassword123!';

interface EmulatorTestUser {
  uid: string;
  email: string;
  idToken: string;
}

function getAuthEmulatorHost(): string {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!host) {
    throw new Error(
      'FIREBASE_AUTH_EMULATOR_HOST is not set. Run via `firebase emulators:exec --only firestore,auth`.'
    );
  }
  return host;
}

async function createAndSignInEmulatorUser(params: {
  email: string;
  displayName: string;
  emailVerified?: boolean;
}): Promise<EmulatorTestUser> {
  const authHost = getAuthEmulatorHost();
  const normalizedEmail = params.email.trim().toLowerCase();

  try {
    const existing = await adminAuth.getUserByEmail(normalizedEmail);
    await adminAuth.deleteUser(existing.uid);
  } catch {
    // User does not exist yet
  }

  const created = await adminAuth.createUser({
    email: normalizedEmail,
    password: PASSWORD,
    displayName: params.displayName,
    emailVerified: params.emailVerified !== false,
  });

  const signInUrl = `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-emulator-api-key`;
  const resp = await fetch(signInUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: normalizedEmail,
      password: PASSWORD,
      returnSecureToken: true,
    }),
  });
  const data = (await resp.json()) as {
    localId?: string;
    idToken?: string;
    error?: { message?: string };
  };
  assert.ok(resp.ok && data.idToken, `Emulator sign-in failed for ${normalizedEmail}: ${JSON.stringify(data)}`);

  return {
    uid: created.uid,
    email: normalizedEmail,
    idToken: data.idToken,
  };
}

async function seedUserAndWallet(params: {
  uid: string;
  email: string;
  name: string;
  role?: 'user' | 'admin';
  accountStatus?: 'active' | 'suspended' | 'blocked';
  initialBalanceBdt?: number;
}) {
  const now = Timestamp.now();
  await adminFirestore.collection('users').doc(params.uid).set({
    uid: params.uid,
    name: params.name,
    mobileNumber: '01711000111',
    phone: '01711000111',
    email: params.email,
    photoURL: '',
    role: params.role || 'user',
    accountType: 'reseller',
    registrationMethod: 'email_password',
    emailVerified: true,
    accountStatus: params.accountStatus || 'active',
    address: 'Dhaka',
    district: 'Dhaka',
    area: 'Mirpur',
    pageName: `${params.name} Store`,
    preferredLanguage: 'bn',
    createdAt: now,
    updatedAt: now,
  });

  if (typeof params.initialBalanceBdt === 'number') {
    await adminFirestore.collection('resellerWallets').doc(params.uid).set({
      resellerUid: params.uid,
      ownerUid: params.uid,
      hasWalletDocument: true,
      availableBalanceBdt: params.initialBalanceBdt,
      totalCreditedEarningsBdt: params.initialBalanceBdt,
      settledProfitBdt: params.initialBalanceBdt,
      pendingProfitBdt: 0,
      reservedWithdrawalBdt: 0,
      totalWithdrawnBdt: 0,
      totalAdjustedBdt: 0,
      totalDepositsBdt: 0,
      currency: 'BDT',
      updatedAt: now,
    });
  }
}

async function clearRechargeTestCollections() {
  const collections = [
    'mobileRechargeSettings',
    'mobileRechargeApiConfig',
    'mobileRechargeOrders',
    'mobileRechargeOffers',
    'mobileRechargeAuditLogs',
    'mobileRechargeIdempotency',
    'mobileRechargeCallbackEvents',
    'walletTransactions',
    'resellerWallets',
    'users',
    'admins',
  ];
  for (const col of collections) {
    const snap = await adminFirestore.collection(col).limit(500).get();
    if (snap.empty) continue;
    const batch = adminFirestore.batch();
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

function getBaseUrl(server: Server): string {
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Server did not bind to an ephemeral TCP port');
  }
  return `http://127.0.0.1:${addr.port}`;
}

async function apiJson(
  baseUrl: string,
  route: string,
  opts: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers || {}),
  };
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method || 'GET',
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, body: json };
}

function closeServer(server: Server | null | undefined): Promise<void> {
  if (!server) return Promise.resolve();
  return new Promise((resolve) => server.close(() => resolve()));
}

async function main() {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'FIRESTORE_EMULATOR_HOST must be set');
  assert.ok(process.env.FIREBASE_AUTH_EMULATOR_HOST, 'FIREBASE_AUTH_EMULATOR_HOST must be set');

  console.log('================================================================================');
  console.log(' MOBILE RECHARGE SECURITY REMEDIATION — LIVE MULTI-INSTANCE EMULATOR SUITE');
  console.log('================================================================================');
  console.log(`[INFO] FIRESTORE_EMULATOR_HOST=${process.env.FIRESTORE_EMULATOR_HOST}`);
  console.log(`[INFO] FIREBASE_AUTH_EMULATOR_HOST=${process.env.FIREBASE_AUTH_EMULATOR_HOST}`);

  await clearRechargeTestCollections();

  // Seed default manual settings doc explicitly
  await adminFirestore.collection('mobileRechargeSettings').doc('config').set({
    docId: 'config',
    operationMode: 'manual',
    commission: {
      enabled: true,
      defaultPercentage: 2,
      appliesToAllEnabledOperators: true,
      appliesToNewOrdersOnly: true,
    },
    apiConfigured: false,
    apiEnabled: false,
    apiMode: 'sandbox',
    apiConnectionStatus: 'not_configured',
    updatedByEmail: SUPER_ADMIN_EMAIL,
    updatedAt: new Date().toISOString(),
  });

  // Create real Firebase Auth Emulator users
  const superAdmin = await createAndSignInEmulatorUser({
    email: SUPER_ADMIN_EMAIL,
    displayName: 'Hasibur Super Admin',
    emailVerified: true,
  });
  const delegatedAdmin = await createAndSignInEmulatorUser({
    email: `delegated-${Date.now()}@example.com`,
    displayName: 'Delegated Admin',
    emailVerified: true,
  });
  const resellerA = await createAndSignInEmulatorUser({
    email: `reseller-a-${Date.now()}@example.com`,
    displayName: 'Reseller A',
    emailVerified: true,
  });
  const resellerB = await createAndSignInEmulatorUser({
    email: `reseller-b-${Date.now()}@example.com`,
    displayName: 'Reseller B',
    emailVerified: true,
  });
  const suspendedUser = await createAndSignInEmulatorUser({
    email: `suspended-${Date.now()}@example.com`,
    displayName: 'Suspended Reseller',
    emailVerified: true,
  });

  await seedUserAndWallet({
    uid: superAdmin.uid,
    email: superAdmin.email,
    name: 'Hasibur Super Admin',
    role: 'admin',
    initialBalanceBdt: 5000,
  });
  await seedUserAndWallet({
    uid: delegatedAdmin.uid,
    email: delegatedAdmin.email,
    name: 'Delegated Admin',
    role: 'admin',
    initialBalanceBdt: 1000,
  });
  await adminFirestore.collection('admins').doc(delegatedAdmin.uid).set({
    uid: delegatedAdmin.uid,
    email: delegatedAdmin.email,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });
  await seedUserAndWallet({
    uid: resellerA.uid,
    email: resellerA.email,
    name: 'Reseller A',
    role: 'user',
    initialBalanceBdt: 1000,
  });
  await seedUserAndWallet({
    uid: resellerB.uid,
    email: resellerB.email,
    name: 'Reseller B',
    role: 'user',
    initialBalanceBdt: 1000,
  });
  await seedUserAndWallet({
    uid: suspendedUser.uid,
    email: suspendedUser.email,
    name: 'Suspended User',
    role: 'user',
    accountStatus: 'suspended',
    initialBalanceBdt: 1000,
  });

  // Controllable mock provider adapter for Instance A & Instance B
  let mockBehavior: 'processing' | 'successful' | 'failed' = 'processing';
  const adapter: RechargeProviderAdapter = {
    adapterId: 'emulator_test_provider_adapter',
    async testConnection() {
      return { ok: true, connectionStatus: 'connected', message: 'Connected to emulator mock provider', httpStatus: 200 };
    },
    async submitRecharge({ order }) {
      if (mockBehavior === 'successful') {
        return {
          accepted: true,
          providerVerified: true,
          status: 'successful',
          providerTransactionId: `PRV-INSTANT-${order.orderId}`,
          providerResponseStatus: 'SUCCESSFUL',
          providerResponseMessage: 'Provider confirmed instant recharge',
        };
      }
      if (mockBehavior === 'failed') {
        return {
          accepted: false,
          providerVerified: false,
          status: 'failed',
          providerTransactionId: '',
          providerResponseStatus: 'FAILED',
          providerResponseMessage: 'Provider declined subscriber number',
        };
      }
      return {
        accepted: true,
        providerVerified: false,
        status: 'processing',
        providerTransactionId: `PRV-PROC-${order.orderId}`,
        providerResponseStatus: 'PROCESSING',
        providerResponseMessage: 'Accepted by gateway awaiting callback',
      };
    },
  };

  const tmpDirA = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-emu-a-'));
  const tmpDirB = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-emu-b-'));
  const tmpDirC = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-emu-c-'));

  let serverA: Server | null = null;
  let serverB: Server | null = null;
  let serverC: Server | null = null;

  try {
    const startedA = await startServer({
      port: 0,
      skipVite: true,
      rechargeStateDir: tmpDirA,
      rechargeProviderAdapter: adapter,
    });
    const startedB = await startServer({
      port: 0,
      skipVite: true,
      rechargeStateDir: tmpDirB,
      rechargeProviderAdapter: adapter,
    });
    serverA = startedA.server;
    serverB = startedB.server;

    const urlA = getBaseUrl(serverA);
    const urlB = getBaseUrl(serverB);
    console.log(`[INFO] Instance A listening at ${urlA}; Instance B listening at ${urlB}`);

    // ========================================================================
    // GROUP A: IDEMPOTENCY & MISSING/CONFLICT KEY ENFORCEMENT
    // ========================================================================
    console.log('▶ [GROUP A] Idempotency validation, sequential & simultaneous replay, conflict rejection...');

    const missingKeyRes = await apiJson(urlA, '/api/mobile-recharge/orders', {
      method: 'POST',
      token: resellerA.idToken,
      body: { operatorId: 'gp', mobileNumber: '01712345678', rechargeType: 'prepaid', amountBdt: 50 },
    });
    assert.equal(missingKeyRes.status, 400);
    assert.equal(missingKeyRes.body.errorCode, 'INVALID_IDEMPOTENCY_KEY');

    const shortKeyRes = await apiJson(urlA, '/api/mobile-recharge/orders', {
      method: 'POST',
      token: resellerA.idToken,
      body: { operatorId: 'gp', mobileNumber: '01712345678', rechargeType: 'prepaid', amountBdt: 50, idempotencyKey: 'abc' },
    });
    assert.equal(shortKeyRes.status, 400);
    assert.equal(shortKeyRes.body.errorCode, 'INVALID_IDEMPOTENCY_KEY');

    // Concurrent same idempotencyKey across Instance A and Instance B simultaneously
    const sharedIdemKey = `idem_sim_${Date.now()}`;
    const [sim1, sim2] = await Promise.all([
      apiJson(urlA, '/api/mobile-recharge/orders', {
        method: 'POST',
        token: resellerA.idToken,
        body: { operatorId: 'gp', mobileNumber: '01712345678', rechargeType: 'prepaid', amountBdt: 20, idempotencyKey: sharedIdemKey },
      }),
      apiJson(urlB, '/api/mobile-recharge/orders', {
        method: 'POST',
        token: resellerA.idToken,
        body: { operatorId: 'gp', mobileNumber: '01712345678', rechargeType: 'prepaid', amountBdt: 20, idempotencyKey: sharedIdemKey },
      }),
    ]);

    const simStatuses = [sim1.status, sim2.status].sort();
    assert.deepEqual(
      simStatuses,
      [200, 201],
      `Expected one 201 and one 200 replay, got ${sim1.status} (${JSON.stringify(sim1.body)}) & ${sim2.status} (${JSON.stringify(sim2.body)})`
    );
    const createdOrderIdA = sim1.body.order.orderId;
    assert.equal(sim1.body.order.orderId, sim2.body.order.orderId);
    assert.equal(sim1.body.walletBalanceAfterBdt, 980);

    // Same key with DIFFERENT payload -> 409 IDEMPOTENCY_CONFLICT
    const conflictRes = await apiJson(urlA, '/api/mobile-recharge/orders', {
      method: 'POST',
      token: resellerA.idToken,
      body: { operatorId: 'gp', mobileNumber: '01712345678', rechargeType: 'prepaid', amountBdt: 100, idempotencyKey: sharedIdemKey },
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.body.errorCode, 'IDEMPOTENCY_CONFLICT');

    // Confirm Firestore holds ONLY 1 order and wallet is 980
    const ordersSnapA = await adminFirestore.collection('mobileRechargeOrders').where('ownerUid', '==', resellerA.uid).get();
    assert.equal(ordersSnapA.size, 1);
    const walletA1 = (await adminFirestore.collection('resellerWallets').doc(resellerA.uid).get()).data();
    assert.equal(walletA1?.availableBalanceBdt, 980);
    console.log('  [PASS] Group A verified against live Auth + Firestore Emulators.\n');

    // ========================================================================
    // GROUP B: CROSS-INSTANCE RACE & OVERDRAFT PROTECTION (INSTANCE A vs INSTANCE B)
    // ========================================================================
    console.log('▶ [GROUP B] Cross-instance concurrency (৳1000 wallet vs two simultaneous ৳600 requests)...');

    const [raceA, raceB] = await Promise.all([
      apiJson(urlA, '/api/mobile-recharge/orders', {
        method: 'POST',
        token: resellerB.idToken,
        body: { operatorId: 'gp', mobileNumber: '01722334455', rechargeType: 'prepaid', amountBdt: 600, idempotencyKey: `race_a_${Date.now()}` },
      }),
      apiJson(urlB, '/api/mobile-recharge/orders', {
        method: 'POST',
        token: resellerB.idToken,
        body: { operatorId: 'robi', mobileNumber: '01822334455', rechargeType: 'prepaid', amountBdt: 600, idempotencyKey: `race_b_${Date.now()}` },
      }),
    ]);

    const raceSuccesses = [raceA, raceB].filter((r) => r.status === 201);
    const raceFailures = [raceA, raceB].filter((r) => r.status !== 201);
    assert.equal(raceSuccesses.length, 1, 'Only 1 of two concurrent ৳600 recharges can succeed on ৳1000 wallet');
    assert.equal(raceFailures.length, 1);
    assert.equal(raceFailures[0].status, 400);
    assert.equal(raceFailures[0].body.errorCode, 'INSUFFICIENT_WALLET_BALANCE');

    // Now Reseller B has ৳400 -> fire concurrent ৳100 and ৳200 across A & B -> both MUST succeed cleanly -> ৳100 left
    const [conc100, conc200] = await Promise.all([
      apiJson(urlA, '/api/mobile-recharge/orders', {
        method: 'POST',
        token: resellerB.idToken,
        body: { operatorId: 'airtel', mobileNumber: '01622334455', rechargeType: 'prepaid', amountBdt: 100, idempotencyKey: `conc_100_${Date.now()}` },
      }),
      apiJson(urlB, '/api/mobile-recharge/orders', {
        method: 'POST',
        token: resellerB.idToken,
        body: { operatorId: 'banglalink', mobileNumber: '01922334455', rechargeType: 'prepaid', amountBdt: 200, idempotencyKey: `conc_200_${Date.now()}` },
      }),
    ]);
    assert.equal(conc100.status, 201);
    assert.equal(conc200.status, 201);
    const walletB = (await adminFirestore.collection('resellerWallets').doc(resellerB.uid).get()).data();
    assert.equal(walletB?.availableBalanceBdt, 100, 'Final wallet balance after 1000 - 600 - 100 - 200 must be exact 100');
    console.log('  [PASS] Group B cross-instance Firestore serialization verified.\n');

    // ========================================================================
    // GROUP C & H: SETTLEMENT ATOMICITY, EXACT ৳0.40 DECIMAL COMMISSION & COEXISTENCE
    // ========================================================================
    console.log('▶ [GROUP C] Settlement atomicity, duplicate prevention & exact ৳0.40 commission...');

    const reconcileOk = await apiJson(urlB, '/api/admin/mobile-recharge/orders/reconcile', {
      method: 'POST',
      token: delegatedAdmin.idToken,
      body: {
        orderId: createdOrderIdA,
        status: 'completed',
        providerTransactionId: 'MANUAL-REF-20',
        adminNote: 'Completed manual ৳20 recharge from Instance B',
      },
    });
    assert.equal(reconcileOk.status, 200, `Reconcile failed: ${JSON.stringify(reconcileOk.body)}`);
    assert.equal(reconcileOk.body.order.status, 'completed');
    assert.equal(reconcileOk.body.order.walletPaymentStatus, 'finalized');
    assert.equal(reconcileOk.body.order.commissionCredited, true);
    assert.equal(reconcileOk.body.finalizeTransaction.transactionId, `RCH-FIN-${createdOrderIdA}`);
    assert.equal(reconcileOk.body.walletTransaction.transactionId, `WTX-RCH-${createdOrderIdA}`);
    assert.equal(reconcileOk.body.walletTransaction.amount, 0.4);

    const walletA2 = (await adminFirestore.collection('resellerWallets').doc(resellerA.uid).get()).data();
    assert.equal(walletA2?.availableBalanceBdt, 980.4);
    assert.equal(walletA2?.totalCreditedEarningsBdt, 1000.4);
    assert.equal(walletA2?.settledProfitBdt, 1000.4);

    // Duplicate completion attempt -> 409 ALREADY_COMPLETED
    const reconcileDup = await apiJson(urlA, '/api/admin/mobile-recharge/orders/reconcile', {
      method: 'POST',
      token: superAdmin.idToken,
      body: {
        orderId: createdOrderIdA,
        status: 'completed',
        adminNote: 'Duplicate completion attempt',
      },
    });
    assert.equal(reconcileDup.status, 409);
    assert.equal(reconcileDup.body.errorCode, 'ALREADY_COMPLETED');
    console.log('  [PASS] Group C atomic finalize + ৳0.40 commission credit + 409 duplicate lock verified.\n');

    // ========================================================================
    // GROUP G: ADMIN RBAC & SUSPENDED ACCOUNT FAIL-CLOSED CHECKS
    // ========================================================================
    console.log('▶ [GROUP G] RBAC enforcement & suspended reseller fail-closed check...');

    const unauthRes = await apiJson(urlA, '/api/admin/mobile-recharge/overview');
    assert.equal(unauthRes.status, 401);

    const nonAdminOverview = await apiJson(urlA, '/api/admin/mobile-recharge/overview', {
      token: resellerA.idToken,
    });
    assert.equal(nonAdminOverview.status, 403);

    const delegatedSaveSecret = await apiJson(urlA, '/api/admin/mobile-recharge/api-config', {
      method: 'POST',
      token: delegatedAdmin.idToken,
      body: {
        providerName: 'Test Gateway',
        baseUrl: 'https://sandbox.example.com',
        apiKey: 'delegated_forbidden_key',
      },
    });
    assert.equal(delegatedSaveSecret.status, 403);
    assert.equal(delegatedSaveSecret.body.errorCode, 'SUPER_ADMIN_ONLY_CREDENTIALS');

    const suspendedOrder = await apiJson(urlA, '/api/mobile-recharge/orders', {
      method: 'POST',
      token: suspendedUser.idToken,
      body: {
        operatorId: 'gp',
        mobileNumber: '01799001122',
        rechargeType: 'prepaid',
        amountBdt: 50,
        idempotencyKey: `idem_susp_${Date.now()}`,
      },
    });
    assert.equal(suspendedOrder.status, 403);
    assert.equal(suspendedOrder.body.errorCode, 'ACCOUNT_RESTRICTED');
    console.log('  [PASS] Group G Admin RBAC & suspended account rejection verified.\n');

    // ========================================================================
    // GROUP D & F: REFUND & COMMISSION REVERSAL + PARTIAL RECOVERY + CALLBACK SECURITY
    // ========================================================================
    console.log('▶ [GROUP D & F] Automatic callback security, replay protection & refund/reversal independence...');

    const saveApiRes = await apiJson(urlA, '/api/admin/mobile-recharge/api-config', {
      method: 'POST',
      token: superAdmin.idToken,
      body: {
        providerName: 'Sandbox Hub',
        baseUrl: 'https://sandbox.example.com',
        endpointPath: '/v1/recharge',
        apiVersion: 'v1',
        mode: 'sandbox',
        enabled: true,
        apiKey: 'rk_emu_test_12345',
        apiSecret: 'rs_emu_secret_998877',
        username: 'alfatiha_emu',
      },
    });
    assert.equal(saveApiRes.status, 200);

    const modeAutoRes = await apiJson(urlA, '/api/admin/mobile-recharge/mode', {
      method: 'POST',
      token: superAdmin.idToken,
      body: { mode: 'automatic' },
    });
    assert.equal(modeAutoRes.status, 200);

    // Reseller A places automatic processing order for ৳200 (balance 980.40 -> 780.40)
    mockBehavior = 'processing';
    const autoOrderRes = await apiJson(urlA, '/api/mobile-recharge/orders', {
      method: 'POST',
      token: resellerA.idToken,
      body: {
        operatorId: 'gp',
        mobileNumber: '01755667788',
        rechargeType: 'prepaid',
        amountBdt: 200,
        idempotencyKey: `idem_auto_proc_${Date.now()}`,
      },
    });
    assert.equal(autoOrderRes.status, 201);
    const autoOrderId = autoOrderRes.body.order.orderId;
    assert.equal(autoOrderRes.body.order.status, 'processing');
    assert.equal(autoOrderRes.body.walletBalanceAfterBdt, 780.4);

    // Admin cannot manually force unverified automatic order to successful -> 403 UNVERIFIED_PROVIDER_CONFIRMATION
    const unverifiedManualForce = await apiJson(urlB, '/api/admin/mobile-recharge/orders/reconcile', {
      method: 'POST',
      token: superAdmin.idToken,
      body: { orderId: autoOrderId, status: 'successful', adminNote: 'Force' },
    });
    assert.equal(unverifiedManualForce.status, 403);
    assert.equal(unverifiedManualForce.body.errorCode, 'UNVERIFIED_PROVIDER_CONFIRMATION');

    // Callback negative tests: forged signature (401), expired timestamp (401), amount mismatch (400), operator mismatch (400)
    const nowTs = String(Date.now());
    const validCbSigWithTs = computeCallbackHmacSignature({
      secret: 'rs_emu_secret_998877',
      orderId: autoOrderId,
      providerTransactionId: 'PRV-CB-200',
      status: 'successful',
      amountBdt: 200,
      timestamp: nowTs,
    });

    const forgedCb = await apiJson(urlA, '/api/mobile-recharge/callback', {
      method: 'POST',
      headers: { 'x-recharge-signature': 'deadbeef'.repeat(8), 'x-recharge-timestamp': nowTs },
      body: { orderId: autoOrderId, providerTransactionId: 'PRV-CB-200', status: 'successful', amountBdt: 200 },
    });
    assert.equal(forgedCb.status, 401);

    const expiredTs = String(Date.now() - 10 * 60 * 1000);
    const expiredSig = computeCallbackHmacSignature({
      secret: 'rs_emu_secret_998877',
      orderId: autoOrderId,
      providerTransactionId: 'PRV-CB-200',
      status: 'successful',
      amountBdt: 200,
      timestamp: expiredTs,
    });
    const expiredCb = await apiJson(urlA, '/api/mobile-recharge/callback', {
      method: 'POST',
      headers: { 'x-recharge-signature': expiredSig, 'x-recharge-timestamp': expiredTs },
      body: { orderId: autoOrderId, providerTransactionId: 'PRV-CB-200', status: 'successful', amountBdt: 200 },
    });
    assert.equal(expiredCb.status, 401);
    assert.equal(expiredCb.body.errorCode, 'CALLBACK_TIMESTAMP_EXPIRED');

    const badAmountSig = computeCallbackHmacSignature({
      secret: 'rs_emu_secret_998877',
      orderId: autoOrderId,
      providerTransactionId: 'PRV-CB-200',
      status: 'successful',
      amountBdt: 999,
      timestamp: nowTs,
    });
    const badAmountCb = await apiJson(urlA, '/api/mobile-recharge/callback', {
      method: 'POST',
      headers: { 'x-recharge-signature': badAmountSig, 'x-recharge-timestamp': nowTs },
      body: { orderId: autoOrderId, providerTransactionId: 'PRV-CB-200', status: 'successful', amountBdt: 999 },
    });
    assert.equal(badAmountCb.status, 400);
    assert.equal(badAmountCb.body.errorCode, 'AMOUNT_MISMATCH');

    const badOpCb = await apiJson(urlA, '/api/mobile-recharge/callback', {
      method: 'POST',
      headers: { 'x-recharge-signature': validCbSigWithTs, 'x-recharge-timestamp': nowTs },
      body: { orderId: autoOrderId, providerTransactionId: 'PRV-CB-200', status: 'successful', amountBdt: 200, operatorId: 'robi' },
    });
    assert.equal(badOpCb.status, 400);
    assert.equal(badOpCb.body.errorCode, 'OPERATOR_MISMATCH');

    // Valid callback settles + credits ৳4 (2% of ৳200) -> 780.40 + 4 = 784.40
    const goodCb = await apiJson(urlA, '/api/mobile-recharge/callback', {
      method: 'POST',
      headers: { 'x-recharge-signature': validCbSigWithTs, 'x-recharge-timestamp': nowTs },
      body: { orderId: autoOrderId, providerTransactionId: 'PRV-CB-200', status: 'successful', amountBdt: 200, operatorId: 'gp' },
    });
    assert.equal(goodCb.status, 200);
    assert.equal(goodCb.body.duplicateIgnored, false);

    // Exact replay ignored cleanly via mobileRechargeCallbackEvents
    const replayCb = await apiJson(urlA, '/api/mobile-recharge/callback', {
      method: 'POST',
      headers: { 'x-recharge-signature': validCbSigWithTs, 'x-recharge-timestamp': nowTs },
      body: { orderId: autoOrderId, providerTransactionId: 'PRV-CB-200', status: 'successful', amountBdt: 200, operatorId: 'gp' },
    });
    assert.equal(replayCb.status, 200);
    assert.equal(replayCb.body.duplicateIgnored, true);

    // Refunded callback reverses principal (+200) AND commission (-4) once -> 784.40 + 200 - 4 = 980.40
    const refundSig = computeCallbackHmacSignature({
      secret: 'rs_emu_secret_998877',
      orderId: autoOrderId,
      providerTransactionId: 'PRV-CB-REF-200',
      status: 'refunded',
      amountBdt: 200,
    });
    const refundCb = await apiJson(urlA, '/api/mobile-recharge/callback', {
      method: 'POST',
      headers: { 'x-recharge-signature': refundSig },
      body: { orderId: autoOrderId, providerTransactionId: 'PRV-CB-REF-200', status: 'refunded', amountBdt: 200 },
    });
    assert.equal(refundCb.status, 200);
    const walletAfterRef = (await adminFirestore.collection('resellerWallets').doc(resellerA.uid).get()).data();
    assert.equal(walletAfterRef?.availableBalanceBdt, 980.4);
    assert.equal(walletAfterRef?.totalCreditedEarningsBdt, 1000.4);

    // Independent partial-state recovery test: RCH-REF-* already exists, but WTX-RCHREV-* does not -> must reverse missing commission ONLY
    const backendDirect = createFirestoreAdminRechargeBackend(adminFirestore);
    const partialOrderId = `RCH-PARTIAL-${Date.now()}`;
    await adminFirestore.collection('walletTransactions').doc(`RCH-HOLD-${partialOrderId}`).set({
      transactionId: `RCH-HOLD-${partialOrderId}`,
      resellerUid: resellerA.uid,
      orderId: partialOrderId,
      type: 'mobile_recharge_payment_reserve',
      direction: 'debit',
      amount: 100,
      balanceAfterBdt: 880.4,
      currency: 'BDT',
      status: 'completed',
      processedBy: resellerA.uid,
      idempotencyKey: `idem_h_${partialOrderId}`,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    await adminFirestore.collection('walletTransactions').doc(`WTX-RCH-${partialOrderId}`).set({
      transactionId: `WTX-RCH-${partialOrderId}`,
      resellerUid: resellerA.uid,
      orderId: partialOrderId,
      type: 'mobile_recharge_commission_credit',
      direction: 'credit',
      amount: 2,
      balanceAfterBdt: 882.4,
      currency: 'BDT',
      status: 'completed',
      processedBy: 'mobile_recharge_commission',
      idempotencyKey: `idem_c_${partialOrderId}`,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    await adminFirestore.collection('walletTransactions').doc(`RCH-REF-${partialOrderId}`).set({
      transactionId: `RCH-REF-${partialOrderId}`,
      resellerUid: resellerA.uid,
      orderId: partialOrderId,
      type: 'mobile_recharge_refund',
      direction: 'credit',
      amount: 100,
      balanceAfterBdt: 980.4,
      currency: 'BDT',
      status: 'completed',
      processedBy: 'mobile_recharge_refund',
      idempotencyKey: `idem_r_${partialOrderId}`,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    await adminFirestore.collection('mobileRechargeOrders').doc(partialOrderId).set({
      orderId: partialOrderId,
      ownerUid: resellerA.uid,
      ownerName: 'Reseller A',
      ownerEmail: resellerA.email,
      operatorId: 'gp',
      operatorNameEn: 'Grameenphone (GP)',
      operatorNameBn: 'গ্রামীণফোন (জিপি)',
      mobileNumber: '01755667788',
      maskedMobileNumber: '017****7788',
      rechargeType: 'prepaid',
      amountBdt: 100,
      fulfillmentMode: 'manual',
      commissionRatePercentSnapshot: 2,
      commissionAmountBdt: 2,
      commissionEligible: true,
      commissionCredited: true,
      commissionWalletTxnId: `WTX-RCH-${partialOrderId}`,
      commissionReversed: false,
      commissionReversalTxnId: '',
      walletPaymentStatus: 'finalized',
      walletHoldTxnId: `RCH-HOLD-${partialOrderId}`,
      walletSyncStatus: 'synced',
      status: 'completed',
      providerTransactionId: 'PRV-PARTIAL',
      providerResponseStatus: 'MANUAL_COMPLETED_BY_ADMIN',
      providerResponseMessage: 'Partial test',
      providerResponseVerified: true,
      apiModeSnapshot: 'sandbox',
      idempotencyKey: `idem_partial_${partialOrderId}`,
      statusHistory: [{ status: 'completed', note: 'Seeded', actorRole: 'admin', timestamp: new Date().toISOString() }],
      adminNote: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const partialRecoveryRes = await backendDirect.refundHeldOrder({
      orderId: partialOrderId,
      targetStatus: 'refunded',
      actorRole: 'admin',
      actorUid: superAdmin.uid,
      actorEmail: superAdmin.email,
      reason: 'Recover missing commission reversal only',
      statusEvent: {
        eventId: 'EVT-PARTIAL',
        status: 'refunded',
        note: 'Recover commission reversal',
        actorRole: 'admin',
        createdAt: new Date().toISOString(),
      },
    });
    assert.equal(partialRecoveryRes.ok, true);
    assert.equal(partialRecoveryRes.refundTxn, null, 'Existing RCH-REF-* must NOT be double-refunded');
    assert.equal(partialRecoveryRes.commissionReversalTxn?.transactionId, `WTX-RCHREV-${partialOrderId}`);
    assert.equal(partialRecoveryRes.commissionReversalTxn?.amount, 2);
    assert.equal(partialRecoveryRes.walletBalanceAfterBdt, 978.4);
    console.log('  [PASS] Group D & F verified cleanly.\n');

    // ========================================================================
    // GROUP E: CROSS-INSTANCE SPLIT-BRAIN & FRESH SERVER RESTART RECOVERY
    // ========================================================================
    console.log('▶ [GROUP E] Cross-instance config/offer sync & fresh server restart recovery (Instance C)...');

    // Switch back to manual & create offer on Instance A
    const backToManual = await apiJson(urlA, '/api/admin/mobile-recharge/mode', {
      method: 'POST',
      token: superAdmin.idToken,
      body: { mode: 'manual' },
    });
    assert.equal(backToManual.status, 200);

    const createOfferRes = await apiJson(urlA, '/api/admin/mobile-recharge/offers', {
      method: 'POST',
      token: superAdmin.idToken,
      body: {
        title: 'Firestore Sync Special Offer',
        operatorId: 'gp',
        amountBdt: 200,
        benefitDescription: 'Verified Firestore offer sync',
        validityText: '30 days',
        status: 'active',
        publicationStatus: 'published',
      },
    });
    assert.equal(createOfferRes.status, 201);

    // Start brand-new Instance C with empty local dir (simulates cold restart / horizontal scale-out)
    const startedC = await startServer({
      port: 0,
      skipVite: true,
      rechargeStateDir: tmpDirC,
      rechargeProviderAdapter: adapter,
    });
    serverC = startedC.server;
    const urlC = getBaseUrl(serverC);

    const cfgC = await apiJson(urlC, '/api/mobile-recharge/config');
    assert.equal(cfgC.status, 200);
    assert.equal(cfgC.body.config.operationMode, 'manual');
    assert.ok(
      cfgC.body.config.offers.some((o: any) => o.title === 'Firestore Sync Special Offer'),
      'Fresh Instance C must load published offer from Firestore'
    );

    const historyC = await apiJson(urlC, '/api/mobile-recharge/orders/my', {
      token: resellerA.idToken,
    });
    assert.equal(historyC.status, 200);
    assert.ok(
      historyC.body.orders.some((o: any) => o.orderId === createdOrderIdA),
      'Fresh Instance C must load reseller orders from Firestore'
    );

    const overviewC = await apiJson(urlC, '/api/admin/mobile-recharge/overview', {
      token: superAdmin.idToken,
    });
    assert.equal(overviewC.status, 200);
    assert.ok(
      overviewC.body.orders.some((o: any) => o.orderId === createdOrderIdA),
      'Fresh Instance C admin overview must load all orders from Firestore'
    );

    // Check Reseller B can still reconcile an order created earlier across Instance A/B from fresh Instance C
    const ordB = (await apiJson(urlC, '/api/mobile-recharge/orders/my', { token: resellerB.idToken })).body.orders.find(
      (o: any) => o.amountBdt === 100
    );
    assert.ok(ordB);
    const reconcileFromC = await apiJson(urlC, '/api/admin/mobile-recharge/orders/reconcile', {
      method: 'POST',
      token: superAdmin.idToken,
      body: { orderId: ordB.orderId, status: 'failed', adminNote: 'Failed & refunded on fresh Instance C' },
    });
    assert.equal(reconcileFromC.status, 200);
    assert.equal(reconcileFromC.body.order.status, 'failed');
    assert.equal(reconcileFromC.body.refundTransaction.amount, 100);
    console.log('  [PASS] Group E fresh Instance C Firestore recovery verified.\n');

    console.log('================================================================================');
    console.log(' ALL LIVE MULTI-INSTANCE EMULATOR SECURITY REMEDIATION TESTS PASSED');
    console.log('================================================================================');
  } finally {
    await Promise.all([closeServer(serverA), closeServer(serverB), closeServer(serverC)]);
    fs.rmSync(tmpDirA, { recursive: true, force: true });
    fs.rmSync(tmpDirB, { recursive: true, force: true });
    fs.rmSync(tmpDirC, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Multi-instance emulator test suite failed:', err);
  process.exit(1);
});

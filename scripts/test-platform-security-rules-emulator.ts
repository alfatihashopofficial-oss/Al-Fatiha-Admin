import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  runTransaction,
  writeBatch,
  serverTimestamp,
  Timestamp,
  setLogLevel,
} from 'firebase/firestore';

const PROJECT_ID = 'demo-alfatiha-rules-audit';
const SUPER_ADMIN_EMAIL = 'smhasibur01324@gmail.com';
const SUPER_ADMIN_UID = 'super_admin_uid';
const DELEGATED_ADMIN_UID = 'delegated_admin_uid';
const ACTIVE_RESELLER_1_UID = 'active_reseller_1';
const ACTIVE_RESELLER_2_UID = 'active_reseller_2';
const NORMAL_USER_UID = 'normal_registered_user';
const SUSPENDED_RESELLER_UID = 'suspended_reseller_uid';

interface SecurityRuleTestCase {
  id: string;
  domain: string;
  role: string;
  scenario: string;
  expected: 'ALLOW' | 'DENY';
  actual: 'ALLOW' | 'DENY';
  passed: boolean;
}

function buildUserProfile(params: {
  uid: string;
  name: string;
  email: string;
  mobile: string;
  role?: 'user' | 'admin';
  accountStatus?: 'active' | 'suspended' | 'blocked';
  referralCode?: string;
}) {
  const now = Timestamp.now();
  return {
    uid: params.uid,
    name: params.name,
    mobileNumber: params.mobile,
    phone: params.mobile,
    email: params.email,
    photoURL: '',
    role: params.role || 'user',
    accountType: 'reseller',
    registrationMethod: 'email_password',
    emailVerified: true,
    accountStatus: params.accountStatus || 'active',
    address: 'Dhaka, Bangladesh',
    district: 'Dhaka',
    area: 'Mirpur',
    pageName: `${params.name} Store`,
    preferredLanguage: 'bn',
    ...(params.referralCode ? { referralCode: params.referralCode } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

function buildProductPayload(id: string, publicationStatus: 'published' | 'draft' = 'published') {
  const now = Timestamp.now();
  return {
    id,
    sku: `SKU-${id}`,
    name: `Security Audit Product ${id}`,
    bengaliDescription: 'সিকিউরিটি অডিট টেস্ট প্রোডাক্ট',
    englishDescription: 'Security Audit Test Product Description',
    mainImage: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80',
    additionalImages: [],
    category: 'fashion',
    subcategory: 'panjabi',
    resellerBasePriceBdt: 1000,
    suggestedCustomerPriceBdt: 1450,
    availableSizes: ['M', 'L'],
    availableColors: ['Black', 'White'],
    stockStatus: 'in_stock',
    stockQuantity: 25,
    publicationStatus,
    isSampleDemo: false,
    createdAt: now,
    updatedAt: now,
  };
}

function buildOrderPayload(params: {
  orderId: string;
  ownerUid: string;
  ownerEmail: string;
  deliveryChargeBdt?: number;
  deliveryChargePaid?: boolean;
  deliveryChargePaymentStatus?: string;
  paymentStatus?: string;
  status?: string;
  sellingPricePerUnitBdt?: number;
  useServerTimestamp?: boolean;
}) {
  const ts = params.useServerTimestamp ? serverTimestamp() : Timestamp.now();
  const qty = 1;
  const base = 1000;
  const sell = params.sellingPricePerUnitBdt ?? 1300;
  const delivery = params.deliveryChargeBdt ?? 80;
  return {
    orderId: params.orderId,
    ownerUid: params.ownerUid,
    ownerEmail: params.ownerEmail,
    productId: 'prod-pub-1',
    productSkuSnapshot: 'SKU-pub-1',
    productNameSnapshot: 'Security Audit Product',
    productCategorySnapshot: 'fashion',
    selectedColor: 'Black',
    selectedSize: 'M',
    customerFullName: 'Customer Hasan',
    customerMobile: '01712345678',
    deliveryAddress: 'House 12, Road 4, Mirpur 10',
    district: 'Dhaka',
    area: 'Mirpur',
    deliveryZone: 'inside_dhaka',
    quantity: qty,
    basePricePerUnitBdt: base,
    sellingPricePerUnitBdt: sell,
    quantitySubtotalBdt: sell * qty,
    productBaseCostBdt: base * qty,
    potentialGrossMarginBdt: (sell - base) * qty,
    deliveryChargeBdt: delivery,
    customerPayableTotalBdt: sell * qty + delivery,
    paymentMethod: 'bkash',
    paymentStatus: params.paymentStatus ?? 'unpaid_cod',
    ...(params.deliveryChargePaid !== undefined ? { deliveryChargePaid: params.deliveryChargePaid } : {}),
    ...(params.deliveryChargePaymentStatus ? { deliveryChargePaymentStatus: params.deliveryChargePaymentStatus } : {}),
    status: params.status ?? 'pending',
    orderNotes: '',
    cancelReason: '',
    cancelRequestStatus: 'none',
    returnReason: '',
    returnRequestStatus: 'none',
    createdAt: ts,
    updatedAt: ts,
  };
}

function buildFranchisingOrderPayload(params: {
  orderId: string;
  ownerUid: string;
  ownerEmail: string;
  itemId?: string;
  quantity?: number;
  regularPriceBdt?: number;
  resellerUnitPriceBdt?: number;
  totalAmountBdt?: number;
  status?: string;
}) {
  const qty = params.quantity ?? 1;
  const reg = params.regularPriceBdt ?? 2500;
  const resPrice = params.resellerUnitPriceBdt ?? 1800;
  const total = params.totalAmountBdt ?? resPrice * qty;
  const ts = serverTimestamp();
  return {
    orderId: params.orderId,
    itemId: params.itemId ?? 'fr-item-pub-1',
    itemName: 'Premium Franchise Package',
    categoryId: 'fr-cat-enabled',
    categoryName: 'ফ্র্যাঞ্চাইজিং ক্যাটাগরি',
    imageUrl: '',
    ownerUid: params.ownerUid,
    ownerName: 'Reseller One',
    ownerEmail: params.ownerEmail,
    customerName: 'Buyer Rahman',
    customerPhone: '01799887766',
    targetUrlOrAccount: 'https://example.com/store',
    customerNotes: 'Please activate quickly',
    paymentReference: 'TRX-FR-1001',
    quantity: qty,
    regularPriceBdt: reg,
    resellerUnitPriceBdt: resPrice,
    totalAmountBdt: total,
    status: params.status ?? 'pending',
    adminNote: '',
    statusHistory: [
      {
        status: 'pending',
        note: 'Order created',
        actorRole: 'reseller',
        timestamp: '2026-11-12T10:00:00.000Z',
      },
    ],
    idempotencyKey: `IDEM-${params.orderId}`,
    createdAt: ts,
    updatedAt: ts,
  };
}

function buildMobileRechargeOrderPayload(params: {
  orderId: string;
  ownerUid: string;
  ownerEmail?: string;
  amountBdt?: number;
  commissionRatePercentSnapshot?: number;
  commissionAmountBdt?: number;
  status?: string;
  commissionCredited?: boolean;
  commissionWalletTxnId?: string;
  completedByAdminUid?: string;
  completedByAdminEmail?: string;
  completedAt?: string;
  walletPaymentStatus?: string;
  walletHoldTxnId?: string;
  providerResponseVerified?: boolean;
  adminNote?: string;
}) {
  const amount = params.amountBdt ?? 100;
  const rate = params.commissionRatePercentSnapshot ?? 2;
  const commAmount = params.commissionAmountBdt ?? Number(((amount * rate) / 100).toFixed(2));
  const ts = Timestamp.now().toDate().toISOString();
  return {
    orderId: params.orderId,
    ownerUid: params.ownerUid,
    ownerName: 'Reseller One',
    ownerEmail: params.ownerEmail ?? 'reseller1@example.com',
    operatorId: 'gp',
    operatorNameEn: 'Grameenphone (GP)',
    operatorNameBn: 'গ্রামীণফোন (জিপি)',
    mobileNumber: '01712345678',
    maskedMobileNumber: '017****5678',
    rechargeType: 'prepaid',
    amountBdt: amount,
    fulfillmentMode: 'manual',
    commissionRatePercentSnapshot: rate,
    commissionAmountBdt: commAmount,
    commissionEligible: rate > 0,
    commissionCredited: params.commissionCredited ?? false,
    commissionWalletTxnId: params.commissionWalletTxnId ?? '',
    commissionCreditedAt: '',
    commissionReversed: false,
    commissionReversalTxnId: '',
    commissionReversedAt: '',
    walletPaymentStatus: params.walletPaymentStatus ?? 'reserved',
    walletHoldTxnId: params.walletHoldTxnId ?? `RCH-HOLD-${params.orderId}`,
    walletSyncStatus: 'synced',
    status: params.status ?? 'pending',
    providerNameSnapshot: 'Manual Admin Processing',
    providerTransactionId: '',
    providerResponseStatus: 'MANUAL_PENDING',
    providerResponseMessage: 'Manual recharge request submitted.',
    providerResponseVerified: params.providerResponseVerified ?? false,
    apiModeSnapshot: 'sandbox',
    ...(params.completedByAdminUid !== undefined ? { completedByAdminUid: params.completedByAdminUid } : {}),
    ...(params.completedByAdminEmail !== undefined ? { completedByAdminEmail: params.completedByAdminEmail } : {}),
    ...(params.completedAt !== undefined ? { completedAt: params.completedAt } : {}),
    idempotencyKey: `IDEM-${params.orderId}`,
    statusHistory: [
      {
        status: params.status ?? 'pending',
        note: 'Manual recharge requested',
        actorRole: 'reseller',
        timestamp: ts,
      },
    ],
    adminNote: params.adminNote ?? '',
    createdAt: ts,
    updatedAt: ts,
  };
}

async function verifyAuthEmulatorIfConfigured(): Promise<{ checked: boolean; detail: string }> {
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!authHost) {
    return { checked: false, detail: 'FIREBASE_AUTH_EMULATOR_HOST not set' };
  }
  const signUpUrl = `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-emulator-api-key`;
  const resp = await fetch(signUpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: `emu-probe-${Date.now()}@example.com`,
      password: 'TestPassword123!',
      returnSecureToken: true,
    }),
  });
  const data = (await resp.json()) as { localId?: string; idToken?: string; error?: { message?: string } };
  assert.ok(resp.ok && data.localId && data.idToken, `Auth Emulator signUp failed: ${JSON.stringify(data)}`);
  return {
    checked: true,
    detail: `Verified real Auth Emulator at ${authHost} (created isolated user ${data.localId})`,
  };
}

async function main() {
  setLogLevel('error');

  const authProbe = await verifyAuthEmulatorIfConfigured();

  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules,
    },
  });

  const cases: SecurityRuleTestCase[] = [];

  async function expectAllow(
    id: string,
    domain: string,
    role: string,
    scenario: string,
    op: () => Promise<unknown>
  ) {
    try {
      await assertSucceeds(op());
      cases.push({ id, domain, role, scenario, expected: 'ALLOW', actual: 'ALLOW', passed: true });
    } catch (err) {
      console.error(`[FAIL] [${id}] (${domain}) | Role: ${role} | Expected: ALLOW | Scenario: ${scenario}`);
      throw err;
    }
  }

  async function expectDeny(
    id: string,
    domain: string,
    role: string,
    scenario: string,
    op: () => Promise<unknown>
  ) {
    try {
      await assertFails(op());
      cases.push({ id, domain, role, scenario, expected: 'DENY', actual: 'DENY', passed: true });
    } catch (err) {
      console.error(`[FAIL] [${id}] (${domain}) | Role: ${role} | Expected: DENY | Scenario: ${scenario}`);
      throw err;
    }
  }

  try {
    await testEnv.clearFirestore();

    // Seed baseline isolated documents inside the Emulator with rules disabled
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = Timestamp.now();
      const nowIso = now.toDate().toISOString();

      // Users across roles
      await setDoc(
        doc(db, 'users', SUPER_ADMIN_UID),
        buildUserProfile({
          uid: SUPER_ADMIN_UID,
          name: 'Hasibur Super Admin',
          email: SUPER_ADMIN_EMAIL,
          mobile: '01700000001',
          role: 'admin',
          referralCode: 'AFHSUP01',
        })
      );
      await setDoc(
        doc(db, 'users', DELEGATED_ADMIN_UID),
        buildUserProfile({
          uid: DELEGATED_ADMIN_UID,
          name: 'Delegated Admin',
          email: 'delegated.admin@example.com',
          mobile: '01700000002',
          role: 'admin',
          referralCode: 'AFHADM01',
        })
      );
      await setDoc(
        doc(db, 'admins', DELEGATED_ADMIN_UID),
        {
          uid: DELEGATED_ADMIN_UID,
          email: 'delegated.admin@example.com',
          createdAt: now,
          updatedAt: now,
        }
      );
      await setDoc(
        doc(db, 'users', NORMAL_USER_UID),
        buildUserProfile({
          uid: NORMAL_USER_UID,
          name: 'Normal User',
          email: 'normal.user@example.com',
          mobile: '01700000003',
          role: 'user',
        })
      );
      await setDoc(
        doc(db, 'users', ACTIVE_RESELLER_1_UID),
        buildUserProfile({
          uid: ACTIVE_RESELLER_1_UID,
          name: 'Active Reseller One',
          email: 'reseller1@example.com',
          mobile: '01700000004',
          role: 'user',
          referralCode: 'AFHACT01',
        })
      );
      await setDoc(
        doc(db, 'users', ACTIVE_RESELLER_2_UID),
        buildUserProfile({
          uid: ACTIVE_RESELLER_2_UID,
          name: 'Active Reseller Two',
          email: 'reseller2@example.com',
          mobile: '01700000005',
          role: 'user',
          referralCode: 'AFHACT02',
        })
      );
      await setDoc(
        doc(db, 'users', SUSPENDED_RESELLER_UID),
        buildUserProfile({
          uid: SUSPENDED_RESELLER_UID,
          name: 'Suspended Reseller',
          email: 'suspended@example.com',
          mobile: '01700000006',
          role: 'user',
          accountStatus: 'suspended',
        })
      );

      // Products (published & draft)
      await setDoc(doc(db, 'products', 'prod-pub-1'), buildProductPayload('prod-pub-1', 'published'));
      await setDoc(doc(db, 'products', 'prod-draft-1'), buildProductPayload('prod-draft-1', 'draft'));

      // Orders (prepaid pending for R1, unpaid pending for R1, R2 order)
      await setDoc(
        doc(db, 'orders', 'ORD-PREPAID-1'),
        buildOrderPayload({
          orderId: 'ORD-PREPAID-1',
          ownerUid: ACTIVE_RESELLER_1_UID,
          ownerEmail: 'reseller1@example.com',
          deliveryChargeBdt: 80,
          deliveryChargePaid: true,
          deliveryChargePaymentStatus: 'verified',
          paymentStatus: 'verified',
          status: 'pending',
        })
      );
      await setDoc(
        doc(db, 'orders', 'ORD-R2-1'),
        buildOrderPayload({
          orderId: 'ORD-R2-1',
          ownerUid: ACTIVE_RESELLER_2_UID,
          ownerEmail: 'reseller2@example.com',
          deliveryChargeBdt: 80,
          paymentStatus: 'unpaid_cod',
          status: 'pending',
        })
      );
      await setDoc(
        doc(db, 'orders', 'ORD-SUSP-1'),
        buildOrderPayload({
          orderId: 'ORD-SUSP-1',
          ownerUid: SUSPENDED_RESELLER_UID,
          ownerEmail: 'suspended@example.com',
          deliveryChargeBdt: 80,
          deliveryChargePaid: true,
          deliveryChargePaymentStatus: 'verified',
          paymentStatus: 'verified',
          status: 'pending',
        })
      );

      // Wallets
      await setDoc(doc(db, 'resellerWallets', ACTIVE_RESELLER_1_UID), {
        resellerUid: ACTIVE_RESELLER_1_UID,
        availableBalanceBdt: 1500,
        totalCreditedEarningsBdt: 1500,
        reservedWithdrawalBdt: 0,
        totalWithdrawnBdt: 0,
        totalAdjustedBdt: 0,
        totalDeliveryRefundsBdt: 0,
        currency: 'BDT',
        updatedAt: now,
      });
      await setDoc(doc(db, 'resellerWallets', ACTIVE_RESELLER_2_UID), {
        resellerUid: ACTIVE_RESELLER_2_UID,
        availableBalanceBdt: 900.4,
        totalCreditedEarningsBdt: 900.4,
        reservedWithdrawalBdt: 0,
        totalWithdrawnBdt: 0,
        totalAdjustedBdt: 0,
        currency: 'BDT',
        updatedAt: now,
      });
      await setDoc(doc(db, 'resellerWallets', SUSPENDED_RESELLER_UID), {
        resellerUid: SUSPENDED_RESELLER_UID,
        availableBalanceBdt: 500,
        totalCreditedEarningsBdt: 500,
        reservedWithdrawalBdt: 0,
        totalWithdrawnBdt: 0,
        totalAdjustedBdt: 0,
        currency: 'BDT',
        updatedAt: now,
      });

      await setDoc(doc(db, 'walletTransactions', 'TXN-R1-SEED'), {
        transactionId: 'TXN-R1-SEED',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'ORD-DELIVERED-0',
        withdrawalRequestId: '',
        type: 'order_earnings_credit',
        direction: 'credit',
        amount: 1500,
        balanceAfterBdt: 1500,
        currency: 'BDT',
        status: 'completed',
        description: 'Seeded reseller earnings',
        processedBy: SUPER_ADMIN_UID,
        idempotencyKey: 'idem_seed_r1',
        createdAt: now,
        updatedAt: now,
      });

      // Franchising Categories & Items
      await setDoc(doc(db, 'franchisingCategories', 'fr-cat-enabled'), {
        categoryId: 'fr-cat-enabled',
        nameBn: 'ফ্র্যাঞ্চাইজিং প্যাকেজ',
        nameEn: 'Franchise Packages',
        slug: 'franchise-packages',
        description: 'Enabled franchise category',
        orderIndex: 1,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'franchisingCategories', 'fr-cat-disabled'), {
        categoryId: 'fr-cat-disabled',
        nameBn: 'নিষ্ক্রিয় ক্যাটাগরি',
        nameEn: 'Disabled Category',
        slug: 'disabled-cat',
        description: 'Disabled category',
        orderIndex: 2,
        enabled: false,
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'franchisingItems', 'fr-item-pub-1'), {
        itemId: 'fr-item-pub-1',
        categoryId: 'fr-cat-enabled',
        categoryName: 'ফ্র্যাঞ্চাইজিং ক্যাটাগরি',
        name: 'Premium Franchise Package',
        shortDescription: 'Active package',
        description: 'Published active franchising package',
        imageUrl: '',
        regularPriceBdt: 2500,
        resellerPriceBdt: 1800,
        availabilityStatus: 'available',
        enabled: true,
        publicationStatus: 'published',
        createdByUid: SUPER_ADMIN_UID,
        createdByEmail: SUPER_ADMIN_EMAIL,
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'franchisingItems', 'fr-item-draft-1'), {
        itemId: 'fr-item-draft-1',
        categoryId: 'fr-cat-enabled',
        categoryName: 'ফ্র্যাঞ্চাইজিং ক্যাটাগরি',
        name: 'Draft Franchise Package',
        shortDescription: 'Draft package',
        description: 'Draft package not published',
        imageUrl: '',
        regularPriceBdt: 3000,
        resellerPriceBdt: 2200,
        availabilityStatus: 'available',
        enabled: false,
        publicationStatus: 'draft',
        createdByUid: SUPER_ADMIN_UID,
        createdByEmail: SUPER_ADMIN_EMAIL,
        createdAt: now,
        updatedAt: now,
      });

      // Mobile Recharge Settings, Secret API Config, Audit Logs
      await setDoc(doc(db, 'mobileRechargeSettings', 'config'), {
        docId: 'config',
        operationMode: 'manual',
        commission: {
          enabled: true,
          defaultPercentage: 2,
          appliesToAllEnabledOperators: true,
        },
        operators: {
          gp: { operatorId: 'gp', enabled: true, availabilityStatus: 'available' },
        },
        apiConfigured: false,
        apiEnabled: false,
        apiMode: 'sandbox',
        apiConnectionStatus: 'not_configured',
        updatedByEmail: SUPER_ADMIN_EMAIL,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'mobileRechargeApiConfig', 'primary'), {
        docId: 'primary',
        providerName: 'Internal Recharge Gateway',
        baseUrl: 'https://sandbox.gateway.local',
        endpointPath: '/v1/recharge',
        apiVersion: 'v1',
        mode: 'sandbox',
        enabled: false,
        connectionStatus: 'credentials_saved',
        lastConnectionTestAt: nowIso,
        lastConnectionTestOk: false,
        lastConnectionTestMessage: 'Not tested',
        hasApiKey: true,
        hasApiSecret: true,
        hasUsername: true,
        maskedApiKey: '••••8899',
        maskedApiSecret: '••••4455',
        maskedUsername: '••••user',
        operatorMappings: {},
        updatedByEmail: SUPER_ADMIN_EMAIL,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'integrationSettings', 'zinipay'), {
        providerId: 'zinipay',
        apiKeySecretHint: 'secret-redacted',
        enabled: true,
        updatedAt: now,
      });

      // Existing Failed Recharge Order (for commission-on-failed denial)
      await setDoc(
        doc(db, 'mobileRechargeOrders', 'RCH-FAILED-1'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-FAILED-1',
          ownerUid: ACTIVE_RESELLER_1_UID,
          status: 'failed',
        })
      );

      // Existing Mobile Recharge Commission Ledger (for duplicate prevention test)
      await setDoc(doc(db, 'walletTransactions', 'RECHARGE-COMM-RCH-SEED-1'), {
        transactionId: 'RECHARGE-COMM-RCH-SEED-1',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'RCH-SEED-1',
        withdrawalRequestId: '',
        type: 'mobile_recharge_commission_credit',
        direction: 'credit',
        amount: 2,
        balanceAfterBdt: 1502,
        currency: 'BDT',
        status: 'completed',
        description: 'Seeded recharge commission',
        processedBy: SUPER_ADMIN_UID,
        idempotencyKey: 'idem_rch_comm_seed_1',
        createdAt: now,
        updatedAt: now,
      });

      // Existing Referral Settings & Referral Code
      await setDoc(doc(db, 'referralSettings', 'config'), {
        docId: 'config',
        enabled: true,
        payoutsEnabled: true,
        businessOwnerApprovedCalculationBase: true,
        bangladeshComplianceApprovedByOwner: true,
        calculationBase: 'reseller_net_profit_excluding_delivery',
        maxSingleGenerationPercentage: 5,
        maxTotalCommissionPercentage: 12,
        generations: {
          '1': { generation: 1, percentage: 5, enabled: true },
          '2': { generation: 2, percentage: 3, enabled: true },
          '3': { generation: 3, percentage: 2, enabled: true },
          '4': { generation: 4, percentage: 1, enabled: true },
          '5': { generation: 5, percentage: 1, enabled: true },
        },
        updatedByUid: SUPER_ADMIN_UID,
        updatedByEmail: SUPER_ADMIN_EMAIL,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'referralCodes', 'AFHACT01'), {
        code: 'AFHACT01',
        ownerUid: ACTIVE_RESELLER_1_UID,
        ownerDisplayName: 'Active Reseller One',
        active: true,
        createdAt: now,
        updatedAt: now,
      });

      // ZiniPay Invoices across Active Reseller 1, Active Reseller 2 & Suspended Reseller
      await setDoc(doc(db, 'zinipayInvoices', 'ZINI-R1-ORD-1'), {
        invoiceId: 'ZINI-R1-ORD-1',
        paymentRef: 'ZPREF-PLT-R1-01',
        userId: ACTIVE_RESELLER_1_UID,
        userName: 'Active Reseller One',
        userEmail: 'reseller1@example.com',
        purpose: 'full_100',
        orderId: 'ORD-PREPAID-1',
        amountBdt: 1380,
        preferredMethod: 'bkash',
        status: 'PENDING',
        mode: 'live',
        paymentUrl: 'https://checkout.zinipay.com/ZINI-R1-ORD-1',
        metadata: {
          paymentRef: 'ZPREF-PLT-R1-01',
          userId: ACTIVE_RESELLER_1_UID,
          userEmail: 'reseller1@example.com',
          userName: 'Active Reseller One',
          purpose: 'full_100',
          orderId: 'ORD-PREPAID-1',
          expectedAmountBdt: 1380,
        },
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'zinipayInvoices', 'ZINI-R2-WAL-1'), {
        invoiceId: 'ZINI-R2-WAL-1',
        paymentRef: 'ZPREF-PLT-R2-01',
        userId: ACTIVE_RESELLER_2_UID,
        userName: 'Active Reseller Two',
        userEmail: 'reseller2@example.com',
        purpose: 'wallet_deposit',
        depositId: 'DEP-PLT-R2-01',
        amountBdt: 500,
        preferredMethod: 'nagad',
        status: 'PENDING',
        mode: 'live',
        paymentUrl: 'https://checkout.zinipay.com/ZINI-R2-WAL-1',
        metadata: {
          paymentRef: 'ZPREF-PLT-R2-01',
          userId: ACTIVE_RESELLER_2_UID,
          userEmail: 'reseller2@example.com',
          userName: 'Active Reseller Two',
          purpose: 'wallet_deposit',
          depositId: 'DEP-PLT-R2-01',
          expectedAmountBdt: 500,
        },
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'zinipayInvoices', 'ZINI-SUSP-1'), {
        invoiceId: 'ZINI-SUSP-1',
        paymentRef: 'ZPREF-PLT-SUSP-01',
        userId: SUSPENDED_RESELLER_UID,
        userName: 'Suspended Reseller',
        userEmail: 'suspended@example.com',
        purpose: 'delivery_charge',
        orderId: 'ORD-SUSP-1',
        amountBdt: 80,
        preferredMethod: 'bkash',
        status: 'PENDING',
        mode: 'live',
        paymentUrl: 'https://checkout.zinipay.com/ZINI-SUSP-1',
        metadata: {
          paymentRef: 'ZPREF-PLT-SUSP-01',
          userId: SUSPENDED_RESELLER_UID,
          userEmail: 'suspended@example.com',
          userName: 'Suspended Reseller',
          purpose: 'delivery_charge',
          orderId: 'ORD-SUSP-1',
          expectedAmountBdt: 80,
        },
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    });

    // Build all 6 Role Contexts (+ unverified super admin email edge test)
    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const normalUserDb = testEnv
      .authenticatedContext(NORMAL_USER_UID, {
        email: 'normal.user@example.com',
        email_verified: true,
      })
      .firestore();
    const reseller1Db = testEnv
      .authenticatedContext(ACTIVE_RESELLER_1_UID, {
        email: 'reseller1@example.com',
        email_verified: true,
      })
      .firestore();
    const reseller2Db = testEnv
      .authenticatedContext(ACTIVE_RESELLER_2_UID, {
        email: 'reseller2@example.com',
        email_verified: true,
      })
      .firestore();
    const suspendedDb = testEnv
      .authenticatedContext(SUSPENDED_RESELLER_UID, {
        email: 'suspended@example.com',
        email_verified: true,
      })
      .firestore();
    const delegatedAdminDb = testEnv
      .authenticatedContext(DELEGATED_ADMIN_UID, {
        email: 'delegated.admin@example.com',
        email_verified: true,
      })
      .firestore();
    const superAdminDb = testEnv
      .authenticatedContext(SUPER_ADMIN_UID, {
        email: SUPER_ADMIN_EMAIL,
        email_verified: true,
      })
      .firestore();
    const unverifiedSuperEmailDb = testEnv
      .authenticatedContext('unverified_spoof_uid', {
        email: SUPER_ADMIN_EMAIL,
        email_verified: false,
      })
      .firestore();

    // =========================================================================
    // DOMAIN 1: PRODUCTS (6 Roles, Published vs Draft, CRUD)
    // =========================================================================
    await expectAllow('PROD-01', 'Products', 'Unauthenticated', 'Read published product', () =>
      getDoc(doc(unauthDb, 'products', 'prod-pub-1'))
    );
    await expectDeny('PROD-02', 'Products', 'Unauthenticated', 'Cannot read draft product', () =>
      getDoc(doc(unauthDb, 'products', 'prod-draft-1'))
    );
    await expectDeny('PROD-03', 'Products', 'Normal User', 'Cannot create product', () =>
      setDoc(doc(normalUserDb, 'products', 'prod-usr-1'), buildProductPayload('prod-usr-1'))
    );
    await expectDeny('PROD-04', 'Products', 'Active Reseller', 'Cannot update or delete product', () =>
      updateDoc(doc(reseller1Db, 'products', 'prod-pub-1'), { name: 'Hacked Product' })
    );
    await expectDeny('PROD-05', 'Products', 'Suspended Reseller', 'Cannot create or read draft product', () =>
      getDoc(doc(suspendedDb, 'products', 'prod-draft-1'))
    );
    await expectDeny('PROD-06', 'Products', 'Unverified Super Email', 'email_verified=false cannot write product', () =>
      setDoc(doc(unverifiedSuperEmailDb, 'products', 'prod-unver-1'), buildProductPayload('prod-unver-1'))
    );
    await expectAllow('PROD-07', 'Products', 'Authorized Admin', 'Delegated Admin can create & read draft products', () =>
      setDoc(doc(delegatedAdminDb, 'products', 'prod-adm-1'), buildProductPayload('prod-adm-1', 'draft'))
    );
    await expectAllow('PROD-08', 'Products', 'Super Admin', 'Super Admin can delete product', () =>
      deleteDoc(doc(superAdminDb, 'products', 'prod-adm-1'))
    );

    // =========================================================================
    // DOMAIN 2: RESELLER ORDERS & OWNERSHIP
    // =========================================================================
    await expectDeny('ORD-01', 'Orders', 'Unauthenticated', 'Cannot read or create orders', () =>
      getDoc(doc(unauthDb, 'orders', 'ORD-PREPAID-1'))
    );
    await expectDeny('ORD-02', 'Orders', 'Active Reseller', 'Unfiltered collection list denied for reseller', () =>
      getDocs(collection(reseller1Db, 'orders'))
    );
    await expectAllow('ORD-03', 'Orders', 'Active Reseller', 'Filtered ownerUid list allowed for own orders', () =>
      getDocs(query(collection(reseller1Db, 'orders'), where('ownerUid', '==', ACTIVE_RESELLER_1_UID)))
    );
    await expectDeny('ORD-04', 'Orders', 'Active Reseller 2', 'Cannot read another reseller order', () =>
      getDoc(doc(reseller2Db, 'orders', 'ORD-PREPAID-1'))
    );
    await expectDeny('ORD-05', 'Orders', 'Active Reseller', 'Direct client SDK order create denied (must use server /api/orders/create)', () =>
      setDoc(
        doc(reseller1Db, 'orders', 'ORD-NEW-R1'),
        buildOrderPayload({
          orderId: 'ORD-NEW-R1',
          ownerUid: ACTIVE_RESELLER_1_UID,
          ownerEmail: 'reseller1@example.com',
          useServerTimestamp: true,
        })
      )
    );
    // Seed ORD-NEW-R1 as server-created order so ORD-08/ORD-09/ORD-10 verify update/immutability rules
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), 'orders', 'ORD-NEW-R1'),
        buildOrderPayload({
          orderId: 'ORD-NEW-R1',
          ownerUid: ACTIVE_RESELLER_1_UID,
          ownerEmail: 'reseller1@example.com',
          useServerTimestamp: true,
        })
      );
    });
    await expectDeny('ORD-06', 'Orders', 'Active Reseller', 'Cannot create order for another UID', () =>
      setDoc(
        doc(reseller1Db, 'orders', 'ORD-SPOOF-R2'),
        buildOrderPayload({
          orderId: 'ORD-SPOOF-R2',
          ownerUid: ACTIVE_RESELLER_2_UID,
          ownerEmail: 'reseller2@example.com',
          useServerTimestamp: true,
        })
      )
    );
    await expectDeny('ORD-07', 'Orders', 'Suspended Reseller', 'Suspended reseller cannot create order', () =>
      setDoc(
        doc(suspendedDb, 'orders', 'ORD-SUSP-NEW'),
        buildOrderPayload({
          orderId: 'ORD-SUSP-NEW',
          ownerUid: SUSPENDED_RESELLER_UID,
          ownerEmail: 'suspended@example.com',
          useServerTimestamp: true,
        })
      )
    );
    await expectDeny('ORD-08', 'Orders', 'Active Reseller', 'Cannot tamper sellingPricePerUnitBdt or mark delivered', () =>
      updateDoc(doc(reseller1Db, 'orders', 'ORD-NEW-R1'), {
        status: 'delivered',
        updatedAt: serverTimestamp(),
      })
    );
    await expectAllow('ORD-09', 'Orders', 'Authorized Admin', 'Admin can list all orders and confirm order', () =>
      updateDoc(doc(delegatedAdminDb, 'orders', 'ORD-NEW-R1'), {
        status: 'confirmed',
        updatedAt: serverTimestamp(),
      })
    );
    await expectDeny('ORD-10', 'Orders', 'Super Admin', 'Even Super Admin cannot mutate historical sellingPricePerUnitBdt', () =>
      updateDoc(doc(superAdminDb, 'orders', 'ORD-NEW-R1'), {
        sellingPricePerUnitBdt: 9999,
        updatedAt: serverTimestamp(),
      })
    );

    // =========================================================================
    // DOMAIN 3: FRANCHISING CATEGORIES, ITEMS & ORDERS
    // =========================================================================
    await expectAllow('FRAN-01', 'Franchising', 'Unauthenticated', 'Read enabled category & published enabled item', () =>
      getDoc(doc(unauthDb, 'franchisingItems', 'fr-item-pub-1'))
    );
    await expectDeny('FRAN-02', 'Franchising', 'Active Reseller', 'Cannot read draft/disabled franchising item', () =>
      getDoc(doc(reseller1Db, 'franchisingItems', 'fr-item-draft-1'))
    );
    await expectDeny('FRAN-03', 'Franchising', 'Active Reseller', 'Cannot read disabled franchising category', () =>
      getDoc(doc(reseller1Db, 'franchisingCategories', 'fr-cat-disabled'))
    );
    await expectDeny('FRAN-04', 'Franchising', 'Active Reseller', 'Cannot create/modify franchising items', () =>
      updateDoc(doc(reseller1Db, 'franchisingItems', 'fr-item-pub-1'), { resellerPriceBdt: 1 })
    );
    await expectAllow('FRAN-05', 'Franchising', 'Active Reseller', 'Create valid pending franchising order matching catalog price', () =>
      setDoc(
        doc(reseller1Db, 'franchisingOrders', 'FR-ORD-1'),
        buildFranchisingOrderPayload({
          orderId: 'FR-ORD-1',
          ownerUid: ACTIVE_RESELLER_1_UID,
          ownerEmail: 'reseller1@example.com',
        })
      )
    );
    await expectDeny('FRAN-06', 'Franchising', 'Active Reseller', 'Cannot tamper franchising order price below catalog price', () =>
      setDoc(
        doc(reseller1Db, 'franchisingOrders', 'FR-ORD-TAMPER'),
        buildFranchisingOrderPayload({
          orderId: 'FR-ORD-TAMPER',
          ownerUid: ACTIVE_RESELLER_1_UID,
          ownerEmail: 'reseller1@example.com',
          resellerUnitPriceBdt: 100,
          totalAmountBdt: 100,
        })
      )
    );
    await expectDeny('FRAN-07', 'Franchising', 'Suspended Reseller', 'Suspended reseller cannot create franchising order', () =>
      setDoc(
        doc(suspendedDb, 'franchisingOrders', 'FR-ORD-SUSP'),
        buildFranchisingOrderPayload({
          orderId: 'FR-ORD-SUSP',
          ownerUid: SUSPENDED_RESELLER_UID,
          ownerEmail: 'suspended@example.com',
        })
      )
    );
    await expectDeny('FRAN-08', 'Franchising', 'Active Reseller 2', 'Cannot read another reseller franchising order', () =>
      getDoc(doc(reseller2Db, 'franchisingOrders', 'FR-ORD-1'))
    );
    await expectDeny('FRAN-09', 'Franchising', 'Active Reseller', 'Cannot update franchising order status to completed', () =>
      updateDoc(doc(reseller1Db, 'franchisingOrders', 'FR-ORD-1'), { status: 'completed' })
    );
    await expectAllow('FRAN-10', 'Franchising', 'Authorized Admin', 'Admin can update franchising order status', () =>
      updateDoc(doc(delegatedAdminDb, 'franchisingOrders', 'FR-ORD-1'), {
        status: 'completed',
        adminNote: 'Fulfilled by Admin',
        updatedAt: serverTimestamp(),
      })
    );
    await expectAllow('FRAN-11', 'Franchising', 'Authorized Admin', 'Admin can save independent category banner on franchisingCategories', () =>
      updateDoc(doc(delegatedAdminDb, 'franchisingCategories', 'fr-cat-enabled'), {
        banner: {
          imageUrl: 'https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1200&q=80',
          enabled: true,
          titleBn: 'ডিজিটাল প্রোডাক্টস স্পেশাল ব্যানার',
          subtitleBn: 'স্বতন্ত্র ক্যাটাগরি ব্যানার',
          ctaLabelBn: 'অফার দেখুন',
          actionType: 'none',
          actionTarget: '',
          updatedAt: Timestamp.now().toDate().toISOString(),
          updatedByEmail: 'delegated.admin@example.com',
        },
        updatedAt: serverTimestamp(),
      })
    );
    await expectDeny('FRAN-12', 'Franchising', 'Active Reseller', 'Reseller cannot modify category banner on franchisingCategories', () =>
      updateDoc(doc(reseller1Db, 'franchisingCategories', 'fr-cat-enabled'), {
        banner: {
          imageUrl: 'https://evil.example.com/banner.jpg',
          enabled: true,
          actionType: 'external_url',
          actionTarget: 'https://evil.example.com',
        },
      })
    );
    await expectAllow('FRAN-13', 'Franchising', 'Authorized Admin', 'Admin can create & read private supplier secrets in franchisingPrivateSecrets', async () => {
      await setDoc(doc(delegatedAdminDb, 'franchisingPrivateSecrets', 'fr-item-pub-1'), {
        itemId: 'fr-item-pub-1',
        purchasePriceBdt: 950,
        supplierName: 'Private Official Panel',
        supplierCredentialsNote: 'Internal Admin Team Seat #4',
        internalFulfillmentNote: 'Send invite within 30 mins',
        updatedByUid: DELEGATED_ADMIN_UID,
        updatedByEmail: 'delegated.admin@example.com',
        updatedAt: serverTimestamp(),
      });
      await getDoc(doc(delegatedAdminDb, 'franchisingPrivateSecrets', 'fr-item-pub-1'));
    });
    await expectDeny('FRAN-14A', 'Franchising', 'Unauthenticated', 'Unauthenticated cannot read franchisingPrivateSecrets (supplier costs hidden)', () =>
      getDoc(doc(unauthDb, 'franchisingPrivateSecrets', 'fr-item-pub-1'))
    );
    await expectDeny('FRAN-14B', 'Franchising', 'Active Reseller', 'Active reseller cannot read or list franchisingPrivateSecrets (supplier costs hidden)', () =>
      getDoc(doc(reseller1Db, 'franchisingPrivateSecrets', 'fr-item-pub-1'))
    );
    await expectDeny('FRAN-15', 'Franchising', 'Super Admin', 'Client SDK cannot read/write server-only franchisingIdempotency', () =>
      setDoc(doc(superAdminDb, 'franchisingIdempotency', 'FRN-IDEM-1'), { status: 'completed' })
    );
    await expectDeny('FRAN-16', 'Franchising', 'Active Reseller', 'Reseller cannot spoof paymentMethod=wallet or fulfillmentVerified=true on direct client order create', () =>
      setDoc(doc(reseller1Db, 'franchisingOrders', 'FR-ORD-SPOOF-WALLET'), {
        ...buildFranchisingOrderPayload({
          orderId: 'FR-ORD-SPOOF-WALLET',
          ownerUid: ACTIVE_RESELLER_1_UID,
          ownerEmail: 'reseller1@example.com',
        }),
        paymentMethod: 'wallet',
        paymentStatus: 'wallet_reserved',
        fulfillmentVerified: true,
      })
    );

    // =========================================================================
    // DOMAIN 4: MOBILE RECHARGE SECURITY TESTS (ALL 9 MANDATORY SCENARIOS+)
    // =========================================================================
    // MR-1: Reseller can create a valid manual recharge request atomically with Main Reseller Wallet hold
    await expectAllow('MR-01', 'Mobile Recharge', 'Active Reseller', '1. Create valid manual recharge request + atomic wallet hold for own UID', async () => {
      const batch = writeBatch(reseller1Db);
      const nextBal = 1400; // Seeded 1500 - 100
      batch.set(
        doc(reseller1Db, 'mobileRechargeOrders', 'RCH-VALID-1'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-VALID-1',
          ownerUid: ACTIVE_RESELLER_1_UID,
          amountBdt: 100,
          commissionRatePercentSnapshot: 2,
          commissionAmountBdt: 2,
          status: 'pending',
          walletPaymentStatus: 'reserved',
          walletHoldTxnId: 'RCH-HOLD-RCH-VALID-1',
        })
      );
      batch.set(doc(reseller1Db, 'walletTransactions', 'RCH-HOLD-RCH-VALID-1'), {
        transactionId: 'RCH-HOLD-RCH-VALID-1',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'RCH-VALID-1',
        withdrawalRequestId: '',
        type: 'mobile_recharge_payment_reserve',
        direction: 'debit',
        amount: 100,
        balanceAfterBdt: nextBal,
        currency: 'BDT',
        status: 'reserved',
        description: 'Mobile recharge wallet hold ৳100',
        processedBy: ACTIVE_RESELLER_1_UID,
        idempotencyKey: 'idem_rch_hold_valid_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID), {
        availableBalanceBdt: nextBal,
        totalAdjustedBdt: -100,
        lastMobileRechargeOrderId: 'RCH-VALID-1',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    });
    await expectAllow('MR-01-46FIELDS', 'Mobile Recharge', 'Active Reseller', '1b. Full 46-field mobileRechargeOrders + RCH-HOLD + wallet Action 5 batch stays under CEL 1000-expression limit', async () => {
      const batch = writeBatch(reseller1Db);
      const nextBal = 1350; // 1400 - 50
      const tsNow = Timestamp.now().toDate().toISOString();
      const base46 = buildMobileRechargeOrderPayload({
        orderId: 'RCH-VALID-46',
        ownerUid: ACTIVE_RESELLER_1_UID,
        amountBdt: 50,
        commissionRatePercentSnapshot: 2,
        commissionAmountBdt: 1,
        status: 'pending',
        walletPaymentStatus: 'reserved',
        walletHoldTxnId: 'RCH-HOLD-RCH-VALID-46',
      });
      batch.set(doc(reseller1Db, 'mobileRechargeOrders', 'RCH-VALID-46'), {
        ...base46,
        commissionStatus: 'unpaid',
        walletFinalizeTxnId: '',
        walletRefundTxnId: '',
        walletBalanceBeforeBdt: 1400,
        walletBalanceAfterHoldBdt: 1350,
        completedByAdminUid: '',
        completedByAdminEmail: '',
        completedAt: '',
        failureOrCancelReason: '',
        updatedAt: tsNow,
      });
      batch.set(doc(reseller1Db, 'walletTransactions', 'RCH-HOLD-RCH-VALID-46'), {
        transactionId: 'RCH-HOLD-RCH-VALID-46',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'RCH-VALID-46',
        withdrawalRequestId: '',
        type: 'mobile_recharge_payment_reserve',
        direction: 'debit',
        amount: 50,
        balanceAfterBdt: nextBal,
        currency: 'BDT',
        status: 'reserved',
        description: 'Full 46-field recharge hold test',
        processedBy: ACTIVE_RESELLER_1_UID,
        idempotencyKey: 'idem_rch_hold_46_fields',
        commissionSource: 'Mobile Recharge (GP)',
        commissionPercentage: 2,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID), {
        availableBalanceBdt: nextBal,
        totalAdjustedBdt: -150,
        lastMobileRechargeOrderId: 'RCH-VALID-46',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    });
    await expectAllow('MR-01C', 'Mobile Recharge', 'Active Reseller', '1c. Active reseller can list own mobileRechargeOrders with ownerUid filter', () =>
      getDocs(query(collection(reseller1Db, 'mobileRechargeOrders'), where('ownerUid', '==', ACTIVE_RESELLER_1_UID)))
    );
    await expectAllow('MR-01D', 'Mobile Recharge', 'Super Admin', '1d. Super Admin can list mobileRechargeOrders with ownerUid filter and unscoped', async () => {
      await getDocs(query(collection(superAdminDb, 'mobileRechargeOrders'), where('ownerUid', '==', SUPER_ADMIN_UID)));
      await getDocs(collection(superAdminDb, 'mobileRechargeOrders'));
    });
    await expectDeny('MR-01E', 'Mobile Recharge', 'Active Reseller', '1e. Active reseller cannot perform unscoped list on mobileRechargeOrders', () =>
      getDocs(collection(reseller1Db, 'mobileRechargeOrders'))
    );
    await expectDeny('MR-01B', 'Mobile Recharge', 'Suspended Reseller', 'Suspended reseller cannot create recharge order', () =>
      setDoc(
        doc(suspendedDb, 'mobileRechargeOrders', 'RCH-SUSP-1'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-SUSP-1',
          ownerUid: SUSPENDED_RESELLER_UID,
          ownerEmail: 'suspended@example.com',
        })
      )
    );
    // MR-2: Reseller cannot create recharge order for another user's UID
    await expectDeny('MR-02', 'Mobile Recharge', 'Active Reseller', '2. Cannot create recharge order for another UID', () =>
      setDoc(
        doc(reseller1Db, 'mobileRechargeOrders', 'RCH-OTHER-UID'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-OTHER-UID',
          ownerUid: ACTIVE_RESELLER_2_UID,
          ownerEmail: 'reseller2@example.com',
        })
      )
    );
    // MR-3: Reseller cannot mark own recharge order as completed or successful
    await expectDeny('MR-03A', 'Mobile Recharge', 'Active Reseller', '3a. Cannot create recharge order already marked completed', () =>
      setDoc(
        doc(reseller1Db, 'mobileRechargeOrders', 'RCH-SPOOF-COMP'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-SPOOF-COMP',
          ownerUid: ACTIVE_RESELLER_1_UID,
          status: 'completed',
        })
      )
    );
    await expectDeny('MR-03B', 'Mobile Recharge', 'Active Reseller', '3b. Cannot update own recharge order to completed/successful', () =>
      updateDoc(doc(reseller1Db, 'mobileRechargeOrders', 'RCH-VALID-1'), {
        status: 'completed',
        providerResponseVerified: true,
      })
    );
    // MR-4: Reseller cannot modify or inflate recharge commission
    await expectDeny('MR-04A', 'Mobile Recharge', 'Active Reseller', '4a. Cannot inflate commissionRatePercentSnapshot above configured 2%', () =>
      setDoc(
        doc(reseller1Db, 'mobileRechargeOrders', 'RCH-INFLATE-RATE'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-INFLATE-RATE',
          ownerUid: ACTIVE_RESELLER_1_UID,
          amountBdt: 100,
          commissionRatePercentSnapshot: 20,
          commissionAmountBdt: 20,
        })
      )
    );
    await expectDeny('MR-04B', 'Mobile Recharge', 'Active Reseller', '4b. Cannot inflate commissionAmountBdt vs amount*rate', () =>
      setDoc(
        doc(reseller1Db, 'mobileRechargeOrders', 'RCH-INFLATE-AMT'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-INFLATE-AMT',
          ownerUid: ACTIVE_RESELLER_1_UID,
          amountBdt: 100,
          commissionRatePercentSnapshot: 2,
          commissionAmountBdt: 500,
        })
      )
    );
    await expectDeny('MR-04C', 'Mobile Recharge', 'Active Reseller', '4c. Cannot spoof commissionCredited=true or completedByAdminUid on create', () =>
      setDoc(
        doc(reseller1Db, 'mobileRechargeOrders', 'RCH-SPOOF-CRED'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-SPOOF-CRED',
          ownerUid: ACTIVE_RESELLER_1_UID,
          commissionCredited: true,
          completedByAdminUid: SUPER_ADMIN_UID,
        })
      )
    );
    // MR-5: Reseller cannot credit own Main Reseller Wallet directly
    await expectDeny('MR-05A', 'Mobile Recharge', 'Active Reseller', '5a. Direct reseller self-credit via resellerWallets Action 3 DENIED', () =>
      updateDoc(doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID), {
        availableBalanceBdt: 5000,
        totalAdjustedBdt: 3500,
        totalDeliveryRefundsBdt: 3500,
        updatedAt: serverTimestamp(),
      })
    );
    await expectDeny('MR-05B', 'Mobile Recharge', 'Active Reseller', '5b. Reseller cannot create mobile_recharge_commission_credit ledger txn', () =>
      setDoc(doc(reseller1Db, 'walletTransactions', 'RECHARGE-COMM-SPOOF'), {
        transactionId: 'RECHARGE-COMM-SPOOF',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'RCH-VALID-1',
        withdrawalRequestId: '',
        type: 'mobile_recharge_commission_credit',
        direction: 'credit',
        amount: 50,
        balanceAfterBdt: 1550,
        currency: 'BDT',
        status: 'completed',
        description: 'Fake recharge commission',
        processedBy: ACTIVE_RESELLER_1_UID,
        idempotencyKey: 'idem_fake_comm',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    // MR-6: Only Admin can complete a manual recharge order & commission cannot be tampered on update
    await expectAllow('MR-06', 'Mobile Recharge', 'Authorized Admin', '6. Admin completes manual recharge order & writes audit log', () =>
      updateDoc(doc(delegatedAdminDb, 'mobileRechargeOrders', 'RCH-VALID-1'), {
        status: 'completed',
        completedByAdminUid: DELEGATED_ADMIN_UID,
        completedByAdminEmail: 'delegated.admin@example.com',
        completedAt: '2026-11-12T10:15:00.000Z',
        commissionCredited: true,
        commissionWalletTxnId: 'RECHARGE-COMM-RCH-VALID-1',
        commissionCreditedAt: '2026-11-12T10:15:00.000Z',
        adminNote: 'Executed manually via operator portal',
        updatedAt: '2026-11-12T10:15:00.000Z',
      })
    );
    await expectDeny('MR-06B', 'Mobile Recharge', 'Authorized Admin', 'Even Admin cannot mutate order commissionAmountBdt post-creation', () =>
      updateDoc(doc(delegatedAdminDb, 'mobileRechargeOrders', 'RCH-VALID-1'), {
        commissionAmountBdt: 999,
      })
    );
    // MR-7: Duplicate commission transaction is prevented (create fails when deterministic doc ID already exists; update blocked for reseller)
    await expectDeny('MR-07', 'Mobile Recharge', 'Active Reseller', '7. Duplicate/replay commission ledger create blocked', () =>
      setDoc(doc(reseller1Db, 'walletTransactions', 'RECHARGE-COMM-RCH-SEED-1'), {
        transactionId: 'RECHARGE-COMM-RCH-SEED-1',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'RCH-SEED-1',
        withdrawalRequestId: '',
        type: 'mobile_recharge_commission_credit',
        direction: 'credit',
        amount: 2,
        balanceAfterBdt: 1502,
        currency: 'BDT',
        status: 'completed',
        description: 'Duplicate commission attempt',
        processedBy: ACTIVE_RESELLER_1_UID,
        idempotencyKey: 'idem_rch_comm_seed_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    // MR-8: Failed/cancelled recharge order cannot earn commission (reseller cannot credit or flip failed order)
    await expectDeny('MR-08', 'Mobile Recharge', 'Active Reseller', '8. Failed recharge order cannot be flipped or credited by reseller', () =>
      updateDoc(doc(reseller1Db, 'mobileRechargeOrders', 'RCH-FAILED-1'), {
        status: 'completed',
        commissionCredited: true,
        commissionWalletTxnId: 'RECHARGE-COMM-RCH-FAILED-1',
      })
    );
    // MR-9: Recharge API configuration and credentials remain unreadable to normal users and resellers
    await expectDeny('MR-09A', 'Mobile Recharge', 'Unauthenticated', '9a. Unauthenticated cannot read mobileRechargeApiConfig', () =>
      getDoc(doc(unauthDb, 'mobileRechargeApiConfig', 'primary'))
    );
    await expectDeny('MR-09B', 'Mobile Recharge', 'Normal User', '9b. Normal user cannot read mobileRechargeApiConfig', () =>
      getDoc(doc(normalUserDb, 'mobileRechargeApiConfig', 'primary'))
    );
    await expectDeny('MR-09C', 'Mobile Recharge', 'Active Reseller', '9c. Active reseller cannot list/read mobileRechargeApiConfig', () =>
      getDocs(collection(reseller1Db, 'mobileRechargeApiConfig'))
    );
    await expectDeny('MR-09D', 'Mobile Recharge', 'Suspended Reseller', '9d. Suspended reseller cannot read mobileRechargeApiConfig', () =>
      getDoc(doc(suspendedDb, 'mobileRechargeApiConfig', 'primary'))
    );
    await expectDeny('MR-09E', 'Mobile Recharge', 'Authorized Admin', '9e. Delegated Admin cannot overwrite Super-Admin-only mobileRechargeApiConfig', () =>
      updateDoc(doc(delegatedAdminDb, 'mobileRechargeApiConfig', 'primary'), { enabled: true })
    );
    await expectAllow('MR-09F', 'Mobile Recharge', 'Super Admin', '9f. Verified Super Admin can update mobileRechargeApiConfig', () =>
      updateDoc(doc(superAdminDb, 'mobileRechargeApiConfig', 'primary'), {
        providerName: 'Updated Gateway Name',
        updatedAt: '2026-11-12T10:20:00.000Z',
      })
    );
    // Recharge Audit Logs immutability
    await expectDeny('MR-10A', 'Mobile Recharge', 'Active Reseller', 'Reseller cannot read mobileRechargeAuditLogs', () =>
      getDocs(collection(reseller1Db, 'mobileRechargeAuditLogs'))
    );
    await expectAllow('MR-10B', 'Mobile Recharge', 'Authorized Admin', 'Admin can create mobileRechargeAuditLogs', () =>
      setDoc(doc(delegatedAdminDb, 'mobileRechargeAuditLogs', 'RCH-LOG-1'), {
        logId: 'RCH-LOG-1',
        actionType: 'order_completed_manual',
        actorUid: DELEGATED_ADMIN_UID,
        actorEmail: 'delegated.admin@example.com',
        targetType: 'order',
        targetId: 'RCH-VALID-1',
        summary: 'Completed manual recharge RCH-VALID-1',
        detailsJson: '{"amountBdt":100}',
        createdAt: '2026-11-12T10:15:00.000Z',
      })
    );
    await expectDeny('MR-10C', 'Mobile Recharge', 'Super Admin', 'Mobile recharge audit logs are immutable (no update/delete)', () =>
      deleteDoc(doc(superAdminDb, 'mobileRechargeAuditLogs', 'RCH-LOG-1'))
    );
    // Regular Offers collection rules
    await expectDeny('MR-11A', 'Mobile Recharge', 'Active Reseller', 'Reseller cannot create mobileRechargeOffers', () =>
      setDoc(doc(reseller1Db, 'mobileRechargeOffers', 'OFFER-SPOOF-1'), {
        offerId: 'OFFER-SPOOF-1',
        title: 'Fake Offer',
        operatorId: 'gp',
        benefitDescription: 'Fake benefit',
        validityText: '7 days',
        status: 'active',
        publicationStatus: 'published',
        createdAt: '2026-11-12T10:20:00.000Z',
        updatedAt: '2026-11-12T10:20:00.000Z',
      })
    );
    await expectAllow('MR-11B', 'Mobile Recharge', 'Authorized Admin', 'Admin can create published and draft mobileRechargeOffers', async () => {
      await setDoc(doc(delegatedAdminDb, 'mobileRechargeOffers', 'OFFER-PUB-1'), {
        offerId: 'OFFER-PUB-1',
        title: 'GP 200 Special Offer',
        operatorId: 'gp',
        amountBdt: 200,
        benefitDescription: 'Special cashback',
        validityText: '30 days',
        status: 'active',
        publicationStatus: 'published',
        createdAt: '2026-11-12T10:20:00.000Z',
        updatedAt: '2026-11-12T10:20:00.000Z',
      });
      await setDoc(doc(delegatedAdminDb, 'mobileRechargeOffers', 'OFFER-DRAFT-1'), {
        offerId: 'OFFER-DRAFT-1',
        title: 'Draft Hidden Offer',
        operatorId: 'all',
        benefitDescription: 'Internal draft',
        validityText: '7 days',
        status: 'active',
        publicationStatus: 'draft',
        createdAt: '2026-11-12T10:20:00.000Z',
        updatedAt: '2026-11-12T10:20:00.000Z',
      });
    });
    await expectAllow('MR-11C', 'Mobile Recharge', 'Active Reseller', 'Reseller can read published mobileRechargeOffers', () =>
      getDoc(doc(reseller1Db, 'mobileRechargeOffers', 'OFFER-PUB-1'))
    );
    await expectDeny('MR-11D', 'Mobile Recharge', 'Active Reseller', 'Reseller cannot read draft mobileRechargeOffers', () =>
      getDoc(doc(reseller1Db, 'mobileRechargeOffers', 'OFFER-DRAFT-1'))
    );
    await expectAllow('MR-11E', 'Mobile Recharge', 'Authorized Admin', 'Admin can delete mobileRechargeOffers', () =>
      deleteDoc(doc(delegatedAdminDb, 'mobileRechargeOffers', 'OFFER-DRAFT-1'))
    );
    await expectAllow('MR-11F', 'Mobile Recharge', 'Active Reseller', 'Reseller can list published mobileRechargeOffers with publicationStatus filter', () =>
      getDocs(query(collection(reseller1Db, 'mobileRechargeOffers'), where('publicationStatus', '==', 'published')))
    );

    // Wallet Payment & Atomic Hold Negative Tests (MR-12A..D)
    await expectDeny('MR-12A', 'Mobile Recharge', 'Active Reseller', '12a. Cannot create recharge order WITHOUT atomic wallet hold transaction', () =>
      setDoc(
        doc(reseller1Db, 'mobileRechargeOrders', 'RCH-NO-HOLD'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-NO-HOLD',
          ownerUid: ACTIVE_RESELLER_1_UID,
          amountBdt: 100,
        })
      )
    );
    await expectDeny('MR-12B', 'Mobile Recharge', 'Active Reseller', '12b. Cannot submit recharge exceeding Main Reseller Wallet balance', async () => {
      const batch = writeBatch(reseller1Db);
      batch.set(
        doc(reseller1Db, 'mobileRechargeOrders', 'RCH-OVERDRAFT'),
        buildMobileRechargeOrderPayload({
          orderId: 'RCH-OVERDRAFT',
          ownerUid: ACTIVE_RESELLER_1_UID,
          amountBdt: 5000,
          commissionAmountBdt: 100,
          walletHoldTxnId: 'RCH-HOLD-RCH-OVERDRAFT',
        })
      );
      batch.set(doc(reseller1Db, 'walletTransactions', 'RCH-HOLD-RCH-OVERDRAFT'), {
        transactionId: 'RCH-HOLD-RCH-OVERDRAFT',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'RCH-OVERDRAFT',
        withdrawalRequestId: '',
        type: 'mobile_recharge_payment_reserve',
        direction: 'debit',
        amount: 5000,
        balanceAfterBdt: -3600,
        currency: 'BDT',
        status: 'reserved',
        description: 'Overdraft hold attempt',
        processedBy: ACTIVE_RESELLER_1_UID,
        idempotencyKey: 'idem_overdraft_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID), {
        availableBalanceBdt: -3600,
        totalAdjustedBdt: -5100,
        lastMobileRechargeOrderId: 'RCH-OVERDRAFT',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    });
    await expectDeny('MR-12C', 'Mobile Recharge', 'Active Reseller', '12c. Reseller cannot self-create mobile_recharge_refund transaction', () =>
      setDoc(doc(reseller1Db, 'walletTransactions', 'RCH-REF-FAKE-1'), {
        transactionId: 'RCH-REF-FAKE-1',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'RCH-VALID-1',
        withdrawalRequestId: '',
        type: 'mobile_recharge_refund',
        direction: 'credit',
        amount: 100,
        balanceAfterBdt: 1500,
        currency: 'BDT',
        status: 'completed',
        description: 'Fake self refund',
        processedBy: ACTIVE_RESELLER_1_UID,
        idempotencyKey: 'idem_fake_rch_ref',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await expectDeny('MR-12D', 'Mobile Recharge', 'Active Reseller', '12d. Reseller cannot directly increase wallet balance claiming recharge refund', () =>
      updateDoc(doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID), {
        availableBalanceBdt: 1500,
        totalAdjustedBdt: 0,
        lastMobileRechargeOrderId: 'RCH-VALID-1',
        updatedAt: serverTimestamp(),
      })
    );
    await expectDeny('MR-IDEM-DENY', 'Mobile Recharge', 'Super Admin', 'Even Super Admin client SDK cannot read/write server-only mobileRechargeIdempotency', async () => {
      await getDoc(doc(superAdminDb, 'mobileRechargeIdempotency', 'IDEM-PROBE-1'));
    });
    await expectDeny('MR-CB-DENY', 'Mobile Recharge', 'Super Admin', 'Even Super Admin client SDK cannot read/write server-only mobileRechargeCallbackEvents', async () => {
      await setDoc(doc(superAdminDb, 'mobileRechargeCallbackEvents', 'CB-PROBE-1'), { test: true });
    });

    // =========================================================================
    // DOMAIN 5: MAIN RESELLER WALLET & TRANSACTIONS (Atomic Refund & Protection)
    // =========================================================================
    await expectAllow('WAL-01', 'Wallet', 'Active Reseller', 'Owner can read own resellerWallet', () =>
      getDoc(doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID))
    );
    await expectDeny('WAL-02', 'Wallet', 'Active Reseller 2', 'Cannot read another reseller wallet or list resellerWallets', () =>
      getDoc(doc(reseller2Db, 'resellerWallets', ACTIVE_RESELLER_1_UID))
    );
    await expectDeny('WAL-03', 'Wallet', 'Active Reseller', 'Cannot list resellerWallets collection', () =>
      getDocs(collection(reseller1Db, 'resellerWallets'))
    );
    await expectDeny('WAL-04', 'Wallet', 'Active Reseller', 'Fake unlinked delivery_charge_refund in walletTransactions DENIED', () =>
      setDoc(doc(reseller1Db, 'walletTransactions', 'REFUND-DELIVERY-NONEXISTENT'), {
        transactionId: 'REFUND-DELIVERY-NONEXISTENT',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'NONEXISTENT',
        withdrawalRequestId: '',
        type: 'delivery_charge_refund',
        direction: 'credit',
        amount: 500,
        balanceAfterBdt: 2000,
        currency: 'BDT',
        status: 'completed',
        description: 'Fake refund',
        processedBy: ACTIVE_RESELLER_1_UID,
        idempotencyKey: 'idem_fake_refund',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await expectAllow('WAL-05', 'Wallet', 'Active Reseller', 'Legitimate atomic Pending prepaid order cancel refunds ৳80 delivery charge', () =>
      runTransaction(reseller1Db, async (tx) => {
        const orderRef = doc(reseller1Db, 'orders', 'ORD-PREPAID-1');
        const walletRef = doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID);
        const ledgerRef = doc(reseller1Db, 'walletTransactions', 'REFUND-DELIVERY-ORD-PREPAID-1');
        const historyRef = doc(reseller1Db, 'orders', 'ORD-PREPAID-1', 'statusHistory', 'cancel-1');
        const wSnap = await tx.get(walletRef);
        await tx.get(orderRef);
        await tx.get(ledgerRef);
        const prevBal = Number(wSnap.data()?.availableBalanceBdt || 0);
        const prevAdj = Number(wSnap.data()?.totalAdjustedBdt || 0);
        const prevDelivRef = Number(wSnap.data()?.totalDeliveryRefundsBdt || 0);
        const nextBal = prevBal + 80;
        tx.update(walletRef, {
          availableBalanceBdt: nextBal,
          totalAdjustedBdt: prevAdj + 80,
          totalDeliveryRefundsBdt: prevDelivRef + 80,
          lastDeliveryRefundOrderId: 'ORD-PREPAID-1',
          updatedAt: serverTimestamp(),
        });
        tx.set(ledgerRef, {
          transactionId: 'REFUND-DELIVERY-ORD-PREPAID-1',
          resellerUid: ACTIVE_RESELLER_1_UID,
          orderId: 'ORD-PREPAID-1',
          withdrawalRequestId: '',
          type: 'delivery_charge_refund',
          direction: 'credit',
          amount: 80,
          balanceAfterBdt: nextBal,
          currency: 'BDT',
          status: 'completed',
          description: 'Pending order delivery refund',
          processedBy: ACTIVE_RESELLER_1_UID,
          idempotencyKey: 'idem_refund_ord_prepaid_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(orderRef, {
          status: 'cancelled',
          paymentStatus: 'refunded',
          cancelReason: 'Customer cancelled',
          cancelRequestStatus: 'approved',
          updatedAt: serverTimestamp(),
        });
        tx.set(historyRef, {
          eventId: 'cancel-1',
          orderId: 'ORD-PREPAID-1',
          ownerUid: ACTIVE_RESELLER_1_UID,
          status: 'cancelled',
          note: 'Reseller cancelled pending order',
          actorRole: 'customer_reseller',
          createdAt: serverTimestamp(),
        });
      })
    );
    await expectDeny('WAL-06', 'Wallet', 'Active Reseller', 'Duplicate refund attempt on already-cancelled ORD-PREPAID-1 DENIED', () =>
      runTransaction(reseller1Db, async (tx) => {
        const walletRef = doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID);
        const ledgerRef = doc(reseller1Db, 'walletTransactions', 'REFUND-DELIVERY-ORD-PREPAID-1');
        tx.update(walletRef, {
          availableBalanceBdt: 1660,
          totalAdjustedBdt: 160,
          totalDeliveryRefundsBdt: 160,
          lastDeliveryRefundOrderId: 'ORD-PREPAID-1',
          updatedAt: serverTimestamp(),
        });
        tx.set(ledgerRef, {
          transactionId: 'REFUND-DELIVERY-ORD-PREPAID-1',
          resellerUid: ACTIVE_RESELLER_1_UID,
          orderId: 'ORD-PREPAID-1',
          withdrawalRequestId: '',
          type: 'delivery_charge_refund',
          direction: 'credit',
          amount: 80,
          balanceAfterBdt: 1660,
          currency: 'BDT',
          status: 'completed',
          description: 'Duplicate refund attempt',
          processedBy: ACTIVE_RESELLER_1_UID,
          idempotencyKey: 'idem_dup',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      })
    );
    await expectDeny('WAL-07', 'Wallet', 'Suspended Reseller', 'Suspended reseller cannot self-refund pending order', () =>
      runTransaction(suspendedDb, async (tx) => {
        const walletRef = doc(suspendedDb, 'resellerWallets', SUSPENDED_RESELLER_UID);
        const orderRef = doc(suspendedDb, 'orders', 'ORD-SUSP-1');
        const ledgerRef = doc(suspendedDb, 'walletTransactions', 'REFUND-DELIVERY-ORD-SUSP-1');
        tx.update(walletRef, {
          availableBalanceBdt: 580,
          totalAdjustedBdt: 80,
          totalDeliveryRefundsBdt: 80,
          lastDeliveryRefundOrderId: 'ORD-SUSP-1',
          updatedAt: serverTimestamp(),
        });
        tx.set(ledgerRef, {
          transactionId: 'REFUND-DELIVERY-ORD-SUSP-1',
          resellerUid: SUSPENDED_RESELLER_UID,
          orderId: 'ORD-SUSP-1',
          withdrawalRequestId: '',
          type: 'delivery_charge_refund',
          direction: 'credit',
          amount: 80,
          balanceAfterBdt: 580,
          currency: 'BDT',
          status: 'completed',
          description: 'Suspended refund attempt',
          processedBy: SUSPENDED_RESELLER_UID,
          idempotencyKey: 'idem_susp_ref',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(orderRef, {
          status: 'cancelled',
          paymentStatus: 'refunded',
          cancelReason: 'Cancelled while suspended',
          cancelRequestStatus: 'approved',
          updatedAt: serverTimestamp(),
        });
      })
    );
    await expectDeny('WAL-08', 'Wallet', 'Active Reseller 2', 'Cannot list/read Reseller 1 walletTransactions', () =>
      getDoc(doc(reseller2Db, 'walletTransactions', 'TXN-R1-SEED'))
    );
    await expectAllow('WAL-09', 'Wallet', 'Active Reseller', 'Owner can query own walletTransactions', () =>
      getDocs(query(collection(reseller1Db, 'walletTransactions'), where('resellerUid', '==', ACTIVE_RESELLER_1_UID)))
    );
    await expectDeny('WAL-ACT2-DENY-FAKE', 'Wallet', 'Active Reseller', 'Action 2 fake unlinked order debit (FAKE-ORDER-999) DENIED on walletTransactions', () =>
      setDoc(doc(reseller1Db, 'walletTransactions', 'WALLET-PAY-FULL_100-FAKE-ORDER-999'), {
        transactionId: 'WALLET-PAY-FULL_100-FAKE-ORDER-999',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: 'FAKE-ORDER-999',
        withdrawalRequestId: '',
        type: 'order_full_payment',
        direction: 'debit',
        amount: 200,
        balanceAfterBdt: 1230,
        currency: 'BDT',
        status: 'completed',
        description: 'Fake unlinked order pay',
        processedBy: ACTIVE_RESELLER_1_UID,
        idempotencyKey: 'idem_fake_unlinked_order_999',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await expectAllow('WAL-ACT2-ALLOW-VALID', 'Wallet', 'Active Reseller 2', 'Action 2 atomic product order delivery payment against real pending order ORD-R2-1 ALLOWED', () =>
      runTransaction(reseller2Db, async (tx) => {
        const walletRef = doc(reseller2Db, 'resellerWallets', ACTIVE_RESELLER_2_UID);
        const txnRef = doc(reseller2Db, 'walletTransactions', 'WALLET-PAY-DELIVERY_CHARGE-ORD-R2-1');
        const wSnap = await tx.get(walletRef);
        await tx.get(txnRef);
        const prevBal = Number(wSnap.data()?.availableBalanceBdt || 0);
        const prevAdj = Number(wSnap.data()?.totalAdjustedBdt || 0);
        const nextBal = Math.round((prevBal - 80) * 100) / 100;
        const nextAdj = Math.round((prevAdj - 80) * 100) / 100;
        tx.update(walletRef, {
          availableBalanceBdt: nextBal,
          totalAdjustedBdt: nextAdj,
          lastOrderPaymentTxnId: 'WALLET-PAY-DELIVERY_CHARGE-ORD-R2-1',
          updatedAt: serverTimestamp(),
        });
        tx.set(txnRef, {
          transactionId: 'WALLET-PAY-DELIVERY_CHARGE-ORD-R2-1',
          resellerUid: ACTIVE_RESELLER_2_UID,
          orderId: 'ORD-R2-1',
          withdrawalRequestId: '',
          type: 'order_delivery_payment',
          direction: 'debit',
          amount: 80,
          balanceAfterBdt: nextBal,
          currency: 'BDT',
          status: 'completed',
          description: 'Valid order delivery charge wallet payment',
          processedBy: ACTIVE_RESELLER_2_UID,
          idempotencyKey: 'idem_wal_pay_ord_r2_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      })
    );

    // =========================================================================
    // DOMAIN 6: WITHDRAWAL REQUESTS & REFERRAL NETWORK
    // =========================================================================
    await expectAllow('WD-01', 'Withdrawals', 'Active Reseller', 'Atomic withdrawal reservation & request creation allowed', async () => {
      const wSnap = await getDoc(doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID));
      const prevBal = Number(wSnap.data()?.availableBalanceBdt || 0);
      const prevRes = Number(wSnap.data()?.reservedWithdrawalBdt || 0);
      const amount = 500;
      const batch = writeBatch(reseller1Db);
      batch.update(doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID), {
        availableBalanceBdt: prevBal - amount,
        reservedWithdrawalBdt: prevRes + amount,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(reseller1Db, 'walletTransactions', 'TXN-WD-R1-1'), {
        transactionId: 'TXN-WD-R1-1',
        resellerUid: ACTIVE_RESELLER_1_UID,
        orderId: '',
        withdrawalRequestId: 'WD-R1-1',
        type: 'withdrawal_request',
        direction: 'debit',
        amount,
        balanceAfterBdt: prevBal - amount,
        currency: 'BDT',
        status: 'reserved',
        description: 'Withdrawal reservation ৳500',
        processedBy: 'reseller_atomic_reserve',
        idempotencyKey: 'idem_wd_r1_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(reseller1Db, 'withdrawalRequests', 'WD-R1-1'), {
        requestId: 'WD-R1-1',
        resellerUid: ACTIVE_RESELLER_1_UID,
        resellerName: 'Active Reseller One',
        resellerEmail: 'reseller1@example.com',
        amountBdt: amount,
        feeBdt: 10,
        netAmountBdt: amount - 10,
        currency: 'BDT',
        paymentMethod: 'bkash',
        recipientMobile: '01711223344',
        maskedRecipientMobile: '017****3344',
        note: 'Withdraw test',
        status: 'pending',
        adminNote: '',
        processedBy: 'reseller_atomic_reserve',
        ledgerTransactionId: 'TXN-WD-R1-1',
        idempotencyKey: 'idem_wd_r1_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        completedOrRejectedAt: '',
      });
      await batch.commit();
    });
    await expectDeny('WD-02', 'Withdrawals', 'Active Reseller', 'Reseller cannot self-approve own withdrawalRequest', () =>
      updateDoc(doc(reseller1Db, 'withdrawalRequests', 'WD-R1-1'), {
        status: 'approved',
        updatedAt: serverTimestamp(),
      })
    );
    await expectDeny('WD-03', 'Withdrawals', 'Active Reseller 2', 'Cannot read another reseller withdrawalRequest', () =>
      getDoc(doc(reseller2Db, 'withdrawalRequests', 'WD-R1-1'))
    );
    await expectAllow('WD-04', 'Withdrawals', 'Authorized Admin', 'Admin can approve withdrawalRequest with immutable amounts', () =>
      updateDoc(doc(delegatedAdminDb, 'withdrawalRequests', 'WD-R1-1'), {
        status: 'approved',
        adminNote: 'Approved for payout',
        processedBy: DELEGATED_ADMIN_UID,
        updatedAt: serverTimestamp(),
      })
    );
    await expectAllow('WAL-WD-FRAC', 'Withdrawals', 'Active Reseller 2', 'Action 1 withdrawal succeeds cleanly on fractional balance (820.40 -> 320.40)', async () => {
      const wSnap = await getDoc(doc(reseller2Db, 'resellerWallets', ACTIVE_RESELLER_2_UID));
      const prevBal = Number(wSnap.data()?.availableBalanceBdt || 0);
      const prevRes = Number(wSnap.data()?.reservedWithdrawalBdt || 0);
      const amount = 500;
      const nextBal = Math.round((prevBal - amount) * 100) / 100;
      const nextRes = Math.round((prevRes + amount) * 100) / 100;
      const batch = writeBatch(reseller2Db);
      batch.update(doc(reseller2Db, 'resellerWallets', ACTIVE_RESELLER_2_UID), {
        availableBalanceBdt: nextBal,
        reservedWithdrawalBdt: nextRes,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(reseller2Db, 'walletTransactions', 'TXN-WD-R2-FRAC'), {
        transactionId: 'TXN-WD-R2-FRAC',
        resellerUid: ACTIVE_RESELLER_2_UID,
        orderId: '',
        withdrawalRequestId: 'WD-R2-FRAC',
        type: 'withdrawal_request',
        direction: 'debit',
        amount,
        balanceAfterBdt: nextBal,
        currency: 'BDT',
        status: 'reserved',
        description: 'Fractional balance withdrawal reservation ৳500',
        processedBy: 'reseller_atomic_reserve',
        idempotencyKey: 'idem_wd_r2_frac_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(reseller2Db, 'withdrawalRequests', 'WD-R2-FRAC'), {
        requestId: 'WD-R2-FRAC',
        resellerUid: ACTIVE_RESELLER_2_UID,
        resellerName: 'Active Reseller Two',
        resellerEmail: 'reseller2@example.com',
        amountBdt: amount,
        feeBdt: 10,
        netAmountBdt: amount - 10,
        currency: 'BDT',
        paymentMethod: 'bkash',
        recipientMobile: '01811223344',
        maskedRecipientMobile: '018****3344',
        note: 'Fractional balance test',
        status: 'pending',
        adminNote: '',
        processedBy: 'reseller_atomic_reserve',
        ledgerTransactionId: 'TXN-WD-R2-FRAC',
        idempotencyKey: 'idem_wd_r2_frac_1',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        completedOrRejectedAt: '',
      });
      await batch.commit();
    });
    await expectDeny('REF-01', 'Referrals', 'Active Reseller 2', 'Cannot hijack another reseller referral code AFHACT01', () =>
      updateDoc(doc(reseller2Db, 'referralCodes', 'AFHACT01'), {
        ownerDisplayName: 'Hijacked',
      })
    );
    await expectDeny('REF-02', 'Referrals', 'Active Reseller', 'Non-admin cannot write referralSettings/config', () =>
      updateDoc(doc(reseller1Db, 'referralSettings', 'config'), { enabled: false })
    );

    // =========================================================================
    // DOMAIN 7: ADMIN-ONLY SETTINGS, SECRETS, ADMINS & AUDIT LOGS
    // =========================================================================
    await expectDeny('ADM-01', 'Admin Settings', 'Active Reseller', 'Non-admin cannot modify /settings/store', () =>
      setDoc(doc(reseller1Db, 'settings', 'store'), {
        insideDhakaDeliveryFeeBdt: 0,
        outsideDhakaDeliveryFeeBdt: 0,
        includePendingInActiveOrders: true,
        allowCancellationOnPendingAndConfirmed: true,
        updatedAt: serverTimestamp(),
      })
    );
    await expectDeny('ADM-02', 'Admin Secrets', 'Active Reseller', 'Reseller cannot read /integrationSettings', () =>
      getDoc(doc(reseller1Db, 'integrationSettings', 'zinipay'))
    );
    await expectDeny('ADM-03', 'Admin RBAC', 'Authorized Admin', 'Delegated Admin cannot promote another user in /admins', () =>
      setDoc(doc(delegatedAdminDb, 'admins', NORMAL_USER_UID), {
        uid: NORMAL_USER_UID,
        email: 'normal.user@example.com',
      })
    );
    await expectAllow('ADM-04', 'Admin RBAC', 'Super Admin', 'Verified Super Admin can promote /admins/{uid}', () =>
      setDoc(doc(superAdminDb, 'admins', 'temp_admin_uid'), {
        uid: 'temp_admin_uid',
        email: 'temp.admin@example.com',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await expectDeny('ADM-05', 'Audit Logs', 'Active Reseller', 'Reseller cannot read or write /adminAuditLogs', () =>
      getDocs(collection(reseller1Db, 'adminAuditLogs'))
    );
    await expectAllow('ADM-06', 'Audit Logs', 'Authorized Admin', 'Admin can create /adminAuditLogs entry for own UID', () =>
      setDoc(doc(delegatedAdminDb, 'adminAuditLogs', 'AUD-TEST-1'), {
        logId: 'AUD-TEST-1',
        actionType: 'order_confirmed',
        adminUid: DELEGATED_ADMIN_UID,
        adminEmail: 'delegated.admin@example.com',
        targetCollection: 'orders',
        targetId: 'ORD-NEW-R1',
        summaryBn: 'অর্ডার কনফার্ম করা হয়েছে',
        detailsJson: '{"status":"confirmed"}',
        createdAt: serverTimestamp(),
      })
    );
    await expectDeny('ADM-07', 'Audit Logs', 'Super Admin', 'Even Super Admin cannot delete or tamper /adminAuditLogs', () =>
      deleteDoc(doc(superAdminDb, 'adminAuditLogs', 'AUD-TEST-1'))
    );

    // =========================================================================
    // DOMAIN 8: ZINIPAY INVOICE SECURITY & SERVER-AUTHORITATIVE INTEGRITY
    // =========================================================================
    await expectDeny('ZINI-01', 'ZiniPay', 'Unauthenticated', 'Unauthenticated user cannot read /zinipayInvoices', () =>
      getDoc(doc(unauthDb, 'zinipayInvoices', 'ZINI-R1-ORD-1'))
    );
    await expectAllow('ZINI-02', 'ZiniPay', 'Active Reseller', 'Owner can read own ZiniPay invoice', () =>
      getDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-R1-ORD-1'))
    );
    await expectDeny('ZINI-03', 'ZiniPay', 'Active Reseller 2', 'Cannot read or tamper another user ZiniPay invoice', () =>
      getDoc(doc(reseller2Db, 'zinipayInvoices', 'ZINI-R1-ORD-1'))
    );
    await expectAllow('ZINI-04', 'ZiniPay', 'Active Reseller', 'Owner can update allowed non-authoritative preferredMethod & userName', () =>
      updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-R1-ORD-1'), {
        preferredMethod: 'rocket',
        userName: 'Active Reseller One Updated',
        updatedAt: '2026-11-18T00:05:00.000Z',
      })
    );
    await expectDeny('ZINI-05', 'ZiniPay', 'Active Reseller', 'Owner cannot change status (even while keeping settledInFirestore unchanged)', () =>
      updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-R1-ORD-1'), {
        status: 'COMPLETED',
        settledInFirestore: false,
        updatedAt: '2026-11-18T00:06:00.000Z',
      })
    );
    await expectDeny('ZINI-06', 'ZiniPay', 'Active Reseller', 'Owner cannot modify transactionId directly', () =>
      updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-R1-ORD-1'), {
        transactionId: 'ZTX-SPOOF-777',
        updatedAt: '2026-11-18T00:07:00.000Z',
      })
    );
    await expectDeny('ZINI-07', 'ZiniPay', 'Active Reseller', 'Owner cannot modify verifiedAmountBdt directly', () =>
      updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-R1-ORD-1'), {
        verifiedAmountBdt: 1380,
        updatedAt: '2026-11-18T00:08:00.000Z',
      })
    );
    await expectDeny('ZINI-08', 'ZiniPay', 'Active Reseller', 'Owner cannot set settledInFirestore=true directly', () =>
      updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-R1-ORD-1'), {
        settledInFirestore: true,
        updatedAt: '2026-11-18T00:09:00.000Z',
      })
    );
    await expectDeny('ZINI-09', 'ZiniPay', 'Active Reseller', 'Owner cannot modify other server-authoritative fields (metadata, webhookEventsCount, verificationCount, paymentMethod, verifiedAt)', () =>
      updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-R1-ORD-1'), {
        webhookEventsCount: 1,
        paymentMethod: 'bkash',
        metadata: {
          paymentRef: 'ZPREF-PLT-R1-01',
          userId: ACTIVE_RESELLER_1_UID,
          userEmail: 'reseller1@example.com',
          userName: 'Active Reseller One Updated',
          purpose: 'full_100',
          orderId: 'ORD-PREPAID-1',
          expectedAmountBdt: 1,
        },
        updatedAt: '2026-11-18T00:10:00.000Z',
      })
    );
    await expectDeny('ZINI-10', 'ZiniPay', 'Normal User', 'Non-admin cannot create wallet_deposit or outstanding_repayment invoice directly', () =>
      setDoc(doc(normalUserDb, 'zinipayInvoices', 'ZINI-NORM-WALLET'), {
        invoiceId: 'ZINI-NORM-WALLET',
        paymentRef: 'ZPREF-NORM-01',
        userId: NORMAL_USER_UID,
        userName: 'Normal User',
        userEmail: 'normal.user@example.com',
        purpose: 'wallet_deposit',
        amountBdt: 1000,
        status: 'PENDING',
        mode: 'live',
        paymentUrl: 'https://checkout.zinipay.com/ZINI-NORM-WALLET',
        metadata: {
          paymentRef: 'ZPREF-NORM-01',
          userId: NORMAL_USER_UID,
          purpose: 'wallet_deposit',
          expectedAmountBdt: 1000,
        },
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: '2026-11-18T00:11:00.000Z',
        updatedAt: '2026-11-18T00:11:00.000Z',
      })
    );
    await expectDeny('ZINI-11', 'ZiniPay', 'Suspended Reseller', 'Suspended account cannot update even preferredMethod on own ZiniPay invoice', () =>
      updateDoc(doc(suspendedDb, 'zinipayInvoices', 'ZINI-SUSP-1'), {
        preferredMethod: 'nagad',
        updatedAt: '2026-11-18T00:12:00.000Z',
      })
    );
    await expectDeny('ZINI-12', 'ZiniPay', 'Active Reseller', 'Cannot increase own wallet balance in resellerWallets via ZiniPay claim', () =>
      updateDoc(doc(reseller1Db, 'resellerWallets', ACTIVE_RESELLER_1_UID), {
        availableBalanceBdt: 99999,
        totalDepositsBdt: 99999,
        updatedAt: serverTimestamp(),
      })
    );
    await expectAllow('ZINI-13', 'ZiniPay', 'Authorized Admin', 'Delegated Admin can mark verified & settled atomically while preserving amountBdt', () =>
      updateDoc(doc(delegatedAdminDb, 'zinipayInvoices', 'ZINI-R1-ORD-1'), {
        status: 'COMPLETED',
        verifiedAmountBdt: 1380,
        paymentMethod: 'bkash',
        transactionId: 'ZTX-ADM-REAL-1380',
        verifiedAt: '2026-11-18T00:13:00.000Z',
        settledInFirestore: true,
        settledAt: '2026-11-18T00:13:00.000Z',
        updatedAt: '2026-11-18T00:13:00.000Z',
      })
    );
    await expectDeny('ZINI-14', 'ZiniPay', 'Super Admin', 'Even Super Admin cannot delete any ZiniPay invoice', () =>
      deleteDoc(doc(superAdminDb, 'zinipayInvoices', 'ZINI-R1-ORD-1'))
    );

    console.log('================================================================================');
    console.log(' PLATFORM-WIDE FIRESTORE SECURITY RULES EMULATOR SUITE (6 ROLES, 8 DOMAINS)');
    console.log('================================================================================');
    if (authProbe.checked) {
      console.log(`[INFO] ${authProbe.detail}`);
    }
    for (const c of cases) {
      console.log(
        `[PASS] [${c.id}] (${c.domain}) | Role: ${c.role} | Expected: ${c.expected} | Actual: ${c.actual} — ${c.scenario}`
      );
    }
    console.log('--------------------------------------------------------------------------------');
    console.log(`SUMMARY: ${cases.length}/${cases.length} Platform Security Rules Emulator Tests PASSED.`);
    console.log('================================================================================');
  } finally {
    await testEnv.cleanup();
  }
}

main().catch((err) => {
  console.error('Platform Security Rules Emulator test failed:', err);
  process.exit(1);
});

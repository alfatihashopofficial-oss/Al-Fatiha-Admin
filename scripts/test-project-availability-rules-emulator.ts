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
  writeBatch,
  serverTimestamp,
  Timestamp,
  setLogLevel,
} from 'firebase/firestore';
import {
  PLATFORM_MANAGED_PROJECTS,
  PlatformManagedProjectId,
  buildDefaultPlatformProjectAvailabilityState,
} from '../src/shared/platformProjects';
import {
  createAuthoritativeDropshippingOrder,
  signOrderSourceToken,
  type DropshippingOrderPersistenceAdapter,
} from '../src/server/dropshippingOrderBackend';

const PROJECT_ID = 'demo-alfatiha-project-availability-rules';
const SUPER_ADMIN_EMAIL = 'smhasibur01324@gmail.com';
const SUPER_ADMIN_UID = 'super_admin_uid';
const DELEGATED_ADMIN_UID = 'delegated_admin_uid';
const RESELLER_1_UID = 'reseller_one_uid';
const RESELLER_2_UID = 'reseller_two_uid';

interface TestRecord {
  id: string;
  group: string;
  description: string;
  expected: 'ALLOW' | 'DENY';
}

function buildAvailabilityDoc(
  overrides: Partial<Record<PlatformManagedProjectId, boolean>> = {},
  extraProjects?: Record<string, { enabled: boolean }>
) {
  const base = buildDefaultPlatformProjectAvailabilityState();
  const projects: Record<string, Record<string, unknown>> = {};
  for (const p of PLATFORM_MANAGED_PROJECTS) {
    projects[p.id] = {
      ...base.projects[p.id],
      enabled: overrides[p.id] ?? true,
    };
  }
  if (extraProjects) {
    for (const [k, v] of Object.entries(extraProjects)) {
      projects[k] = v;
    }
  }
  return {
    settingId: 'platform_project_availability',
    deliveryChargeBdt: 0,
    projects,
    updatedByUid: SUPER_ADMIN_UID,
    updatedByEmail: SUPER_ADMIN_EMAIL,
    updatedAt: new Date().toISOString(),
  };
}

function buildAllProjectsOffOverrides(): Partial<Record<PlatformManagedProjectId, boolean>> {
  const out: Partial<Record<PlatformManagedProjectId, boolean>> = {};
  for (const p of PLATFORM_MANAGED_PROJECTS) {
    out[p.id] = false;
  }
  return out;
}

function buildOrderPayload(params: {
  orderId: string;
  ownerUid: string;
  ownerEmail: string;
  sourceProject?: string;
}) {
  const ts = serverTimestamp();
  return {
    orderId: params.orderId,
    ownerUid: params.ownerUid,
    ownerEmail: params.ownerEmail,
    productId: 'prod-1',
    productSkuSnapshot: 'SKU-1',
    productNameSnapshot: 'Hardening Test Product',
    productCategorySnapshot: 'fashion',
    selectedColor: 'Black',
    selectedSize: 'L',
    customerFullName: 'Karim Customer',
    customerMobile: '01712345678',
    deliveryAddress: 'House 5, Road 2, Mirpur, Dhaka',
    district: 'Dhaka',
    area: 'Mirpur',
    deliveryZone: 'inside_dhaka',
    quantity: 1,
    basePricePerUnitBdt: 1000,
    sellingPricePerUnitBdt: 1300,
    quantitySubtotalBdt: 1300,
    productBaseCostBdt: 1000,
    potentialGrossMarginBdt: 300,
    deliveryChargeBdt: 80,
    customerPayableTotalBdt: 1380,
    paymentMethod: 'cash_on_delivery',
    paymentStatus: 'unpaid_cod',
    status: 'pending',
    orderNotes: '',
    cancelReason: '',
    cancelRequestStatus: 'none',
    returnReason: '',
    returnRequestStatus: 'none',
    ...(params.sourceProject ? { sourceProject: params.sourceProject } : {}),
    createdAt: ts,
    updatedAt: ts,
  };
}

function buildFranchisingOrderPayload(orderId: string, ownerUid: string, ownerEmail: string) {
  const ts = serverTimestamp();
  return {
    orderId,
    itemId: 'fr-item-1',
    itemName: 'Digital Product Item',
    categoryId: 'fr-cat-1',
    categoryName: 'Digital Products',
    imageUrl: '',
    ownerUid,
    ownerName: 'Reseller One',
    ownerEmail,
    customerName: 'Buyer One',
    customerPhone: '01711223344',
    targetUrlOrAccount: 'buyer@example.com',
    customerNotes: 'Fast delivery please',
    paymentReference: 'TRX-DIG-01',
    quantity: 1,
    regularPriceBdt: 2000,
    resellerUnitPriceBdt: 1500,
    totalAmountBdt: 1500,
    status: 'pending',
    adminNote: '',
    statusHistory: [
      {
        status: 'pending',
        note: 'Order created',
        actorRole: 'reseller',
        timestamp: new Date().toISOString(),
      },
    ],
    idempotencyKey: `IDEM-${orderId}`,
    createdAt: ts,
    updatedAt: ts,
  };
}

function buildMicroJobPayload(jobId: string, ownerUid: string, ownerEmail: string, idemKey: string) {
  const nowIso = new Date().toISOString();
  return {
    jobId,
    numericJobId: 1001,
    resellerUid: ownerUid,
    resellerName: 'Reseller One',
    resellerEmail: ownerEmail,
    title: 'Subscribe Official YouTube Channel',
    category: 'youtube_subscribe',
    description: 'Open the link, watch 1 minute, subscribe, and upload screenshot proof.',
    instructions: 'Upload screenshot showing subscribed state.',
    proofRequirements: 'Screenshot + channel handle',
    jobLink: 'https://example.com/channel',
    imageUrl: 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?auto=format&fit=crop&w=800&q=80',
    grossBudgetPoisha: 10000,
    grossBudgetBdt: 100,
    companyChargeRatePercent: 2,
    companyChargePoisha: 200,
    companyChargeBdt: 2,
    netBudgetPoisha: 9800,
    netBudgetBdt: 98,
    jobLimit: 10,
    rewardPerTaskPoisha: 980,
    rewardPerTaskBdt: 9.8,
    claimedTasksCount: 0,
    completedTasksCount: 0,
    remainingTasksCount: 10,
    remainingBudgetPoisha: 9800,
    remainingBudgetBdt: 98,
    status: 'pending',
    isPublished: false,
    termsAccepted: true,
    walletReservationStatus: 'manual_admin_verification_required',
    walletReservationTxnId: '',
    paymentStatus: 'awaiting_admin_verification',
    paymentInvoiceId: '',
    paymentRef: '',
    paidAt: '',
    paidOutPoisha: 0,
    rejectionReason: '',
    adminNote: '',
    idempotencyKey: idemKey,
    submittedAt: nowIso,
    approvedAt: '',
    publishedAt: '',
    rejectedAt: '',
    pausedAt: '',
    createdAt: nowIso,
    updatedAt: nowIso,
    auditHistory: [
      {
        action: 'submitted',
        actorUid: ownerUid,
        actorRole: 'reseller',
        note: 'Job submitted',
        timestamp: nowIso,
      },
    ],
  };
}

function buildStgOrderPayload(
  orderId: string,
  ownerUid: string,
  ownerEmail: string,
  projectId: 'stg_regular' | 'stg_monthly_bazar' | 'stg_wholesale'
) {
  const nowIso = new Date().toISOString();
  const minAmount =
    projectId === 'stg_wholesale' ? 10000 : projectId === 'stg_monthly_bazar' ? 1500 : 500;
  return {
    orderId,
    projectId,
    projectNameBn:
      projectId === 'stg_wholesale'
        ? 'STG হোলসেল'
        : projectId === 'stg_monthly_bazar'
          ? 'STG মাসের বাজার'
          : 'STG রেগুলার',
    orderTypeLabelBn: 'STG অর্ডার',
    customerUid: ownerUid,
    customerName: 'STG Customer',
    customerPhone: '01712345678',
    customerEmail: ownerEmail,
    deliveryAddress: 'House 10, Mirpur, Dhaka',
    district: 'Dhaka',
    items: [
      {
        productId: 'stg-prod-1',
        name: 'Miniket Rice 5kg',
        quantity: 1,
        unitPriceBdt: minAmount,
        subtotalBdt: minAmount,
      },
    ],
    totalQuantity: 1,
    totalMainPriceBdt: minAmount,
    deliveryChargeBdt: 60,
    finalPayableAmountBdt: minAmount + 60,
    remainingCollectionBdt: 0,
    paymentOption: 'full_payment',
    paymentMethod: 'zinipay',
    paymentStatus: 'paid',
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

async function runBackendDropshippingAntiBypassTests(): Promise<number> {
  const persistedOrders = new Map<string, Record<string, any>>();
  const catalogProducts: Record<string, Record<string, any>> = {
    'prod-regular': {
      id: 'prod-regular',
      publicationStatus: 'published',
      resellerBasePriceBdt: 1000,
      isBoosting: false,
      featured: false,
    },
    'prod-boosting-only': {
      id: 'prod-boosting-only',
      publicationStatus: 'published',
      resellerBasePriceBdt: 1200,
      isBoosting: true,
      boostingOnly: true,
    },
    'prod-custom-only': {
      id: 'prod-custom-only',
      publicationStatus: 'published',
      resellerBasePriceBdt: 800,
      isCustomizable: true,
    },
  };

  const adapter: DropshippingOrderPersistenceAdapter = {
    async getUserAccountStatus() {
      return 'active';
    },
    async getProductById(pid) {
      return catalogProducts[pid] || null;
    },
    async getExistingOrderById(oid) {
      return persistedOrders.get(oid) || null;
    },
    async persistOrderAtomically({ orderId, orderDoc }) {
      persistedOrders.set(orderId, orderDoc);
    },
  };

  const makeOrderBody = (orderId: string, productId: string, extra: Record<string, any> = {}) => ({
    orderId,
    productId,
    quantity: 1,
    basePricePerUnitBdt: 1200,
    sellingPricePerUnitBdt: 1500,
    deliveryChargeBdt: 80,
    cartItems: [
      {
        productId,
        quantity: 1,
        basePricePerUnitBdt: 1200,
        sellingPricePerUnitBdt: 1500,
        selectedColor: 'Black',
      },
    ],
    ...extra,
  });

  const availCustomOff = buildDefaultPlatformProjectAvailabilityState();
  availCustomOff.projects.all_products.enabled = true;
  availCustomOff.projects.customizable_products.enabled = false;
  availCustomOff.projects.boosting_products.enabled = false;

  let passed = 0;

  // B1: Omitting sourceProject is strictly rejected
  const r1 = await createAuthoritativeDropshippingOrder({
    caller: { uid: RESELLER_1_UID, email: 'reseller1@example.com' },
    body: { order: makeOrderBody('ORD-B1', 'prod-regular') },
    availabilityState: availCustomOff,
    adapter,
  });
  assert.equal(r1.statusCode, 400);
  assert.equal(r1.payload.errorCode, 'MISSING_OR_INVALID_SOURCE_PROJECT');
  passed++;

  // B2: Missing sourceToken is rejected even with valid sourceProject
  const r2 = await createAuthoritativeDropshippingOrder({
    caller: { uid: RESELLER_1_UID, email: 'reseller1@example.com' },
    body: { sourceProject: 'all_products', order: makeOrderBody('ORD-B2', 'prod-regular') },
    availabilityState: availCustomOff,
    adapter,
  });
  assert.equal(r2.statusCode, 403);
  assert.equal(r2.payload.errorCode, 'MISSING_OR_INVALID_SOURCE_TOKEN');
  passed++;

  // B3: Tampered sourceToken signature is rejected
  const validAllToken = signOrderSourceToken({
    uid: RESELLER_1_UID,
    sourceProject: 'all_products',
    productIds: ['prod-regular'],
  }).token;
  const r3 = await createAuthoritativeDropshippingOrder({
    caller: { uid: RESELLER_1_UID, email: 'reseller1@example.com' },
    body: {
      sourceProject: 'all_products',
      sourceToken: `${validAllToken}tampered`,
      order: makeOrderBody('ORD-B3', 'prod-regular'),
    },
    availabilityState: availCustomOff,
    adapter,
  });
  assert.equal(r3.statusCode, 403);
  assert.equal(r3.payload.errorCode, 'TAMPERED_SOURCE_TOKEN');
  passed++;

  // B4: Spoofing sourceProject='all_products' with a valid all_products token on a custom design order
  // while customizable_products is OFF is INDEPENDENTLY caught and rejected!
  const r4 = await createAuthoritativeDropshippingOrder({
    caller: { uid: RESELLER_1_UID, email: 'reseller1@example.com' },
    body: {
      sourceProject: 'all_products',
      sourceToken: validAllToken,
      customText: 'My Custom Brand Logo',
      order: makeOrderBody('ORD-B4', 'prod-regular'),
    },
    availabilityState: availCustomOff,
    adapter,
  });
  assert.equal(r4.statusCode, 403);
  assert.equal(r4.payload.errorCode, 'PROJECT_UNAVAILABLE');
  assert.equal(r4.payload.projectId, 'customizable_products');
  passed++;

  // B5: Spoofing sourceProject='all_products' on a boostingOnly product while boosting_products is OFF
  // is INDEPENDENTLY caught and rejected!
  const boostSpoofToken = signOrderSourceToken({
    uid: RESELLER_1_UID,
    sourceProject: 'all_products',
    productIds: ['prod-boosting-only'],
  }).token;
  const r5 = await createAuthoritativeDropshippingOrder({
    caller: { uid: RESELLER_1_UID, email: 'reseller1@example.com' },
    body: {
      sourceProject: 'all_products',
      sourceToken: boostSpoofToken,
      order: makeOrderBody('ORD-B5', 'prod-boosting-only'),
    },
    availabilityState: availCustomOff,
    adapter,
  });
  assert.equal(r5.statusCode, 403);
  assert.equal(r5.payload.errorCode, 'PROJECT_UNAVAILABLE');
  assert.equal(r5.payload.projectId, 'boosting_products');
  passed++;

  // B6: Spoofing sourceProject='all_products' on a customizable product doc while customizable_products is OFF
  // is INDEPENDENTLY caught and rejected!
  const customProdToken = signOrderSourceToken({
    uid: RESELLER_1_UID,
    sourceProject: 'all_products',
    productIds: ['prod-custom-only'],
  }).token;
  const r6 = await createAuthoritativeDropshippingOrder({
    caller: { uid: RESELLER_1_UID, email: 'reseller1@example.com' },
    body: {
      sourceProject: 'all_products',
      sourceToken: customProdToken,
      order: makeOrderBody('ORD-B6', 'prod-custom-only'),
    },
    availabilityState: availCustomOff,
    adapter,
  });
  assert.equal(r6.statusCode, 403);
  assert.equal(r6.payload.errorCode, 'PROJECT_UNAVAILABLE');
  assert.equal(r6.payload.projectId, 'customizable_products');
  passed++;

  // B7: Legitimate all_products order SUCCEEDS when all_products is ON (even while customizable/boosting are OFF)
  const r7 = await createAuthoritativeDropshippingOrder({
    caller: { uid: RESELLER_1_UID, email: 'reseller1@example.com' },
    body: {
      sourceProject: 'all_products',
      sourceToken: validAllToken,
      order: makeOrderBody('ORD-B7', 'prod-regular'),
    },
    availabilityState: availCustomOff,
    adapter,
  });
  assert.equal(r7.statusCode, 201);
  assert.equal(r7.payload.order.orderSourceVerifiedBy, 'server');
  assert.equal(r7.payload.order.sourceProject, 'all_products');
  passed++;

  // B8: Legitimate customizable_products order SUCCEEDS when customizable_products is ON
  const availAllOn = buildDefaultPlatformProjectAvailabilityState();
  const validCustomToken = signOrderSourceToken({
    uid: RESELLER_1_UID,
    sourceProject: 'customizable_products',
    productIds: ['prod-custom-only'],
  }).token;
  const r8 = await createAuthoritativeDropshippingOrder({
    caller: { uid: RESELLER_1_UID, email: 'reseller1@example.com' },
    body: {
      sourceProject: 'customizable_products',
      sourceToken: validCustomToken,
      isCustomOrder: true,
      customText: 'Al Fatiha Custom',
      order: makeOrderBody('ORD-B8', 'prod-custom-only'),
    },
    availabilityState: availAllOn,
    adapter,
  });
  assert.equal(r8.statusCode, 201);
  assert.equal(r8.payload.order.sourceProject, 'customizable_products');
  assert.equal(r8.payload.order.isCustomOrder, true);
  passed++;

  return passed;
}

async function run() {
  setLogLevel('error');

  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules,
    },
  });

  const results: TestRecord[] = [];

  async function expectAllow(id: string, group: string, description: string, op: () => Promise<unknown>) {
    try {
      await assertSucceeds(op());
      results.push({ id, group, description, expected: 'ALLOW' });
    } catch (err) {
      console.error(`[FAIL] ${id} (${group}) expected ALLOW: ${description}`);
      throw err;
    }
  }

  async function expectDeny(id: string, group: string, description: string, op: () => Promise<unknown>) {
    try {
      await assertFails(op());
      results.push({ id, group, description, expected: 'DENY' });
    } catch (err) {
      console.error(`[FAIL] ${id} (${group}) expected DENY: ${description}`);
      throw err;
    }
  }

  async function setAvailability(
    overrides: Partial<Record<PlatformManagedProjectId, boolean>> = {}
  ) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), 'stgSettings', 'platform_project_availability'),
        buildAvailabilityDoc(overrides)
      );
    });
  }

  try {
    await testEnv.clearFirestore();

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = Timestamp.now();
      const nowIso = now.toDate().toISOString();

      await setDoc(doc(db, 'users', SUPER_ADMIN_UID), {
        uid: SUPER_ADMIN_UID,
        name: 'Super Admin',
        mobileNumber: '01700000001',
        phone: '01700000001',
        email: SUPER_ADMIN_EMAIL,
        photoURL: '',
        role: 'admin',
        accountType: 'reseller',
        registrationMethod: 'email_password',
        emailVerified: true,
        accountStatus: 'active',
        address: 'Dhaka',
        district: 'Dhaka',
        area: 'Mirpur',
        pageName: 'Admin',
        preferredLanguage: 'bn',
        createdAt: now,
        updatedAt: now,
      });

      await setDoc(doc(db, 'users', DELEGATED_ADMIN_UID), {
        uid: DELEGATED_ADMIN_UID,
        name: 'Delegated Admin',
        mobileNumber: '01700000002',
        phone: '01700000002',
        email: 'admin2@example.com',
        photoURL: '',
        role: 'admin',
        accountType: 'reseller',
        registrationMethod: 'email_password',
        emailVerified: true,
        accountStatus: 'active',
        address: 'Dhaka',
        district: 'Dhaka',
        area: 'Mirpur',
        pageName: 'Admin2',
        preferredLanguage: 'bn',
        createdAt: now,
        updatedAt: now,
      });

      await setDoc(doc(db, 'admins', DELEGATED_ADMIN_UID), {
        uid: DELEGATED_ADMIN_UID,
        email: 'admin2@example.com',
        createdAt: now,
        updatedAt: now,
      });

      await setDoc(doc(db, 'users', RESELLER_1_UID), {
        uid: RESELLER_1_UID,
        name: 'Reseller One',
        mobileNumber: '01700000003',
        phone: '01700000003',
        email: 'reseller1@example.com',
        photoURL: '',
        role: 'user',
        accountType: 'reseller',
        registrationMethod: 'email_password',
        emailVerified: true,
        accountStatus: 'active',
        address: 'Dhaka',
        district: 'Dhaka',
        area: 'Mirpur',
        pageName: 'Store One',
        preferredLanguage: 'bn',
        createdAt: now,
        updatedAt: now,
      });

      await setDoc(doc(db, 'users', RESELLER_2_UID), {
        uid: RESELLER_2_UID,
        name: 'Reseller Two',
        mobileNumber: '01700000004',
        phone: '01700000004',
        email: 'reseller2@example.com',
        photoURL: '',
        role: 'user',
        accountType: 'reseller',
        registrationMethod: 'email_password',
        emailVerified: true,
        accountStatus: 'active',
        address: 'Dhaka',
        district: 'Dhaka',
        area: 'Uttara',
        pageName: 'Store Two',
        preferredLanguage: 'bn',
        createdAt: now,
        updatedAt: now,
      });

      // Seed settings & all 8 public catalog collections + historical records
      await setDoc(doc(db, 'stgSettings', 'platform_project_availability'), buildAvailabilityDoc());
      await setDoc(doc(db, 'stgSettings', 'global'), {
        settingId: 'global',
        deliveryChargeBdt: 60,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'products', 'prod-1'), {
        id: 'prod-1',
        sku: 'SKU-1',
        name: 'Hardening Test Product',
        bengaliDescription: 'টেস্ট প্রোডাক্ট',
        englishDescription: 'Test Product',
        mainImage: 'https://example.com/prod-1.jpg',
        additionalImages: [],
        category: 'fashion',
        subcategory: 'panjabi',
        resellerBasePriceBdt: 1000,
        suggestedCustomerPriceBdt: 1400,
        availableSizes: ['L'],
        availableColors: ['Black'],
        stockStatus: 'in_stock',
        stockQuantity: 10,
        publicationStatus: 'published',
        isSampleDemo: false,
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'salesGuideCategories', 'sg-cat-1'), {
        id: 'sg-cat-1',
        categoryId: 'sg-cat-1',
        nameBn: 'সেলস বেসিক',
        orderIndex: 1,
        enabled: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'salesGuideLessons', 'sg-lesson-1'), {
        lessonId: 'sg-lesson-1',
        categoryId: 'sg-cat-1',
        titleBn: 'প্রথম অর্ডার পাওয়ার উপায়',
        publicationStatus: 'published',
        enabled: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'users', RESELLER_1_UID, 'salesGuideProgress', 'progress'), {
        uid: RESELLER_1_UID,
        completedLessonIds: ['sg-lesson-1'],
        savedLessonIds: [],
        lastLessonId: 'sg-lesson-1',
        lastCategoryId: 'sg-cat-1',
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'learningVideoCategories', 'lv-cat-1'), {
        categoryId: 'lv-cat-1',
        name: 'Basic Training',
        displayOrder: 1,
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'learningVideos', 'lv-vid-1'), {
        videoId: 'lv-vid-1',
        categoryId: 'lv-cat-1',
        categoryName: 'Basic Training',
        title: 'Reselling Guide',
        videoUrl: 'https://example.com/v1',
        embedUrl: 'https://example.com/e1',
        displayOrder: 1,
        publicationStatus: 'published',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'aiAgentPlans', 'starter-plan'), {
        planId: 'starter-plan',
        name: 'Starter AI Agent',
        priceBdt: 500,
        credits: 500,
        enabled: true,
        updatedAt: now,
      });
      await setDoc(doc(db, 'aiAgentPaymentConfig', 'default'), {
        docId: 'default',
        bkashNumber: '01700000099',
        updatedAt: now,
      });
      await setDoc(doc(db, 'aiAgentPaymentRequests', 'AIPAY-HIST-1'), {
        paymentId: 'AIPAY-HIST-1',
        userId: RESELLER_1_UID,
        userEmail: 'reseller1@example.com',
        userName: 'Reseller One',
        planId: 'starter-plan',
        planName: 'Starter AI Agent',
        amountBdt: 500,
        paymentMethod: 'bkash',
        senderNumber: '01712345678',
        transactionId: 'TRXHIST1',
        normalizedTransactionId: 'TRXHIST1',
        status: 'approved',
        rejectionReason: '',
        verifiedByUid: SUPER_ADMIN_UID,
        verifiedByEmail: SUPER_ADMIN_EMAIL,
        verifiedAt: nowIso,
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'franchisingCategories', 'fr-cat-1'), {
        categoryId: 'fr-cat-1',
        nameBn: 'ডিজিটাল প্রোডাক্ট',
        nameEn: 'Digital Product',
        slug: 'digital-product',
        description: 'Active',
        orderIndex: 1,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'franchisingItems', 'fr-item-1'), {
        itemId: 'fr-item-1',
        categoryId: 'fr-cat-1',
        categoryName: 'Digital Product',
        name: 'Digital Product Item',
        shortDescription: 'Active',
        description: 'Active',
        imageUrl: '',
        regularPriceBdt: 2000,
        resellerPriceBdt: 1500,
        availabilityStatus: 'available',
        enabled: true,
        publicationStatus: 'published',
        createdByUid: SUPER_ADMIN_UID,
        createdByEmail: SUPER_ADMIN_EMAIL,
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'websitePackages', 'web-pkg-1'), {
        packageId: 'web-pkg-1',
        title: 'Starter Shop',
        priceBdt: 8000,
        isEnabled: true,
        publicationStatus: 'published',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'driveOperators', 'gp'), {
        operatorId: 'gp',
        name: 'Grameenphone',
        shortCode: 'GP',
        isActive: true,
        sortOrder: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'driveOffers', 'drv-offer-1'), {
        offerId: 'drv-offer-1',
        operatorId: 'gp',
        category: 'internet',
        offerName: '40 GB Internet',
        sellingPriceBdt: 520,
        simType: 'prepaid',
        isActive: true,
        sortOrder: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'microJobsPublic', 'MJ-APPROVED-1'), {
        jobId: 'MJ-APPROVED-1',
        numericJobId: 1001,
        title: 'Subscribe Official YouTube Channel',
        category: 'youtube_subscribe',
        rewardPerTaskBdt: 9.8,
        remainingTasksCount: 10,
        status: 'approved',
        isPublished: true,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'resellerWallets', RESELLER_1_UID), {
        resellerUid: RESELLER_1_UID,
        availableBalanceBdt: 2000,
        totalCreditedEarningsBdt: 2000,
        reservedWithdrawalBdt: 0,
        totalWithdrawnBdt: 0,
        totalAdjustedBdt: 0,
        currency: 'BDT',
        updatedAt: now,
      });
      await setDoc(doc(db, 'orders', 'ORD-HIST-1'), {
        ...buildOrderPayload({
          orderId: 'ORD-HIST-1',
          ownerUid: RESELLER_1_UID,
          ownerEmail: 'reseller1@example.com',
          sourceProject: 'all_products',
        }),
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'users', RESELLER_1_UID, 'favorites', 'prod-hist-1'), {
        productId: 'prod-hist-1',
        itemType: 'product',
        createdAt: now,
      });
      await setDoc(doc(db, 'users', RESELLER_1_UID, 'favorites', 'fr-hist-1'), {
        productId: 'fr-hist-1',
        itemType: 'freelancing',
        createdAt: now,
      });
      await setDoc(doc(db, 'referralCodes', 'AFHHIST1'), {
        code: 'AFHHIST1',
        ownerUid: RESELLER_1_UID,
        ownerDisplayName: 'Reseller One',
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await setDoc(doc(db, 'microJobs', 'MJ-APPROVED-1'), {
        ...buildMicroJobPayload('MJ-APPROVED-1', RESELLER_1_UID, 'reseller1@example.com', 'IDEM-MJ-APPROVED-1'),
        status: 'approved',
        isPublished: true,
        approvedAt: nowIso,
        publishedAt: nowIso,
      });
    });

    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const superAdminDb = testEnv
      .authenticatedContext(SUPER_ADMIN_UID, { email: SUPER_ADMIN_EMAIL, email_verified: true })
      .firestore();
    const delegatedAdminDb = testEnv
      .authenticatedContext(DELEGATED_ADMIN_UID, { email: 'admin2@example.com', email_verified: true })
      .firestore();
    const reseller1Db = testEnv
      .authenticatedContext(RESELLER_1_UID, { email: 'reseller1@example.com', email_verified: true })
      .firestore();
    const reseller2Db = testEnv
      .authenticatedContext(RESELLER_2_UID, { email: 'reseller2@example.com', email_verified: true })
      .firestore();

    // =========================================================================
    // 1. ADMIN CONTROLS, PERMISSION HARDENING & STG EXCLUSION
    // =========================================================================
    await expectAllow('CFG-01', 'Admin Config', 'Super Admin updates 16-project availability', () =>
      setDoc(
        doc(superAdminDb, 'stgSettings', 'platform_project_availability'),
        buildAvailabilityDoc({ sales_guide: false })
      )
    );
    await expectAllow('CFG-02', 'Admin Config', 'Delegated Admin updates 16-project availability', () =>
      setDoc(
        doc(delegatedAdminDb, 'stgSettings', 'platform_project_availability'),
        buildAvailabilityDoc({ sales_guide: true })
      )
    );
    await expectDeny('CFG-03', 'Admin Config', 'Even Super Admin cannot inject stg_regular into platform_project_availability', () =>
      setDoc(
        doc(superAdminDb, 'stgSettings', 'platform_project_availability'),
        buildAvailabilityDoc({}, { stg_regular: { enabled: false } })
      )
    );
    await expectDeny('CFG-04', 'Admin Config', 'Normal user cannot modify platform_project_availability', () =>
      setDoc(
        doc(reseller1Db, 'stgSettings', 'platform_project_availability'),
        buildAvailabilityDoc({ sales_guide: true })
      )
    );
    await expectDeny('CFG-05', 'Admin Config', 'Unauthenticated user cannot modify platform_project_availability', () =>
      setDoc(
        doc(unauthDb, 'stgSettings', 'platform_project_availability'),
        buildAvailabilityDoc({ sales_guide: true })
      )
    );
    await expectDeny('CFG-06', 'Admin Config', 'Normal user cannot escalate to /admins/{uid}', () =>
      setDoc(doc(reseller1Db, 'admins', RESELLER_1_UID), {
        uid: RESELLER_1_UID,
        email: 'reseller1@example.com',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await expectDeny('CFG-07', 'Admin Config', 'Normal user cannot self-elevate role to admin in /users/{uid}', () =>
      updateDoc(doc(reseller1Db, 'users', RESELLER_1_UID), {
        role: 'admin',
        updatedAt: serverTimestamp(),
      })
    );

    // =========================================================================
    // 2. GAP 1: PUBLIC CATALOG READ PROTECTION (GET + LIST) FOR ALL 8 COLLECTIONS
    // =========================================================================
    // 2A. products (shared across 6 catalog projects)
    await setAvailability({
      all_products: false,
      new_products: false,
      boosting_products: false,
      search_products: false,
      top_selling: false,
      customizable_products: false,
    });
    await expectDeny('PUB-PROD-01', 'Public Catalog OFF', 'Reseller cannot get products when all 6 catalog projects OFF', () =>
      getDoc(doc(reseller1Db, 'products', 'prod-1'))
    );
    await expectDeny('PUB-PROD-02', 'Public Catalog OFF', 'Unauth cannot list products when all 6 catalog projects OFF', () =>
      getDocs(query(collection(unauthDb, 'products'), where('publicationStatus', '==', 'published')))
    );
    await expectAllow('PUB-PROD-03', 'Public Catalog OFF', 'Admin can still list products when all 6 catalog projects OFF', () =>
      getDocs(collection(delegatedAdminDb, 'products'))
    );
    // Cross-project preservation: turning only boosting_products OFF keeps all_products readable
    await setAvailability({ boosting_products: false });
    await expectAllow('PUB-PROD-04', 'Catalog Isolation', 'Reseller can list published products while all_products is ON and boosting_products is OFF', () =>
      getDocs(query(collection(reseller1Db, 'products'), where('publicationStatus', '==', 'published')))
    );

    // 2B. salesGuideLessons & salesGuideCategories
    await setAvailability({ sales_guide: false });
    await expectDeny('PUB-SG-01', 'Public Catalog OFF', 'Reseller cannot list salesGuideLessons when sales_guide OFF', () =>
      getDocs(query(collection(reseller1Db, 'salesGuideLessons'), where('publicationStatus', '==', 'published')))
    );
    await expectDeny('PUB-SG-02', 'Public Catalog OFF', 'Unauth cannot list salesGuideCategories when sales_guide OFF', () =>
      getDocs(collection(unauthDb, 'salesGuideCategories'))
    );
    await expectAllow('PUB-SG-03', 'Public Catalog OFF', 'Admin can still list salesGuideLessons when OFF', () =>
      getDocs(collection(delegatedAdminDb, 'salesGuideLessons'))
    );
    await expectAllow('PUB-SG-04', 'Isolation', 'learningVideos list still works while sales_guide is OFF', () =>
      getDocs(query(collection(reseller1Db, 'learningVideos'), where('publicationStatus', '==', 'published')))
    );

    // 2C. learningVideos & learningVideoCategories
    await setAvailability({ learning_videos: false });
    await expectDeny('PUB-LV-01', 'Public Catalog OFF', 'Reseller cannot list learningVideos when learning_videos OFF', () =>
      getDocs(query(collection(reseller1Db, 'learningVideos'), where('publicationStatus', '==', 'published')))
    );
    await expectDeny('PUB-LV-02', 'Public Catalog OFF', 'Unauth cannot list learningVideoCategories when learning_videos OFF', () =>
      getDocs(collection(unauthDb, 'learningVideoCategories'))
    );
    await expectAllow('PUB-LV-03', 'Public Catalog OFF', 'Admin can still list learningVideos when OFF', () =>
      getDocs(collection(delegatedAdminDb, 'learningVideos'))
    );

    // 2D. aiAgentPlans
    await setAvailability({ ai_agents: false });
    await expectDeny('PUB-AI-01', 'Public Catalog OFF', 'Reseller cannot get aiAgentPlans when ai_agents OFF', () =>
      getDoc(doc(reseller1Db, 'aiAgentPlans', 'starter-plan'))
    );
    await expectDeny('PUB-AI-02', 'Public Catalog OFF', 'Unauth cannot list aiAgentPlans when ai_agents OFF', () =>
      getDocs(collection(unauthDb, 'aiAgentPlans'))
    );
    await expectAllow('PUB-AI-03', 'Public Catalog OFF', 'Admin can still list aiAgentPlans when OFF', () =>
      getDocs(collection(delegatedAdminDb, 'aiAgentPlans'))
    );

    // 2E. franchisingItems & franchisingCategories (digital_product)
    await setAvailability({ digital_product: false });
    await expectDeny('PUB-FR-01', 'Public Catalog OFF', 'Reseller cannot get franchisingItems when digital_product OFF', () =>
      getDoc(doc(reseller1Db, 'franchisingItems', 'fr-item-1'))
    );
    await expectDeny('PUB-FR-02', 'Public Catalog OFF', 'Unauth cannot list franchisingItems when digital_product OFF', () =>
      getDocs(
        query(
          collection(unauthDb, 'franchisingItems'),
          where('publicationStatus', '==', 'published'),
          where('enabled', '==', true)
        )
      )
    );
    await expectDeny('PUB-FR-03', 'Public Catalog OFF', 'Reseller cannot list franchisingCategories when digital_product OFF', () =>
      getDocs(query(collection(reseller1Db, 'franchisingCategories'), where('enabled', '==', true)))
    );
    await expectAllow('PUB-FR-04', 'Public Catalog OFF', 'Admin can still list franchisingItems when OFF', () =>
      getDocs(collection(delegatedAdminDb, 'franchisingItems'))
    );

    // 2F. websitePackages (ecommerce_website)
    await setAvailability({ ecommerce_website: false });
    await expectDeny('PUB-WEB-01', 'Public Catalog OFF', 'Reseller cannot get websitePackages when ecommerce_website OFF', () =>
      getDoc(doc(reseller1Db, 'websitePackages', 'web-pkg-1'))
    );
    await expectDeny('PUB-WEB-02', 'Public Catalog OFF', 'Unauth cannot list websitePackages when ecommerce_website OFF', () =>
      getDocs(
        query(
          collection(unauthDb, 'websitePackages'),
          where('publicationStatus', '==', 'published'),
          where('isEnabled', '==', true)
        )
      )
    );
    await expectAllow('PUB-WEB-03', 'Public Catalog OFF', 'Admin can still list websitePackages when OFF', () =>
      getDocs(collection(delegatedAdminDb, 'websitePackages'))
    );

    // 2G. driveOffers & driveOperators (drive_offer)
    await setAvailability({ drive_offer: false });
    await expectDeny('PUB-DRV-01', 'Public Catalog OFF', 'Reseller cannot get driveOffers when drive_offer OFF', () =>
      getDoc(doc(reseller1Db, 'driveOffers', 'drv-offer-1'))
    );
    await expectDeny('PUB-DRV-02', 'Public Catalog OFF', 'Unauth cannot list driveOffers when drive_offer OFF', () =>
      getDocs(query(collection(unauthDb, 'driveOffers'), where('isActive', '==', true)))
    );
    await expectDeny('PUB-DRV-03', 'Public Catalog OFF', 'Reseller cannot list driveOperators when drive_offer OFF', () =>
      getDocs(query(collection(reseller1Db, 'driveOperators'), where('isActive', '==', true)))
    );
    await expectAllow('PUB-DRV-04', 'Public Catalog OFF', 'Admin can still list driveOffers when OFF', () =>
      getDocs(collection(delegatedAdminDb, 'driveOffers'))
    );

    // 2H. microJobsPublic (micro_job)
    await setAvailability({ micro_job: false });
    await expectDeny('PUB-MJ-01', 'Public Catalog OFF', 'Reseller cannot get microJobsPublic when micro_job OFF', () =>
      getDoc(doc(reseller1Db, 'microJobsPublic', 'MJ-APPROVED-1'))
    );
    await expectDeny('PUB-MJ-02', 'Public Catalog OFF', 'Unauth cannot list microJobsPublic when micro_job OFF', () =>
      getDocs(collection(unauthDb, 'microJobsPublic'))
    );
    await expectAllow('PUB-MJ-03', 'Public Catalog OFF', 'Admin can still list microJobsPublic when OFF', () =>
      getDocs(collection(delegatedAdminDb, 'microJobsPublic'))
    );

    // 2I. Verify ALL 8 public catalogs work normally when ON!
    await setAvailability({});
    await expectAllow('PUB-ON-01', 'Public Catalog ON', 'All 8 public catalogs list cleanly when ON', async () => {
      await getDocs(query(collection(reseller1Db, 'products'), where('publicationStatus', '==', 'published')));
      await getDocs(query(collection(reseller1Db, 'salesGuideLessons'), where('publicationStatus', '==', 'published')));
      await getDocs(query(collection(reseller1Db, 'learningVideos'), where('publicationStatus', '==', 'published')));
      await getDocs(collection(reseller1Db, 'aiAgentPlans'));
      await getDocs(
        query(
          collection(reseller1Db, 'franchisingItems'),
          where('publicationStatus', '==', 'published'),
          where('enabled', '==', true)
        )
      );
      await getDocs(
        query(
          collection(reseller1Db, 'websitePackages'),
          where('publicationStatus', '==', 'published'),
          where('isEnabled', '==', true)
        )
      );
      await getDocs(query(collection(reseller1Db, 'driveOffers'), where('isActive', '==', true)));
      await getDocs(collection(reseller1Db, 'microJobsPublic'));
    });

    // =========================================================================
    // 3. GAP 2: DROPSHIPPING DIRECT SDK ORDER BYPASS COMPLETELY BLOCKED
    // =========================================================================
    await setAvailability({ all_products: true, customizable_products: false, boosting_products: false });
    await expectDeny('ORD-BYPASS-01', 'Orders Direct SDK Lock', 'Normal reseller CANNOT create order directly via SDK by omitting sourceProject (even when all_products ON)', () =>
      setDoc(
        doc(reseller1Db, 'orders', 'ORD-DIRECT-OMIT'),
        buildOrderPayload({
          orderId: 'ORD-DIRECT-OMIT',
          ownerUid: RESELLER_1_UID,
          ownerEmail: 'reseller1@example.com',
        })
      )
    );
    await expectDeny('ORD-BYPASS-02', 'Orders Direct SDK Lock', 'Normal reseller CANNOT create order directly via SDK by spoofing sourceProject=all_products', () =>
      setDoc(
        doc(reseller1Db, 'orders', 'ORD-DIRECT-SPOOF'),
        buildOrderPayload({
          orderId: 'ORD-DIRECT-SPOOF',
          ownerUid: RESELLER_1_UID,
          ownerEmail: 'reseller1@example.com',
          sourceProject: 'all_products',
        })
      )
    );
    await expectDeny('ORD-BYPASS-03', 'Orders Direct SDK Lock', 'Normal reseller CANNOT create statusHistory/initial directly via SDK', () =>
      setDoc(doc(reseller1Db, 'orders', 'ORD-HIST-1', 'statusHistory', 'initial'), {
        eventId: 'initial',
        orderId: 'ORD-HIST-1',
        ownerUid: RESELLER_1_UID,
        status: 'pending',
        note: 'Spoofed initial event',
        actorRole: 'customer_reseller',
        createdAt: serverTimestamp(),
      })
    );
    await expectAllow('ORD-BYPASS-04', 'Orders Admin & History', 'Admin can still create order directly via SDK', () =>
      setDoc(
        doc(delegatedAdminDb, 'orders', 'ORD-ADMIN-OK'),
        buildOrderPayload({
          orderId: 'ORD-ADMIN-OK',
          ownerUid: DELEGATED_ADMIN_UID,
          ownerEmail: 'admin2@example.com',
          sourceProject: 'all_products',
        })
      )
    );
    await expectAllow('ORD-BYPASS-05', 'Orders Admin & History', 'Owner can still read historical order and append cancel statusHistory event', async () => {
      await getDoc(doc(reseller1Db, 'orders', 'ORD-HIST-1'));
      await setDoc(doc(reseller1Db, 'orders', 'ORD-HIST-1', 'statusHistory', 'evt-cancel-1'), {
        eventId: 'evt-cancel-1',
        orderId: 'ORD-HIST-1',
        ownerUid: RESELLER_1_UID,
        status: 'cancelled',
        note: 'Customer requested cancellation',
        actorRole: 'customer_reseller',
        createdAt: serverTimestamp(),
      });
    });

    // =========================================================================
    // 4. DIRECT WRITE GUARDS ON REMAINING PROJECTS + HISTORICAL PRESERVATION
    // =========================================================================
    await setAvailability({ sales_guide: false });
    await expectDeny('SG-W1', 'Sales Guide OFF', 'User cannot write salesGuideProgress when OFF', () =>
      setDoc(doc(reseller1Db, 'users', RESELLER_1_UID, 'salesGuideProgress', 'progress'), {
        uid: RESELLER_1_UID,
        completedLessonIds: ['sg-lesson-1', 'sg-lesson-2'],
        savedLessonIds: [],
        lastLessonId: 'sg-lesson-2',
        lastCategoryId: 'sg-cat-1',
        updatedAt: new Date().toISOString(),
      })
    );
    await expectAllow('SG-W2', 'Sales Guide OFF', 'Owner can still read historical salesGuideProgress when OFF', () =>
      getDoc(doc(reseller1Db, 'users', RESELLER_1_UID, 'salesGuideProgress', 'progress'))
    );

    await setAvailability({ ai_agents: false });
    await expectDeny('AI-W1', 'AI Agents OFF', 'User cannot create aiAgentPaymentRequests when OFF', () =>
      setDoc(doc(reseller1Db, 'aiAgentPaymentRequests', 'AIPAY-BLOCKED-1'), {
        paymentId: 'AIPAY-BLOCKED-1',
        userId: RESELLER_1_UID,
        userEmail: 'reseller1@example.com',
        userName: 'Reseller One',
        planId: 'starter-plan',
        planName: 'Starter AI Agent',
        amountBdt: 500,
        paymentMethod: 'bkash',
        senderNumber: '01712345678',
        transactionId: 'TRXNEW01',
        normalizedTransactionId: 'TRXNEW01',
        status: 'pending_verification',
        rejectionReason: '',
        verifiedByUid: '',
        verifiedByEmail: '',
        verifiedAt: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await expectAllow('AI-W2', 'AI Agents OFF', 'Owner can still read historical aiAgentPaymentRequests when OFF', () =>
      getDoc(doc(reseller1Db, 'aiAgentPaymentRequests', 'AIPAY-HIST-1'))
    );

    await setAvailability({ passive_income: false });
    await expectDeny('PI-W1', 'Passive Income OFF', 'User cannot create referralCodes when passive_income OFF', () =>
      setDoc(doc(reseller1Db, 'referralCodes', 'AFHNEW01'), {
        code: 'AFHNEW01',
        ownerUid: RESELLER_1_UID,
        ownerDisplayName: 'Reseller One',
        active: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    );
    await expectAllow('PI-W2', 'Passive Income OFF', 'User can still update normal profile fields while passive_income OFF', () =>
      updateDoc(doc(reseller1Db, 'users', RESELLER_1_UID), {
        name: 'Reseller One Updated',
        updatedAt: serverTimestamp(),
      })
    );

    await setAvailability({ digital_product: false });
    await expectDeny('DIG-W1', 'Digital Product OFF', 'Direct SDK franchisingOrders create rejected when OFF', () =>
      setDoc(
        doc(reseller1Db, 'franchisingOrders', 'FR-OFF-1'),
        buildFranchisingOrderPayload('FR-OFF-1', RESELLER_1_UID, 'reseller1@example.com')
      )
    );

    await setAvailability({ job_post: false, micro_job: true });
    await expectDeny('JP-W1', 'Job Post OFF', 'Direct SDK microJobs create rejected when job_post OFF', async () => {
      const batch = writeBatch(reseller1Db);
      batch.set(
        doc(reseller1Db, 'microJobs', 'MJ-OFF-1'),
        buildMicroJobPayload('MJ-OFF-1', RESELLER_1_UID, 'reseller1@example.com', 'IDEM-MJ-OFF-1')
      );
      batch.set(doc(reseller1Db, 'microJobIdempotency', 'MJIDEM-IDEM-MJ-OFF-1'), {
        idemId: 'MJIDEM-IDEM-MJ-OFF-1',
        actorUid: RESELLER_1_UID,
        jobId: 'MJ-OFF-1',
        requestFingerprint: 'fp-mj-off-1',
        createdAt: new Date().toISOString(),
      });
      await batch.commit();
    });

    await setAvailability({ job_post: true, micro_job: false });
    await expectDeny('MJ-W1', 'Micro Job OFF', 'Direct SDK microJobClaims create rejected when micro_job OFF', async () => {
      const nowIso = new Date().toISOString();
      const batch = writeBatch(reseller2Db);
      batch.set(doc(reseller2Db, 'microJobClaims', `MJC-MJ-APPROVED-1-${RESELLER_2_UID}`), {
        claimId: `MJC-MJ-APPROVED-1-${RESELLER_2_UID}`,
        jobId: 'MJ-APPROVED-1',
        numericJobId: 1001,
        jobTitle: 'Subscribe Official YouTube Channel',
        jobLink: 'https://example.com/channel',
        resellerUid: RESELLER_1_UID,
        workerUid: RESELLER_2_UID,
        workerName: 'Reseller Two',
        workerEmail: 'reseller2@example.com',
        rewardPerTaskPoisha: 980,
        rewardPerTaskBdt: 9.8,
        status: 'claimed',
        payoutEligible: false,
        payoutStatus: 'not_eligible',
        proofText: '',
        proofUrl: '',
        proofImageUrl: '',
        rejectionReason: '',
        reviewNote: '',
        reviewedByUid: '',
        reviewedByEmail: '',
        reviewedAt: '',
        claimedAt: nowIso,
        submittedAt: '',
        updatedAt: nowIso,
        auditHistory: [
          {
            action: 'claimed',
            actorUid: RESELLER_2_UID,
            actorRole: 'worker',
            note: 'Claimed',
            timestamp: nowIso,
          },
        ],
      });
      batch.update(doc(reseller2Db, 'microJobs', 'MJ-APPROVED-1'), {
        claimedTasksCount: 1,
        remainingTasksCount: 9,
        remainingBudgetPoisha: 8820,
        remainingBudgetBdt: 88.2,
        status: 'approved',
        isPublished: true,
        updatedAt: nowIso,
      });
      await batch.commit();
    });

    // =========================================================================
    // 5. ALL 16 PROJECTS OFF -> STG 3 SECTIONS + FINANCIAL CORE INTACT
    // =========================================================================
    await setAvailability(buildAllProjectsOffOverrides());
    await expectAllow('STG-01', 'STG Separation', 'stgSettings/global remains readable when all 16 non-STG projects OFF', () =>
      getDoc(doc(reseller1Db, 'stgSettings', 'global'))
    );
    await expectAllow('STG-02', 'STG Separation', 'stg_regular order succeeds when all 16 non-STG projects OFF', () =>
      setDoc(
        doc(reseller1Db, 'stgOrders', 'STG-REG-1'),
        buildStgOrderPayload('STG-REG-1', RESELLER_1_UID, 'reseller1@example.com', 'stg_regular')
      )
    );
    await expectAllow('STG-03', 'STG Separation', 'stg_monthly_bazar order succeeds when all 16 non-STG projects OFF', () =>
      setDoc(
        doc(reseller1Db, 'stgOrders', 'STG-MB-1'),
        buildStgOrderPayload('STG-MB-1', RESELLER_1_UID, 'reseller1@example.com', 'stg_monthly_bazar')
      )
    );
    await expectAllow('STG-04', 'STG Separation', 'stg_wholesale order succeeds when all 16 non-STG projects OFF', () =>
      setDoc(
        doc(reseller1Db, 'stgOrders', 'STG-WS-1'),
        buildStgOrderPayload('STG-WS-1', RESELLER_1_UID, 'reseller1@example.com', 'stg_wholesale')
      )
    );
    await expectAllow('FIN-01', 'Financial Core', 'Owner can still read Main Wallet when all 16 non-STG projects OFF', () =>
      getDoc(doc(reseller1Db, 'resellerWallets', RESELLER_1_UID))
    );

    // =========================================================================
    // 6. SERVER-SIDE DROPSHIPPING SOURCE ATTRIBUTION ANTI-BYPASS TESTS
    // =========================================================================
    const backendPassed = await runBackendDropshippingAntiBypassTests();

    console.log(
      `\nPASS: All ${results.length} REAL Firebase Firestore Emulator rule tests + ${backendPassed} backend source-attribution anti-bypass tests passed!`
    );
  } finally {
    await testEnv.cleanup();
  }
}

run().catch((err) => {
  console.error('Firestore Emulator test suite failed:', err);
  process.exit(1);
});

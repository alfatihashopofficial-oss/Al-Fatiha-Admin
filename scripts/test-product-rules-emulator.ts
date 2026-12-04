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
  serverTimestamp,
  Timestamp,
  setLogLevel,
} from 'firebase/firestore';

const PROJECT_ID = 'demo-alfatiha-rules-audit';

interface TestCaseResult {
  testNumber: number;
  caseId: string;
  scenario: string;
  actor: string;
  expectedResult: 'ALLOW' | 'DENY';
  actualResult: 'ALLOW' | 'DENY';
  status: 'PASS' | 'FAIL';
  details: string;
}

const SUPER_ADMIN_EMAIL = 'smhasibur01324@gmail.com';
const SUPER_ADMIN_UID = 'super_admin_test_uid';

function createSampleProductData(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    sku: `SKU-${id}`,
    name: `Test Product ${id}`,
    bengaliDescription: 'পরীক্ষামূলক আসল পণ্য বিবরণ',
    englishDescription: 'Authentic Admin Published Test Product Description',
    mainImage: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80',
    additionalImages: [],
    category: 'fashion',
    subcategory: 'panjabi',
    resellerBasePriceBdt: 1200,
    suggestedCustomerPriceBdt: 1800,
    availableSizes: ['M', 'L', 'XL'],
    availableColors: ['White', 'Navy'],
    stockStatus: 'in_stock',
    stockQuantity: 50,
    publicationStatus: 'published',
    isSampleDemo: false,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
    ...overrides,
  };
}

async function runProductRulesEmulatorSuite() {
  setLogLevel('error');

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

  const results: TestCaseResult[] = [];

  async function verifyDeny(
    testNumber: number,
    caseId: string,
    scenario: string,
    actor: string,
    details: string,
    op: () => Promise<unknown>
  ) {
    try {
      await assertFails(op());
      results.push({
        testNumber,
        caseId,
        scenario,
        actor,
        expectedResult: 'DENY',
        actualResult: 'DENY',
        status: 'PASS',
        details,
      });
    } catch (err: unknown) {
      results.push({
        testNumber,
        caseId,
        scenario,
        actor,
        expectedResult: 'DENY',
        actualResult: 'ALLOW',
        status: 'FAIL',
        details: `Operation was unexpectedly allowed or threw invalid error: ${err}`,
      });
    }
  }

  async function verifyAllow(
    testNumber: number,
    caseId: string,
    scenario: string,
    actor: string,
    details: string,
    op: () => Promise<unknown>
  ) {
    try {
      await assertSucceeds(op());
      results.push({
        testNumber,
        caseId,
        scenario,
        actor,
        expectedResult: 'ALLOW',
        actualResult: 'ALLOW',
        status: 'PASS',
        details,
      });
    } catch (err: unknown) {
      results.push({
        testNumber,
        caseId,
        scenario,
        actor,
        expectedResult: 'ALLOW',
        actualResult: 'DENY',
        status: 'FAIL',
        details: `Operation was unexpectedly denied: ${err}`,
      });
    }
  }

  try {
    await testEnv.clearFirestore();

    // Seed baseline products and users in the isolated test environment with rules disabled
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      const nowTs = Timestamp.now();

      // Seed a published genuine product
      await setDoc(
        doc(adminDb, 'products', 'GENUINE-PROD-01'),
        createSampleProductData('GENUINE-PROD-01', {
          publicationStatus: 'published',
          publishedByUid: SUPER_ADMIN_UID,
          publishedByEmail: SUPER_ADMIN_EMAIL,
          createdAt: nowTs,
          updatedAt: nowTs,
        })
      );

      // Seed a draft product
      await setDoc(
        doc(adminDb, 'products', 'DRAFT-PROD-01'),
        createSampleProductData('DRAFT-PROD-01', {
          publicationStatus: 'draft',
          publishedByUid: SUPER_ADMIN_UID,
          publishedByEmail: SUPER_ADMIN_EMAIL,
          createdAt: nowTs,
          updatedAt: nowTs,
        })
      );

      // Seed a product intended for deletion test
      await setDoc(
        doc(adminDb, 'products', 'TEST-DELETE-PROD-01'),
        createSampleProductData('TEST-DELETE-PROD-01', {
          publicationStatus: 'published',
          createdAt: nowTs,
          updatedAt: nowTs,
        })
      );

      // Seed Reseller profile in /users
      await setDoc(doc(adminDb, 'users', 'reseller_user_1'), {
        uid: 'reseller_user_1',
        name: 'Normal Reseller',
        mobileNumber: '01711111111',
        email: 'reseller@example.com',
        photoURL: '',
        role: 'user',
        accountType: 'reseller',
        registrationMethod: 'email_password',
        emailVerified: true,
        accountStatus: 'active',
        address: 'Dhaka',
        district: 'Dhaka',
        area: 'Mirpur',
        pageName: 'Test Reseller Shop',
        preferredLanguage: 'bn',
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      // Seed ZiniPay Invoice for Reseller 1 to verify cross-domain rules isolation
      await setDoc(doc(adminDb, 'zinipayInvoices', 'ZINI-PROD-SUITE-01'), {
        invoiceId: 'ZINI-PROD-SUITE-01',
        paymentRef: 'ZPREF-PROD-SUITE-01',
        userId: 'reseller_user_1',
        userName: 'Normal Reseller',
        userEmail: 'reseller@example.com',
        purpose: 'delivery_charge',
        orderId: 'ORD-PROD-SUITE-01',
        amountBdt: 80,
        preferredMethod: 'bkash',
        status: 'PENDING',
        mode: 'live',
        paymentUrl: 'https://checkout.zinipay.com/ZINI-PROD-SUITE-01',
        metadata: {
          paymentRef: 'ZPREF-PROD-SUITE-01',
          userId: 'reseller_user_1',
          userEmail: 'reseller@example.com',
          userName: 'Normal Reseller',
          purpose: 'delivery_charge',
          orderId: 'ORD-PROD-SUITE-01',
          expectedAmountBdt: 80,
        },
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: '2026-11-18T00:00:00.000Z',
        updatedAt: '2026-11-18T00:00:00.000Z',
      });
    });

    // Context definitions
    const unauthenticatedDb = testEnv.unauthenticatedContext().firestore();

    const normalResellerDb = testEnv
      .authenticatedContext('reseller_user_1', {
        email: 'reseller@example.com',
        email_verified: true,
      })
      .firestore();

    const attackerDb = testEnv
      .authenticatedContext('attacker_uid', {
        email: 'attacker@evil.com',
        email_verified: true,
      })
      .firestore();

    const superAdminDb = testEnv
      .authenticatedContext(SUPER_ADMIN_UID, {
        email: SUPER_ADMIN_EMAIL,
        email_verified: true,
      })
      .firestore();

    const unverifiedSuperAdminDb = testEnv
      .authenticatedContext(SUPER_ADMIN_UID, {
        email: SUPER_ADMIN_EMAIL,
        email_verified: false,
      })
      .firestore();

    // =========================================================================
    // Test Case 1: Unauthenticated user cannot create a published product
    // =========================================================================
    await verifyDeny(
      1,
      'TC-01',
      'Unauthenticated user cannot create a published product',
      'Unauthenticated Visitor',
      'Firestore Security Rules require isAdmin() on match /products/{productId} create',
      () =>
        setDoc(
          doc(unauthenticatedDb, 'products', 'UNAUTH-PROD-01'),
          createSampleProductData('UNAUTH-PROD-01', {
            publicationStatus: 'published',
            updatedAt: serverTimestamp(),
          })
        )
    );

    // =========================================================================
    // Test Case 2: Normal authenticated reseller cannot create a published product
    // =========================================================================
    await verifyDeny(
      2,
      'TC-02',
      'Normal authenticated reseller cannot create a published product',
      'Authenticated Reseller (reseller_user_1)',
      'Reseller is not Super Admin nor in /admins, so isAdmin() returns false',
      () =>
        setDoc(
          doc(normalResellerDb, 'products', 'RESELLER-PROD-01'),
          createSampleProductData('RESELLER-PROD-01', {
            publicationStatus: 'published',
            updatedAt: serverTimestamp(),
          })
        )
    );

    // =========================================================================
    // Test Case 3: Reseller cannot change a draft product to published
    // =========================================================================
    await verifyDeny(
      3,
      'TC-03',
      'Reseller cannot change a draft product to published',
      'Authenticated Reseller (reseller_user_1)',
      'Update on /products/{productId} requires isAdmin()',
      () =>
        updateDoc(doc(normalResellerDb, 'products', 'DRAFT-PROD-01'), {
          publicationStatus: 'published',
          updatedAt: serverTimestamp(),
        })
    );

    // =========================================================================
    // Test Case 4: Reseller cannot modify another user's product
    // =========================================================================
    await verifyDeny(
      4,
      'TC-04',
      "Reseller cannot modify another user's product",
      'Authenticated Reseller (reseller_user_1)',
      'Products collection is Admin-exclusive; non-admins have zero update privileges',
      () =>
        updateDoc(doc(normalResellerDb, 'products', 'GENUINE-PROD-01'), {
          resellerBasePriceBdt: 10,
          updatedAt: serverTimestamp(),
        })
    );

    // =========================================================================
    // Test Case 5: Reseller cannot forge Admin identity or publisher fields
    // =========================================================================
    await verifyDeny(
      5,
      'TC-05A',
      'Reseller cannot forge Admin identity via publishedByUid / publishedByEmail',
      'Attacker / Reseller with forged payload',
      'Payload containing publishedByUid & publishedByEmail for Super Admin is blocked because request.auth is not Admin',
      () =>
        setDoc(
          doc(attackerDb, 'products', 'FORGED-PROD-01'),
          createSampleProductData('FORGED-PROD-01', {
            publicationStatus: 'published',
            publishedByUid: SUPER_ADMIN_UID,
            publishedByEmail: SUPER_ADMIN_EMAIL,
            updatedAt: serverTimestamp(),
          })
        )
    );

    await verifyDeny(
      5,
      'TC-05B',
      'Reseller cannot impersonate Super Admin by injecting createdBy, publisherUid, adminUid, or isAdmin',
      'Authenticated Reseller (reseller_user_1)',
      'Blocked by both isAdmin() gate and strict data.keys().hasOnly() schema guard',
      () =>
        setDoc(
          doc(normalResellerDb, 'products', 'FORGED-PROD-02'),
          createSampleProductData('FORGED-PROD-02', {
            createdBy: SUPER_ADMIN_UID,
            publisherUid: SUPER_ADMIN_UID,
            adminUid: SUPER_ADMIN_UID,
            isAdmin: true,
            updatedAt: serverTimestamp(),
          })
        )
    );

    await verifyDeny(
      5,
      'TC-05C',
      'Even Super Admin is rejected if injecting unapproved shadow fields (createdBy, publisherUid, adminUid, isAdmin, isPlaceholderDemo)',
      `Super Admin (${SUPER_ADMIN_EMAIL})`,
      'isValidProduct enforces data.keys().hasOnly(...) to block shadow fields',
      () =>
        setDoc(
          doc(superAdminDb, 'products', 'SHADOW-FIELD-PROD-01'),
          createSampleProductData('SHADOW-FIELD-PROD-01', {
            createdBy: SUPER_ADMIN_UID,
            publisherUid: SUPER_ADMIN_UID,
            adminUid: SUPER_ADMIN_UID,
            isAdmin: true,
            isPlaceholderDemo: false,
            updatedAt: serverTimestamp(),
          })
        )
    );

    // =========================================================================
    // Test Case 6: Reseller cannot set isSampleDemo=false and isPlaceholderDemo=false to bypass authorization
    // =========================================================================
    await verifyDeny(
      6,
      'TC-06A',
      'Reseller cannot set isSampleDemo=false and publicationStatus="published" to bypass authorization',
      'Authenticated Reseller attempting bypass',
      'Setting isSampleDemo=false does not grant Admin authorization; Firestore rules strictly verify request.auth',
      () =>
        setDoc(
          doc(normalResellerDb, 'products', 'BYPASS-PROD-01'),
          createSampleProductData('BYPASS-PROD-01', {
            isSampleDemo: false,
            publicationStatus: 'published',
            updatedAt: serverTimestamp(),
          })
        )
    );

    await verifyDeny(
      6,
      'TC-06B',
      'Reseller cannot set both isSampleDemo=false and isPlaceholderDemo=false to bypass authorization',
      'Authenticated Reseller attempting bypass',
      'Rejected by both isAdmin() authorization check and strict key allowlist',
      () =>
        setDoc(
          doc(normalResellerDb, 'products', 'BYPASS-PROD-02'),
          createSampleProductData('BYPASS-PROD-02', {
            isSampleDemo: false,
            isPlaceholderDemo: false,
            publicationStatus: 'published',
            updatedAt: serverTimestamp(),
          })
        )
    );

    // =========================================================================
    // Test Case 7: Authorized Super Admin can create a valid product
    // =========================================================================
    await verifyAllow(
      7,
      'TC-07',
      'Authorized Super Admin can create a valid product',
      `Super Admin (${SUPER_ADMIN_EMAIL})`,
      'Verified Super Admin matches email and isValidProduct schema passes',
      () =>
        setDoc(
          doc(superAdminDb, 'products', 'ADMIN-NEW-PROD-01'),
          createSampleProductData('ADMIN-NEW-PROD-01', {
            publicationStatus: 'published',
            publishedByUid: SUPER_ADMIN_UID,
            publishedByEmail: SUPER_ADMIN_EMAIL,
            updatedAt: serverTimestamp(),
          })
        )
    );

    // =========================================================================
    // Test Case 8: Authorized Super Admin can edit a product
    // =========================================================================
    await verifyAllow(
      8,
      'TC-08',
      'Authorized Super Admin can edit a product',
      `Super Admin (${SUPER_ADMIN_EMAIL})`,
      'Super Admin updates name, prices, and stock with valid schema and serverTimestamp',
      () =>
        updateDoc(doc(superAdminDb, 'products', 'GENUINE-PROD-01'), {
          name: 'Genuine Premium Panjabi (Updated by Admin)',
          resellerBasePriceBdt: 1350,
          suggestedCustomerPriceBdt: 1950,
          stockQuantity: 45,
          updatedAt: serverTimestamp(),
        })
    );

    // =========================================================================
    // Test Case 9: Authorized Super Admin can unpublish a product
    // =========================================================================
    await verifyAllow(
      9,
      'TC-09',
      'Authorized Super Admin can unpublish a product',
      `Super Admin (${SUPER_ADMIN_EMAIL})`,
      'Super Admin changes publicationStatus to draft to remove from storefront',
      () =>
        updateDoc(doc(superAdminDb, 'products', 'GENUINE-PROD-01'), {
          publicationStatus: 'draft',
          updatedAt: serverTimestamp(),
        })
    );

    // Restore GENUINE-PROD-01 to published for subsequent read tests
    await updateDoc(doc(superAdminDb, 'products', 'GENUINE-PROD-01'), {
      publicationStatus: 'published',
      updatedAt: serverTimestamp(),
    });

    // =========================================================================
    // Test Case 10: Unauthorized user cannot delete a genuine product
    // =========================================================================
    await verifyDeny(
      10,
      'TC-10A',
      'Unauthorized reseller cannot delete a genuine product',
      'Authenticated Reseller (reseller_user_1)',
      'match /products/{productId} delete rule requires isAdmin()',
      () => deleteDoc(doc(normalResellerDb, 'products', 'GENUINE-PROD-01'))
    );

    await verifyDeny(
      10,
      'TC-10B',
      'Unauthenticated visitor cannot delete a genuine product',
      'Unauthenticated Visitor',
      'Delete denied by default for unauthenticated requests',
      () => deleteDoc(doc(unauthenticatedDb, 'products', 'GENUINE-PROD-01'))
    );

    // =========================================================================
    // Test Case 11: Authorized Super Admin can delete a test product in the isolated Emulator
    // =========================================================================
    await verifyAllow(
      11,
      'TC-11',
      'Authorized Super Admin can delete a test product in the isolated Emulator',
      `Super Admin (${SUPER_ADMIN_EMAIL})`,
      'Super Admin holds authorized deletion rights on /products/{productId}',
      () => deleteDoc(doc(superAdminDb, 'products', 'TEST-DELETE-PROD-01'))
    );

    // =========================================================================
    // Test Case 12: Public users can read only published products according to existing business rules
    // =========================================================================
    await verifyAllow(
      12,
      'TC-12A',
      'Public user can get a published product',
      'Unauthenticated Visitor / Public User',
      'allow get if resource.data.publicationStatus == "published"',
      async () => {
        const snap = await getDoc(doc(unauthenticatedDb, 'products', 'GENUINE-PROD-01'));
        assert.equal(snap.exists(), true);
        assert.equal(snap.data()?.publicationStatus, 'published');
      }
    );

    await verifyDeny(
      12,
      'TC-12B',
      'Public user cannot get a draft/unpublished product',
      'Unauthenticated Visitor / Public User',
      'allow get denies if publicationStatus != "published" and user is not admin',
      () => getDoc(doc(unauthenticatedDb, 'products', 'DRAFT-PROD-01'))
    );

    await verifyDeny(
      12,
      'TC-12C',
      'Normal reseller cannot get a draft/unpublished product',
      'Authenticated Reseller (reseller_user_1)',
      'allow get denies non-admin from reading unpublished products',
      () => getDoc(doc(normalResellerDb, 'products', 'DRAFT-PROD-01'))
    );

    await verifyAllow(
      12,
      'TC-12D',
      'Super Admin can read draft/unpublished product',
      `Super Admin (${SUPER_ADMIN_EMAIL})`,
      'allow get permits admin to view draft products for management',
      async () => {
        const snap = await getDoc(doc(superAdminDb, 'products', 'DRAFT-PROD-01'));
        assert.equal(snap.exists(), true);
        assert.equal(snap.data()?.publicationStatus, 'draft');
      }
    );

    await verifyAllow(
      12,
      'TC-12E',
      'Public user can list published products when filtered by publicationStatus == "published"',
      'Unauthenticated Visitor / Public User',
      'allow list permits querying published products',
      async () => {
        const q = query(collection(unauthenticatedDb, 'products'), where('publicationStatus', '==', 'published'));
        const snap = await getDocs(q);
        assert.equal(snap.empty, false);
        for (const docSnap of snap.docs) {
          assert.equal(docSnap.data().publicationStatus, 'published');
        }
      }
    );

    await verifyDeny(
      12,
      'TC-12F',
      'Public user cannot list unfiltered products collection when draft products exist',
      'Unauthenticated Visitor / Public User',
      'allow list blocks unfiltered query that would expose draft/archived products',
      () => getDocs(collection(unauthenticatedDb, 'products'))
    );

    // =========================================================================
    // Test Case 13: Existing Super Admin identity and authorization checks remain intact
    // =========================================================================
    await verifyDeny(
      13,
      'TC-13A',
      'Unverified Super Admin email (email_verified=false) cannot perform admin product write',
      'Unverified Super Admin Account',
      'isSuperAdmin() strictly requires request.auth.token.email_verified == true',
      () =>
        setDoc(
          doc(unverifiedSuperAdminDb, 'products', 'UNVERIFIED-PROD-01'),
          createSampleProductData('UNVERIFIED-PROD-01', {
            publicationStatus: 'published',
            updatedAt: serverTimestamp(),
          })
        )
    );

    const upperCaseSuperAdminDb = testEnv
      .authenticatedContext('super_admin_upper', {
        email: 'SMHASIBUR01324@GMAIL.COM',
        email_verified: true,
      })
      .firestore();

    await verifyAllow(
      13,
      'TC-13B',
      'Super Admin with uppercase email matches lower() check and is allowed',
      'Super Admin (Uppercase Email)',
      'isSuperAdmin() uses request.auth.token.email.lower() == "smhasibur01324@gmail.com"',
      () =>
        setDoc(
          doc(upperCaseSuperAdminDb, 'products', 'CASE-PROD-01'),
          createSampleProductData('CASE-PROD-01', {
            publicationStatus: 'published',
            publishedByUid: 'super_admin_upper',
            publishedByEmail: 'SMHASIBUR01324@GMAIL.COM',
            updatedAt: serverTimestamp(),
          })
        )
    );

    const forgedEmailAdminDb = testEnv
      .authenticatedContext('fake_admin_uid', {
        email: 'smhasibur01324@otherdomain.com',
        email_verified: true,
      })
      .firestore();

    await verifyDeny(
      13,
      'TC-13C',
      'User with non-matching domain or forged email is DENIED admin access',
      'Attacker (smhasibur01324@otherdomain.com)',
      'Strict exact string match against smhasibur01324@gmail.com prevents spoofing',
      () =>
        setDoc(
          doc(forgedEmailAdminDb, 'products', 'SPOOF-PROD-01'),
          createSampleProductData('SPOOF-PROD-01', {
            publicationStatus: 'published',
            updatedAt: serverTimestamp(),
          })
        )
    );

    // =========================================================================
    // Test Case 14: Hardened ZiniPay Invoice Rules Boundary & Schema Checks
    // =========================================================================
    await verifyAllow(
      14,
      'TC-14A',
      'Reseller owner can read own ZiniPay invoice and update permitted preferredMethod field only',
      'Authenticated Reseller (reseller_user_1)',
      'Owner read and allowed preferredMethod/updatedAt update succeed under hardened diff allowlist',
      async () => {
        const snap = await getDoc(doc(normalResellerDb, 'zinipayInvoices', 'ZINI-PROD-SUITE-01'));
        assert.equal(snap.exists(), true);
        await updateDoc(doc(normalResellerDb, 'zinipayInvoices', 'ZINI-PROD-SUITE-01'), {
          preferredMethod: 'nagad',
          updatedAt: '2026-11-18T00:05:00.000Z',
        });
      }
    );

    await verifyDeny(
      14,
      'TC-14B',
      'Attacker cannot read another user ZiniPay invoice',
      'Attacker (attacker_uid)',
      'match /zinipayInvoices/{invoiceId} get restricts access to owner or Admin',
      () => getDoc(doc(attackerDb, 'zinipayInvoices', 'ZINI-PROD-SUITE-01'))
    );

    await verifyDeny(
      14,
      'TC-14C',
      'Owner cannot tamper status, transactionId, verifiedAmountBdt, or settledInFirestore',
      'Authenticated Reseller (reseller_user_1)',
      'Server-authoritative fields remain strictly immutable to non-admin owners',
      () =>
        updateDoc(doc(normalResellerDb, 'zinipayInvoices', 'ZINI-PROD-SUITE-01'), {
          status: 'COMPLETED',
          transactionId: 'ZTX-TAMPER-01',
          verifiedAmountBdt: 80,
          settledInFirestore: false,
          updatedAt: '2026-11-18T00:06:00.000Z',
        })
    );

    await verifyDeny(
      14,
      'TC-14D',
      'Owner cannot create ZiniPay invoice with mismatched metadata.expectedAmountBdt != amountBdt',
      'Authenticated Reseller (reseller_user_1)',
      'isValidZiniPayInvoice enforces metadata.expectedAmountBdt == data.amountBdt',
      () =>
        setDoc(doc(normalResellerDb, 'zinipayInvoices', 'ZINI-PROD-MISMATCH'), {
          invoiceId: 'ZINI-PROD-MISMATCH',
          paymentRef: 'ZPREF-PROD-MISMATCH',
          userId: 'reseller_user_1',
          userName: 'Normal Reseller',
          userEmail: 'reseller@example.com',
          purpose: 'delivery_charge',
          orderId: 'ORD-PROD-1',
          amountBdt: 80,
          status: 'PENDING',
          mode: 'live',
          paymentUrl: 'https://checkout.zinipay.com/ZINI-PROD-MISMATCH',
          metadata: {
            paymentRef: 'ZPREF-PROD-MISMATCH',
            userId: 'reseller_user_1',
            purpose: 'delivery_charge',
            orderId: 'ORD-PROD-1',
            expectedAmountBdt: 1,
          },
          settledInFirestore: false,
          webhookEventsCount: 0,
          verificationCount: 0,
          createdAt: '2026-11-18T00:07:00.000Z',
          updatedAt: '2026-11-18T00:07:00.000Z',
        })
    );

    await verifyDeny(
      14,
      'TC-14E',
      'ZiniPay invoice deletion is denied for both owner and Super Admin',
      `Super Admin (${SUPER_ADMIN_EMAIL})`,
      'allow delete: if false preserves permanent financial invoice audit trail',
      () => deleteDoc(doc(superAdminDb, 'zinipayInvoices', 'ZINI-PROD-SUITE-01'))
    );

    console.log('================================================================================');
    console.log(' FIRESTORE EMULATOR PRODUCT SECURITY RULES RUNTIME SUITE (@firebase/rules-unit-testing)');
    console.log('================================================================================');
    let passCount = 0;
    for (const r of results) {
      if (r.status === 'PASS') passCount++;
      console.log(
        `[${r.status}] [${r.caseId}] (Case #${r.testNumber}) | Actor: ${r.actor} | Expected: ${r.expectedResult} | Actual: ${r.actualResult}\n        Scenario: ${r.scenario}\n        Security Detail: ${r.details}`
      );
    }
    console.log('--------------------------------------------------------------------------------');
    console.log(`SUMMARY: ${passCount}/${results.length} Product & ZiniPay Boundary Security Rules Assertions PASSED across 14 cases.`);
    console.log('================================================================================');

    if (passCount !== results.length) {
      throw new Error(`Some product security tests failed: ${passCount}/${results.length}`);
    }
  } finally {
    await testEnv.cleanup();
  }
}

runProductRulesEmulatorSuite().catch((err) => {
  console.error('Firestore Product Rules Emulator Suite failed:', err);
  process.exit(1);
});

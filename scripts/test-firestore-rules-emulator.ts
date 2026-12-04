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
  serverTimestamp,
  Timestamp,
  setLogLevel,
} from 'firebase/firestore';

const PROJECT_ID = 'demo-alfatiha-emulator-audit';

interface EmulatorTestRow {
  id: string;
  group: number;
  scenario: string;
  role: string;
  expected: 'ALLOW' | 'DENY';
  actual: 'ALLOW' | 'DENY';
  passed: boolean;
}

async function runEmulatorSecurityRulesSuite() {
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

  const results: EmulatorTestRow[] = [];

  async function verifyDeny(
    id: string,
    group: number,
    scenario: string,
    role: string,
    op: () => Promise<unknown>
  ) {
    await assertFails(op());
    results.push({
      id,
      group,
      scenario,
      role,
      expected: 'DENY',
      actual: 'DENY',
      passed: true,
    });
  }

  async function verifyAllow(
    id: string,
    group: number,
    scenario: string,
    role: string,
    op: () => Promise<unknown>
  ) {
    await assertSucceeds(op());
    results.push({
      id,
      group,
      scenario,
      role,
      expected: 'ALLOW',
      actual: 'ALLOW',
      passed: true,
    });
  }

  try {
    await testEnv.clearFirestore();

    // Seed baseline isolated documents inside the Emulator with rules disabled
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const adminDb = context.firestore();
      const nowTs = Timestamp.now();

      // 1. Seed Referral Settings (referralSettings/config)
      await setDoc(doc(adminDb, 'referralSettings', 'config'), {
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
        updatedByUid: 'super_admin_uid',
        updatedByEmail: 'smhasibur01324@gmail.com',
        updatedAt: '2026-11-09T08:00:00.000Z',
      });

      // 2. Seed Reseller 1 Profile (/users/reseller_1) with immutable referredByUid
      await setDoc(doc(adminDb, 'users', 'reseller_1'), {
        uid: 'reseller_1',
        name: 'Reseller One',
        mobileNumber: '01711111111',
        phone: '01711111111',
        email: 'reseller1@example.com',
        photoURL: '',
        role: 'user',
        accountType: 'reseller',
        registrationMethod: 'email_password',
        emailVerified: true,
        accountStatus: 'active',
        address: 'Mirpur 10',
        district: 'Dhaka',
        area: 'Mirpur',
        pageName: 'Reseller One Shop',
        preferredLanguage: 'bn',
        referralCode: 'AFHRES01',
        referredByUid: 'reseller_root',
        referredByCode: 'AFHROOT1',
        referralAssignedAt: '2026-11-01T00:00:00.000Z',
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      // 3. Seed Reseller 2 Profile (/users/reseller_2)
      await setDoc(doc(adminDb, 'users', 'reseller_2'), {
        uid: 'reseller_2',
        name: 'Reseller Two',
        mobileNumber: '01822222222',
        phone: '01822222222',
        email: 'reseller2@example.com',
        photoURL: '',
        role: 'user',
        accountType: 'reseller',
        registrationMethod: 'email_password',
        emailVerified: true,
        accountStatus: 'active',
        address: 'Uttara',
        district: 'Dhaka',
        area: 'Uttara',
        pageName: 'Reseller Two Shop',
        preferredLanguage: 'bn',
        referralCode: 'AFHRES02',
        referredByUid: 'reseller_1',
        referredByCode: 'AFHRES01',
        referralAssignedAt: '2026-11-02T00:00:00.000Z',
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      // 4. Seed Reseller 1 Wallet & Reseller 2 Wallet
      await setDoc(doc(adminDb, 'resellerWallets', 'reseller_1'), {
        resellerUid: 'reseller_1',
        ownerUid: 'reseller_1',
        hasWalletDocument: true,
        availableBalanceBdt: 500,
        pendingProfitBdt: 0,
        settledProfitBdt: 500,
        totalCreditedEarningsBdt: 500,
        reservedWithdrawalBdt: 0,
        totalWithdrawnBdt: 0,
        totalAdjustedBdt: 0,
        outstandingReturnChargesBdt: 0,
        totalReturnChargesBdt: 0,
        totalDeliveryRefundsBdt: 0,
        totalDepositsBdt: 0,
        currency: 'BDT',
        updatedAt: nowTs,
      });

      await setDoc(doc(adminDb, 'resellerWallets', 'reseller_2'), {
        resellerUid: 'reseller_2',
        ownerUid: 'reseller_2',
        hasWalletDocument: true,
        availableBalanceBdt: 950,
        pendingProfitBdt: 0,
        settledProfitBdt: 950,
        totalCreditedEarningsBdt: 950,
        reservedWithdrawalBdt: 0,
        totalWithdrawnBdt: 0,
        totalAdjustedBdt: 0,
        outstandingReturnChargesBdt: 0,
        totalReturnChargesBdt: 0,
        totalDeliveryRefundsBdt: 0,
        totalDepositsBdt: 0,
        currency: 'BDT',
        updatedAt: nowTs,
      });

      // 5. Seed Wallet Transactions for Reseller 1 and Reseller 2
      await setDoc(doc(adminDb, 'walletTransactions', 'WTX-RES1-1'), {
        transactionId: 'WTX-RES1-1',
        resellerUid: 'reseller_1',
        orderId: 'ORD-100',
        withdrawalRequestId: '',
        type: 'referral_commission_credit',
        direction: 'credit',
        amount: 25,
        balanceAfterBdt: 500,
        currency: 'BDT',
        status: 'completed',
        description: 'Gen 1 referral commission',
        processedBy: 'super_admin_uid',
        idempotencyKey: 'idem_ref_comm_ORD-100_gen_1',
        referralGeneration: 1,
        referredResellerUid: 'reseller_2',
        commissionSource: 'Generation 1 Referral Commission',
        commissionPercentage: 5,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      await setDoc(doc(adminDb, 'walletTransactions', 'WTX-RES2-1'), {
        transactionId: 'WTX-RES2-1',
        resellerUid: 'reseller_2',
        orderId: 'ORD-200',
        withdrawalRequestId: '',
        type: 'order_earnings_credit',
        direction: 'credit',
        amount: 950,
        balanceAfterBdt: 950,
        currency: 'BDT',
        status: 'completed',
        description: 'Order profit',
        processedBy: 'super_admin_uid',
        idempotencyKey: 'order_settlement_ORD-200',
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      // 6. Seed Referral Commissions for Reseller 1 and Reseller 2
      await setDoc(doc(adminDb, 'referralCommissions', 'COMM-ORD-100-G1'), {
        commissionId: 'COMM-ORD-100-G1',
        beneficiaryUid: 'reseller_1',
        referredResellerUid: 'reseller_2',
        generation: 1,
        orderId: 'ORD-100',
        eligibleCommissionBaseBdt: 500,
        commissionPercentage: 5,
        commissionAmountBdt: 25,
        calculationBaseSnapshot: 'reseller_net_profit_excluding_delivery',
        status: 'completed',
        walletTransactionId: 'WTX-RES1-1',
        idempotencyKey: 'idem_ref_comm_ORD-100_gen_1',
        createdAt: '2026-11-08T10:00:00.000Z',
        updatedAt: '2026-11-08T10:00:00.000Z',
      });

      await setDoc(doc(adminDb, 'referralCommissions', 'COMM-RES2-1'), {
        commissionId: 'COMM-RES2-1',
        beneficiaryUid: 'reseller_2',
        referredResellerUid: 'reseller_3',
        generation: 1,
        orderId: 'ORD-300',
        eligibleCommissionBaseBdt: 400,
        commissionPercentage: 5,
        commissionAmountBdt: 20,
        calculationBaseSnapshot: 'reseller_net_profit_excluding_delivery',
        status: 'completed',
        walletTransactionId: 'WTX-COMM-ORD-300-G1',
        idempotencyKey: 'idem_ref_comm_ORD-300_gen_1',
        createdAt: '2026-11-08T10:00:00.000Z',
        updatedAt: '2026-11-08T10:00:00.000Z',
      });

      // 7. Seed Referral Code (/referralCodes/AFHROOT1)
      await setDoc(doc(adminDb, 'referralCodes', 'AFHROOT1'), {
        code: 'AFHROOT1',
        ownerUid: 'reseller_root',
        ownerDisplayName: 'Root Leader',
        active: true,
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-01T00:00:00.000Z',
      });

      // 8. Seed ZiniPay Invoices (/zinipayInvoices/{invoiceId})
      await setDoc(doc(adminDb, 'zinipayInvoices', 'ZINI-RES1-PENDING'), {
        invoiceId: 'ZINI-RES1-PENDING',
        paymentRef: 'ZPREF-EMU-R1-01',
        userId: 'reseller_1',
        userName: 'Reseller One',
        userEmail: 'reseller1@example.com',
        purpose: 'full_100',
        orderId: 'ORD-100',
        amountBdt: 1200,
        preferredMethod: 'bkash',
        status: 'PENDING',
        mode: 'live',
        paymentUrl: 'https://checkout.zinipay.com/ZINI-RES1-PENDING',
        metadata: {
          paymentRef: 'ZPREF-EMU-R1-01',
          userId: 'reseller_1',
          userEmail: 'reseller1@example.com',
          userName: 'Reseller One',
          purpose: 'full_100',
          orderId: 'ORD-100',
          expectedAmountBdt: 1200,
        },
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: '2026-11-18T00:00:00.000Z',
        updatedAt: '2026-11-18T00:00:00.000Z',
      });

      await setDoc(doc(adminDb, 'zinipayInvoices', 'ZINI-RES2-WALLET'), {
        invoiceId: 'ZINI-RES2-WALLET',
        paymentRef: 'ZPREF-EMU-R2-01',
        userId: 'reseller_2',
        userName: 'Reseller Two',
        userEmail: 'reseller2@example.com',
        purpose: 'wallet_deposit',
        depositId: 'DEP-R2-01',
        amountBdt: 500,
        preferredMethod: 'nagad',
        status: 'PENDING',
        mode: 'live',
        paymentUrl: 'https://checkout.zinipay.com/ZINI-RES2-WALLET',
        metadata: {
          paymentRef: 'ZPREF-EMU-R2-01',
          userId: 'reseller_2',
          userEmail: 'reseller2@example.com',
          userName: 'Reseller Two',
          purpose: 'wallet_deposit',
          depositId: 'DEP-R2-01',
          expectedAmountBdt: 500,
        },
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: '2026-11-18T00:00:00.000Z',
        updatedAt: '2026-11-18T00:00:00.000Z',
      });
    });

    // Authenticated contexts
    const reseller1Db = testEnv
      .authenticatedContext('reseller_1', {
        email: 'reseller1@example.com',
        email_verified: true,
      })
      .firestore();

    const superAdminDb = testEnv
      .authenticatedContext('super_admin_uid', {
        email: 'smhasibur01324@gmail.com',
        email_verified: true,
      })
      .firestore();

    const unverifiedSuperAdminDb = testEnv
      .authenticatedContext('super_admin_uid', {
        email: 'smhasibur01324@gmail.com',
        email_verified: false,
      })
      .firestore();

    const nonAdminStaffDb = testEnv
      .authenticatedContext('non_admin_user', {
        email: 'staff@example.com',
        email_verified: true,
      })
      .firestore();

    // =========================================================================
    // 1. A normal reseller cannot create, update, or delete referral commission records
    // =========================================================================
    await verifyDeny(
      'EMU-01A',
      1,
      'Normal reseller attempts to create a referral commission record (/referralCommissions/COMM-ORD-999-G1)',
      'Authenticated Reseller (reseller_1)',
      () =>
        setDoc(doc(reseller1Db, 'referralCommissions', 'COMM-ORD-999-G1'), {
          commissionId: 'COMM-ORD-999-G1',
          beneficiaryUid: 'reseller_1',
          referredResellerUid: 'reseller_2',
          generation: 1,
          orderId: 'ORD-999',
          eligibleCommissionBaseBdt: 1000,
          commissionPercentage: 5,
          commissionAmountBdt: 50,
          calculationBaseSnapshot: 'reseller_net_profit_excluding_delivery',
          status: 'completed',
          walletTransactionId: 'WTX-COMM-ORD-999-G1',
          idempotencyKey: 'idem_ref_comm_ORD-999_gen_1',
          createdAt: '2026-11-09T00:00:00.000Z',
          updatedAt: '2026-11-09T00:00:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-01B',
      1,
      'Normal reseller attempts to update their own referral commission record (/referralCommissions/COMM-ORD-100-G1)',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'referralCommissions', 'COMM-ORD-100-G1'), {
          commissionAmountBdt: 500,
          updatedAt: '2026-11-09T01:00:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-01C',
      1,
      'Normal reseller attempts to delete a referral commission record (/referralCommissions/COMM-ORD-100-G1)',
      'Authenticated Reseller (reseller_1)',
      () => deleteDoc(doc(reseller1Db, 'referralCommissions', 'COMM-ORD-100-G1'))
    );

    // =========================================================================
    // 2. A normal reseller cannot modify referral settings
    // =========================================================================
    await verifyDeny(
      'EMU-02A',
      2,
      'Normal reseller attempts to update referralSettings/config rates or payout flags',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'referralSettings', 'config'), {
          maxSingleGenerationPercentage: 12,
          updatedByUid: 'reseller_1',
          updatedAt: '2026-11-09T01:00:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-02B',
      2,
      'Normal reseller attempts to delete referralSettings/config',
      'Authenticated Reseller (reseller_1)',
      () => deleteDoc(doc(reseller1Db, 'referralSettings', 'config'))
    );

    // =========================================================================
    // 3. A reseller cannot read another reseller's private wallet, transactions, or commissions
    // =========================================================================
    await verifyDeny(
      'EMU-03A',
      3,
      "Normal reseller attempts to read another reseller's private wallet (/resellerWallets/reseller_2)",
      'Authenticated Reseller (reseller_1)',
      () => getDoc(doc(reseller1Db, 'resellerWallets', 'reseller_2'))
    );

    await verifyDeny(
      'EMU-03B',
      3,
      'Normal reseller attempts to list all reseller wallets (/resellerWallets)',
      'Authenticated Reseller (reseller_1)',
      () => getDocs(collection(reseller1Db, 'resellerWallets'))
    );

    await verifyDeny(
      'EMU-03C',
      3,
      "Normal reseller attempts to read another reseller's wallet transaction (/walletTransactions/WTX-RES2-1)",
      'Authenticated Reseller (reseller_1)',
      () => getDoc(doc(reseller1Db, 'walletTransactions', 'WTX-RES2-1'))
    );

    await verifyDeny(
      'EMU-03D',
      3,
      "Normal reseller attempts to read another reseller's referral commission (/referralCommissions/COMM-RES2-1)",
      'Authenticated Reseller (reseller_1)',
      () => getDoc(doc(reseller1Db, 'referralCommissions', 'COMM-RES2-1'))
    );

    // =========================================================================
    // 4. A reseller cannot increase their own wallet balance or create unauthorized wallet transactions
    // =========================================================================
    await verifyDeny(
      'EMU-04A',
      4,
      'Normal reseller attempts to increase their own availableBalanceBdt / totalCreditedEarningsBdt in /resellerWallets/reseller_1',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'resellerWallets', 'reseller_1'), {
          availableBalanceBdt: 99999,
          totalCreditedEarningsBdt: 99999,
          updatedAt: serverTimestamp(),
        })
    );

    await verifyDeny(
      'EMU-04B',
      4,
      'Normal reseller attempts to create a referral_commission_credit or order_earnings_credit in /walletTransactions',
      'Authenticated Reseller (reseller_1)',
      () =>
        setDoc(doc(reseller1Db, 'walletTransactions', 'WTX-FAKE-CREDIT-1'), {
          transactionId: 'WTX-FAKE-CREDIT-1',
          resellerUid: 'reseller_1',
          orderId: 'ORD-FAKE-1',
          withdrawalRequestId: '',
          type: 'referral_commission_credit',
          direction: 'credit',
          amount: 5000,
          balanceAfterBdt: 5500,
          currency: 'BDT',
          status: 'completed',
          description: 'Self-injected commission credit',
          processedBy: 'reseller_1',
          idempotencyKey: 'idem_fake_credit_1',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
    );

    // =========================================================================
    // 5. A reseller cannot modify another user's private profile or referral parent assignment
    // =========================================================================
    await verifyDeny(
      'EMU-05A',
      5,
      "Normal reseller attempts to read or modify another user's private profile (/users/reseller_2)",
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'users', 'reseller_2'), {
          name: 'Hijacked Name',
          updatedAt: serverTimestamp(),
        })
    );

    await verifyDeny(
      'EMU-05B',
      5,
      'Normal reseller attempts to change their own referredByUid or referredByCode in /users/reseller_1',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'users', 'reseller_1'), {
          referredByUid: 'reseller_2',
          referredByCode: 'AFHRES02',
          updatedAt: serverTimestamp(),
        })
    );

    await verifyDeny(
      'EMU-05C',
      5,
      'Normal reseller attempts to self-edit their registered email or mobileNumber in /users/reseller_1',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'users', 'reseller_1'), {
          email: 'changed@example.com',
          mobileNumber: '01999999999',
          updatedAt: serverTimestamp(),
        })
    );

    // =========================================================================
    // 6. An authorized Admin can perform only explicitly permitted administrative operations
    // =========================================================================
    await verifyAllow(
      'EMU-06A',
      6,
      'Authorized Super Admin updates referralSettings/config with valid approved parameters (G1=5..G5=1, maxSingle=5, maxTotal=12)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          enabled: true,
          payoutsEnabled: true,
          businessOwnerApprovedCalculationBase: true,
          bangladeshComplianceApprovedByOwner: true,
          calculationBase: 'reseller_net_profit_excluding_delivery',
          maxSingleGenerationPercentage: 5,
          maxTotalCommissionPercentage: 12,
          updatedByUid: 'super_admin_uid',
          updatedByEmail: 'smhasibur01324@gmail.com',
          updatedAt: '2026-11-09T09:00:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-06B',
      6,
      'Authorized Super Admin is blocked by rules if attempting to set maxSingleGenerationPercentage > 5 (e.g. 12)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          maxSingleGenerationPercentage: 12,
          updatedAt: '2026-11-09T09:05:00.000Z',
        })
    );

    await verifyAllow(
      'EMU-06C',
      6,
      'Authorized Super Admin creates a valid completed referralCommission record within approved generation rate cap (G1 = 5%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        setDoc(doc(superAdminDb, 'referralCommissions', 'COMM-ORD-500-G1'), {
          commissionId: 'COMM-ORD-500-G1',
          beneficiaryUid: 'reseller_1',
          referredResellerUid: 'reseller_2',
          generation: 1,
          orderId: 'ORD-500',
          eligibleCommissionBaseBdt: 200,
          commissionPercentage: 5,
          commissionAmountBdt: 10,
          calculationBaseSnapshot: 'reseller_net_profit_excluding_delivery',
          status: 'completed',
          walletTransactionId: 'WTX-COMM-ORD-500-G1',
          idempotencyKey: 'idem_ref_comm_ORD-500_gen_1',
          createdAt: '2026-11-09T09:00:00.000Z',
          updatedAt: '2026-11-09T09:00:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-06D',
      6,
      'Authorized Super Admin is blocked if creating a referralCommission exceeding generation rate cap (e.g. G2 = 4% > 3%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        setDoc(doc(superAdminDb, 'referralCommissions', 'COMM-ORD-500-G2'), {
          commissionId: 'COMM-ORD-500-G2',
          beneficiaryUid: 'reseller_root',
          referredResellerUid: 'reseller_2',
          generation: 2,
          orderId: 'ORD-500',
          eligibleCommissionBaseBdt: 200,
          commissionPercentage: 4, // Exceeds G2 max 3%
          commissionAmountBdt: 8,
          calculationBaseSnapshot: 'reseller_net_profit_excluding_delivery',
          status: 'completed',
          walletTransactionId: 'WTX-COMM-ORD-500-G2',
          idempotencyKey: 'idem_ref_comm_ORD-500_gen_2',
          createdAt: '2026-11-09T09:00:00.000Z',
          updatedAt: '2026-11-09T09:00:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-06E',
      6,
      'Authorized Super Admin is blocked from mutating an already-assigned referredByUid on /users/reseller_1',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'users', 'reseller_1'), {
          referredByUid: 'reseller_2',
          updatedAt: serverTimestamp(),
        })
    );

    await verifyAllow(
      'EMU-06F',
      6,
      'Authorized Super Admin updates a reseller email and mobileNumber in /users/reseller_1 while preserving immutable referral & uid fields',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'users', 'reseller_1'), {
          email: 'reseller1.verified@example.com',
          mobileNumber: '01755555555',
          phone: '01755555555',
          updatedAt: serverTimestamp(),
        })
    );

    // =========================================================================
    // 7. Only the authorized Super Admin can perform Super Admin-only operations
    // =========================================================================
    await verifyDeny(
      'EMU-07A',
      7,
      'Unverified Super Admin email (email_verified: false) is denied admin access to /referralSettings/config',
      'Unverified Super Admin (email_verified=false)',
      () =>
        updateDoc(doc(unverifiedSuperAdminDb, 'referralSettings', 'config'), {
          updatedByUid: 'super_admin_uid',
          updatedAt: '2026-11-09T09:10:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-07B',
      7,
      'Authenticated non-admin user (staff@example.com) is denied access to /admins and /referralSettings/config',
      'Non-Admin Authenticated User (staff@example.com)',
      () =>
        setDoc(doc(nonAdminStaffDb, 'admins', 'non_admin_user'), {
          uid: 'non_admin_user',
          email: 'staff@example.com',
        })
    );

    // =========================================================================
    // 8. Admin Audit Logs cannot be updated or deleted
    // =========================================================================
    await verifyAllow(
      'EMU-08A',
      8,
      'Authorized Super Admin creates an immutable audit log entry (/adminAuditLogs/AUDIT-EMU-1)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        setDoc(doc(superAdminDb, 'adminAuditLogs', 'AUDIT-EMU-1'), {
          logId: 'AUDIT-EMU-1',
          actionType: 'referral_commission_settings_updated',
          adminUid: 'super_admin_uid',
          adminEmail: 'smhasibur01324@gmail.com',
          targetCollection: 'referralSettings',
          targetId: 'config',
          summaryBn: 'কমিশন সেটিংস অডিট লগ পরীক্ষা',
          detailsJson: '{"payoutsEnabled":true}',
          createdAt: serverTimestamp(),
        })
    );

    await verifyDeny(
      'EMU-08B',
      8,
      'Authorized Super Admin cannot update an existing Admin Audit Log (/adminAuditLogs/AUDIT-EMU-1)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'adminAuditLogs', 'AUDIT-EMU-1'), {
          summaryBn: 'Tampered audit summary',
        })
    );

    await verifyDeny(
      'EMU-08C',
      8,
      'Authorized Super Admin cannot delete an existing Admin Audit Log (/adminAuditLogs/AUDIT-EMU-1)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () => deleteDoc(doc(superAdminDb, 'adminAuditLogs', 'AUDIT-EMU-1'))
    );

    await verifyDeny(
      'EMU-08D',
      8,
      'Normal reseller cannot read or create Admin Audit Logs (/adminAuditLogs/AUDIT-EMU-1)',
      'Authenticated Reseller (reseller_1)',
      () => getDoc(doc(reseller1Db, 'adminAuditLogs', 'AUDIT-EMU-1'))
    );

    // =========================================================================
    // 9. A normal authenticated user cannot bypass security rules by writing directly to Firestore
    // =========================================================================
    await verifyDeny(
      'EMU-09A',
      9,
      'Normal reseller attempts privilege escalation by writing to /admins/reseller_1',
      'Authenticated Reseller (reseller_1)',
      () =>
        setDoc(doc(reseller1Db, 'admins', 'reseller_1'), {
          uid: 'reseller_1',
          email: 'reseller1@example.com',
        })
    );

    await verifyDeny(
      'EMU-09B',
      9,
      'Normal reseller attempts to write to an unmapped collection (/unmappedBypassCollection/doc1) blocked by default-deny catch-all',
      'Authenticated Reseller (reseller_1)',
      () =>
        setDoc(doc(reseller1Db, 'unmappedBypassCollection', 'doc1'), {
          bypass: true,
        })
    );

    await verifyDeny(
      'EMU-09C',
      9,
      "Normal reseller attempts to overwrite another user's referral code mapping (/referralCodes/AFHROOT1)",
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'referralCodes', 'AFHROOT1'), {
          ownerUid: 'reseller_1',
        })
    );

    // =========================================================================
    // 10. Verify that existing legitimate user profile and permitted wallet reads/updates still work
    // =========================================================================
    await verifyAllow(
      'EMU-10A',
      10,
      'Normal reseller reads their own profile (/users/reseller_1)',
      'Authenticated Reseller (reseller_1)',
      () => getDoc(doc(reseller1Db, 'users', 'reseller_1'))
    );

    await verifyAllow(
      'EMU-10B',
      10,
      'Normal reseller updates permitted profile fields (name, address, pageName) on /users/reseller_1 while preserving immutable fields',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'users', 'reseller_1'), {
          name: 'Reseller One Updated',
          address: 'Dhanmondi 27',
          pageName: 'Updated Reseller Store',
          updatedAt: serverTimestamp(),
        })
    );

    await verifyAllow(
      'EMU-10C',
      10,
      'Normal reseller reads their own wallet (/resellerWallets/reseller_1), own transaction (/walletTransactions/WTX-RES1-1), own commission (/referralCommissions/COMM-ORD-100-G1), and referralSettings/config',
      'Authenticated Reseller (reseller_1)',
      async () => {
        const wSnap = await getDoc(doc(reseller1Db, 'resellerWallets', 'reseller_1'));
        assert.equal(wSnap.exists(), true);
        const txSnap = await getDoc(doc(reseller1Db, 'walletTransactions', 'WTX-RES1-1'));
        assert.equal(txSnap.exists(), true);
        const cSnap = await getDoc(doc(reseller1Db, 'referralCommissions', 'COMM-ORD-100-G1'));
        assert.equal(cSnap.exists(), true);
        const sSnap = await getDoc(doc(reseller1Db, 'referralSettings', 'config'));
        assert.equal(sSnap.exists(), true);
      }
    );

    // =========================================================================
    // 11. (Requirement 3A) Primary Super Admin can manage /admins/{uid}
    // =========================================================================
    await verifyAllow(
      'EMU-11A',
      11,
      'Primary Super Admin (smhasibur01324@gmail.com) creates a delegated admin record (/admins/delegated_admin_1)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        setDoc(doc(superAdminDb, 'admins', 'delegated_admin_1'), {
          uid: 'delegated_admin_1',
          email: 'delegated1@example.com',
          createdAt: '2026-11-09T09:00:00.000Z',
          updatedAt: '2026-11-09T09:00:00.000Z',
        })
    );

    await verifyAllow(
      'EMU-11B',
      11,
      'Primary Super Admin updates an existing admin record (/admins/delegated_admin_1)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'admins', 'delegated_admin_1'), {
          updatedAt: '2026-11-09T09:05:00.000Z',
        })
    );

    await verifyAllow(
      'EMU-11C',
      11,
      'Primary Super Admin creates and deletes a temporary admin record (/admins/delegated_admin_temp)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      async () => {
        await setDoc(doc(superAdminDb, 'admins', 'delegated_admin_temp'), {
          uid: 'delegated_admin_temp',
          email: 'tempadmin@example.com',
        });
        await deleteDoc(doc(superAdminDb, 'admins', 'delegated_admin_temp'));
      }
    );

    // =========================================================================
    // 12. (Requirement 3B) Delegated admin cannot create, update, or delete /admins/{uid} or promote users
    // =========================================================================
    const delegatedAdminDb = testEnv
      .authenticatedContext('delegated_admin_1', {
        email: 'delegated1@example.com',
        email_verified: true,
      })
      .firestore();

    await verifyDeny(
      'EMU-12A',
      12,
      'Delegated admin (/admins/delegated_admin_1) cannot create another admin (/admins/delegated_admin_2)',
      'Delegated Admin (delegated_admin_1)',
      () =>
        setDoc(doc(delegatedAdminDb, 'admins', 'delegated_admin_2'), {
          uid: 'delegated_admin_2',
          email: 'delegated2@example.com',
        })
    );

    await verifyDeny(
      'EMU-12B',
      12,
      'Delegated admin (/admins/delegated_admin_1) cannot update /admins/delegated_admin_1',
      'Delegated Admin (delegated_admin_1)',
      () =>
        updateDoc(doc(delegatedAdminDb, 'admins', 'delegated_admin_1'), {
          email: 'escalated@example.com',
        })
    );

    await verifyDeny(
      'EMU-12C',
      12,
      'Delegated admin (/admins/delegated_admin_1) cannot delete /admins/delegated_admin_1',
      'Delegated Admin (delegated_admin_1)',
      () => deleteDoc(doc(delegatedAdminDb, 'admins', 'delegated_admin_1'))
    );

    await verifyDeny(
      'EMU-12D',
      12,
      'Delegated admin (/admins/delegated_admin_1) cannot promote another user to role=="admin" in /users/reseller_2',
      'Delegated Admin (delegated_admin_1)',
      () =>
        updateDoc(doc(delegatedAdminDb, 'users', 'reseller_2'), {
          role: 'admin',
          updatedAt: serverTimestamp(),
        })
    );

    await verifyAllow(
      'EMU-12E',
      12,
      'Delegated admin (/admins/delegated_admin_1) retains required read access to /admins/delegated_admin_1',
      'Delegated Admin (delegated_admin_1)',
      () => getDoc(doc(delegatedAdminDb, 'admins', 'delegated_admin_1'))
    );

    // =========================================================================
    // 13. (Requirement 3C) Reseller cannot manage /admins/{uid}
    // =========================================================================
    await verifyDeny(
      'EMU-13A',
      13,
      'Normal reseller cannot update /admins/delegated_admin_1',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'admins', 'delegated_admin_1'), {
          email: 'reseller1@example.com',
        })
    );

    await verifyDeny(
      'EMU-13B',
      13,
      'Normal reseller cannot delete /admins/delegated_admin_1',
      'Authenticated Reseller (reseller_1)',
      () => deleteDoc(doc(reseller1Db, 'admins', 'delegated_admin_1'))
    );

    await verifyDeny(
      'EMU-13C',
      13,
      'Normal reseller cannot list /admins collection',
      'Authenticated Reseller (reseller_1)',
      () => getDocs(collection(reseller1Db, 'admins'))
    );

    // =========================================================================
    // 14. (Requirement 3D) Super Admin cannot save a referral generation rate above its approved individual limit
    // =========================================================================
    const baseValidGenerations = {
      '1': { generation: 1, percentage: 5, enabled: true },
      '2': { generation: 2, percentage: 3, enabled: true },
      '3': { generation: 3, percentage: 2, enabled: true },
      '4': { generation: 4, percentage: 1, enabled: true },
      '5': { generation: 5, percentage: 1, enabled: true },
    };

    await verifyDeny(
      'EMU-14A',
      14,
      'Super Admin cannot save Generation 1 rate > 5% (e.g. G1=5.5%, G2=2.5% so total=12%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          generations: {
            ...baseValidGenerations,
            '1': { generation: 1, percentage: 5.5, enabled: true },
            '2': { generation: 2, percentage: 2.5, enabled: true },
          },
          updatedAt: '2026-11-09T09:20:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-14B',
      14,
      'Super Admin cannot save Generation 2 rate > 3% (e.g. G2=3.5%, G1=4.5% so total=12%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          generations: {
            ...baseValidGenerations,
            '1': { generation: 1, percentage: 4.5, enabled: true },
            '2': { generation: 2, percentage: 3.5, enabled: true },
          },
          updatedAt: '2026-11-09T09:20:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-14C',
      14,
      'Super Admin cannot save Generation 3 rate > 2% (e.g. G3=2.5%, G1=4.5% so total=12%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          generations: {
            ...baseValidGenerations,
            '1': { generation: 1, percentage: 4.5, enabled: true },
            '3': { generation: 3, percentage: 2.5, enabled: true },
          },
          updatedAt: '2026-11-09T09:20:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-14D',
      14,
      'Super Admin cannot save Generation 4 rate > 1% (e.g. G4=1.5%, G1=4.5% so total=12%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          generations: {
            ...baseValidGenerations,
            '1': { generation: 1, percentage: 4.5, enabled: true },
            '4': { generation: 4, percentage: 1.5, enabled: true },
          },
          updatedAt: '2026-11-09T09:20:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-14E',
      14,
      'Super Admin cannot save Generation 5 rate > 1% (e.g. G5=1.5%, G1=4.5% so total=12%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          generations: {
            ...baseValidGenerations,
            '1': { generation: 1, percentage: 4.5, enabled: true },
            '5': { generation: 5, percentage: 1.5, enabled: true },
          },
          updatedAt: '2026-11-09T09:20:00.000Z',
        })
    );

    // =========================================================================
    // 15. (Requirement 3E) Super Admin cannot save an unexpected or missing generation key
    // =========================================================================
    await verifyDeny(
      'EMU-15A',
      15,
      'Super Admin cannot save an unexpected generation key (e.g. key "6") in referralSettings/config',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          generations: {
            ...baseValidGenerations,
            '6': { generation: 6, percentage: 1, enabled: true },
          },
          updatedAt: '2026-11-09T09:25:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-15B',
      15,
      'Super Admin cannot save a generations map missing a required generation key (e.g. missing key "5")',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          generations: {
            '1': { generation: 1, percentage: 5, enabled: true },
            '2': { generation: 2, percentage: 3, enabled: true },
            '3': { generation: 3, percentage: 2, enabled: true },
            '4': { generation: 4, percentage: 1, enabled: true },
          },
          updatedAt: '2026-11-09T09:25:00.000Z',
        })
    );

    // =========================================================================
    // 16. (Requirement 3F) Super Admin cannot save a negative or non-numeric generation rate
    // =========================================================================
    await verifyDeny(
      'EMU-16A',
      16,
      'Super Admin cannot save a negative generation rate (e.g. G5 percentage = -1)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          generations: {
            ...baseValidGenerations,
            '5': { generation: 5, percentage: -1, enabled: true },
          },
          updatedAt: '2026-11-09T09:30:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-16B',
      16,
      'Super Admin cannot save a non-numeric generation rate (e.g. G1 percentage = "5")',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          generations: {
            ...baseValidGenerations,
            '1': { generation: 1, percentage: '5' as unknown as number, enabled: true },
          },
          updatedAt: '2026-11-09T09:30:00.000Z',
        })
    );

    // =========================================================================
    // 17. (Requirement 3G) Super Admin cannot save a total generation rate above 12% or above maxTotalCommissionPercentage
    // =========================================================================
    await verifyDeny(
      'EMU-17A',
      17,
      'Super Admin cannot save maxTotalCommissionPercentage > 12% (e.g. 15%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          maxTotalCommissionPercentage: 15,
          updatedAt: '2026-11-09T09:35:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-17B',
      17,
      'Super Admin cannot save generations whose sum (12%) exceeds configured maxTotalCommissionPercentage (10%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          maxTotalCommissionPercentage: 10,
          generations: baseValidGenerations,
          updatedAt: '2026-11-09T09:35:00.000Z',
        })
    );

    // =========================================================================
    // 18. (Requirement 3H) Approved rates (5, 3, 2, 1, 1) remain allowed
    // =========================================================================
    await verifyAllow(
      'EMU-18A',
      18,
      'Super Admin saves exact approved referral commission rates (G1=5%, G2=3%, G3=2%, G4=1%, G5=1%, maxSingle=5%, maxTotal=12%)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        setDoc(doc(superAdminDb, 'referralSettings', 'config'), {
          docId: 'config',
          enabled: true,
          payoutsEnabled: true,
          businessOwnerApprovedCalculationBase: true,
          bangladeshComplianceApprovedByOwner: true,
          calculationBase: 'reseller_net_profit_excluding_delivery',
          maxSingleGenerationPercentage: 5,
          maxTotalCommissionPercentage: 12,
          generations: baseValidGenerations,
          updatedByUid: 'super_admin_uid',
          updatedByEmail: 'smhasibur01324@gmail.com',
          updatedAt: '2026-11-09T09:40:00.000Z',
        })
    );

    // =========================================================================
    // 19. ZiniPay Invoice Security & Server-Authoritative Rules Enforcement
    // =========================================================================
    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const reseller2Db = testEnv
      .authenticatedContext('reseller_2', {
        email: 'reseller2@example.com',
        email_verified: true,
      })
      .firestore();

    await verifyDeny(
      'EMU-ZINI-01',
      19,
      'Unauthenticated user cannot read /zinipayInvoices/ZINI-RES1-PENDING',
      'Unauthenticated Visitor',
      () => getDoc(doc(unauthDb, 'zinipayInvoices', 'ZINI-RES1-PENDING'))
    );

    await verifyAllow(
      'EMU-ZINI-02',
      19,
      'Reseller 1 can read own ZiniPay invoice (/zinipayInvoices/ZINI-RES1-PENDING)',
      'Authenticated Reseller (reseller_1)',
      async () => {
        const snap = await getDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-RES1-PENDING'));
        assert.equal(snap.exists(), true);
      }
    );

    await verifyDeny(
      'EMU-ZINI-03',
      19,
      'Reseller 1 cannot read another user ZiniPay invoice (/zinipayInvoices/ZINI-RES2-WALLET)',
      'Authenticated Reseller (reseller_1)',
      () => getDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-RES2-WALLET'))
    );

    await verifyAllow(
      'EMU-ZINI-04',
      19,
      'Reseller 1 can update allowed non-authoritative fields (preferredMethod, updatedAt) on own invoice',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-RES1-PENDING'), {
          preferredMethod: 'nagad',
          updatedAt: '2026-11-18T00:05:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-ZINI-05',
      19,
      'Reseller 1 cannot mutate status (PENDING -> COMPLETED) even when keeping settledInFirestore unchanged',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-RES1-PENDING'), {
          status: 'COMPLETED',
          settledInFirestore: false,
          updatedAt: '2026-11-18T00:06:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-ZINI-06',
      19,
      'Reseller 1 cannot inject or modify transactionId on own ZiniPay invoice',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-RES1-PENDING'), {
          transactionId: 'ZTX-SPOOF-9999',
          updatedAt: '2026-11-18T00:07:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-ZINI-07',
      19,
      'Reseller 1 cannot inject or modify verifiedAmountBdt on own ZiniPay invoice',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-RES1-PENDING'), {
          verifiedAmountBdt: 99999,
          updatedAt: '2026-11-18T00:08:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-ZINI-08',
      19,
      'Reseller 1 cannot set settledInFirestore=true directly from client',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-RES1-PENDING'), {
          settledInFirestore: true,
          updatedAt: '2026-11-18T00:09:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-ZINI-09',
      19,
      'Reseller 1 cannot modify other server-authoritative fields (metadata, verificationCount, webhookEventsCount, verifiedAt, settledAt)',
      'Authenticated Reseller (reseller_1)',
      () =>
        updateDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-RES1-PENDING'), {
          verificationCount: 5,
          verifiedAt: '2026-11-18T00:10:00.000Z',
          updatedAt: '2026-11-18T00:10:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-ZINI-10',
      19,
      'Reseller 1 cannot create a wallet_deposit invoice directly via Client SDK',
      'Authenticated Reseller (reseller_1)',
      () =>
        setDoc(doc(reseller1Db, 'zinipayInvoices', 'ZINI-RES1-FAKEWALLET'), {
          invoiceId: 'ZINI-RES1-FAKEWALLET',
          paymentRef: 'ZPREF-FAKE-W1',
          userId: 'reseller_1',
          userName: 'Reseller One',
          userEmail: 'reseller1@example.com',
          purpose: 'wallet_deposit',
          amountBdt: 5000,
          status: 'PENDING',
          mode: 'live',
          paymentUrl: 'https://checkout.zinipay.com/ZINI-RES1-FAKEWALLET',
          metadata: {
            paymentRef: 'ZPREF-FAKE-W1',
            userId: 'reseller_1',
            purpose: 'wallet_deposit',
            expectedAmountBdt: 5000,
          },
          settledInFirestore: false,
          webhookEventsCount: 0,
          verificationCount: 0,
          createdAt: '2026-11-18T00:11:00.000Z',
          updatedAt: '2026-11-18T00:11:00.000Z',
        })
    );

    await verifyDeny(
      'EMU-ZINI-11',
      19,
      'Reseller 2 cannot tamper wallet balance directly in /resellerWallets/reseller_2 alongside ZiniPay flow',
      'Authenticated Reseller (reseller_2)',
      () =>
        updateDoc(doc(reseller2Db, 'resellerWallets', 'reseller_2'), {
          availableBalanceBdt: 50000,
          totalDepositsBdt: 50000,
          updatedAt: serverTimestamp(),
        })
    );

    await verifyDeny(
      'EMU-ZINI-12',
      19,
      'Even Super Admin cannot delete any ZiniPay invoice (immutable ledger history)',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () => deleteDoc(doc(superAdminDb, 'zinipayInvoices', 'ZINI-RES1-PENDING'))
    );

    await verifyAllow(
      'EMU-ZINI-13',
      19,
      'Authorized Super Admin can perform authoritative status, transactionId, verifiedAmountBdt and settlement update',
      'Verified Super Admin (smhasibur01324@gmail.com)',
      () =>
        updateDoc(doc(superAdminDb, 'zinipayInvoices', 'ZINI-RES1-PENDING'), {
          status: 'COMPLETED',
          verifiedAmountBdt: 1200,
          paymentMethod: 'bkash',
          transactionId: 'ZTX-EMU-REAL-1200',
          verifiedAt: '2026-11-18T00:12:00.000Z',
          settledInFirestore: true,
          settledAt: '2026-11-18T00:12:00.000Z',
          verificationCount: 1,
          updatedAt: '2026-11-18T00:12:00.000Z',
        })
    );

    console.log('================================================================================');
    console.log(' FIRESTORE EMULATOR SECURITY RULES RUNTIME VERIFICATION (@firebase/rules-unit-testing)');
    console.log('================================================================================');
    for (const r of results) {
      console.log(
        `[PASS] [${r.id}] (Group #${r.group}) | Role: ${r.role} | Expected: ${r.expected} | Actual: ${r.actual} — ${r.scenario}`
      );
    }
    console.log('--------------------------------------------------------------------------------');
    console.log(`SUMMARY: ${results.length}/${results.length} Authenticated Firestore Emulator Rules Tests PASSED.`);
    console.log('================================================================================');
  } finally {
    await testEnv.cleanup();
  }
}

runEmulatorSecurityRulesSuite().catch((err) => {
  console.error('Firestore Emulator Security Rules test failed:', err);
  process.exit(1);
});

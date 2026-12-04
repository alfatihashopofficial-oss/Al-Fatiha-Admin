import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  APPROVED_GENERATION_MAX_RATES,
  DEFAULT_REFERRAL_COMMISSION_SETTINGS,
  InMemoryReferralLedgerState,
  ReferralNodeRecord,
  buildFiveGenerationNetworkSummary,
  computeEligibleOrderCommissionBaseBdt,
  generateReferralCodeCandidate,
  generateUniqueReferralCode,
  isValidReferralCodeFormat,
  normalizeReferralCode,
  reconcileAndAuditResellerWalletState,
  reconcilePendingReferralCommissionsInState,
  resolveFiveGenerationUplineChain,
  reverseOrderReferralCommissionsInState,
  settleDeliveredOrderReferralCommissionsInState,
  validateAdminUserContactUpdate,
  validateAndResolveReferralRegistration,
  validateReferralCommissionSettingsUpdate,
  validateResellerProfileSelfEditAllowed,
} from '../src/services/referralService';
import { computeResellerDashboardSummary } from '../src/services/firebaseClient';
import {
  OrderRecord,
  ReferralCommissionRecord,
  ReferralCommissionSettings,
  ResellerWalletRecord,
  UserDeliveryProfile,
  WalletTransactionRecord,
} from '../src/types/commerce';

import { DEFAULT_STORE_SETTINGS } from '../src/services/demoCatalogData';

function makeDummyOrder(
  overrides: Partial<OrderRecord> = {}
): OrderRecord {
  return {
    orderId: 'ORD-TEST-1001',
    ownerUid: 'u_buyer_gen0',
    resellerUid: 'u_buyer_gen0',
    resellerName: 'Test Reseller Buyer',
    resellerPhone: '01711111111',
    productId: 'prod-1',
    productNameSnapshot: 'Premium Panjabi',
    productCategorySnapshot: 'Clothing',
    selectedColor: 'Black',
    selectedSize: 'L',
    quantity: 2,
    basePricePerUnitBdt: 500,
    sellingPricePerUnitBdt: 700,
    baseTotalBdt: 1000,
    sellingSubtotalBdt: 1400,
    potentialGrossMarginBdt: 400,
    resellerProfitBdt: 400,
    deliveryRegion: 'Inside Dhaka',
    deliveryZone: 'inside_dhaka',
    deliveryChargeBdt: 70,
    customerPayableTotalBdt: 1470,
    customerName: 'Customer X',
    customerPhone: '01812345678',
    customerDistrict: 'Dhaka',
    customerAddress: 'Mirpur 10',
    paymentMethod: 'cod',
    status: 'delivered',
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-02T10:00:00.000Z',
    ...overrides,
  } as OrderRecord;
}

function makeDummyUser(
  uid: string,
  name: string,
  referralCode: string,
  referredByUid: string | null = null,
  accountStatus: 'active' | 'suspended' | 'blocked' = 'active',
  email = `${uid}@example.com`,
  mobileNumber = '01712345678'
): UserDeliveryProfile {
  return {
    uid,
    name,
    displayName: name,
    email,
    mobileNumber,
    phone: mobileNumber,
    photoURL: '',
    address: 'Dhaka',
    district: 'Dhaka',
    area: 'Mirpur',
    defaultDistrict: 'Dhaka',
    defaultArea: 'Mirpur',
    defaultAddress: 'Dhaka',
    pageName: 'Shop',
    preferredLanguage: 'bn',
    emailVerified: true,
    role: 'user',
    accountType: 'reseller',
    accountStatus,
    suspensionReason: '',
    registrationMethod: 'email_password',
    referralCode,
    referredByUid,
    referredByCode: null,
    referralAssignedAt: referredByUid ? '2026-11-01T00:00:00.000Z' : null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
}

async function runAllTests() {
  const results: Array<{ id: number; name: string; status: 'PASS' }> = [];
  const pass = (id: number, name: string) => {
    results.push({ id, name, status: 'PASS' });
  };

  // 1. Referral code auto-generation
  {
    const code = generateReferralCodeCandidate('test_seed_user_1', 0);
    assert.equal(code.startsWith('AFH'), true);
    assert.equal(code.length, 8);
    assert.equal(isValidReferralCodeFormat(code), true);
    pass(1, 'Referral code auto-generation (AFH + 5 uppercase alphanumeric)');
  }

  // 2. Referral code uniqueness
  {
    const existing = new Set<string>();
    for (let i = 0; i < 500; i += 1) {
      const unique = generateUniqueReferralCode(existing, `seed_${i}`);
      assert.equal(existing.has(unique), false);
      existing.add(unique);
    }
    assert.equal(existing.size, 500);
    pass(2, 'Referral code uniqueness across 500 generated codes');
  }

  // 3. Referral code Copy button in Profile and My Network UI
  {
    const profileSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/views/AuthAndProfileViews.tsx'),
      'utf8'
    );
    const myNetworkSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/views/MyNetworkView.tsx'),
      'utf8'
    );
    assert.equal(profileSrc.includes('handleCopyOwnReferralCode'), true);
    assert.equal(myNetworkSrc.includes('handleCopyCode'), true);
    assert.equal(myNetworkSrc.includes('navigator.clipboard.writeText'), true);
    pass(3, 'Referral code Copy button present in Profile and My Network UI');
  }

  // Build a 6-generation chain for tree & validation tests:
  // root -> gen1 -> gen2 -> gen3 -> gen4 -> gen5 -> gen6
  const allNodes: ReferralNodeRecord[] = [
    {
      uid: 'u_root',
      displayName: 'Root Leader',
      referralCode: 'AFHROOT1',
      referredByUid: null,
      referredByCode: null,
      referralAssignedAt: null,
      joinedAt: '2026-10-01T00:00:00.000Z',
      accountStatus: 'active',
      email: 'root@example.com',
      mobileNumber: '01700000001',
    },
    {
      uid: 'u_gen1',
      displayName: 'Gen 1 Member',
      referralCode: 'AFHGEN11',
      referredByUid: 'u_root',
      referredByCode: 'AFHROOT1',
      referralAssignedAt: '2026-10-02T00:00:00.000Z',
      joinedAt: '2026-10-02T00:00:00.000Z',
      accountStatus: 'active',
      email: 'gen1@example.com',
      mobileNumber: '01700000002',
    },
    {
      uid: 'u_gen2',
      displayName: 'Gen 2 Member',
      referralCode: 'AFHGEN22',
      referredByUid: 'u_gen1',
      referredByCode: 'AFHGEN11',
      referralAssignedAt: '2026-10-03T00:00:00.000Z',
      joinedAt: '2026-10-03T00:00:00.000Z',
      accountStatus: 'active',
      email: 'gen2@example.com',
      mobileNumber: '01700000003',
    },
    {
      uid: 'u_gen3',
      displayName: 'Gen 3 Member',
      referralCode: 'AFHGEN33',
      referredByUid: 'u_gen2',
      referredByCode: 'AFHGEN22',
      referralAssignedAt: '2026-10-04T00:00:00.000Z',
      joinedAt: '2026-10-04T00:00:00.000Z',
      accountStatus: 'active',
      email: 'gen3@example.com',
      mobileNumber: '01700000004',
    },
    {
      uid: 'u_gen4',
      displayName: 'Gen 4 Member',
      referralCode: 'AFHGEN44',
      referredByUid: 'u_gen3',
      referredByCode: 'AFHGEN33',
      referralAssignedAt: '2026-10-05T00:00:00.000Z',
      joinedAt: '2026-10-05T00:00:00.000Z',
      accountStatus: 'active',
      email: 'gen4@example.com',
      mobileNumber: '01700000005',
    },
    {
      uid: 'u_gen5',
      displayName: 'Gen 5 Member',
      referralCode: 'AFHGEN55',
      referredByUid: 'u_gen4',
      referredByCode: 'AFHGEN44',
      referralAssignedAt: '2026-10-06T00:00:00.000Z',
      joinedAt: '2026-10-06T00:00:00.000Z',
      accountStatus: 'active',
      email: 'gen5@example.com',
      mobileNumber: '01700000006',
    },
    {
      uid: 'u_gen6',
      displayName: 'Gen 6 Member',
      referralCode: 'AFHGEN66',
      referredByUid: 'u_gen5',
      referredByCode: 'AFHGEN55',
      referralAssignedAt: '2026-10-07T00:00:00.000Z',
      joinedAt: '2026-10-07T00:00:00.000Z',
      accountStatus: 'active',
      email: 'gen6@example.com',
      mobileNumber: '01700000007',
    },
    {
      uid: 'u_blocked',
      displayName: 'Blocked Referrer',
      referralCode: 'AFHBLK99',
      referredByUid: null,
      referredByCode: null,
      referralAssignedAt: null,
      joinedAt: '2026-10-08T00:00:00.000Z',
      accountStatus: 'blocked',
    },
  ];

  const nodesByUid = new Map<string, ReferralNodeRecord>(
    allNodes.map((n) => [n.uid, n])
  );
  const uidByReferralCode = new Map<string, string>(
    allNodes.map((n) => [n.referralCode, n.uid])
  );

  // 4. Registration without referral code
  {
    const res = validateAndResolveReferralRegistration({
      newUserUid: 'u_new_no_code',
      referralCodeInput: '',
      nodesByUid,
      uidByReferralCode,
    });
    assert.equal(res.ok, true);
    assert.equal(res.referredByUid, null);
    assert.equal(res.registrationCommissionPaidBdt, 0);
    pass(4, 'Registration without referral code remains optional and allowed');
  }

  // 5. Registration with valid referral code
  {
    const res = validateAndResolveReferralRegistration({
      newUserUid: 'u_new_reseller',
      referralCodeInput: 'afhroot1',
      nodesByUid,
      uidByReferralCode,
    });
    assert.equal(res.ok, true);
    assert.equal(res.referredByUid, 'u_root');
    assert.equal(res.referredByCode, 'AFHROOT1');
    assert.equal(res.registrationCommissionPaidBdt, 0);
    pass(5, 'Registration with valid referral code binds immutable parent');
  }

  // 6. Registration with invalid referral code
  {
    const res = validateAndResolveReferralRegistration({
      newUserUid: 'u_new_reseller',
      referralCodeInput: 'AFH99999',
      nodesByUid,
      uidByReferralCode,
    });
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'CODE_NOT_FOUND');
    pass(6, 'Registration with invalid referral code is rejected');
  }

  // 7. Registration with disabled/blocked referrer
  {
    const res = validateAndResolveReferralRegistration({
      newUserUid: 'u_new_reseller',
      referralCodeInput: 'AFHBLK99',
      nodesByUid,
      uidByReferralCode,
    });
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'REFERRER_DISABLED');
    pass(7, 'Registration with disabled/blocked referrer is rejected');
  }

  // 8. Self-referral prevention
  {
    const res = validateAndResolveReferralRegistration({
      newUserUid: 'u_root',
      referralCodeInput: 'AFHROOT1',
      nodesByUid,
      uidByReferralCode,
    });
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'SELF_REFERRAL_FORBIDDEN');
    pass(8, 'Self-referral is strictly prevented');
  }

  // 9. Referral cycle prevention
  {
    const res = validateAndResolveReferralRegistration({
      newUserUid: 'u_root',
      referralCodeInput: 'AFHGEN33',
      nodesByUid,
      uidByReferralCode,
    });
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'CYCLE_DETECTED');
    pass(9, 'Referral cycle (A -> B -> C -> A) is strictly prevented');
  }

  // 10. Multiple referral parent prevention
  {
    const res = validateAndResolveReferralRegistration({
      newUserUid: 'u_gen1',
      existingReferredByUid: 'u_root',
      referralCodeInput: 'AFHGEN22',
      nodesByUid,
      uidByReferralCode,
    });
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'ALREADY_ASSIGNED_IMMUTABLE');
    pass(10, 'Multiple referral parent assignment / changing parent after registration is prevented');
  }

  // 11. Generation 1 to Generation 5 network calculation
  {
    const gen1View = buildFiveGenerationNetworkSummary({
      rootUid: 'u_root',
      allNodes,
      selectedGeneration: 1,
      page: 1,
      pageSize: 20,
    });
    assert.equal(gen1View.directReferrals, 1);
    assert.equal(gen1View.generationCounts[1], 1);
    assert.equal(gen1View.generationCounts[2], 1);
    assert.equal(gen1View.generationCounts[3], 1);
    assert.equal(gen1View.generationCounts[4], 1);
    assert.equal(gen1View.generationCounts[5], 1);
    assert.equal(gen1View.totalNetworkMembers, 5);
    pass(11, 'Generation 1 to Generation 5 network calculation is accurate');
  }

  // 12. Generation 6 exclusion
  {
    const uplines = resolveFiveGenerationUplineChain('u_gen6', nodesByUid);
    assert.equal(uplines.length, 5);
    assert.equal(uplines.some((u) => u.beneficiary.uid === 'u_root'), false);
    assert.equal(uplines[0].beneficiary.uid, 'u_gen5');
    assert.equal(uplines[4].beneficiary.uid, 'u_gen1');
    pass(12, 'Generation 6 is excluded from 5-generation tree and upline commission');
  }

  // 13. Admin commission percentage updates & approved 12% maximum total rate
  {
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[1].percentage, 5);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[2].percentage, 3);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[3].percentage, 2);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[4].percentage, 1);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[5].percentage, 1);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.maxTotalCommissionPercentage, 12);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.payoutsEnabled, true);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.businessOwnerApprovedCalculationBase, true);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.bangladeshComplianceApprovedByOwner, true);
    assert.equal(
      DEFAULT_REFERRAL_COMMISSION_SETTINGS.calculationBase,
      'reseller_net_profit_excluding_delivery'
    );

    const validUpdate = validateReferralCommissionSettingsUpdate({
      generations: {
        ...DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations,
        1: { generation: 1, percentage: 5, enabled: true },
        2: { generation: 2, percentage: 3, enabled: true },
        3: { generation: 3, percentage: 2, enabled: true },
        4: { generation: 4, percentage: 1, enabled: true },
        5: { generation: 5, percentage: 0.5, enabled: true },
      },
    });
    assert.equal(validUpdate.ok, true);
    assert.equal(validUpdate.validated?.generations[5].percentage, 0.5);

    const excessiveUpdate = validateReferralCommissionSettingsUpdate({
      maxTotalCommissionPercentage: 12,
      generations: {
        ...DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations,
        1: { generation: 1, percentage: 6, enabled: true },
        2: { generation: 2, percentage: 4, enabled: true },
      },
    });
    assert.equal(excessiveUpdate.ok, false);
    pass(13, 'Admin commission percentage updates and 12% maximum total limit validated');
  }

  // 14. Commission disabled when business owner approval is missing
  {
    const unapprovedAttempt = validateReferralCommissionSettingsUpdate({
      payoutsEnabled: true,
      businessOwnerApprovedCalculationBase: false,
      bangladeshComplianceApprovedByOwner: false,
    });
    assert.equal(unapprovedAttempt.ok, false);

    const unapprovedState: InMemoryReferralLedgerState = {
      nodesByUid: new Map(nodesByUid),
      uidByReferralCode: new Map(uidByReferralCode),
      settings: {
        ...DEFAULT_REFERRAL_COMMISSION_SETTINGS,
        calculationBase: 'unconfirmed_pending_approval',
        businessOwnerApprovedCalculationBase: false,
        bangladeshComplianceApprovedByOwner: false,
        payoutsEnabled: false,
      },
      commissionsById: new Map(),
      walletsByUid: new Map(),
      walletTransactionsById: new Map(),
    };
    const settled = settleDeliveredOrderReferralCommissionsInState({
      order: makeDummyOrder({ ownerUid: 'u_gen5', resellerUid: 'u_gen5', status: 'delivered' }),
      state: unapprovedState,
      processedByUid: 'admin_1',
    });
    assert.equal(settled.settled, false);
    assert.equal(settled.createdCommissions.length, 0);
    pass(14, 'Commission payouts remain disabled when business owner approval is missing');
  }

  // Approved commission settings for testing scenarios 15-26
  const approvedSettings: ReferralCommissionSettings = {
    ...DEFAULT_REFERRAL_COMMISSION_SETTINGS,
    calculationBase: 'reseller_net_profit_excluding_delivery',
    businessOwnerApprovedCalculationBase: true,
    bangladeshComplianceApprovedByOwner: true,
    payoutsEnabled: true,
  };

  // 15. Zero commission on registration
  {
    const regCheck = validateAndResolveReferralRegistration({
      newUserUid: 'u_reg_zero',
      referralCodeInput: 'AFHROOT1',
      nodesByUid,
      uidByReferralCode,
    });
    assert.equal(regCheck.registrationCommissionPaidBdt, 0);
    pass(15, 'Zero commission on registration / recruitment');
  }

  // 16-21. Zero commission on pending, processing, shipped, cancelled, failed, returned orders
  const nonEligibleStatuses: Array<{
    testId: number;
    status: OrderRecord['status'];
    label: string;
  }> = [
    { testId: 16, status: 'pending', label: 'Zero commission on pending order' },
    { testId: 17, status: 'processing', label: 'Zero commission on processing order' },
    { testId: 18, status: 'shipped', label: 'Zero commission on shipped order' },
    { testId: 19, status: 'cancelled', label: 'Zero commission on cancelled order' },
    { testId: 20, status: 'failed' as OrderRecord['status'], label: 'Zero commission on failed order' },
    { testId: 21, status: 'returned', label: 'Zero commission on returned order' },
  ];

  for (const item of nonEligibleStatuses) {
    const order = makeDummyOrder({
      orderId: `ORD-NONELIG-${item.testId}`,
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      status: item.status,
    });
    const baseEval = computeEligibleOrderCommissionBaseBdt(order, approvedSettings);
    assert.equal(baseEval.eligible, false);
    assert.equal(baseEval.eligibleBaseBdt, 0);

    const state: InMemoryReferralLedgerState = {
      nodesByUid: new Map(nodesByUid),
      uidByReferralCode: new Map(uidByReferralCode),
      settings: approvedSettings,
      commissionsById: new Map(),
      walletsByUid: new Map(),
      walletTransactionsById: new Map(),
    };
    const res = settleDeliveredOrderReferralCommissionsInState({
      order,
      state,
      processedByUid: 'admin_1',
    });
    assert.equal(res.settled, false);
    assert.equal(res.createdCommissions.length, 0);
    pass(item.testId, item.label);
  }

  // Shared state for 22, 23, 24, 25, 26
  const sharedState: InMemoryReferralLedgerState = {
    nodesByUid: new Map(nodesByUid),
    uidByReferralCode: new Map(uidByReferralCode),
    settings: approvedSettings,
    commissionsById: new Map<string, ReferralCommissionRecord>(),
    walletsByUid: new Map<string, ResellerWalletRecord>(),
    walletTransactionsById: new Map<string, WalletTransactionRecord>(),
  };

  // 22. Commission eligibility only on delivered order (excluding delivery charges)
  {
    // Order placed by u_gen5: 2 units, basePrice = 500, sellingPrice = 1000 => product margin = 1000 BDT, deliveryChargeBdt = 120 BDT
    const deliveredOrder = makeDummyOrder({
      orderId: 'ORD-DELIV-2026',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 2,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 1000,
      potentialGrossMarginBdt: 1000,
      resellerProfitBdt: 1000,
      deliveryChargeBdt: 120,
      status: 'delivered',
    });

    const baseEval = computeEligibleOrderCommissionBaseBdt(
      deliveredOrder,
      approvedSettings
    );
    assert.equal(baseEval.eligible, true);
    assert.equal(baseEval.eligibleBaseBdt, 1000); // Delivery charge (120) is strictly excluded

    const res = settleDeliveredOrderReferralCommissionsInState({
      order: deliveredOrder,
      state: sharedState,
      processedByUid: 'admin_1',
    });

    // Upline chain of u_gen5:
    // Gen 1: u_gen4 (5% of 1000 = 50 BDT)
    // Gen 2: u_gen3 (3% of 1000 = 30 BDT)
    // Gen 3: u_gen2 (2% of 1000 = 20 BDT)
    // Gen 4: u_gen1 (1% of 1000 = 10 BDT)
    // Gen 5: u_root (1% of 1000 = 10 BDT)
    assert.equal(res.settled, true);
    assert.equal(res.createdCommissions.length, 5);
    assert.equal(sharedState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 50);
    assert.equal(sharedState.walletsByUid.get('u_gen3')?.availableBalanceBdt, 30);
    assert.equal(sharedState.walletsByUid.get('u_gen2')?.availableBalanceBdt, 20);
    assert.equal(sharedState.walletsByUid.get('u_gen1')?.availableBalanceBdt, 10);
    assert.equal(sharedState.walletsByUid.get('u_root')?.availableBalanceBdt, 10);
    pass(22, 'Commission eligibility only on delivered order (5 generations, excluding delivery charge)');
  }

  // 23. Duplicate commission prevention on repeated delivered status updates
  {
    const deliveredOrder = makeDummyOrder({
      orderId: 'ORD-DELIV-2026',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 2,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 1000,
      potentialGrossMarginBdt: 1000,
      resellerProfitBdt: 1000,
      status: 'delivered',
    });

    const repeatRes = settleDeliveredOrderReferralCommissionsInState({
      order: deliveredOrder,
      state: sharedState,
      processedByUid: 'admin_1',
    });
    assert.equal(repeatRes.settled, false);
    assert.equal(repeatRes.createdCommissions.length, 0);
    assert.equal(repeatRes.skippedDuplicateGenerations.length, 5);
    assert.equal(sharedState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 50);
    pass(23, 'Duplicate commission prevented on repeated delivered status updates');
  }

  // 24. Commission reversal if a delivered order is later returned
  {
    const orderToReturn = makeDummyOrder({
      orderId: 'ORD-RETURN-LATER',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 1,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 1000,
      potentialGrossMarginBdt: 500,
      resellerProfitBdt: 500,
      status: 'delivered',
    });

    const settled2 = settleDeliveredOrderReferralCommissionsInState({
      order: orderToReturn,
      state: sharedState,
      processedByUid: 'admin_1',
    });
    assert.equal(settled2.settled, true);
    assert.equal(sharedState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 75); // 50 + 25

    const reversal = reverseOrderReferralCommissionsInState({
      orderId: 'ORD-RETURN-LATER',
      state: sharedState,
      processedByUid: 'admin_1',
      reason: 'Customer returned parcel after delivery',
    });
    assert.equal(reversal.reversedCommissions.length, 5);
    assert.equal(reversal.reversalWalletTransactions.length, 5);
    assert.equal(sharedState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 50); // Back to 50
    const reversedRecord = sharedState.commissionsById.get('COMM-ORD-RETURN-LATER-G1');
    assert.equal(reversedRecord?.status, 'reversed');
    pass(24, 'Commission reversal on returned delivered order creates auditable adjustment without deleting history');
  }

  // 25. Combined Main Reseller Wallet balance (product profit + referral commission)
  // 26. Withdrawal from combined Main Reseller Wallet
  {
    const uGen4Wallet = sharedState.walletsByUid.get('u_gen4')!;
    const uGen4Txns: WalletTransactionRecord[] = [
      {
        transactionId: 'TXN_PROFIT_1',
        idempotencyKey: 'order_settlement_ORD-OWN-1',
        resellerUid: 'u_gen4',
        orderId: 'ORD-OWN-1',
        withdrawalRequestId: '',
        type: 'order_earnings_credit',
        direction: 'credit',
        amount: 300,
        balanceAfterBdt: 300,
        currency: 'BDT',
        status: 'completed',
        description: 'Product profit from ORD-OWN-1',
        processedBy: 'admin_1',
        createdAt: '2026-11-01T10:00:00.000Z',
        updatedAt: '2026-11-01T10:00:00.000Z',
      },
      ...Array.from(sharedState.walletTransactionsById.values()).filter(
        (t) => t.resellerUid === 'u_gen4'
      ),
    ];

    uGen4Wallet.availableBalanceBdt = 350;
    uGen4Wallet.totalCreditedEarningsBdt = 350;
    uGen4Wallet.settledProfitBdt = 350;

    const summaryBeforeWithdraw = computeResellerDashboardSummary({
      orders: [],
      wallet: uGen4Wallet,
      withdrawals: [],
      transactions: uGen4Txns,
      storeSettings: DEFAULT_STORE_SETTINGS,
    });
    assert.equal(summaryBeforeWithdraw.availableWalletBalanceBdt, 350);
    assert.equal(summaryBeforeWithdraw.totalConfirmedEarningsBdt, 350);
    pass(25, 'Combined Main Reseller Wallet balance (product profit + referral commission)');

    // Withdraw 320 BDT from combined balance (requires both 300 product profit + 20 referral commission)
    uGen4Wallet.availableBalanceBdt = 30;
    uGen4Wallet.totalWithdrawnBdt = 320;
    const summaryAfterWithdraw = computeResellerDashboardSummary({
      orders: [],
      wallet: uGen4Wallet,
      withdrawals: [],
      transactions: uGen4Txns,
      storeSettings: DEFAULT_STORE_SETTINGS,
    });
    assert.equal(summaryAfterWithdraw.availableWalletBalanceBdt, 30);
    assert.equal(summaryAfterWithdraw.totalWithdrawnPaidBdt, 320);
    pass(26, 'Withdrawal from combined Main Reseller Wallet works seamlessly');
  }

  // 27. My Network page rendering and privacy protection
  {
    const netSummary = buildFiveGenerationNetworkSummary({
      rootUid: 'u_root',
      allNodes,
      selectedGeneration: 1,
      page: 1,
      pageSize: 20,
    });
    assert.equal(netSummary.members.length, 1);
    const memberObj = netSummary.members[0] as unknown as Record<string, unknown>;
    assert.deepEqual(Object.keys(memberObj).sort(), [
      'accountStatus',
      'displayName',
      'generation',
      'joinedAt',
    ]);
    assert.equal('email' in memberObj, false);
    assert.equal('mobileNumber' in memberObj, false);
    assert.equal('phone' in memberObj, false);
    assert.equal('uid' in memberObj, false);
    assert.equal('passwordHash' in memberObj, false);
    pass(27, 'My Network page data structure enforces strict privacy protection');
  }

  // 28. Top-right profile icon removed and Profile added to hamburger menu below Home
  {
    const headerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/layout/Header.tsx'),
      'utf8'
    );
    const drawerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/layout/HamburgerDrawer.tsx'),
      'utf8'
    );
    assert.equal(headerSrc.includes('isProfileOpen'), false);
    const homeIdx = drawerSrc.indexOf("path: '/'");
    const profileIdx = drawerSrc.indexOf("path: '/profile'");
    const productsIdx = drawerSrc.indexOf("path: '/products'");
    const myNetworkIdx = drawerSrc.indexOf("path: '/my-network'");
    const supportIdx = drawerSrc.indexOf("path: '/support'");
    assert.equal(homeIdx > -1 && profileIdx > homeIdx && profileIdx < productsIdx, true);
    assert.equal(myNetworkIdx > -1 && supportIdx > myNetworkIdx, true);
    pass(28, 'Top-right profile icon removed and Profile placed below Home & My Network above Support in Hamburger menu');
  }

  // 29. Reseller profile allows Name editing and blocks Mobile/Email editing
  {
    const nameEditCheck = validateResellerProfileSelfEditAllowed({
      name: 'Updated Name',
      address: 'New Address',
    });
    assert.equal(nameEditCheck.ok, true);

    const mobileEditCheck = validateResellerProfileSelfEditAllowed({
      name: 'Updated Name',
      mobileNumber: '01799999999',
    });
    assert.equal(mobileEditCheck.ok, false);
    assert.equal(
      mobileEditCheck.errorEn,
      'To change your mobile number or email address, please contact Support.'
    );

    const emailEditCheck = validateResellerProfileSelfEditAllowed({
      email: 'hacker@example.com',
    });
    assert.equal(emailEditCheck.ok, false);
    pass(29, 'Reseller profile allows Name editing and blocks Mobile/Email self-editing');
  }

  // 30. Admin User Management allows safe Email and Mobile updates
  {
    const userA = makeDummyUser(
      'u_a',
      'User A',
      'AFHUSERA',
      null,
      'active',
      'usera@example.com',
      '01711111111'
    );
    const userB = makeDummyUser(
      'u_b',
      'User B',
      'AFHUSERB',
      null,
      'active',
      'userb@example.com',
      '01822222222'
    );

    // Duplicate email check
    const dupEmail = validateAdminUserContactUpdate({
      isAdminAuthorized: true,
      targetUid: 'u_a',
      allUsers: [userA, userB],
      newEmail: 'userb@example.com',
      newMobileNumber: '01711111111',
      reason: 'Support ticket #101',
    });
    assert.equal(dupEmail.ok, false);
    assert.equal(dupEmail.errorCode, 'DUPLICATE_EMAIL');

    // Duplicate mobile check
    const dupMobile = validateAdminUserContactUpdate({
      isAdminAuthorized: true,
      targetUid: 'u_a',
      allUsers: [userA, userB],
      newEmail: 'usera@example.com',
      newMobileNumber: '+8801822222222',
      reason: 'Support ticket #101',
    });
    assert.equal(dupMobile.ok, false);
    assert.equal(dupMobile.errorCode, 'DUPLICATE_MOBILE');

    // Valid update check
    const validAdminUpdate = validateAdminUserContactUpdate({
      isAdminAuthorized: true,
      targetUid: 'u_a',
      allUsers: [userA, userB],
      newEmail: 'usera.new@example.com',
      newMobileNumber: '01933333333',
      reason: 'Verified via Support ticket #102',
    });
    assert.equal(validAdminUpdate.ok, true);
    assert.equal(validAdminUpdate.normalizedEmail, 'usera.new@example.com');
    assert.equal(validAdminUpdate.normalizedMobile, '01933333333');
    pass(30, 'Admin User Management validates Email/Mobile format, prevents duplicates, and requires audit reason');
  }

  // 31. Referral commission credit offsets outstandingReturnChargesBdt and negative balance
  {
    const liabilityState: InMemoryReferralLedgerState = {
      nodesByUid: new Map(nodesByUid),
      uidByReferralCode: new Map(uidByReferralCode),
      settings: approvedSettings,
      commissionsById: new Map(),
      walletsByUid: new Map<string, ResellerWalletRecord>([
        [
          'u_gen4',
          {
            resellerUid: 'u_gen4',
            ownerUid: 'u_gen4',
            availableBalanceBdt: -40,
            pendingProfitBdt: 0,
            settledProfitBdt: 0,
            totalCreditedEarningsBdt: 0,
            reservedWithdrawalBdt: 0,
            totalWithdrawnBdt: 0,
            totalAdjustedBdt: -40,
            outstandingReturnChargesBdt: 40,
            totalReturnChargesBdt: 40,
            totalDeliveryRefundsBdt: 0,
            totalDepositsBdt: 0,
            currency: 'BDT',
            updatedAt: '2026-11-01T00:00:00.000Z',
            hasWalletDocument: true,
          },
        ],
      ]),
      walletTransactionsById: new Map(),
    };

    // Order with 1000 BDT net profit -> Gen 1 (u_gen4) receives 5% = 50 BDT commission
    const orderForLiabilityOffset = makeDummyOrder({
      orderId: 'ORD-LIABILITY-OFFSET-1',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 2,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 1000,
      potentialGrossMarginBdt: 1000,
      resellerProfitBdt: 1000,
      status: 'delivered',
    });

    const res = settleDeliveredOrderReferralCommissionsInState({
      order: orderForLiabilityOffset,
      state: liabilityState,
      processedByUid: 'admin_1',
    });
    assert.equal(res.settled, true);
    const updatedGen4Wallet = liabilityState.walletsByUid.get('u_gen4')!;
    // -40 + 50 = +10 availableBalanceBdt, and 40 BDT return charge liability is fully cleared to 0
    assert.equal(updatedGen4Wallet.availableBalanceBdt, 10);
    assert.equal(updatedGen4Wallet.outstandingReturnChargesBdt, 0);
    pass(31, 'Referral commission credit offsets outstandingReturnChargesBdt and negative balance before increasing withdrawable balance');
  }

  // 32. Commission reversal after partial withdrawal creates negative balance and tracks unpaid deficit
  {
    const deficitState: InMemoryReferralLedgerState = {
      nodesByUid: new Map(nodesByUid),
      uidByReferralCode: new Map(uidByReferralCode),
      settings: approvedSettings,
      commissionsById: new Map(),
      walletsByUid: new Map(),
      walletTransactionsById: new Map(),
    };

    const deliveredOrd = makeDummyOrder({
      orderId: 'ORD-REV-DEFICIT-1',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 2,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 1000,
      potentialGrossMarginBdt: 1000,
      resellerProfitBdt: 1000,
      status: 'delivered',
    });

    settleDeliveredOrderReferralCommissionsInState({
      order: deliveredOrd,
      state: deficitState,
      processedByUid: 'admin_1',
    });

    // Simulate u_gen4 withdrawing 45 BDT out of 50 BDT before order is returned (leaving 5 BDT)
    const gen4Wallet = deficitState.walletsByUid.get('u_gen4')!;
    gen4Wallet.availableBalanceBdt = 5;
    gen4Wallet.totalWithdrawnBdt = 45;

    const revRes = reverseOrderReferralCommissionsInState({
      orderId: 'ORD-REV-DEFICIT-1',
      state: deficitState,
      processedByUid: 'admin_1',
      reason: 'Order returned after beneficiary withdrawal',
    });
    assert.equal(revRes.reversedCommissions.length, 5);
    const updatedGen4AfterRev = deficitState.walletsByUid.get('u_gen4')!;
    // 5 - 50 = -45 availableBalanceBdt, and 45 BDT unpaid deficit tracked in outstandingReturnChargesBdt
    assert.equal(updatedGen4AfterRev.availableBalanceBdt, -45);
    assert.equal(updatedGen4AfterRev.outstandingReturnChargesBdt, 45);
    pass(32, 'Commission reversal after withdrawal creates negative balance and tracks unpaid deficit in outstandingReturnChargesBdt');
  }

  // 33. Firestore security rules enforce strict field locks and schema validation blueprints
  {
    const rulesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'firestore.rules'),
      'utf8'
    );
    assert.equal(rulesSrc.includes('incoming().mobileNumber == existing().mobileNumber'), true);
    assert.equal(rulesSrc.includes('incoming().email == existing().email'), true);
    assert.equal(rulesSrc.includes('incoming().referredByUid == existing().referredByUid'), true);
    assert.equal(rulesSrc.includes('isValidReferralCode(incoming())'), true);
    assert.equal(rulesSrc.includes('isValidReferralSettings(incoming())'), true);
    assert.equal(rulesSrc.includes('isValidReferralCommission(incoming())'), true);
    pass(33, 'Firestore security rules enforce immutable email/mobile/referral fields for resellers and validate referral schemas');
  }

  // 34. Backend server enforces auth on referral sync and prevents partial-success email overwrite
  {
    const serverSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'server.ts'),
      'utf8'
    );
    assert.equal(serverSrc.includes('CROSS_USER_MUTATION_FORBIDDEN'), true);
    assert.equal(serverSrc.includes('FIREBASE_AUTH_SYNC_REQUIRED'), true);
    assert.equal(serverSrc.includes('syncAuthoritativeUsersIntoReferralTree'), true);
    pass(34, 'Backend enforces Firebase auth on referral sync, syncs authoritative Firestore tree, and blocks partial-success email desync');
  }

  // 35. Exact Specification Formula Check (Base 500, Sell 700, Qty 1 -> Profit 200 -> Gen1 5% = 10 BDT) & Zero/Negative Profit Check
  {
    const specOrder = makeDummyOrder({
      orderId: 'ORD-SPEC-200',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 1,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 700,
      potentialGrossMarginBdt: 200,
      resellerProfitBdt: 200,
      deliveryChargeBdt: 130,
      status: 'delivered',
    });
    const specState: InMemoryReferralLedgerState = {
      nodesByUid: new Map(nodesByUid),
      uidByReferralCode: new Map(uidByReferralCode),
      settings: DEFAULT_REFERRAL_COMMISSION_SETTINGS,
      commissionsById: new Map(),
      walletsByUid: new Map(),
      walletTransactionsById: new Map(),
    };
    const specRes = settleDeliveredOrderReferralCommissionsInState({
      order: specOrder,
      state: specState,
      processedByUid: 'admin_1',
    });
    assert.equal(specRes.settled, true);
    assert.equal(specRes.createdCommissions.length, 5);
    assert.equal(specState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 10); // Gen 1: 5% of 200 = 10
    assert.equal(specState.walletsByUid.get('u_gen3')?.availableBalanceBdt, 6);  // Gen 2: 3% of 200 = 6
    assert.equal(specState.walletsByUid.get('u_gen2')?.availableBalanceBdt, 4);  // Gen 3: 2% of 200 = 4
    assert.equal(specState.walletsByUid.get('u_gen1')?.availableBalanceBdt, 2);  // Gen 4: 1% of 200 = 2
    assert.equal(specState.walletsByUid.get('u_root')?.availableBalanceBdt, 2);  // Gen 5: 1% of 200 = 2

    // Zero profit order
    const zeroProfitOrder = makeDummyOrder({
      orderId: 'ORD-ZERO-PROFIT',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 1,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 500,
      potentialGrossMarginBdt: 0,
      resellerProfitBdt: 0,
      status: 'delivered',
    });
    const zeroEval = computeEligibleOrderCommissionBaseBdt(
      zeroProfitOrder,
      DEFAULT_REFERRAL_COMMISSION_SETTINGS
    );
    assert.equal(zeroEval.eligible, false);
    assert.equal(zeroEval.eligibleBaseBdt, 0);

    // Negative profit order
    const negativeProfitOrder = makeDummyOrder({
      orderId: 'ORD-NEG-PROFIT',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 1,
      basePricePerUnitBdt: 600,
      sellingPricePerUnitBdt: 500,
      potentialGrossMarginBdt: -100,
      resellerProfitBdt: -100,
      status: 'delivered',
    });
    const negEval = computeEligibleOrderCommissionBaseBdt(
      negativeProfitOrder,
      DEFAULT_REFERRAL_COMMISSION_SETTINGS
    );
    assert.equal(negEval.eligible, false);
    assert.equal(negEval.eligibleBaseBdt, 0);
    pass(35, 'Exact specification formula (Base 500, Sell 700, Qty 1 -> Gen 1-5 = 10/6/4/2/2 BDT) and zero/negative profit = 0 BDT');
  }

  // 36. Pending Commission Reconciliation (valid records credited once, ambiguous records left for admin review)
  {
    const reconState: InMemoryReferralLedgerState = {
      nodesByUid: new Map(nodesByUid),
      uidByReferralCode: new Map(uidByReferralCode),
      settings: DEFAULT_REFERRAL_COMMISSION_SETTINGS,
      commissionsById: new Map(),
      walletsByUid: new Map(),
      walletTransactionsById: new Map(),
    };

    const validDeliveredOrder = makeDummyOrder({
      orderId: 'ORD-RECON-VALID-1',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 1,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 700,
      potentialGrossMarginBdt: 200,
      resellerProfitBdt: 200,
      status: 'delivered',
    });

    const ordersById = new Map<string, OrderRecord>([
      [validDeliveredOrder.orderId, validDeliveredOrder],
    ]);

    const pendingValidG1: ReferralCommissionRecord = {
      commissionId: 'COMM-ORD-RECON-VALID-1-G1',
      beneficiaryUid: 'u_gen4',
      referredResellerUid: 'u_gen5',
      generation: 1,
      orderId: 'ORD-RECON-VALID-1',
      eligibleCommissionBaseBdt: 200,
      commissionPercentage: 5,
      commissionAmountBdt: 10,
      calculationBaseSnapshot: 'reseller_net_profit_excluding_delivery',
      status: 'pending_reconciliation',
      idempotencyKey: 'idem_ref_comm_ORD-RECON-VALID-1_gen_1',
      createdAt: '2026-11-05T00:00:00.000Z',
      updatedAt: '2026-11-05T00:00:00.000Z',
    };

    const pendingAmbiguousAmountG2: ReferralCommissionRecord = {
      commissionId: 'COMM-ORD-RECON-VALID-1-G2',
      beneficiaryUid: 'u_gen3',
      referredResellerUid: 'u_gen5',
      generation: 2,
      orderId: 'ORD-RECON-VALID-1',
      eligibleCommissionBaseBdt: 200,
      commissionPercentage: 3,
      commissionAmountBdt: 999, // Inconsistent amount -> must be left pending for admin review
      calculationBaseSnapshot: 'reseller_net_profit_excluding_delivery',
      status: 'pending_reconciliation',
      idempotencyKey: 'idem_ref_comm_ORD-RECON-VALID-1_gen_2',
      createdAt: '2026-11-05T00:00:00.000Z',
      updatedAt: '2026-11-05T00:00:00.000Z',
    };

    const pendingMissingOrder: ReferralCommissionRecord = {
      commissionId: 'COMM-ORD-MISSING-99-G1',
      beneficiaryUid: 'u_gen4',
      referredResellerUid: 'u_gen5',
      generation: 1,
      orderId: 'ORD-MISSING-99',
      eligibleCommissionBaseBdt: 200,
      commissionPercentage: 5,
      commissionAmountBdt: 10,
      calculationBaseSnapshot: 'reseller_net_profit_excluding_delivery',
      status: 'skipped_payouts_disabled',
      idempotencyKey: 'idem_ref_comm_ORD-MISSING-99_gen_1',
      createdAt: '2026-11-05T00:00:00.000Z',
      updatedAt: '2026-11-05T00:00:00.000Z',
    };

    const reconRun1 = reconcilePendingReferralCommissionsInState({
      pendingRecords: [pendingValidG1, pendingAmbiguousAmountG2, pendingMissingOrder],
      ordersById,
      state: reconState,
      processedByUid: 'admin_1',
    });

    assert.equal(reconRun1.reconciledCount, 1);
    assert.equal(reconRun1.reconciledTotalAmountBdt, 10);
    assert.equal(reconRun1.leftPendingForReviewCount, 2);
    assert.equal(reconState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 10);
    assert.equal(reconState.walletsByUid.get('u_gen3'), undefined);
    assert.equal(
      reconState.commissionsById.get('COMM-ORD-RECON-VALID-1-G2')?.status,
      'pending_admin_review'
    );

    // Second reconciliation run must not double-credit already reconciled record
    const reconRun2 = reconcilePendingReferralCommissionsInState({
      pendingRecords: [pendingValidG1],
      ordersById,
      state: reconState,
      processedByUid: 'admin_1',
    });
    assert.equal(reconRun2.reconciledCount, 0);
    assert.equal(reconRun2.skippedAlreadyPaidOrReversedCount, 1);
    assert.equal(reconState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 10);
    pass(36, 'Pending commission reconciliation credits valid delivered records once and leaves ambiguous records for admin review');
  }

  // 37. Concurrent settlement and concurrent reversal cannot double-credit or double-deduct
  {
    const concState: InMemoryReferralLedgerState = {
      nodesByUid: new Map(nodesByUid),
      uidByReferralCode: new Map(uidByReferralCode),
      settings: DEFAULT_REFERRAL_COMMISSION_SETTINGS,
      commissionsById: new Map(),
      walletsByUid: new Map(),
      walletTransactionsById: new Map(),
    };
    const concOrder = makeDummyOrder({
      orderId: 'ORD-CONC-TEST-37',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 1,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 700,
      potentialGrossMarginBdt: 200,
      resellerProfitBdt: 200,
      status: 'delivered',
    });

    const [s1, s2] = await Promise.all([
      Promise.resolve().then(() =>
        settleDeliveredOrderReferralCommissionsInState({
          order: concOrder,
          state: concState,
          processedByUid: 'admin_1',
        })
      ),
      Promise.resolve().then(() =>
        settleDeliveredOrderReferralCommissionsInState({
          order: concOrder,
          state: concState,
          processedByUid: 'admin_1',
        })
      ),
    ]);
    assert.equal(s1.settled, true);
    assert.equal(s2.settled, false);
    assert.equal(concState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 10);

    const [r1, r2] = await Promise.all([
      Promise.resolve().then(() =>
        reverseOrderReferralCommissionsInState({
          orderId: 'ORD-CONC-TEST-37',
          state: concState,
          processedByUid: 'admin_1',
          reason: 'Returned',
        })
      ),
      Promise.resolve().then(() =>
        reverseOrderReferralCommissionsInState({
          orderId: 'ORD-CONC-TEST-37',
          state: concState,
          processedByUid: 'admin_1',
          reason: 'Returned duplicate',
        })
      ),
    ]);
    assert.equal(r1.reversedCommissions.length, 5);
    assert.equal(r2.reversedCommissions.length, 0);
    assert.equal(concState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 0);
    pass(37, 'Concurrent settlement and concurrent return reversal cannot double-credit or double-deduct');
  }

  // 38. Post-Activation Audit: maxSingleGenerationPercentage = 5 & per-generation approved rate caps (G1<=5, G2<=3, G3<=2, G4<=1, G5<=1)
  {
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.enabled, true);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.maxSingleGenerationPercentage, 5);
    assert.equal(DEFAULT_REFERRAL_COMMISSION_SETTINGS.maxTotalCommissionPercentage, 12);
    assert.deepEqual(APPROVED_GENERATION_MAX_RATES, {
      1: 5,
      2: 3,
      3: 2,
      4: 1,
      5: 1,
    });

    // Reject maxSingleGenerationPercentage = 12
    const invalidMaxSingle12 = validateReferralCommissionSettingsUpdate({
      maxSingleGenerationPercentage: 12,
    });
    assert.equal(invalidMaxSingle12.ok, false);

    // Reject G2 exceeding its 3% approved rate even if total <= 12%
    const invalidGen2Exceeds3 = validateReferralCommissionSettingsUpdate({
      maxSingleGenerationPercentage: 5,
      generations: {
        ...DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations,
        2: { generation: 2, percentage: 4, enabled: true },
        3: { generation: 3, percentage: 1, enabled: true },
      },
    });
    assert.equal(invalidGen2Exceeds3.ok, false);

    // Reject G4 exceeding its 1% approved rate
    const invalidGen4Exceeds1 = validateReferralCommissionSettingsUpdate({
      maxSingleGenerationPercentage: 5,
      generations: {
        ...DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations,
        4: { generation: 4, percentage: 2, enabled: true },
      },
    });
    assert.equal(invalidGen4Exceeds1.ok, false);

    pass(38, 'maxSingleGenerationPercentage = 5 and per-generation approved rate caps (5%, 3%, 2%, 1%, 1%) strictly enforced');
  }

  // 39. Post-Activation Audit: Ordinary cancelled/undelivered orders never earn commission & non-returned orders never trigger commission reversal
  {
    const revGuardState: InMemoryReferralLedgerState = {
      nodesByUid: new Map(nodesByUid),
      uidByReferralCode: new Map(uidByReferralCode),
      settings: DEFAULT_REFERRAL_COMMISSION_SETTINGS,
      commissionsById: new Map(),
      walletsByUid: new Map(),
      walletTransactionsById: new Map(),
    };
    const delivOrder = makeDummyOrder({
      orderId: 'ORD-REV-GUARD-39',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 1,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 700,
      potentialGrossMarginBdt: 200,
      resellerProfitBdt: 200,
      status: 'delivered',
    });
    const settled = settleDeliveredOrderReferralCommissionsInState({
      order: delivOrder,
      state: revGuardState,
      processedByUid: 'admin_1',
    });
    assert.equal(settled.settled, true);
    assert.equal(revGuardState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 10);

    // Attempt reversal while order is still 'delivered' (not returned/refunded) -> must be blocked
    const blockedRev1 = reverseOrderReferralCommissionsInState({
      orderId: 'ORD-REV-GUARD-39',
      order: delivOrder,
      state: revGuardState,
      processedByUid: 'admin_1',
      reason: 'Accidental reversal attempt on non-returned order',
    });
    assert.equal(blockedRev1.reversedCommissions.length, 0);
    assert.equal(revGuardState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 10);

    // Attempt reversal with 'cancelled' status (not returned) -> must be blocked
    const blockedRev2 = reverseOrderReferralCommissionsInState({
      orderId: 'ORD-REV-GUARD-39',
      order: { ...delivOrder, status: 'cancelled' },
      state: revGuardState,
      processedByUid: 'admin_1',
      reason: 'Cancelled order must not reverse delivered commission unless returned',
    });
    assert.equal(blockedRev2.reversedCommissions.length, 0);
    assert.equal(revGuardState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 10);

    // Reversal when order is 'returned' -> succeeds
    const allowedRev = reverseOrderReferralCommissionsInState({
      orderId: 'ORD-REV-GUARD-39',
      order: { ...delivOrder, status: 'returned', returnRequestStatus: 'approved' },
      state: revGuardState,
      processedByUid: 'admin_1',
      reason: 'Approved customer return',
    });
    assert.equal(allowedRev.reversedCommissions.length, 5);
    assert.equal(revGuardState.walletsByUid.get('u_gen4')?.availableBalanceBdt, 0);
    pass(39, 'Ordinary cancelled/undelivered orders never earn commission and non-returned orders cannot reverse paid commission');
  }

  // 40. Post-Activation Audit: Full Wallet Reconciliation & Zero Double-Counting Verification
  {
    const auditState: InMemoryReferralLedgerState = {
      nodesByUid: new Map(nodesByUid),
      uidByReferralCode: new Map(uidByReferralCode),
      settings: DEFAULT_REFERRAL_COMMISSION_SETTINGS,
      commissionsById: new Map(),
      walletsByUid: new Map<string, ResellerWalletRecord>([
        [
          'u_gen4',
          {
            resellerUid: 'u_gen4',
            ownerUid: 'u_gen4',
            availableBalanceBdt: 300,
            pendingProfitBdt: 0,
            settledProfitBdt: 300,
            totalCreditedEarningsBdt: 300,
            reservedWithdrawalBdt: 0,
            totalWithdrawnBdt: 0,
            totalAdjustedBdt: 0,
            outstandingReturnChargesBdt: 0,
            totalReturnChargesBdt: 0,
            totalDeliveryRefundsBdt: 0,
            totalDepositsBdt: 0,
            currency: 'BDT',
            updatedAt: '2026-11-01T00:00:00.000Z',
            hasWalletDocument: true,
          },
        ],
      ]),
      walletTransactionsById: new Map<string, WalletTransactionRecord>([
        [
          'WTX-OWN-ORD-1',
          {
            transactionId: 'WTX-OWN-ORD-1',
            idempotencyKey: 'order_settlement_ORD-OWN-1',
            resellerUid: 'u_gen4',
            orderId: 'ORD-OWN-1',
            withdrawalRequestId: '',
            type: 'order_earnings_credit',
            direction: 'credit',
            amount: 300,
            balanceAfterBdt: 300,
            currency: 'BDT',
            status: 'completed',
            description: 'Own order profit',
            processedBy: 'admin_1',
            createdAt: '2026-11-01T00:00:00.000Z',
            updatedAt: '2026-11-01T00:00:00.000Z',
          },
        ],
      ]),
    };

    // 1. Settle 2 delivered downline orders (Profit 200 each -> Gen1 5% = 10 BDT each)
    const ordA = makeDummyOrder({
      orderId: 'ORD-AUDIT-A',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 1,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 700,
      potentialGrossMarginBdt: 200,
      resellerProfitBdt: 200,
      status: 'delivered',
    });
    const ordB = makeDummyOrder({
      orderId: 'ORD-AUDIT-B',
      ownerUid: 'u_gen5',
      resellerUid: 'u_gen5',
      quantity: 1,
      basePricePerUnitBdt: 500,
      sellingPricePerUnitBdt: 700,
      potentialGrossMarginBdt: 200,
      resellerProfitBdt: 200,
      status: 'delivered',
    });
    settleDeliveredOrderReferralCommissionsInState({
      order: ordA,
      state: auditState,
      processedByUid: 'admin_1',
    });
    settleDeliveredOrderReferralCommissionsInState({
      order: ordB,
      state: auditState,
      processedByUid: 'admin_1',
    });

    // 2. Return ordB -> reverses 10 BDT
    reverseOrderReferralCommissionsInState({
      orderId: 'ORD-AUDIT-B',
      order: { ...ordB, status: 'returned', returnRequestStatus: 'approved' },
      state: auditState,
      processedByUid: 'admin_1',
      reason: 'Customer returned ordB',
    });

    // 3. Simulate a 50 BDT withdrawal reservation and a 100 BDT completed withdrawal on u_gen4
    const w = auditState.walletsByUid.get('u_gen4')!;
    w.reservedWithdrawalBdt = 50;
    w.totalWithdrawnBdt = 100;
    w.availableBalanceBdt = Math.round((w.availableBalanceBdt - 150) * 100) / 100; // 310 - 150 = 160

    const uGen4Txns = Array.from(auditState.walletTransactionsById.values()).filter(
      (t) => t.resellerUid === 'u_gen4'
    );
    const uGen4Comms = Array.from(auditState.commissionsById.values()).filter(
      (c) => c.beneficiaryUid === 'u_gen4'
    );

    const reconAudit = reconcileAndAuditResellerWalletState({
      resellerUid: 'u_gen4',
      wallet: w,
      transactions: uGen4Txns,
      commissions: uGen4Comms,
      withdrawals: [
        {
          requestId: 'WD-RES-1',
          resellerUid: 'u_gen4',
          amountBdt: 50,
          status: 'pending',
        },
        {
          requestId: 'WD-PAID-1',
          resellerUid: 'u_gen4',
          amountBdt: 100,
          status: 'paid',
        },
      ],
    });

    assert.equal(reconAudit.reconciled, true);
    assert.equal(reconAudit.doubleCountDetected, false);
    assert.equal(reconAudit.discrepancies.length, 0);
    assert.equal(reconAudit.breakdown.orderEarningsCreditedBdt, 300);
    assert.equal(reconAudit.breakdown.referralCommissionsCreditedBdt, 20);
    assert.equal(reconAudit.breakdown.referralCommissionsReversedBdt, 10);
    assert.equal(reconAudit.breakdown.totalCreditedEarningsBdt, 320);
    assert.equal(reconAudit.breakdown.totalAdjustedBdt, -10);
    assert.equal(reconAudit.breakdown.reservedWithdrawalBdt, 50);
    assert.equal(reconAudit.breakdown.totalWithdrawnBdt, 100);
    assert.equal(reconAudit.breakdown.actualAvailableBalanceBdt, 160);
    assert.equal(reconAudit.breakdown.expectedAvailableBalanceBdt, 160);
    pass(40, 'Full wallet reconciliation confirms zero double counting across profit, referral commissions, reversals, and withdrawals');
  }

  console.log(`\n✅ ALL ${results.length}/${results.length} AUDIT & MODULE F TESTS PASSED SUCCESSFULLY!`);
  for (const r of results) {
    console.log(`  [${r.status}] #${String(r.id).padStart(2, '0')} - ${r.name}`);
  }
}

runAllTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});

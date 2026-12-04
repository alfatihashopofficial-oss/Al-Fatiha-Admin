import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AccountStatus,
  MyNetworkSummaryResponse,
  NetworkMemberPublicItem,
  OrderRecord,
  ReferralCommissionCalculationBase,
  ReferralCommissionRecord,
  ReferralCommissionSettings,
  ReferralGenerationNumber,
  ResellerWalletRecord,
  UserDeliveryProfile,
  WalletTransactionRecord,
} from '../types/commerce';
import {
  auth,
  createSharedMulticastSubscription,
  db,
  isFirestoreQuotaError,
  isQuotaCircuitOpen,
  isValidBdMobileNumber,
  maskMobileNumber,
  normalizeBdMobileNumber,
} from './firebaseClient';
import {
  RequestCoalescer,
  TtlReadCache,
} from '../utils/firestoreReadOptimizer';
import {
  AFFILIATE_ANY_VALID_ID_REGEX,
  AffiliateProjectCommissionRule,
  AffiliateProjectSettingsState,
  buildDefaultAffiliateProjectSettingsState,
  generateUniqueNumericAffiliateId,
  isValidAffiliateIdFormat,
  normalizeAffiliateId,
  normalizeAffiliateProjectSettingsState,
} from '../shared/affiliateConfig';

export const REFERRAL_CODE_PREFIX = 'AFH';
export const REFERRAL_CODE_REGEX = AFFILIATE_ANY_VALID_ID_REGEX;
const REFERRAL_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const APPROVED_GENERATION_MAX_RATES: Readonly<Record<ReferralGenerationNumber, number>> = {
  1: 5,
  2: 3,
  3: 2,
  4: 1,
  5: 1,
};

export const MAX_SINGLE_GENERATION_COMMISSION_PERCENTAGE = 5;
export const MAX_TOTAL_COMMISSION_PERCENTAGE = 12;

export const DEFAULT_REFERRAL_COMMISSION_SETTINGS: ReferralCommissionSettings = {
  docId: 'config',
  enabled: true,
  generations: {
    1: { generation: 1, percentage: 5, enabled: true },
    2: { generation: 2, percentage: 3, enabled: true },
    3: { generation: 3, percentage: 2, enabled: true },
    4: { generation: 4, percentage: 1, enabled: true },
    5: { generation: 5, percentage: 1, enabled: true },
  },
  calculationBase: 'reseller_net_profit_excluding_delivery',
  businessOwnerApprovedCalculationBase: true,
  bangladeshComplianceApprovedByOwner: true,
  payoutsEnabled: true,
  maxSingleGenerationPercentage: MAX_SINGLE_GENERATION_COMMISSION_PERCENTAGE,
  maxTotalCommissionPercentage: MAX_TOTAL_COMMISSION_PERCENTAGE,
  updatedByUid: 'business_owner_approved',
  updatedByEmail: 'smhasibur01324@gmail.com',
  updatedAt: '2026-11-08T07:00:00.000Z',
};

export function normalizeReferralCode(raw: string | null | undefined): string {
  return normalizeAffiliateId(raw);
}

export function isValidReferralCodeFormat(code: string | null | undefined): boolean {
  return isValidAffiliateIdFormat(code, { allowLegacy: true });
}

/**
 * Generates a deterministic 5-character legacy alphanumeric suffix from a seed string,
 * kept for backward compatibility with existing legacy accounts.
 */
export function generateReferralCodeCandidate(seed: string, attempt = 0): string {
  const input = `${seed}::attempt_${attempt}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i + attempt * 31;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  let combined = (BigInt(h1 >>> 0) << 32n) | BigInt(h2 >>> 0);
  const base = BigInt(REFERRAL_ALPHABET.length);
  let suffix = '';
  for (let i = 0; i < 5; i++) {
    const idx = Number(combined % base);
    suffix += REFERRAL_ALPHABET[idx];
    combined = combined / base + BigInt(i * 7 + attempt + 1);
  }
  return `${REFERRAL_CODE_PREFIX}${suffix}`;
}

/**
 * Generates a guaranteed-unique numeric Affiliate ID (8 digits) for newly registered
 * accounts against the set of already-allocated Affiliate IDs.
 */
export function generateUniqueReferralCode(
  existingCodes: ReadonlySet<string>,
  seedUid: string
): string {
  return generateUniqueNumericAffiliateId(existingCodes, seedUid);
}

export interface ReferralNodeRecord {
  uid: string;
  displayName: string;
  referralCode: string;
  referredByUid: string | null;
  referredByCode: string | null;
  referralAssignedAt: string | null;
  joinedAt: string;
  accountStatus: AccountStatus;
  /** Optional private fields present in database but NEVER exposed in My Network responses */
  email?: string;
  mobileNumber?: string;
  passwordHash?: string;
}

export interface ReferralBindValidationResult {
  ok: boolean;
  errorCode?:
    | 'INVALID_FORMAT'
    | 'CODE_NOT_FOUND'
    | 'REFERRER_DISABLED'
    | 'SELF_REFERRAL_FORBIDDEN'
    | 'ALREADY_ASSIGNED_IMMUTABLE'
    | 'CYCLE_DETECTED';
  messageBn: string;
  messageEn: string;
  referredByUid: string | null;
  referredByCode: string | null;
  referralAssignedAt: string | null;
  registrationCommissionPaidBdt: 0;
}

/**
 * Pure validation & binding logic for associating a newly registering reseller
 * with a referrer via Referral Code.
 * - Registration without a referral code is always allowed.
 * - Rejects invalid format, unknown codes, disabled referrers, self-referral,
 *   reassigning an existing referral parent, and circular referral chains.
 * - Never pays commission for registration/recruitment.
 */
export function validateAndResolveReferralRegistration(params: {
  newUserUid: string;
  existingReferredByUid?: string | null;
  referralCodeInput?: string | null;
  nodesByUid: ReadonlyMap<string, ReferralNodeRecord>;
  uidByReferralCode: ReadonlyMap<string, string>;
  nowIso?: string;
  requireNonEmpty?: boolean;
}): ReferralBindValidationResult {
  const nowIso = params.nowIso || new Date().toISOString();
  const normalizedInput = normalizeReferralCode(params.referralCodeInput);

  // Prevent changing an already assigned affiliate sponsor
  if (params.existingReferredByUid) {
    if (!normalizedInput) {
      const existingParent = params.nodesByUid.get(params.existingReferredByUid);
      return {
        ok: true,
        messageBn: 'পূর্ববর্তী অ্যাফিলিয়েট সম্পর্ক অপরিবর্তিত রয়েছে।',
        messageEn: 'Existing affiliate relationship preserved.',
        referredByUid: params.existingReferredByUid,
        referredByCode: existingParent?.referralCode || null,
        referralAssignedAt: nowIso,
        registrationCommissionPaidBdt: 0,
      };
    }
    return {
      ok: false,
      errorCode: 'ALREADY_ASSIGNED_IMMUTABLE',
      messageBn: 'অ্যাফিলিয়েট সম্পর্ক নিবন্ধনের পর পরিবর্তন করা যায় না।',
      messageEn: 'Affiliate sponsor relationship is immutable after registration.',
      referredByUid: params.existingReferredByUid,
      referredByCode: null,
      referralAssignedAt: null,
      registrationCommissionPaidBdt: 0,
    };
  }

  if (!normalizedInput) {
    if (params.requireNonEmpty) {
      return {
        ok: false,
        errorCode: 'INVALID_FORMAT',
        messageBn: 'নিবন্ধন সম্পন্ন করতে সঠিক Affiliate ID দিতে হবে।',
        messageEn: 'A valid Affiliate ID is required to complete registration.',
        referredByUid: null,
        referredByCode: null,
        referralAssignedAt: null,
        registrationCommissionPaidBdt: 0,
      };
    }
    return {
      ok: true,
      messageBn: 'অ্যাফিলিয়েট আইডি ছাড়া নিবন্ধন সম্পন্ন।',
      messageEn: 'Registration completed without an Affiliate ID.',
      referredByUid: null,
      referredByCode: null,
      referralAssignedAt: null,
      registrationCommissionPaidBdt: 0,
    };
  }

  if (!isValidReferralCodeFormat(normalizedInput)) {
    return {
      ok: false,
      errorCode: 'INVALID_FORMAT',
      messageBn: 'Affiliate ID সঠিক নয়। সঠিক সংখ্যাসূচক Affiliate ID (যেমন: 48291034) অথবা পূর্বের বৈধ আইডি দিন।',
      messageEn: 'Invalid Affiliate ID format. Expected a 6–10 digit numeric Affiliate ID (or legacy AFH ID).',
      referredByUid: null,
      referredByCode: null,
      referralAssignedAt: null,
      registrationCommissionPaidBdt: 0,
    };
  }

  const referrerUid = params.uidByReferralCode.get(normalizedInput);
  if (!referrerUid) {
    return {
      ok: false,
      errorCode: 'CODE_NOT_FOUND',
      messageBn: 'প্রদত্ত Affiliate ID খুঁজে পাওয়া যায়নি। সঠিক Affiliate ID যাচাই করে আবার চেষ্টা করুন।',
      messageEn: 'Affiliate ID not found.',
      referredByUid: null,
      referredByCode: null,
      referralAssignedAt: null,
      registrationCommissionPaidBdt: 0,
    };
  }

  if (referrerUid === params.newUserUid) {
    return {
      ok: false,
      errorCode: 'SELF_REFERRAL_FORBIDDEN',
      messageBn: 'নিজের রেফারেল কোড নিজে ব্যবহার করা যাবে না।',
      messageEn: 'Self-referral is not allowed.',
      referredByUid: null,
      referredByCode: null,
      referralAssignedAt: null,
      registrationCommissionPaidBdt: 0,
    };
  }

  const referrerNode = params.nodesByUid.get(referrerUid);
  if (!referrerNode || referrerNode.accountStatus !== 'active') {
    return {
      ok: false,
      errorCode: 'REFERRER_DISABLED',
      messageBn: 'এই রেফারেল কোডটির অ্যাকাউন্ট বর্তমানে সক্রিয় নয়।',
      messageEn: 'Referrer account is not active.',
      referredByUid: null,
      referredByCode: null,
      referralAssignedAt: null,
      registrationCommissionPaidBdt: 0,
    };
  }

  // Prevent cycles: walk up from referrerUid to ensure newUserUid is not an ancestor of referrerUid
  const visitedAncestors = new Set<string>([params.newUserUid]);
  let cursorUid: string | null = referrerUid;
  let hops = 0;
  while (cursorUid && hops < 50) {
    if (visitedAncestors.has(cursorUid)) {
      return {
        ok: false,
        errorCode: 'CYCLE_DETECTED',
        messageBn: 'চক্রাকার (Circular) রেফারেল সম্পর্ক অনুমোদিত নয়।',
        messageEn: 'Circular referral relationship is not allowed.',
        referredByUid: null,
        referredByCode: null,
        referralAssignedAt: null,
        registrationCommissionPaidBdt: 0,
      };
    }
    visitedAncestors.add(cursorUid);
    const parentNode = params.nodesByUid.get(cursorUid);
    cursorUid = parentNode?.referredByUid || null;
    hops++;
  }

  return {
    ok: true,
    messageBn: 'রেফারেল কোড সফলভাবে যাচাই ও যুক্ত করা হয়েছে।',
    messageEn: 'Referral code verified and linked.',
    referredByUid: referrerUid,
    referredByCode: normalizedInput,
    referralAssignedAt: nowIso,
    registrationCommissionPaidBdt: 0,
  };
}

/**
 * Resolves up to 5 upline ancestors (Generations 1 to 5) for a given reseller.
 * Prevents cycles and duplicate beneficiaries.
 */
export function resolveFiveGenerationUplineChain(
  resellerUid: string,
  nodesByUid: ReadonlyMap<string, ReferralNodeRecord>
): Array<{ generation: ReferralGenerationNumber; beneficiary: ReferralNodeRecord }> {
  const result: Array<{ generation: ReferralGenerationNumber; beneficiary: ReferralNodeRecord }> = [];
  const visited = new Set<string>([resellerUid]);
  const startNode = nodesByUid.get(resellerUid);
  let currentParentUid = startNode?.referredByUid || null;

  for (let gen = 1; gen <= 5; gen++) {
    if (!currentParentUid || visited.has(currentParentUid)) {
      break;
    }
    const parentNode = nodesByUid.get(currentParentUid);
    if (!parentNode) {
      break;
    }
    visited.add(currentParentUid);
    result.push({
      generation: gen as ReferralGenerationNumber,
      beneficiary: parentNode,
    });
    currentParentUid = parentNode.referredByUid || null;
  }

  return result;
}

/**
 * Builds the authoritative 5-Generation Downline Network for `rootUid`.
 * - Counts each unique member at most once across Generations 1 to 5.
 * - Guarantees Direct Referrals === Generation 1 count.
 * - Guarantees Total Network Members === sum of Generation 1 to 5 counts.
 * - Strips all sensitive PII (no email, phone, password, tokens, or wallet data).
 */
export function buildFiveGenerationNetworkSummary(params: {
  rootUid: string;
  allNodes: readonly ReferralNodeRecord[];
  selectedGeneration?: ReferralGenerationNumber;
  page?: number;
  pageSize?: number;
}): MyNetworkSummaryResponse {
  const selectedGeneration: ReferralGenerationNumber =
    params.selectedGeneration && [1, 2, 3, 4, 5].includes(params.selectedGeneration)
      ? params.selectedGeneration
      : 1;
  const page = Math.max(1, Math.floor(params.page || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize || 20)));

  const nodeMap = new Map<string, ReferralNodeRecord>();
  const childrenByParent = new Map<string, ReferralNodeRecord[]>();

  for (const node of params.allNodes) {
    if (!node?.uid) continue;
    if (!nodeMap.has(node.uid)) {
      nodeMap.set(node.uid, node);
    }
  }

  for (const node of nodeMap.values()) {
    if (node.referredByUid && node.referredByUid !== node.uid) {
      const list = childrenByParent.get(node.referredByUid) || [];
      list.push(node);
      childrenByParent.set(node.referredByUid, list);
    }
  }

  // Sort children deterministically by joinedAt descending then uid
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => {
      const tDiff = new Date(b.joinedAt || 0).getTime() - new Date(a.joinedAt || 0).getTime();
      return tDiff !== 0 ? tDiff : a.uid.localeCompare(b.uid);
    });
  }

  const visited = new Set<string>([params.rootUid]);
  const generationsMap: Record<ReferralGenerationNumber, NetworkMemberPublicItem[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
  };

  let currentFrontierUids: string[] = [params.rootUid];

  for (let gen = 1; gen <= 5; gen++) {
    const nextFrontierUids: string[] = [];
    const genKey = gen as ReferralGenerationNumber;

    for (const parentUid of currentFrontierUids) {
      const children = childrenByParent.get(parentUid) || [];
      for (const child of children) {
        if (visited.has(child.uid)) {
          continue;
        }
        visited.add(child.uid);
        nextFrontierUids.push(child.uid);
        // Strictly sanitize member representation: ONLY displayName, generation, joinedAt, accountStatus
        generationsMap[genKey].push({
          displayName: child.displayName || 'রিসেলার সদস্য',
          generation: genKey,
          joinedAt: child.joinedAt || new Date(0).toISOString(),
          accountStatus: child.accountStatus || 'active',
        });
      }
    }

    currentFrontierUids = nextFrontierUids;
  }

  const generationCounts: Record<ReferralGenerationNumber, number> = {
    1: generationsMap[1].length,
    2: generationsMap[2].length,
    3: generationsMap[3].length,
    4: generationsMap[4].length,
    5: generationsMap[5].length,
  };

  const directReferrals = generationCounts[1];
  const totalNetworkMembers =
    generationCounts[1] +
    generationCounts[2] +
    generationCounts[3] +
    generationCounts[4] +
    generationCounts[5];

  const targetGenList = generationsMap[selectedGeneration] || [];
  const totalItemsInGeneration = targetGenList.length;
  const totalPages = Math.max(1, Math.ceil(totalItemsInGeneration / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paginatedMembers = targetGenList.slice(startIdx, startIdx + pageSize);

  const rootNode = nodeMap.get(params.rootUid);

  return {
    uid: params.rootUid,
    referralCode: rootNode?.referralCode || generateReferralCodeCandidate(params.rootUid, 0),
    referredByCode: rootNode?.referredByCode || null,
    totalNetworkMembers,
    directReferrals,
    generationCounts,
    selectedGeneration,
    members: paginatedMembers,
    pagination: {
      page: safePage,
      pageSize,
      totalItemsInGeneration,
      totalPages,
    },
  };
}

/**
 * Validates Admin Referral Commission Settings updates.
 * Enforces percentage bounds, total commission limit, and the business-owner
 * calculation base + Bangladesh compliance approval gate before payouts can be enabled.
 */
export function validateReferralCommissionSettingsUpdate(
  draft: Partial<ReferralCommissionSettings>,
  current: ReferralCommissionSettings = DEFAULT_REFERRAL_COMMISSION_SETTINGS
): {
  ok: boolean;
  errorBn?: string;
  errorEn?: string;
  validated?: ReferralCommissionSettings;
} {
  const maxSingle =
    draft.maxSingleGenerationPercentage ??
    current.maxSingleGenerationPercentage ??
    MAX_SINGLE_GENERATION_COMMISSION_PERCENTAGE;
  const maxTotal =
    draft.maxTotalCommissionPercentage ??
    current.maxTotalCommissionPercentage ??
    MAX_TOTAL_COMMISSION_PERCENTAGE;

  if (!Number.isFinite(maxSingle) || maxSingle <= 0 || maxSingle > MAX_SINGLE_GENERATION_COMMISSION_PERCENTAGE) {
    return {
      ok: false,
      errorBn: `একক জেনারেশনের সর্বোচ্চ কমিশন সীমা ${MAX_SINGLE_GENERATION_COMMISSION_PERCENTAGE}% এর বেশি হতে পারবে না।`,
      errorEn: `Maximum single generation commission rate cannot exceed ${MAX_SINGLE_GENERATION_COMMISSION_PERCENTAGE}%.`,
    };
  }

  if (!Number.isFinite(maxTotal) || maxTotal <= 0 || maxTotal > MAX_TOTAL_COMMISSION_PERCENTAGE) {
    return {
      ok: false,
      errorBn: `পাঁচ জেনারেশনের সর্বমোট কমিশন সীমা সর্বোচ্চ ১২% এর বেশি হতে পারবে না।`,
      errorEn: `Maximum total commission rate across five generations cannot exceed 12%.`,
    };
  }

  const nextGenerations: Record<ReferralGenerationNumber, { generation: ReferralGenerationNumber; percentage: number; enabled: boolean }> = {
    1: { ...(current.generations?.[1] || DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[1]) },
    2: { ...(current.generations?.[2] || DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[2]) },
    3: { ...(current.generations?.[3] || DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[3]) },
    4: { ...(current.generations?.[4] || DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[4]) },
    5: { ...(current.generations?.[5] || DEFAULT_REFERRAL_COMMISSION_SETTINGS.generations[5]) },
  };

  let totalEnabledPercentage = 0;

  for (const gen of [1, 2, 3, 4, 5] as ReferralGenerationNumber[]) {
    const approvedMaxForGen = APPROVED_GENERATION_MAX_RATES[gen];
    const effectiveMaxForGen = Math.min(maxSingle, approvedMaxForGen);
    const incomingGen = draft.generations?.[gen];
    if (incomingGen) {
      const pct = Number(incomingGen.percentage);
      if (!Number.isFinite(pct) || pct < 0 || pct > effectiveMaxForGen) {
        return {
          ok: false,
          errorBn: `জেনারেশন ${gen}-এর কমিশন হার অনুমোদিত সীমা ০% থেকে ${effectiveMaxForGen}% এর মধ্যে হতে হবে।`,
          errorEn: `Generation ${gen} commission percentage must be between 0% and its approved maximum of ${effectiveMaxForGen}%.`,
        };
      }
      nextGenerations[gen] = {
        generation: gen,
        percentage: Number(pct.toFixed(2)),
        enabled: Boolean(incomingGen.enabled),
      };
    } else if (nextGenerations[gen].percentage > effectiveMaxForGen) {
      return {
        ok: false,
        errorBn: `জেনারেশন ${gen}-এর কমিশন হার অনুমোদিত সীমা ${effectiveMaxForGen}% অতিক্রম করতে পারবে না।`,
        errorEn: `Generation ${gen} commission percentage cannot exceed ${effectiveMaxForGen}%.`,
      };
    }
    if (nextGenerations[gen].enabled) {
      totalEnabledPercentage += nextGenerations[gen].percentage;
    }
  }

  if (totalEnabledPercentage > maxTotal || totalEnabledPercentage > MAX_TOTAL_COMMISSION_PERCENTAGE) {
    return {
      ok: false,
      errorBn: `সকল সক্রিয় জেনারেশনের মোট কমিশন হার (${totalEnabledPercentage.toFixed(2)}%) সর্বোচ্চ সীমা ${Math.min(maxTotal, MAX_TOTAL_COMMISSION_PERCENTAGE)}% অতিক্রম করতে পারবে না।`,
      errorEn: `Total enabled commission percentage (${totalEnabledPercentage.toFixed(2)}%) exceeds the maximum limit of ${Math.min(maxTotal, MAX_TOTAL_COMMISSION_PERCENTAGE)}%.`,
    };
  }

  const calculationBase: ReferralCommissionCalculationBase =
    draft.calculationBase ?? current.calculationBase ?? 'unconfirmed_pending_approval';
  const businessOwnerApprovedCalculationBase =
    draft.businessOwnerApprovedCalculationBase ??
    current.businessOwnerApprovedCalculationBase ??
    false;
  const bangladeshComplianceApprovedByOwner =
    draft.bangladeshComplianceApprovedByOwner ??
    current.bangladeshComplianceApprovedByOwner ??
    false;
  const requestedPayoutsEnabled =
    draft.payoutsEnabled ?? current.payoutsEnabled ?? false;
  const requestedEnabled =
    draft.enabled ?? current.enabled ?? true;

  if (requestedPayoutsEnabled) {
    if (
      !requestedEnabled ||
      calculationBase === 'unconfirmed_pending_approval' ||
      !businessOwnerApprovedCalculationBase ||
      !bangladeshComplianceApprovedByOwner
    ) {
      return {
        ok: false,
        errorBn:
          'কমিশন পেআউট সক্রিয় করার পূর্বে কমিশন গণনার ভিত্তি (Calculation Base) এবং বাংলাদেশ আইনি/কমপ্লায়েন্স অনুমোদন নিশ্চিত করা বাধ্যতামূলক।',
        errorEn:
          'Commission calculation base and Bangladesh legal/compliance review must be explicitly approved by the business owner before enabling payouts.',
      };
    }
  }

  return {
    ok: true,
    validated: {
      docId: 'config',
      enabled: requestedEnabled,
      generations: nextGenerations,
      calculationBase,
      businessOwnerApprovedCalculationBase,
      bangladeshComplianceApprovedByOwner,
      payoutsEnabled: requestedPayoutsEnabled,
      maxSingleGenerationPercentage: maxSingle,
      maxTotalCommissionPercentage: maxTotal,
      updatedByUid: draft.updatedByUid || current.updatedByUid,
      updatedByEmail: draft.updatedByEmail || current.updatedByEmail,
      updatedAt: draft.updatedAt || new Date().toISOString(),
    },
  };
}

/**
 * Computes the eligible commission base in BDT for an order.
 * - ONLY delivered orders without an approved/deducted return are eligible.
 * - Delivery charges are NEVER included in the commission base.
 */
export function computeEligibleOrderCommissionBaseBdt(
  order: Pick<
    OrderRecord,
    | 'orderId'
    | 'status'
    | 'returnRequestStatus'
    | 'returnFeeDeducted'
    | 'quantity'
    | 'basePricePerUnitBdt'
    | 'sellingPricePerUnitBdt'
    | 'deliveryChargeBdt'
    | 'potentialGrossMarginBdt'
    | 'deliveryChargeDeductedFromProfitBdt'
    | 'netProfitCreditedBdt'
  > & {
    items?: ReadonlyArray<{
      quantity?: number;
      basePricePerUnitBdt?: number;
      resellerPrice?: number;
      sellingPricePerUnitBdt?: number;
      sellingPrice?: number;
    }>;
  },
  settings: ReferralCommissionSettings
): {
  eligible: boolean;
  reasonCode:
    | 'ELIGIBLE_DELIVERED'
    | 'ORDER_NOT_DELIVERED'
    | 'ORDER_RETURNED'
    | 'PAYOUTS_DISABLED_PENDING_APPROVAL'
    | 'ZERO_ELIGIBLE_BASE';
  eligibleBaseBdt: number;
} {
  if (order.status === 'returned' || order.returnRequestStatus === 'approved' || order.returnFeeDeducted) {
    return {
      eligible: false,
      reasonCode: 'ORDER_RETURNED',
      eligibleBaseBdt: 0,
    };
  }

  if (order.status !== 'delivered') {
    return {
      eligible: false,
      reasonCode: 'ORDER_NOT_DELIVERED',
      eligibleBaseBdt: 0,
    };
  }

  // Strictly compute product margin from product prices ONLY (never including deliveryChargeBdt)
  // Formula: eligibleProductProfitBdt = (sellingPricePerUnitBdt - basePricePerUnitBdt) * quantity
  let productGrossMarginExcludingDelivery = 0;
  if (Array.isArray(order.items) && order.items.length > 0) {
    for (const item of order.items) {
      const qty = Math.max(0, Number(item.quantity) || 0);
      const base = Math.max(0, Number(item.basePricePerUnitBdt ?? item.resellerPrice) || 0);
      const sell = Math.max(0, Number(item.sellingPricePerUnitBdt ?? item.sellingPrice) || 0);
      productGrossMarginExcludingDelivery += (sell - base) * qty;
    }
  } else {
    const qty = Math.max(0, Number(order.quantity) || 0);
    const base = Math.max(0, Number(order.basePricePerUnitBdt) || 0);
    const sell = Math.max(0, Number(order.sellingPricePerUnitBdt) || 0);
    productGrossMarginExcludingDelivery = (sell - base) * qty;
  }

  if (
    settings.enabled === false ||
    !settings.payoutsEnabled ||
    !settings.businessOwnerApprovedCalculationBase ||
    !settings.bangladeshComplianceApprovedByOwner ||
    settings.calculationBase === 'unconfirmed_pending_approval'
  ) {
    return {
      eligible: false,
      reasonCode: 'PAYOUTS_DISABLED_PENDING_APPROVAL',
      eligibleBaseBdt: 0,
    };
  }

  let eligibleBaseBdt = productGrossMarginExcludingDelivery;
  if (settings.calculationBase === 'reseller_net_profit_excluding_delivery') {
    const unpaidDeliveryDeducted = Math.max(
      0,
      Number(order.deliveryChargeDeductedFromProfitBdt) || 0
    );
    eligibleBaseBdt = Math.max(0, productGrossMarginExcludingDelivery - unpaidDeliveryDeducted);
  }

  eligibleBaseBdt = Math.round(eligibleBaseBdt * 100) / 100;

  if (eligibleBaseBdt <= 0) {
    return {
      eligible: false,
      reasonCode: 'ZERO_ELIGIBLE_BASE',
      eligibleBaseBdt: 0,
    };
  }

  return {
    eligible: true,
    reasonCode: 'ELIGIBLE_DELIVERED',
    eligibleBaseBdt,
  };
}

export interface InMemoryReferralLedgerState {
  nodesByUid: Map<string, ReferralNodeRecord>;
  uidByReferralCode: Map<string, string>;
  settings: ReferralCommissionSettings;
  commissionsById: Map<string, ReferralCommissionRecord>;
  walletsByUid: Map<string, ResellerWalletRecord>;
  walletTransactionsById: Map<string, WalletTransactionRecord>;
}

/**
 * Pure atomic settlement engine for delivered-order referral commissions (Generations 1–5)
 * into the existing Main Reseller Wallet (`walletsByUid` and `walletTransactionsById`).
 * - Prevents duplicate commission generation for `(orderId, generation)`.
 * - Credits `availableBalanceBdt` and `totalCreditedEarningsBdt` in the beneficiary's Main Wallet.
 * - Creates distinct `referral_commission_credit` ledger entries alongside `order_earnings_credit`.
 */
export function settleDeliveredOrderReferralCommissionsInState(params: {
  order: OrderRecord;
  state: InMemoryReferralLedgerState;
  processedByUid: string;
  nowIso?: string;
}): {
  settled: boolean;
  reasonCode: string;
  createdCommissions: ReferralCommissionRecord[];
  createdWalletTransactions: WalletTransactionRecord[];
  skippedDuplicateGenerations: ReferralGenerationNumber[];
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const { order, state } = params;

  const baseEval = computeEligibleOrderCommissionBaseBdt(order, state.settings);
  if (!baseEval.eligible) {
    return {
      settled: false,
      reasonCode: baseEval.reasonCode,
      createdCommissions: [],
      createdWalletTransactions: [],
      skippedDuplicateGenerations: [],
    };
  }

  const orderResellerUid = order.ownerUid || order.resellerUid || '';
  if (!orderResellerUid) {
    return {
      settled: false,
      reasonCode: 'MISSING_ORDER_OWNER',
      createdCommissions: [],
      createdWalletTransactions: [],
      skippedDuplicateGenerations: [],
    };
  }

  const upline = resolveFiveGenerationUplineChain(orderResellerUid, state.nodesByUid);
  const createdCommissions: ReferralCommissionRecord[] = [];
  const createdWalletTransactions: WalletTransactionRecord[] = [];
  const skippedDuplicateGenerations: ReferralGenerationNumber[] = [];

  let cumulativePercentageSettled = 0;

  for (const { generation, beneficiary } of upline) {
    const genSetting = state.settings.generations[generation];
    if (!genSetting || !genSetting.enabled || genSetting.percentage <= 0) {
      continue;
    }
    if (beneficiary.accountStatus !== 'active') {
      continue;
    }

    const approvedCapForGen = APPROVED_GENERATION_MAX_RATES[generation];
    const maxSingleCap = Math.min(
      state.settings.maxSingleGenerationPercentage || MAX_SINGLE_GENERATION_COMMISSION_PERCENTAGE,
      approvedCapForGen
    );
    // Strict guard: never allow a generation to exceed its approved rate or total commission to exceed 12%
    if (
      genSetting.percentage > maxSingleCap ||
      cumulativePercentageSettled + genSetting.percentage > MAX_TOTAL_COMMISSION_PERCENTAGE
    ) {
      continue;
    }

    const commissionId = `COMM-${order.orderId}-G${generation}`;
    const idempotencyKey = `idem_ref_comm_${order.orderId}_gen_${generation}`;

    // Idempotency guard: prevent duplicate commission for the same (orderId, generation)
    if (state.commissionsById.has(commissionId)) {
      skippedDuplicateGenerations.push(generation);
      continue;
    }

    const rawAmount = (baseEval.eligibleBaseBdt * genSetting.percentage) / 100;
    const commissionAmountBdt = Math.round(rawAmount * 100) / 100;
    if (commissionAmountBdt <= 0) {
      continue;
    }
    cumulativePercentageSettled =
      Math.round((cumulativePercentageSettled + genSetting.percentage) * 100) / 100;

    const walletTxnId = `WTX-${commissionId}`;
    const existingWallet = state.walletsByUid.get(beneficiary.uid) || {
      resellerUid: beneficiary.uid,
      ownerUid: beneficiary.uid,
      availableBalanceBdt: 0,
      pendingProfitBdt: 0,
      settledProfitBdt: 0,
      totalCreditedEarningsBdt: 0,
      reservedWithdrawalBdt: 0,
      totalWithdrawnBdt: 0,
      totalAdjustedBdt: 0,
      outstandingReturnChargesBdt: 0,
      totalReturnChargesBdt: 0,
      totalDeliveryRefundsBdt: 0,
      totalDepositsBdt: 0,
      currency: 'BDT',
      updatedAt: nowIso,
      hasWalletDocument: true,
    };

    const currentAvailable = Number(existingWallet.availableBalanceBdt) || 0;
    const currentOutstanding = Math.max(0, Number(existingWallet.outstandingReturnChargesBdt) || 0);
    // Return/reversal liabilities are already reflected in negative `availableBalanceBdt` and `totalAdjustedBdt`.
    // Adding `commissionAmountBdt` directly to `currentAvailable` clears any negative balance first without double-deducting.
    const returnOffset = Math.min(currentOutstanding, commissionAmountBdt);
    const nextOutstanding = Math.max(
      0,
      Math.round((currentOutstanding - returnOffset) * 100) / 100
    );
    const nextAvailable =
      Math.round((currentAvailable + commissionAmountBdt) * 100) / 100;
    const nextTotalCredited =
      Math.round((existingWallet.totalCreditedEarningsBdt + commissionAmountBdt) * 100) / 100;
    const nextSettledProfit =
      Math.round(((existingWallet.settledProfitBdt ?? existingWallet.totalCreditedEarningsBdt) + commissionAmountBdt) * 100) / 100;

    const updatedWallet: ResellerWalletRecord = {
      ...existingWallet,
      availableBalanceBdt: nextAvailable,
      totalCreditedEarningsBdt: nextTotalCredited,
      settledProfitBdt: nextSettledProfit,
      outstandingReturnChargesBdt: nextOutstanding,
      updatedAt: nowIso,
      hasWalletDocument: true,
    };

    const walletTxn: WalletTransactionRecord = {
      transactionId: walletTxnId,
      resellerUid: beneficiary.uid,
      orderId: order.orderId,
      withdrawalRequestId: '',
      type: 'referral_commission_credit',
      direction: 'credit',
      amount: commissionAmountBdt,
      balanceAfterBdt: nextAvailable,
      currency: 'BDT',
      status: 'completed',
      description: `রেফারেল কমিশন (জেনারেশন ${generation} · ${genSetting.percentage}%) — অর্ডার #${order.orderId}`,
      processedBy: params.processedByUid,
      idempotencyKey,
      referralGeneration: generation,
      referredResellerUid: orderResellerUid,
      commissionSource: `Generation ${generation} Referral Commission`,
      commissionPercentage: genSetting.percentage,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const commissionRecord: ReferralCommissionRecord = {
      commissionId,
      beneficiaryUid: beneficiary.uid,
      referredResellerUid: orderResellerUid,
      generation,
      orderId: order.orderId,
      eligibleCommissionBaseBdt: baseEval.eligibleBaseBdt,
      commissionPercentage: genSetting.percentage,
      commissionAmountBdt,
      calculationBaseSnapshot: state.settings.calculationBase,
      status: 'completed',
      walletTransactionId: walletTxnId,
      idempotencyKey,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    state.walletsByUid.set(beneficiary.uid, updatedWallet);
    state.walletTransactionsById.set(walletTxnId, walletTxn);
    state.commissionsById.set(commissionId, commissionRecord);

    createdCommissions.push(commissionRecord);
    createdWalletTransactions.push(walletTxn);
  }

  return {
    settled: createdCommissions.length > 0,
    reasonCode: createdCommissions.length > 0 ? 'SETTLED' : 'NO_ELIGIBLE_UPLINE',
    createdCommissions,
    createdWalletTransactions,
    skippedDuplicateGenerations,
  };
}

/**
 * Reverses previously credited referral commissions ONLY when a previously delivered order
 * is returned or refunded under the documented return/refund policy.
 * - Ordinary cancelled or undelivered orders never earn commission and never trigger reversal.
 * - Never deletes or overwrites historical wallet transactions.
 * - Marks the commission record as `reversed` with `reversalReference`.
 * - Creates an auditable `referral_commission_reversal` debit adjustment in the Main Wallet.
 */
export function reverseOrderReferralCommissionsInState(params: {
  orderId: string;
  state: InMemoryReferralLedgerState;
  processedByUid: string;
  reason: string;
  order?: Pick<OrderRecord, 'status' | 'returnRequestStatus' | 'returnFeeDeducted'>;
  nowIso?: string;
}): {
  reversedCommissions: ReferralCommissionRecord[];
  reversalWalletTransactions: WalletTransactionRecord[];
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const { orderId, state } = params;
  const reversalWalletTransactions: WalletTransactionRecord[] = [];
  const reversedList: ReferralCommissionRecord[] = [];

  // If the caller provides the order object, verify it satisfies the documented return/refund policy
  // (ordinary cancelled or undelivered orders do not trigger commission reversal).
  if (
    params.order &&
    params.order.status !== 'returned' &&
    params.order.returnRequestStatus !== 'approved' &&
    !params.order.returnFeeDeducted
  ) {
    return {
      reversedCommissions: [],
      reversalWalletTransactions: [],
    };
  }

  for (const [commId, comm] of state.commissionsById.entries()) {
    if (comm.orderId !== orderId || comm.status !== 'completed') {
      continue;
    }

    const reversalTxnId = `REV-WTX-${commId}`;
    if (state.walletTransactionsById.has(reversalTxnId)) {
      continue;
    }

    const existingWallet = state.walletsByUid.get(comm.beneficiaryUid);
    if (!existingWallet) {
      continue;
    }

    const currentAvailable = Number(existingWallet.availableBalanceBdt) || 0;
    const deductedFromAvailable = Math.max(
      0,
      Math.min(currentAvailable, comm.commissionAmountBdt)
    );
    const shortfall =
      Math.round((comm.commissionAmountBdt - deductedFromAvailable) * 100) / 100;
    const nextAvailable =
      Math.round((currentAvailable - comm.commissionAmountBdt) * 100) / 100;
    const nextAdjusted =
      Math.round((existingWallet.totalAdjustedBdt - comm.commissionAmountBdt) * 100) / 100;
    const nextOutstanding =
      Math.round(((existingWallet.outstandingReturnChargesBdt || 0) + shortfall) * 100) / 100;

    const updatedWallet: ResellerWalletRecord = {
      ...existingWallet,
      availableBalanceBdt: nextAvailable,
      totalAdjustedBdt: nextAdjusted,
      outstandingReturnChargesBdt: nextOutstanding,
      updatedAt: nowIso,
    };

    const reversalTxn: WalletTransactionRecord = {
      transactionId: reversalTxnId,
      resellerUid: comm.beneficiaryUid,
      orderId,
      withdrawalRequestId: '',
      type: 'referral_commission_reversal',
      direction: 'debit',
      amount: comm.commissionAmountBdt,
      balanceAfterBdt: nextAvailable,
      currency: 'BDT',
      status: 'completed',
      description: `রিটার্ন/বাতিল অর্ডার রেফারেল কমিশন সমন্বয় (জেনারেশন ${comm.generation}) — অর্ডার #${orderId} (${params.reason})`,
      processedBy: params.processedByUid,
      idempotencyKey: `idem_rev_ref_comm_${orderId}_gen_${comm.generation}`,
      referralGeneration: comm.generation,
      referredResellerUid: comm.referredResellerUid,
      commissionSource: `Generation ${comm.generation} Reversal`,
      commissionPercentage: comm.commissionPercentage,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const updatedComm: ReferralCommissionRecord = {
      ...comm,
      status: 'reversed',
      reversalReference: reversalTxnId,
      reversedAt: nowIso,
      reversalReason: params.reason,
      updatedAt: nowIso,
    };

    state.walletsByUid.set(comm.beneficiaryUid, updatedWallet);
    state.walletTransactionsById.set(reversalTxnId, reversalTxn);
    state.commissionsById.set(commId, updatedComm);

    reversedList.push(updatedComm);
    reversalWalletTransactions.push(reversalTxn);
  }

  return {
    reversedCommissions: reversedList,
    reversalWalletTransactions,
  };
}

/**
 * Reconciles pending referral commission records created while payouts were disabled.
 * - Preserves all historical records (never discards).
 * - Validates each pending record against the approved formula (`reseller_net_profit_excluding_delivery`)
 *   and delivered-order status (`order.status === 'delivered'`).
 * - Processes only valid, unpaid, unreversed records using deterministic IDs (`COMM-{orderId}-G{gen}`)
 *   and atomic Main Wallet updates.
 * - Never recreates or double-credits commissions that have already been paid or reversed.
 * - Leaves any ambiguous or inconsistent record in `pending_admin_review` state with an explicit `reviewReason`.
 * - Records an immutable Admin Audit Log entry summarizing the reconciliation run.
 */
export function reconcilePendingReferralCommissionsInState(params: {
  pendingRecords?: ReferralCommissionRecord[];
  ordersById: ReadonlyMap<string, OrderRecord>;
  state: InMemoryReferralLedgerState;
  processedByUid: string;
  processedByEmail?: string;
  nowIso?: string;
}): {
  reconciledCount: number;
  reconciledTotalAmountBdt: number;
  leftPendingForReviewCount: number;
  skippedAlreadyPaidOrReversedCount: number;
  skippedIneligibleOrderCount: number;
  reconciledCommissions: ReferralCommissionRecord[];
  leftPendingForReview: ReferralCommissionRecord[];
  createdWalletTransactions: WalletTransactionRecord[];
  auditLogEntry: {
    logId: string;
    actionType: 'referral_pending_commissions_reconciled';
    adminUid: string;
    adminEmail: string;
    targetCollection: 'referralCommissions';
    targetId: 'reconciliation_batch';
    summaryBn: string;
    detailsJson: string;
    createdAt: string;
  };
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const { ordersById, state } = params;
  const adminUid = params.processedByUid || 'super_admin';
  const adminEmail = params.processedByEmail || 'smhasibur01324@gmail.com';

  // Collect candidate pending records from explicit input and state.commissionsById
  const candidateMap = new Map<string, ReferralCommissionRecord>();
  for (const [id, rec] of state.commissionsById.entries()) {
    if (
      rec.status === 'skipped_payouts_disabled' ||
      rec.status === 'pending_reconciliation' ||
      rec.status === 'pending_admin_review'
    ) {
      candidateMap.set(id, rec);
    }
  }
  if (Array.isArray(params.pendingRecords)) {
    for (const rec of params.pendingRecords) {
      if (rec && rec.commissionId) {
        candidateMap.set(rec.commissionId, rec);
      }
    }
  }

  const reconciledCommissions: ReferralCommissionRecord[] = [];
  const leftPendingForReview: ReferralCommissionRecord[] = [];
  const createdWalletTransactions: WalletTransactionRecord[] = [];
  let reconciledTotalAmountBdt = 0;
  let skippedAlreadyPaidOrReversedCount = 0;
  let skippedIneligibleOrderCount = 0;

  for (const [, pendingRec] of candidateMap.entries()) {
    const gen = pendingRec.generation;
    const orderId = String(pendingRec.orderId || '').trim();
    const deterministicCommId =
      orderId && [1, 2, 3, 4, 5].includes(gen)
        ? `COMM-${orderId}-G${gen}`
        : pendingRec.commissionId;
    const deterministicWalletTxnId = `WTX-${deterministicCommId}`;

    // 1. Check if already paid or reversed (prevent duplicate credits)
    const existingInState = state.commissionsById.get(deterministicCommId);
    if (
      pendingRec.status === 'completed' ||
      pendingRec.status === 'reversed' ||
      existingInState?.status === 'completed' ||
      existingInState?.status === 'reversed' ||
      state.walletTransactionsById.has(deterministicWalletTxnId)
    ) {
      skippedAlreadyPaidOrReversedCount += 1;
      continue;
    }

    // 2. Structural & ambiguity checks
    if (
      !orderId ||
      ![1, 2, 3, 4, 5].includes(gen) ||
      !pendingRec.beneficiaryUid ||
      !pendingRec.referredResellerUid ||
      pendingRec.beneficiaryUid === pendingRec.referredResellerUid ||
      pendingRec.commissionId !== deterministicCommId
    ) {
      const reviewRec: ReferralCommissionRecord = {
        ...pendingRec,
        status: 'pending_admin_review',
        reviewReason: 'AMBIGUOUS_RECORD_STRUCTURE_OR_ID_MISMATCH',
        updatedAt: nowIso,
      };
      state.commissionsById.set(pendingRec.commissionId, reviewRec);
      leftPendingForReview.push(reviewRec);
      continue;
    }

    // 3. Verify authoritative order exists
    const order = ordersById.get(orderId);
    if (!order) {
      const reviewRec: ReferralCommissionRecord = {
        ...pendingRec,
        status: 'pending_admin_review',
        reviewReason: 'MISSING_ORDER_FOR_VERIFICATION',
        updatedAt: nowIso,
      };
      state.commissionsById.set(deterministicCommId, reviewRec);
      leftPendingForReview.push(reviewRec);
      continue;
    }

    // 4. Verify order belongs to referredResellerUid
    const orderResellerUid = String(order.ownerUid || order.resellerUid || '').trim();
    if (!orderResellerUid || orderResellerUid !== pendingRec.referredResellerUid) {
      const reviewRec: ReferralCommissionRecord = {
        ...pendingRec,
        status: 'pending_admin_review',
        reviewReason: 'ORDER_OWNER_MISMATCH',
        updatedAt: nowIso,
      };
      state.commissionsById.set(deterministicCommId, reviewRec);
      leftPendingForReview.push(reviewRec);
      continue;
    }

    // 5. Verify immutable 5-generation upline relationship and active beneficiary status
    const upline = resolveFiveGenerationUplineChain(orderResellerUid, state.nodesByUid);
    const matchingUpline = upline.find((u) => u.generation === gen);
    if (
      !matchingUpline ||
      matchingUpline.beneficiary.uid !== pendingRec.beneficiaryUid ||
      matchingUpline.beneficiary.accountStatus !== 'active'
    ) {
      const reviewRec: ReferralCommissionRecord = {
        ...pendingRec,
        status: 'pending_admin_review',
        reviewReason: 'UPLINE_RELATIONSHIP_OR_BENEFICIARY_STATUS_INCONSISTENT',
        updatedAt: nowIso,
      };
      state.commissionsById.set(deterministicCommId, reviewRec);
      leftPendingForReview.push(reviewRec);
      continue;
    }

    // 6. Verify delivered-order status and approved commission formula
    const baseEval = computeEligibleOrderCommissionBaseBdt(order, state.settings);
    if (!baseEval.eligible || baseEval.eligibleBaseBdt <= 0) {
      // Order is undelivered, cancelled, returned, or has zero/negative eligible profit
      skippedIneligibleOrderCount += 1;
      continue;
    }

    const genSetting = state.settings.generations[gen];
    const approvedCapForGen = APPROVED_GENERATION_MAX_RATES[gen];
    const maxSingleCap = Math.min(
      state.settings.maxSingleGenerationPercentage || MAX_SINGLE_GENERATION_COMMISSION_PERCENTAGE,
      approvedCapForGen
    );
    if (
      !genSetting ||
      !genSetting.enabled ||
      genSetting.percentage <= 0 ||
      genSetting.percentage > maxSingleCap
    ) {
      skippedIneligibleOrderCount += 1;
      continue;
    }

    const expectedAmountBdt =
      Math.round(((baseEval.eligibleBaseBdt * genSetting.percentage) / 100) * 100) / 100;
    if (expectedAmountBdt <= 0) {
      skippedIneligibleOrderCount += 1;
      continue;
    }

    // 7. If the pending record had a pre-computed amount or base that conflicts with the approved formula,
    // leave it pending for admin review instead of guessing.
    if (
      (pendingRec.commissionAmountBdt > 0 &&
        Math.abs(pendingRec.commissionAmountBdt - expectedAmountBdt) > 0.01) ||
      (pendingRec.eligibleCommissionBaseBdt > 0 &&
        Math.abs(pendingRec.eligibleCommissionBaseBdt - baseEval.eligibleBaseBdt) > 0.01) ||
      (pendingRec.commissionPercentage > 0 &&
        pendingRec.commissionPercentage > maxSingleCap)
    ) {
      const reviewRec: ReferralCommissionRecord = {
        ...pendingRec,
        status: 'pending_admin_review',
        reviewReason: `FORMULA_AMOUNT_MISMATCH_EXPECTED_${expectedAmountBdt}_GOT_${pendingRec.commissionAmountBdt}`,
        updatedAt: nowIso,
      };
      state.commissionsById.set(deterministicCommId, reviewRec);
      leftPendingForReview.push(reviewRec);
      continue;
    }

    // 8. Credit Main Reseller Wallet atomically with existing liability/return-charge offset rules
    const beneficiaryUid = matchingUpline.beneficiary.uid;
    const existingWallet = state.walletsByUid.get(beneficiaryUid) || {
      resellerUid: beneficiaryUid,
      ownerUid: beneficiaryUid,
      availableBalanceBdt: 0,
      pendingProfitBdt: 0,
      settledProfitBdt: 0,
      totalCreditedEarningsBdt: 0,
      reservedWithdrawalBdt: 0,
      totalWithdrawnBdt: 0,
      totalAdjustedBdt: 0,
      outstandingReturnChargesBdt: 0,
      totalReturnChargesBdt: 0,
      totalDeliveryRefundsBdt: 0,
      totalDepositsBdt: 0,
      currency: 'BDT',
      updatedAt: nowIso,
      hasWalletDocument: true,
    };

    const currentAvailable = Number(existingWallet.availableBalanceBdt) || 0;
    const currentOutstanding = Math.max(
      0,
      Number(existingWallet.outstandingReturnChargesBdt) || 0
    );
    const returnOffset = Math.min(currentOutstanding, expectedAmountBdt);
    const nextOutstanding = Math.max(
      0,
      Math.round((currentOutstanding - returnOffset) * 100) / 100
    );
    const nextAvailable =
      Math.round((currentAvailable + expectedAmountBdt) * 100) / 100;
    const nextTotalCredited =
      Math.round((existingWallet.totalCreditedEarningsBdt + expectedAmountBdt) * 100) / 100;
    const nextSettledProfit =
      Math.round(
        ((existingWallet.settledProfitBdt ?? existingWallet.totalCreditedEarningsBdt) +
          expectedAmountBdt) *
          100
      ) / 100;

    const updatedWallet: ResellerWalletRecord = {
      ...existingWallet,
      availableBalanceBdt: nextAvailable,
      totalCreditedEarningsBdt: nextTotalCredited,
      settledProfitBdt: nextSettledProfit,
      outstandingReturnChargesBdt: nextOutstanding,
      updatedAt: nowIso,
      hasWalletDocument: true,
    };

    const idempotencyKey = `idem_ref_comm_${orderId}_gen_${gen}`;
    const walletTxn: WalletTransactionRecord = {
      transactionId: deterministicWalletTxnId,
      resellerUid: beneficiaryUid,
      orderId,
      withdrawalRequestId: '',
      type: 'referral_commission_credit',
      direction: 'credit',
      amount: expectedAmountBdt,
      balanceAfterBdt: nextAvailable,
      currency: 'BDT',
      status: 'completed',
      description: `রেফারেল কমিশন সমন্বয় (জেনারেশন ${gen} · ${genSetting.percentage}%) — অর্ডার #${orderId}`,
      processedBy: adminUid,
      idempotencyKey,
      referralGeneration: gen,
      referredResellerUid: orderResellerUid,
      commissionSource: `Generation ${gen} Referral Commission (Reconciled)`,
      commissionPercentage: genSetting.percentage,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const completedRecord: ReferralCommissionRecord = {
      ...pendingRec,
      commissionId: deterministicCommId,
      beneficiaryUid,
      referredResellerUid: orderResellerUid,
      generation: gen,
      orderId,
      eligibleCommissionBaseBdt: baseEval.eligibleBaseBdt,
      commissionPercentage: genSetting.percentage,
      commissionAmountBdt: expectedAmountBdt,
      calculationBaseSnapshot: state.settings.calculationBase,
      status: 'completed',
      walletTransactionId: deterministicWalletTxnId,
      idempotencyKey,
      updatedAt: nowIso,
    };

    state.walletsByUid.set(beneficiaryUid, updatedWallet);
    state.walletTransactionsById.set(deterministicWalletTxnId, walletTxn);
    state.commissionsById.set(deterministicCommId, completedRecord);

    reconciledCommissions.push(completedRecord);
    createdWalletTransactions.push(walletTxn);
    reconciledTotalAmountBdt =
      Math.round((reconciledTotalAmountBdt + expectedAmountBdt) * 100) / 100;
  }

  const logId = `AUDIT-REFREC-${Date.now()}`;
  const auditLogEntry = {
    logId,
    actionType: 'referral_pending_commissions_reconciled' as const,
    adminUid,
    adminEmail,
    targetCollection: 'referralCommissions' as const,
    targetId: 'reconciliation_batch' as const,
    summaryBn: `পেন্ডিং রেফারেল কমিশন রিকনসিলিয়েশন সম্পন্ন: নিষ্পত্তিকৃত ${reconciledCommissions.length}টি (৳${reconciledTotalAmountBdt}), রিভিউয়ের জন্য স্থগিত ${leftPendingForReview.length}টি।`,
    detailsJson: JSON.stringify({
      reconciledCount: reconciledCommissions.length,
      reconciledTotalAmountBdt,
      leftPendingForReviewCount: leftPendingForReview.length,
      skippedAlreadyPaidOrReversedCount,
      skippedIneligibleOrderCount,
      reconciledCommissionIds: reconciledCommissions.map((c) => c.commissionId),
      leftPendingIds: leftPendingForReview.map((c) => ({
        commissionId: c.commissionId,
        reviewReason: c.reviewReason,
      })),
    }).slice(0, 1950),
    createdAt: nowIso,
  };

  return {
    reconciledCount: reconciledCommissions.length,
    reconciledTotalAmountBdt,
    leftPendingForReviewCount: leftPendingForReview.length,
    skippedAlreadyPaidOrReversedCount,
    skippedIneligibleOrderCount,
    reconciledCommissions,
    leftPendingForReview,
    createdWalletTransactions,
    auditLogEntry,
  };
}

/**
 * Reconciles and audits a reseller's Main Wallet against their ledger transactions,
 * referral commission records, and withdrawal requests.
 * - Verifies:
 *   availableBalanceBdt === totalCreditedEarningsBdt + totalAdjustedBdt - reservedWithdrawalBdt - totalWithdrawnBdt
 * - Detects any double-counted transactions, duplicate idempotency keys, duplicate (orderId, generation) commissions,
 *   or return liability double deductions.
 */
export function reconcileAndAuditResellerWalletState(params: {
  resellerUid: string;
  wallet: ResellerWalletRecord | null;
  transactions: readonly WalletTransactionRecord[];
  commissions: readonly ReferralCommissionRecord[];
  withdrawals?: ReadonlyArray<{
    requestId: string;
    resellerUid: string;
    amountBdt: number;
    status: string;
  }>;
}): {
  reconciled: boolean;
  doubleCountDetected: boolean;
  discrepancies: string[];
  breakdown: {
    orderEarningsCreditedBdt: number;
    referralCommissionsCreditedBdt: number;
    totalCreditedEarningsBdt: number;
    referralCommissionsReversedBdt: number;
    otherAdjustmentsBdt: number;
    totalAdjustedBdt: number;
    reservedWithdrawalBdt: number;
    totalWithdrawnBdt: number;
    outstandingReturnChargesBdt: number;
    expectedAvailableBalanceBdt: number;
    actualAvailableBalanceBdt: number;
  };
} {
  const { resellerUid, wallet } = params;
  const txns = params.transactions.filter((t) => t.resellerUid === resellerUid);
  const comms = params.commissions.filter((c) => c.beneficiaryUid === resellerUid);
  const wds = (params.withdrawals || []).filter((w) => w.resellerUid === resellerUid);

  const discrepancies: string[] = [];
  let doubleCountDetected = false;

  const seenTxnIds = new Set<string>();
  const seenIdempotencyKeys = new Set<string>();
  let orderEarningsCreditedBdt = 0;
  let referralCommissionsCreditedBdt = 0;
  let referralCommissionsReversedBdt = 0;
  let otherAdjustmentsBdt = 0;

  for (const txn of txns) {
    if (seenTxnIds.has(txn.transactionId)) {
      doubleCountDetected = true;
      discrepancies.push(`DUPLICATE_TRANSACTION_ID:${txn.transactionId}`);
      continue;
    }
    seenTxnIds.add(txn.transactionId);

    if (txn.idempotencyKey) {
      if (seenIdempotencyKeys.has(txn.idempotencyKey)) {
        doubleCountDetected = true;
        discrepancies.push(`DUPLICATE_IDEMPOTENCY_KEY:${txn.idempotencyKey}`);
        continue;
      }
      seenIdempotencyKeys.add(txn.idempotencyKey);
    }

    const amt = Math.round((Number(txn.amount) || 0) * 100) / 100;
    if (txn.type === 'order_earnings_credit' && txn.status === 'completed') {
      orderEarningsCreditedBdt = Math.round((orderEarningsCreditedBdt + amt) * 100) / 100;
    } else if (txn.type === 'referral_commission_credit' && txn.status === 'completed') {
      referralCommissionsCreditedBdt =
        Math.round((referralCommissionsCreditedBdt + amt) * 100) / 100;
    } else if (txn.type === 'referral_commission_reversal' && txn.status === 'completed') {
      referralCommissionsReversedBdt =
        Math.round((referralCommissionsReversedBdt + amt) * 100) / 100;
    } else if (
      (txn.type === 'authorized_reversal' ||
        txn.type === 'authorized_adjustment' ||
        txn.type === 'admin_manual_adjustment' ||
        txn.type === 'delivery_charge_refund' ||
        txn.type === 'return_charge' ||
        txn.type === 'order_delivery_payment' ||
        txn.type === 'order_full_payment' ||
        txn.type === 'order_partial_payment' ||
        txn.type === 'wallet_deposit') &&
      (txn.status === 'completed' || txn.status === 'pending_offset')
    ) {
      if (txn.direction === 'credit') {
        otherAdjustmentsBdt = Math.round((otherAdjustmentsBdt + amt) * 100) / 100;
      } else {
        otherAdjustmentsBdt = Math.round((otherAdjustmentsBdt - amt) * 100) / 100;
      }
    }
  }

  // Verify commission records for duplicate (orderId, generation)
  const seenOrderGen = new Set<string>();
  let commRecordsCreditedSum = 0;
  let commRecordsReversedSum = 0;
  for (const c of comms) {
    const key = `${c.orderId}::G${c.generation}`;
    if (seenOrderGen.has(key)) {
      doubleCountDetected = true;
      discrepancies.push(`DUPLICATE_ORDER_GENERATION_COMMISSION:${key}`);
    }
    seenOrderGen.add(key);

    if (c.status === 'completed' || c.status === 'reversed') {
      commRecordsCreditedSum =
        Math.round((commRecordsCreditedSum + c.commissionAmountBdt) * 100) / 100;
    }
    if (c.status === 'reversed') {
      commRecordsReversedSum =
        Math.round((commRecordsReversedSum + c.commissionAmountBdt) * 100) / 100;
    }
  }

  if (
    comms.length > 0 &&
    Math.abs(commRecordsCreditedSum - referralCommissionsCreditedBdt) > 0.01
  ) {
    discrepancies.push(
      `COMMISSION_LEDGER_VS_WALLET_TXN_MISMATCH:${commRecordsCreditedSum}_VS_${referralCommissionsCreditedBdt}`
    );
  }
  if (
    comms.length > 0 &&
    Math.abs(commRecordsReversedSum - referralCommissionsReversedBdt) > 0.01
  ) {
    discrepancies.push(
      `REVERSAL_LEDGER_VS_WALLET_TXN_MISMATCH:${commRecordsReversedSum}_VS_${referralCommissionsReversedBdt}`
    );
  }

  const totalCreditedEarningsBdt =
    Math.round((orderEarningsCreditedBdt + referralCommissionsCreditedBdt) * 100) / 100;
  const totalAdjustedBdt =
    Math.round((otherAdjustmentsBdt - referralCommissionsReversedBdt) * 100) / 100;

  let computedReserved = 0;
  let computedWithdrawn = 0;
  for (const w of wds) {
    if (w.status === 'pending' || w.status === 'approved' || w.status === 'processing') {
      computedReserved = Math.round((computedReserved + w.amountBdt) * 100) / 100;
    } else if (w.status === 'paid') {
      computedWithdrawn = Math.round((computedWithdrawn + w.amountBdt) * 100) / 100;
    }
  }

  const reservedWithdrawalBdt =
    wds.length > 0
      ? computedReserved
      : Math.round((Number(wallet?.reservedWithdrawalBdt) || 0) * 100) / 100;
  const totalWithdrawnBdt =
    wds.length > 0
      ? computedWithdrawn
      : Math.round((Number(wallet?.totalWithdrawnBdt) || 0) * 100) / 100;
  const outstandingReturnChargesBdt =
    Math.round((Number(wallet?.outstandingReturnChargesBdt) || 0) * 100) / 100;

  const expectedAvailableBalanceBdt =
    Math.round(
      (totalCreditedEarningsBdt +
        totalAdjustedBdt -
        reservedWithdrawalBdt -
        totalWithdrawnBdt) *
        100
    ) / 100;
  const actualAvailableBalanceBdt = wallet
    ? Math.round((Number(wallet.availableBalanceBdt) || 0) * 100) / 100
    : expectedAvailableBalanceBdt;

  if (wallet) {
    if (Math.abs(wallet.totalCreditedEarningsBdt - totalCreditedEarningsBdt) > 0.01) {
      discrepancies.push(
        `TOTAL_CREDITED_MISMATCH:expected=${totalCreditedEarningsBdt},actual=${wallet.totalCreditedEarningsBdt}`
      );
    }
    if (Math.abs(wallet.totalAdjustedBdt - totalAdjustedBdt) > 0.01) {
      discrepancies.push(
        `TOTAL_ADJUSTED_MISMATCH:expected=${totalAdjustedBdt},actual=${wallet.totalAdjustedBdt}`
      );
    }
    if (Math.abs(actualAvailableBalanceBdt - expectedAvailableBalanceBdt) > 0.01) {
      doubleCountDetected = true;
      discrepancies.push(
        `AVAILABLE_BALANCE_MISMATCH:expected=${expectedAvailableBalanceBdt},actual=${actualAvailableBalanceBdt}`
      );
    }
  }

  return {
    reconciled: discrepancies.length === 0 && !doubleCountDetected,
    doubleCountDetected,
    discrepancies,
    breakdown: {
      orderEarningsCreditedBdt,
      referralCommissionsCreditedBdt,
      totalCreditedEarningsBdt,
      referralCommissionsReversedBdt,
      otherAdjustmentsBdt,
      totalAdjustedBdt,
      reservedWithdrawalBdt,
      totalWithdrawnBdt,
      outstandingReturnChargesBdt,
      expectedAvailableBalanceBdt,
      actualAvailableBalanceBdt,
    },
  };
}

/**
 * Validates that a reseller self-profile edit request does NOT attempt to modify
 * restricted fields (`mobileNumber`, `email`, `phone`, `role`, `accountStatus`, `referralCode`, `referredByUid`).
 */
export function validateResellerProfileSelfEditAllowed(
  payload: Record<string, unknown>,
  existingProfile?: Pick<UserDeliveryProfile, 'email' | 'mobileNumber' | 'referralCode' | 'referredByUid'>
): { ok: boolean; errorBn?: string; errorEn?: string } {
  const forbiddenKeys = [
    'email',
    'mobileNumber',
    'phone',
    'role',
    'accountStatus',
    'referralCode',
    'referredByUid',
    'referredByCode',
  ];

  for (const key of forbiddenKeys) {
    if (key in payload && payload[key] !== undefined) {
      if (
        existingProfile &&
        key in existingProfile &&
        payload[key] === (existingProfile as Record<string, unknown>)[key]
      ) {
        continue;
      }
      return {
        ok: false,
        errorBn:
          'আপনার মোবাইল নম্বর বা ইমেইল ঠিকানা সরাসরি পরিবর্তন করা যাবে না। পরিবর্তনের জন্য অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।',
        errorEn:
          'To change your mobile number or email address, please contact Support.',
      };
    }
  }

  return { ok: true };
}

/**
 * Validates an Admin-authorized update to a reseller's email address or mobile number.
 */
export function validateAdminUserContactUpdate(params: {
  isAdminAuthorized: boolean;
  targetUid: string;
  newEmail?: string;
  newMobileNumber?: string;
  reason: string;
  allUsers: ReadonlyArray<Pick<UserDeliveryProfile, 'uid' | 'email' | 'mobileNumber'>>;
}): {
  ok: boolean;
  errorCode?:
    | 'UNAUTHORIZED_ADMIN'
    | 'REASON_REQUIRED'
    | 'USER_NOT_FOUND'
    | 'INVALID_EMAIL_FORMAT'
    | 'INVALID_MOBILE_FORMAT'
    | 'DUPLICATE_EMAIL'
    | 'DUPLICATE_MOBILE'
    | 'NO_CHANGES';
  messageBn: string;
  messageEn: string;
  normalizedEmail?: string;
  normalizedMobile?: string;
  maskedOldEmail?: string;
  maskedNewEmail?: string;
  maskedOldMobile?: string;
  maskedNewMobile?: string;
} {
  if (!params.isAdminAuthorized) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED_ADMIN',
      messageBn: 'শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন ব্যবহারকারীর ইমেইল বা মোবাইল পরিবর্তন করতে পারবেন।',
      messageEn: 'Only an authorized Admin can update a user email or mobile number.',
    };
  }

  const trimmedReason = (params.reason || '').trim();
  if (trimmedReason.length < 5) {
    return {
      ok: false,
      errorCode: 'REASON_REQUIRED',
      messageBn: 'ইমেইল বা মোবাইল নম্বর পরিবর্তনের সুনির্দিষ্ট কারণ (কমপক্ষে ৫ অক্ষর) উল্লেখ করা বাধ্যতামূলক।',
      messageEn: 'A valid reason (minimum 5 characters) is required for updating contact details.',
    };
  }

  const targetUser = params.allUsers.find((u) => u.uid === params.targetUid);
  if (!targetUser) {
    return {
      ok: false,
      errorCode: 'USER_NOT_FOUND',
      messageBn: 'ব্যবহারকারীর প্রোফাইল খুঁজে পাওয়া যায়নি।',
      messageEn: 'Target user profile not found.',
    };
  }

  const nextEmail =
    params.newEmail !== undefined ? params.newEmail.trim().toLowerCase() : targetUser.email.trim().toLowerCase();
  const nextMobileRaw =
    params.newMobileNumber !== undefined ? params.newMobileNumber.trim() : (targetUser.mobileNumber || '').trim();

  const emailChanged = nextEmail !== (targetUser.email || '').trim().toLowerCase();
  const mobileChanged =
    normalizeBdMobileNumber(nextMobileRaw) !== normalizeBdMobileNumber(targetUser.mobileNumber || '');

  if (!emailChanged && !mobileChanged) {
    return {
      ok: false,
      errorCode: 'NO_CHANGES',
      messageBn: 'নতুন ইমেইল বা মোবাইল নম্বর পূর্বের তথ্যের সমান।',
      messageEn: 'No changes detected in email address or mobile number.',
    };
  }

  if (emailChanged) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(nextEmail)) {
      return {
        ok: false,
        errorCode: 'INVALID_EMAIL_FORMAT',
        messageBn: 'প্রদত্ত ইমেইল ঠিকানাটি সঠিক ফরম্যাটে নেই।',
        messageEn: 'Invalid email address format.',
      };
    }
    const duplicateEmailUser = params.allUsers.find(
      (u) => u.uid !== params.targetUid && (u.email || '').trim().toLowerCase() === nextEmail
    );
    if (duplicateEmailUser) {
      return {
        ok: false,
        errorCode: 'DUPLICATE_EMAIL',
        messageBn: 'এই ইমেইল ঠিকানাটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে ব্যবহৃত হচ্ছে।',
        messageEn: 'This email address is already registered to another user.',
      };
    }
  }

  let normalizedMobile = normalizeBdMobileNumber(targetUser.mobileNumber || '');
  if (mobileChanged) {
    if (!isValidBdMobileNumber(nextMobileRaw)) {
      return {
        ok: false,
        errorCode: 'INVALID_MOBILE_FORMAT',
        messageBn: 'সঠিক ১১ ডিজিটের বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।',
        messageEn: 'Invalid Bangladesh mobile number format (expected 01XXXXXXXXX).',
      };
    }
    normalizedMobile = normalizeBdMobileNumber(nextMobileRaw);
    const duplicateMobileUser = params.allUsers.find(
      (u) =>
        u.uid !== params.targetUid &&
        u.mobileNumber &&
        normalizeBdMobileNumber(u.mobileNumber) === normalizedMobile
    );
    if (duplicateMobileUser) {
      return {
        ok: false,
        errorCode: 'DUPLICATE_MOBILE',
        messageBn: 'এই মোবাইল নম্বরটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে নিবন্ধিত রয়েছে।',
        messageEn: 'This mobile number is already registered to another user.',
      };
    }
  }

  const maskEmail = (em: string) => {
    if (!em || !em.includes('@')) return '—';
    const [local, domain] = em.split('@');
    if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
    return `${local.slice(0, 2)}***@${domain}`;
  };

  return {
    ok: true,
    messageBn: 'তথ্য যাচাই সম্পন্ন হয়েছে।',
    messageEn: 'Contact update validated.',
    normalizedEmail: nextEmail,
    normalizedMobile,
    maskedOldEmail: maskEmail(targetUser.email || ''),
    maskedNewEmail: maskEmail(nextEmail),
    maskedOldMobile: maskMobileNumber(targetUser.mobileNumber || ''),
    maskedNewMobile: maskMobileNumber(normalizedMobile),
  };
}

// ============================================================================
// CLIENT-SIDE & BACKEND API HELPERS FOR REFERRAL, NETWORK & COMMISSION SETTINGS
// ============================================================================

async function getCurrentUserIdToken(): Promise<string> {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new Error('অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  return currentUser.getIdToken();
}

/**
 * Validates a referral code via the backend API (and Firestore `/referralCodes/{code}` fallback)
 * before or during registration.
 */
export async function verifyReferralCodeOnBackend(params: {
  referralCode: string;
  prospectiveUid?: string;
}): Promise<{
  ok: boolean;
  valid: boolean;
  referralCode: string;
  referrerUid: string | null;
  referrerDisplayName?: string;
  messageBn: string;
}> {
  const normalized = normalizeReferralCode(params.referralCode);
  if (!normalized) {
    return {
      ok: true,
      valid: true,
      referralCode: '',
      referrerUid: null,
      messageBn: 'রেফারেল কোড ছাড়াই নিবন্ধন করা যাবে।',
    };
  }

  if (!isValidReferralCodeFormat(normalized)) {
    return {
      ok: false,
      valid: false,
      referralCode: normalized,
      referrerUid: null,
      messageBn: 'রেফারেল কোডটি সঠিক নয়। সঠিক ফরম্যাট: AFH + ৫টি অক্ষর/সংখ্যা (যেমন: AFH72951)।',
    };
  }

  try {
    const res = await fetch('/api/referral/validate-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        referralCode: normalized,
        prospectiveUid: params.prospectiveUid || null,
      }),
    });
    const data = await res.json();
    if (res.ok && data.valid && data.referrerUid) {
      return {
        ok: true,
        valid: true,
        referralCode: normalized,
        referrerUid: data.referrerUid,
        referrerDisplayName: data.referrerDisplayName,
        messageBn: data.messageBn || 'রেফারেল কোড যাচাই সফল হয়েছে।',
      };
    }
    if (res.status === 400 || res.status === 404) {
      return {
        ok: false,
        valid: false,
        referralCode: normalized,
        referrerUid: null,
        messageBn:
          data.messageBn ||
          'প্রদত্ত রেফারেল কোডটি খুঁজে পাওয়া যায়নি অথবা নিষ্ক্রিয়। অনুগ্রহ করে সঠিক কোড দিন।',
      };
    }
  } catch {
    // Fallback to Firestore /referralCodes/{code} if signed in
  }

  if (db && auth?.currentUser) {
    try {
      const codeSnap = await getDoc(doc(db, 'referralCodes', normalized));
      if (codeSnap.exists()) {
        const d = codeSnap.data() as {
          code: string;
          ownerUid: string;
          ownerDisplayName?: string;
          active?: boolean;
        };
        if (d.active !== false && d.ownerUid && d.ownerUid !== params.prospectiveUid) {
          return {
            ok: true,
            valid: true,
            referralCode: normalized,
            referrerUid: d.ownerUid,
            referrerDisplayName: d.ownerDisplayName || 'রিসেলার সদস্য',
            messageBn: 'রেফারেল কোড যাচাই সফল হয়েছে।',
          };
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  return {
    ok: false,
    valid: false,
    referralCode: normalized,
    referrerUid: null,
    messageBn: 'প্রদত্ত রেফারেল কোডটি খুঁজে পাওয়া যায়নি। কোডটি যাচাই করুন অথবা খালি রেখে নিবন্ধন করুন।',
  };
}

/**
 * Registers or synchronizes a user's referral code and immutable referral parent
 * with the backend index and Firestore `/referralCodes/{code}`.
 */
export async function syncUserReferralNodeWithBackend(params: {
  uid: string;
  displayName: string;
  accountStatus: AccountStatus;
  joinedAt: string;
  existingReferralCode?: string;
  referralCodeUsedOnRegistration?: string | null;
  isNewRegistration: boolean;
}): Promise<{
  referralCode: string;
  referredByUid: string | null;
  referredByCode: string | null;
  referralAssignedAt: string | null;
}> {
  let token = '';
  try {
    token = await getCurrentUserIdToken();
  } catch {
    // Continue if token not immediately available
  }

  try {
    const res = await fetch('/api/referral/register-or-sync-node', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.messageBn || 'রেফারেল কোড যাচাই ব্যর্থ হয়েছে।');
    }

    // Best-effort mirror to Firestore /referralCodes/{code}
    if (db && auth?.currentUser && data.referralCode) {
      const codeRef = doc(db, 'referralCodes', data.referralCode);
      setDoc(
        codeRef,
        {
          code: data.referralCode,
          ownerUid: params.uid,
          ownerDisplayName: params.displayName || 'রিসেলার সদস্য',
          active: params.accountStatus === 'active',
          createdAt: params.joinedAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      ).catch(() => {});
    }

    return {
      referralCode: data.referralCode,
      referredByUid: data.referredByUid || null,
      referredByCode: data.referredByCode || null,
      referralAssignedAt: data.referralAssignedAt || null,
    };
  } catch (err) {
    if (params.isNewRegistration && params.referralCodeUsedOnRegistration) {
      throw err;
    }
    const fallbackCode =
      params.existingReferralCode && isValidReferralCodeFormat(params.existingReferralCode)
        ? normalizeReferralCode(params.existingReferralCode)
        : generateReferralCodeCandidate(params.uid, 0);

    return {
      referralCode: fallbackCode,
      referredByUid: null,
      referredByCode: null,
      referralAssignedAt: null,
    };
  }
}

/**
 * Fetches the authenticated reseller's 5-Generation My Network summary and paginated member list.
 */
export async function fetchMyNetworkSummary(params: {
  generation?: ReferralGenerationNumber;
  page?: number;
  pageSize?: number;
}): Promise<MyNetworkSummaryResponse> {
  const token = await getCurrentUserIdToken();
  const q = new URLSearchParams({
    generation: String(params.generation || 1),
    page: String(params.page || 1),
    pageSize: String(params.pageSize || 20),
  });
  const res = await fetch(`/api/referral/my-network?${q.toString()}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.messageBn || 'নেটওয়ার্ক তথ্য লোড করতে সমস্যা হয়েছে।');
  }
  return data.network as MyNetworkSummaryResponse;
}

const REFERRAL_SETTINGS_CACHE_KEY = 'referralSettings:config';
const referralSettingsCache = new TtlReadCache<ReferralCommissionSettings>({
  defaultTtlMs: 60 * 1000,
  maxEntries: 5,
  scope: 'public',
});
const referralSettingsCoalescer = new RequestCoalescer();

/**
 * Fetches the current Referral Commission Settings.
 */
export async function fetchReferralCommissionSettings(): Promise<ReferralCommissionSettings> {
  if (isQuotaCircuitOpen()) {
    return referralSettingsCache.get(REFERRAL_SETTINGS_CACHE_KEY) ?? DEFAULT_REFERRAL_COMMISSION_SETTINGS;
  }

  try {
    const res = await fetch('/api/referral/settings');
    if (res.status === 429) {
      isFirestoreQuotaError(new Error('429 quota exceeded'));
      return referralSettingsCache.get(REFERRAL_SETTINGS_CACHE_KEY) ?? DEFAULT_REFERRAL_COMMISSION_SETTINGS;
    }
    if (res.ok) {
      const data = await res.json();
      if (data?.settings) {
        const settings = data.settings as ReferralCommissionSettings;
        referralSettingsCache.set(REFERRAL_SETTINGS_CACHE_KEY, settings);
        return settings;
      }
    }
  } catch {
    // Fallback to Firestore or defaults for non-quota errors
  }

  if (db && !isQuotaCircuitOpen()) {
    try {
      const snap = await getDoc(doc(db, 'referralSettings', 'config'));
      if (snap.exists()) {
        const settings = snap.data() as ReferralCommissionSettings;
        referralSettingsCache.set(REFERRAL_SETTINGS_CACHE_KEY, settings);
        return settings;
      }
    } catch (err) {
      isFirestoreQuotaError(err);
    }
  }

  return referralSettingsCache.get(REFERRAL_SETTINGS_CACHE_KEY) ?? DEFAULT_REFERRAL_COMMISSION_SETTINGS;
}

/**
 * Subscribes to live Referral Commission Settings changes via shared multicast stream.
 * Eliminates duplicate parallel REST/getDoc fetch + onSnapshot on mount; uses coalesced
 * fallback fetch ONLY for non-quota onSnapshot failures.
 */
export function subscribeToReferralCommissionSettings(
  onData: (settings: ReferralCommissionSettings) => void
): () => void {
  const cacheKey = REFERRAL_SETTINGS_CACHE_KEY;
  const getInitial = () => referralSettingsCache.get(cacheKey) ?? DEFAULT_REFERRAL_COMMISSION_SETTINGS;

  const fetchFallbackCoalesced = () => {
    if (isQuotaCircuitOpen()) {
      return Promise.resolve(getInitial());
    }
    return referralSettingsCoalescer.coalesce(cacheKey, async () => {
      if (isQuotaCircuitOpen()) return getInitial();
      const settings = await fetchReferralCommissionSettings();
      referralSettingsCache.set(cacheKey, settings);
      return settings;
    });
  };

  if (!db || isQuotaCircuitOpen()) {
    onData(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<ReferralCommissionSettings>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      const ref = doc(db, 'referralSettings', 'config');
      return onSnapshot(
        ref,
        (snap) => {
          if (snap.exists()) {
            const val = snap.data() as ReferralCommissionSettings;
            referralSettingsCache.set(cacheKey, val);
            emit(val);
          } else {
            emit(DEFAULT_REFERRAL_COMMISSION_SETTINGS);
          }
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isQuotaCircuitOpen()) {
            emit(getInitial());
            return;
          }
          void fetchFallbackCoalesced()
            .then((fallback) => emit(fallback))
            .catch(() => {});
        }
      );
    },
  });
}

/**
 * Admin-only update for Referral Commission Settings with full validation and audit log.
 */
export async function adminUpdateReferralCommissionSettings(
  draft: Partial<ReferralCommissionSettings>
): Promise<{
  ok: boolean;
  settings: ReferralCommissionSettings;
  messageBn: string;
}> {
  const token = await getCurrentUserIdToken();
  const res = await fetch('/api/admin/referral/settings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(draft),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.messageBn || 'রেফারেল কমিশন সেটিংস আপডেট ব্যর্থ হয়েছে।');
  }

  if (db && data.settings) {
    try {
      await setDoc(
        doc(db, 'referralSettings', 'config'),
        {
          ...data.settings,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      const adminUid = auth?.currentUser?.uid || 'admin-owner';
      const adminEmail = auth?.currentUser?.email || 'smhasibur01324@gmail.com';
      const logId = `AUDIT-REFSET-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      await setDoc(doc(db, 'adminAuditLogs', logId), {
        logId,
        actionType: 'referral_commission_settings_updated',
        adminUid: adminUid.slice(0, 128),
        adminEmail: adminEmail.slice(0, 160),
        targetCollection: 'referralSettings',
        targetId: 'config',
        summaryBn: `রেফারেল কমিশন সেটিংস আপডেট করা হয়েছে (Payouts: ${data.settings.payoutsEnabled ? 'ON' : 'OFF'}, Base: ${data.settings.calculationBase})`,
        detailsJson: JSON.stringify({
          settings: data.settings,
        }).slice(0, 1950),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Server state already updated
    }
  }

  return {
    ok: true,
    settings: data.settings as ReferralCommissionSettings,
    messageBn: data.messageBn || 'রেফারেল কমিশন সেটিংস সফলভাবে সংরক্ষিত ও অডিট লগে রেকর্ড করা হয়েছে।',
  };
}

/**
 * Settles 5-Generation Referral Commissions in Firestore + Backend when an order is Delivered.
 * Safe, idempotent, and respects the business-owner compliance approval gate.
 */
export async function settleDeliveredOrderReferralCommissionsAtomically(
  order: OrderRecord
): Promise<{
  settled: boolean;
  reasonCode: string;
  commissionsCount: number;
}> {
  if (order.status !== 'delivered') {
    return { settled: false, reasonCode: 'ORDER_NOT_DELIVERED', commissionsCount: 0 };
  }

  try {
    const token = await getCurrentUserIdToken();
    const res = await fetch('/api/admin/referral/settle-order-commissions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ order }),
    });
    const data = await res.json();
    if (!res.ok || !data.settled || !Array.isArray(data.createdCommissions)) {
      return {
        settled: false,
        reasonCode: data.reasonCode || 'NOT_SETTLED',
        commissionsCount: 0,
      };
    }

    // Mirror created commissions and Main Wallet credits into Firestore atomically
    if (db && data.createdCommissions.length > 0) {
      for (const comm of data.createdCommissions as ReferralCommissionRecord[]) {
        try {
          await runTransaction(db, async (transaction) => {
            const commRef = doc(db, 'referralCommissions', comm.commissionId);
            const walletTxnId = comm.walletTransactionId || `WTX-${comm.commissionId}`;
            const walletTxnRef = doc(db, 'walletTransactions', walletTxnId);
            const walletRef = doc(db, 'resellerWallets', comm.beneficiaryUid);

            const [commSnap, walletTxnSnap, walletSnap] = await Promise.all([
              transaction.get(commRef),
              transaction.get(walletTxnRef),
              transaction.get(walletRef),
            ]);

            // Authoritative Firestore transaction idempotency check
            if (commSnap.exists() || walletTxnSnap.exists()) {
              return;
            }

            let currentAvailable = 0;
            let currentTotalCredited = 0;
            let currentSettled = 0;
            let currentReserved = 0;
            let currentWithdrawn = 0;
            let currentAdjusted = 0;
            let currentOutstanding = 0;
            let currentTotalReturnCharges = 0;
            let currentTotalDeliveryRefunds = 0;
            let currentTotalDeposits = 0;

            if (walletSnap.exists()) {
              const wd = walletSnap.data();
              currentAvailable = Number(wd.availableBalanceBdt) || 0;
              currentTotalCredited = Number(wd.totalCreditedEarningsBdt) || 0;
              currentSettled = Number(wd.settledProfitBdt ?? wd.totalCreditedEarningsBdt) || 0;
              currentReserved = Number(wd.reservedWithdrawalBdt) || 0;
              currentWithdrawn = Number(wd.totalWithdrawnBdt) || 0;
              currentAdjusted = Number(wd.totalAdjustedBdt) || 0;
              currentOutstanding = Math.max(0, Number(wd.outstandingReturnChargesBdt) || 0);
              currentTotalReturnCharges = Math.max(0, Number(wd.totalReturnChargesBdt) || 0);
              currentTotalDeliveryRefunds = Math.max(0, Number(wd.totalDeliveryRefundsBdt) || 0);
              currentTotalDeposits = Math.max(0, Number(wd.totalDepositsBdt) || 0);
            }

            const returnOffset = Math.min(currentOutstanding, comm.commissionAmountBdt);
            const nextOutstanding = Math.max(
              0,
              Math.round((currentOutstanding - returnOffset) * 100) / 100
            );
            const nextAvailable =
              Math.round((currentAvailable + comm.commissionAmountBdt) * 100) / 100;
            const nextTotalCredited =
              Math.round((currentTotalCredited + comm.commissionAmountBdt) * 100) / 100;
            const nextSettled =
              Math.round((currentSettled + comm.commissionAmountBdt) * 100) / 100;

            transaction.set(
              walletRef,
              {
                resellerUid: comm.beneficiaryUid,
                ownerUid: comm.beneficiaryUid,
                hasWalletDocument: true,
                availableBalanceBdt: nextAvailable,
                settledProfitBdt: nextSettled,
                totalCreditedEarningsBdt: nextTotalCredited,
                reservedWithdrawalBdt: currentReserved,
                totalWithdrawnBdt: currentWithdrawn,
                totalAdjustedBdt: currentAdjusted,
                outstandingReturnChargesBdt: nextOutstanding,
                totalReturnChargesBdt: currentTotalReturnCharges,
                totalDeliveryRefundsBdt: currentTotalDeliveryRefunds,
                totalDepositsBdt: currentTotalDeposits,
                currency: 'BDT',
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );

            transaction.set(walletTxnRef, {
              transactionId: walletTxnId,
              resellerUid: comm.beneficiaryUid,
              orderId: comm.orderId,
              withdrawalRequestId: '',
              type: 'referral_commission_credit',
              direction: 'credit',
              amount: comm.commissionAmountBdt,
              balanceAfterBdt: nextAvailable,
              currency: 'BDT',
              status: 'completed',
              description: `রেফারেল কমিশন (জেনারেশন ${comm.generation} · ${comm.commissionPercentage}%) — অর্ডার #${comm.orderId}`,
              processedBy: auth?.currentUser?.uid || 'admin',
              idempotencyKey: comm.idempotencyKey,
              referralGeneration: comm.generation,
              referredResellerUid: comm.referredResellerUid,
              commissionSource: `Generation ${comm.generation} Referral Commission`,
              commissionPercentage: comm.commissionPercentage,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            transaction.set(commRef, {
              commissionId: comm.commissionId,
              beneficiaryUid: comm.beneficiaryUid,
              referredResellerUid: comm.referredResellerUid,
              generation: comm.generation,
              orderId: comm.orderId,
              eligibleCommissionBaseBdt: comm.eligibleCommissionBaseBdt,
              commissionPercentage: comm.commissionPercentage,
              commissionAmountBdt: comm.commissionAmountBdt,
              calculationBaseSnapshot: comm.calculationBaseSnapshot,
              status: 'completed',
              walletTransactionId: walletTxnId,
              idempotencyKey: comm.idempotencyKey,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
        } catch {
          // Server ledger already authoritative
        }
      }
    }

    return {
      settled: true,
      reasonCode: 'SETTLED',
      commissionsCount: data.createdCommissions.length,
    };
  } catch {
    return {
      settled: false,
      reasonCode: 'NETWORK_OR_AUTH_SKIP',
      commissionsCount: 0,
    };
  }
}

/**
 * Reverses any previously settled referral commissions when a delivered order is returned.
 */
export async function reverseOrderReferralCommissionsAtomically(params: {
  orderId: string;
  reason: string;
}): Promise<{ reversedCount: number }> {
  try {
    const token = await getCurrentUserIdToken();
    const res = await fetch('/api/admin/referral/reverse-order-commissions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.reversedCommissions)) {
      return { reversedCount: 0 };
    }

    if (db && data.reversedCommissions.length > 0) {
      for (const comm of data.reversedCommissions as ReferralCommissionRecord[]) {
        try {
          await runTransaction(db, async (transaction) => {
            const commRef = doc(db, 'referralCommissions', comm.commissionId);
            const revTxnId = comm.reversalReference || `REV-WTX-${comm.commissionId}`;
            const revTxnRef = doc(db, 'walletTransactions', revTxnId);
            const walletRef = doc(db, 'resellerWallets', comm.beneficiaryUid);

            const [commSnap, revTxnSnap, walletSnap] = await Promise.all([
              transaction.get(commRef),
              transaction.get(revTxnRef),
              transaction.get(walletRef),
            ]);

            // Authoritative Firestore transaction idempotency check: prevent duplicate reversal adjustments
            if (revTxnSnap.exists()) {
              return;
            }
            if (commSnap.exists() && commSnap.data()?.status === 'reversed') {
              return;
            }

            let nextAvailable = 0;
            if (walletSnap.exists()) {
              const wd = walletSnap.data();
              const currentAvailable = Number(wd.availableBalanceBdt) || 0;
              const currentAdjusted = Number(wd.totalAdjustedBdt) || 0;
              const currentOutstanding = Math.max(0, Number(wd.outstandingReturnChargesBdt) || 0);

              const deducted = Math.max(0, Math.min(currentAvailable, comm.commissionAmountBdt));
              const shortfall =
                Math.round((comm.commissionAmountBdt - deducted) * 100) / 100;
              nextAvailable = Math.round((currentAvailable - comm.commissionAmountBdt) * 100) / 100;

              transaction.set(
                walletRef,
                {
                  ...wd,
                  availableBalanceBdt: nextAvailable,
                  totalAdjustedBdt:
                    Math.round((currentAdjusted - comm.commissionAmountBdt) * 100) / 100,
                  outstandingReturnChargesBdt:
                    Math.round((currentOutstanding + shortfall) * 100) / 100,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              );
            }

            transaction.set(revTxnRef, {
              transactionId: revTxnId,
              resellerUid: comm.beneficiaryUid,
              orderId: comm.orderId,
              withdrawalRequestId: '',
              type: 'referral_commission_reversal',
              direction: 'debit',
              amount: comm.commissionAmountBdt,
              balanceAfterBdt: nextAvailable,
              currency: 'BDT',
              status: 'completed',
              description: `রিটার্ন/বাতিল অর্ডার রেফারেল কমিশন সমন্বয় (জেনারেশন ${comm.generation}) — অর্ডার #${comm.orderId} (${params.reason})`.slice(0, 390),
              processedBy: auth?.currentUser?.uid || 'admin',
              idempotencyKey: `idem_rev_ref_comm_${comm.orderId}_gen_${comm.generation}`,
              referralGeneration: comm.generation,
              referredResellerUid: comm.referredResellerUid,
              commissionSource: `Generation ${comm.generation} Reversal`,
              commissionPercentage: comm.commissionPercentage,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            transaction.set(
              commRef,
              {
                commissionId: comm.commissionId,
                beneficiaryUid: comm.beneficiaryUid,
                referredResellerUid: comm.referredResellerUid,
                generation: comm.generation,
                orderId: comm.orderId,
                eligibleCommissionBaseBdt: comm.eligibleCommissionBaseBdt,
                commissionPercentage: comm.commissionPercentage,
                commissionAmountBdt: comm.commissionAmountBdt,
                calculationBaseSnapshot: comm.calculationBaseSnapshot,
                status: 'reversed',
                walletTransactionId: comm.walletTransactionId || `WTX-${comm.commissionId}`,
                idempotencyKey: comm.idempotencyKey,
                reversalReference: revTxnId,
                reversedAt: comm.reversedAt || new Date().toISOString(),
                reversalReason: (params.reason || 'অর্ডার রিটার্ন').slice(0, 390),
                createdAt: commSnap.exists() ? commSnap.data().createdAt : serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          });
        } catch {
          // Server ledger already authoritative
        }
      }
    }

    return { reversedCount: data.reversedCommissions.length };
  } catch {
    return { reversedCount: 0 };
  }
}

/**
 * Admin-only service to update a reseller's registered Email Address or Mobile Number
 * with validation, duplicate check, Firebase Auth + Firestore synchronization, and audit logging.
 */
export async function adminUpdateUserContactDetails(params: {
  targetUid: string;
  newEmail?: string;
  newMobileNumber?: string;
  reason: string;
}): Promise<{
  ok: boolean;
  updatedEmail: string;
  updatedMobileNumber: string;
  firebaseAuthSyncStatus: string;
  messageBn: string;
}> {
  const token = await getCurrentUserIdToken();
  const res = await fetch('/api/admin/users/update-contact', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.messageBn || 'ব্যবহারকারীর ইমেইল/মোবাইল আপডেট করতে সমস্যা হয়েছে।');
  }

  // Write immutable masked audit log to Firestore /adminAuditLogs/{logId} with serverTimestamp()
  if (db && auth?.currentUser) {
    try {
      const logId =
        typeof data.auditLogId === 'string' && data.auditLogId
          ? data.auditLogId
          : `AUDIT-CONTACT-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      await setDoc(doc(db, 'adminAuditLogs', logId), {
        logId,
        actionType: 'admin_user_contact_update',
        adminUid: auth.currentUser.uid.slice(0, 128),
        adminEmail: (auth.currentUser.email || 'smhasibur01324@gmail.com').slice(0, 160),
        targetCollection: 'users',
        targetId: params.targetUid.slice(0, 128),
        summaryBn: `অ্যাডমিন কর্তৃক ব্যবহারকারীর (${params.targetUid.slice(0, 8)}...) যোগাযোগের তথ্য আপডেট। কারণ: ${params.reason}`.slice(0, 500),
        detailsJson: JSON.stringify({
          reason: params.reason,
          firebaseAuthSyncStatus: data.firebaseAuthSyncStatus,
          maskedOldEmail: data.maskedOldEmail || '—',
          maskedNewEmail: data.maskedNewEmail || '—',
          maskedOldMobile: data.maskedOldMobile || '—',
          maskedNewMobile: data.maskedNewMobile || '—',
        }).slice(0, 1950),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Server audit log already recorded
    }
  }

  return data;
}

/**
 * Fetches Project-Wise Affiliate Commission Settings from backend with Firestore fallback.
 */
export async function fetchAffiliateProjectSettings(): Promise<AffiliateProjectSettingsState> {
  try {
    const res = await fetch('/api/affiliate/project-settings', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = await res.json();
      if (data?.ok && data.settings) {
        return normalizeAffiliateProjectSettingsState(data.settings);
      }
    }
  } catch {
    // Fallback to Firestore below
  }

  if (db) {
    try {
      const snap = await getDoc(doc(db, 'stgSettings', 'affiliate_project_settings'));
      if (snap.exists()) {
        return normalizeAffiliateProjectSettingsState(snap.data());
      }
    } catch {
      // Fall back to defaults
    }
  }

  return buildDefaultAffiliateProjectSettingsState();
}

/**
 * Admin-only update for Project-Wise Affiliate Commission Settings.
 */
export async function adminUpdateAffiliateProjectSettings(
  projectsPayload: Record<string, Partial<AffiliateProjectCommissionRule>>
): Promise<{
  ok: boolean;
  settings: AffiliateProjectSettingsState;
  messageBn: string;
}> {
  const token = await getCurrentUserIdToken();
  const res = await fetch('/api/admin/affiliate/project-settings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ projects: projectsPayload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data.settings) {
    throw new Error(
      data?.messageBn || 'প্রজেক্ট-ভিত্তিক অ্যাফিলিয়েট কমিশন সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।'
    );
  }

  const normalized = normalizeAffiliateProjectSettingsState(data.settings);

  // Mirror to Firestore stgSettings/affiliate_project_settings when Admin client is signed in
  if (db && auth?.currentUser) {
    try {
      await setDoc(
        doc(db, 'stgSettings', 'affiliate_project_settings'),
        {
          ...normalized,
          settingId: 'affiliate_project_settings',
          deliveryChargeBdt: 0,
        },
        { merge: true }
      );
    } catch {
      // Server state is already authoritative
    }
  }

  return {
    ok: true,
    settings: normalized,
    messageBn:
      data.messageBn || 'প্রজেক্ট-ভিত্তিক অ্যাফিলিয়েট কমিশন সেটিংস সফলভাবে সংরক্ষিত হয়েছে।',
  };
}


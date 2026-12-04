/**
 * Al Fatiha Dropshipping Platform — Affiliate System Domain Configuration
 *
 * - Single unified Affiliate System (renamed from Referral System with zero duplicate systems).
 * - Numeric unique Affiliate IDs (8 digits for newly generated accounts, accepting 6–10 digits)
 *   while preserving full backward compatibility with legacy AFHxxxxx codes already in database.
 * - Project-wise Affiliate Commission rules for real, verifiable platform projects only.
 *   Unsupported project stages (such as Lead Generation) are explicitly marked unsupported.
 */

export const AFFILIATE_NUMERIC_ID_REGEX = /^[0-9]{6,10}$/;
export const AFFILIATE_LEGACY_CODE_REGEX = /^AFH[0-9A-Z]{5}$/;
export const AFFILIATE_ANY_VALID_ID_REGEX = /^([0-9]{6,10}|AFH[0-9A-Z]{5})$/;

export function normalizeAffiliateId(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().toUpperCase();
}

export function isValidNumericAffiliateId(raw: string | null | undefined): boolean {
  const normalized = normalizeAffiliateId(raw);
  return AFFILIATE_NUMERIC_ID_REGEX.test(normalized);
}

export function isValidAffiliateIdFormat(
  raw: string | null | undefined,
  options?: { allowLegacy?: boolean }
): boolean {
  const normalized = normalizeAffiliateId(raw);
  if (!normalized) return false;
  if (AFFILIATE_NUMERIC_ID_REGEX.test(normalized)) return true;
  if (options?.allowLegacy !== false && AFFILIATE_LEGACY_CODE_REGEX.test(normalized)) {
    return true;
  }
  return false;
}

/**
 * Generates a deterministic 8-digit numeric Affiliate ID candidate (10000000 – 99999999)
 * from a user seed + collision attempt counter.
 */
export function generateNumericAffiliateIdCandidate(seed: string, attempt = 0): string {
  const input = `affiliate_num::${seed}::attempt_${attempt}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i * 13 + attempt * 37;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const combined = ((BigInt(h1 >>> 0) << 32n) | BigInt(h2 >>> 0)) % 90_000_000n;
  const numericId = 10_000_000n + combined;
  return numericId.toString();
}

export function generateUniqueNumericAffiliateId(
  existingIds: ReadonlySet<string>,
  seedUid: string
): string {
  const normalizedSet = new Set<string>();
  existingIds.forEach((id) => normalizedSet.add(normalizeAffiliateId(id)));

  for (let attempt = 0; attempt < 25_000; attempt += 1) {
    const candidate = generateNumericAffiliateIdCandidate(
      seedUid || `user_${Date.now()}`,
      attempt
    );
    if (!normalizedSet.has(candidate)) {
      return candidate;
    }
  }
  throw new Error('ইউনিক Affiliate ID তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
}

export type AffiliateCommissionType = 'fixed' | 'percentage';

export type AffiliateCommissionStage =
  | 'order_delivered'
  | 'order_completed'
  | 'recharge_completed'
  | 'task_approved_and_paid'
  | 'job_approved'
  | 'unsupported';

export interface AffiliateProjectStageOption {
  value: AffiliateCommissionStage;
  labelBn: string;
  labelEn: string;
}

export interface AffiliateProjectDefinition {
  projectId: string;
  nameBn: string;
  nameEn: string;
  category: 'commerce' | 'services' | 'stg' | 'unsupported';
  supported: boolean;
  unsupportedReasonBn?: string;
  unsupportedReasonEn?: string;
  availableStages: AffiliateProjectStageOption[];
  defaultStage: AffiliateCommissionStage;
  defaultCommissionType: AffiliateCommissionType;
  defaultValue: number;
  defaultEnabled: boolean;
}

export interface AffiliateProjectCommissionRule {
  projectId: string;
  enabled: boolean;
  stage: AffiliateCommissionStage;
  commissionType: AffiliateCommissionType;
  value: number; // BDT for 'fixed', % for 'percentage'
  updatedAt: string;
  updatedByEmail?: string;
}

export interface AffiliateProjectSettingsState {
  version: number;
  updatedAt: string;
  updatedByUid: string;
  updatedByEmail: string;
  projects: Record<string, AffiliateProjectCommissionRule>;
}

/**
 * Only REAL existing projects with REAL verifiable completion/payout events in the platform.
 * Lead Generation is explicitly marked unsupported because no real verified lead conversion
 * backend workflow currently exists.
 */
export const AFFILIATE_MANAGED_PROJECTS: readonly AffiliateProjectDefinition[] = [
  {
    projectId: 'all_products',
    nameBn: 'অল প্রোডাক্টস (ড্রপশিপিং স্টোর)',
    nameEn: 'All Products (Dropshipping Store)',
    category: 'commerce',
    supported: true,
    availableStages: [
      {
        value: 'order_delivered',
        labelBn: 'অর্ডার ডেলিভারি সম্পন্ন হলে (Order Delivered)',
        labelEn: 'On Order Delivered',
      },
    ],
    defaultStage: 'order_delivered',
    defaultCommissionType: 'percentage',
    defaultValue: 5,
    defaultEnabled: true,
  },
  {
    projectId: 'digital_product',
    nameBn: 'ডিজিটাল প্রোডাক্ট (Digital Product)',
    nameEn: 'Digital Product',
    category: 'services',
    supported: true,
    availableStages: [
      {
        value: 'order_completed',
        labelBn: 'ডিজিটাল অর্ডার সম্পন্ন হলে (Order Completed)',
        labelEn: 'On Digital Order Completed',
      },
    ],
    defaultStage: 'order_completed',
    defaultCommissionType: 'percentage',
    defaultValue: 5,
    defaultEnabled: false,
  },
  {
    projectId: 'drive_offer',
    nameBn: 'ড্রাইভ অফার',
    nameEn: 'Drive Offer',
    category: 'services',
    supported: true,
    availableStages: [
      {
        value: 'order_completed',
        labelBn: 'ড্রাইভ অফার অর্ডার সম্পন্ন হলে (Order Completed)',
        labelEn: 'On Drive Offer Completed',
      },
    ],
    defaultStage: 'order_completed',
    defaultCommissionType: 'fixed',
    defaultValue: 5,
    defaultEnabled: false,
  },
  {
    projectId: 'mobile_recharge',
    nameBn: 'মোবাইল রিচার্জ',
    nameEn: 'Mobile Recharge',
    category: 'services',
    supported: true,
    availableStages: [
      {
        value: 'recharge_completed',
        labelBn: 'রিচার্জ সফলভাবে সম্পন্ন হলে (Recharge Completed)',
        labelEn: 'On Recharge Completed',
      },
    ],
    defaultStage: 'recharge_completed',
    defaultCommissionType: 'percentage',
    defaultValue: 1,
    defaultEnabled: false,
  },
  {
    projectId: 'micro_job',
    nameBn: 'মাইক্রো জব',
    nameEn: 'Micro Job',
    category: 'services',
    supported: true,
    availableStages: [
      {
        value: 'task_approved_and_paid',
        labelBn: 'মাইক্রো জব টাস্ক অনুমোদিত ও পেইড হলে (Task Approved & Paid)',
        labelEn: 'On Task Approved & Paid',
      },
    ],
    defaultStage: 'task_approved_and_paid',
    defaultCommissionType: 'percentage',
    defaultValue: 2,
    defaultEnabled: false,
  },
  {
    projectId: 'job_post',
    nameBn: 'জব পোস্ট',
    nameEn: 'Job Post',
    category: 'services',
    supported: true,
    availableStages: [
      {
        value: 'job_approved',
        labelBn: 'জব পোস্ট অ্যাডমিন অনুমোদন করলে (Job Post Approved)',
        labelEn: 'On Job Post Approved',
      },
    ],
    defaultStage: 'job_approved',
    defaultCommissionType: 'percentage',
    defaultValue: 1,
    defaultEnabled: false,
  },
  {
    projectId: 'ecommerce_website',
    nameBn: 'ই-কমার্স ওয়েবসাইট প্যাকেজ',
    nameEn: 'E-Commerce Website',
    category: 'services',
    supported: true,
    availableStages: [
      {
        value: 'order_completed',
        labelBn: 'ওয়েবসাইট অর্ডার সম্পন্ন হলে (Order Completed)',
        labelEn: 'On Website Order Completed',
      },
    ],
    defaultStage: 'order_completed',
    defaultCommissionType: 'fixed',
    defaultValue: 200,
    defaultEnabled: false,
  },
  {
    projectId: 'stg_regular',
    nameBn: 'STG রেগুলার',
    nameEn: 'STG Regular',
    category: 'stg',
    supported: true,
    availableStages: [
      {
        value: 'order_delivered',
        labelBn: 'STG অর্ডার ডেলিভারি সম্পন্ন হলে (Order Delivered)',
        labelEn: 'On STG Order Delivered',
      },
    ],
    defaultStage: 'order_delivered',
    defaultCommissionType: 'percentage',
    defaultValue: 2,
    defaultEnabled: false,
  },
  {
    projectId: 'stg_monthly_bazar',
    nameBn: 'STG মাসের বাজার',
    nameEn: 'STG Monthly Bazar',
    category: 'stg',
    supported: true,
    availableStages: [
      {
        value: 'order_delivered',
        labelBn: 'STG অর্ডার ডেলিভারি সম্পন্ন হলে (Order Delivered)',
        labelEn: 'On STG Order Delivered',
      },
    ],
    defaultStage: 'order_delivered',
    defaultCommissionType: 'percentage',
    defaultValue: 2,
    defaultEnabled: false,
  },
  {
    projectId: 'stg_wholesale',
    nameBn: 'STG হোলসেল',
    nameEn: 'STG Wholesale',
    category: 'stg',
    supported: true,
    availableStages: [
      {
        value: 'order_delivered',
        labelBn: 'STG অর্ডার ডেলিভারি সম্পন্ন হলে (Order Delivered)',
        labelEn: 'On STG Order Delivered',
      },
    ],
    defaultStage: 'order_delivered',
    defaultCommissionType: 'percentage',
    defaultValue: 2,
    defaultEnabled: false,
  },
  {
    projectId: 'lead_generation',
    nameBn: 'লিড জেনারেশন (Lead Generation)',
    nameEn: 'Lead Generation',
    category: 'unsupported',
    supported: false,
    unsupportedReasonBn:
      'Lead Generation মডিউলে বর্তমানে কোনো যাচাইযোগ্য লিড সাবমিশন বা অ্যাপ্রুভাল সার্ভার ইভেন্ট নেই; তাই ভুয়া কমিশন স্টেজ তৈরি করা হয়নি।',
    unsupportedReasonEn:
      'Lead Generation does not currently have a real verified lead submission/conversion backend stage, so commission automation is explicitly disabled.',
    availableStages: [
      {
        value: 'unsupported',
        labelBn: 'সাপোর্টেড নয় (ভেরিফায়েড লিড স্টেজ নেই)',
        labelEn: 'Unsupported (No verified lead stage)',
      },
    ],
    defaultStage: 'unsupported',
    defaultCommissionType: 'fixed',
    defaultValue: 0,
    defaultEnabled: false,
  },
];

export const AFFILIATE_PROJECT_BY_ID: Readonly<Record<string, AffiliateProjectDefinition>> =
  AFFILIATE_MANAGED_PROJECTS.reduce<Record<string, AffiliateProjectDefinition>>((acc, item) => {
    acc[item.projectId] = item;
    return acc;
  }, {});

export function buildDefaultAffiliateProjectSettingsState(
  nowIso = new Date().toISOString()
): AffiliateProjectSettingsState {
  const projects: Record<string, AffiliateProjectCommissionRule> = {};
  for (const def of AFFILIATE_MANAGED_PROJECTS) {
    projects[def.projectId] = {
      projectId: def.projectId,
      enabled: def.supported ? def.defaultEnabled : false,
      stage: def.defaultStage,
      commissionType: def.defaultCommissionType,
      value: def.supported ? def.defaultValue : 0,
      updatedAt: nowIso,
      updatedByEmail: 'system_default',
    };
  }
  return {
    version: 1,
    updatedAt: nowIso,
    updatedByUid: 'system_default',
    updatedByEmail: 'system_default',
    projects,
  };
}

export function normalizeAffiliateProjectSettingsState(
  raw: unknown
): AffiliateProjectSettingsState {
  const defaults = buildDefaultAffiliateProjectSettingsState();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const rawProjects =
    obj.projects && typeof obj.projects === 'object'
      ? (obj.projects as Record<string, unknown>)
      : {};
  const merged: Record<string, AffiliateProjectCommissionRule> = {};

  for (const def of AFFILIATE_MANAGED_PROJECTS) {
    const fallback = defaults.projects[def.projectId];
    const entry =
      rawProjects[def.projectId] && typeof rawProjects[def.projectId] === 'object'
        ? (rawProjects[def.projectId] as Record<string, unknown>)
        : null;

    if (!def.supported) {
      merged[def.projectId] = {
        ...fallback,
        enabled: false,
        stage: 'unsupported',
        value: 0,
      };
      continue;
    }

    const allowedStageValues = new Set(def.availableStages.map((s) => s.value));
    const rawStage = String(entry?.stage || fallback.stage) as AffiliateCommissionStage;
    const stage = allowedStageValues.has(rawStage) ? rawStage : def.defaultStage;
    const commissionType: AffiliateCommissionType =
      entry?.commissionType === 'fixed' || entry?.commissionType === 'percentage'
        ? entry.commissionType
        : fallback.commissionType;
    const rawVal = Number(entry?.value ?? fallback.value);
    const clampedVal = Number.isFinite(rawVal)
      ? commissionType === 'percentage'
        ? Math.min(50, Math.max(0, Math.round(rawVal * 100) / 100))
        : Math.min(100_000, Math.max(0, Math.round(rawVal * 100) / 100))
      : fallback.value;

    merged[def.projectId] = {
      projectId: def.projectId,
      enabled: typeof entry?.enabled === 'boolean' ? entry.enabled : fallback.enabled,
      stage,
      commissionType,
      value: clampedVal,
      updatedAt:
        typeof entry?.updatedAt === 'string' && entry.updatedAt.trim()
          ? entry.updatedAt
          : fallback.updatedAt,
      updatedByEmail:
        typeof entry?.updatedByEmail === 'string'
          ? entry.updatedByEmail
          : fallback.updatedByEmail,
    };
  }

  return {
    version: typeof obj.version === 'number' ? obj.version : 1,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : defaults.updatedAt,
    updatedByUid: typeof obj.updatedByUid === 'string' ? obj.updatedByUid : defaults.updatedByUid,
    updatedByEmail:
      typeof obj.updatedByEmail === 'string' ? obj.updatedByEmail : defaults.updatedByEmail,
    projects: merged,
  };
}

/**
 * Exact integer-poisha project-wise Affiliate commission calculation.
 * - If project is unsupported or disabled, strictly returns 0 poisha.
 * - Supports both Fixed Amount (BDT) and Percentage (%) without floating-point drift.
 */
export function calculateProjectAffiliateCommissionPoisha(params: {
  rule: AffiliateProjectCommissionRule | null | undefined;
  baseAmountPoisha: number;
  triggeredStage?: AffiliateCommissionStage;
}): {
  eligible: boolean;
  commissionPoisha: number;
  commissionBdt: number;
  reason?: string;
} {
  const rule = params.rule;
  if (!rule) {
    return { eligible: false, commissionPoisha: 0, commissionBdt: 0, reason: 'RULE_NOT_FOUND' };
  }
  const def = AFFILIATE_PROJECT_BY_ID[rule.projectId];
  if (!def || !def.supported) {
    return { eligible: false, commissionPoisha: 0, commissionBdt: 0, reason: 'PROJECT_UNSUPPORTED' };
  }
  if (!rule.enabled) {
    return { eligible: false, commissionPoisha: 0, commissionBdt: 0, reason: 'PROJECT_DISABLED' };
  }
  if (params.triggeredStage && params.triggeredStage !== rule.stage) {
    return { eligible: false, commissionPoisha: 0, commissionBdt: 0, reason: 'STAGE_MISMATCH' };
  }
  const safeBasePoisha = Math.max(0, Math.trunc(Number(params.baseAmountPoisha) || 0));
  if (safeBasePoisha <= 0) {
    return { eligible: false, commissionPoisha: 0, commissionBdt: 0, reason: 'ZERO_BASE_AMOUNT' };
  }

  let commissionPoisha = 0;
  if (rule.commissionType === 'fixed') {
    commissionPoisha = Math.max(0, Math.round(Number(rule.value || 0) * 100));
  } else {
    // Basis points (percentage * 100) for exact integer math (e.g. 2.5% = 250 bps)
    const bps = Math.max(0, Math.round(Number(rule.value || 0) * 100));
    commissionPoisha = Math.floor((safeBasePoisha * bps + 5_000) / 10_000);
  }

  if (commissionPoisha <= 0) {
    return { eligible: false, commissionPoisha: 0, commissionBdt: 0, reason: 'ZERO_COMMISSION' };
  }

  return {
    eligible: true,
    commissionPoisha,
    commissionBdt: commissionPoisha / 100,
  };
}

import {
  Timestamp,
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
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  createSharedMulticastSubscription,
  db,
  isFirestoreQuotaError,
  isOfflineOrTokenServiceError,
  isQuotaCircuitOpen,
  isValidBdMobileNumber,
  normalizeBdMobileNumber,
} from './firebaseClient';
import {
  BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
  createUserNotification,
  recordAdminAuditLog,
} from './adminService';
import {
  AiAgentPaymentConfig,
  AiAgentPaymentMethod,
  AiAgentPaymentRequestRecord,
  AiAgentPaymentVerificationStatus,
  AiAgentPlanId,
  AiAgentSubscriptionPlan,
  AiAgentSubscriptionStatus,
  AiAgentUserSubscriptionRecord,
} from '../types/commerce';

const DEFAULT_TIMESTAMP_ISO = '2025-02-01T00:00:00.000Z';

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    return val;
  }
  if (
    val &&
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds: unknown }).seconds === 'number'
  ) {
    return new Date((val as { seconds: number }).seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

export function calculatePlanSavingsBdt(
  originalPriceBdt: number,
  monthlyPriceBdt: number
): number {
  const orig = Math.max(0, Math.round(Number(originalPriceBdt) || 0));
  const monthly = Math.max(0, Math.round(Number(monthlyPriceBdt) || 0));
  return Math.max(0, orig - monthly);
}

/**
 * Authoritative Default 4 AI Agent Subscription Plans (Exact Phase 7 Specification)
 */
export const DEFAULT_AI_AGENT_PLANS: AiAgentSubscriptionPlan[] = [
  {
    planId: 'lite',
    nameEn: 'Lite',
    nameBn: 'লাইট (Lite)',
    monthlyPriceBdt: 990,
    originalPriceBdt: 5000,
    savingsBdt: 4010,
    credits: 2500,
    productUploadLimit: 15,
    supportFeatures: ['Email Support'],
    isMostPopular: false,
    isActive: true,
    orderIndex: 1,
    updatedAt: DEFAULT_TIMESTAMP_ISO,
  },
  {
    planId: 'starter',
    nameEn: 'Starter',
    nameBn: 'স্টার্টার (Starter)',
    monthlyPriceBdt: 2990,
    originalPriceBdt: 8000,
    savingsBdt: 5010,
    credits: 4500,
    productUploadLimit: 50,
    supportFeatures: ['Email Support'],
    isMostPopular: false,
    isActive: true,
    orderIndex: 2,
    updatedAt: DEFAULT_TIMESTAMP_ISO,
  },
  {
    planId: 'professional',
    nameEn: 'Professional',
    nameBn: 'প্রফেশনাল (Professional)',
    monthlyPriceBdt: 4990,
    originalPriceBdt: 13000,
    savingsBdt: 8010,
    credits: 8000,
    productUploadLimit: 90,
    supportFeatures: ['Voice Support', 'Priority Support'],
    isMostPopular: true,
    isActive: true,
    orderIndex: 3,
    updatedAt: DEFAULT_TIMESTAMP_ISO,
  },
  {
    planId: 'enterprise',
    nameEn: 'Enterprise',
    nameBn: 'এন্টারপ্রাইজ (Enterprise)',
    monthlyPriceBdt: 9990,
    originalPriceBdt: 21000,
    savingsBdt: 11010,
    credits: 13500,
    productUploadLimit: 150,
    supportFeatures: ['Voice Support', 'Dedicated Support'],
    isMostPopular: false,
    isActive: true,
    orderIndex: 4,
    updatedAt: DEFAULT_TIMESTAMP_ISO,
  },
];

/**
 * Default Payment Configuration — Never invents or hardcodes a fake merchant number.
 * Administrator configures official bKash / Nagad merchant numbers from Admin Panel.
 */
export const DEFAULT_AI_AGENT_PAYMENT_CONFIG: AiAgentPaymentConfig = {
  docId: 'default',
  bkashMerchantNumber: '',
  nagadMerchantNumber: '',
  paymentInstructionsBn:
    '১. আপনার bKash অথবা Nagad অ্যাপ থেকে নির্ধারিত মার্চেন্ট নম্বরে প্ল্যানের মাসিক মূল্য পরিশোধ করুন।\n২. পেমেন্ট সম্পন্ন হওয়ার পর প্রাপ্ত Transaction ID (TrxID) এবং যে নম্বর থেকে পেমেন্ট পাঠিয়েছেন তা নিচের ফর্মে সঠিকভাবে লিখুন।\n৩. পেমেন্ট প্রুফ (স্ক্রিনশট) থাকলে আপলোড করুন। অ্যাডমিন যাচাই অনুমোদনের পর আপনার প্ল্যান ও ক্রেডিট স্বয়ংক্রিয়ভাবে সক্রিয় হবে।',
  paymentInstructionsEn:
    '1. Pay the exact monthly plan price to the official bKash or Nagad merchant number shown above.\n2. Enter your Transaction ID (TrxID) and sender mobile number accurately in the form below.\n3. Optionally upload a payment screenshot. Your subscription, credits, and product upload limit will activate upon administrator verification.',
  updatedBy: 'system',
  updatedAt: DEFAULT_TIMESTAMP_ISO,
};

function parsePlanDoc(
  raw: Record<string, unknown>,
  fallbackPlan: AiAgentSubscriptionPlan
): AiAgentSubscriptionPlan {
  const monthlyPriceBdt = Math.max(
    1,
    Math.round(Number(raw.monthlyPriceBdt ?? fallbackPlan.monthlyPriceBdt))
  );
  const originalPriceBdt = Math.max(
    monthlyPriceBdt,
    Math.round(Number(raw.originalPriceBdt ?? fallbackPlan.originalPriceBdt))
  );
  const savingsBdt = calculatePlanSavingsBdt(originalPriceBdt, monthlyPriceBdt);

  const supportFeatures = Array.isArray(raw.supportFeatures)
    ? raw.supportFeatures.map((s) => String(s).trim()).filter(Boolean)
    : fallbackPlan.supportFeatures;

  return {
    planId: fallbackPlan.planId,
    nameEn: String(raw.nameEn || fallbackPlan.nameEn).trim(),
    nameBn: String(raw.nameBn || fallbackPlan.nameBn).trim(),
    monthlyPriceBdt,
    originalPriceBdt,
    savingsBdt,
    credits: Math.max(0, Math.round(Number(raw.credits ?? fallbackPlan.credits))),
    productUploadLimit: Math.max(
      0,
      Math.round(Number(raw.productUploadLimit ?? fallbackPlan.productUploadLimit))
    ),
    supportFeatures:
      supportFeatures.length > 0 ? supportFeatures : fallbackPlan.supportFeatures,
    isMostPopular:
      typeof raw.isMostPopular === 'boolean'
        ? raw.isMostPopular
        : fallbackPlan.isMostPopular,
    isActive:
      typeof raw.isActive === 'boolean' ? raw.isActive : fallbackPlan.isActive,
    orderIndex:
      typeof raw.orderIndex === 'number'
        ? raw.orderIndex
        : fallbackPlan.orderIndex,
    updatedBy: raw.updatedBy ? String(raw.updatedBy) : undefined,
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

const AI_PLANS_CACHE_KEY = 'alfatiha_ai_agent_plans_cache_v1';
const AI_PAY_CONFIG_CACHE_KEY = 'alfatiha_ai_agent_pay_config_cache_v1';

function readCachedAiPlans(): AiAgentSubscriptionPlan[] {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(AI_PLANS_CACHE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as AiAgentSubscriptionPlan[];
      }
    }
  } catch {
    // Ignore
  }
  return DEFAULT_AI_AGENT_PLANS;
}

function writeCachedAiPlans(plans: AiAgentSubscriptionPlan[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AI_PLANS_CACHE_KEY, JSON.stringify(plans));
    }
  } catch {
    // Ignore
  }
}

function readCachedAiPayConfig(): AiAgentPaymentConfig {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(AI_PAY_CONFIG_CACHE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          ...DEFAULT_AI_AGENT_PAYMENT_CONFIG,
          ...(parsed as Partial<AiAgentPaymentConfig>),
        };
      }
    }
  } catch {
    // Ignore
  }
  return DEFAULT_AI_AGENT_PAYMENT_CONFIG;
}

function writeCachedAiPayConfig(config: AiAgentPaymentConfig): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AI_PAY_CONFIG_CACHE_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore
  }
}

/**
 * 1. SUBSCRIBE TO AI AGENT PLANS
 * Merges live Firestore `/aiAgentPlans/{planId}` documents over the 4 authoritative defaults.
 */
export function subscribeToAiAgentPlans(
  onPlans: (plans: AiAgentSubscriptionPlan[]) => void,
  onError?: (err: Error) => void
) {
  if (isQuotaCircuitOpen()) {
    onPlans(readCachedAiPlans());
    return () => {};
  }

  return createSharedMulticastSubscription<AiAgentSubscriptionPlan[]>({
    key: 'query:aiAgentPlans',
    getInitialValue: readCachedAiPlans,
    onData: onPlans,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(readCachedAiPlans());
        return () => {};
      }
      const q = query(collection(db, 'aiAgentPlans'));
      return onSnapshot(
        q,
        (snapshot) => {
          const firestoreMap = new Map<string, Record<string, unknown>>();
          snapshot.forEach((docSnap) => {
            firestoreMap.set(docSnap.id, docSnap.data() as Record<string, unknown>);
          });

          const merged = DEFAULT_AI_AGENT_PLANS.map((defaultPlan) => {
            const remote = firestoreMap.get(defaultPlan.planId);
            if (!remote) return defaultPlan;
            return parsePlanDoc(remote, defaultPlan);
          }).sort((a, b) => a.orderIndex - b.orderIndex);

          writeCachedAiPlans(merged);
          emit(merged);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(readCachedAiPlans());
            return;
          }
          emit(readCachedAiPlans());
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

/**
 * 2. SUBSCRIBE TO AI AGENT PAYMENT CONFIGURATION
 */
export function subscribeToAiAgentPaymentConfig(
  onConfig: (config: AiAgentPaymentConfig) => void
) {
  if (isQuotaCircuitOpen()) {
    onConfig(readCachedAiPayConfig());
    return () => {};
  }

  return createSharedMulticastSubscription<AiAgentPaymentConfig>({
    key: 'doc:aiAgentPaymentConfig/default',
    getInitialValue: readCachedAiPayConfig,
    onData: onConfig,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(readCachedAiPayConfig());
        return () => {};
      }
      const ref = doc(db, 'aiAgentPaymentConfig', 'default');
      return onSnapshot(
        ref,
        (snap) => {
          if (!snap.exists()) {
            emit(DEFAULT_AI_AGENT_PAYMENT_CONFIG);
            return;
          }
          const raw = snap.data() as Record<string, unknown>;
          const mapped: AiAgentPaymentConfig = {
            docId: 'default',
            bkashMerchantNumber: String(raw.bkashMerchantNumber || '').trim(),
            nagadMerchantNumber: String(raw.nagadMerchantNumber || '').trim(),
            paymentInstructionsBn: String(
              raw.paymentInstructionsBn ||
                DEFAULT_AI_AGENT_PAYMENT_CONFIG.paymentInstructionsBn
            ),
            paymentInstructionsEn: String(
              raw.paymentInstructionsEn ||
                DEFAULT_AI_AGENT_PAYMENT_CONFIG.paymentInstructionsEn
            ),
            updatedBy: String(raw.updatedBy || 'admin'),
            updatedAt: timestampToIso(raw.updatedAt),
          };
          writeCachedAiPayConfig(mapped);
          emit(mapped);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(readCachedAiPayConfig());
        }
      );
    },
  });
}

/**
 * 3. ADMIN: SAVE AI AGENT PAYMENT CONFIGURATION (bKash / Nagad Merchant Numbers & Instructions)
 */
export async function adminSaveAiAgentPaymentConfig(input: {
  bkashMerchantNumber?: string;
  nagadMerchantNumber?: string;
  paymentInstructionsBn?: string;
  paymentInstructionsEn?: string;
}): Promise<void> {
  const adminUid = auth.currentUser?.uid || 'admin-owner';
  const ref = doc(db, 'aiAgentPaymentConfig', 'default');

  let existingData: Record<string, any> = {};
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      existingData = snap.data();
    }
  } catch {
    // Non-fatal
  }

  const rawBkash =
    input.bkashMerchantNumber !== undefined
      ? input.bkashMerchantNumber
      : existingData.bkashMerchantNumber || '';
  const rawNagad =
    input.nagadMerchantNumber !== undefined
      ? input.nagadMerchantNumber
      : existingData.nagadMerchantNumber || '';

  const bkashClean = rawBkash.trim() ? normalizeBdMobileNumber(rawBkash.trim()) : '';
  const nagadClean = rawNagad.trim() ? normalizeBdMobileNumber(rawNagad.trim()) : '';

  if (bkashClean && !isValidBdMobileNumber(bkashClean)) {
    throw new Error(
      'সঠিক ১১ সংখ্যার বাংলাদেশি bKash মার্চেন্ট নম্বর দিন (যেমন: 017XXXXXXXX) অথবা খালি রাখুন।'
    );
  }
  if (nagadClean && !isValidBdMobileNumber(nagadClean)) {
    throw new Error(
      'সঠিক ১১ সংখ্যার বাংলাদেশি Nagad মার্চেন্ট নম্বর দিন (যেমন: 017XXXXXXXX) অথবা খালি রাখুন।'
    );
  }

  const instructionsBn =
    input.paymentInstructionsBn !== undefined
      ? input.paymentInstructionsBn.trim().slice(0, 1500)
      : existingData.paymentInstructionsBn || DEFAULT_AI_AGENT_PAYMENT_CONFIG.paymentInstructionsBn;
  const instructionsEn =
    input.paymentInstructionsEn !== undefined
      ? input.paymentInstructionsEn.trim().slice(0, 1500)
      : existingData.paymentInstructionsEn || DEFAULT_AI_AGENT_PAYMENT_CONFIG.paymentInstructionsEn;

  await setDoc(
    ref,
    {
      docId: 'default',
      bkashMerchantNumber: bkashClean,
      nagadMerchantNumber: nagadClean,
      paymentInstructionsBn: instructionsBn,
      paymentInstructionsEn: instructionsEn,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  await recordAdminAuditLog({
    actionType: 'UPDATE_AI_AGENT_PAYMENT_CONFIG',
    targetCollection: 'aiAgentPaymentConfig',
    targetId: 'default',
    summaryBn: `AI Agent পেমেন্ট মার্চেন্ট নম্বর আপডেট করা হয়েছে (bKash: ${
      bkashClean || 'Not Set'
    }, Nagad: ${nagadClean || 'Not Set'})`,
    details: {
      bkashMerchantNumber: bkashClean,
      nagadMerchantNumber: nagadClean,
    },
  });
}

/**
 * 4. ADMIN: SAVE OR UPDATE AN AI AGENT SUBSCRIPTION PLAN
 */
export async function adminSaveAiAgentPlan(
  plan: AiAgentSubscriptionPlan
): Promise<void> {
  const adminUid = auth.currentUser?.uid || 'admin-owner';
  const monthlyPriceBdt = Math.max(1, Math.round(Number(plan.monthlyPriceBdt) || 0));
  const originalPriceBdt = Math.max(
    monthlyPriceBdt,
    Math.round(Number(plan.originalPriceBdt) || monthlyPriceBdt)
  );
  const savingsBdt = calculatePlanSavingsBdt(originalPriceBdt, monthlyPriceBdt);
  const credits = Math.max(0, Math.round(Number(plan.credits) || 0));
  const productUploadLimit = Math.max(
    0,
    Math.round(Number(plan.productUploadLimit) || 0)
  );
  const supportFeatures = plan.supportFeatures
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 10);

  if (supportFeatures.length === 0) {
    throw new Error('অন্তত একটি সাপোর্ট ফিচার উল্লেখ করুন।');
  }

  const ref = doc(db, 'aiAgentPlans', plan.planId);
  await setDoc(ref, {
    planId: plan.planId,
    nameEn: plan.nameEn.trim().slice(0, 80),
    nameBn: plan.nameBn.trim().slice(0, 80),
    monthlyPriceBdt,
    originalPriceBdt,
    savingsBdt,
    credits,
    productUploadLimit,
    supportFeatures,
    isMostPopular: Boolean(plan.isMostPopular),
    isActive: Boolean(plan.isActive),
    orderIndex: Math.max(1, Math.min(10, Math.round(plan.orderIndex || 1))),
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  });

  await recordAdminAuditLog({
    actionType: 'UPDATE_AI_AGENT_PLAN',
    targetCollection: 'aiAgentPlans',
    targetId: plan.planId,
    summaryBn: `AI Agent প্ল্যান "${plan.nameEn}" আপডেট করা হয়েছে (মাসিক: ৳${monthlyPriceBdt}, ক্রেডিট: ${credits}, আপলোড লিমিট: ${productUploadLimit})`,
    details: {
      planId: plan.planId,
      monthlyPriceBdt,
      originalPriceBdt,
      savingsBdt,
      credits,
      productUploadLimit,
    },
  });
}

export async function adminSeedDefaultAiAgentPlans(): Promise<number> {
  const adminUid = auth.currentUser?.uid || 'admin-owner';
  const batch = writeBatch(db);
  for (const plan of DEFAULT_AI_AGENT_PLANS) {
    const ref = doc(db, 'aiAgentPlans', plan.planId);
    batch.set(ref, {
      planId: plan.planId,
      nameEn: plan.nameEn,
      nameBn: plan.nameBn,
      monthlyPriceBdt: plan.monthlyPriceBdt,
      originalPriceBdt: plan.originalPriceBdt,
      savingsBdt: calculatePlanSavingsBdt(
        plan.originalPriceBdt,
        plan.monthlyPriceBdt
      ),
      credits: plan.credits,
      productUploadLimit: plan.productUploadLimit,
      supportFeatures: plan.supportFeatures,
      isMostPopular: plan.isMostPopular,
      isActive: plan.isActive,
      orderIndex: plan.orderIndex,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  await recordAdminAuditLog({
    actionType: 'SEED_DEFAULT_AI_AGENT_PLANS',
    targetCollection: 'aiAgentPlans',
    targetId: 'all_4_plans',
    summaryBn: '৪টি ডিফল্ট AI Agent সাবস্ক্রিপশন প্ল্যান ফায়ারস্টোরে সিঙ্ক করা হয়েছে।',
  });
  return DEFAULT_AI_AGENT_PLANS.length;
}

/**
 * 5. NORMALIZE & VALIDATE TRANSACTION ID
 */
export function normalizePaymentTransactionId(rawTrxId: string): string {
  return rawTrxId
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

export function isValidPaymentTransactionId(normalizedTrxId: string): boolean {
  return /^[A-Z0-9_-]{5,40}$/.test(normalizedTrxId);
}

/**
 * 6. USER: SUBMIT AI AGENT SUBSCRIPTION PAYMENT FOR VERIFICATION
 * Validates plan from authoritative plan config, prevents duplicate TrxID or duplicate pending request,
 * and stores with status = 'pending_verification'.
 */
export async function submitAiAgentPaymentRequest(input: {
  plan: AiAgentSubscriptionPlan;
  paymentMethod: AiAgentPaymentMethod;
  merchantNumberUsed: string;
  senderMobileNumber: string;
  transactionId: string;
  paymentProofUrl?: string;
  userName: string;
  userEmail: string;
  userMobile: string;
}): Promise<AiAgentPaymentRequestRecord> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error(
      'পেমেন্ট সাবমিট করার জন্য আপনার অ্যাকাউন্টে লগইন করা আবশ্যক।'
    );
  }

  const authoritativeDefault = DEFAULT_AI_AGENT_PLANS.find(
    (p) => p.planId === input.plan.planId
  );
  if (!authoritativeDefault) {
    throw new Error('অবৈধ সাবস্ক্রিপশন প্ল্যান নির্বাচন করা হয়েছে।');
  }

  if (!input.plan.isActive) {
    throw new Error('নির্বাচিত প্ল্যানটি বর্তমানে নতুন সাবস্ক্রিপশনের জন্য বন্ধ রয়েছে।');
  }

  const senderClean = normalizeBdMobileNumber(input.senderMobileNumber);
  if (!isValidBdMobileNumber(senderClean)) {
    throw new Error(
      'যে মোবাইল নম্বর থেকে পেমেন্ট পাঠিয়েছেন তার সঠিক ১১ সংখ্যার বাংলাদেশি নম্বর দিন (যেমন: 01712345678)।'
    );
  }

  const normalizedTrx = normalizePaymentTransactionId(input.transactionId);
  if (!isValidPaymentTransactionId(normalizedTrx)) {
    throw new Error(
      'সঠিক Transaction ID (TrxID) প্রদান করুন (কমপক্ষে ৫ থেকে ৪০ অক্ষরের ইংরেজি বর্ণ বা সংখ্যা)।'
    );
  }

  // Check user's existing payment requests to prevent duplicate TrxID or duplicate pending submission
  const existingQuery = query(
    collection(db, 'aiAgentPaymentRequests'),
    where('userId', '==', currentUser.uid)
  );
  const existingSnap = await getDocs(existingQuery);
  existingSnap.forEach((docSnap) => {
    const data = docSnap.data() as Record<string, unknown>;
    const existingTrx = String(data.normalizedTransactionId || '').toUpperCase();
    const existingStatus = String(data.status || '');
    const existingPlanId = String(data.planId || '');

    if (
      existingTrx === normalizedTrx &&
      (existingStatus === 'pending_verification' || existingStatus === 'approved')
    ) {
      throw new Error(
        `এই Transaction ID (${normalizedTrx}) দিয়ে ইতিমধ্যে একটি পেমেন্ট অনুরোধ জমা দেওয়া হয়েছে। ডুপ্লিকেট পেমেন্ট গ্রহণযোগ্য নয়।`
      );
    }

    if (
      existingPlanId === input.plan.planId &&
      existingStatus === 'pending_verification'
    ) {
      throw new Error(
        `আপনার "${input.plan.nameEn}" প্ল্যানের একটি পেমেন্ট অনুরোধ ইতিমধ্যে যাচাইয়ের অপেক্ষায় (Pending Verification) রয়েছে। অনুগ্রহ করে অ্যাডমিন যাচাই সম্পন্ন হওয়া পর্যন্ত অপেক্ষা করুন।`
      );
    }
  });

  const amountBdt = Math.max(1, Math.round(input.plan.monthlyPriceBdt));
  const originalPriceBdt = Math.max(
    amountBdt,
    Math.round(input.plan.originalPriceBdt)
  );
  const savingsBdt = calculatePlanSavingsBdt(originalPriceBdt, amountBdt);
  const creditsToGrant = Math.max(0, Math.round(input.plan.credits));
  const productUploadLimitToGrant = Math.max(
    0,
    Math.round(input.plan.productUploadLimit)
  );

  const suffix = Math.random().toString(36).substring(2, 7).toUpperCase();
  const paymentId = `AIPAY-${Date.now()}-${suffix}`;
  const nowIso = new Date().toISOString();

  const payload = {
    paymentId,
    userId: currentUser.uid,
    userName: (input.userName || currentUser.displayName || 'রিসেলার সদস্য')
      .trim()
      .slice(0, 120),
    userEmail: (input.userEmail || currentUser.email || '').trim().slice(0, 160),
    userMobile: (input.userMobile || senderClean).trim().slice(0, 20),
    planId: input.plan.planId,
    planName: input.plan.nameEn.trim().slice(0, 80),
    amountBdt,
    originalPriceBdt,
    savingsBdt,
    creditsToGrant,
    productUploadLimitToGrant,
    supportFeaturesSnapshot: input.plan.supportFeatures.slice(0, 10),
    paymentMethod: input.paymentMethod,
    merchantNumberUsed: (input.merchantNumberUsed || '').trim().slice(0, 20),
    senderMobileNumber: senderClean,
    transactionId: input.transactionId.trim().slice(0, 40),
    normalizedTransactionId: normalizedTrx,
    paymentProofUrl: (input.paymentProofUrl || '').trim().slice(0, 600000),
    status: 'pending_verification' as AiAgentPaymentVerificationStatus,
    rejectionReason: '',
    adminNote: '',
    verifiedByUid: '',
    verifiedByEmail: '',
    verifiedAt: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'aiAgentPaymentRequests', paymentId), payload);

  return {
    ...payload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function parsePaymentRequestDoc(
  docId: string,
  raw: Record<string, unknown>
): AiAgentPaymentRequestRecord {
  const statusRaw = String(raw.status || 'pending_verification');
  const status: AiAgentPaymentVerificationStatus =
    statusRaw === 'approved' || statusRaw === 'rejected'
      ? statusRaw
      : 'pending_verification';

  const planIdRaw = String(raw.planId || 'lite') as AiAgentPlanId;
  const planId: AiAgentPlanId =
    planIdRaw === 'lite' ||
    planIdRaw === 'starter' ||
    planIdRaw === 'professional' ||
    planIdRaw === 'enterprise'
      ? planIdRaw
      : 'lite';

  return {
    paymentId: String(raw.paymentId || docId),
    userId: String(raw.userId || ''),
    userName: String(raw.userName || 'রিসেলার সদস্য'),
    userEmail: String(raw.userEmail || ''),
    userMobile: String(raw.userMobile || ''),
    planId,
    planName: String(raw.planName || 'Lite'),
    amountBdt: Math.round(Number(raw.amountBdt || 0)),
    originalPriceBdt: Math.round(Number(raw.originalPriceBdt || 0)),
    savingsBdt: Math.round(Number(raw.savingsBdt || 0)),
    creditsToGrant: Math.round(Number(raw.creditsToGrant || 0)),
    productUploadLimitToGrant: Math.round(
      Number(raw.productUploadLimitToGrant || 0)
    ),
    supportFeaturesSnapshot: Array.isArray(raw.supportFeaturesSnapshot)
      ? raw.supportFeaturesSnapshot.map((s) => String(s))
      : ['Email Support'],
    paymentMethod: raw.paymentMethod === 'nagad' ? 'nagad' : 'bkash',
    merchantNumberUsed: String(raw.merchantNumberUsed || ''),
    senderMobileNumber: String(raw.senderMobileNumber || ''),
    transactionId: String(raw.transactionId || ''),
    normalizedTransactionId: String(raw.normalizedTransactionId || ''),
    paymentProofUrl: String(raw.paymentProofUrl || ''),
    status,
    rejectionReason: String(raw.rejectionReason || ''),
    adminNote: String(raw.adminNote || ''),
    verifiedByUid: String(raw.verifiedByUid || ''),
    verifiedByEmail: String(raw.verifiedByEmail || ''),
    verifiedAt: String(raw.verifiedAt || ''),
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

/**
 * 7. SUBSCRIBE TO USER'S OWN AI AGENT PAYMENT REQUESTS
 */
export function subscribeToUserAiAgentPayments(
  userId: string,
  onPayments: (payments: AiAgentPaymentRequestRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!userId || isQuotaCircuitOpen()) {
    onPayments([]);
    return () => {};
  }
  return createSharedMulticastSubscription<AiAgentPaymentRequestRecord[]>({
    key: `query:aiAgentPaymentRequests:userId=${userId}`,
    getInitialValue: () => [],
    onData: onPayments,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit([]);
        return () => {};
      }
      const q = query(
        collection(db, 'aiAgentPaymentRequests'),
        where('userId', '==', userId)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const list: AiAgentPaymentRequestRecord[] = [];
          snapshot.forEach((docSnap) => {
            list.push(
              parsePaymentRequestDoc(
                docSnap.id,
                docSnap.data() as Record<string, unknown>
              )
            );
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit([]);
            return;
          }
          emit([]);
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

/**
 * 8. ADMIN: SUBSCRIBE TO ALL AI AGENT PAYMENT REQUESTS
 */
export function subscribeToAllAiAgentPaymentsForAdmin(
  onPayments: (payments: AiAgentPaymentRequestRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (isQuotaCircuitOpen()) {
    onPayments([]);
    return () => {};
  }
  return createSharedMulticastSubscription<AiAgentPaymentRequestRecord[]>({
    key: 'query:aiAgentPaymentRequests:admin',
    getInitialValue: () => [],
    onData: onPayments,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit([]);
        return () => {};
      }
      const q = query(collection(db, 'aiAgentPaymentRequests'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: AiAgentPaymentRequestRecord[] = [];
          snapshot.forEach((docSnap) => {
            list.push(
              parsePaymentRequestDoc(
                docSnap.id,
                docSnap.data() as Record<string, unknown>
              )
            );
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit([]);
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

/**
 * 9. EVALUATE EFFECTIVE SUBSCRIPTION STATUS (Auto-Expires Past `expiresAt`)
 */
export function evaluateEffectiveSubscriptionStatus(
  rawStatus: string,
  expiresAtIso: string
): AiAgentSubscriptionStatus {
  if (rawStatus === 'cancelled') return 'cancelled';
  if (rawStatus === 'expired') return 'expired';
  if (expiresAtIso) {
    const expTime = new Date(expiresAtIso).getTime();
    if (!Number.isNaN(expTime) && expTime <= Date.now()) {
      return 'expired';
    }
  }
  return rawStatus === 'active' ? 'active' : 'expired';
}

function parseSubscriptionDoc(
  docId: string,
  raw: Record<string, unknown>
): AiAgentUserSubscriptionRecord {
  const planIdRaw = String(raw.planId || 'lite') as AiAgentPlanId;
  const planId: AiAgentPlanId =
    planIdRaw === 'lite' ||
    planIdRaw === 'starter' ||
    planIdRaw === 'professional' ||
    planIdRaw === 'enterprise'
      ? planIdRaw
      : 'lite';

  const expiresAt = String(raw.expiresAt || '');
  const effectiveStatus = evaluateEffectiveSubscriptionStatus(
    String(raw.status || 'active'),
    expiresAt
  );

  return {
    userId: String(raw.userId || docId),
    userName: String(raw.userName || 'রিসেলার সদস্য'),
    userEmail: String(raw.userEmail || ''),
    planId,
    planName: String(raw.planName || 'Lite'),
    monthlyPriceBdt: Math.round(Number(raw.monthlyPriceBdt || 0)),
    status: effectiveStatus,
    availableCredits: Math.max(0, Math.round(Number(raw.availableCredits || 0))),
    totalAllocatedCredits: Math.max(
      0,
      Math.round(Number(raw.totalAllocatedCredits || 0))
    ),
    usedCredits: Math.max(0, Math.round(Number(raw.usedCredits || 0))),
    productUploadLimit: Math.max(
      0,
      Math.round(Number(raw.productUploadLimit || 0))
    ),
    usedProductUploads: Math.max(
      0,
      Math.round(Number(raw.usedProductUploads || 0))
    ),
    supportFeatures: Array.isArray(raw.supportFeatures)
      ? raw.supportFeatures.map((s) => String(s))
      : ['Email Support'],
    lastApprovedPaymentId: String(raw.lastApprovedPaymentId || ''),
    lastTransactionId: String(raw.lastTransactionId || ''),
    startedAt: String(raw.startedAt || ''),
    expiresAt,
    activatedByUid: String(raw.activatedByUid || ''),
    activatedByEmail: String(raw.activatedByEmail || ''),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

/**
 * 10. SUBSCRIBE TO USER'S ACTIVE/EXPIRED AI AGENT SUBSCRIPTION
 */
export function subscribeToUserAiAgentSubscription(
  userId: string,
  onSubscription: (sub: AiAgentUserSubscriptionRecord | null) => void,
  onError?: (err: Error) => void
) {
  if (!userId || isQuotaCircuitOpen()) {
    onSubscription(null);
    return () => {};
  }
  return createSharedMulticastSubscription<AiAgentUserSubscriptionRecord | null>({
    key: `doc:aiAgentSubscriptions/${userId}`,
    getInitialValue: () => null,
    onData: onSubscription,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(null);
        return () => {};
      }
      const ref = doc(db, 'aiAgentSubscriptions', userId);
      return onSnapshot(
        ref,
        (snap) => {
          if (!snap.exists()) {
            emit(null);
            return;
          }
          const rawData = snap.data() as Record<string, unknown>;
          const parsed = parseSubscriptionDoc(snap.id, rawData);
          if (
            String(rawData.status || '') === 'active' &&
            parsed.status === 'expired' &&
            !isQuotaCircuitOpen()
          ) {
            setDoc(
              ref,
              { status: 'expired', availableCredits: 0, updatedAt: serverTimestamp() },
              { merge: true }
            ).catch(() => {});
            createUserNotification({
              recipientUid: userId,
              title: `AI Agent সাবস্ক্রিপশন মেয়াদোত্তীর্ণ (${parsed.planName})`,
              message: `আপনার "${parsed.planName}" সাবস্ক্রিপশনের ৩০ দিনের মেয়াদ শেষ হয়েছে। নিরবচ্ছিন্ন সুবিধা পেতে পুনরায় রিনিউ করুন।`,
              eventType: 'subscription_expired',
              targetRoute: '/ai-agents',
              referenceId: parsed.lastApprovedPaymentId || userId,
            }).catch(() => {});
          }
          emit(parsed);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(null);
            return;
          }
          emit(null);
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

/**
 * 11. ADMIN: SUBSCRIBE TO ALL USER AI AGENT SUBSCRIPTIONS
 */
export function subscribeToAllAiAgentSubscriptionsForAdmin(
  onSubscriptions: (subs: AiAgentUserSubscriptionRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (isQuotaCircuitOpen()) {
    onSubscriptions([]);
    return () => {};
  }
  return createSharedMulticastSubscription<AiAgentUserSubscriptionRecord[]>({
    key: 'query:aiAgentSubscriptions:admin',
    getInitialValue: () => [],
    onData: onSubscriptions,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit([]);
        return () => {};
      }
      const q = query(collection(db, 'aiAgentSubscriptions'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: AiAgentUserSubscriptionRecord[] = [];
          snapshot.forEach((docSnap) => {
            list.push(
              parseSubscriptionDoc(
                docSnap.id,
                docSnap.data() as Record<string, unknown>
              )
            );
          });
          list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit([]);
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

/**
 * 12. ADMIN: ATOMICALLY VERIFY (APPROVE OR REJECT) AN AI AGENT PAYMENT REQUEST
 * - Prevents duplicate approvals or duplicate credit allocations via Firestore transaction.
 * - On 'approved': activates `/aiAgentSubscriptions/{userId}` for 30 days, assigns plan credits
 *   and product upload limits, and logs to `/adminAuditLogs`.
 * - On 'rejected': requires rejection reason and never activates the subscription.
 */
export async function adminVerifyAiAgentPaymentRequestAtomically(input: {
  payment: AiAgentPaymentRequestRecord;
  decision: 'approved' | 'rejected';
  rejectionReason?: string;
  adminNote?: string;
}): Promise<void> {
  const adminUid = auth.currentUser?.uid || 'admin-owner';
  const adminEmail = auth.currentUser?.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL;

  const cleanRejectionReason = (input.rejectionReason || '').trim().slice(0, 400);
  const cleanAdminNote = (input.adminNote || '').trim().slice(0, 400);

  if (input.decision === 'rejected' && cleanRejectionReason.length < 3) {
    throw new Error(
      'পেমেন্ট প্রত্যাখ্যান (Reject) করার জন্য সুনির্দিষ্ট কারণ উল্লেখ করা বাধ্যতামূলক।'
    );
  }

  const paymentRef = doc(db, 'aiAgentPaymentRequests', input.payment.paymentId);
  const subscriptionRef = doc(
    db,
    'aiAgentSubscriptions',
    input.payment.userId
  );
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const expiresAtIso = new Date(
    nowDate.getTime() + 30 * 24 * 60 * 60 * 1000
  ).toISOString();

  await runTransaction(db, async (tx) => {
    const paymentSnap = await tx.get(paymentRef);
    if (!paymentSnap.exists()) {
      throw new Error('পেমেন্ট রেকর্ডটি ডাটাবেসে পাওয়া যায়নি।');
    }

    const currentData = paymentSnap.data() as Record<string, unknown>;
    const currentStatus = String(currentData.status || '');

    if (currentStatus === 'approved') {
      throw new Error(
        'এই পেমেন্ট অনুরোধটি ইতিমধ্যে অনুমোদিত (Approved) হয়েছে এবং ক্রেডিট বরাদ্দ করা হয়েছে। পুনরায় অনুমোদন করা যাবে না।'
      );
    }

    if (input.decision === 'rejected') {
      tx.update(paymentRef, {
        status: 'rejected',
        rejectionReason: cleanRejectionReason,
        adminNote: cleanAdminNote,
        verifiedByUid: adminUid,
        verifiedByEmail: adminEmail,
        verifiedAt: nowIso,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    // Decision === 'approved'
    const subSnap = await tx.get(subscriptionRef);
    let existingUsedUploads = 0;
    if (subSnap.exists()) {
      const subData = subSnap.data() as Record<string, unknown>;
      if (String(subData.lastApprovedPaymentId || '') === input.payment.paymentId) {
        throw new Error(
          'এই পেমেন্টটি ইতিমধ্যে ব্যবহারকারীর সাবস্ক্রিপশনে যুক্ত করা হয়েছে।'
        );
      }
      existingUsedUploads = Math.max(
        0,
        Math.round(Number(subData.usedProductUploads || 0))
      );
    }

    const creditsToGrant = Math.max(
      0,
      Math.round(
        Number(currentData.creditsToGrant ?? input.payment.creditsToGrant)
      )
    );
    const productUploadLimitToGrant = Math.max(
      0,
      Math.round(
        Number(
          currentData.productUploadLimitToGrant ??
            input.payment.productUploadLimitToGrant
        )
      )
    );
    const supportFeatures = Array.isArray(currentData.supportFeaturesSnapshot)
      ? currentData.supportFeaturesSnapshot.map((s) => String(s))
      : input.payment.supportFeaturesSnapshot;

    tx.update(paymentRef, {
      status: 'approved',
      rejectionReason: '',
      adminNote: cleanAdminNote || 'অ্যাডমিন যাচাই শেষে অনুমোদিত ও সাবস্ক্রিপশন সক্রিয়',
      verifiedByUid: adminUid,
      verifiedByEmail: adminEmail,
      verifiedAt: nowIso,
      updatedAt: serverTimestamp(),
    });

    tx.set(subscriptionRef, {
      userId: input.payment.userId,
      userName: input.payment.userName.slice(0, 120),
      userEmail: input.payment.userEmail.slice(0, 160),
      planId: input.payment.planId,
      planName: input.payment.planName.slice(0, 80),
      monthlyPriceBdt: Math.round(
        Number(currentData.amountBdt ?? input.payment.amountBdt)
      ),
      status: 'active',
      availableCredits: creditsToGrant,
      totalAllocatedCredits: creditsToGrant,
      usedCredits: 0,
      productUploadLimit: productUploadLimitToGrant,
      usedProductUploads: Math.min(existingUsedUploads, productUploadLimitToGrant),
      supportFeatures: supportFeatures.slice(0, 10),
      lastApprovedPaymentId: input.payment.paymentId,
      lastTransactionId: input.payment.normalizedTransactionId,
      startedAt: nowIso,
      expiresAt: expiresAtIso,
      activatedByUid: adminUid,
      activatedByEmail: adminEmail,
      updatedAt: serverTimestamp(),
    });
  });

  await recordAdminAuditLog({
    actionType:
      input.decision === 'approved'
        ? 'APPROVE_AI_AGENT_PAYMENT'
        : 'REJECT_AI_AGENT_PAYMENT',
    targetCollection: 'aiAgentPaymentRequests',
    targetId: input.payment.paymentId,
    summaryBn:
      input.decision === 'approved'
        ? `AI Agent "${input.payment.planName}" প্ল্যানের পেমেন্ট (৳${input.payment.amountBdt}, TrxID: ${input.payment.transactionId}) অনুমোদিত এবং ${input.payment.creditsToGrant} ক্রেডিটসহ সাবস্ক্রিপশন সক্রিয় করা হয়েছে।`
        : `AI Agent "${input.payment.planName}" প্ল্যানের পেমেন্ট (TrxID: ${input.payment.transactionId}) প্রত্যাখ্যাত হয়েছে। কারণ: ${cleanRejectionReason}`,
    details: {
      paymentId: input.payment.paymentId,
      userId: input.payment.userId,
      planId: input.payment.planId,
      amountBdt: input.payment.amountBdt,
      transactionId: input.payment.transactionId,
      decision: input.decision,
      rejectionReason: cleanRejectionReason,
    },
  });

  if (input.decision === 'approved') {
    await createUserNotification({
      recipientUid: input.payment.userId,
      title: `AI Agent "${input.payment.planName}" প্ল্যান সক্রিয় হয়েছে`,
      message: `আপনার পেমেন্ট (TrxID: ${input.payment.transactionId}, ৳${input.payment.amountBdt}) অনুমোদিত হয়েছে। ${input.payment.creditsToGrant} ক্রেডিট এবং ${input.payment.productUploadLimitToGrant}টি পণ্য আপলোড লিমিট ৩০ দিনের জন্য সক্রিয় করা হয়েছে।`,
      eventType: 'subscription_activated',
      targetRoute: '/ai-agents',
      referenceId: input.payment.paymentId,
    });
  } else {
    await createUserNotification({
      recipientUid: input.payment.userId,
      title: `AI Agent পেমেন্ট যাচাইকরণ আপডেট (${input.payment.planName})`,
      message: `আপনার "${input.payment.planName}" প্ল্যানের পেমেন্ট অনুরোধটি (TrxID: ${input.payment.transactionId}) প্রত্যাখ্যাত হয়েছে। কারণ: ${cleanRejectionReason}`,
      eventType: 'ai_payment_verification',
      targetRoute: '/ai-agents',
      referenceId: input.payment.paymentId,
    });
  }
}

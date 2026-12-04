/**
 * Job Post + Micro Job Integration — Domain Contracts & Exact Integer Poisha Math
 *
 * Financial arithmetic uses exact integer poisha (1 BDT = 100 poisha).
 * Zero floating-point arithmetic is used for budget, 2% company charge, net budget, or payout math.
 */

export const MICRO_JOB_MIN_BUDGET_BDT = 100;
export const MICRO_JOB_MAX_BUDGET_BDT = 10_000_000;
export const MICRO_JOB_MIN_BUDGET_POISHA = MICRO_JOB_MIN_BUDGET_BDT * 100; // 10,000 poisha
export const MICRO_JOB_MAX_BUDGET_POISHA = MICRO_JOB_MAX_BUDGET_BDT * 100; // 1,000,000,000 poisha
export const MICRO_JOB_MIN_REWARD_POISHA = 50; // ৳0.50
export const MICRO_JOB_COMPANY_CHARGE_PERCENT = 2; // 2% deducted FROM total budget
export const MICRO_JOB_MAX_TASK_LIMIT = 2_000_000;
export const MICRO_JOB_AUTO_APPROVE_HOURS = 24;
export const MICRO_JOB_AUTO_APPROVE_MS = MICRO_JOB_AUTO_APPROVE_HOURS * 60 * 60 * 1000;
export const MICRO_JOB_MAX_PROOF_IMAGES = 3;

export const MICRO_JOB_SUGGESTED_BUDGETS_BDT = [100, 500, 1000, 10000, 20000, 100000] as const;
export const MICRO_JOB_SUGGESTED_REWARDS_BDT = [0.5, 1, 2, 5, 10] as const;

export const MICRO_JOB_SUBMISSION_SUCCESS_BN =
  'আপনার Job Post সফলভাবে জমা হয়েছে। পেমেন্ট যাচাই ও অ্যাডমিন অনুমোদনের পর এটি Micro Job-এ প্রকাশিত হবে।';

export type MicroJobStatus = 'pending' | 'approved' | 'rejected' | 'paused' | 'completed';

export type MicroJobWalletReservationStatus =
  | 'manual_admin_verification_required'
  | 'reserved'
  | 'refunded'
  | 'settled';

export type MicroJobPaymentMode = 'manual' | 'auto';
export type MicroJobManualPaymentMethod = 'bkash' | 'nagad' | 'rocket' | 'upay';
export type MicroJobManualPaymentStatus = 'pending_verification' | 'approved' | 'rejected';

export type MicroJobPaymentStatus =
  | 'awaiting_admin_verification'
  | 'manual_payment_verified'
  | 'manual_payment_rejected'
  | 'paid_via_auto_gateway'
  | 'paid_via_zinipay'
  | 'reserved_from_wallet'
  | 'refunded';

export type MicroJobClaimStatus =
  | 'claimed'
  | 'submitted_pending_verification'
  | 'verified_pending_payout'
  | 'paid'
  | 'rejected';

export type MicroJobClaimPayoutStatus =
  | 'not_eligible'
  | 'awaiting_future_payout_system'
  | 'paid'
  | 'payout_failed_retry_required'
  | 'ineligible_rejected';

export type MicroJobClaimReviewRole = '' | 'owner' | 'super_admin' | 'auto_24h';

export interface MicroJobClaimAuditEntry {
  action:
    | 'claimed'
    | 'proof_submitted'
    | 'approved'
    | 'auto_approved_24h'
    | 'paid'
    | 'payout_failed'
    | 'rejected';
  actorUid: string;
  actorEmail: string;
  at: string;
  note?: string;
}

export interface MicroJobBudgetBreakdown {
  ok: boolean;
  errorCode?: string;
  errorMessageBn?: string;
  totalBudgetPoisha: number;
  companyChargePoisha: number;
  netBudgetPoisha: number;
  rewardPerTaskPoisha: number;
  jobLimit: number;
  totalPromisedPayoutPoisha: number;
  unallocatedRemainderPoisha: number;
  maxAllowedJobLimit: number;
  totalBudgetBdt: number;
  companyChargeBdt: number;
  netBudgetBdt: number;
  rewardPerTaskBdt: number;
  totalPromisedPayoutBdt: number;
}

export interface MicroJobAuditEntry {
  action:
    | 'submitted'
    | 'payment_verified'
    | 'manual_payment_approved'
    | 'manual_payment_rejected'
    | 'approved'
    | 'rejected'
    | 'paused'
    | 'resumed'
    | 'edited'
    | 'deleted';
  actorUid: string;
  actorEmail: string;
  at: string;
  note?: string;
}

export interface MicroJobRecord {
  jobId: string;
  numericJobId: number;
  resellerUid: string;
  resellerName: string;
  resellerEmail: string;
  title: string;
  jobLink: string;
  imageUrl: string;
  descriptionHtml: string;
  descriptionText: string;
  proofInstructions: string;
  totalBudgetPoisha: number;
  companyChargePoisha: number;
  netBudgetPoisha: number;
  rewardPerTaskPoisha: number;
  totalPromisedPayoutPoisha: number;
  remainingBudgetPoisha: number;
  totalBudgetBdt: number;
  companyChargeBdt: number;
  netBudgetBdt: number;
  rewardPerTaskBdt: number;
  remainingBudgetBdt: number;
  jobLimit: number;
  claimedTasksCount: number;
  completedTasksCount: number;
  remainingTasksCount: number;
  status: MicroJobStatus;
  isPublished: boolean;
  termsAccepted: boolean;
  walletReservationStatus: MicroJobWalletReservationStatus;
  walletReservationTxnId: string;
  paymentMode?: MicroJobPaymentMode;
  paymentStatus?: MicroJobPaymentStatus;
  paymentInvoiceId?: string;
  paymentRef?: string;
  paidAt?: string;
  paidOutPoisha?: number;
  manualPaymentMethod?: MicroJobManualPaymentMethod;
  manualPaymentNumber?: string;
  manualTransactionId?: string;
  manualPaymentScreenshotUrl?: string;
  manualPaymentStatus?: MicroJobManualPaymentStatus;
  manualPaymentVerifiedAt?: string;
  manualPaymentVerifiedByUid?: string;
  manualPaymentVerifiedByEmail?: string;
  manualPaymentRejectionReason?: string;
  coverImageMeta?: MicroJobImageAssetMetadata;
  rejectionReason: string;
  adminNote: string;
  idempotencyKey: string;
  submittedAt: string;
  approvedAt: string;
  publishedAt: string;
  rejectedAt: string;
  pausedAt: string;
  createdAt: string;
  updatedAt: string;
  auditHistory: MicroJobAuditEntry[];
}

export interface MicroJobImageAssetMetadata {
  url: string;
  storagePath: string;
  contentType: string;
  sizeBytes: number;
}

export interface MicroJobPaginationOptions {
  limit?: number;
  cursor?: string;
}

/**
 * Sanitized public projection stored in `microJobsPublic/{jobId}` for the public Micro Job feed.
 * Strictly excludes resellerUid, resellerEmail, resellerName, totalBudget, 2% company charge,
 * net/remaining budget, wallet reservation status/txn IDs, idempotency keys, rejection reasons,
 * admin notes, and audit history.
 */
export interface PublicMicroJobItem {
  jobId: string;
  numericJobId: number;
  title: string;
  jobLink: string;
  imageUrl: string;
  descriptionHtml: string;
  descriptionText: string;
  proofInstructions: string;
  rewardPerTaskPoisha: number;
  rewardPerTaskBdt: number;
  jobLimit: number;
  claimedTasksCount: number;
  completedTasksCount: number;
  remainingTasksCount: number;
  status: 'approved';
  isPublished: true;
  publishedAt: string;
  updatedAt: string;
}

export interface MicroJobClaimRecord {
  claimId: string;
  jobId: string;
  numericJobId: number;
  jobTitle: string;
  jobLink: string;
  jobImageUrl?: string;
  resellerUid: string;
  workerUid: string;
  workerName: string;
  workerEmail: string;
  rewardPerTaskPoisha: number;
  rewardPerTaskBdt: number;
  status: MicroJobClaimStatus;
  payoutEligible: boolean;
  payoutStatus: MicroJobClaimPayoutStatus;
  proofText: string;
  proofUrl: string;
  proofImageUrl: string;
  proofImages?: string[];
  proofAttachments?: MicroJobImageAssetMetadata[];
  rejectionReason: string;
  reviewNote: string;
  reviewedByUid: string;
  reviewedByEmail: string;
  reviewedByRole?: MicroJobClaimReviewRole;
  reviewedAt: string;
  claimedAt: string;
  submittedAt: string;
  autoApproveAt?: string;
  autoApproved?: boolean;
  autoApprovedAt?: string;
  walletTxnId?: string;
  payoutAmountPoisha?: number;
  payoutAttemptedAt?: string;
  payoutError?: string;
  paidAt?: string;
  updatedAt: string;
  auditHistory: MicroJobClaimAuditEntry[];
}

/**
 * Privacy-safe proof submission view returned to the Job Owner inside Job Post History -> Tab A.
 * Strictly strips workerEmail and raw workerUid, exposing only a deterministic public worker tag.
 */
export interface OwnerMicroJobSubmissionView {
  claimId: string;
  jobId: string;
  numericJobId: number;
  jobTitle: string;
  jobImageUrl: string;
  jobLink: string;
  workerName: string;
  workerPublicId: string;
  rewardPerTaskPoisha: number;
  rewardPerTaskBdt: number;
  status: MicroJobClaimStatus;
  payoutEligible: boolean;
  payoutStatus: MicroJobClaimPayoutStatus;
  proofText: string;
  proofUrl: string;
  proofImageUrl: string;
  proofImages: string[];
  proofAttachments?: MicroJobImageAssetMetadata[];
  rejectionReason: string;
  reviewNote: string;
  reviewedByRole: MicroJobClaimReviewRole;
  reviewedAt: string;
  claimedAt: string;
  submittedAt: string;
  autoApproveAt: string;
  autoApproved: boolean;
  autoApprovedAt: string;
  walletTxnId: string;
  paidAt: string;
  updatedAt: string;
}

/**
 * Worker-facing enriched claim history item (for Micro Job History in-section view).
 */
export interface WorkerMicroJobHistoryItem extends MicroJobClaimRecord {
  jobImageUrl?: string;
}

export interface AdminMicroJobClaimSubmissionView extends MicroJobClaimRecord {
  jobImageUrl?: string;
  jobStatus?: MicroJobStatus;
  jobLimit?: number;
  jobClaimedTasksCount?: number;
  jobCompletedTasksCount?: number;
  resellerName?: string;
  resellerEmail?: string;
  proofInstructions?: string;
  jobPaymentStatus?: MicroJobPaymentStatus;
}

export interface MicroJobClaimVerificationSummary {
  pendingCount: number;
  approvedCount: number;
  paidCount: number;
  payoutFailedCount: number;
  autoApprovedCount: number;
  rejectedCount: number;
  totalSubmittedCount: number;
}

export type MicroJobNotificationEventType =
  | 'proof_submitted'
  | 'proof_approved'
  | 'proof_rejected'
  | 'proof_auto_approved_24h'
  | 'reward_credited'
  | 'payout_pending_backend'
  | 'owner_new_proof_submitted'
  | 'owner_proof_auto_approved_24h'
  | 'owner_job_completed'
  | 'owner_job_approved'
  | 'owner_job_rejected';

export interface MicroJobNotificationRecord {
  notifId: string;
  recipientUid: string;
  audience: 'worker' | 'owner';
  eventType: MicroJobNotificationEventType;
  titleBn: string;
  titleEn: string;
  messageBn: string;
  messageEn: string;
  jobId: string;
  claimId: string;
  read: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MicroJobIdempotencyRecord {
  idemId: string;
  actorUid: string;
  jobId: string;
  requestFingerprint: string;
  createdAt: string;
}

export interface MicroJobPendingDraftRecord {
  invoiceId: string;
  paymentRef: string;
  resellerUid: string;
  resellerName: string;
  resellerEmail: string;
  title: string;
  jobLink: string;
  imageUrl: string;
  coverImageMeta?: MicroJobImageAssetMetadata;
  descriptionHtml: string;
  proofInstructions: string;
  jobLimit: number;
  totalBudgetPoisha: number;
  totalBudgetBdt: number;
  rewardPerTaskPoisha: number;
  rewardPerTaskBdt: number;
  preferredMethod: string;
  termsAccepted: true;
  status: 'pending_payment' | 'finalized' | 'cancelled' | 'failed';
  finalizedJobId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MicroJobSubmitInput {
  title: string;
  jobLink: string;
  jobLimit: number;
  totalBudgetBdt: number | string;
  rewardPerTaskBdt: number | string;
  imageUrl: string;
  coverImageMeta?: MicroJobImageAssetMetadata;
  descriptionHtml: string;
  proofInstructions?: string;
  termsAccepted: boolean;
  idempotencyKey?: string;
  paymentInvoiceId?: string;
  paymentMode?: MicroJobPaymentMode;
  manualPaymentMethod?: MicroJobManualPaymentMethod;
  manualPaymentNumber?: string;
  manualTransactionId?: string;
  manualPaymentScreenshotUrl?: string;
}

export interface MicroJobAdminEditInput {
  title?: string;
  jobLink?: string;
  imageUrl?: string;
  descriptionHtml?: string;
  proofInstructions?: string;
  jobLimit?: number;
  totalBudgetBdt?: number | string;
  rewardPerTaskBdt?: number | string;
  adminNote?: string;
}

export interface MicroJobAdminSummary {
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  pausedCount: number;
  completedCount: number;
  totalCount: number;
}

/**
 * Parses a decimal BDT input (string or number) into exact integer poisha without floating-point drift.
 * Rejects NaN, Infinity, negative numbers, or values with more than 2 decimal places.
 */
export function parseBdtToExactPoisha(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const text = typeof raw === 'number' ? (Number.isFinite(raw) ? raw.toString() : '') : String(raw);
  const cleaned = text.trim().replace(/,/g, '');
  if (!cleaned) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const wholePart = Number.parseInt(match[1], 10);
  const fracRaw = match[2] || '';
  const fracPart = Number.parseInt(fracRaw.padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(wholePart) || !Number.isSafeInteger(fracPart)) return null;
  const poisha = wholePart * 100 + fracPart;
  return Number.isSafeInteger(poisha) ? poisha : null;
}

/**
 * Converts exact integer poisha to a numeric BDT representation (e.g. 50 -> 0.5, 9800 -> 98).
 */
export function poishaToBdtNumber(poisha: number): number {
  const safe = Math.trunc(Number(poisha) || 0);
  return safe / 100;
}

/**
 * Formats integer poisha as clean BDT string without float drift (e.g., 50 -> "0.50", 9800 -> "98.00").
 */
export function formatPoishaAsBdt(poisha: number, options?: { stripZeroDecimals?: boolean }): string {
  const safe = Math.trunc(Number(poisha) || 0);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  if (options?.stripZeroDecimals && frac === '00') {
    return `${sign}${whole.toLocaleString('en-US')}`;
  }
  return `${sign}${whole.toLocaleString('en-US')}.${frac}`;
}

/**
 * Computes the minimum total budget in poisha needed to fund `jobLimit * rewardPerTaskPoisha`
 * after the exact 2% company service charge deduction.
 */
export function computeRecommendedTotalBudgetPoisha(params: {
  rewardPerTaskPoisha: number;
  jobLimit: number;
}): number {
  const workerPoisha = Math.max(0, Math.trunc(params.rewardPerTaskPoisha) * Math.trunc(params.jobLimit));
  if (workerPoisha <= 0) return MICRO_JOB_MIN_BUDGET_POISHA;
  // Minimum integer T such that T - floor((T * 2 + 50) / 100) >= workerPoisha
  let candidate = Math.ceil((workerPoisha * 100) / 98);
  while (candidate - Math.floor((candidate * MICRO_JOB_COMPANY_CHARGE_PERCENT + 50) / 100) < workerPoisha) {
    candidate += 1;
  }
  return Math.max(MICRO_JOB_MIN_BUDGET_POISHA, Math.min(MICRO_JOB_MAX_BUDGET_POISHA, candidate));
}

/**
 * Calculates the 2% company service charge (deducted FROM submitted budget, NOT added on top)
 * and validates compatibility between net budget, reward per task, and job limit using integer poisha math.
 */
export function calculateMicroJobBudgetBreakdown(params: {
  totalBudgetBdt: number | string;
  rewardPerTaskBdt: number | string;
  jobLimit: number | string;
}): MicroJobBudgetBreakdown {
  const totalBudgetPoisha = parseBdtToExactPoisha(params.totalBudgetBdt);
  const rewardPerTaskPoisha = parseBdtToExactPoisha(params.rewardPerTaskBdt);
  const parsedLimitRaw =
    typeof params.jobLimit === 'number'
      ? params.jobLimit
      : Number.parseInt(String(params.jobLimit || '').trim(), 10);
  const jobLimit =
    Number.isFinite(parsedLimitRaw) && Number.isInteger(parsedLimitRaw) ? parsedLimitRaw : 0;

  const emptyFailure = (errorCode: string, errorMessageBn: string): MicroJobBudgetBreakdown => {
    const safeTotal = totalBudgetPoisha ?? 0;
    const safeCharge = safeTotal > 0 ? Math.floor((safeTotal * MICRO_JOB_COMPANY_CHARGE_PERCENT + 50) / 100) : 0;
    const safeNet = Math.max(0, safeTotal - safeCharge);
    const safeReward = rewardPerTaskPoisha ?? 0;
    const safeLimit = Math.max(0, jobLimit);
    const safePromised = safeReward > 0 && safeLimit > 0 ? safeReward * safeLimit : 0;
    const maxAllowedJobLimit = safeReward > 0 ? Math.floor(safeNet / safeReward) : 0;
    return {
      ok: false,
      errorCode,
      errorMessageBn,
      totalBudgetPoisha: safeTotal,
      companyChargePoisha: safeCharge,
      netBudgetPoisha: safeNet,
      rewardPerTaskPoisha: safeReward,
      jobLimit: safeLimit,
      totalPromisedPayoutPoisha: safePromised,
      unallocatedRemainderPoisha: Math.max(0, safeNet - safePromised),
      maxAllowedJobLimit,
      totalBudgetBdt: poishaToBdtNumber(safeTotal),
      companyChargeBdt: poishaToBdtNumber(safeCharge),
      netBudgetBdt: poishaToBdtNumber(safeNet),
      rewardPerTaskBdt: poishaToBdtNumber(safeReward),
      totalPromisedPayoutBdt: poishaToBdtNumber(safePromised),
    };
  };

  if (totalBudgetPoisha === null || totalBudgetPoisha <= 0) {
    return emptyFailure(
      'INVALID_TOTAL_BUDGET',
      'সঠিক মোট জব বাজেট লিখুন (সর্বনিম্ন ৳১০০)।'
    );
  }
  if (totalBudgetPoisha < MICRO_JOB_MIN_BUDGET_POISHA) {
    return emptyFailure(
      'BUDGET_BELOW_MINIMUM',
      `সর্বনিম্ন মোট জব বাজেট ৳${MICRO_JOB_MIN_BUDGET_BDT} হতে হবে।`
    );
  }
  if (totalBudgetPoisha > MICRO_JOB_MAX_BUDGET_POISHA) {
    return emptyFailure(
      'BUDGET_ABOVE_MAXIMUM',
      `সর্বোচ্চ নিরাপদ মোট জব বাজেট ৳${MICRO_JOB_MAX_BUDGET_BDT.toLocaleString('en-US')} হতে পারে।`
    );
  }

  // Exact integer 2% charge with half-up rounding in poisha: (totalPoisha * 2 + 50) / 100
  const companyChargePoisha = Math.floor(
    (totalBudgetPoisha * MICRO_JOB_COMPANY_CHARGE_PERCENT + 50) / 100
  );
  const netBudgetPoisha = totalBudgetPoisha - companyChargePoisha;

  if (rewardPerTaskPoisha === null || rewardPerTaskPoisha < MICRO_JOB_MIN_REWARD_POISHA) {
    return emptyFailure(
      'INVALID_TASK_REWARD',
      'প্রতি কাজের রিওয়ার্ড কমপক্ষে ৳০.৫০ (৫০ পয়সা) হতে হবে।'
    );
  }
  if (rewardPerTaskPoisha > netBudgetPoisha) {
    return emptyFailure(
      'REWARD_EXCEEDS_NET_BUDGET',
      `প্রতি কাজের রিওয়ার্ড (৳${formatPoishaAsBdt(rewardPerTaskPoisha)}) নেট মাইক্রো জব বাজেটের (৳${formatPoishaAsBdt(netBudgetPoisha)}) চেয়ে বেশি হতে পারবে না।`
    );
  }

  if (!Number.isInteger(jobLimit) || jobLimit < 1 || jobLimit > MICRO_JOB_MAX_TASK_LIMIT) {
    return emptyFailure(
      'INVALID_JOB_LIMIT',
      `জব লিমিট ১ থেকে ${MICRO_JOB_MAX_TASK_LIMIT.toLocaleString('en-US')}-এর মধ্যে একটি পূর্ণসংখ্যা হতে হবে।`
    );
  }

  const maxAllowedJobLimit = Math.floor(netBudgetPoisha / rewardPerTaskPoisha);
  const totalPromisedPayoutPoisha = rewardPerTaskPoisha * jobLimit;

  if (totalPromisedPayoutPoisha > netBudgetPoisha) {
    return emptyFailure(
      'PROMISED_PAYOUT_EXCEEDS_NET_BUDGET',
      `মোট কাজের রিওয়ার্ড (৳${formatPoishaAsBdt(totalPromisedPayoutPoisha)}) নেট জব বাজেট (৳${formatPoishaAsBdt(netBudgetPoisha)}) অতিক্রম করেছে। এই বাজেট ও রিওয়ার্ডে সর্বোচ্চ ${maxAllowedJobLimit}টি কাজ দেওয়া যাবে।`
    );
  }

  return {
    ok: true,
    totalBudgetPoisha,
    companyChargePoisha,
    netBudgetPoisha,
    rewardPerTaskPoisha,
    jobLimit,
    totalPromisedPayoutPoisha,
    unallocatedRemainderPoisha: netBudgetPoisha - totalPromisedPayoutPoisha,
    maxAllowedJobLimit,
    totalBudgetBdt: poishaToBdtNumber(totalBudgetPoisha),
    companyChargeBdt: poishaToBdtNumber(companyChargePoisha),
    netBudgetBdt: poishaToBdtNumber(netBudgetPoisha),
    rewardPerTaskBdt: poishaToBdtNumber(rewardPerTaskPoisha),
    totalPromisedPayoutBdt: poishaToBdtNumber(totalPromisedPayoutPoisha),
  };
}

/**
 * Validates that a job link is an explicit http:// or https:// URL without mutating valid URLs unnecessarily.
 */
export function validateMicroJobLink(rawUrl: string): { ok: boolean; normalized: string; messageBn?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1000) {
    return { ok: false, normalized: '', messageBn: 'সঠিক জব লিঙ্ক (https://...) প্রদান করুন।' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, normalized: '', messageBn: 'জব লিঙ্ক অবশ্যই http:// বা https:// দিয়ে শুরু হতে হবে।' };
    }
    return { ok: true, normalized: parsed.toString() };
  } catch {
    return { ok: false, normalized: '', messageBn: 'সঠিক ওয়েব লিঙ্ক (যেমন https://...) লিখুন।' };
  }
}

/**
 * Strips unsafe tags/attributes from rich-text job descriptions while retaining
 * B, I, U, S, UL, OL, LI, P, BR, DIV, and safe IMG elements.
 */
export function sanitizeMicroJobHtml(rawHtml: string): string {
  let html = String(rawHtml || '').slice(0, 20_000);
  html = html.replace(/<\s*(script|style|iframe|object|embed|form|input|button|meta|link)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  html = html.replace(/<\s*(script|style|iframe|object|embed|form|input|button|meta|link)[^>]*\/?>/gi, '');
  html = html.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  html = html.replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  html = html.replace(/(href|src)\s*=\s*(["'])\s*javascript:[\s\S]*?\2/gi, '$1=$2#$2');
  return html.trim();
}

export function stripHtmlToPlainText(rawHtml: string): string {
  return String(rawHtml || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Computes the server-authoritative 24-hour auto-approval deadline from a trusted submittedAt ISO timestamp.
 */
export function computeAutoApproveAtIso(submittedAtIso: string): string {
  const parsed = Date.parse(submittedAtIso);
  if (!Number.isFinite(parsed)) return '';
  return new Date(parsed + MICRO_JOB_AUTO_APPROVE_MS).toISOString();
}

/**
 * Formats remaining time until auto-approval in clean Bangla or English without duplicating languages.
 */
export function formatAutoApproveCountdown(
  autoApproveAtIso: string | undefined,
  nowMs: number,
  isBangla: boolean
): { expired: boolean; label: string } {
  if (!autoApproveAtIso) {
    return {
      expired: false,
      label: isBangla ? '২৪ ঘণ্টার মধ্যে অটো-অ্যাপ্রুভ' : 'Auto-approves within 24h',
    };
  }
  const deadlineMs = Date.parse(autoApproveAtIso);
  if (!Number.isFinite(deadlineMs)) {
    return {
      expired: false,
      label: isBangla ? '২৪ ঘণ্টার মধ্যে অটো-অ্যাপ্রুভ' : 'Auto-approves within 24h',
    };
  }
  const diffMs = deadlineMs - nowMs;
  if (diffMs <= 0) {
    return {
      expired: true,
      label: isBangla ? '২৪ ঘণ্টা পূর্ণ — অটো-অ্যাপ্রুভাল প্রক্রিয়াধীন' : '24h elapsed — auto-approval due',
    };
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (isBangla) {
    return {
      expired: false,
      label:
        hours > 0
          ? `অটো-অ্যাপ্রুভ বাকি: ${hours} ঘণ্টা ${minutes} মিনিট`
          : `অটো-অ্যাপ্রুভ বাকি: ${Math.max(1, minutes)} মিনিট`,
    };
  }
  return {
    expired: false,
    label:
      hours > 0
        ? `Auto-approves in ${hours}h ${minutes}m`
        : `Auto-approves in ${Math.max(1, minutes)}m`,
  };
}

export function toPublicMicroJobItem(job: MicroJobRecord): PublicMicroJobItem | null {
  if (
    job.status !== 'approved' ||
    !job.isPublished ||
    job.remainingTasksCount <= 0 ||
    job.remainingBudgetPoisha < job.rewardPerTaskPoisha
  ) {
    return null;
  }
  const publishedAt = job.publishedAt || job.approvedAt || job.updatedAt;
  return {
    jobId: job.jobId,
    numericJobId: job.numericJobId,
    title: job.title,
    jobLink: job.jobLink,
    imageUrl: job.imageUrl,
    descriptionHtml: job.descriptionHtml,
    descriptionText: job.descriptionText,
    proofInstructions: job.proofInstructions,
    rewardPerTaskPoisha: job.rewardPerTaskPoisha,
    rewardPerTaskBdt: poishaToBdtNumber(job.rewardPerTaskPoisha),
    jobLimit: job.jobLimit,
    claimedTasksCount: job.claimedTasksCount,
    completedTasksCount: job.completedTasksCount,
    remainingTasksCount: job.remainingTasksCount,
    status: 'approved',
    isPublished: true,
    publishedAt,
    updatedAt: job.updatedAt || publishedAt,
  };
}

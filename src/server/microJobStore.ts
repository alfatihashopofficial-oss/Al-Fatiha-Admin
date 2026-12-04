/**
 * Job Post + Micro Job Integration — Authoritative Server Store
 *
 * Security & Concurrency Guarantees:
 * - Exact integer poisha arithmetic (2% company charge deducted FROM submitted budget).
 * - Reseller submissions ALWAYS start as `status: 'pending', isPublished: false` with idempotency locks.
 * - Only verified Super Admins can approve, reject, pause, resume, edit, or delete jobs.
 * - Approval is atomic & idempotent (never publishes duplicates on repeated clicks).
 * - Public Micro Job queries return ONLY approved, active jobs with available slots & remaining budget,
 *   stripped of private reseller/financial fields.
 * - Workers cannot claim their own job, cannot claim the same job twice, and cannot exceed `jobLimit`
 *   or `remainingBudgetPoisha`.
 * - ZERO automatic worker payouts (claims/proofs wait for verified admin task review).
 * - ZERO insecure client-side wallet mutations. Wallet deduction/refund hooks run ONLY when a
 *   server-authoritative atomic wallet adapter is configured.
 */

import crypto from 'node:crypto';
import { FieldPath, FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  bdtToPoishaExact,
  buildInitialWalletFields,
  poishaToBdtExact,
} from './walletDepositBackend.ts';
import {
  MICRO_JOB_AUTO_APPROVE_MS,
  MICRO_JOB_MAX_PROOF_IMAGES,
  MICRO_JOB_SUBMISSION_SUCCESS_BN,
  calculateMicroJobBudgetBreakdown,
  computeAutoApproveAtIso,
  parseBdtToExactPoisha,
  poishaToBdtNumber,
  sanitizeMicroJobHtml,
  stripHtmlToPlainText,
  toPublicMicroJobItem,
  validateMicroJobLink,
  type MicroJobAdminEditInput,
  type MicroJobAdminSummary,
  type MicroJobAuditEntry,
  type MicroJobClaimAuditEntry,
  type MicroJobClaimPayoutStatus,
  type MicroJobClaimRecord,
  type MicroJobClaimReviewRole,
  type MicroJobClaimVerificationSummary,
  type MicroJobIdempotencyRecord,
  type MicroJobImageAssetMetadata,
  type MicroJobManualPaymentMethod,
  type MicroJobManualPaymentStatus,
  type MicroJobNotificationEventType,
  type MicroJobNotificationRecord,
  type MicroJobPaginationOptions,
  type MicroJobPaymentMode,
  type MicroJobPaymentStatus,
  type MicroJobPendingDraftRecord,
  type MicroJobRecord,
  type MicroJobStatus,
  type MicroJobSubmitInput,
  type MicroJobWalletReservationStatus,
  type OwnerMicroJobSubmissionView,
  type PublicMicroJobItem,
} from '../types/microJob.ts';

export const MICRO_JOBS_COLLECTION = 'microJobs';
export const MICRO_JOBS_PUBLIC_COLLECTION = 'microJobsPublic';
export const MICRO_JOB_IDEMPOTENCY_COLLECTION = 'microJobIdempotency';
export const MICRO_JOB_CLAIMS_COLLECTION = 'microJobClaims';
export const MICRO_JOB_NOTIFICATIONS_COLLECTION = 'microJobNotifications';
export const MICRO_JOB_PENDING_DRAFTS_COLLECTION = 'microJobPendingDrafts';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;
const SAFE_IDEM_REGEX = /^[a-zA-Z0-9_-]{8,96}$/;

export interface MicroJobWalletAdapter {
  reserveJobBudgetAtomically: (params: {
    resellerUid: string;
    jobId: string;
    totalBudgetPoisha: number;
    companyChargePoisha: number;
    netBudgetPoisha: number;
  }) => Promise<{ ok: boolean; txnId?: string; errorCode?: string; messageBn?: string }>;
  refundJobBudgetAtomically: (params: {
    resellerUid: string;
    jobId: string;
    totalBudgetPoisha: number;
    originalTxnId: string;
    reason: string;
  }) => Promise<{ ok: boolean; txnId?: string; errorCode?: string; messageBn?: string }>;
}

export type MicroJobWorkerPayoutSource =
  | 'owner_manual_approve'
  | 'admin_manual_approve'
  | 'auto_24h_approve'
  | 'admin_payout_retry';

export interface MicroJobWorkerPayoutAdapter {
  creditWorkerRewardAtomically: (params: {
    workerUid: string;
    jobId: string;
    claimId: string;
    numericJobId: number;
    jobTitle: string;
    amountPoisha: number;
    source: MicroJobWorkerPayoutSource;
    actorUid?: string;
  }) => Promise<{
    ok: boolean;
    alreadyPaid?: boolean;
    walletTxnId?: string;
    errorCode?: string;
    messageBn?: string;
  }>;
}

export interface MicroJobAutoApprovalSweepResult {
  ok: boolean;
  checkedCount: number;
  approvedCount: number;
  paidCount: number;
  pendingPayoutCount: number;
  payoutFailedCount: number;
  skippedCount: number;
  failedClaimCount?: number;
  failedClaimIds?: string[];
  processedClaimIds: string[];
  hasMore?: boolean;
  nextCursor?: string;
  errorCode?: string;
  messageBn?: string;
}

export const MAX_MICRO_JOB_SINGLE_INLINE_IMAGE_CHARS = 350_000;
export const MAX_MICRO_JOB_TOTAL_INLINE_PROOF_CHARS = 450_000;
export const MAX_MICRO_JOB_FIRESTORE_DOC_BYTES = 700_000;
export const DEFAULT_MICRO_JOB_PAGE_LIMIT = 100;
export const MAX_MICRO_JOB_PAGE_LIMIT = 100;

export const FORBIDDEN_CLIENT_PROOF_FIELDS = [
  'submittedAt',
  'autoApproveAt',
  'autoApproved',
  'autoApprovedAt',
  'status',
  'payoutEligible',
  'payoutStatus',
  'reviewedAt',
  'reviewedByUid',
  'reviewedByEmail',
  'reviewedByRole',
  'walletTxnId',
  'payoutAmountPoisha',
  'payoutAttemptedAt',
  'payoutError',
  'paidAt',
  'workerUid',
  'resellerUid',
  'rewardPerTaskPoisha',
  'rewardPerTaskBdt',
] as const;

export function detectForbiddenClientProofOverrides(
  rawBody?: Record<string, unknown> | null
): string[] {
  if (!rawBody || typeof rawBody !== 'object') return [];
  const forbidden: string[] = [];
  for (const field of FORBIDDEN_CLIENT_PROOF_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(rawBody, field) && rawBody[field] !== undefined) {
      forbidden.push(field);
    }
  }
  return forbidden;
}

export function encodeMicroJobPageCursor(sortValue: string, docId: string): string {
  return Buffer.from(JSON.stringify({ v: String(sortValue || ''), id: String(docId || '') }), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function decodeMicroJobPageCursor(cursor?: string): { v: string; id: string } | null {
  const clean = String(cursor || '').trim();
  if (!clean || clean.length > 512) return null;
  try {
    const normalized = clean.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.v === 'string' &&
      typeof parsed.id === 'string' &&
      SAFE_ID_REGEX.test(parsed.id)
    ) {
      return { v: parsed.v, id: parsed.id };
    }
    return null;
  } catch {
    return null;
  }
}

export function encodeAutoApprovalCursor(autoApproveAt: string, claimId: string): string {
  return encodeMicroJobPageCursor(autoApproveAt, claimId);
}

export function decodeAutoApprovalCursor(
  cursor?: string
): { autoApproveAt: string; claimId: string } | null {
  const decoded = decodeMicroJobPageCursor(cursor);
  if (!decoded || !decoded.v || !decoded.id) return null;
  return { autoApproveAt: decoded.v, claimId: decoded.id };
}

export function clampMicroJobPageLimit(rawLimit?: number, fallback = DEFAULT_MICRO_JOB_PAGE_LIMIT): number {
  const n = Number(rawLimit);
  if (!Number.isFinite(n) || n <= 0) return Math.max(1, Math.min(MAX_MICRO_JOB_PAGE_LIMIT, Math.trunc(fallback)));
  return Math.max(1, Math.min(MAX_MICRO_JOB_PAGE_LIMIT, Math.trunc(n)));
}

export function estimateFirestoreDocumentBytes(doc: Record<string, unknown>): number {
  try {
    const jsonBytes = Buffer.byteLength(JSON.stringify(doc), 'utf8');
    // Conservative 12% overhead factor for Firestore protobuf field framing
    return Math.ceil(jsonBytes * 1.12);
  } catch {
    return MAX_MICRO_JOB_FIRESTORE_DOC_BYTES + 1;
  }
}

export function buildPersistedClaimDoc(claim: MicroJobClaimRecord): MicroJobClaimRecord {
  const hasImages = Array.isArray(claim.proofImages) && claim.proofImages.length > 0;
  const firstImg = hasImages ? String(claim.proofImages![0] || '') : '';
  const isInlineBase64 = firstImg.startsWith('data:');
  // SECURITY & 1 MiB GUARD: Never duplicate inline base64 data across both `proofImages[0]` and `proofImageUrl`
  // in persisted Firestore documents. Compact HTTPS Storage URLs may remain in `proofImageUrl`.
  const persistedProofImageUrl = isInlineBase64
    ? ''
    : claim.proofImageUrl && !claim.proofImageUrl.startsWith('data:')
      ? claim.proofImageUrl
      : hasImages
        ? firstImg
        : claim.proofImageUrl || '';
  return {
    ...claim,
    proofImageUrl: persistedProofImageUrl,
  };
}

export interface MicroJobStoreAdapter {
  getJobById: (
    jobId: string,
    idToken?: string
  ) => Promise<{ ok: boolean; job: MicroJobRecord | null; updateTime?: string; errorCode?: string; errorMessage?: string }>;
  listAllJobs: (
    idToken?: string,
    pagination?: MicroJobPaginationOptions
  ) => Promise<{ ok: boolean; jobs: MicroJobRecord[]; nextCursor?: string; hasMore?: boolean; errorCode?: string; errorMessage?: string }>;
  listPublicApprovedJobs: (
    idToken?: string,
    pagination?: MicroJobPaginationOptions
  ) => Promise<{ ok: boolean; jobs: PublicMicroJobItem[]; nextCursor?: string; hasMore?: boolean; errorCode?: string; errorMessage?: string }>;
  listJobsByResellerUid: (
    resellerUid: string,
    idToken: string,
    pagination?: MicroJobPaginationOptions
  ) => Promise<{ ok: boolean; jobs: MicroJobRecord[]; nextCursor?: string; hasMore?: boolean; errorCode?: string; errorMessage?: string }>;
  getIdempotencyLock: (
    idemId: string,
    idToken: string
  ) => Promise<{ ok: boolean; lock: MicroJobIdempotencyRecord | null; errorCode?: string; errorMessage?: string }>;
  createJobAndIdempotency: (params: {
    job: MicroJobRecord;
    idempotency: MicroJobIdempotencyRecord;
    idToken: string;
  }) => Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }>;
  updateJob: (params: {
    job: MicroJobRecord;
    expectedUpdateTime?: string;
    idToken: string;
  }) => Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }>;
  deleteJob: (params: {
    jobId: string;
    idToken: string;
  }) => Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }>;
  getClaimById: (
    claimId: string,
    idToken: string
  ) => Promise<{ ok: boolean; claim: MicroJobClaimRecord | null; updateTime?: string; errorCode?: string; errorMessage?: string }>;
  listClaimsByWorkerUid: (
    workerUid: string,
    idToken: string,
    pagination?: MicroJobPaginationOptions
  ) => Promise<{ ok: boolean; claims: MicroJobClaimRecord[]; nextCursor?: string; hasMore?: boolean; errorCode?: string; errorMessage?: string }>;
  listClaimsByResellerUid?: (
    resellerUid: string,
    idToken: string,
    pagination?: MicroJobPaginationOptions
  ) => Promise<{ ok: boolean; status?: number; claims: MicroJobClaimRecord[]; nextCursor?: string; hasMore?: boolean; errorCode?: string; errorMessage?: string }>;
  listAllClaimsForAdmin: (
    idToken: string,
    pagination?: MicroJobPaginationOptions
  ) => Promise<{ ok: boolean; claims: MicroJobClaimRecord[]; nextCursor?: string; hasMore?: boolean; errorCode?: string; errorMessage?: string }>;
  claimJobAtomically: (params: {
    jobId: string;
    workerUid: string;
    workerName: string;
    workerEmail: string;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    alreadyClaimed?: boolean;
    claim?: MicroJobClaimRecord;
    job?: MicroJobRecord;
    errorCode?: string;
    messageBn?: string;
  }>;
  claimAndSubmitProofAtomically?: (params: {
    jobId: string;
    workerUid: string;
    workerName: string;
    workerEmail: string;
    proofText: string;
    proofUrl: string;
    proofImageUrl: string;
    proofImages: string[];
    proofAttachments?: MicroJobImageAssetMetadata[];
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    claim?: MicroJobClaimRecord;
    job?: MicroJobRecord;
    jobCompletedNow?: boolean;
    errorCode?: string;
    messageBn?: string;
  }>;
  updateClaimProof: (params: {
    claim: MicroJobClaimRecord;
    expectedUpdateTime?: string;
    idToken: string;
  }) => Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }>;
  reviewClaimForAdmin: (params: {
    claimId: string;
    decision: 'approve' | 'reject';
    rejectionReason?: string;
    reviewNote?: string;
    adminUid: string;
    adminEmail: string;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    alreadyApproved?: boolean;
    alreadyRejected?: boolean;
    claim?: MicroJobClaimRecord;
    errorCode?: string;
    messageBn?: string;
  }>;
  reviewClaimByOwner?: (params: {
    claimId: string;
    decision: 'approve' | 'reject';
    rejectionReason?: string;
    reviewNote?: string;
    ownerUid: string;
    ownerEmail: string;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    alreadyApproved?: boolean;
    alreadyRejected?: boolean;
    claim?: MicroJobClaimRecord;
    errorCode?: string;
    messageBn?: string;
  }>;
  processDueAutoApprovals?: (params: {
    nowMs: number;
    limit?: number;
    cursorClaimId?: string;
  }) => Promise<MicroJobAutoApprovalSweepResult>;
  retryClaimPayoutForAdmin?: (params: {
    claimId: string;
    adminUid: string;
    adminEmail: string;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    alreadyPaid?: boolean;
    claim?: MicroJobClaimRecord;
    errorCode?: string;
    messageBn?: string;
  }>;
  upsertNotification?: (
    notif: MicroJobNotificationRecord,
    idToken?: string
  ) => Promise<{ ok: boolean }>;
  listNotificationsByRecipientUid?: (
    recipientUid: string,
    idToken: string,
    pagination?: MicroJobPaginationOptions
  ) => Promise<{ ok: boolean; notifications: MicroJobNotificationRecord[]; nextCursor?: string; hasMore?: boolean; errorCode?: string; errorMessage?: string }>;
  markNotificationRead?: (
    notifId: string,
    recipientUid: string,
    idToken: string
  ) => Promise<{ ok: boolean; status?: number; errorCode?: string }>;
  savePendingJobDraft?: (
    draft: MicroJobPendingDraftRecord
  ) => Promise<{ ok: boolean; errorCode?: string; errorMessage?: string }>;
  getPendingJobDraft?: (
    invoiceId: string
  ) => Promise<{ ok: boolean; draft: MicroJobPendingDraftRecord | null; errorCode?: string; errorMessage?: string }>;
  markPendingJobDraftStatus?: (
    invoiceId: string,
    status: 'finalized' | 'cancelled' | 'failed',
    finalizedJobId?: string
  ) => Promise<{ ok: boolean }>;
  walletAdapter?: MicroJobWalletAdapter;
  workerPayoutAdapter?: MicroJobWorkerPayoutAdapter;
}

export function buildSafePublicWorkerId(workerUid: string): string {
  const clean = String(workerUid || '').trim();
  if (!clean) return 'WK-000000';
  const digest = crypto.createHash('sha256').update(`alfatiha-worker:${clean}`).digest('hex');
  return `WK-${digest.slice(0, 6).toUpperCase()}`;
}

export function toOwnerMicroJobSubmissionView(
  claim: MicroJobClaimRecord,
  job?: Pick<MicroJobRecord, 'imageUrl'> | null
): OwnerMicroJobSubmissionView {
  const normalizedImages = Array.isArray(claim.proofImages) && claim.proofImages.length > 0
    ? claim.proofImages.filter(Boolean).slice(0, MICRO_JOB_MAX_PROOF_IMAGES)
    : claim.proofImageUrl
      ? [claim.proofImageUrl]
      : [];
  const autoApproveAt =
    claim.autoApproveAt || (claim.submittedAt ? computeAutoApproveAtIso(claim.submittedAt) : '');
  return {
    claimId: claim.claimId,
    jobId: claim.jobId,
    numericJobId: claim.numericJobId,
    jobTitle: claim.jobTitle,
    jobImageUrl: String(job?.imageUrl || claim.jobImageUrl || ''),
    jobLink: claim.jobLink,
    workerName: claim.workerName || 'কর্মী',
    workerPublicId: buildSafePublicWorkerId(claim.workerUid),
    rewardPerTaskPoisha: claim.rewardPerTaskPoisha,
    rewardPerTaskBdt: claim.rewardPerTaskBdt,
    status: claim.status,
    payoutEligible: claim.payoutEligible,
    payoutStatus: claim.payoutStatus,
    proofText: claim.proofText,
    proofUrl: claim.proofUrl,
    proofImageUrl: claim.proofImageUrl || normalizedImages[0] || '',
    proofImages: normalizedImages,
    ...(claim.proofAttachments && claim.proofAttachments.length > 0
      ? { proofAttachments: claim.proofAttachments }
      : {}),
    rejectionReason: claim.rejectionReason,
    reviewNote: claim.reviewNote,
    reviewedByRole: claim.reviewedByRole || '',
    reviewedAt: claim.reviewedAt,
    claimedAt: claim.claimedAt,
    submittedAt: claim.submittedAt,
    autoApproveAt,
    autoApproved: Boolean(claim.autoApproved),
    autoApprovedAt: claim.autoApprovedAt || '',
    walletTxnId: claim.walletTxnId || '',
    paidAt: claim.paidAt || '',
    updatedAt: claim.updatedAt,
  };
}

function toIsoSafe(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && typeof (value as { toDate?: () => Date }).toDate === 'function') {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  if (value instanceof Date) return value.toISOString();
  return '';
}

export function normalizeMicroJobDoc(raw: Record<string, unknown>, fallbackId = ''): MicroJobRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const jobId = String(raw.jobId || fallbackId || '').trim();
  if (!jobId) return null;

  const totalBudgetPoisha = Math.max(0, Math.trunc(Number(raw.totalBudgetPoisha || 0)));
  const companyChargePoisha = Math.max(0, Math.trunc(Number(raw.companyChargePoisha || 0)));
  const netBudgetPoisha = Math.max(0, Math.trunc(Number(raw.netBudgetPoisha || Math.max(0, totalBudgetPoisha - companyChargePoisha))));
  const rewardPerTaskPoisha = Math.max(0, Math.trunc(Number(raw.rewardPerTaskPoisha || 0)));
  const jobLimit = Math.max(0, Math.trunc(Number(raw.jobLimit || 0)));
  const totalPromisedPayoutPoisha = Math.max(
    0,
    Math.trunc(Number(raw.totalPromisedPayoutPoisha || rewardPerTaskPoisha * jobLimit))
  );
  const claimedTasksCount = Math.max(0, Math.trunc(Number(raw.claimedTasksCount || 0)));
  const completedTasksCount = Math.max(0, Math.trunc(Number(raw.completedTasksCount || 0)));
  const remainingTasksCount = Math.max(
    0,
    Math.trunc(
      raw.remainingTasksCount !== undefined
        ? Number(raw.remainingTasksCount)
        : Math.max(0, jobLimit - claimedTasksCount)
    )
  );
  const remainingBudgetPoisha = Math.max(
    0,
    Math.trunc(
      raw.remainingBudgetPoisha !== undefined
        ? Number(raw.remainingBudgetPoisha)
        : Math.max(0, netBudgetPoisha - claimedTasksCount * rewardPerTaskPoisha)
    )
  );

  const rawStatus = String(raw.status || 'pending').trim().toLowerCase();
  const status: MicroJobStatus =
    rawStatus === 'approved' ||
    rawStatus === 'rejected' ||
    rawStatus === 'paused' ||
    rawStatus === 'completed'
      ? rawStatus
      : 'pending';

  const rawWalletStatus = String(raw.walletReservationStatus || 'manual_admin_verification_required');
  const walletReservationStatus: MicroJobWalletReservationStatus =
    rawWalletStatus === 'reserved' ||
    rawWalletStatus === 'refunded' ||
    rawWalletStatus === 'settled'
      ? rawWalletStatus
      : 'manual_admin_verification_required';

  const auditHistory: MicroJobAuditEntry[] = Array.isArray(raw.auditHistory)
    ? raw.auditHistory
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e) => ({
          action: (String(e.action || 'edited') as MicroJobAuditEntry['action']),
          actorUid: String(e.actorUid || ''),
          actorEmail: String(e.actorEmail || ''),
          at: toIsoSafe(e.at),
          ...(typeof e.note === 'string' && e.note ? { note: e.note } : {}),
        }))
    : [];

  const descHtml = sanitizeMicroJobHtml(String(raw.descriptionHtml || ''));
  const descText = String(raw.descriptionText || stripHtmlToPlainText(descHtml));

  const rawPaymentStatus = String(raw.paymentStatus || '').trim();
  const paymentStatus: MicroJobPaymentStatus | undefined =
    rawPaymentStatus === 'awaiting_admin_verification' ||
    rawPaymentStatus === 'manual_payment_verified' ||
    rawPaymentStatus === 'manual_payment_rejected' ||
    rawPaymentStatus === 'paid_via_auto_gateway' ||
    rawPaymentStatus === 'paid_via_zinipay' ||
    rawPaymentStatus === 'reserved_from_wallet' ||
    rawPaymentStatus === 'refunded'
      ? rawPaymentStatus
      : undefined;
  const rawPaymentMode = String(raw.paymentMode || '').trim();
  const paymentMode: MicroJobPaymentMode | undefined =
    rawPaymentMode === 'manual' || rawPaymentMode === 'auto' ? rawPaymentMode : undefined;
  const rawManualMethod = String(raw.manualPaymentMethod || '').trim().toLowerCase();
  const manualPaymentMethod: MicroJobManualPaymentMethod | undefined =
    rawManualMethod === 'bkash' ||
    rawManualMethod === 'nagad' ||
    rawManualMethod === 'rocket' ||
    rawManualMethod === 'upay'
      ? rawManualMethod
      : undefined;
  const manualPaymentNumber = String(raw.manualPaymentNumber || '').trim();
  const manualTransactionId = String(raw.manualTransactionId || '').trim();
  const manualPaymentScreenshotUrl = String(raw.manualPaymentScreenshotUrl || '').trim();
  const rawManualStatus = String(raw.manualPaymentStatus || '').trim();
  const manualPaymentStatus: MicroJobManualPaymentStatus | undefined =
    rawManualStatus === 'pending_verification' ||
    rawManualStatus === 'approved' ||
    rawManualStatus === 'rejected'
      ? rawManualStatus
      : undefined;
  const manualPaymentVerifiedAt = toIsoSafe(raw.manualPaymentVerifiedAt);
  const manualPaymentVerifiedByUid = String(raw.manualPaymentVerifiedByUid || '').trim();
  const manualPaymentVerifiedByEmail = String(raw.manualPaymentVerifiedByEmail || '').trim();
  const manualPaymentRejectionReason = String(raw.manualPaymentRejectionReason || '').trim();
  const paymentInvoiceId = String(raw.paymentInvoiceId || '').trim();
  const paymentRef = String(raw.paymentRef || '').trim();
  const paidAt = toIsoSafe(raw.paidAt);
  const paidOutPoisha =
    raw.paidOutPoisha !== undefined && Number.isFinite(Number(raw.paidOutPoisha))
      ? Math.max(0, Math.trunc(Number(raw.paidOutPoisha)))
      : undefined;
  const coverImageMetaCheck = raw.coverImageMeta ? validateImageAssetMetadata(raw.coverImageMeta) : null;
  const coverImageMeta = coverImageMetaCheck?.ok ? coverImageMetaCheck.meta : undefined;

  return {
    jobId,
    numericJobId: Math.max(10000, Math.trunc(Number(raw.numericJobId || 11000))),
    resellerUid: String(raw.resellerUid || '').trim(),
    resellerName: String(raw.resellerName || 'রিসেলার').trim(),
    resellerEmail: String(raw.resellerEmail || '').trim(),
    title: String(raw.title || '').trim(),
    jobLink: String(raw.jobLink || '').trim(),
    imageUrl: String(raw.imageUrl || '').trim(),
    descriptionHtml: descHtml,
    descriptionText: descText,
    proofInstructions: String(raw.proofInstructions || '').trim(),
    totalBudgetPoisha,
    companyChargePoisha,
    netBudgetPoisha,
    rewardPerTaskPoisha,
    totalPromisedPayoutPoisha,
    remainingBudgetPoisha,
    totalBudgetBdt: poishaToBdtNumber(totalBudgetPoisha),
    companyChargeBdt: poishaToBdtNumber(companyChargePoisha),
    netBudgetBdt: poishaToBdtNumber(netBudgetPoisha),
    rewardPerTaskBdt: poishaToBdtNumber(rewardPerTaskPoisha),
    remainingBudgetBdt: poishaToBdtNumber(remainingBudgetPoisha),
    jobLimit,
    claimedTasksCount,
    completedTasksCount,
    remainingTasksCount,
    status,
    isPublished: status === 'approved' && Boolean(raw.isPublished),
    termsAccepted: Boolean(raw.termsAccepted),
    walletReservationStatus,
    walletReservationTxnId: String(raw.walletReservationTxnId || ''),
    ...(paymentMode ? { paymentMode } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
    ...(paymentInvoiceId ? { paymentInvoiceId } : {}),
    ...(paymentRef ? { paymentRef } : {}),
    ...(paidAt ? { paidAt } : {}),
    ...(paidOutPoisha !== undefined ? { paidOutPoisha } : {}),
    ...(manualPaymentMethod ? { manualPaymentMethod } : {}),
    ...(manualPaymentNumber ? { manualPaymentNumber } : {}),
    ...(manualTransactionId ? { manualTransactionId } : {}),
    ...(manualPaymentScreenshotUrl ? { manualPaymentScreenshotUrl } : {}),
    ...(manualPaymentStatus ? { manualPaymentStatus } : {}),
    ...(manualPaymentVerifiedAt ? { manualPaymentVerifiedAt } : {}),
    ...(manualPaymentVerifiedByUid ? { manualPaymentVerifiedByUid } : {}),
    ...(manualPaymentVerifiedByEmail ? { manualPaymentVerifiedByEmail } : {}),
    ...(manualPaymentRejectionReason ? { manualPaymentRejectionReason } : {}),
    ...(coverImageMeta ? { coverImageMeta } : {}),
    rejectionReason: String(raw.rejectionReason || ''),
    adminNote: String(raw.adminNote || ''),
    idempotencyKey: String(raw.idempotencyKey || ''),
    submittedAt: toIsoSafe(raw.submittedAt) || toIsoSafe(raw.createdAt),
    approvedAt: toIsoSafe(raw.approvedAt),
    publishedAt: toIsoSafe(raw.publishedAt),
    rejectedAt: toIsoSafe(raw.rejectedAt),
    pausedAt: toIsoSafe(raw.pausedAt),
    createdAt: toIsoSafe(raw.createdAt) || toIsoSafe(raw.submittedAt),
    updatedAt: toIsoSafe(raw.updatedAt) || toIsoSafe(raw.createdAt),
    auditHistory,
  };
}

export function normalizePublicMicroJobDoc(
  raw: Record<string, unknown>,
  fallbackId = ''
): PublicMicroJobItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const jobId = String(raw.jobId || fallbackId || '').trim();
  if (!jobId) return null;

  const status = String(raw.status || '').trim().toLowerCase();
  const isPublished = raw.isPublished === true;
  const rewardPerTaskPoisha = Math.max(0, Math.trunc(Number(raw.rewardPerTaskPoisha || 0)));
  const jobLimit = Math.max(0, Math.trunc(Number(raw.jobLimit || 0)));
  const claimedTasksCount = Math.max(0, Math.trunc(Number(raw.claimedTasksCount || 0)));
  const completedTasksCount = Math.max(0, Math.trunc(Number(raw.completedTasksCount || 0)));
  const remainingTasksCount = Math.max(
    0,
    Math.trunc(
      raw.remainingTasksCount !== undefined
        ? Number(raw.remainingTasksCount)
        : Math.max(0, jobLimit - claimedTasksCount)
    )
  );

  if (
    status !== 'approved' ||
    !isPublished ||
    remainingTasksCount <= 0 ||
    rewardPerTaskPoisha < 50 ||
    jobLimit < 1
  ) {
    return null;
  }

  const descHtml = sanitizeMicroJobHtml(String(raw.descriptionHtml || ''));
  const descText = String(raw.descriptionText || stripHtmlToPlainText(descHtml));
  const publishedAt = toIsoSafe(raw.publishedAt) || toIsoSafe(raw.updatedAt);

  return {
    jobId,
    numericJobId: Math.max(10000, Math.trunc(Number(raw.numericJobId || 11000))),
    title: String(raw.title || '').trim(),
    jobLink: String(raw.jobLink || '').trim(),
    imageUrl: String(raw.imageUrl || '').trim(),
    descriptionHtml: descHtml,
    descriptionText: descText,
    proofInstructions: String(raw.proofInstructions || '').trim(),
    rewardPerTaskPoisha,
    rewardPerTaskBdt: poishaToBdtNumber(rewardPerTaskPoisha),
    jobLimit,
    claimedTasksCount,
    completedTasksCount,
    remainingTasksCount,
    status: 'approved',
    isPublished: true,
    publishedAt,
    updatedAt: toIsoSafe(raw.updatedAt) || publishedAt,
  };
}

export function sortPublicMicroJobsNewestFirst(jobs: PublicMicroJobItem[]): PublicMicroJobItem[] {
  return [...jobs].sort((a, b) => {
    const tA = b.publishedAt || b.updatedAt || '';
    const tB = a.publishedAt || a.updatedAt || '';
    const cmp = tA.localeCompare(tB);
    if (cmp !== 0) return cmp;
    return b.numericJobId - a.numericJobId;
  });
}

export function normalizeMicroJobClaimDoc(raw: Record<string, unknown>, fallbackId = ''): MicroJobClaimRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const claimId = String(raw.claimId || fallbackId || '').trim();
  if (!claimId) return null;
  const rewardPerTaskPoisha = Math.max(0, Math.trunc(Number(raw.rewardPerTaskPoisha || 0)));
  const rawStatus = String(raw.status || 'claimed');
  const status: MicroJobClaimRecord['status'] =
    rawStatus === 'submitted_pending_verification' ||
    rawStatus === 'verified_pending_payout' ||
    rawStatus === 'paid' ||
    rawStatus === 'rejected'
      ? rawStatus
      : 'claimed';

  const payoutEligible = status === 'verified_pending_payout' || status === 'paid';
  const rawPayoutStatus = String(raw.payoutStatus || '');
  const payoutStatus: MicroJobClaimPayoutStatus =
    status === 'paid'
      ? 'paid'
      : status === 'verified_pending_payout'
        ? rawPayoutStatus === 'payout_failed_retry_required'
          ? 'payout_failed_retry_required'
          : 'awaiting_future_payout_system'
        : status === 'rejected'
          ? 'ineligible_rejected'
          : 'not_eligible';

  const validAuditActions = new Set([
    'claimed',
    'proof_submitted',
    'approved',
    'auto_approved_24h',
    'paid',
    'payout_failed',
    'rejected',
  ]);
  const auditHistory: MicroJobClaimAuditEntry[] = Array.isArray(raw.auditHistory)
    ? raw.auditHistory
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          action: (validAuditActions.has(String(item.action))
            ? String(item.action)
            : 'claimed') as MicroJobClaimAuditEntry['action'],
          actorUid: String(item.actorUid || ''),
          actorEmail: String(item.actorEmail || ''),
          at: toIsoSafe(item.at),
          ...(item.note ? { note: String(item.note) } : {}),
        }))
    : [];

  const proofImageUrl = String(raw.proofImageUrl || '').trim();
  const rawProofImages = Array.isArray(raw.proofImages)
    ? raw.proofImages
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim())
        .slice(0, MICRO_JOB_MAX_PROOF_IMAGES)
    : undefined;
  const rawProofAttachments = Array.isArray(raw.proofAttachments)
    ? raw.proofAttachments
        .map((item) => validateImageAssetMetadata(item))
        .filter((res): res is { ok: true; meta: MicroJobImageAssetMetadata } => res.ok && Boolean(res.meta))
        .map((res) => res.meta)
        .slice(0, MICRO_JOB_MAX_PROOF_IMAGES)
    : undefined;
  const jobImageUrl = String(raw.jobImageUrl || '').trim();

  const rawRole = String(raw.reviewedByRole || '').trim();
  const reviewedByRole: MicroJobClaimReviewRole | undefined =
    rawRole === 'owner' || rawRole === 'super_admin' || rawRole === 'auto_24h'
      ? rawRole
      : undefined;

  const submittedAt = toIsoSafe(raw.submittedAt);
  const autoApproveAt = toIsoSafe(raw.autoApproveAt) || (submittedAt ? computeAutoApproveAtIso(submittedAt) : '');
  const autoApprovedAt = toIsoSafe(raw.autoApprovedAt);
  const walletTxnId = String(raw.walletTxnId || '').trim();
  const payoutAmountPoisha =
    raw.payoutAmountPoisha !== undefined && Number.isFinite(Number(raw.payoutAmountPoisha))
      ? Math.max(0, Math.trunc(Number(raw.payoutAmountPoisha)))
      : undefined;
  const payoutAttemptedAt = toIsoSafe(raw.payoutAttemptedAt);
  const payoutError = String(raw.payoutError || '').trim();
  const paidAt = toIsoSafe(raw.paidAt);

  return {
    claimId,
    jobId: String(raw.jobId || '').trim(),
    numericJobId: Math.max(10000, Math.trunc(Number(raw.numericJobId || 11000))),
    jobTitle: String(raw.jobTitle || '').trim(),
    jobLink: String(raw.jobLink || '').trim(),
    ...(jobImageUrl ? { jobImageUrl } : {}),
    resellerUid: String(raw.resellerUid || '').trim(),
    workerUid: String(raw.workerUid || '').trim(),
    workerName: String(raw.workerName || '').trim(),
    workerEmail: String(raw.workerEmail || '').trim(),
    rewardPerTaskPoisha,
    rewardPerTaskBdt: poishaToBdtNumber(rewardPerTaskPoisha),
    status,
    payoutEligible,
    payoutStatus,
    proofText: String(raw.proofText || '').trim(),
    proofUrl: String(raw.proofUrl || '').trim(),
    proofImageUrl: proofImageUrl || (rawProofImages?.[0] ?? '') || (rawProofAttachments?.[0]?.url ?? ''),
    ...(rawProofImages && rawProofImages.length > 0 ? { proofImages: rawProofImages } : {}),
    ...(rawProofAttachments && rawProofAttachments.length > 0 ? { proofAttachments: rawProofAttachments } : {}),
    rejectionReason: String(raw.rejectionReason || '').trim(),
    reviewNote: String(raw.reviewNote || '').trim(),
    reviewedByUid: String(raw.reviewedByUid || '').trim(),
    reviewedByEmail: String(raw.reviewedByEmail || '').trim(),
    ...(reviewedByRole ? { reviewedByRole } : {}),
    reviewedAt: toIsoSafe(raw.reviewedAt),
    claimedAt: toIsoSafe(raw.claimedAt),
    submittedAt,
    ...(autoApproveAt ? { autoApproveAt } : {}),
    ...(raw.autoApproved === true ? { autoApproved: true } : {}),
    ...(autoApprovedAt ? { autoApprovedAt } : {}),
    ...(walletTxnId ? { walletTxnId } : {}),
    ...(payoutAmountPoisha !== undefined ? { payoutAmountPoisha } : {}),
    ...(payoutAttemptedAt ? { payoutAttemptedAt } : {}),
    ...(payoutError ? { payoutError } : {}),
    ...(paidAt ? { paidAt } : {}),
    updatedAt: toIsoSafe(raw.updatedAt) || toIsoSafe(raw.claimedAt),
    auditHistory,
  };
}

export function sortMicroJobClaimsNewestFirst(claims: MicroJobClaimRecord[]): MicroJobClaimRecord[] {
  return [...claims].sort((a, b) => {
    const tA = b.submittedAt || b.updatedAt || b.claimedAt || '';
    const tB = a.submittedAt || a.updatedAt || a.claimedAt || '';
    const cmp = tA.localeCompare(tB);
    if (cmp !== 0) return cmp;
    return b.claimId.localeCompare(a.claimId);
  });
}

export function computeMicroJobClaimVerificationSummary(
  claims: MicroJobClaimRecord[]
): MicroJobClaimVerificationSummary {
  let pendingCount = 0;
  let approvedCount = 0;
  let paidCount = 0;
  let payoutFailedCount = 0;
  let autoApprovedCount = 0;
  let rejectedCount = 0;
  for (const c of claims) {
    if (c.status === 'submitted_pending_verification') pendingCount += 1;
    else if (c.status === 'verified_pending_payout') {
      approvedCount += 1;
      if (c.payoutStatus === 'payout_failed_retry_required') payoutFailedCount += 1;
      if (c.autoApproved) autoApprovedCount += 1;
    } else if (c.status === 'paid') {
      approvedCount += 1;
      paidCount += 1;
      if (c.autoApproved) autoApprovedCount += 1;
    } else if (c.status === 'rejected') {
      rejectedCount += 1;
    }
  }
  return {
    pendingCount,
    approvedCount,
    paidCount,
    payoutFailedCount,
    autoApprovedCount,
    rejectedCount,
    totalSubmittedCount: pendingCount + approvedCount + rejectedCount,
  };
}

export function sortMicroJobsNewestFirst(jobs: MicroJobRecord[]): MicroJobRecord[] {
  return [...jobs].sort((a, b) => {
    const tA = b.publishedAt || b.submittedAt || b.createdAt || '';
    const tB = a.publishedAt || a.submittedAt || a.createdAt || '';
    const cmp = tA.localeCompare(tB);
    if (cmp !== 0) return cmp;
    return b.numericJobId - a.numericJobId;
  });
}

export function computeMicroJobAdminSummary(jobs: MicroJobRecord[]): MicroJobAdminSummary {
  let pendingCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  let pausedCount = 0;
  let completedCount = 0;
  for (const j of jobs) {
    if (j.status === 'pending') pendingCount += 1;
    else if (j.status === 'approved') approvedCount += 1;
    else if (j.status === 'rejected') rejectedCount += 1;
    else if (j.status === 'paused') pausedCount += 1;
    else if (j.status === 'completed') completedCount += 1;
  }
  return {
    pendingCount,
    approvedCount,
    rejectedCount,
    pausedCount,
    completedCount,
    totalCount: jobs.length,
  };
}

export function filterPublicActiveMicroJobs(jobs: MicroJobRecord[]): PublicMicroJobItem[] {
  return sortMicroJobsNewestFirst(jobs)
    .map((j) => toPublicMicroJobItem(j))
    .filter((item): item is PublicMicroJobItem => item !== null);
}

function generateNumericJobId(): number {
  const rand = crypto.randomInt(11000, 99999);
  return rand;
}

export function validateImageAssetMetadata(
  rawMeta: unknown,
  expectedPathPrefix?: string
): { ok: boolean; meta?: MicroJobImageAssetMetadata; messageBn?: string } {
  if (!rawMeta || typeof rawMeta !== 'object') {
    return { ok: false, messageBn: 'ছবির Storage মেটাডেটা সঠিক নয়।' };
  }
  const m = rawMeta as Record<string, unknown>;
  const url = String(m.url || '').trim();
  const storagePath = String(m.storagePath || '').trim();
  const contentType = String(m.contentType || '').trim().toLowerCase();
  const sizeBytes = Math.trunc(Number(m.sizeBytes || 0));

  if (!url || url.length > 2048 || !/^https?:\/\//i.test(url)) {
    return { ok: false, messageBn: 'ছবির Storage URL সঠিক https:// ফরম্যাটে হতে হবে।' };
  }
  if (
    !storagePath ||
    storagePath.length < 5 ||
    storagePath.length > 400 ||
    storagePath.includes('..') ||
    (expectedPathPrefix && !storagePath.startsWith(expectedPathPrefix))
  ) {
    return { ok: false, messageBn: 'ছবির Storage path বৈধ নয়।' };
  }
  if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(contentType)) {
    return { ok: false, messageBn: 'শুধুমাত্র JPG, PNG অথবা WebP ছবি অনুমোদিত।' };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > 5 * 1024 * 1024) {
    return { ok: false, messageBn: 'ছবির সাইজ ৫ এমবি-র কম হতে হবে।' };
  }
  return {
    ok: true,
    meta: { url, storagePath, contentType, sizeBytes },
  };
}

export function validateImageUrl(rawImageUrl: string): { ok: boolean; normalized: string; messageBn?: string } {
  const trimmed = String(rawImageUrl || '').trim();
  if (!trimmed) {
    return { ok: false, normalized: '', messageBn: 'অনুগ্রহ করে জবের একটি ছবি সিলেক্ট করুন।' };
  }
  const isDataImg = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed);
  const isHttpImg = /^https?:\/\//i.test(trimmed) || trimmed.startsWith('/');
  if (!isDataImg && !isHttpImg) {
    return { ok: false, normalized: '', messageBn: 'অবৈধ ছবি ফরম্যাট। JPG, PNG বা WebP ছবি ব্যবহার করুন।' };
  }
  if (isHttpImg && trimmed.length > 2048) {
    return { ok: false, normalized: '', messageBn: 'ছবির URL খুব দীর্ঘ। সঠিক URL দিন।' };
  }
  if (isDataImg && trimmed.length > MAX_MICRO_JOB_SINGLE_INLINE_IMAGE_CHARS) {
    return {
      ok: false,
      normalized: '',
      messageBn: 'ছবির ইনলাইন ফাইল সাইজ খুব বড়। অনুগ্রহ করে ছোট/কম্প্রেস করা ছবি নির্বাচন করুন।',
    };
  }
  return { ok: true, normalized: trimmed };
}

function sanitizeJobThumbnailSnapshot(rawImageUrl: string): string {
  const trimmed = String(rawImageUrl || '').trim();
  if (!trimmed) return '';
  const check = validateImageUrl(trimmed);
  if (!check.ok) return '';
  // Keep inline snapshots bounded so a claim document with proof images stays far below 1 MiB
  if (check.normalized.startsWith('data:') && check.normalized.length > 150_000) {
    return '';
  }
  return check.normalized;
}

export function validateProofImages(
  rawImages?: string[],
  rawSingle?: string,
  rawAttachments?: unknown[],
  expectedPathPrefix = 'micro_job_proofs/'
): {
  ok: boolean;
  images: string[];
  primaryImageUrl: string;
  persistedPrimaryImageUrl: string;
  attachments: MicroJobImageAssetMetadata[];
  messageBn?: string;
} {
  const validatedAttachments: MicroJobImageAssetMetadata[] = [];
  if (Array.isArray(rawAttachments) && rawAttachments.length > 0) {
    if (rawAttachments.length > MICRO_JOB_MAX_PROOF_IMAGES) {
      return {
        ok: false,
        images: [],
        primaryImageUrl: '',
        persistedPrimaryImageUrl: '',
        attachments: [],
        messageBn: `সর্বোচ্চ ${MICRO_JOB_MAX_PROOF_IMAGES}টি প্রমাণের স্ক্রিনশট/ছবি যুক্ত করা যাবে।`,
      };
    }
    for (const item of rawAttachments) {
      const res = validateImageAssetMetadata(item, expectedPathPrefix);
      if (!res.ok || !res.meta) {
        return {
          ok: false,
          images: [],
          primaryImageUrl: '',
          persistedPrimaryImageUrl: '',
          attachments: [],
          messageBn: res.messageBn || 'প্রমাণের Storage ছবির মেটাডেটা সঠিক নয়।',
        };
      }
      validatedAttachments.push(res.meta);
    }
  }

  if (Array.isArray(rawImages) && rawImages.length > MICRO_JOB_MAX_PROOF_IMAGES) {
    return {
      ok: false,
      images: [],
      primaryImageUrl: '',
      persistedPrimaryImageUrl: '',
      attachments: [],
      messageBn: `সর্বোচ্চ ${MICRO_JOB_MAX_PROOF_IMAGES}টি প্রমাণের স্ক্রিনশট/ছবি যুক্ত করা যাবে।`,
    };
  }

  const candidates: string[] = [];
  for (const att of validatedAttachments) {
    if (!candidates.includes(att.url)) candidates.push(att.url);
  }
  if (Array.isArray(rawImages)) {
    for (const item of rawImages) {
      const trimmed = String(item || '').trim();
      if (trimmed && !candidates.includes(trimmed)) {
        candidates.push(trimmed);
      }
    }
  }
  const single = String(rawSingle || '').trim();
  if (single && !candidates.includes(single)) {
    candidates.unshift(single);
  }
  if (candidates.length > MICRO_JOB_MAX_PROOF_IMAGES) {
    return {
      ok: false,
      images: [],
      primaryImageUrl: '',
      persistedPrimaryImageUrl: '',
      attachments: [],
      messageBn: `সর্বোচ্চ ${MICRO_JOB_MAX_PROOF_IMAGES}টি প্রমাণের স্ক্রিনশট/ছবি যুক্ত করা যাবে।`,
    };
  }

  let totalInlineChars = 0;
  const normalized: string[] = [];
  for (const img of candidates) {
    const check = validateImageUrl(img);
    if (!check.ok) {
      return {
        ok: false,
        images: [],
        primaryImageUrl: '',
        persistedPrimaryImageUrl: '',
        attachments: [],
        messageBn: check.messageBn || 'প্রমাণের ছবি সঠিক ফরম্যাটে (JPG, PNG বা WebP) নয়।',
      };
    }
    if (check.normalized.startsWith('data:')) {
      totalInlineChars += check.normalized.length;
      if (totalInlineChars > MAX_MICRO_JOB_TOTAL_INLINE_PROOF_CHARS) {
        return {
          ok: false,
          images: [],
          primaryImageUrl: '',
          persistedPrimaryImageUrl: '',
          attachments: [],
          messageBn:
            'সবগুলো ইনলাইন ছবির মোট সাইজ ডকুমেন্ট সীমা (450 KB) অতিক্রম করেছে। অনুগ্রহ করে ছোট/কম্প্রেস করা স্ক্রিনশট অথবা Firebase Storage ব্যবহার করুন।',
        };
      }
    }
    normalized.push(check.normalized);
  }

  const primary = normalized[0] || '';
  const persistedPrimary = primary.startsWith('data:') ? '' : primary;
  return {
    ok: true,
    images: normalized,
    primaryImageUrl: primary,
    persistedPrimaryImageUrl: persistedPrimary,
    attachments: validatedAttachments,
  };
}

function buildDeterministicNotificationId(
  eventType: MicroJobNotificationEventType,
  entityId: string,
  recipientUid: string
): string {
  const raw = `${eventType}:${entityId}:${recipientUid}`;
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 20).toUpperCase();
  return `MJN-${eventType}-${hash}`;
}

async function emitMicroJobNotificationSafe(
  adapter: MicroJobStoreAdapter,
  params: {
    recipientUid: string;
    audience: 'worker' | 'owner';
    eventType: MicroJobNotificationEventType;
    entityId: string;
    jobId: string;
    claimId?: string;
    titleBn: string;
    titleEn: string;
    messageBn: string;
    messageEn: string;
    nowIso?: string;
  },
  idToken?: string
): Promise<void> {
  if (!adapter.upsertNotification || !params.recipientUid) return;
  const nowIso = params.nowIso || new Date().toISOString();
  const notif: MicroJobNotificationRecord = {
    notifId: buildDeterministicNotificationId(params.eventType, params.entityId, params.recipientUid),
    recipientUid: params.recipientUid,
    audience: params.audience,
    eventType: params.eventType,
    titleBn: params.titleBn.slice(0, 160),
    titleEn: params.titleEn.slice(0, 160),
    messageBn: params.messageBn.slice(0, 500),
    messageEn: params.messageEn.slice(0, 500),
    jobId: params.jobId,
    claimId: params.claimId || '',
    read: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await adapter.upsertNotification(notif, idToken).catch(() => {});
}

export function normalizeMicroJobNotificationDoc(
  raw: Record<string, unknown>,
  fallbackId = ''
): MicroJobNotificationRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const notifId = String(raw.notifId || fallbackId || '').trim();
  const recipientUid = String(raw.recipientUid || '').trim();
  if (!notifId || !recipientUid) return null;
  const audience = raw.audience === 'owner' ? 'owner' : 'worker';
  const eventType = String(raw.eventType || 'proof_submitted') as MicroJobNotificationEventType;
  return {
    notifId,
    recipientUid,
    audience,
    eventType,
    titleBn: String(raw.titleBn || ''),
    titleEn: String(raw.titleEn || ''),
    messageBn: String(raw.messageBn || ''),
    messageEn: String(raw.messageEn || ''),
    jobId: String(raw.jobId || ''),
    claimId: String(raw.claimId || ''),
    read: raw.read === true,
    createdAt: toIsoSafe(raw.createdAt),
    updatedAt: toIsoSafe(raw.updatedAt) || toIsoSafe(raw.createdAt),
  };
}

function buildSubmissionFingerprint(params: {
  callerUid: string;
  title: string;
  jobLink: string;
  totalBudgetPoisha: number;
  rewardPerTaskPoisha: number;
  jobLimit: number;
}): string {
  return crypto
    .createHash('sha256')
    .update(
      `${params.callerUid}|${params.title.toLowerCase()}|${params.jobLink}|${params.totalBudgetPoisha}|${params.rewardPerTaskPoisha}|${params.jobLimit}`
    )
    .digest('hex')
    .slice(0, 32);
}

/**
 * 1. Authoritative Reseller Job Post Submission (ALWAYS saves as `pending`, NEVER auto-publishes).
 */
export async function submitAuthoritativeMicroJobPost(params: {
  callerUid: string;
  callerName: string;
  callerEmail: string;
  idToken: string;
  input: Partial<MicroJobSubmitInput>;
  verifiedPayment?: {
    provider: 'zinipay' | 'auto_gateway';
    invoiceId: string;
    paymentRef: string;
    paidAt: string;
  };
  manualPayment?: {
    method: MicroJobManualPaymentMethod;
    receivingNumber: string;
    transactionId: string;
    screenshotUrl: string;
  };
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    alreadySubmitted?: boolean;
    job?: MicroJobRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const callerUid = String(params.callerUid || '').trim();
  if (!callerUid || !SAFE_ID_REGEX.test(callerUid)) {
    return {
      statusCode: 401,
      body: { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'জব পোস্ট করতে অনুগ্রহ করে লগইন করুন।' },
    };
  }

  const title = String(params.input.title || '').trim();
  if (title.length < 3 || title.length > 160) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_TITLE',
        messageBn: 'জব টাইটেল কমপক্ষে ৩ অক্ষর এবং সর্বোচ্চ ১৬০ অক্ষরের মধ্যে হতে হবে।',
      },
    };
  }

  const linkCheck = validateMicroJobLink(String(params.input.jobLink || ''));
  if (!linkCheck.ok) {
    return {
      statusCode: 400,
      body: { ok: false, errorCode: 'INVALID_LINK', messageBn: linkCheck.messageBn || 'সঠিক জব লিঙ্ক দিন।' },
    };
  }

  const imgCheck = validateImageUrl(String(params.input.imageUrl || ''));
  if (!imgCheck.ok) {
    return {
      statusCode: 400,
      body: { ok: false, errorCode: 'INVALID_IMAGE', messageBn: imgCheck.messageBn || 'সঠিক ছবি দিন।' },
    };
  }

  const descriptionHtml = sanitizeMicroJobHtml(String(params.input.descriptionHtml || ''));
  const descriptionText = stripHtmlToPlainText(descriptionHtml);
  if (descriptionText.length < 5) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_DESCRIPTION',
        messageBn: 'অনুগ্রহ করে জবের বিস্তারিত বর্ণনা (কমপক্ষে ৫ অক্ষর) লিখুন।',
      },
    };
  }

  if (params.input.termsAccepted !== true) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'TERMS_NOT_ACCEPTED',
        messageBn: 'জব পোস্ট করার আগে Terms & Conditions-এ সম্মতি দিন।',
      },
    };
  }

  const breakdown = calculateMicroJobBudgetBreakdown({
    totalBudgetBdt: params.input.totalBudgetBdt ?? 0,
    rewardPerTaskBdt: params.input.rewardPerTaskBdt ?? 0,
    jobLimit: params.input.jobLimit ?? 0,
  });
  if (!breakdown.ok) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: breakdown.errorCode || 'INVALID_BUDGET',
        messageBn: breakdown.errorMessageBn || 'বাজেট বা রিওয়ার্ড সঠিক নয়।',
      },
    };
  }

  const proofInstructions = String(params.input.proofInstructions || '').trim().slice(0, 1000);
  const fingerprint = buildSubmissionFingerprint({
    callerUid,
    title,
    jobLink: linkCheck.normalized,
    totalBudgetPoisha: breakdown.totalBudgetPoisha,
    rewardPerTaskPoisha: breakdown.rewardPerTaskPoisha,
    jobLimit: breakdown.jobLimit,
  });

  const rawIdemKey = String(params.input.idempotencyKey || '').trim();
  const safeIdemKey = SAFE_IDEM_REGEX.test(rawIdemKey)
    ? rawIdemKey
    : `auto_${fingerprint}`;
  const idemId = `MJIDEM-${safeIdemKey}`;

  // Check existing idempotency lock first to prevent duplicate submissions
  const existingLockRes = await params.adapter.getIdempotencyLock(idemId, params.idToken);
  if (existingLockRes.ok && existingLockRes.lock) {
    if (existingLockRes.lock.actorUid !== callerUid) {
      return {
        statusCode: 409,
        body: {
          ok: false,
          errorCode: 'IDEMPOTENCY_CONFLICT',
          messageBn: 'ডুপ্লিকেট রিকোয়েস্ট শনাক্ত হয়েছে। অনুগ্রহ করে নতুন করে চেষ্টা করুন।',
        },
      };
    }
    const existingJobRes = await params.adapter.getJobById(existingLockRes.lock.jobId, params.idToken);
    if (existingJobRes.ok && existingJobRes.job) {
      return {
        statusCode: 200,
        body: {
          ok: true,
          alreadySubmitted: true,
          job: existingJobRes.job,
          messageBn: MICRO_JOB_SUBMISSION_SUCCESS_BN,
        },
      };
    }
  }

  const nowIso = new Date().toISOString();
  const numericJobId = generateNumericJobId();
  const jobId = `MJ-${numericJobId}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  let walletReservationStatus: MicroJobWalletReservationStatus = 'manual_admin_verification_required';
  let walletReservationTxnId = '';
  let paymentMode: MicroJobPaymentMode | undefined = undefined;
  let paymentStatus: MicroJobPaymentStatus | undefined = undefined;
  let paymentInvoiceId: string | undefined = undefined;
  let paymentRef: string | undefined = undefined;
  let paidAt: string | undefined = undefined;
  let manualPaymentMethod: MicroJobManualPaymentMethod | undefined = undefined;
  let manualPaymentNumber: string | undefined = undefined;
  let manualTransactionId: string | undefined = undefined;
  let manualPaymentScreenshotUrl: string | undefined = undefined;
  let manualPaymentStatus: MicroJobManualPaymentStatus | undefined = undefined;

  if (params.verifiedPayment) {
    paymentMode = 'auto';
    walletReservationStatus = 'reserved';
    walletReservationTxnId = params.verifiedPayment.invoiceId;
    paymentStatus =
      params.verifiedPayment.provider === 'auto_gateway'
        ? 'paid_via_auto_gateway'
        : 'paid_via_zinipay';
    paymentInvoiceId = params.verifiedPayment.invoiceId;
    paymentRef = params.verifiedPayment.paymentRef;
    paidAt = params.verifiedPayment.paidAt || nowIso;
  } else if (params.manualPayment) {
    const cleanMethod = String(params.manualPayment.method || '').trim().toLowerCase();
    if (!['bkash', 'nagad', 'rocket', 'upay'].includes(cleanMethod)) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'INVALID_MANUAL_PAYMENT_METHOD',
          messageBn: 'ম্যানুয়াল পেমেন্টের জন্য bKash, Nagad, Rocket অথবা Upay নির্বাচন করুন।',
        },
      };
    }
    const cleanReceivingNumber = String(params.manualPayment.receivingNumber || '').trim().slice(0, 40);
    if (cleanReceivingNumber.length < 6) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'INVALID_RECEIVING_NUMBER',
          messageBn: 'পেমেন্ট রিসিভিং নম্বরটি সঠিক নয়। অ্যাডমিন কনফিগারকৃত নম্বর ব্যবহার করুন।',
        },
      };
    }
    const cleanTrxId = String(params.manualPayment.transactionId || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '');
    if (cleanTrxId.length < 4 || cleanTrxId.length > 48 || !/^[A-Z0-9_-]+$/.test(cleanTrxId)) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'INVALID_TRANSACTION_ID',
          messageBn: 'সঠিক Transaction ID (কমপক্ষে ৪ অক্ষর, শুধু ইংরেজি অক্ষর ও সংখ্যা) লিখুন।',
        },
      };
    }
    const screenshotCheck = validateImageUrl(String(params.manualPayment.screenshotUrl || ''));
    if (!screenshotCheck.ok || !screenshotCheck.normalized) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'INVALID_PAYMENT_SCREENSHOT',
          messageBn: 'ম্যানুয়াল পেমেন্টের জন্য বৈধ পেমেন্ট স্ক্রিনশট আপলোড করা আবশ্যক।',
        },
      };
    }

    // Duplicate Transaction ID prevention (checks existing jobs across the store)
    try {
      const existingJobsRes = await params.adapter.listAllJobs(params.idToken);
      if (existingJobsRes.ok) {
        const duplicateTrx = existingJobsRes.jobs.find(
          (j) =>
            j.manualTransactionId &&
            j.manualTransactionId.trim().toUpperCase() === cleanTrxId &&
            j.manualPaymentStatus !== 'rejected'
        );
        if (duplicateTrx) {
          return {
            statusCode: 409,
            body: {
              ok: false,
              errorCode: 'DUPLICATE_TRANSACTION_ID',
              messageBn:
                'এই Transaction ID ইতিমধ্যে অন্য একটি জব পোস্টে ব্যবহার করা হয়েছে। প্রতিটি পেমেন্টের জন্য নতুন Transaction ID দিন।',
            },
          };
        }
      }
    } catch {
      // Non-fatal fallback; deterministic trx lock below still guards when adapter supports it
    }

    paymentMode = 'manual';
    walletReservationStatus = 'manual_admin_verification_required';
    paymentStatus = 'awaiting_admin_verification';
    manualPaymentMethod = cleanMethod as MicroJobManualPaymentMethod;
    manualPaymentNumber = cleanReceivingNumber;
    manualTransactionId = cleanTrxId;
    manualPaymentScreenshotUrl = screenshotCheck.normalized;
    manualPaymentStatus = 'pending_verification';
  } else if (params.adapter.walletAdapter) {
    // Only perform server-side wallet budget reservation if an authoritative atomic wallet adapter is configured
    const reserveRes = await params.adapter.walletAdapter.reserveJobBudgetAtomically({
      resellerUid: callerUid,
      jobId,
      totalBudgetPoisha: breakdown.totalBudgetPoisha,
      companyChargePoisha: breakdown.companyChargePoisha,
      netBudgetPoisha: breakdown.netBudgetPoisha,
    });
    if (!reserveRes.ok) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: reserveRes.errorCode || 'WALLET_RESERVATION_FAILED',
          messageBn:
            reserveRes.messageBn ||
            'আপনার ওয়ালেটে পর্যাপ্ত ব্যালেন্স না থাকায় জব বাজেট সংরক্ষণ করা যায়নি।',
        },
      };
    }
    walletReservationStatus = 'reserved';
    walletReservationTxnId = reserveRes.txnId || '';
    paymentStatus = 'reserved_from_wallet';
  }

  const auditHistory: MicroJobAuditEntry[] = [
    {
      action: 'submitted',
      actorUid: callerUid,
      actorEmail: String(params.callerEmail || '').trim(),
      at: nowIso,
      note: params.manualPayment
        ? `Manual Payment (${manualPaymentMethod?.toUpperCase()} TrxID: ${manualTransactionId}) submitted for budget ৳${breakdown.totalBudgetBdt.toFixed(2)} (2% fee ৳${breakdown.companyChargeBdt.toFixed(2)}, net ৳${breakdown.netBudgetBdt.toFixed(2)})`
        : `Submitted budget ৳${breakdown.totalBudgetBdt.toFixed(2)} (2% fee ৳${breakdown.companyChargeBdt.toFixed(2)}, net ৳${breakdown.netBudgetBdt.toFixed(2)})`,
    },
  ];
  if (params.verifiedPayment) {
    auditHistory.push({
      action: 'payment_verified',
      actorUid: callerUid,
      actorEmail: String(params.callerEmail || '').trim(),
      at: paidAt || nowIso,
      note: `Auto Payment verified (${params.verifiedPayment.invoiceId})`,
    });
  }

  let validatedCoverImageMeta: MicroJobImageAssetMetadata | undefined;
  if (params.input.coverImageMeta !== undefined) {
    const coverMetaCheck = validateImageAssetMetadata(
      params.input.coverImageMeta,
      `micro_job_covers/${callerUid}/`
    );
    if (!coverMetaCheck.ok || !coverMetaCheck.meta) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'INVALID_COVER_IMAGE_META',
          messageBn: coverMetaCheck.messageBn || 'কভার ছবির Storage মেটাডেটা সঠিক নয়।',
        },
      };
    }
    validatedCoverImageMeta = coverMetaCheck.meta;
  }

  const job: MicroJobRecord = {
    jobId,
    numericJobId,
    resellerUid: callerUid,
    resellerName: String(params.callerName || 'রিসেলার').trim().slice(0, 120),
    resellerEmail: String(params.callerEmail || '').trim().slice(0, 180),
    title,
    jobLink: linkCheck.normalized,
    imageUrl: validatedCoverImageMeta ? validatedCoverImageMeta.url : imgCheck.normalized,
    descriptionHtml,
    descriptionText,
    proofInstructions:
      proofInstructions ||
      'কাজটি সম্পন্ন করে স্ক্রিনশট/ইউজারনেম অথবা কাজের প্রমাণ এখানে জমা দিন।',
    totalBudgetPoisha: breakdown.totalBudgetPoisha,
    companyChargePoisha: breakdown.companyChargePoisha,
    netBudgetPoisha: breakdown.netBudgetPoisha,
    rewardPerTaskPoisha: breakdown.rewardPerTaskPoisha,
    totalPromisedPayoutPoisha: breakdown.totalPromisedPayoutPoisha,
    remainingBudgetPoisha: breakdown.netBudgetPoisha,
    totalBudgetBdt: breakdown.totalBudgetBdt,
    companyChargeBdt: breakdown.companyChargeBdt,
    netBudgetBdt: breakdown.netBudgetBdt,
    rewardPerTaskBdt: breakdown.rewardPerTaskBdt,
    remainingBudgetBdt: breakdown.netBudgetBdt,
    jobLimit: breakdown.jobLimit,
    claimedTasksCount: 0,
    completedTasksCount: 0,
    remainingTasksCount: breakdown.jobLimit,
    status: 'pending',
    isPublished: false,
    termsAccepted: true,
    walletReservationStatus,
    walletReservationTxnId,
    ...(paymentMode ? { paymentMode } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
    ...(paymentInvoiceId ? { paymentInvoiceId } : {}),
    ...(paymentRef ? { paymentRef } : {}),
    ...(paidAt ? { paidAt } : {}),
    ...(manualPaymentMethod ? { manualPaymentMethod } : {}),
    ...(manualPaymentNumber ? { manualPaymentNumber } : {}),
    ...(manualTransactionId ? { manualTransactionId } : {}),
    ...(manualPaymentScreenshotUrl ? { manualPaymentScreenshotUrl } : {}),
    ...(manualPaymentStatus ? { manualPaymentStatus } : {}),
    ...(validatedCoverImageMeta ? { coverImageMeta: validatedCoverImageMeta } : {}),
    rejectionReason: '',
    adminNote: '',
    idempotencyKey: safeIdemKey,
    submittedAt: nowIso,
    approvedAt: '',
    publishedAt: '',
    rejectedAt: '',
    pausedAt: '',
    createdAt: nowIso,
    updatedAt: nowIso,
    auditHistory,
  };

  if (estimateFirestoreDocumentBytes(job as unknown as Record<string, unknown>) > MAX_MICRO_JOB_FIRESTORE_DOC_BYTES) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'DOCUMENT_SIZE_LIMIT_EXCEEDED',
        messageBn: 'জব পোস্টের মোট ডেটা সীমা অতিক্রম করেছে। অনুগ্রহ করে ছোট কভার ছবি বা সংক্ষিপ্ত বিবরণ ব্যবহার করুন।',
      },
    };
  }

  const idempotency: MicroJobIdempotencyRecord = {
    idemId,
    actorUid: callerUid,
    jobId,
    requestFingerprint: fingerprint,
    createdAt: nowIso,
  };

  const writeRes = await params.adapter.createJobAndIdempotency({
    job,
    idempotency,
    idToken: params.idToken,
  });

  if (!writeRes.ok) {
    if (writeRes.errorCode === 'ALREADY_EXISTS') {
      const retryLock = await params.adapter.getIdempotencyLock(idemId, params.idToken);
      if (retryLock.ok && retryLock.lock && retryLock.lock.actorUid === callerUid) {
        const retryJob = await params.adapter.getJobById(retryLock.lock.jobId, params.idToken);
        if (retryJob.ok && retryJob.job) {
          return {
            statusCode: 200,
            body: {
              ok: true,
              alreadySubmitted: true,
              job: retryJob.job,
              messageBn: MICRO_JOB_SUBMISSION_SUCCESS_BN,
            },
          };
        }
      }
    }
    return {
      statusCode: writeRes.status >= 400 ? writeRes.status : 503,
      body: {
        ok: false,
        errorCode: writeRes.errorCode || 'JOB_SUBMIT_FAILED',
        messageBn:
          writeRes.errorMessage ||
          'জব পোস্ট সংরক্ষণ করা যায়নি। Firestore Rules ডিপ্লয় আছে কি না যাচাই করে আবার চেষ্টা করুন।',
      },
    };
  }

  return {
    statusCode: 201,
    body: {
      ok: true,
      alreadySubmitted: false,
      job,
      messageBn: MICRO_JOB_SUBMISSION_SUCCESS_BN,
    },
  };
}

/**
 * 2. Admin Approve & Automatic Idempotent Publishing to Micro Job.
 */
export async function approveAuthoritativeMicroJob(params: {
  jobId: string;
  adminUid: string;
  adminEmail: string;
  adminNote?: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    alreadyApproved?: boolean;
    job?: MicroJobRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const jobRes = await params.adapter.getJobById(params.jobId, params.idToken);
  if (!jobRes.ok || !jobRes.job) {
    return {
      statusCode: 404,
      body: { ok: false, errorCode: 'JOB_NOT_FOUND', messageBn: 'নির্বাচিত জবটি পাওয়া যায়নি।' },
    };
  }

  const existing = jobRes.job;
  // Idempotent guard: clicking Approve twice never duplicates or errors out inconsistently
  if (existing.status === 'approved' && existing.isPublished) {
    return {
      statusCode: 200,
      body: {
        ok: true,
        alreadyApproved: true,
        job: existing,
        messageBn: 'জবটি ইতিমধ্যেই অনুমোদিত এবং Micro Job-এ প্রকাশিত রয়েছে।',
      },
    };
  }

  if (existing.status !== 'pending') {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_STATUS_TRANSITION',
        messageBn: `শুধুমাত্র Pending অবস্থায় থাকা জব অনুমোদন করা যাবে (বর্তমান স্ট্যাটাস: ${existing.status})।`,
      },
    };
  }

  // 2-Step Approval Guard: Manual Payment jobs MUST pass Admin payment verification BEFORE Job Post approval
  if (
    existing.paymentMode === 'manual' &&
    existing.manualPaymentStatus !== 'approved' &&
    existing.paymentStatus !== 'manual_payment_verified'
  ) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'MANUAL_PAYMENT_VERIFICATION_REQUIRED',
        messageBn:
          'এই জবটির ম্যানুয়াল পেমেন্ট এখনো যাচাইকৃত নয়। আগে ধাপ ১-এ ম্যানুয়াল পেমেন্ট অনুমোদন করুন, তারপর ধাপ ২-এ জব পোস্ট অনুমোদন ও প্রকাশ করুন।',
      },
    };
  }

  // Re-verify budget, 2% deduction, and task reward compatibility before publishing
  const recheck = calculateMicroJobBudgetBreakdown({
    totalBudgetBdt: existing.totalBudgetBdt,
    rewardPerTaskBdt: existing.rewardPerTaskBdt,
    jobLimit: existing.jobLimit,
  });
  if (
    !recheck.ok ||
    recheck.netBudgetPoisha !== existing.netBudgetPoisha ||
    recheck.companyChargePoisha !== existing.companyChargePoisha
  ) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_BUDGET_INTEGRITY',
        messageBn: 'জবের বাজেট বা ২% সার্ভিস চার্জের হিসাব বৈধ নয়। অনুমোদন বাতিল করা হয়েছে।',
      },
    };
  }

  const nowIso = new Date().toISOString();
  const cleanNote = String(params.adminNote || '').trim().slice(0, 400);
  const updated: MicroJobRecord = {
    ...existing,
    status: 'approved',
    isPublished: true,
    approvedAt: nowIso,
    publishedAt: existing.publishedAt || nowIso,
    rejectionReason: '',
    adminNote: cleanNote || existing.adminNote,
    updatedAt: nowIso,
    auditHistory: [
      ...existing.auditHistory,
      {
        action: 'approved',
        actorUid: params.adminUid,
        actorEmail: params.adminEmail,
        at: nowIso,
        note: cleanNote || 'Approved and published to Micro Job',
      },
    ],
  };

  const writeRes = await params.adapter.updateJob({
    job: updated,
    expectedUpdateTime: jobRes.updateTime,
    idToken: params.idToken,
  });

  if (!writeRes.ok) {
    return {
      statusCode: writeRes.status >= 400 ? writeRes.status : 500,
      body: {
        ok: false,
        errorCode: writeRes.errorCode || 'APPROVE_FAILED',
        messageBn: writeRes.errorMessage || 'জব অনুমোদন সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
      },
    };
  }

  await emitMicroJobNotificationSafe(
    params.adapter,
    {
      recipientUid: updated.resellerUid,
      audience: 'owner',
      eventType: 'owner_job_approved',
      entityId: updated.jobId,
      jobId: updated.jobId,
      titleBn: 'আপনার জব পোস্ট অনুমোদিত হয়েছে',
      titleEn: 'Your job post is approved',
      messageBn: `জব #${updated.numericJobId} (${updated.title}) অনুমোদিত হয়ে Micro Job-এ প্রকাশিত হয়েছে।`,
      messageEn: `Job #${updated.numericJobId} (${updated.title}) is now live in Micro Job.`,
      nowIso,
    },
    params.idToken
  );

  return {
    statusCode: 200,
    body: {
      ok: true,
      alreadyApproved: false,
      job: updated,
      messageBn: `জব #${updated.numericJobId} সফলভাবে অনুমোদিত হয়ে Micro Job-এ প্রকাশিত হয়েছে।`,
    },
  };
}

/**
 * 2B. Admin Step 1: Verify Manual Payment for a Job Post.
 * Strictly separated from Step 2 (Job Post Review & Publishing).
 * - Approving payment sets `manualPaymentStatus: 'approved'`, `paymentStatus: 'manual_payment_verified'`,
 *   `walletReservationStatus: 'reserved'`, and keeps `status: 'pending'` & `isPublished: false`
 *   so Admin can review & publish the job in Step 2.
 * - Rejecting payment requires a reason (>=3 chars) and marks the job rejected (`isPublished: false`).
 */
export async function verifyAuthoritativeManualJobPayment(params: {
  jobId: string;
  decision: 'approve' | 'reject';
  adminUid: string;
  adminEmail: string;
  reason?: string;
  note?: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    alreadyVerified?: boolean;
    job?: MicroJobRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const jobRes = await params.adapter.getJobById(params.jobId, params.idToken);
  if (!jobRes.ok || !jobRes.job) {
    return {
      statusCode: 404,
      body: { ok: false, errorCode: 'JOB_NOT_FOUND', messageBn: 'নির্বাচিত জবটি পাওয়া যায়নি।' },
    };
  }

  const existing = jobRes.job;
  if (existing.paymentMode !== 'manual') {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'NOT_A_MANUAL_PAYMENT_JOB',
        messageBn: 'এই জবটি ম্যানুয়াল পেমেন্টের মাধ্যমে জমা দেওয়া হয়নি।',
      },
    };
  }

  if (params.decision === 'approve') {
    if (
      existing.manualPaymentStatus === 'approved' ||
      existing.paymentStatus === 'manual_payment_verified'
    ) {
      return {
        statusCode: 200,
        body: {
          ok: true,
          alreadyVerified: true,
          job: existing,
          messageBn: 'এই জবটির ম্যানুয়াল পেমেন্ট ইতিমধ্যেই অনুমোদিত রয়েছে।',
        },
      };
    }

    if (existing.status !== 'pending') {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'INVALID_STATUS_FOR_PAYMENT_APPROVAL',
          messageBn: `বর্তমান অবস্থায় (${existing.status}) ম্যানুয়াল পেমেন্ট অনুমোদন করা যাবে না।`,
        },
      };
    }

    const nowIso = new Date().toISOString();
    const note = String(params.reason || params.note || '').trim().slice(0, 400);
    const updated: MicroJobRecord = {
      ...existing,
      paymentStatus: 'manual_payment_verified',
      manualPaymentStatus: 'approved',
      manualPaymentVerifiedAt: nowIso,
      manualPaymentVerifiedByUid: params.adminUid,
      manualPaymentVerifiedByEmail: params.adminEmail,
      manualPaymentRejectionReason: '',
      walletReservationStatus: 'reserved',
      paidAt: existing.paidAt || nowIso,
      status: 'pending',
      isPublished: false,
      updatedAt: nowIso,
      auditHistory: [
        ...(existing.auditHistory || []),
        {
          action: 'manual_payment_approved' as const,
          actorUid: params.adminUid,
          actorEmail: params.adminEmail,
          at: nowIso,
          note:
            note ||
            `Manual payment verified (${existing.manualPaymentMethod || 'mfs'} TrxID ${existing.manualTransactionId || ''})`,
        },
      ].slice(-25),
    };

    const writeRes = await params.adapter.updateJob({
      job: updated,
      expectedUpdateTime: jobRes.updateTime,
      idToken: params.idToken,
    });
    if (!writeRes.ok) {
      return {
        statusCode: writeRes.status >= 400 ? writeRes.status : 500,
        body: {
          ok: false,
          errorCode: writeRes.errorCode || 'MANUAL_PAYMENT_VERIFY_FAILED',
          messageBn: writeRes.errorMessage || 'ম্যানুয়াল পেমেন্ট অনুমোদন সংরক্ষণ করা যায়নি।',
        },
      };
    }

    return {
      statusCode: 200,
      body: {
        ok: true,
        alreadyVerified: false,
        job: updated,
        messageBn: `জব #${updated.numericJobId}-এর ম্যানুয়াল পেমেন্ট সফলভাবে অনুমোদিত হয়েছে (ধাপ ১ সম্পন্ন)। এখন ধাপ ২-এ জব পোস্ট অনুমোদন করে প্রকাশ করতে পারবেন।`,
      },
    };
  }

  // Reject manual payment
  const rejectReason = String(params.reason || params.note || '').trim().slice(0, 500);
  if (rejectReason.length < 3) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'REJECTION_REASON_REQUIRED',
        messageBn: 'ম্যানুয়াল পেমেন্ট প্রত্যাখ্যানের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।',
      },
    };
  }

  if (existing.status === 'approved' && existing.isPublished) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'ALREADY_PUBLISHED',
        messageBn: 'ইতিমধ্যেই প্রকাশিত জবের পেমেন্ট প্রত্যাখ্যান করা যাবে না।',
      },
    };
  }

  const nowIso = new Date().toISOString();
  const updated: MicroJobRecord = {
    ...existing,
    paymentStatus: 'manual_payment_rejected',
    manualPaymentStatus: 'rejected',
    manualPaymentVerifiedAt: nowIso,
    manualPaymentVerifiedByUid: params.adminUid,
    manualPaymentVerifiedByEmail: params.adminEmail,
    manualPaymentRejectionReason: rejectReason,
    status: 'rejected',
    isPublished: false,
    rejectedAt: nowIso,
    rejectionReason: `পেমেন্ট যাচাই ব্যর্থ: ${rejectReason}`,
    updatedAt: nowIso,
    auditHistory: [
      ...(existing.auditHistory || []),
      {
        action: 'manual_payment_rejected' as const,
        actorUid: params.adminUid,
        actorEmail: params.adminEmail,
        at: nowIso,
        note: `Manual payment rejected: ${rejectReason}`,
      },
    ].slice(-25),
  };

  const writeRes = await params.adapter.updateJob({
    job: updated,
    expectedUpdateTime: jobRes.updateTime,
    idToken: params.idToken,
  });
  if (!writeRes.ok) {
    return {
      statusCode: writeRes.status >= 400 ? writeRes.status : 500,
      body: {
        ok: false,
        errorCode: writeRes.errorCode || 'MANUAL_PAYMENT_REJECT_FAILED',
        messageBn: writeRes.errorMessage || 'ম্যানুয়াল পেমেন্ট প্রত্যাখ্যান সংরক্ষণ করা যায়নি।',
      },
    };
  }

  await emitMicroJobNotificationSafe(
    params.adapter,
    {
      recipientUid: updated.resellerUid,
      audience: 'owner',
      eventType: 'owner_job_rejected',
      entityId: updated.jobId,
      jobId: updated.jobId,
      titleBn: 'আপনার ম্যানুয়াল পেমেন্ট প্রত্যাখ্যান হয়েছে',
      titleEn: 'Your manual job payment was rejected',
      messageBn: `জব #${updated.numericJobId}-এর ম্যানুয়াল পেমেন্ট প্রত্যাখ্যান করা হয়েছে। কারণ: ${rejectReason}`,
      messageEn: `Manual payment for Job #${updated.numericJobId} was rejected: ${rejectReason}`,
      nowIso,
    },
    params.idToken
  );

  return {
    statusCode: 200,
    body: {
      ok: true,
      job: updated,
      messageBn: `জব #${updated.numericJobId}-এর ম্যানুয়াল পেমেন্ট প্রত্যাখ্যান করা হয়েছে।`,
    },
  };
}

/**
 * 3. Admin Reject (never appears in Micro Job; saves reason + timestamp; handles wallet refund hook if reserved).
 */
export async function rejectAuthoritativeMicroJob(params: {
  jobId: string;
  adminUid: string;
  adminEmail: string;
  rejectionReason: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    job?: MicroJobRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const reason = String(params.rejectionReason || '').trim().slice(0, 500);
  if (reason.length < 3) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'REJECTION_REASON_REQUIRED',
        messageBn: 'প্রত্যাখ্যানের (Reject) কারণ কমপক্ষে ৩ অক্ষরে লিখুন।',
      },
    };
  }

  const jobRes = await params.adapter.getJobById(params.jobId, params.idToken);
  if (!jobRes.ok || !jobRes.job) {
    return {
      statusCode: 404,
      body: { ok: false, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' },
    };
  }
  const existing = jobRes.job;
  if (existing.status === 'completed') {
    return {
      statusCode: 400,
      body: { ok: false, errorCode: 'ALREADY_COMPLETED', messageBn: 'সম্পন্ন হয়ে যাওয়া জব রিজেক্ট করা যাবে না।' },
    };
  }

  let nextWalletStatus = existing.walletReservationStatus;
  if (existing.walletReservationStatus === 'reserved' && params.adapter.walletAdapter) {
    const refundRes = await params.adapter.walletAdapter.refundJobBudgetAtomically({
      resellerUid: existing.resellerUid,
      jobId: existing.jobId,
      totalBudgetPoisha: existing.totalBudgetPoisha,
      originalTxnId: existing.walletReservationTxnId,
      reason,
    });
    if (!refundRes.ok) {
      return {
        statusCode: 500,
        body: {
          ok: false,
          errorCode: refundRes.errorCode || 'WALLET_REFUND_FAILED',
          messageBn: refundRes.messageBn || 'সংরক্ষিত বাজেট রিফান্ড করা যায়নি।',
        },
      };
    }
    nextWalletStatus = 'refunded';
  }

  const nowIso = new Date().toISOString();
  const updated: MicroJobRecord = {
    ...existing,
    status: 'rejected',
    isPublished: false,
    rejectionReason: reason,
    rejectedAt: nowIso,
    walletReservationStatus: nextWalletStatus,
    updatedAt: nowIso,
    auditHistory: [
      ...existing.auditHistory,
      {
        action: 'rejected',
        actorUid: params.adminUid,
        actorEmail: params.adminEmail,
        at: nowIso,
        note: reason,
      },
    ],
  };

  const writeRes = await params.adapter.updateJob({
    job: updated,
    expectedUpdateTime: jobRes.updateTime,
    idToken: params.idToken,
  });
  if (!writeRes.ok) {
    return {
      statusCode: writeRes.status >= 400 ? writeRes.status : 500,
      body: {
        ok: false,
        errorCode: writeRes.errorCode || 'REJECT_FAILED',
        messageBn: writeRes.errorMessage || 'জব রিজেক্ট সংরক্ষণ করা যায়নি।',
      },
    };
  }

  await emitMicroJobNotificationSafe(
    params.adapter,
    {
      recipientUid: updated.resellerUid,
      audience: 'owner',
      eventType: 'owner_job_rejected',
      entityId: updated.jobId,
      jobId: updated.jobId,
      titleBn: 'আপনার জব পোস্ট রিজেক্ট করা হয়েছে',
      titleEn: 'Your job post was rejected',
      messageBn: `জব #${updated.numericJobId} (${updated.title}) রিজেক্ট করা হয়েছে। কারণ: ${reason}`,
      messageEn: `Job #${updated.numericJobId} (${updated.title}) was rejected. Reason: ${reason}`,
      nowIso,
    },
    params.idToken
  );

  return {
    statusCode: 200,
    body: {
      ok: true,
      job: updated,
      messageBn: `জব #${updated.numericJobId} রিজেক্ট করা হয়েছে এবং রিসেলারকে কারণ জানানো হয়েছে।`,
    },
  };
}

/**
 * 4. Admin Pause / Resume Approved Jobs.
 */
export async function setAuthoritativeMicroJobPausedState(params: {
  jobId: string;
  action: 'pause' | 'resume';
  adminUid: string;
  adminEmail: string;
  note?: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    job?: MicroJobRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const jobRes = await params.adapter.getJobById(params.jobId, params.idToken);
  if (!jobRes.ok || !jobRes.job) {
    return {
      statusCode: 404,
      body: { ok: false, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' },
    };
  }
  const existing = jobRes.job;
  const nowIso = new Date().toISOString();

  if (params.action === 'pause') {
    if (existing.status !== 'approved') {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'CANNOT_PAUSE',
          messageBn: 'শুধুমাত্র সক্রিয় (Approved) জব Pause করা যাবে।',
        },
      };
    }
    const updated: MicroJobRecord = {
      ...existing,
      status: 'paused',
      isPublished: false,
      pausedAt: nowIso,
      updatedAt: nowIso,
      auditHistory: [
        ...existing.auditHistory,
        {
          action: 'paused',
          actorUid: params.adminUid,
          actorEmail: params.adminEmail,
          at: nowIso,
          note: String(params.note || 'Paused by Super Admin').slice(0, 300),
        },
      ],
    };
    const writeRes = await params.adapter.updateJob({
      job: updated,
      expectedUpdateTime: jobRes.updateTime,
      idToken: params.idToken,
    });
    if (!writeRes.ok) {
      return {
        statusCode: writeRes.status >= 400 ? writeRes.status : 500,
        body: { ok: false, errorCode: writeRes.errorCode || 'PAUSE_FAILED', messageBn: 'জব Pause করা যায়নি।' },
      };
    }
    return {
      statusCode: 200,
      body: { ok: true, job: updated, messageBn: `জব #${updated.numericJobId} Pause করা হয়েছে।` },
    };
  }

  // Resume
  if (existing.status !== 'paused') {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'CANNOT_RESUME',
        messageBn: 'শুধুমাত্র Paused অবস্থায় থাকা জব Resume করা যাবে।',
      },
    };
  }
  if (existing.remainingTasksCount <= 0 || existing.remainingBudgetPoisha < existing.rewardPerTaskPoisha) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'NO_REMAINING_CAPACITY',
        messageBn: 'এই জবের অবশিষ্ট লিমিট বা বাজেট শেষ হয়ে গেছে, তাই Resume করা যাবে না।',
      },
    };
  }
  const updated: MicroJobRecord = {
    ...existing,
    status: 'approved',
    isPublished: true,
    publishedAt: existing.publishedAt || nowIso,
    updatedAt: nowIso,
    auditHistory: [
      ...existing.auditHistory,
      {
        action: 'resumed',
        actorUid: params.adminUid,
        actorEmail: params.adminEmail,
        at: nowIso,
        note: String(params.note || 'Resumed by Super Admin').slice(0, 300),
      },
    ],
  };
  const writeRes = await params.adapter.updateJob({
    job: updated,
    expectedUpdateTime: jobRes.updateTime,
    idToken: params.idToken,
  });
  if (!writeRes.ok) {
    return {
      statusCode: writeRes.status >= 400 ? writeRes.status : 500,
      body: { ok: false, errorCode: writeRes.errorCode || 'RESUME_FAILED', messageBn: 'জব Resume করা যায়নি।' },
    };
  }
  return {
    statusCode: 200,
    body: { ok: true, job: updated, messageBn: `জব #${updated.numericJobId} পুনরায় চালু (Resume) করা হয়েছে।` },
  };
}

/**
 * 5. Admin Edit with Audit Trail.
 */
export async function editAuthoritativeMicroJob(params: {
  jobId: string;
  adminUid: string;
  adminEmail: string;
  updates: MicroJobAdminEditInput;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    job?: MicroJobRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const jobRes = await params.adapter.getJobById(params.jobId, params.idToken);
  if (!jobRes.ok || !jobRes.job) {
    return {
      statusCode: 404,
      body: { ok: false, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' },
    };
  }
  const existing = jobRes.job;

  const nextTitle =
    params.updates.title !== undefined ? String(params.updates.title).trim() : existing.title;
  if (nextTitle.length < 3 || nextTitle.length > 160) {
    return {
      statusCode: 400,
      body: { ok: false, errorCode: 'INVALID_TITLE', messageBn: 'জব টাইটেল ৩–১৬০ অক্ষরের মধ্যে হতে হবে।' },
    };
  }

  let nextLink = existing.jobLink;
  if (params.updates.jobLink !== undefined) {
    const check = validateMicroJobLink(params.updates.jobLink);
    if (!check.ok) {
      return {
        statusCode: 400,
        body: { ok: false, errorCode: 'INVALID_LINK', messageBn: check.messageBn || 'সঠিক জব লিঙ্ক দিন।' },
      };
    }
    nextLink = check.normalized;
  }

  let nextImage = existing.imageUrl;
  if (params.updates.imageUrl !== undefined) {
    const check = validateImageUrl(params.updates.imageUrl);
    if (!check.ok) {
      return {
        statusCode: 400,
        body: { ok: false, errorCode: 'INVALID_IMAGE', messageBn: check.messageBn || 'সঠিক ছবি দিন।' },
      };
    }
    nextImage = check.normalized;
  }

  const nextDescHtml =
    params.updates.descriptionHtml !== undefined
      ? sanitizeMicroJobHtml(params.updates.descriptionHtml)
      : existing.descriptionHtml;
  const nextDescText = stripHtmlToPlainText(nextDescHtml);
  if (nextDescText.length < 5) {
    return {
      statusCode: 400,
      body: { ok: false, errorCode: 'INVALID_DESCRIPTION', messageBn: 'জব বর্ণনা কমপক্ষে ৫ অক্ষরের হতে হবে।' },
    };
  }

  const nextProof =
    params.updates.proofInstructions !== undefined
      ? String(params.updates.proofInstructions).trim().slice(0, 1000)
      : existing.proofInstructions;

  // Financial fields may ONLY be edited while pending and with zero claims
  let financialPatch: Partial<MicroJobRecord> = {};
  const financialRequested =
    params.updates.totalBudgetBdt !== undefined ||
    params.updates.rewardPerTaskBdt !== undefined ||
    params.updates.jobLimit !== undefined;
  if (financialRequested) {
    if (existing.status !== 'pending' || existing.claimedTasksCount > 0) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'FINANCIAL_FIELDS_LOCKED',
          messageBn: 'অনুমোদিত বা ক্লেইম শুরু হওয়া জবের বাজেট/রিওয়ার্ড/লিমিট পরিবর্তন করা যাবে না।',
        },
      };
    }
    const breakdown = calculateMicroJobBudgetBreakdown({
      totalBudgetBdt: params.updates.totalBudgetBdt ?? existing.totalBudgetBdt,
      rewardPerTaskBdt: params.updates.rewardPerTaskBdt ?? existing.rewardPerTaskBdt,
      jobLimit: params.updates.jobLimit ?? existing.jobLimit,
    });
    if (!breakdown.ok) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: breakdown.errorCode || 'INVALID_BUDGET',
          messageBn: breakdown.errorMessageBn || 'বাজেট বা রিওয়ার্ড সঠিক নয়।',
        },
      };
    }
    financialPatch = {
      totalBudgetPoisha: breakdown.totalBudgetPoisha,
      companyChargePoisha: breakdown.companyChargePoisha,
      netBudgetPoisha: breakdown.netBudgetPoisha,
      rewardPerTaskPoisha: breakdown.rewardPerTaskPoisha,
      totalPromisedPayoutPoisha: breakdown.totalPromisedPayoutPoisha,
      remainingBudgetPoisha: breakdown.netBudgetPoisha,
      totalBudgetBdt: breakdown.totalBudgetBdt,
      companyChargeBdt: breakdown.companyChargeBdt,
      netBudgetBdt: breakdown.netBudgetBdt,
      rewardPerTaskBdt: breakdown.rewardPerTaskBdt,
      remainingBudgetBdt: breakdown.netBudgetBdt,
      jobLimit: breakdown.jobLimit,
      remainingTasksCount: breakdown.jobLimit,
    };
  }

  const nowIso = new Date().toISOString();
  const note = String(params.updates.adminNote || 'Updated by Super Admin').trim().slice(0, 400);
  const updated: MicroJobRecord = {
    ...existing,
    ...financialPatch,
    title: nextTitle,
    jobLink: nextLink,
    imageUrl: nextImage,
    descriptionHtml: nextDescHtml,
    descriptionText: nextDescText,
    proofInstructions: nextProof,
    adminNote: note || existing.adminNote,
    updatedAt: nowIso,
    auditHistory: [
      ...existing.auditHistory,
      {
        action: 'edited',
        actorUid: params.adminUid,
        actorEmail: params.adminEmail,
        at: nowIso,
        note,
      },
    ],
  };

  const writeRes = await params.adapter.updateJob({
    job: updated,
    expectedUpdateTime: jobRes.updateTime,
    idToken: params.idToken,
  });
  if (!writeRes.ok) {
    return {
      statusCode: writeRes.status >= 400 ? writeRes.status : 500,
      body: { ok: false, errorCode: writeRes.errorCode || 'EDIT_FAILED', messageBn: 'জব আপডেট করা যায়নি।' },
    };
  }

  return {
    statusCode: 200,
    body: { ok: true, job: updated, messageBn: `জব #${updated.numericJobId} সফলভাবে আপডেট করা হয়েছে।` },
  };
}

/**
 * 6. Admin Delete — Strictly blocks deletion if tasks or financial records exist.
 */
export async function deleteAuthoritativeMicroJob(params: {
  jobId: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: { ok: boolean; errorCode?: string; messageBn: string };
}> {
  const jobRes = await params.adapter.getJobById(params.jobId, params.idToken);
  if (!jobRes.ok || !jobRes.job) {
    return {
      statusCode: 404,
      body: { ok: false, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' },
    };
  }
  const existing = jobRes.job;
  if (
    existing.claimedTasksCount > 0 ||
    existing.completedTasksCount > 0 ||
    existing.walletReservationStatus === 'reserved' ||
    existing.walletReservationStatus === 'settled'
  ) {
    return {
      statusCode: 409,
      body: {
        ok: false,
        errorCode: 'DELETE_BLOCKED_HISTORY_EXISTS',
        messageBn:
          'এই জবে ইতিমধ্যেই টাস্ক ক্লেইম বা আর্থিক রেকর্ড থাকায় এটি ডিলিট করা যাবে না। অনুগ্রহ করে Pause বা Reject ব্যবহার করুন।',
      },
    };
  }

  const delRes = await params.adapter.deleteJob({ jobId: params.jobId, idToken: params.idToken });
  if (!delRes.ok) {
    return {
      statusCode: delRes.status >= 400 ? delRes.status : 500,
      body: { ok: false, errorCode: delRes.errorCode || 'DELETE_FAILED', messageBn: 'জবটি ডিলিট করা যায়নি।' },
    };
  }

  return {
    statusCode: 200,
    body: { ok: true, messageBn: `জব #${existing.numericJobId} সফলভাবে মুছে ফেলা হয়েছে।` },
  };
}

/**
 * 7. Worker Task Claim (Atomic, Race-Safe, Blocks Self-Claim, Blocks Duplicate Claim, Enforces Job Limit & Remaining Budget).
 */
export async function claimAuthoritativeMicroJobTask(params: {
  jobId: string;
  workerUid: string;
  workerName: string;
  workerEmail: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    alreadyClaimed?: boolean;
    claim?: MicroJobClaimRecord;
    job?: PublicMicroJobItem | null;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const workerUid = String(params.workerUid || '').trim();
  if (!workerUid || !SAFE_ID_REGEX.test(workerUid)) {
    return {
      statusCode: 401,
      body: { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'কাজে অংশগ্রহণ করতে অনুগ্রহ করে লগইন করুন।' },
    };
  }

  const claimRes = await params.adapter.claimJobAtomically({
    jobId: params.jobId,
    workerUid,
    workerName: String(params.workerName || 'রিসেলার').trim().slice(0, 120),
    workerEmail: String(params.workerEmail || '').trim().slice(0, 180),
    idToken: params.idToken,
  });

  if (!claimRes.ok) {
    return {
      statusCode: claimRes.status >= 400 ? claimRes.status : 400,
      body: {
        ok: false,
        errorCode: claimRes.errorCode || 'CLAIM_FAILED',
        messageBn: claimRes.messageBn || 'এই কাজটি ক্লেইম করা যায়নি।',
      },
    };
  }

  return {
    statusCode: claimRes.alreadyClaimed ? 200 : 201,
    body: {
      ok: true,
      alreadyClaimed: Boolean(claimRes.alreadyClaimed),
      claim: claimRes.claim,
      job: claimRes.job ? toPublicMicroJobItem(claimRes.job) : null,
      messageBn: claimRes.alreadyClaimed
        ? 'আপনি ইতিমধ্যেই এই কাজটি শুরু করেছেন। নিচে কাজের প্রমাণ জমা দিন।'
        : 'কাজটি সফলভাবে শুরু হয়েছে! নির্দেশনা অনুযায়ী কাজ সম্পন্ন করে প্রমাণ জমা দিন।',
    },
  };
}

/**
 * 8. Worker Proof Submission (existing 2-step flow, upgraded with multi-image + Storage metadata + 24h autoApproveAt + notifications)
 *    - IMMUTABLE once submitted: workers CANNOT alter an already-submitted proof.
 *    - SECURITY: Strictly rejects any client-supplied server-controlled fields (submittedAt, autoApproveAt, status, payout*, reviewed*).
 */
export async function submitAuthoritativeMicroJobProof(params: {
  jobId: string;
  workerUid: string;
  proofText: string;
  proofUrl?: string;
  proofImageUrl?: string;
  proofImages?: string[];
  proofAttachments?: unknown[];
  rawBody?: Record<string, unknown>;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    claim?: MicroJobClaimRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const workerUid = String(params.workerUid || '').trim();
  if (!workerUid) {
    return {
      statusCode: 401,
      body: { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'প্রমাণ জমা দিতে লগইন করুন।' },
    };
  }
  const forbiddenFields = detectForbiddenClientProofOverrides(params.rawBody);
  if (forbiddenFields.length > 0) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'FORBIDDEN_CLIENT_TIMESTAMP_OVERRIDE',
        messageBn: `সার্ভার-নিয়ন্ত্রিত ফিল্ড (${forbiddenFields.join(', ')}) ক্লায়েন্ট থেকে পাঠানো অনুমোদিত নয়।`,
      },
    };
  }
  const proofText = String(params.proofText || '').trim().slice(0, 2000);
  if (proofText.length < 3) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_PROOF',
        messageBn: 'অনুগ্রহ করে কাজের প্রমাণ (কমপক্ষে ৩ অক্ষর) বিস্তারিত লিখুন।',
      },
    };
  }
  const proofUrl = String(params.proofUrl || '').trim().slice(0, 1000);
  if (proofUrl) {
    const urlCheck = validateMicroJobLink(proofUrl);
    if (!urlCheck.ok) {
      return {
        statusCode: 400,
        body: { ok: false, errorCode: 'INVALID_PROOF_URL', messageBn: 'প্রমাণের লিঙ্ক সঠিক http:// বা https:// হতে হবে।' },
      };
    }
  }
  const imgCheck = validateProofImages(
    params.proofImages,
    params.proofImageUrl,
    params.proofAttachments,
    `micro_job_proofs/${params.jobId}/${workerUid}/`
  );
  if (!imgCheck.ok) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_PROOF_IMAGE',
        messageBn: imgCheck.messageBn || 'প্রমাণের স্ক্রিনশট/ছবি সঠিক ফরম্যাটে নয়।',
      },
    };
  }
  const proofImageUrl = imgCheck.primaryImageUrl;
  const proofImages = imgCheck.images;
  const proofAttachments = imgCheck.attachments;

  const claimId = `MJC-${params.jobId}-${workerUid}`;
  const existingRes = await params.adapter.getClaimById(claimId, params.idToken);
  if (!existingRes.ok || !existingRes.claim) {
    return {
      statusCode: 404,
      body: {
        ok: false,
        errorCode: 'CLAIM_NOT_FOUND',
        messageBn: 'প্রমাণ জমা দেওয়ার আগে "কাজ শুরু করুন" বাটনে ক্লিক করে কাজটি ক্লেইম করুন।',
      },
    };
  }
  if (existingRes.claim.workerUid !== workerUid) {
    return {
      statusCode: 403,
      body: { ok: false, errorCode: 'FORBIDDEN', messageBn: 'অন্য ইউজারের কাজের প্রমাণ জমা দেওয়া যাবে না।' },
    };
  }

  // SECURITY: Workers must NOT be able to edit an already submitted, approved, paid, or rejected proof
  if (existingRes.claim.status !== 'claimed') {
    return {
      statusCode: 409,
      body: {
        ok: false,
        errorCode: 'PROOF_ALREADY_SUBMITTED',
        claim: existingRes.claim,
        messageBn: 'আপনার কাজের প্রমাণ ইতিমধ্যেই জমা হয়েছে এবং তা আর পরিবর্তন করা যাবে না।',
      },
    };
  }

  const nowIso = new Date().toISOString();
  const autoApproveAt = computeAutoApproveAtIso(nowIso);
  const nextAudit: MicroJobClaimAuditEntry[] = [
    ...existingRes.claim.auditHistory,
    {
      action: 'proof_submitted',
      actorUid: workerUid,
      actorEmail: existingRes.claim.workerEmail,
      at: nowIso,
      note:
        proofImages.length > 0
          ? `Proof text & ${proofImages.length} screenshot(s) submitted`
          : 'Proof text submitted',
    },
  ];

  // SECURITY: `jobLink` is immutable once the task is claimed; workers cannot alter it.
  // `submittedAt` and `autoApproveAt` are strictly server-generated.
  const updatedForResponse: MicroJobClaimRecord = {
    ...existingRes.claim,
    proofText,
    proofUrl,
    proofImageUrl,
    ...(proofImages.length > 0 ? { proofImages } : {}),
    ...(proofAttachments.length > 0 ? { proofAttachments } : {}),
    status: 'submitted_pending_verification',
    payoutEligible: false,
    payoutStatus: 'not_eligible',
    submittedAt: nowIso,
    autoApproveAt,
    updatedAt: nowIso,
    auditHistory: nextAudit,
  };
  const persistedClaim = buildPersistedClaimDoc(updatedForResponse);
  if (
    estimateFirestoreDocumentBytes(persistedClaim as unknown as Record<string, unknown>) >
    MAX_MICRO_JOB_FIRESTORE_DOC_BYTES
  ) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'DOCUMENT_SIZE_LIMIT_EXCEEDED',
        messageBn:
          'প্রমাণের মোট ডেটা Firestore সীমা অতিক্রম করেছে। অনুগ্রহ করে ছোট স্ক্রিনশট অথবা Firebase Storage আপলোড ব্যবহার করুন।',
      },
    };
  }

  const writeRes = await params.adapter.updateClaimProof({
    claim: persistedClaim,
    expectedUpdateTime: existingRes.updateTime,
    idToken: params.idToken,
  });
  if (!writeRes.ok) {
    return {
      statusCode: writeRes.status === 409 || writeRes.status === 412 ? 409 : writeRes.status >= 400 ? writeRes.status : 500,
      body: { ok: false, errorCode: writeRes.errorCode || 'PROOF_SAVE_FAILED', messageBn: 'প্রমাণ সংরক্ষণ করা যায়নি।' },
    };
  }

  await Promise.all([
    emitMicroJobNotificationSafe(
      params.adapter,
      {
        recipientUid: workerUid,
        audience: 'worker',
        eventType: 'proof_submitted',
        entityId: updatedForResponse.claimId,
        jobId: updatedForResponse.jobId,
        claimId: updatedForResponse.claimId,
        titleBn: 'কাজের প্রমাণ জমা হয়েছে',
        titleEn: 'Task proof submitted',
        messageBn: `জব #${updatedForResponse.numericJobId} (${updatedForResponse.jobTitle})-এর প্রমাণ জমা হয়েছে। ২৪ ঘণ্টার মধ্যে রিভিউ না হলে এটি স্বয়ংক্রিয়ভাবে অনুমোদিত হবে।`,
        messageEn: `Proof submitted for job #${updatedForResponse.numericJobId} (${updatedForResponse.jobTitle}). It auto-approves after 24 hours if not reviewed.`,
        nowIso,
      },
      params.idToken
    ),
    emitMicroJobNotificationSafe(
      params.adapter,
      {
        recipientUid: updatedForResponse.resellerUid,
        audience: 'owner',
        eventType: 'owner_new_proof_submitted',
        entityId: updatedForResponse.claimId,
        jobId: updatedForResponse.jobId,
        claimId: updatedForResponse.claimId,
        titleBn: 'নতুন কাজের প্রমাণ জমা হয়েছে',
        titleEn: 'New task proof submitted',
        messageBn: `জব #${updatedForResponse.numericJobId} (${updatedForResponse.jobTitle})-এ একজন কর্মী প্রমাণ জমা দিয়েছেন। ২৪ ঘণ্টার মধ্যে অনুমোদন বা বাতিল করুন।`,
        messageEn: `A worker submitted proof for job #${updatedForResponse.numericJobId} (${updatedForResponse.jobTitle}). Review within 24 hours.`,
        nowIso,
      },
      params.idToken
    ),
  ]);

  return {
    statusCode: 200,
    body: {
      ok: true,
      claim: updatedForResponse,
      messageBn:
        'আপনার কাজের প্রমাণ সফলভাবে জমা হয়েছে। রিভিউ সম্পন্ন হলে বা ২৪ ঘণ্টা পর এটি অনুমোদিত হবে।',
    },
  };
}

/**
 * 8B. Atomic One-Step Claim + Proof Submission (Matches Screenshot 2 Proof Popup directly from Task Details).
 *     - If worker has not claimed yet: atomically claims slot & budget AND submits proof in one transaction.
 *     - If worker already claimed (`status === 'claimed'`): transitions claim to `submitted_pending_verification`.
 *     - Blocks self-claim, inactive job, job limit reached, insufficient budget, duplicate proof, invalid images,
 *       and ANY client attempt to supply server-controlled timestamps/status/payout fields.
 */
export async function claimAndSubmitAuthoritativeMicroJobProof(params: {
  jobId: string;
  workerUid: string;
  workerName: string;
  workerEmail: string;
  proofText: string;
  proofUrl?: string;
  proofImageUrl?: string;
  proofImages?: string[];
  proofAttachments?: unknown[];
  rawBody?: Record<string, unknown>;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    claim?: MicroJobClaimRecord;
    job?: PublicMicroJobItem | null;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const workerUid = String(params.workerUid || '').trim();
  if (!workerUid || !SAFE_ID_REGEX.test(workerUid)) {
    return {
      statusCode: 401,
      body: { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'প্রমাণ জমা দিতে অনুগ্রহ করে লগইন করুন।' },
    };
  }
  const forbiddenFields = detectForbiddenClientProofOverrides(params.rawBody);
  if (forbiddenFields.length > 0) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'FORBIDDEN_CLIENT_TIMESTAMP_OVERRIDE',
        messageBn: `সার্ভার-নিয়ন্ত্রিত ফিল্ড (${forbiddenFields.join(', ')}) ক্লায়েন্ট থেকে পাঠানো অনুমোদিত নয়।`,
      },
    };
  }
  const proofText = String(params.proofText || '').trim().slice(0, 2000);
  if (proofText.length < 3) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_PROOF',
        messageBn: 'অনুগ্রহ করে আপনার কাজ সম্পন্ন হওয়ার বিবরণ (কমপক্ষে ৩ অক্ষর) লিখুন।',
      },
    };
  }
  const proofUrl = String(params.proofUrl || '').trim().slice(0, 1000);
  if (proofUrl) {
    const urlCheck = validateMicroJobLink(proofUrl);
    if (!urlCheck.ok) {
      return {
        statusCode: 400,
        body: { ok: false, errorCode: 'INVALID_PROOF_URL', messageBn: 'প্রমাণের লিঙ্ক সঠিক http:// বা https:// হতে হবে।' },
      };
    }
  }
  const imgCheck = validateProofImages(
    params.proofImages,
    params.proofImageUrl,
    params.proofAttachments,
    `micro_job_proofs/${params.jobId}/${workerUid}/`
  );
  if (!imgCheck.ok) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_PROOF_IMAGE',
        messageBn: imgCheck.messageBn || 'প্রমাণের স্ক্রিনশট/ছবি সঠিক ফরম্যাটে নয়।',
      },
    };
  }

  // Pre-flight document size check before starting Firestore transaction
  const approxBytes = estimateFirestoreDocumentBytes({
    proofText,
    proofUrl,
    proofImageUrl: imgCheck.persistedPrimaryImageUrl,
    proofImages: imgCheck.images,
    proofAttachments: imgCheck.attachments,
  });
  if (approxBytes > MAX_MICRO_JOB_FIRESTORE_DOC_BYTES - 40_000) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'DOCUMENT_SIZE_LIMIT_EXCEEDED',
        messageBn:
          'প্রমাণের মোট ডেটা Firestore সীমা অতিক্রম করেছে। অনুগ্রহ করে ছোট স্ক্রিনশট অথবা Firebase Storage আপলোড ব্যবহার করুন।',
      },
    };
  }

  let finalClaim: MicroJobClaimRecord | undefined;
  let finalJob: MicroJobRecord | undefined;
  let jobCompletedNow = false;

  if (params.adapter.claimAndSubmitProofAtomically) {
    const res = await params.adapter.claimAndSubmitProofAtomically({
      jobId: params.jobId,
      workerUid,
      workerName: String(params.workerName || 'রিসেলার').trim().slice(0, 120),
      workerEmail: String(params.workerEmail || '').trim().slice(0, 180),
      proofText,
      proofUrl,
      proofImageUrl: imgCheck.persistedPrimaryImageUrl,
      proofImages: imgCheck.images,
      proofAttachments: imgCheck.attachments,
      idToken: params.idToken,
    });
    if (!res.ok || !res.claim) {
      return {
        statusCode: res.status >= 400 ? res.status : 400,
        body: {
          ok: false,
          errorCode: res.errorCode || 'PROOF_SUBMIT_FAILED',
          claim: res.claim,
          messageBn: res.messageBn || 'কাজের প্রমাণ জমা দেওয়া যায়নি।',
        },
      };
    }
    finalClaim = {
      ...res.claim,
      proofImageUrl: res.claim.proofImageUrl || imgCheck.primaryImageUrl,
    };
    finalJob = res.job;
    jobCompletedNow = Boolean(res.jobCompletedNow);
  } else {
    // Fallback for adapters without single-tx helper: claim first, then submit proof
    const claimRes = await claimAuthoritativeMicroJobTask({
      jobId: params.jobId,
      workerUid,
      workerName: params.workerName,
      workerEmail: params.workerEmail,
      idToken: params.idToken,
      adapter: params.adapter,
    });
    if (!claimRes.body.ok) {
      return {
        statusCode: claimRes.statusCode,
        body: {
          ok: false,
          errorCode: claimRes.body.errorCode,
          messageBn: claimRes.body.messageBn,
        },
      };
    }
    const proofRes = await submitAuthoritativeMicroJobProof({
      jobId: params.jobId,
      workerUid,
      proofText,
      proofUrl,
      proofImageUrl: imgCheck.primaryImageUrl,
      proofImages: imgCheck.images,
      proofAttachments: imgCheck.attachments,
      idToken: params.idToken,
      adapter: params.adapter,
    });
    return {
      statusCode: proofRes.statusCode,
      body: {
        ok: proofRes.body.ok,
        claim: proofRes.body.claim,
        job: claimRes.body.job,
        errorCode: proofRes.body.errorCode,
        messageBn: proofRes.body.messageBn,
      },
    };
  }

  const nowIso = finalClaim.submittedAt || new Date().toISOString();
  const notifTasks: Array<Promise<void>> = [
    emitMicroJobNotificationSafe(
      params.adapter,
      {
        recipientUid: workerUid,
        audience: 'worker',
        eventType: 'proof_submitted',
        entityId: finalClaim.claimId,
        jobId: finalClaim.jobId,
        claimId: finalClaim.claimId,
        titleBn: 'কাজের প্রমাণ জমা হয়েছে',
        titleEn: 'Task proof submitted',
        messageBn: `জব #${finalClaim.numericJobId} (${finalClaim.jobTitle})-এর প্রমাণ জমা হয়েছে। ২৪ ঘণ্টার মধ্যে রিভিউ না হলে এটি স্বয়ংক্রিয়ভাবে অনুমোদিত হবে।`,
        messageEn: `Proof submitted for job #${finalClaim.numericJobId} (${finalClaim.jobTitle}). It auto-approves after 24 hours if not reviewed.`,
        nowIso,
      },
      params.idToken
    ),
    emitMicroJobNotificationSafe(
      params.adapter,
      {
        recipientUid: finalClaim.resellerUid,
        audience: 'owner',
        eventType: 'owner_new_proof_submitted',
        entityId: finalClaim.claimId,
        jobId: finalClaim.jobId,
        claimId: finalClaim.claimId,
        titleBn: 'নতুন কাজের প্রমাণ জমা হয়েছে',
        titleEn: 'New task proof submitted',
        messageBn: `জব #${finalClaim.numericJobId} (${finalClaim.jobTitle})-এ একজন কর্মী প্রমাণ জমা দিয়েছেন। ২৪ ঘণ্টার মধ্যে রিভিউ করুন।`,
        messageEn: `A worker submitted proof for job #${finalClaim.numericJobId} (${finalClaim.jobTitle}). Please review within 24 hours.`,
        nowIso,
      },
      params.idToken
    ),
  ];

  if (jobCompletedNow && finalJob) {
    notifTasks.push(
      emitMicroJobNotificationSafe(
        params.adapter,
        {
          recipientUid: finalJob.resellerUid,
          audience: 'owner',
          eventType: 'owner_job_completed',
          entityId: finalJob.jobId,
          jobId: finalJob.jobId,
          titleBn: 'আপনার জবের সব টাস্ক পূর্ণ হয়েছে',
          titleEn: 'Your job reached its task limit',
          messageBn: `জব #${finalJob.numericJobId} (${finalJob.title})-এর নির্ধারিত ${finalJob.jobLimit}টি কাজ পূর্ণ হয়েছে। জমা দেওয়া প্রমাণগুলো রিভিউ করুন।`,
          messageEn: `Job #${finalJob.numericJobId} (${finalJob.title}) has reached all ${finalJob.jobLimit} tasks. Review submitted proofs in History.`,
          nowIso,
        },
        params.idToken
      )
    );
  }
  await Promise.all(notifTasks);

  return {
    statusCode: 201,
    body: {
      ok: true,
      claim: finalClaim,
      job: finalJob ? toPublicMicroJobItem(finalJob) : null,
      messageBn:
        'আপনার কাজের প্রমাণ সফলভাবে জমা হয়েছে! জব মালিক বা অ্যাডমিন যাচাই করলে অথবা ২৪ ঘণ্টা পর এটি অনুমোদিত হবে।',
    },
  };
}

/**
 * 8C. Job Owner Proof Review (PART 2 Tab A — Owner Approve or Reject for their OWN posted jobs).
 *     - Strictly enforces `claim.resellerUid === ownerUid` and `claim.workerUid !== ownerUid`.
 *     - Concurrency-safe against simultaneous 24h auto-approval or admin review.
 */
export async function reviewAuthoritativeMicroJobClaimByOwner(params: {
  claimId: string;
  decision: 'approve' | 'reject';
  rejectionReason?: string;
  reviewNote?: string;
  ownerUid: string;
  ownerEmail: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    alreadyApproved?: boolean;
    alreadyRejected?: boolean;
    submission?: OwnerMicroJobSubmissionView;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const claimId = String(params.claimId || '').trim();
  const ownerUid = String(params.ownerUid || '').trim();
  if (!ownerUid) {
    return {
      statusCode: 401,
      body: { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'রিভিউ করতে অনুগ্রহ করে লগইন করুন।' },
    };
  }
  if (!claimId) {
    return {
      statusCode: 400,
      body: { ok: false, errorCode: 'INVALID_CLAIM_ID', messageBn: 'সঠিক টাস্ক ক্লেইম আইডি প্রদান করুন।' },
    };
  }
  const rejectionReason = String(params.rejectionReason || '').trim().slice(0, 500);
  if (params.decision === 'reject' && rejectionReason.length < 3) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'REJECTION_REASON_REQUIRED',
        messageBn: 'প্রমাণ বাতিল (Reject) করার জন্য কমপক্ষে ৩ অক্ষরের সুস্পষ্ট কারণ লিখুন।',
      },
    };
  }
  if (!params.adapter.reviewClaimByOwner) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
        messageBn:
          'সার্ভারে Firestore Admin IAM অ্যাক্সেস সক্রিয় না থাকায় জব মালিক রিভিউ এন্ডপয়েন্ট বর্তমানে সংরক্ষিত (Fail-Closed) আছে।',
      },
    };
  }

  const res = await params.adapter.reviewClaimByOwner({
    claimId,
    decision: params.decision,
    rejectionReason,
    reviewNote: String(params.reviewNote || '').trim().slice(0, 500),
    ownerUid,
    ownerEmail: params.ownerEmail,
    idToken: params.idToken,
  });

  if (!res.ok || !res.claim) {
    return {
      statusCode: res.status >= 400 ? res.status : 400,
      body: {
        ok: false,
        errorCode: res.errorCode || 'OWNER_REVIEW_FAILED',
        messageBn: res.messageBn || 'টাস্ক রিভিউ সম্পন্ন করা যায়নি।',
      },
    };
  }

  const claim = res.claim;
  const nowIso = claim.updatedAt || new Date().toISOString();

  if (params.decision === 'approve' && !res.alreadyApproved) {
    const isPaid = claim.status === 'paid';
    await Promise.all([
      emitMicroJobNotificationSafe(
        params.adapter,
        {
          recipientUid: claim.workerUid,
          audience: 'worker',
          eventType: 'proof_approved',
          entityId: claim.claimId,
          jobId: claim.jobId,
          claimId: claim.claimId,
          titleBn: 'আপনার কাজের প্রমাণ অনুমোদিত হয়েছে',
          titleEn: 'Your task proof was approved',
          messageBn: isPaid
            ? `জব #${claim.numericJobId} (${claim.jobTitle}) অনুমোদিত হয়েছে এবং ৳${claim.rewardPerTaskBdt.toFixed(2)} আপনার ওয়ালেটে যুক্ত হয়েছে।`
            : `জব #${claim.numericJobId} (${claim.jobTitle}) অনুমোদিত হয়েছে (৳${claim.rewardPerTaskBdt.toFixed(2)} পেআউট প্রক্রিয়াধীন)।`,
          messageEn: isPaid
            ? `Job #${claim.numericJobId} (${claim.jobTitle}) was approved and ৳${claim.rewardPerTaskBdt.toFixed(2)} has been credited to your wallet.`
            : `Job #${claim.numericJobId} (${claim.jobTitle}) was approved (৳${claim.rewardPerTaskBdt.toFixed(2)} payout pending).`,
          nowIso,
        },
        params.idToken
      ),
      emitMicroJobNotificationSafe(
        params.adapter,
        {
          recipientUid: claim.workerUid,
          audience: 'worker',
          eventType: isPaid ? 'reward_credited' : 'payout_pending_backend',
          entityId: claim.claimId,
          jobId: claim.jobId,
          claimId: claim.claimId,
          titleBn: isPaid ? 'ওয়ালেটে রিওয়ার্ড যুক্ত হয়েছে' : 'রিওয়ার্ড পেআউট প্রক্রিয়াধীন',
          titleEn: isPaid ? 'Reward credited to wallet' : 'Reward payout queued',
          messageBn: isPaid
            ? `৳${claim.rewardPerTaskBdt.toFixed(2)} আপনার ওয়ালেটে ক্রেডিট হয়েছে (Txn: ${claim.walletTxnId || claim.claimId})।`
            : `৳${claim.rewardPerTaskBdt.toFixed(2)} অনুমোদিত হয়েছে এবং নিরাপদ সার্ভার পেআউটের জন্য তালিকাভুক্ত আছে।`,
          messageEn: isPaid
            ? `৳${claim.rewardPerTaskBdt.toFixed(2)} credited to your wallet (Txn: ${claim.walletTxnId || claim.claimId}).`
            : `৳${claim.rewardPerTaskBdt.toFixed(2)} is verified and queued for backend wallet settlement.`,
          nowIso,
        },
        params.idToken
      ),
    ]);
  } else if (params.decision === 'reject' && !res.alreadyRejected) {
    await emitMicroJobNotificationSafe(
      params.adapter,
      {
        recipientUid: claim.workerUid,
        audience: 'worker',
        eventType: 'proof_rejected',
        entityId: claim.claimId,
        jobId: claim.jobId,
        claimId: claim.claimId,
        titleBn: 'আপনার কাজের প্রমাণ বাতিল করা হয়েছে',
        titleEn: 'Your task proof was rejected',
        messageBn: `জব #${claim.numericJobId} (${claim.jobTitle}) বাতিল করা হয়েছে। কারণ: ${rejectionReason}`,
        messageEn: `Job #${claim.numericJobId} (${claim.jobTitle}) was rejected. Reason: ${rejectionReason}`,
        nowIso,
      },
      params.idToken
    );
  }

  const jobSnap = await params.adapter.getJobById(claim.jobId, params.idToken).catch(() => ({ ok: false, job: null }));
  const submission = toOwnerMicroJobSubmissionView(claim, jobSnap.job);

  return {
    statusCode: 200,
    body: {
      ok: true,
      alreadyApproved: Boolean(res.alreadyApproved),
      alreadyRejected: Boolean(res.alreadyRejected),
      submission,
      messageBn:
        params.decision === 'approve'
          ? res.alreadyApproved
            ? 'এই কাজের প্রমাণটি ইতিমধ্যেই অনুমোদিত রয়েছে।'
            : claim.status === 'paid'
              ? `কাজের প্রমাণ অনুমোদিত হয়েছে এবং ৳${claim.rewardPerTaskBdt.toFixed(2)} কর্মীর ওয়ালেটে যুক্ত হয়েছে।`
              : 'কাজের প্রমাণ অনুমোদিত হয়েছে (নিরাপদ ব্যাকএন্ড পেআউট প্রক্রিয়াধীন)।'
          : res.alreadyRejected
            ? 'এই কাজের প্রমাণটি ইতিমধ্যেই বাতিল (Rejected) রয়েছে।'
            : 'কাজের প্রমাণটি কারণসহ বাতিল করা হয়েছে এবং কর্মীকে জানানো হয়েছে।',
    },
  };
}

/**
 * 9. Admin-Only Task Proof Approval (Idempotent, Self-Review Blocked).
 *    - When `workerPayoutAdapter` is NOT configured: transitions `submitted_pending_verification` ->
 *      `verified_pending_payout` (`payoutEligible: true`, zero wallet calls).
 *    - When `workerPayoutAdapter` IS configured: atomically credits worker wallet (`MJPAY-{claimId}`) -> `paid`
 *      (or safely preserves `verified_pending_payout` + `payout_failed_retry_required` on error).
 */
export async function approveAuthoritativeMicroJobClaim(params: {
  claimId: string;
  adminUid: string;
  adminEmail: string;
  reviewNote?: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    alreadyApproved?: boolean;
    claim?: MicroJobClaimRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const claimId = String(params.claimId || '').trim();
  if (!claimId) {
    return {
      statusCode: 400,
      body: { ok: false, errorCode: 'INVALID_CLAIM_ID', messageBn: 'সঠিক টাস্ক ক্লেইম আইডি প্রদান করুন।' },
    };
  }

  const res = await params.adapter.reviewClaimForAdmin({
    claimId,
    decision: 'approve',
    reviewNote: String(params.reviewNote || '').trim().slice(0, 500),
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    idToken: params.idToken,
  });

  if (!res.ok) {
    return {
      statusCode: res.status >= 400 ? res.status : 400,
      body: {
        ok: false,
        errorCode: res.errorCode || 'CLAIM_APPROVE_FAILED',
        messageBn: res.messageBn || 'টাস্ক প্রমাণ অনুমোদন করা যায়নি।',
      },
    };
  }

  if (res.claim && !res.alreadyApproved) {
    const isPaid = res.claim.status === 'paid';
    await emitMicroJobNotificationSafe(
      params.adapter,
      {
        recipientUid: res.claim.workerUid,
        audience: 'worker',
        eventType: 'proof_approved',
        entityId: res.claim.claimId,
        jobId: res.claim.jobId,
        claimId: res.claim.claimId,
        titleBn: 'আপনার কাজের প্রমাণ অনুমোদিত হয়েছে',
        titleEn: 'Your task proof was approved',
        messageBn: isPaid
          ? `অ্যাডমিন জব #${res.claim.numericJobId} অনুমোদন করেছেন এবং ৳${res.claim.rewardPerTaskBdt.toFixed(2)} ওয়ালেটে যুক্ত হয়েছে।`
          : `অ্যাডমিন জব #${res.claim.numericJobId} অনুমোদন করেছেন (৳${res.claim.rewardPerTaskBdt.toFixed(2)} পেআউট প্রক্রিয়াধীন)।`,
        messageEn: isPaid
          ? `Admin approved job #${res.claim.numericJobId} and ৳${res.claim.rewardPerTaskBdt.toFixed(2)} was credited to your wallet.`
          : `Admin approved job #${res.claim.numericJobId} (৳${res.claim.rewardPerTaskBdt.toFixed(2)} payout queued).`,
      },
      params.idToken
    );
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      alreadyApproved: Boolean(res.alreadyApproved),
      claim: res.claim,
      messageBn: res.alreadyApproved
        ? 'এই টাস্ক প্রমাণটি ইতিমধ্যেই অনুমোদিত রয়েছে।'
        : res.claim?.status === 'paid'
          ? `টাস্ক প্রমাণ অনুমোদিত হয়েছে এবং ৳${res.claim.rewardPerTaskBdt.toFixed(2)} কর্মীর ওয়ালেটে যুক্ত হয়েছে।`
          : 'টাস্ক প্রমাণ সফলভাবে অনুমোদিত (Approved) হয়েছে। (কোনো ওয়ালেট পেআউট এখনো যুক্ত হয়নি।)',
    },
  };
}

/**
 * 10. Admin-Only Task Proof Rejection (Mandatory Reason, Idempotent, Zero Wallet Payout).
 */
export async function rejectAuthoritativeMicroJobClaim(params: {
  claimId: string;
  rejectionReason: string;
  adminUid: string;
  adminEmail: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    alreadyRejected?: boolean;
    claim?: MicroJobClaimRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const claimId = String(params.claimId || '').trim();
  if (!claimId) {
    return {
      statusCode: 400,
      body: { ok: false, errorCode: 'INVALID_CLAIM_ID', messageBn: 'সঠিক টাস্ক ক্লেইম আইডি প্রদান করুন।' },
    };
  }
  const rejectionReason = String(params.rejectionReason || '').trim().slice(0, 500);
  if (rejectionReason.length < 3) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'REJECTION_REASON_REQUIRED',
        messageBn: 'প্রমাণ বাতিল (Reject) করার জন্য কমপক্ষে ৩ অক্ষরের সুস্পষ্ট কারণ লিখুন।',
      },
    };
  }

  const res = await params.adapter.reviewClaimForAdmin({
    claimId,
    decision: 'reject',
    rejectionReason,
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    idToken: params.idToken,
  });

  if (!res.ok) {
    return {
      statusCode: res.status >= 400 ? res.status : 400,
      body: {
        ok: false,
        errorCode: res.errorCode || 'CLAIM_REJECT_FAILED',
        messageBn: res.messageBn || 'টাস্ক প্রমাণ বাতিল করা যায়নি।',
      },
    };
  }

  if (res.claim && !res.alreadyRejected) {
    await emitMicroJobNotificationSafe(
      params.adapter,
      {
        recipientUid: res.claim.workerUid,
        audience: 'worker',
        eventType: 'proof_rejected',
        entityId: res.claim.claimId,
        jobId: res.claim.jobId,
        claimId: res.claim.claimId,
        titleBn: 'আপনার কাজের প্রমাণ বাতিল করা হয়েছে',
        titleEn: 'Your task proof was rejected',
        messageBn: `জব #${res.claim.numericJobId} (${res.claim.jobTitle}) বাতিল করা হয়েছে। কারণ: ${rejectionReason}`,
        messageEn: `Job #${res.claim.numericJobId} (${res.claim.jobTitle}) was rejected. Reason: ${rejectionReason}`,
      },
      params.idToken
    );
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      alreadyRejected: Boolean(res.alreadyRejected),
      claim: res.claim,
      messageBn: res.alreadyRejected
        ? 'এই টাস্ক প্রমাণটি ইতিমধ্যেই বাতিল (Rejected) অবস্থায় রয়েছে।'
        : 'টাস্ক প্রমাণটি কারণসহ বাতিল (Rejected) করা হয়েছে। কর্মী তার ড্যাশবোর্ডে কারণটি দেখতে পারবেন।',
    },
  };
}

/**
 * 11. PART 6 — Server-Side Unconditional 24-Hour Automatic Approval Engine.
 *     - Uses trusted server clock (`nowMs`). Never relies on browser timers.
 *     - Approves overdue `submitted_pending_verification` claims unconditionally once `nowMs >= autoApproveAt`.
 *     - Concurrency-safe against simultaneous manual approve/reject.
 *     - Never touches claims < 24h old or already manually approved/rejected.
 */
export async function runAuthoritativeMicroJobAutoApprovalSweep(params: {
  adapter: MicroJobStoreAdapter;
  nowMs?: number;
  limit?: number;
  cursorClaimId?: string;
}): Promise<{
  statusCode: number;
  body: MicroJobAutoApprovalSweepResult;
}> {
  if (!params.adapter.processDueAutoApprovals) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        checkedCount: 0,
        approvedCount: 0,
        paidCount: 0,
        pendingPayoutCount: 0,
        payoutFailedCount: 0,
        skippedCount: 0,
        failedClaimCount: 0,
        failedClaimIds: [],
        processedClaimIds: [],
        hasMore: false,
        nextCursor: '',
        errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
        messageBn:
          'সার্ভারে Firestore Admin IAM অ্যাক্সেস সক্রিয় না থাকায় ২৪ ঘণ্টার অটো-অ্যাপ্রুভাল ইঞ্জিন চালানো যাচ্ছে না (Fail-Closed)।',
      },
    };
  }
  const nowMs =
    typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const limit = Math.max(1, Math.min(100, Math.trunc(params.limit || 50)));
  const cursorClaimId = String(params.cursorClaimId || '').trim();
  const result = await params.adapter.processDueAutoApprovals({
    nowMs,
    limit,
    ...(cursorClaimId ? { cursorClaimId } : {}),
  });
  return {
    statusCode: result.ok ? 200 : 500,
    body: result,
  };
}

/**
 * 12. Super Admin Exceptional Payout Retry (for `verified_pending_payout` / `payout_failed_retry_required`).
 */
export async function retryAuthoritativeMicroJobClaimPayoutForAdmin(params: {
  claimId: string;
  adminUid: string;
  adminEmail: string;
  idToken: string;
  adapter: MicroJobStoreAdapter;
}): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    alreadyPaid?: boolean;
    claim?: MicroJobClaimRecord;
    errorCode?: string;
    messageBn: string;
  };
}> {
  const claimId = String(params.claimId || '').trim();
  if (!claimId) {
    return {
      statusCode: 400,
      body: { ok: false, errorCode: 'INVALID_CLAIM_ID', messageBn: 'সঠিক টাস্ক ক্লেইম আইডি প্রদান করুন।' },
    };
  }
  if (!params.adapter.retryClaimPayoutForAdmin) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
        messageBn: 'সার্ভারে পেআউট রিট্রাই সাপোর্ট সক্রিয় নেই।',
      },
    };
  }
  const res = await params.adapter.retryClaimPayoutForAdmin({
    claimId,
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    idToken: params.idToken,
  });
  if (!res.ok) {
    return {
      statusCode: res.status >= 400 ? res.status : 400,
      body: {
        ok: false,
        errorCode: res.errorCode || 'PAYOUT_RETRY_FAILED',
        messageBn: res.messageBn || 'পেআউট রিট্রাই সম্পন্ন করা যায়নি।',
      },
    };
  }
  if (res.claim && res.claim.status === 'paid' && !res.alreadyPaid) {
    await emitMicroJobNotificationSafe(
      params.adapter,
      {
        recipientUid: res.claim.workerUid,
        audience: 'worker',
        eventType: 'reward_credited',
        entityId: res.claim.claimId,
        jobId: res.claim.jobId,
        claimId: res.claim.claimId,
        titleBn: 'ওয়ালেটে রিওয়ার্ড যুক্ত হয়েছে',
        titleEn: 'Reward credited to wallet',
        messageBn: `জব #${res.claim.numericJobId}-এর রিওয়ার্ড ৳${res.claim.rewardPerTaskBdt.toFixed(2)} আপনার ওয়ালেটে ক্রেডিট হয়েছে (Txn: ${res.claim.walletTxnId || res.claim.claimId})।`,
        messageEn: `৳${res.claim.rewardPerTaskBdt.toFixed(2)} for job #${res.claim.numericJobId} has been credited to your wallet (Txn: ${res.claim.walletTxnId || res.claim.claimId}).`,
      },
      params.idToken
    );
  }
  return {
    statusCode: 200,
    body: {
      ok: true,
      alreadyPaid: Boolean(res.alreadyPaid),
      claim: res.claim,
      messageBn: res.alreadyPaid
        ? 'এই টাস্কের রিওয়ার্ড ইতিমধ্যেই কর্মীর ওয়ালেটে পরিশোধ করা হয়েছে।'
        : `রিওয়ার্ড ৳${res.claim?.rewardPerTaskBdt.toFixed(2) || '0.00'} সফলভাবে কর্মীর ওয়ালেটে ক্রেডিট হয়েছে।`,
    },
  };
}

/**
 * Trusted Server-Side Worker Wallet Payout Adapter (Firestore Admin SDK).
 * IMPORTANT: Only attach this in live runtime when explicitly authorized (`MICRO_JOB_AUTO_PAYOUTS_ENABLED === 'true'`).
 *
 * Authoritative Wallet & Funding Guarantees:
 * - Reuses `buildInitialWalletFields`, `bdtToPoishaExact`, and `poishaToBdtExact` from `walletDepositBackend.ts`.
 * - Writes `resellerWallets/{workerUid}` with ALL required schema fields + `FieldValue.serverTimestamp()` so
 *   subsequent reseller withdrawals and order payments pass `isValidResellerWallet` in `firestore.rules`.
 * - Writes `walletTransactions/MJPAY-{claimId}` using ONLY whitelisted `isValidWalletTransaction` fields
 *   (`transactionId`, `resellerUid`, `orderId`, `withdrawalRequestId`, `type: 'micro_job_reward'`, `direction: 'credit'`,
 *   `amount`, `balanceAfterBdt`, `currency: 'BDT'`, `status: 'completed'`, `description`, `processedBy`,
 *   `idempotencyKey`, `createdAt`, `updatedAt`) with `FieldValue.serverTimestamp()`.
 * - Fails CLOSED if the parent job lacks server-verified funding (`paid_via_zinipay` with verified `COMPLETED`
 *   `zinipayInvoices/{paymentInvoiceId}` >= `totalBudgetPoisha`, OR authoritative wallet reservation `reserved`/`settled`)
 *   OR if `paidOutPoisha + amountPoisha > job.netBudgetPoisha`.
 * - Atomically increments `microJobs/{jobId}.paidOutPoisha` in the same Firestore transaction as the wallet credit
 *   so concurrent payouts can never exceed funded net budget.
 */
export function buildAdminFirestoreMicroJobWorkerPayoutAdapter(
  adminDb: Firestore
): MicroJobWorkerPayoutAdapter {
  return {
    async creditWorkerRewardAtomically({
      workerUid,
      jobId,
      claimId,
      numericJobId,
      jobTitle,
      amountPoisha,
      source,
      actorUid,
    }) {
      const safePoisha = Math.trunc(Number(amountPoisha || 0));
      if (
        !workerUid ||
        !SAFE_ID_REGEX.test(workerUid) ||
        !jobId ||
        !SAFE_ID_REGEX.test(jobId) ||
        !claimId ||
        !SAFE_ID_REGEX.test(claimId) ||
        safePoisha <= 0
      ) {
        return {
          ok: false,
          errorCode: 'INVALID_PAYOUT_PARAMS',
          messageBn: 'পেআউটের তথ্য বা পরিমাণ সঠিক নয়।',
        };
      }
      const walletTxnId = `MJPAY-${claimId}`;
      try {
        return await adminDb.runTransaction(async (tx) => {
          const txnRef = adminDb.collection('walletTransactions').doc(walletTxnId);
          const walletRef = adminDb.collection('resellerWallets').doc(workerUid);
          const jobRef = adminDb.collection(MICRO_JOBS_COLLECTION).doc(jobId);
          const claimRef = adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc(claimId);

          const [txnSnap, walletSnap, jobSnap, claimSnap] = await Promise.all([
            tx.get(txnRef),
            tx.get(walletRef),
            tx.get(jobRef),
            tx.get(claimRef),
          ]);

          // 1. Idempotency check FIRST (crash & duplicate-retry safe)
          if (txnSnap.exists) {
            return { ok: true, alreadyPaid: true, walletTxnId };
          }

          // 2. Claim verification guard (never pay rejected claims or mismatched amounts/workers)
          if (claimSnap.exists) {
            const claimDoc = normalizeMicroJobClaimDoc(
              (claimSnap.data() || {}) as Record<string, unknown>,
              claimSnap.id
            );
            if (!claimDoc) {
              return {
                ok: false,
                errorCode: 'CLAIM_NOT_FOUND',
                messageBn: 'টাস্ক ক্লেইম রেকর্ডটি বৈধ নয়।',
              };
            }
            if (claimDoc.status === 'rejected') {
              return {
                ok: false,
                errorCode: 'CLAIM_REJECTED_NO_PAYOUT',
                messageBn: 'বাতিল (Rejected) টাস্কে কোনো ওয়ালেট পেআউট দেওয়া যাবে না।',
              };
            }
            if (
              claimDoc.workerUid !== workerUid ||
              claimDoc.jobId !== jobId ||
              claimDoc.rewardPerTaskPoisha !== safePoisha
            ) {
              return {
                ok: false,
                errorCode: 'PAYOUT_CLAIM_MISMATCH',
                messageBn: 'ক্লেইম এবং পেআউট তথ্যে অসামঞ্জস্য পাওয়া গেছে।',
              };
            }
          }

          // 3. Parent Job verified funding & escrow ceiling check (FAIL-CLOSED)
          if (!jobSnap.exists) {
            return {
              ok: false,
              errorCode: 'JOB_NOT_FOUND',
              messageBn: 'মূল জব রেকর্ডটি না পাওয়ায় পেআউট স্থগিত করা হয়েছে।',
            };
          }
          const job = normalizeMicroJobDoc(
            (jobSnap.data() || {}) as Record<string, unknown>,
            jobSnap.id
          );
          if (!job) {
            return {
              ok: false,
              errorCode: 'JOB_NOT_FOUND',
              messageBn: 'মূল জব রেকর্ডটি বৈধ নয়।',
            };
          }

          let hasVerifiedFunding = false;
          if (
            job.paymentStatus === 'paid_via_zinipay' ||
            job.paymentStatus === 'paid_via_auto_gateway'
          ) {
            const invId = String(job.paymentInvoiceId || '').trim();
            if (!invId) {
              return {
                ok: false,
                errorCode: 'INSUFFICIENT_FUNDED_JOB_BUDGET',
                messageBn:
                  'এই জবের অটো পেমেন্ট ইনভয়েস রেফারেন্স পাওয়া যায়নি; যাচাইকৃত ফান্ড ছাড়া পেআউট অনুমোদিত নয়।',
              };
            }
            const invRef = adminDb.collection('zinipayInvoices').doc(invId);
            const invSnap = await tx.get(invRef);
            if (!invSnap.exists) {
              return {
                ok: false,
                errorCode: 'INSUFFICIENT_FUNDED_JOB_BUDGET',
                messageBn:
                  'এই জবের অটো পেমেন্ট ইনভয়েস ডাটাবেসে পাওয়া যায়নি; ফান্ড যাচাই ব্যর্থ হয়েছে।',
              };
            }
            const invData = (invSnap.data() || {}) as Record<string, unknown>;
            const invStatus = String(invData.status || '').toUpperCase();
            const invPurpose = String(invData.purpose || '');
            const invUserId = String(invData.userId || '');
            const invVerifiedPoisha = bdtToPoishaExact(
              Number(invData.verifiedAmountBdt ?? invData.amountBdt ?? 0)
            );
            if (
              invStatus !== 'COMPLETED' ||
              invPurpose !== 'micro_job_post_payment' ||
              invUserId !== job.resellerUid ||
              invVerifiedPoisha < job.totalBudgetPoisha
            ) {
              return {
                ok: false,
                errorCode: 'INSUFFICIENT_FUNDED_JOB_BUDGET',
                messageBn:
                  'জবটির অটো পেমেন্ট সম্পূর্ণ যাচাইকৃত নয় বা বাজেটের সমান নয়; পেআউট বন্ধ রাখা হয়েছে।',
              };
            }
            hasVerifiedFunding = true;
          } else if (
            job.paymentStatus === 'manual_payment_verified' &&
            job.manualPaymentStatus === 'approved' &&
            Boolean(job.manualPaymentVerifiedAt)
          ) {
            hasVerifiedFunding = true;
          } else if (
            (job.walletReservationStatus === 'reserved' ||
              job.walletReservationStatus === 'settled') &&
            (Boolean(job.walletReservationTxnId) || job.paymentStatus === 'reserved_from_wallet')
          ) {
            hasVerifiedFunding = true;
          }

          if (!hasVerifiedFunding) {
            return {
              ok: false,
              errorCode: 'INSUFFICIENT_FUNDED_JOB_BUDGET',
              messageBn:
                'এই জবটি এখনো ভেরিফায়েড ফান্ডেড নয় (অ্যাডমিন ম্যানুয়াল ভেরিফিকেশন পেন্ডিং); কর্মী ওয়ালেটে ক্রেডিট বন্ধ রাখা হয়েছে।',
            };
          }

          const currentPaidOutPoisha = Math.max(0, Math.trunc(Number(job.paidOutPoisha || 0)));
          const nextPaidOutPoisha = currentPaidOutPoisha + safePoisha;
          if (nextPaidOutPoisha > job.netBudgetPoisha) {
            return {
              ok: false,
              errorCode: 'INSUFFICIENT_FUNDED_JOB_BUDGET',
              messageBn:
                'এই জবের ফান্ডেড নেট বাজেট অতিক্রম করায় অতিরিক্ত পেআউট আটকে দেওয়া হয়েছে।',
            };
          }

          // 4. Authoritative `resellerWallets/{workerUid}` read/init & integer poisha arithmetic
          const defaults = buildInitialWalletFields(workerUid);
          const existingWallet = (walletSnap.exists ? walletSnap.data() : {}) as Record<string, any>;
          const mergedBase: Record<string, any> = {
            ...defaults,
            ...existingWallet,
            resellerUid: workerUid,
            ownerUid: workerUid,
            hasWalletDocument: true,
            currency: 'BDT',
          };

          const currentAvailablePoisha = bdtToPoishaExact(Number(mergedBase.availableBalanceBdt || 0));
          const currentEarnedPoisha = bdtToPoishaExact(Number(mergedBase.totalCreditedEarningsBdt || 0));
          const nextAvailablePoisha = currentAvailablePoisha + safePoisha;
          const nextEarnedPoisha = currentEarnedPoisha + safePoisha;

          const amountBdt = poishaToBdtExact(safePoisha);
          const balanceAfterBdt = poishaToBdtExact(nextAvailablePoisha);
          const totalCreditedEarningsBdt = poishaToBdtExact(nextEarnedPoisha);
          const nowTs = FieldValue.serverTimestamp();
          const nowIso = new Date().toISOString();

          const nextWalletDoc: Record<string, any> = {
            ...mergedBase,
            availableBalanceBdt: balanceAfterBdt,
            totalCreditedEarningsBdt,
            currency: 'BDT',
            updatedAt: nowTs,
          };

          const processedBy = String(actorUid || `system:${source}`).trim().slice(0, 128);
          const cleanTitle = String(jobTitle || job.title || 'Micro Job').trim();
          const description = `Micro Job #${numericJobId} reward (${source}) [${claimId}] — ${cleanTitle}`.slice(
            0,
            390
          );

          // 5. Write authoritative wallet + strictly whitelisted ledger transaction + funded job paidOutPoisha
          tx.set(walletRef, nextWalletDoc, { merge: false });
          tx.create(txnRef, {
            transactionId: walletTxnId,
            resellerUid: workerUid,
            orderId: jobId.slice(0, 64),
            withdrawalRequestId: '',
            type: 'micro_job_reward',
            direction: 'credit',
            amount: amountBdt,
            balanceAfterBdt,
            currency: 'BDT',
            status: 'completed',
            description,
            processedBy,
            idempotencyKey: walletTxnId,
            createdAt: nowTs,
            updatedAt: nowTs,
          });
          tx.set(
            jobRef,
            {
              ...job,
              paidOutPoisha: nextPaidOutPoisha,
              updatedAt: nowIso,
            },
            { merge: false }
          );

          return { ok: true, alreadyPaid: false, walletTxnId };
        });
      } catch (err: any) {
        return {
          ok: false,
          errorCode: err?.code || 'WORKER_PAYOUT_TX_FAILED',
          messageBn: err?.message || 'কর্মীর ওয়ালেটে রিওয়ার্ড ক্রেডিট করতে সমস্যা হয়েছে।',
        };
      }
    },
  };
}

/**
 * Strictly RAM-only In-Memory Worker Payout Adapter for automated backend & idempotency tests.
 * Mirrors the exact authoritative `resellerWallets` and `walletTransactions` schemas, verified job funding gate,
 * and supports crash-after-credit / transient failure injection.
 */
export function createInMemoryMicroJobWorkerPayoutAdapter(options?: {
  getJob?: (jobId: string) => MicroJobRecord | undefined;
  updateJobPaidOutPoisha?: (jobId: string, nextPaidOutPoisha: number) => void;
  isInvoiceFunded?: (invoiceId: string, expectedUserId: string, minPoisha: number) => boolean;
}): MicroJobWorkerPayoutAdapter & {
  balancesPoisha: Map<string, number>;
  wallets: Map<string, Record<string, any>>;
  transactions: Map<string, Record<string, any>>;
  simulateNextFailure: boolean;
  simulateCrashAfterNextCredit: boolean;
} {
  const balancesPoisha = new Map<string, number>();
  const wallets = new Map<string, Record<string, any>>();
  const transactions = new Map<string, Record<string, any>>();

  const adapter: MicroJobWorkerPayoutAdapter & {
    balancesPoisha: Map<string, number>;
    wallets: Map<string, Record<string, any>>;
    transactions: Map<string, Record<string, any>>;
    simulateNextFailure: boolean;
    simulateCrashAfterNextCredit: boolean;
  } = {
    balancesPoisha,
    wallets,
    transactions,
    simulateNextFailure: false,
    simulateCrashAfterNextCredit: false,
    async creditWorkerRewardAtomically({
      workerUid,
      jobId,
      claimId,
      numericJobId,
      jobTitle,
      amountPoisha,
      source,
      actorUid,
    }) {
      const safePoisha = Math.trunc(Number(amountPoisha || 0));
      if (!workerUid || !claimId || safePoisha <= 0) {
        return { ok: false, errorCode: 'INVALID_PAYOUT_PARAMS', messageBn: 'অবৈধ পেআউট ডেটা।' };
      }
      if (adapter.simulateNextFailure) {
        adapter.simulateNextFailure = false;
        return {
          ok: false,
          errorCode: 'SIMULATED_PAYOUT_FAILURE',
          messageBn: 'ওয়ালেট পেআউট সাময়িকভাবে ব্যর্থ হয়েছে (রিট্রাই প্রয়োজন)।',
        };
      }
      const walletTxnId = `MJPAY-${claimId}`;
      if (transactions.has(walletTxnId)) {
        return { ok: true, alreadyPaid: true, walletTxnId };
      }

      // Optional parent job funding verification (when wired to an in-memory store)
      if (options?.getJob) {
        const job = options.getJob(jobId);
        if (!job) {
          return { ok: false, errorCode: 'JOB_NOT_FOUND', messageBn: 'মূল জব রেকর্ডটি পাওয়া যায়নি।' };
        }
        let hasVerifiedFunding = false;
        if (
          job.paymentStatus === 'paid_via_zinipay' ||
          job.paymentStatus === 'paid_via_auto_gateway'
        ) {
          const invId = String(job.paymentInvoiceId || '').trim();
          if (
            invId &&
            (options.isInvoiceFunded
              ? options.isInvoiceFunded(invId, job.resellerUid, job.totalBudgetPoisha)
              : true)
          ) {
            hasVerifiedFunding = true;
          }
        } else if (
          job.paymentStatus === 'manual_payment_verified' &&
          job.manualPaymentStatus === 'approved'
        ) {
          hasVerifiedFunding = true;
        } else if (
          (job.walletReservationStatus === 'reserved' ||
            job.walletReservationStatus === 'settled') &&
          (Boolean(job.walletReservationTxnId) || job.paymentStatus === 'reserved_from_wallet')
        ) {
          hasVerifiedFunding = true;
        }
        if (!hasVerifiedFunding) {
          return {
            ok: false,
            errorCode: 'INSUFFICIENT_FUNDED_JOB_BUDGET',
            messageBn: 'এই জবটি ভেরিফায়েড ফান্ডেড নয়; কর্মী ওয়ালেটে ক্রেডিট বন্ধ রাখা হয়েছে।',
          };
        }
        const currentPaidOut = Math.max(0, Math.trunc(Number(job.paidOutPoisha || 0)));
        if (currentPaidOut + safePoisha > job.netBudgetPoisha) {
          return {
            ok: false,
            errorCode: 'INSUFFICIENT_FUNDED_JOB_BUDGET',
            messageBn: 'এই জবের ফান্ডেড নেট বাজেট অতিক্রম করায় পেআউট আটকে দেওয়া হয়েছে।',
          };
        }
        options.updateJobPaidOutPoisha?.(jobId, currentPaidOut + safePoisha);
      }

      const prev = balancesPoisha.get(workerUid) ?? 0;
      const next = prev + safePoisha;
      balancesPoisha.set(workerUid, next);

      const baseWallet = wallets.get(workerUid) || buildInitialWalletFields(workerUid);
      const nextEarnedPoisha =
        bdtToPoishaExact(Number(baseWallet.totalCreditedEarningsBdt || 0)) + safePoisha;
      const nowIso = new Date().toISOString();
      const balanceAfterBdt = poishaToBdtExact(next);
      const amountBdt = poishaToBdtExact(safePoisha);

      wallets.set(workerUid, {
        ...buildInitialWalletFields(workerUid),
        ...baseWallet,
        resellerUid: workerUid,
        ownerUid: workerUid,
        hasWalletDocument: true,
        availableBalanceBdt: balanceAfterBdt,
        totalCreditedEarningsBdt: poishaToBdtExact(nextEarnedPoisha),
        currency: 'BDT',
        updatedAt: nowIso,
      });

      transactions.set(walletTxnId, {
        transactionId: walletTxnId,
        resellerUid: workerUid,
        orderId: jobId.slice(0, 64),
        withdrawalRequestId: '',
        type: 'micro_job_reward',
        direction: 'credit',
        amount: amountBdt,
        balanceAfterBdt,
        currency: 'BDT',
        status: 'completed',
        description: `Micro Job #${numericJobId} reward (${source}) [${claimId}] — ${jobTitle}`.slice(0, 390),
        processedBy: String(actorUid || `system:${source}`).slice(0, 128),
        idempotencyKey: walletTxnId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      if (adapter.simulateCrashAfterNextCredit) {
        adapter.simulateCrashAfterNextCredit = false;
        return {
          ok: false,
          errorCode: 'SIMULATED_POST_CREDIT_CRASH',
          messageBn: 'ওয়ালেট ক্রেডিটের পর রিকনসিলিয়েশন ধাপে ত্রুটি ঘটেছে (রিট্রাই প্রয়োজন)।',
        };
      }

      return { ok: true, alreadyPaid: false, walletTxnId };
    },
  };
  return adapter;
}

function isClaimDueForAutoApproval(claim: MicroJobClaimRecord, nowMs: number): boolean {
  if (claim.status !== 'submitted_pending_verification') return false;
  const deadlineIso = claim.autoApproveAt || (claim.submittedAt ? computeAutoApproveAtIso(claim.submittedAt) : '');
  if (!deadlineIso) return false;
  const deadlineMs = Date.parse(deadlineIso);
  if (!Number.isFinite(deadlineMs)) return false;
  // Also double-check against submittedAt + 24h so forged/corrupted early autoApproveAt can never fire prematurely
  if (claim.submittedAt) {
    const submittedMs = Date.parse(claim.submittedAt);
    if (Number.isFinite(submittedMs) && nowMs < submittedMs + MICRO_JOB_AUTO_APPROVE_MS) {
      return false;
    }
  }
  return nowMs >= deadlineMs;
}

/**
 * Firebase Admin SDK Adapter (Path A — Atomic native transactions when service account / emulator is active).
 */
export function buildAdminFirestoreMicroJobAdapter(
  adminDb: Firestore,
  walletAdapter?: MicroJobWalletAdapter,
  workerPayoutAdapter?: MicroJobWorkerPayoutAdapter
): MicroJobStoreAdapter {
  const settleApprovedClaimPayout = async (
    approvedClaim: MicroJobClaimRecord,
    source: MicroJobWorkerPayoutSource,
    actorUid: string,
    actorEmail: string
  ): Promise<MicroJobClaimRecord> => {
    if (!workerPayoutAdapter) return approvedClaim;
    const attemptIso = new Date().toISOString();
    const payoutRes = await workerPayoutAdapter.creditWorkerRewardAtomically({
      workerUid: approvedClaim.workerUid,
      jobId: approvedClaim.jobId,
      claimId: approvedClaim.claimId,
      numericJobId: approvedClaim.numericJobId,
      jobTitle: approvedClaim.jobTitle,
      amountPoisha: approvedClaim.rewardPerTaskPoisha,
      source,
      actorUid,
    });
    const claimRef = adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc(approvedClaim.claimId);
    return await adminDb.runTransaction(async (tx) => {
      const freshSnap = await tx.get(claimRef);
      const baseClaim =
        (freshSnap.exists
          ? normalizeMicroJobClaimDoc((freshSnap.data() || {}) as Record<string, unknown>, freshSnap.id)
          : null) || approvedClaim;

      if (baseClaim.status === 'paid') {
        return baseClaim;
      }
      if (payoutRes.ok && payoutRes.walletTxnId) {
        const paidClaim: MicroJobClaimRecord = {
          ...baseClaim,
          status: 'paid',
          payoutEligible: true,
          payoutStatus: 'paid',
          walletTxnId: payoutRes.walletTxnId,
          payoutAmountPoisha: baseClaim.rewardPerTaskPoisha,
          payoutAttemptedAt: attemptIso,
          payoutError: '',
          paidAt: baseClaim.paidAt || attemptIso,
          updatedAt: attemptIso,
          auditHistory: [
            ...baseClaim.auditHistory,
            {
              action: 'paid',
              actorUid,
              actorEmail,
              at: attemptIso,
              note: payoutRes.alreadyPaid
                ? `Reconciled existing wallet payout via ${source} (${payoutRes.walletTxnId})`
                : `Wallet credited via ${source} (${payoutRes.walletTxnId})`,
            },
          ],
        };
        tx.set(claimRef, buildPersistedClaimDoc(paidClaim), { merge: false });
        return paidClaim;
      }

      const errMsg = String(payoutRes.messageBn || payoutRes.errorCode || 'Payout failed').slice(0, 300);
      const failedPayoutClaim: MicroJobClaimRecord = {
        ...baseClaim,
        status: 'verified_pending_payout',
        payoutEligible: true,
        payoutStatus: 'payout_failed_retry_required',
        payoutAmountPoisha: baseClaim.rewardPerTaskPoisha,
        payoutAttemptedAt: attemptIso,
        payoutError: errMsg,
        updatedAt: attemptIso,
        auditHistory: [
          ...baseClaim.auditHistory,
          {
            action: 'payout_failed',
            actorUid,
            actorEmail,
            at: attemptIso,
            note: errMsg,
          },
        ],
      };
      tx.set(claimRef, buildPersistedClaimDoc(failedPayoutClaim), { merge: false });
      return failedPayoutClaim;
    });
  };

  const reviewClaimInternal = async (params: {
    claimId: string;
    decision: 'approve' | 'reject';
    rejectionReason?: string;
    reviewNote?: string;
    actorUid: string;
    actorEmail: string;
    actorRole: 'owner' | 'super_admin';
    requireOwnerMatch: boolean;
  }): Promise<{
    ok: boolean;
    status: number;
    alreadyApproved?: boolean;
    alreadyRejected?: boolean;
    claim?: MicroJobClaimRecord;
    errorCode?: string;
    messageBn?: string;
  }> => {
    try {
      const txRes = await adminDb.runTransaction(async (tx) => {
        const claimRef = adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc(params.claimId);
        const claimSnap = await tx.get(claimRef);
        if (!claimSnap.exists) {
          return { ok: false, status: 404, errorCode: 'CLAIM_NOT_FOUND', messageBn: 'টাস্ক প্রমাণটি পাওয়া যায়নি।' };
        }
        const claim = normalizeMicroJobClaimDoc((claimSnap.data() || {}) as Record<string, unknown>, claimSnap.id);
        if (!claim) {
          return { ok: false, status: 404, errorCode: 'CLAIM_NOT_FOUND', messageBn: 'টাস্ক প্রমাণটি পাওয়া যায়নি।' };
        }
        if (params.requireOwnerMatch && claim.resellerUid !== params.actorUid) {
          return {
            ok: false,
            status: 403,
            errorCode: 'NOT_JOB_OWNER',
            messageBn: 'শুধুমাত্র এই জবের মালিক নিজের জবের প্রমাণ রিভিউ করতে পারবেন।',
          };
        }
        if (claim.workerUid === params.actorUid) {
          return {
            ok: false,
            status: 403,
            errorCode: 'SELF_REVIEW_FORBIDDEN',
            messageBn: 'কর্মী নিজের জমা দেওয়া টাস্ক প্রমাণ নিজে যাচাই বা অনুমোদন করতে পারবেন না।',
          };
        }

        if (params.decision === 'approve') {
          if (claim.status === 'verified_pending_payout' || claim.status === 'paid') {
            return { ok: true, status: 200, alreadyApproved: true, claim };
          }
          if (claim.status === 'rejected') {
            return {
              ok: false,
              status: 409,
              errorCode: 'CLAIM_ALREADY_REJECTED',
              messageBn: 'বাতিল (Rejected) হওয়া টাস্ক পুনরায় অনুমোদন বা পেআউট করা যাবে না।',
            };
          }
          if (claim.status !== 'submitted_pending_verification') {
            return {
              ok: false,
              status: 400,
              errorCode: 'PROOF_NOT_SUBMITTED',
              messageBn: 'কর্মী এখনো কাজের প্রমাণ জমা দেননি।',
            };
          }
          const jobRef = adminDb.collection(MICRO_JOBS_COLLECTION).doc(claim.jobId);
          const jobSnap = await tx.get(jobRef);
          const nowIso = new Date().toISOString();
          const updatedClaim: MicroJobClaimRecord = {
            ...claim,
            status: 'verified_pending_payout',
            payoutEligible: true,
            payoutStatus: 'awaiting_future_payout_system',
            reviewNote: params.reviewNote || '',
            reviewedByUid: params.actorUid,
            reviewedByEmail: params.actorEmail,
            reviewedByRole: params.actorRole,
            reviewedAt: nowIso,
            updatedAt: nowIso,
            auditHistory: [
              ...claim.auditHistory,
              {
                action: 'approved',
                actorUid: params.actorUid,
                actorEmail: params.actorEmail,
                at: nowIso,
                ...(params.reviewNote ? { note: params.reviewNote } : {}),
              },
            ],
          };
          tx.set(claimRef, buildPersistedClaimDoc(updatedClaim), { merge: false });
          if (jobSnap.exists) {
            const job = normalizeMicroJobDoc((jobSnap.data() || {}) as Record<string, unknown>, jobSnap.id);
            if (job) {
              const updatedJob: MicroJobRecord = {
                ...job,
                completedTasksCount: Math.min(job.jobLimit, job.completedTasksCount + 1),
                updatedAt: nowIso,
              };
              tx.set(jobRef, updatedJob, { merge: false });
              const publicRef = adminDb.collection(MICRO_JOBS_PUBLIC_COLLECTION).doc(job.jobId);
              const publicProjection = toPublicMicroJobItem(updatedJob);
              if (publicProjection) {
                tx.set(publicRef, publicProjection, { merge: false });
              } else {
                tx.delete(publicRef);
              }
            }
          }
          return { ok: true, status: 200, alreadyApproved: false, claim: updatedClaim };
        }

        // decision === 'reject'
        if (claim.status === 'rejected') {
          return { ok: true, status: 200, alreadyRejected: true, claim };
        }
        if (claim.status === 'verified_pending_payout' || claim.status === 'paid') {
          return {
            ok: false,
            status: 409,
            errorCode: 'CLAIM_ALREADY_APPROVED',
            messageBn: 'ইতিমধ্যেই অনুমোদিত টাস্ক বাতিল (Reject) করা যাবে না।',
          };
        }
        if (claim.status !== 'submitted_pending_verification') {
          return {
            ok: false,
            status: 400,
            errorCode: 'PROOF_NOT_SUBMITTED',
            messageBn: 'কর্মী এখনো কাজের প্রমাণ জমা দেননি।',
          };
        }

        const nowIso = new Date().toISOString();
        const updatedClaim: MicroJobClaimRecord = {
          ...claim,
          status: 'rejected',
          payoutEligible: false,
          payoutStatus: 'ineligible_rejected',
          rejectionReason: params.rejectionReason || '',
          reviewedByUid: params.actorUid,
          reviewedByEmail: params.actorEmail,
          reviewedByRole: params.actorRole,
          reviewedAt: nowIso,
          updatedAt: nowIso,
          auditHistory: [
            ...claim.auditHistory,
            {
              action: 'rejected',
              actorUid: params.actorUid,
              actorEmail: params.actorEmail,
              at: nowIso,
              note: params.rejectionReason || '',
            },
          ],
        };
        tx.set(claimRef, buildPersistedClaimDoc(updatedClaim), { merge: false });
        return { ok: true, status: 200, alreadyRejected: false, claim: updatedClaim };
      });

      if (txRes.ok && params.decision === 'approve' && !txRes.alreadyApproved && txRes.claim && workerPayoutAdapter) {
        const settledClaim = await settleApprovedClaimPayout(
          txRes.claim,
          params.actorRole === 'owner' ? 'owner_manual_approve' : 'admin_manual_approve',
          params.actorUid,
          params.actorEmail
        );
        return { ...txRes, claim: settledClaim };
      }
      return txRes;
    } catch (err: any) {
      return {
        ok: false,
        status: 500,
        errorCode: err?.code || 'REVIEW_TX_FAILED',
        messageBn: 'টাস্ক রিভিউ সংরক্ষণ করতে সমস্যা হয়েছে।',
      };
    }
  };

  const adapter: MicroJobStoreAdapter = {
    walletAdapter,
    workerPayoutAdapter,
    async getJobById(jobId) {
      try {
        const snap = await adminDb.collection(MICRO_JOBS_COLLECTION).doc(jobId).get();
        if (!snap.exists) return { ok: true, job: null };
        return {
          ok: true,
          job: normalizeMicroJobDoc((snap.data() || {}) as Record<string, unknown>, snap.id),
          updateTime: snap.updateTime?.toDate().toISOString(),
        };
      } catch (err: any) {
        return { ok: false, job: null, errorCode: err?.code || 'GET_FAILED', errorMessage: err?.message };
      }
    },
    async listAllJobs(_idToken, pagination) {
      try {
        const limit = clampMicroJobPageLimit(pagination?.limit, DEFAULT_MICRO_JOB_PAGE_LIMIT);
        const decodedCursor = decodeMicroJobPageCursor(pagination?.cursor);
        let query: FirebaseFirestore.Query = adminDb
          .collection(MICRO_JOBS_COLLECTION)
          .orderBy('createdAt', 'desc')
          .orderBy(FieldPath.documentId(), 'desc');
        if (decodedCursor) {
          query = query.startAfter(decodedCursor.v, decodedCursor.id);
        }
        const snap = await query.limit(limit + 1).get();
        const hasMore = snap.docs.length > limit;
        const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
        const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const nextCursor =
          hasMore && lastDoc
            ? encodeMicroJobPageCursor(String((lastDoc.data() || {}).createdAt || ''), lastDoc.id)
            : '';
        const jobs = pageDocs
          .map((d) => normalizeMicroJobDoc((d.data() || {}) as Record<string, unknown>, d.id))
          .filter((x): x is MicroJobRecord => x !== null);
        return { ok: true, jobs, nextCursor, hasMore };
      } catch (err: any) {
        return { ok: false, jobs: [], nextCursor: '', hasMore: false, errorCode: err?.code || 'LIST_FAILED', errorMessage: err?.message };
      }
    },
    async listPublicApprovedJobs(_idToken, pagination) {
      try {
        const limit = clampMicroJobPageLimit(pagination?.limit, DEFAULT_MICRO_JOB_PAGE_LIMIT);
        const decodedCursor = decodeMicroJobPageCursor(pagination?.cursor);
        let query: FirebaseFirestore.Query = adminDb
          .collection(MICRO_JOBS_PUBLIC_COLLECTION)
          .orderBy('publishedAt', 'desc')
          .orderBy(FieldPath.documentId(), 'desc');
        if (decodedCursor) {
          query = query.startAfter(decodedCursor.v, decodedCursor.id);
        }
        const snap = await query.limit(limit + 1).get();
        const hasMore = snap.docs.length > limit;
        const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
        const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const nextCursor =
          hasMore && lastDoc
            ? encodeMicroJobPageCursor(String((lastDoc.data() || {}).publishedAt || ''), lastDoc.id)
            : '';
        const jobs = pageDocs
          .map((d) => normalizePublicMicroJobDoc((d.data() || {}) as Record<string, unknown>, d.id))
          .filter((x): x is PublicMicroJobItem => x !== null);
        return { ok: true, jobs, nextCursor, hasMore };
      } catch (err: any) {
        return { ok: false, jobs: [], nextCursor: '', hasMore: false, errorCode: err?.code || 'LIST_FAILED', errorMessage: err?.message };
      }
    },
    async listJobsByResellerUid(resellerUid, _idToken, pagination) {
      try {
        const limit = clampMicroJobPageLimit(pagination?.limit, DEFAULT_MICRO_JOB_PAGE_LIMIT);
        const decodedCursor = decodeMicroJobPageCursor(pagination?.cursor);
        // Uses composite index: microJobs (resellerUid ASC, createdAt DESC)
        let query: FirebaseFirestore.Query = adminDb
          .collection(MICRO_JOBS_COLLECTION)
          .where('resellerUid', '==', resellerUid)
          .orderBy('createdAt', 'desc')
          .orderBy(FieldPath.documentId(), 'desc');
        if (decodedCursor) {
          query = query.startAfter(decodedCursor.v, decodedCursor.id);
        }
        const snap = await query.limit(limit + 1).get();
        const hasMore = snap.docs.length > limit;
        const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
        const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const nextCursor =
          hasMore && lastDoc
            ? encodeMicroJobPageCursor(String((lastDoc.data() || {}).createdAt || ''), lastDoc.id)
            : '';
        const jobs = pageDocs
          .map((d) => normalizeMicroJobDoc((d.data() || {}) as Record<string, unknown>, d.id))
          .filter((x): x is MicroJobRecord => x !== null);
        return { ok: true, jobs, nextCursor, hasMore };
      } catch (err: any) {
        return { ok: false, jobs: [], nextCursor: '', hasMore: false, errorCode: err?.code || 'LIST_FAILED', errorMessage: err?.message };
      }
    },
    async getIdempotencyLock(idemId) {
      try {
        const snap = await adminDb.collection(MICRO_JOB_IDEMPOTENCY_COLLECTION).doc(idemId).get();
        if (!snap.exists) return { ok: true, lock: null };
        return { ok: true, lock: snap.data() as MicroJobIdempotencyRecord };
      } catch (err: any) {
        return { ok: false, lock: null, errorCode: err?.code || 'GET_FAILED', errorMessage: err?.message };
      }
    },
    async createJobAndIdempotency({ job, idempotency }) {
      try {
        await adminDb.runTransaction(async (tx) => {
          const idemRef = adminDb.collection(MICRO_JOB_IDEMPOTENCY_COLLECTION).doc(idempotency.idemId);
          const existingIdem = await tx.get(idemRef);
          if (existingIdem.exists) {
            throw Object.assign(new Error('ALREADY_EXISTS'), { code: 'ALREADY_EXISTS' });
          }
          const jobRef = adminDb.collection(MICRO_JOBS_COLLECTION).doc(job.jobId);
          tx.create(idemRef, idempotency);
          tx.create(jobRef, job);
        });
        return { ok: true, status: 201 };
      } catch (err: any) {
        const code = err?.code === 'ALREADY_EXISTS' ? 'ALREADY_EXISTS' : err?.code || 'CREATE_FAILED';
        return { ok: false, status: code === 'ALREADY_EXISTS' ? 409 : 500, errorCode: code, errorMessage: err?.message };
      }
    },
    async updateJob({ job }) {
      try {
        const batch = adminDb.batch();
        const jobRef = adminDb.collection(MICRO_JOBS_COLLECTION).doc(job.jobId);
        const publicRef = adminDb.collection(MICRO_JOBS_PUBLIC_COLLECTION).doc(job.jobId);
        batch.set(jobRef, job, { merge: false });
        const publicDoc = toPublicMicroJobItem(job);
        if (publicDoc) {
          batch.set(publicRef, publicDoc, { merge: false });
        } else {
          batch.delete(publicRef);
        }
        await batch.commit();
        return { ok: true, status: 200 };
      } catch (err: any) {
        return { ok: false, status: 500, errorCode: err?.code || 'UPDATE_FAILED', errorMessage: err?.message };
      }
    },
    async deleteJob({ jobId }) {
      try {
        const batch = adminDb.batch();
        batch.delete(adminDb.collection(MICRO_JOBS_COLLECTION).doc(jobId));
        batch.delete(adminDb.collection(MICRO_JOBS_PUBLIC_COLLECTION).doc(jobId));
        await batch.commit();
        return { ok: true, status: 200 };
      } catch (err: any) {
        return { ok: false, status: 500, errorCode: err?.code || 'DELETE_FAILED', errorMessage: err?.message };
      }
    },
    async getClaimById(claimId) {
      try {
        const snap = await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc(claimId).get();
        if (!snap.exists) return { ok: true, claim: null };
        return {
          ok: true,
          claim: normalizeMicroJobClaimDoc((snap.data() || {}) as Record<string, unknown>, snap.id),
          updateTime: snap.updateTime?.toDate().toISOString(),
        };
      } catch (err: any) {
        return { ok: false, claim: null, errorCode: err?.code || 'GET_FAILED', errorMessage: err?.message };
      }
    },
    async listClaimsByWorkerUid(workerUid, _idToken, pagination) {
      try {
        const limit = clampMicroJobPageLimit(pagination?.limit, DEFAULT_MICRO_JOB_PAGE_LIMIT);
        const decodedCursor = decodeMicroJobPageCursor(pagination?.cursor);
        // Uses composite index: microJobClaims (workerUid ASC, updatedAt DESC)
        let query: FirebaseFirestore.Query = adminDb
          .collection(MICRO_JOB_CLAIMS_COLLECTION)
          .where('workerUid', '==', workerUid)
          .orderBy('updatedAt', 'desc')
          .orderBy(FieldPath.documentId(), 'desc');
        if (decodedCursor) {
          query = query.startAfter(decodedCursor.v, decodedCursor.id);
        }
        const snap = await query.limit(limit + 1).get();
        const hasMore = snap.docs.length > limit;
        const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
        const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const nextCursor =
          hasMore && lastDoc
            ? encodeMicroJobPageCursor(String((lastDoc.data() || {}).updatedAt || ''), lastDoc.id)
            : '';
        const claims = pageDocs
          .map((d) => normalizeMicroJobClaimDoc((d.data() || {}) as Record<string, unknown>, d.id))
          .filter((x): x is MicroJobClaimRecord => x !== null);
        return { ok: true, claims, nextCursor, hasMore };
      } catch (err: any) {
        return { ok: false, claims: [], nextCursor: '', hasMore: false, errorCode: err?.code || 'LIST_FAILED', errorMessage: err?.message };
      }
    },
    async listClaimsByResellerUid(resellerUid, _idToken, pagination) {
      try {
        const limit = clampMicroJobPageLimit(pagination?.limit, DEFAULT_MICRO_JOB_PAGE_LIMIT);
        const decodedCursor = decodeMicroJobPageCursor(pagination?.cursor);
        // Uses composite index: microJobClaims (resellerUid ASC, updatedAt DESC)
        let query: FirebaseFirestore.Query = adminDb
          .collection(MICRO_JOB_CLAIMS_COLLECTION)
          .where('resellerUid', '==', resellerUid)
          .orderBy('updatedAt', 'desc')
          .orderBy(FieldPath.documentId(), 'desc');
        if (decodedCursor) {
          query = query.startAfter(decodedCursor.v, decodedCursor.id);
        }
        const snap = await query.limit(limit + 1).get();
        const hasMore = snap.docs.length > limit;
        const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
        const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const nextCursor =
          hasMore && lastDoc
            ? encodeMicroJobPageCursor(String((lastDoc.data() || {}).updatedAt || ''), lastDoc.id)
            : '';
        const claims = pageDocs
          .map((d) => normalizeMicroJobClaimDoc((d.data() || {}) as Record<string, unknown>, d.id))
          .filter((x): x is MicroJobClaimRecord => x !== null);
        return { ok: true, status: 200, claims, nextCursor, hasMore };
      } catch (err: any) {
        return { ok: false, status: 500, claims: [], nextCursor: '', hasMore: false, errorCode: err?.code || 'LIST_FAILED', errorMessage: err?.message };
      }
    },
    async listAllClaimsForAdmin(_idToken, pagination) {
      try {
        const limit = clampMicroJobPageLimit(pagination?.limit, DEFAULT_MICRO_JOB_PAGE_LIMIT);
        const decodedCursor = decodeMicroJobPageCursor(pagination?.cursor);
        let query: FirebaseFirestore.Query = adminDb
          .collection(MICRO_JOB_CLAIMS_COLLECTION)
          .orderBy('updatedAt', 'desc')
          .orderBy(FieldPath.documentId(), 'desc');
        if (decodedCursor) {
          query = query.startAfter(decodedCursor.v, decodedCursor.id);
        }
        const snap = await query.limit(limit + 1).get();
        const hasMore = snap.docs.length > limit;
        const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
        const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const nextCursor =
          hasMore && lastDoc
            ? encodeMicroJobPageCursor(String((lastDoc.data() || {}).updatedAt || ''), lastDoc.id)
            : '';
        const claims = pageDocs
          .map((d) => normalizeMicroJobClaimDoc((d.data() || {}) as Record<string, unknown>, d.id))
          .filter((x): x is MicroJobClaimRecord => x !== null);
        return { ok: true, claims, nextCursor, hasMore };
      } catch (err: any) {
        return { ok: false, claims: [], nextCursor: '', hasMore: false, errorCode: err?.code || 'LIST_FAILED', errorMessage: err?.message };
      }
    },
    async claimJobAtomically({ jobId, workerUid, workerName, workerEmail }) {
      const claimId = `MJC-${jobId}-${workerUid}`;
      try {
        return await adminDb.runTransaction(async (tx) => {
          const jobRef = adminDb.collection(MICRO_JOBS_COLLECTION).doc(jobId);
          const claimRef = adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc(claimId);
          const [jobSnap, claimSnap] = await Promise.all([tx.get(jobRef), tx.get(claimRef)]);

          if (!jobSnap.exists) {
            return { ok: false, status: 404, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' };
          }
          const job = normalizeMicroJobDoc((jobSnap.data() || {}) as Record<string, unknown>, jobSnap.id);
          if (!job) {
            return { ok: false, status: 404, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' };
          }
          if (job.resellerUid === workerUid) {
            return {
              ok: false,
              status: 403,
              errorCode: 'SELF_CLAIM_FORBIDDEN',
              messageBn: 'আপনি নিজের পোস্ট করা জবে অংশগ্রহণ করতে পারবেন না।',
            };
          }
          if (claimSnap.exists) {
            const existingClaim = normalizeMicroJobClaimDoc(
              (claimSnap.data() || {}) as Record<string, unknown>,
              claimSnap.id
            );
            return { ok: true, status: 200, alreadyClaimed: true, claim: existingClaim || undefined, job };
          }
          if (job.status !== 'approved' || !job.isPublished) {
            return {
              ok: false,
              status: 400,
              errorCode: 'JOB_NOT_ACTIVE',
              messageBn: 'এই জবটি বর্তমানে সক্রিয় নয় বা Pause অবস্থায় রয়েছে।',
            };
          }
          if (job.claimedTasksCount >= job.jobLimit || job.remainingTasksCount <= 0) {
            return {
              ok: false,
              status: 409,
              errorCode: 'JOB_LIMIT_REACHED',
              messageBn: 'এই জবের নির্ধারিত টাস্ক লিমিট ইতিমধ্যেই পূর্ণ হয়ে গেছে।',
            };
          }
          if (job.remainingBudgetPoisha < job.rewardPerTaskPoisha) {
            return {
              ok: false,
              status: 409,
              errorCode: 'INSUFFICIENT_JOB_BUDGET',
              messageBn: 'এই জবের অবশিষ্ট বাজেট শেষ হয়ে গেছে।',
            };
          }

          const nowIso = new Date().toISOString();
          const nextClaimed = job.claimedTasksCount + 1;
          const nextRemainingTasks = Math.max(0, job.jobLimit - nextClaimed);
          const nextRemainingBudgetPoisha = Math.max(0, job.remainingBudgetPoisha - job.rewardPerTaskPoisha);
          const exhausted = nextRemainingTasks <= 0 || nextRemainingBudgetPoisha < job.rewardPerTaskPoisha;

          const updatedJob: MicroJobRecord = {
            ...job,
            claimedTasksCount: nextClaimed,
            remainingTasksCount: nextRemainingTasks,
            remainingBudgetPoisha: nextRemainingBudgetPoisha,
            remainingBudgetBdt: poishaToBdtNumber(nextRemainingBudgetPoisha),
            status: exhausted ? 'completed' : 'approved',
            isPublished: !exhausted,
            updatedAt: nowIso,
          };
          const jobImageSnapshot = sanitizeJobThumbnailSnapshot(job.imageUrl);
          const newClaim: MicroJobClaimRecord = {
            claimId,
            jobId: job.jobId,
            numericJobId: job.numericJobId,
            jobTitle: job.title,
            jobLink: job.jobLink,
            ...(jobImageSnapshot ? { jobImageUrl: jobImageSnapshot } : {}),
            resellerUid: job.resellerUid,
            workerUid,
            workerName,
            workerEmail,
            rewardPerTaskPoisha: job.rewardPerTaskPoisha,
            rewardPerTaskBdt: job.rewardPerTaskBdt,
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
                actorUid: workerUid,
                actorEmail: workerEmail,
                at: nowIso,
              },
            ],
          };
          const publicRef = adminDb.collection(MICRO_JOBS_PUBLIC_COLLECTION).doc(jobId);
          tx.set(jobRef, updatedJob, { merge: false });
          tx.create(claimRef, buildPersistedClaimDoc(newClaim));
          const publicProjection = toPublicMicroJobItem(updatedJob);
          if (publicProjection) {
            tx.set(publicRef, publicProjection, { merge: false });
          } else {
            tx.delete(publicRef);
          }
          return { ok: true, status: 201, alreadyClaimed: false, claim: newClaim, job: updatedJob };
        });
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: err?.code || 'CLAIM_TX_FAILED',
          messageBn: 'কাজটি ক্লেইম করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।',
        };
      }
    },
    async claimAndSubmitProofAtomically({
      jobId,
      workerUid,
      workerName,
      workerEmail,
      proofText,
      proofUrl,
      proofImageUrl,
      proofImages,
      proofAttachments,
    }) {
      const claimId = `MJC-${jobId}-${workerUid}`;
      try {
        return await adminDb.runTransaction(async (tx) => {
          const jobRef = adminDb.collection(MICRO_JOBS_COLLECTION).doc(jobId);
          const claimRef = adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc(claimId);
          const [jobSnap, claimSnap] = await Promise.all([tx.get(jobRef), tx.get(claimRef)]);

          if (!jobSnap.exists) {
            return { ok: false, status: 404, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' };
          }
          const job = normalizeMicroJobDoc((jobSnap.data() || {}) as Record<string, unknown>, jobSnap.id);
          if (!job) {
            return { ok: false, status: 404, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' };
          }
          if (job.resellerUid === workerUid) {
            return {
              ok: false,
              status: 403,
              errorCode: 'SELF_CLAIM_FORBIDDEN',
              messageBn: 'আপনি নিজের পোস্ট করা জবে অংশগ্রহণ বা প্রমাণ জমা দিতে পারবেন না।',
            };
          }

          const nowIso = new Date().toISOString();
          const autoApproveAt = computeAutoApproveAtIso(nowIso);
          const jobImageSnapshot = sanitizeJobThumbnailSnapshot(job.imageUrl);

          if (claimSnap.exists) {
            const existingClaim = normalizeMicroJobClaimDoc(
              (claimSnap.data() || {}) as Record<string, unknown>,
              claimSnap.id
            );
            if (!existingClaim) {
              return { ok: false, status: 404, errorCode: 'CLAIM_NOT_FOUND', messageBn: 'ক্লেইম পাওয়া যায়নি।' };
            }
            if (existingClaim.status !== 'claimed') {
              return {
                ok: false,
                status: 409,
                errorCode: 'PROOF_ALREADY_SUBMITTED',
                claim: existingClaim,
                messageBn: 'আপনার কাজের প্রমাণ ইতিমধ্যেই জমা হয়েছে এবং তা আর পরিবর্তন করা যাবে না।',
              };
            }
            const updatedClaim: MicroJobClaimRecord = {
              ...existingClaim,
              ...(!existingClaim.jobImageUrl && jobImageSnapshot ? { jobImageUrl: jobImageSnapshot } : {}),
              proofText,
              proofUrl,
              proofImageUrl: proofImageUrl || proofImages[0] || '',
              ...(proofImages.length > 0 ? { proofImages } : {}),
              ...(proofAttachments && proofAttachments.length > 0 ? { proofAttachments } : {}),
              status: 'submitted_pending_verification',
              payoutEligible: false,
              payoutStatus: 'not_eligible',
              submittedAt: nowIso,
              autoApproveAt,
              updatedAt: nowIso,
              auditHistory: [
                ...existingClaim.auditHistory,
                {
                  action: 'proof_submitted',
                  actorUid: workerUid,
                  actorEmail: existingClaim.workerEmail,
                  at: nowIso,
                  note:
                    proofImages.length > 0
                      ? `Proof text & ${proofImages.length} screenshot(s) submitted`
                      : 'Proof text submitted',
                },
              ],
            };
            const persisted = buildPersistedClaimDoc(updatedClaim);
            if (estimateFirestoreDocumentBytes(persisted as unknown as Record<string, unknown>) > MAX_MICRO_JOB_FIRESTORE_DOC_BYTES) {
              return {
                ok: false,
                status: 400,
                errorCode: 'PROOF_PAYLOAD_TOO_LARGE',
                messageBn: 'প্রমাণের মোট সাইজ ডাটাবেজের নিরাপদ সীমা অতিক্রম করেছে। অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।',
              };
            }
            tx.set(claimRef, persisted, { merge: false });
            return { ok: true, status: 201, claim: updatedClaim, job, jobCompletedNow: false };
          }

          if (job.status !== 'approved' || !job.isPublished) {
            return {
              ok: false,
              status: 400,
              errorCode: 'JOB_NOT_ACTIVE',
              messageBn: 'এই জবটি বর্তমানে সক্রিয় নয় বা Pause অবস্থায় রয়েছে।',
            };
          }
          if (job.claimedTasksCount >= job.jobLimit || job.remainingTasksCount <= 0) {
            return {
              ok: false,
              status: 409,
              errorCode: 'JOB_LIMIT_REACHED',
              messageBn: 'এই জবের নির্ধারিত টাস্ক লিমিট ইতিমধ্যেই পূর্ণ হয়ে গেছে।',
            };
          }
          if (job.remainingBudgetPoisha < job.rewardPerTaskPoisha) {
            return {
              ok: false,
              status: 409,
              errorCode: 'INSUFFICIENT_JOB_BUDGET',
              messageBn: 'এই জবের অবশিষ্ট বাজেট শেষ হয়ে গেছে।',
            };
          }

          const nextClaimed = job.claimedTasksCount + 1;
          const nextRemainingTasks = Math.max(0, job.jobLimit - nextClaimed);
          const nextRemainingBudgetPoisha = Math.max(0, job.remainingBudgetPoisha - job.rewardPerTaskPoisha);
          const exhausted = nextRemainingTasks <= 0 || nextRemainingBudgetPoisha < job.rewardPerTaskPoisha;

          const updatedJob: MicroJobRecord = {
            ...job,
            claimedTasksCount: nextClaimed,
            remainingTasksCount: nextRemainingTasks,
            remainingBudgetPoisha: nextRemainingBudgetPoisha,
            remainingBudgetBdt: poishaToBdtNumber(nextRemainingBudgetPoisha),
            status: exhausted ? 'completed' : 'approved',
            isPublished: !exhausted,
            updatedAt: nowIso,
          };

          const newClaim: MicroJobClaimRecord = {
            claimId,
            jobId: job.jobId,
            numericJobId: job.numericJobId,
            jobTitle: job.title,
            jobLink: job.jobLink,
            ...(jobImageSnapshot ? { jobImageUrl: jobImageSnapshot } : {}),
            resellerUid: job.resellerUid,
            workerUid,
            workerName,
            workerEmail,
            rewardPerTaskPoisha: job.rewardPerTaskPoisha,
            rewardPerTaskBdt: job.rewardPerTaskBdt,
            status: 'submitted_pending_verification',
            payoutEligible: false,
            payoutStatus: 'not_eligible',
            proofText,
            proofUrl,
            proofImageUrl: proofImageUrl || proofImages[0] || '',
            ...(proofImages.length > 0 ? { proofImages } : {}),
            ...(proofAttachments && proofAttachments.length > 0 ? { proofAttachments } : {}),
            rejectionReason: '',
            reviewNote: '',
            reviewedByUid: '',
            reviewedByEmail: '',
            reviewedAt: '',
            claimedAt: nowIso,
            submittedAt: nowIso,
            autoApproveAt,
            updatedAt: nowIso,
            auditHistory: [
              {
                action: 'claimed',
                actorUid: workerUid,
                actorEmail: workerEmail,
                at: nowIso,
              },
              {
                action: 'proof_submitted',
                actorUid: workerUid,
                actorEmail: workerEmail,
                at: nowIso,
                note:
                  proofImages.length > 0
                    ? `Proof text & ${proofImages.length} screenshot(s) submitted`
                    : 'Proof text submitted',
              },
            ],
          };

          const persisted = buildPersistedClaimDoc(newClaim);
          if (estimateFirestoreDocumentBytes(persisted as unknown as Record<string, unknown>) > MAX_MICRO_JOB_FIRESTORE_DOC_BYTES) {
            return {
              ok: false,
              status: 400,
              errorCode: 'PROOF_PAYLOAD_TOO_LARGE',
              messageBn: 'প্রমাণের মোট সাইজ ডাটাবেজের নিরাপদ সীমা অতিক্রম করেছে। অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।',
            };
          }

          const publicRef = adminDb.collection(MICRO_JOBS_PUBLIC_COLLECTION).doc(jobId);
          tx.set(jobRef, updatedJob, { merge: false });
          tx.create(claimRef, persisted);
          const publicProjection = toPublicMicroJobItem(updatedJob);
          if (publicProjection) {
            tx.set(publicRef, publicProjection, { merge: false });
          } else {
            tx.delete(publicRef);
          }
          return {
            ok: true,
            status: 201,
            claim: newClaim,
            job: updatedJob,
            jobCompletedNow: exhausted,
          };
        });
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: err?.code || 'CLAIM_PROOF_TX_FAILED',
          messageBn: 'কাজের প্রমাণ সংরক্ষণ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।',
        };
      }
    },
    async updateClaimProof({ claim }) {
      try {
        const persisted = buildPersistedClaimDoc(claim);
        if (estimateFirestoreDocumentBytes(persisted as unknown as Record<string, unknown>) > MAX_MICRO_JOB_FIRESTORE_DOC_BYTES) {
          return {
            ok: false,
            status: 400,
            errorCode: 'PROOF_PAYLOAD_TOO_LARGE',
            errorMessage: 'Claim document exceeds safe Firestore byte ceiling.',
          };
        }
        await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc(claim.claimId).set(persisted, { merge: false });
        return { ok: true, status: 200 };
      } catch (err: any) {
        return { ok: false, status: 500, errorCode: err?.code || 'PROOF_UPDATE_FAILED', errorMessage: err?.message };
      }
    },
    async reviewClaimForAdmin({ claimId, decision, rejectionReason, reviewNote, adminUid, adminEmail }) {
      return reviewClaimInternal({
        claimId,
        decision,
        rejectionReason,
        reviewNote,
        actorUid: adminUid,
        actorEmail: adminEmail,
        actorRole: 'super_admin',
        requireOwnerMatch: false,
      });
    },
    async reviewClaimByOwner({ claimId, decision, rejectionReason, reviewNote, ownerUid, ownerEmail }) {
      return reviewClaimInternal({
        claimId,
        decision,
        rejectionReason,
        reviewNote,
        actorUid: ownerUid,
        actorEmail: ownerEmail,
        actorRole: 'owner',
        requireOwnerMatch: true,
      });
    },
    async processDueAutoApprovals({ nowMs, limit = 50, cursorClaimId }) {
      try {
        const batchSize = Math.max(1, Math.min(100, Math.trunc(limit || 50)));
        const cutoffIso = new Date(nowMs).toISOString();

        // Indexed due-claim query with deterministic composite ordering:
        // requires composite index microJobClaims (status ASC, autoApproveAt ASC) + automatic __name__ ASC
        let query: FirebaseFirestore.Query = adminDb
          .collection(MICRO_JOB_CLAIMS_COLLECTION)
          .where('status', '==', 'submitted_pending_verification')
          .where('autoApproveAt', '<=', cutoffIso)
          .orderBy('autoApproveAt', 'asc')
          .orderBy(FieldPath.documentId(), 'asc');

        // PHASE 5: Strictly immutable scalar cursor `(autoApproveAt, claimId)` — NEVER `startAfter(mutatedDocSnap)`
        const decodedCursor = decodeAutoApprovalCursor(cursorClaimId);
        if (decodedCursor) {
          query = query.startAfter(decodedCursor.autoApproveAt, decodedCursor.claimId);
        } else if (cursorClaimId && SAFE_ID_REGEX.test(cursorClaimId)) {
          // Safe backward-compatible scalar fallback if a legacy raw claimId cursor is passed
          const cursorSnap = await adminDb
            .collection(MICRO_JOB_CLAIMS_COLLECTION)
            .doc(cursorClaimId)
            .get();
          const legacyAutoApproveAt = cursorSnap.exists ? String((cursorSnap.data() || {}).autoApproveAt || '') : '';
          if (legacyAutoApproveAt) {
            query = query.startAfter(legacyAutoApproveAt, cursorSnap.id);
          }
        }

        const snap = await query.limit(batchSize + 1).get();
        const hasMore = snap.docs.length > batchSize;
        const pageDocs = hasMore ? snap.docs.slice(0, batchSize) : snap.docs;
        // Compute immutable scalar nextCursor BEFORE mutating any claim documents in the batch
        const lastPageDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const lastAutoApproveAt = lastPageDoc ? String((lastPageDoc.data() || {}).autoApproveAt || '') : '';
        const nextCursor =
          hasMore && lastPageDoc && lastAutoApproveAt
            ? encodeAutoApprovalCursor(lastAutoApproveAt, lastPageDoc.id)
            : '';

        let checkedCount = 0;
        let approvedCount = 0;
        let paidCount = 0;
        let pendingPayoutCount = 0;
        let payoutFailedCount = 0;
        let skippedCount = 0;
        let failedClaimCount = 0;
        const failedClaimIds: string[] = [];
        const processedClaimIds: string[] = [];

        for (const docSnap of pageDocs) {
          checkedCount += 1;
          const candidate = normalizeMicroJobClaimDoc((docSnap.data() || {}) as Record<string, unknown>, docSnap.id);
          if (!candidate || !isClaimDueForAutoApproval(candidate, nowMs)) {
            skippedCount += 1;
            continue;
          }

          try {
            const approvedInTx = await adminDb.runTransaction(async (tx) => {
              const claimRef = adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc(candidate.claimId);
              const freshSnap = await tx.get(claimRef);
              if (!freshSnap.exists) return null;
              const fresh = normalizeMicroJobClaimDoc((freshSnap.data() || {}) as Record<string, unknown>, freshSnap.id);
              if (!fresh || !isClaimDueForAutoApproval(fresh, nowMs)) return null;

              const jobRef = adminDb.collection(MICRO_JOBS_COLLECTION).doc(fresh.jobId);
              const jobSnap = await tx.get(jobRef);
              const autoIso = new Date(nowMs).toISOString();
              const updatedClaim: MicroJobClaimRecord = {
                ...fresh,
                status: 'verified_pending_payout',
                payoutEligible: true,
                payoutStatus: 'awaiting_future_payout_system',
                reviewedByUid: 'system:auto_24h',
                reviewedByEmail: 'auto-approval-24h@system.local',
                reviewedByRole: 'auto_24h',
                reviewedAt: autoIso,
                autoApproved: true,
                autoApprovedAt: autoIso,
                updatedAt: autoIso,
                auditHistory: [
                  ...fresh.auditHistory,
                  {
                    action: 'auto_approved_24h',
                    actorUid: 'system:auto_24h',
                    actorEmail: 'auto-approval-24h@system.local',
                    at: autoIso,
                    note: 'Unconditional 24-hour automatic approval',
                  },
                ],
              };
              tx.set(claimRef, buildPersistedClaimDoc(updatedClaim), { merge: false });
              if (jobSnap.exists) {
                const job = normalizeMicroJobDoc((jobSnap.data() || {}) as Record<string, unknown>, jobSnap.id);
                if (job) {
                  const updatedJob: MicroJobRecord = {
                    ...job,
                    completedTasksCount: Math.min(job.jobLimit, job.completedTasksCount + 1),
                    updatedAt: autoIso,
                  };
                  tx.set(jobRef, updatedJob, { merge: false });
                  const publicRef = adminDb.collection(MICRO_JOBS_PUBLIC_COLLECTION).doc(job.jobId);
                  const publicProjection = toPublicMicroJobItem(updatedJob);
                  if (publicProjection) {
                    tx.set(publicRef, publicProjection, { merge: false });
                  } else {
                    tx.delete(publicRef);
                  }
                }
              }
              return updatedClaim;
            });

            if (!approvedInTx) {
              skippedCount += 1;
              continue;
            }

            approvedCount += 1;
            processedClaimIds.push(approvedInTx.claimId);

            const finalClaim = await settleApprovedClaimPayout(
              approvedInTx,
              'auto_24h_approve',
              'system:auto_24h',
              'auto-approval-24h@system.local'
            );

            if (finalClaim.status === 'paid') paidCount += 1;
            else if (finalClaim.payoutStatus === 'payout_failed_retry_required') payoutFailedCount += 1;
            else pendingPayoutCount += 1;

            const autoIso = finalClaim.autoApprovedAt || new Date(nowMs).toISOString();
            await Promise.all([
              emitMicroJobNotificationSafe(adapter, {
                recipientUid: finalClaim.workerUid,
                audience: 'worker',
                eventType: 'proof_auto_approved_24h',
                entityId: finalClaim.claimId,
                jobId: finalClaim.jobId,
                claimId: finalClaim.claimId,
                titleBn: '২৪ ঘণ্টা পর কাজ অটো-অ্যাপ্রুভ হয়েছে',
                titleEn: 'Task auto-approved after 24 hours',
                messageBn:
                  finalClaim.status === 'paid'
                    ? `জব #${finalClaim.numericJobId} (${finalClaim.jobTitle}) ২৪ ঘণ্টা পূর্ণ হওয়ায় স্বয়ংক্রিয়ভাবে অনুমোদিত হয়েছে এবং ৳${finalClaim.rewardPerTaskBdt.toFixed(2)} ওয়ালেটে যুক্ত হয়েছে।`
                    : `জব #${finalClaim.numericJobId} (${finalClaim.jobTitle}) ২৪ ঘণ্টা পূর্ণ হওয়ায় স্বয়ংক্রিয়ভাবে অনুমোদিত হয়েছে (৳${finalClaim.rewardPerTaskBdt.toFixed(2)} পেআউট প্রক্রিয়াধীন)।`,
                messageEn:
                  finalClaim.status === 'paid'
                    ? `Job #${finalClaim.numericJobId} (${finalClaim.jobTitle}) was auto-approved after 24h and ৳${finalClaim.rewardPerTaskBdt.toFixed(2)} was credited to your wallet.`
                    : `Job #${finalClaim.numericJobId} (${finalClaim.jobTitle}) was auto-approved after 24h (৳${finalClaim.rewardPerTaskBdt.toFixed(2)} payout queued).`,
                nowIso: autoIso,
              }),
              emitMicroJobNotificationSafe(adapter, {
                recipientUid: finalClaim.resellerUid,
                audience: 'owner',
                eventType: 'owner_proof_auto_approved_24h',
                entityId: finalClaim.claimId,
                jobId: finalClaim.jobId,
                claimId: finalClaim.claimId,
                titleBn: '২৪ ঘণ্টা পেরিয়ে যাওয়ায় প্রমাণ অটো-অ্যাপ্রুভ হয়েছে',
                titleEn: 'Submitted proof auto-approved after 24h',
                messageBn: `জব #${finalClaim.numericJobId} (${finalClaim.jobTitle})-এর একটি জমা দেওয়া প্রমাণ ২৪ ঘণ্টার মধ্যে রিভিউ না করায় স্বয়ংক্রিয়ভাবে অনুমোদিত হয়েছে।`,
                messageEn: `A proof submission for job #${finalClaim.numericJobId} (${finalClaim.jobTitle}) was auto-approved after 24 hours without manual review.`,
                nowIso: autoIso,
              }),
            ]);
          } catch (claimErr) {
            // Isolate per-claim transient failures so remaining claims in this batch still process
            // and the failed claim remains `submitted_pending_verification` for clean retry on the next run.
            failedClaimCount += 1;
            failedClaimIds.push(candidate.claimId);
            console.error(
              `[MicroJobAutoApprove] Failed to process claim ${candidate.claimId}:`,
              (claimErr as Error)?.message || claimErr
            );
          }
        }

        return {
          ok: true,
          checkedCount,
          approvedCount,
          paidCount,
          pendingPayoutCount,
          payoutFailedCount,
          skippedCount,
          failedClaimCount,
          failedClaimIds,
          processedClaimIds,
          hasMore,
          nextCursor,
          messageBn: `অটো-অ্যাপ্রুভাল সম্পন্ন: ${approvedCount}টি অনুমোদিত (${paidCount}টি পেইড, ${pendingPayoutCount}টি পেআউট প্রক্রিয়াধীন, ${payoutFailedCount}টি রিট্রাই প্রয়োজন${failedClaimCount > 0 ? `, ${failedClaimCount}টি ক্লেইম ব্যর্থ` : ''})।`,
        };
      } catch (err: any) {
        return {
          ok: false,
          checkedCount: 0,
          approvedCount: 0,
          paidCount: 0,
          pendingPayoutCount: 0,
          payoutFailedCount: 0,
          skippedCount: 0,
          failedClaimCount: 0,
          failedClaimIds: [],
          processedClaimIds: [],
          hasMore: false,
          nextCursor: '',
          errorCode: err?.code || 'AUTO_APPROVAL_SWEEP_FAILED',
          messageBn: err?.message || '২৪ ঘণ্টার অটো-অ্যাপ্রুভাল ইঞ্জিন চালাতে সমস্যা হয়েছে।',
        };
      }
    },
    async retryClaimPayoutForAdmin({ claimId, adminUid, adminEmail }) {
      if (!workerPayoutAdapter) {
        return {
          ok: false,
          status: 400,
          errorCode: 'WORKER_PAYOUT_ADAPTER_DISABLED',
          messageBn:
            'অটোমেটিক ওয়ালেট পেআউট বর্তমানে নিরাপত্তাজনিত কারণে নিষ্ক্রিয় রয়েছে (MICRO_JOB_AUTO_PAYOUTS_ENABLED=false)।',
        };
      }
      const snap = await adminDb.collection(MICRO_JOB_CLAIMS_COLLECTION).doc(claimId).get();
      if (!snap.exists) {
        return { ok: false, status: 404, errorCode: 'CLAIM_NOT_FOUND', messageBn: 'টাস্ক প্রমাণটি পাওয়া যায়নি।' };
      }
      const claim = normalizeMicroJobClaimDoc((snap.data() || {}) as Record<string, unknown>, snap.id);
      if (!claim) {
        return { ok: false, status: 404, errorCode: 'CLAIM_NOT_FOUND', messageBn: 'টাস্ক প্রমাণটি পাওয়া যায়নি।' };
      }
      if (claim.status === 'paid') {
        return { ok: true, status: 200, alreadyPaid: true, claim };
      }
      if (claim.status !== 'verified_pending_payout') {
        return {
          ok: false,
          status: 400,
          errorCode: 'CLAIM_NOT_ELIGIBLE_FOR_PAYOUT',
          messageBn: 'শুধুমাত্র অনুমোদিত (Approved) টাস্কের পেআউট রিট্রাই করা যাবে।',
        };
      }
      const settled = await settleApprovedClaimPayout(claim, 'admin_payout_retry', adminUid, adminEmail);
      if (settled.status !== 'paid') {
        return {
          ok: false,
          status: 500,
          claim: settled,
          errorCode: 'PAYOUT_RETRY_FAILED',
          messageBn: settled.payoutError || 'পেআউট রিট্রাই ব্যর্থ হয়েছে।',
        };
      }
      return { ok: true, status: 200, alreadyPaid: false, claim: settled };
    },
    async upsertNotification(notif) {
      try {
        const ref = adminDb.collection(MICRO_JOB_NOTIFICATIONS_COLLECTION).doc(notif.notifId);
        const snap = await ref.get();
        if (snap.exists) return { ok: true }; // strictly deduplicated
        await ref.set(notif, { merge: false });
        return { ok: true };
      } catch {
        return { ok: false };
      }
    },
    async listNotificationsByRecipientUid(recipientUid, _idToken, pagination) {
      try {
        const limit = clampMicroJobPageLimit(pagination?.limit, 60);
        const decodedCursor = decodeMicroJobPageCursor(pagination?.cursor);
        // Uses composite index: microJobNotifications (recipientUid ASC, createdAt DESC)
        let query: FirebaseFirestore.Query = adminDb
          .collection(MICRO_JOB_NOTIFICATIONS_COLLECTION)
          .where('recipientUid', '==', recipientUid)
          .orderBy('createdAt', 'desc')
          .orderBy(FieldPath.documentId(), 'desc');
        if (decodedCursor) {
          query = query.startAfter(decodedCursor.v, decodedCursor.id);
        }
        const snap = await query.limit(limit + 1).get();
        const hasMore = snap.docs.length > limit;
        const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
        const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const nextCursor =
          hasMore && lastDoc
            ? encodeMicroJobPageCursor(String((lastDoc.data() || {}).createdAt || ''), lastDoc.id)
            : '';
        const notifications = pageDocs
          .map((d) => normalizeMicroJobNotificationDoc((d.data() || {}) as Record<string, unknown>, d.id))
          .filter((x): x is MicroJobNotificationRecord => x !== null);
        return { ok: true, notifications, nextCursor, hasMore };
      } catch (err: any) {
        return { ok: false, notifications: [], nextCursor: '', hasMore: false, errorCode: err?.code || 'LIST_NOTIF_FAILED', errorMessage: err?.message };
      }
    },
    async markNotificationRead(notifId, recipientUid) {
      try {
        const ref = adminDb.collection(MICRO_JOB_NOTIFICATIONS_COLLECTION).doc(notifId);
        const snap = await ref.get();
        if (!snap.exists) return { ok: false, status: 404, errorCode: 'NOTIF_NOT_FOUND' };
        const data = (snap.data() || {}) as Record<string, unknown>;
        if (String(data.recipientUid || '') !== recipientUid) {
          return { ok: false, status: 403, errorCode: 'FORBIDDEN' };
        }
        await ref.update({ read: true, updatedAt: new Date().toISOString() });
        return { ok: true, status: 200 };
      } catch (err: any) {
        return { ok: false, status: 500, errorCode: err?.code || 'NOTIF_READ_FAILED' };
      }
    },
    async savePendingJobDraft(draft) {
      try {
        await adminDb
          .collection(MICRO_JOB_PENDING_DRAFTS_COLLECTION)
          .doc(draft.invoiceId)
          .set(draft, { merge: false });
        return { ok: true };
      } catch (err: any) {
        return {
          ok: false,
          errorCode: err?.code || 'PENDING_DRAFT_SAVE_FAILED',
          errorMessage: err?.message,
        };
      }
    },
    async getPendingJobDraft(invoiceId) {
      try {
        const snap = await adminDb
          .collection(MICRO_JOB_PENDING_DRAFTS_COLLECTION)
          .doc(invoiceId)
          .get();
        if (!snap.exists) return { ok: true, draft: null };
        return { ok: true, draft: snap.data() as MicroJobPendingDraftRecord };
      } catch (err: any) {
        return {
          ok: false,
          draft: null,
          errorCode: err?.code || 'PENDING_DRAFT_GET_FAILED',
          errorMessage: err?.message,
        };
      }
    },
    async markPendingJobDraftStatus(invoiceId, status, finalizedJobId) {
      try {
        const ref = adminDb.collection(MICRO_JOB_PENDING_DRAFTS_COLLECTION).doc(invoiceId);
        const snap = await ref.get();
        if (!snap.exists) return { ok: false };
        const existingStatus = String((snap.data() || {}).status || '');
        if (existingStatus === 'finalized' && status !== 'finalized') {
          return { ok: true };
        }
        await ref.update({
          status,
          ...(finalizedJobId ? { finalizedJobId } : {}),
          updatedAt: new Date().toISOString(),
        });
        return { ok: true };
      } catch {
        return { ok: false };
      }
    },
  };

  return adapter;
}

/**
 * Strictly RAM-only In-Memory Adapter for local unit & Express API integration tests (Zero Live Firebase Calls).
 */
export function createInMemoryMicroJobAdapter(
  walletAdapter?: MicroJobWalletAdapter,
  workerPayoutAdapter?: MicroJobWorkerPayoutAdapter
): MicroJobStoreAdapter & {
  jobs: Map<string, MicroJobRecord>;
  publicJobs: Map<string, PublicMicroJobItem>;
  idempotencyLocks: Map<string, MicroJobIdempotencyRecord>;
  claims: Map<string, MicroJobClaimRecord>;
  notifications: Map<string, MicroJobNotificationRecord>;
  pendingDrafts: Map<string, MicroJobPendingDraftRecord>;
  failNextAutoApprovalClaimIds: Set<string>;
} {
  const jobs = new Map<string, MicroJobRecord>();
  const publicJobs = new Map<string, PublicMicroJobItem>();
  const idempotencyLocks = new Map<string, MicroJobIdempotencyRecord>();
  const claims = new Map<string, MicroJobClaimRecord>();
  const notifications = new Map<string, MicroJobNotificationRecord>();
  const pendingDrafts = new Map<string, MicroJobPendingDraftRecord>();
  const failNextAutoApprovalClaimIds = new Set<string>();

  const syncPublicProjection = (job: MicroJobRecord) => {
    const projected = toPublicMicroJobItem(job);
    if (projected) {
      publicJobs.set(job.jobId, { ...projected });
    } else {
      publicJobs.delete(job.jobId);
    }
  };

  const paginateDesc = <T>(
    items: T[],
    getSortKey: (item: T) => string,
    getId: (item: T) => string,
    pagination?: MicroJobPaginationOptions,
    defaultLimit = DEFAULT_MICRO_JOB_PAGE_LIMIT
  ): { page: T[]; nextCursor: string; hasMore: boolean } => {
    const limit = clampMicroJobPageLimit(pagination?.limit, defaultLimit);
    const decodedCursor = decodeMicroJobPageCursor(pagination?.cursor);
    const sorted = [...items].sort((a, b) => {
      const cmp = getSortKey(b).localeCompare(getSortKey(a));
      return cmp !== 0 ? cmp : getId(b).localeCompare(getId(a));
    });
    const filtered = decodedCursor
      ? sorted.filter((item) => {
          const cmp = getSortKey(item).localeCompare(decodedCursor.v);
          return cmp < 0 || (cmp === 0 && getId(item).localeCompare(decodedCursor.id) < 0);
        })
      : sorted;
    const hasMore = filtered.length > limit;
    const page = hasMore ? filtered.slice(0, limit) : filtered;
    const last = page.length > 0 ? page[page.length - 1] : null;
    const nextCursor = hasMore && last ? encodeMicroJobPageCursor(getSortKey(last), getId(last)) : '';
    return { page, nextCursor, hasMore };
  };

  const cloneClaim = (c: MicroJobClaimRecord): MicroJobClaimRecord => ({
    ...c,
    proofImageUrl: c.proofImageUrl || c.proofImages?.[0] || c.proofAttachments?.[0]?.url || '',
    ...(c.proofImages ? { proofImages: [...c.proofImages] } : {}),
    ...(c.proofAttachments ? { proofAttachments: c.proofAttachments.map((a) => ({ ...a })) } : {}),
    auditHistory: [...c.auditHistory],
  });

  const settleApprovedClaimPayout = async (
    approvedClaim: MicroJobClaimRecord,
    source: MicroJobWorkerPayoutSource,
    actorUid: string,
    actorEmail: string
  ): Promise<MicroJobClaimRecord> => {
    if (!workerPayoutAdapter) return approvedClaim;
    const attemptIso = new Date().toISOString();
    const payoutRes = await workerPayoutAdapter.creditWorkerRewardAtomically({
      workerUid: approvedClaim.workerUid,
      jobId: approvedClaim.jobId,
      claimId: approvedClaim.claimId,
      numericJobId: approvedClaim.numericJobId,
      jobTitle: approvedClaim.jobTitle,
      amountPoisha: approvedClaim.rewardPerTaskPoisha,
      source,
      actorUid,
    });
    const currentClaim = claims.get(approvedClaim.claimId) || approvedClaim;
    if (currentClaim.status === 'paid') {
      return currentClaim;
    }
    if (payoutRes.ok && payoutRes.walletTxnId) {
      const paidClaim: MicroJobClaimRecord = {
        ...currentClaim,
        status: 'paid',
        payoutEligible: true,
        payoutStatus: 'paid',
        walletTxnId: payoutRes.walletTxnId,
        payoutAmountPoisha: currentClaim.rewardPerTaskPoisha,
        payoutAttemptedAt: attemptIso,
        payoutError: '',
        paidAt: currentClaim.paidAt || attemptIso,
        updatedAt: attemptIso,
        auditHistory: [
          ...currentClaim.auditHistory,
          {
            action: 'paid',
            actorUid,
            actorEmail,
            at: attemptIso,
            note: payoutRes.alreadyPaid
              ? `Reconciled existing wallet payout via ${source} (${payoutRes.walletTxnId})`
              : `Wallet credited via ${source} (${payoutRes.walletTxnId})`,
          },
        ],
      };
      claims.set(paidClaim.claimId, buildPersistedClaimDoc(paidClaim));
      return paidClaim;
    }
    const errMsg = String(payoutRes.messageBn || payoutRes.errorCode || 'Payout failed').slice(0, 300);
    const failedPayoutClaim: MicroJobClaimRecord = {
      ...approvedClaim,
      status: 'verified_pending_payout',
      payoutEligible: true,
      payoutStatus: 'payout_failed_retry_required',
      payoutAmountPoisha: approvedClaim.rewardPerTaskPoisha,
      payoutAttemptedAt: attemptIso,
      payoutError: errMsg,
      updatedAt: attemptIso,
      auditHistory: [
        ...approvedClaim.auditHistory,
        {
          action: 'payout_failed',
          actorUid,
          actorEmail,
          at: attemptIso,
          note: errMsg,
        },
      ],
    };
    claims.set(failedPayoutClaim.claimId, buildPersistedClaimDoc(failedPayoutClaim));
    return failedPayoutClaim;
  };

  const reviewClaimInternal = async (params: {
    claimId: string;
    decision: 'approve' | 'reject';
    rejectionReason?: string;
    reviewNote?: string;
    actorUid: string;
    actorEmail: string;
    actorRole: 'owner' | 'super_admin';
    requireOwnerMatch: boolean;
  }): Promise<{
    ok: boolean;
    status: number;
    alreadyApproved?: boolean;
    alreadyRejected?: boolean;
    claim?: MicroJobClaimRecord;
    errorCode?: string;
    messageBn?: string;
  }> => {
    const claim = claims.get(params.claimId);
    if (!claim) {
      return { ok: false, status: 404, errorCode: 'CLAIM_NOT_FOUND', messageBn: 'টাস্ক প্রমাণটি পাওয়া যায়নি।' };
    }
    if (params.requireOwnerMatch && claim.resellerUid !== params.actorUid) {
      return {
        ok: false,
        status: 403,
        errorCode: 'NOT_JOB_OWNER',
        messageBn: 'শুধুমাত্র এই জবের মালিক নিজের জবের প্রমাণ রিভিউ করতে পারবেন।',
      };
    }
    if (claim.workerUid === params.actorUid) {
      return {
        ok: false,
        status: 403,
        errorCode: 'SELF_REVIEW_FORBIDDEN',
        messageBn: 'কর্মী নিজের জমা দেওয়া টাস্ক প্রমাণ নিজে যাচাই বা অনুমোদন করতে পারবেন না।',
      };
    }
    if (params.decision === 'approve') {
      if (claim.status === 'verified_pending_payout' || claim.status === 'paid') {
        return { ok: true, status: 200, alreadyApproved: true, claim: cloneClaim(claim) };
      }
      if (claim.status === 'rejected') {
        return {
          ok: false,
          status: 409,
          errorCode: 'CLAIM_ALREADY_REJECTED',
          messageBn: 'বাতিল (Rejected) হওয়া টাস্ক পুনরায় অনুমোদন বা পেআউট করা যাবে না।',
        };
      }
      if (claim.status !== 'submitted_pending_verification') {
        return {
          ok: false,
          status: 400,
          errorCode: 'PROOF_NOT_SUBMITTED',
          messageBn: 'কর্মী এখনো কাজের প্রমাণ জমা দেননি।',
        };
      }
      const nowIso = new Date().toISOString();
      const updatedClaim: MicroJobClaimRecord = {
        ...claim,
        status: 'verified_pending_payout',
        payoutEligible: true,
        payoutStatus: 'awaiting_future_payout_system',
        reviewNote: params.reviewNote || '',
        reviewedByUid: params.actorUid,
        reviewedByEmail: params.actorEmail,
        reviewedByRole: params.actorRole,
        reviewedAt: nowIso,
        updatedAt: nowIso,
        auditHistory: [
          ...claim.auditHistory,
          {
            action: 'approved',
            actorUid: params.actorUid,
            actorEmail: params.actorEmail,
            at: nowIso,
            ...(params.reviewNote ? { note: params.reviewNote } : {}),
          },
        ],
      };
      claims.set(params.claimId, buildPersistedClaimDoc(updatedClaim));
      const job = jobs.get(claim.jobId);
      if (job) {
        const updatedJob: MicroJobRecord = {
          ...job,
          completedTasksCount: Math.min(job.jobLimit, job.completedTasksCount + 1),
          updatedAt: nowIso,
        };
        jobs.set(claim.jobId, updatedJob);
        syncPublicProjection(updatedJob);
      }
      const finalClaim = await settleApprovedClaimPayout(
        updatedClaim,
        params.actorRole === 'owner' ? 'owner_manual_approve' : 'admin_manual_approve',
        params.actorUid,
        params.actorEmail
      );
      return { ok: true, status: 200, alreadyApproved: false, claim: cloneClaim(finalClaim) };
    }

    // decision === 'reject'
    if (claim.status === 'rejected') {
      return { ok: true, status: 200, alreadyRejected: true, claim: cloneClaim(claim) };
    }
    if (claim.status === 'verified_pending_payout' || claim.status === 'paid') {
      return {
        ok: false,
        status: 409,
        errorCode: 'CLAIM_ALREADY_APPROVED',
        messageBn: 'ইতিমধ্যেই অনুমোদিত টাস্ক বাতিল (Reject) করা যাবে না।',
      };
    }
    if (claim.status !== 'submitted_pending_verification') {
      return {
        ok: false,
        status: 400,
        errorCode: 'PROOF_NOT_SUBMITTED',
        messageBn: 'কর্মী এখনো কাজের প্রমাণ জমা দেননি।',
      };
    }
    const nowIso = new Date().toISOString();
    const updatedClaim: MicroJobClaimRecord = {
      ...claim,
      status: 'rejected',
      payoutEligible: false,
      payoutStatus: 'ineligible_rejected',
      rejectionReason: params.rejectionReason || '',
      reviewedByUid: params.actorUid,
      reviewedByEmail: params.actorEmail,
      reviewedByRole: params.actorRole,
      reviewedAt: nowIso,
      updatedAt: nowIso,
      auditHistory: [
        ...claim.auditHistory,
        {
          action: 'rejected',
          actorUid: params.actorUid,
          actorEmail: params.actorEmail,
          at: nowIso,
          note: params.rejectionReason || '',
        },
      ],
    };
    claims.set(params.claimId, buildPersistedClaimDoc(updatedClaim));
    return { ok: true, status: 200, alreadyRejected: false, claim: cloneClaim(updatedClaim) };
  };

  const memAdapter: MicroJobStoreAdapter & {
    jobs: Map<string, MicroJobRecord>;
    publicJobs: Map<string, PublicMicroJobItem>;
    idempotencyLocks: Map<string, MicroJobIdempotencyRecord>;
    claims: Map<string, MicroJobClaimRecord>;
    notifications: Map<string, MicroJobNotificationRecord>;
    pendingDrafts: Map<string, MicroJobPendingDraftRecord>;
    failNextAutoApprovalClaimIds: Set<string>;
  } = {
    jobs,
    publicJobs,
    idempotencyLocks,
    claims,
    notifications,
    pendingDrafts,
    failNextAutoApprovalClaimIds,
    walletAdapter,
    workerPayoutAdapter,
    async getJobById(jobId) {
      const job = jobs.get(jobId) || null;
      return { ok: true, job: job ? { ...job, auditHistory: [...job.auditHistory] } : null };
    },
    async listAllJobs(_idToken, pagination) {
      const { page, nextCursor, hasMore } = paginateDesc(
        Array.from(jobs.values()).map((j) => ({ ...j, auditHistory: [...j.auditHistory] })),
        (j) => String(j.createdAt || ''),
        (j) => j.jobId,
        pagination
      );
      return { ok: true, jobs: page, nextCursor, hasMore };
    },
    async listPublicApprovedJobs(_idToken, pagination) {
      const { page, nextCursor, hasMore } = paginateDesc(
        Array.from(publicJobs.values()).map((j) => ({ ...j })),
        (j) => String(j.publishedAt || ''),
        (j) => j.jobId,
        pagination
      );
      return { ok: true, jobs: page, nextCursor, hasMore };
    },
    async listJobsByResellerUid(resellerUid, _idToken, pagination) {
      const own = Array.from(jobs.values())
        .filter((j) => j.resellerUid === resellerUid)
        .map((j) => ({ ...j, auditHistory: [...j.auditHistory] }));
      const { page, nextCursor, hasMore } = paginateDesc(
        own,
        (j) => String(j.createdAt || ''),
        (j) => j.jobId,
        pagination
      );
      return { ok: true, jobs: page, nextCursor, hasMore };
    },
    async getIdempotencyLock(idemId) {
      return { ok: true, lock: idempotencyLocks.get(idemId) || null };
    },
    async createJobAndIdempotency({ job, idempotency }) {
      if (idempotencyLocks.has(idempotency.idemId) || jobs.has(job.jobId)) {
        return { ok: false, status: 409, errorCode: 'ALREADY_EXISTS' };
      }
      idempotencyLocks.set(idempotency.idemId, { ...idempotency });
      jobs.set(job.jobId, { ...job, auditHistory: [...job.auditHistory] });
      syncPublicProjection(job);
      return { ok: true, status: 201 };
    },
    async updateJob({ job }) {
      if (!jobs.has(job.jobId)) return { ok: false, status: 404, errorCode: 'JOB_NOT_FOUND' };
      jobs.set(job.jobId, { ...job, auditHistory: [...job.auditHistory] });
      syncPublicProjection(job);
      return { ok: true, status: 200 };
    },
    async deleteJob({ jobId }) {
      jobs.delete(jobId);
      publicJobs.delete(jobId);
      return { ok: true, status: 200 };
    },
    async getClaimById(claimId) {
      const claim = claims.get(claimId) || null;
      return { ok: true, claim: claim ? cloneClaim(claim) : null };
    },
    async listClaimsByWorkerUid(workerUid, _idToken, pagination) {
      const own = Array.from(claims.values())
        .filter((c) => c.workerUid === workerUid)
        .map(cloneClaim);
      const { page, nextCursor, hasMore } = paginateDesc(
        own,
        (c) => String(c.updatedAt || ''),
        (c) => c.claimId,
        pagination
      );
      return { ok: true, claims: page, nextCursor, hasMore };
    },
    async listClaimsByResellerUid(resellerUid, _idToken, pagination) {
      const own = Array.from(claims.values())
        .filter((c) => c.resellerUid === resellerUid)
        .map(cloneClaim);
      const { page, nextCursor, hasMore } = paginateDesc(
        own,
        (c) => String(c.updatedAt || ''),
        (c) => c.claimId,
        pagination
      );
      return { ok: true, status: 200, claims: page, nextCursor, hasMore };
    },
    async listAllClaimsForAdmin(_idToken, pagination) {
      const all = Array.from(claims.values()).map(cloneClaim);
      const { page, nextCursor, hasMore } = paginateDesc(
        all,
        (c) => String(c.updatedAt || ''),
        (c) => c.claimId,
        pagination
      );
      return { ok: true, claims: page, nextCursor, hasMore };
    },
    async claimJobAtomically({ jobId, workerUid, workerName, workerEmail }) {
      const job = jobs.get(jobId);
      if (!job) {
        return { ok: false, status: 404, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' };
      }
      if (job.resellerUid === workerUid) {
        return {
          ok: false,
          status: 403,
          errorCode: 'SELF_CLAIM_FORBIDDEN',
          messageBn: 'আপনি নিজের পোস্ট করা জবে অংশগ্রহণ করতে পারবেন না।',
        };
      }
      const claimId = `MJC-${jobId}-${workerUid}`;
      const existingClaim = claims.get(claimId);
      if (existingClaim) {
        return { ok: true, status: 200, alreadyClaimed: true, claim: cloneClaim(existingClaim), job: { ...job } };
      }
      if (job.status !== 'approved' || !job.isPublished) {
        return {
          ok: false,
          status: 400,
          errorCode: 'JOB_NOT_ACTIVE',
          messageBn: 'এই জবটি বর্তমানে সক্রিয় নয় বা Pause অবস্থায় রয়েছে।',
        };
      }
      if (job.claimedTasksCount >= job.jobLimit || job.remainingTasksCount <= 0) {
        return {
          ok: false,
          status: 409,
          errorCode: 'JOB_LIMIT_REACHED',
          messageBn: 'এই জবের নির্ধারিত টাস্ক লিমিট ইতিমধ্যেই পূর্ণ হয়ে গেছে।',
        };
      }
      if (job.remainingBudgetPoisha < job.rewardPerTaskPoisha) {
        return {
          ok: false,
          status: 409,
          errorCode: 'INSUFFICIENT_JOB_BUDGET',
          messageBn: 'এই জবের অবশিষ্ট বাজেট শেষ হয়ে গেছে।',
        };
      }

      const nowIso = new Date().toISOString();
      const nextClaimed = job.claimedTasksCount + 1;
      const nextRemainingTasks = Math.max(0, job.jobLimit - nextClaimed);
      const nextRemainingBudgetPoisha = Math.max(0, job.remainingBudgetPoisha - job.rewardPerTaskPoisha);
      const exhausted = nextRemainingTasks <= 0 || nextRemainingBudgetPoisha < job.rewardPerTaskPoisha;

      const updatedJob: MicroJobRecord = {
        ...job,
        claimedTasksCount: nextClaimed,
        remainingTasksCount: nextRemainingTasks,
        remainingBudgetPoisha: nextRemainingBudgetPoisha,
        remainingBudgetBdt: poishaToBdtNumber(nextRemainingBudgetPoisha),
        status: exhausted ? 'completed' : 'approved',
        isPublished: !exhausted,
        updatedAt: nowIso,
      };
      const jobImageSnapshot = sanitizeJobThumbnailSnapshot(job.imageUrl);
      const newClaim: MicroJobClaimRecord = {
        claimId,
        jobId: job.jobId,
        numericJobId: job.numericJobId,
        jobTitle: job.title,
        jobLink: job.jobLink,
        ...(jobImageSnapshot ? { jobImageUrl: jobImageSnapshot } : {}),
        resellerUid: job.resellerUid,
        workerUid,
        workerName,
        workerEmail,
        rewardPerTaskPoisha: job.rewardPerTaskPoisha,
        rewardPerTaskBdt: job.rewardPerTaskBdt,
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
            actorUid: workerUid,
            actorEmail: workerEmail,
            at: nowIso,
          },
        ],
      };
      jobs.set(jobId, updatedJob);
      syncPublicProjection(updatedJob);
      claims.set(claimId, buildPersistedClaimDoc(newClaim));
      return { ok: true, status: 201, alreadyClaimed: false, claim: cloneClaim(newClaim), job: updatedJob };
    },
    async claimAndSubmitProofAtomically({
      jobId,
      workerUid,
      workerName,
      workerEmail,
      proofText,
      proofUrl,
      proofImageUrl,
      proofImages,
      proofAttachments,
    }) {
      const job = jobs.get(jobId);
      if (!job) {
        return { ok: false, status: 404, errorCode: 'JOB_NOT_FOUND', messageBn: 'জবটি পাওয়া যায়নি।' };
      }
      if (job.resellerUid === workerUid) {
        return {
          ok: false,
          status: 403,
          errorCode: 'SELF_CLAIM_FORBIDDEN',
          messageBn: 'আপনি নিজের পোস্ট করা জবে অংশগ্রহণ বা প্রমাণ জমা দিতে পারবেন না।',
        };
      }
      const claimId = `MJC-${jobId}-${workerUid}`;
      const existingClaim = claims.get(claimId);
      const nowIso = new Date().toISOString();
      const autoApproveAt = computeAutoApproveAtIso(nowIso);
      const jobImageSnapshot = sanitizeJobThumbnailSnapshot(job.imageUrl);

      if (existingClaim) {
        if (existingClaim.status !== 'claimed') {
          return {
            ok: false,
            status: 409,
            errorCode: 'PROOF_ALREADY_SUBMITTED',
            claim: cloneClaim(existingClaim),
            messageBn: 'আপনার কাজের প্রমাণ ইতিমধ্যেই জমা হয়েছে এবং তা আর পরিবর্তন করা যাবে না।',
          };
        }
        const updatedClaim: MicroJobClaimRecord = {
          ...existingClaim,
          ...(!existingClaim.jobImageUrl && jobImageSnapshot ? { jobImageUrl: jobImageSnapshot } : {}),
          proofText,
          proofUrl,
          proofImageUrl: proofImageUrl || proofImages[0] || '',
          ...(proofImages.length > 0 ? { proofImages: [...proofImages] } : {}),
          ...(proofAttachments && proofAttachments.length > 0 ? { proofAttachments: proofAttachments.map((a) => ({ ...a })) } : {}),
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: nowIso,
          autoApproveAt,
          updatedAt: nowIso,
          auditHistory: [
            ...existingClaim.auditHistory,
            {
              action: 'proof_submitted',
              actorUid: workerUid,
              actorEmail: existingClaim.workerEmail,
              at: nowIso,
              note:
                proofImages.length > 0
                  ? `Proof text & ${proofImages.length} screenshot(s) submitted`
                  : 'Proof text submitted',
            },
          ],
        };
        const persisted = buildPersistedClaimDoc(updatedClaim);
        if (estimateFirestoreDocumentBytes(persisted as unknown as Record<string, unknown>) > MAX_MICRO_JOB_FIRESTORE_DOC_BYTES) {
          return {
            ok: false,
            status: 400,
            errorCode: 'PROOF_PAYLOAD_TOO_LARGE',
            messageBn: 'প্রমাণের মোট সাইজ ডাটাবেজের নিরাপদ সীমা অতিক্রম করেছে। অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।',
          };
        }
        claims.set(claimId, persisted);
        return { ok: true, status: 201, claim: cloneClaim(updatedClaim), job: { ...job }, jobCompletedNow: false };
      }

      if (job.status !== 'approved' || !job.isPublished) {
        return {
          ok: false,
          status: 400,
          errorCode: 'JOB_NOT_ACTIVE',
          messageBn: 'এই জবটি বর্তমানে সক্রিয় নয় বা Pause অবস্থায় রয়েছে।',
        };
      }
      if (job.claimedTasksCount >= job.jobLimit || job.remainingTasksCount <= 0) {
        return {
          ok: false,
          status: 409,
          errorCode: 'JOB_LIMIT_REACHED',
          messageBn: 'এই জবের নির্ধারিত টাস্ক লিমিট ইতিমধ্যেই পূর্ণ হয়ে গেছে।',
        };
      }
      if (job.remainingBudgetPoisha < job.rewardPerTaskPoisha) {
        return {
          ok: false,
          status: 409,
          errorCode: 'INSUFFICIENT_JOB_BUDGET',
          messageBn: 'এই জবের অবশিষ্ট বাজেট শেষ হয়ে গেছে।',
        };
      }

      const nextClaimed = job.claimedTasksCount + 1;
      const nextRemainingTasks = Math.max(0, job.jobLimit - nextClaimed);
      const nextRemainingBudgetPoisha = Math.max(0, job.remainingBudgetPoisha - job.rewardPerTaskPoisha);
      const exhausted = nextRemainingTasks <= 0 || nextRemainingBudgetPoisha < job.rewardPerTaskPoisha;

      const updatedJob: MicroJobRecord = {
        ...job,
        claimedTasksCount: nextClaimed,
        remainingTasksCount: nextRemainingTasks,
        remainingBudgetPoisha: nextRemainingBudgetPoisha,
        remainingBudgetBdt: poishaToBdtNumber(nextRemainingBudgetPoisha),
        status: exhausted ? 'completed' : 'approved',
        isPublished: !exhausted,
        updatedAt: nowIso,
      };

      const newClaim: MicroJobClaimRecord = {
        claimId,
        jobId: job.jobId,
        numericJobId: job.numericJobId,
        jobTitle: job.title,
        jobLink: job.jobLink,
        ...(jobImageSnapshot ? { jobImageUrl: jobImageSnapshot } : {}),
        resellerUid: job.resellerUid,
        workerUid,
        workerName,
        workerEmail,
        rewardPerTaskPoisha: job.rewardPerTaskPoisha,
        rewardPerTaskBdt: job.rewardPerTaskBdt,
        status: 'submitted_pending_verification',
        payoutEligible: false,
        payoutStatus: 'not_eligible',
        proofText,
        proofUrl,
        proofImageUrl: proofImageUrl || proofImages[0] || '',
        ...(proofImages.length > 0 ? { proofImages: [...proofImages] } : {}),
        ...(proofAttachments && proofAttachments.length > 0 ? { proofAttachments: proofAttachments.map((a) => ({ ...a })) } : {}),
        rejectionReason: '',
        reviewNote: '',
        reviewedByUid: '',
        reviewedByEmail: '',
        reviewedAt: '',
        claimedAt: nowIso,
        submittedAt: nowIso,
        autoApproveAt,
        updatedAt: nowIso,
        auditHistory: [
          {
            action: 'claimed',
            actorUid: workerUid,
            actorEmail: workerEmail,
            at: nowIso,
          },
          {
            action: 'proof_submitted',
            actorUid: workerUid,
            actorEmail: workerEmail,
            at: nowIso,
            note:
              proofImages.length > 0
                ? `Proof text & ${proofImages.length} screenshot(s) submitted`
                : 'Proof text submitted',
          },
        ],
      };

      const persisted = buildPersistedClaimDoc(newClaim);
      if (estimateFirestoreDocumentBytes(persisted as unknown as Record<string, unknown>) > MAX_MICRO_JOB_FIRESTORE_DOC_BYTES) {
        return {
          ok: false,
          status: 400,
          errorCode: 'PROOF_PAYLOAD_TOO_LARGE',
          messageBn: 'প্রমাণের মোট সাইজ ডাটাবেজের নিরাপদ সীমা অতিক্রম করেছে। অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।',
        };
      }

      jobs.set(jobId, updatedJob);
      syncPublicProjection(updatedJob);
      claims.set(claimId, persisted);
      return {
        ok: true,
        status: 201,
        claim: cloneClaim(newClaim),
        job: updatedJob,
        jobCompletedNow: exhausted,
      };
    },
    async updateClaimProof({ claim }) {
      if (!claims.has(claim.claimId)) return { ok: false, status: 404, errorCode: 'CLAIM_NOT_FOUND' };
      const persisted = buildPersistedClaimDoc(claim);
      if (estimateFirestoreDocumentBytes(persisted as unknown as Record<string, unknown>) > MAX_MICRO_JOB_FIRESTORE_DOC_BYTES) {
        return { ok: false, status: 400, errorCode: 'PROOF_PAYLOAD_TOO_LARGE' };
      }
      claims.set(claim.claimId, persisted);
      return { ok: true, status: 200 };
    },
    async reviewClaimForAdmin({ claimId, decision, rejectionReason, reviewNote, adminUid, adminEmail }) {
      return reviewClaimInternal({
        claimId,
        decision,
        rejectionReason,
        reviewNote,
        actorUid: adminUid,
        actorEmail: adminEmail,
        actorRole: 'super_admin',
        requireOwnerMatch: false,
      });
    },
    async reviewClaimByOwner({ claimId, decision, rejectionReason, reviewNote, ownerUid, ownerEmail }) {
      return reviewClaimInternal({
        claimId,
        decision,
        rejectionReason,
        reviewNote,
        actorUid: ownerUid,
        actorEmail: ownerEmail,
        actorRole: 'owner',
        requireOwnerMatch: true,
      });
    },
    async processDueAutoApprovals({ nowMs, limit = 50, cursorClaimId }) {
      const batchSize = Math.max(1, Math.min(100, Math.trunc(limit || 50)));
      const cutoffIso = new Date(nowMs).toISOString();

      // Mirrors indexed query: status == 'submitted_pending_verification' AND autoApproveAt <= cutoffIso ORDER BY autoApproveAt ASC, claimId ASC
      const allDueSorted = Array.from(claims.values())
        .filter(
          (c) =>
            c.status === 'submitted_pending_verification' &&
            Boolean(c.autoApproveAt) &&
            String(c.autoApproveAt) <= cutoffIso
        )
        .sort((a, b) => {
          const cmp = String(a.autoApproveAt || '').localeCompare(String(b.autoApproveAt || ''));
          return cmp !== 0 ? cmp : a.claimId.localeCompare(b.claimId);
        });

      let filteredDue = allDueSorted;
      const decodedCursor = decodeAutoApprovalCursor(cursorClaimId);
      if (decodedCursor) {
        filteredDue = allDueSorted.filter((c) => {
          const cmp = String(c.autoApproveAt || '').localeCompare(decodedCursor.autoApproveAt);
          return cmp > 0 || (cmp === 0 && c.claimId.localeCompare(decodedCursor.claimId) > 0);
        });
      } else if (cursorClaimId) {
        const cursorDoc = claims.get(cursorClaimId);
        if (cursorDoc && cursorDoc.autoApproveAt) {
          filteredDue = allDueSorted.filter((c) => {
            const cmp = String(c.autoApproveAt || '').localeCompare(String(cursorDoc.autoApproveAt || ''));
            return cmp > 0 || (cmp === 0 && c.claimId.localeCompare(cursorDoc.claimId) > 0);
          });
        }
      }

      const sliceWithExtra = filteredDue.slice(0, batchSize + 1);
      const hasMore = sliceWithExtra.length > batchSize;
      const pageItems = hasMore ? sliceWithExtra.slice(0, batchSize) : sliceWithExtra;
      const lastItem = pageItems.length > 0 ? pageItems[pageItems.length - 1] : null;
      const nextCursor =
        hasMore && lastItem && lastItem.autoApproveAt
          ? encodeAutoApprovalCursor(lastItem.autoApproveAt, lastItem.claimId)
          : '';

      let checkedCount = 0;
      let approvedCount = 0;
      let paidCount = 0;
      let pendingPayoutCount = 0;
      let payoutFailedCount = 0;
      let skippedCount = 0;
      let failedClaimCount = 0;
      const failedClaimIds: string[] = [];
      const processedClaimIds: string[] = [];

      for (const candidate of pageItems) {
        checkedCount += 1;
        const fresh = claims.get(candidate.claimId);
        if (!fresh || !isClaimDueForAutoApproval(fresh, nowMs)) {
          skippedCount += 1;
          continue;
        }

        try {
          if (failNextAutoApprovalClaimIds.has(fresh.claimId)) {
            failNextAutoApprovalClaimIds.delete(fresh.claimId);
            throw new Error(`Simulated transient Firestore transaction failure for ${fresh.claimId}`);
          }

          const autoIso = new Date(nowMs).toISOString();
          const updatedClaim: MicroJobClaimRecord = {
            ...fresh,
            status: 'verified_pending_payout',
            payoutEligible: true,
            payoutStatus: 'awaiting_future_payout_system',
            reviewedByUid: 'system:auto_24h',
            reviewedByEmail: 'auto-approval-24h@system.local',
            reviewedByRole: 'auto_24h',
            reviewedAt: autoIso,
            autoApproved: true,
            autoApprovedAt: autoIso,
            updatedAt: autoIso,
            auditHistory: [
              ...fresh.auditHistory,
              {
                action: 'auto_approved_24h',
                actorUid: 'system:auto_24h',
                actorEmail: 'auto-approval-24h@system.local',
                at: autoIso,
                note: 'Unconditional 24-hour automatic approval',
              },
            ],
          };
          claims.set(fresh.claimId, buildPersistedClaimDoc(updatedClaim));

          const job = jobs.get(fresh.jobId);
          if (job) {
            const updatedJob: MicroJobRecord = {
              ...job,
              completedTasksCount: Math.min(job.jobLimit, job.completedTasksCount + 1),
              updatedAt: autoIso,
            };
            jobs.set(job.jobId, updatedJob);
            syncPublicProjection(updatedJob);
          }

          approvedCount += 1;
          processedClaimIds.push(fresh.claimId);

          const finalClaim = await settleApprovedClaimPayout(
            updatedClaim,
            'auto_24h_approve',
            'system:auto_24h',
            'auto-approval-24h@system.local'
          );

          if (finalClaim.status === 'paid') paidCount += 1;
          else if (finalClaim.payoutStatus === 'payout_failed_retry_required') payoutFailedCount += 1;
          else pendingPayoutCount += 1;

          await Promise.all([
            emitMicroJobNotificationSafe(memAdapter, {
              recipientUid: finalClaim.workerUid,
              audience: 'worker',
              eventType: 'proof_auto_approved_24h',
              entityId: finalClaim.claimId,
              jobId: finalClaim.jobId,
              claimId: finalClaim.claimId,
              titleBn: '২৪ ঘণ্টা পর কাজ অটো-অ্যাপ্রুভ হয়েছে',
              titleEn: 'Task auto-approved after 24 hours',
              messageBn:
                finalClaim.status === 'paid'
                  ? `জব #${finalClaim.numericJobId} (${finalClaim.jobTitle}) ২৪ ঘণ্টা পূর্ণ হওয়ায় স্বয়ংক্রিয়ভাবে অনুমোদিত হয়েছে এবং ৳${finalClaim.rewardPerTaskBdt.toFixed(2)} ওয়ালেটে যুক্ত হয়েছে।`
                  : `জব #${finalClaim.numericJobId} (${finalClaim.jobTitle}) ২৪ ঘণ্টা পূর্ণ হওয়ায় স্বয়ংক্রিয়ভাবে অনুমোদিত হয়েছে (৳${finalClaim.rewardPerTaskBdt.toFixed(2)} পেআউট প্রক্রিয়াধীন)।`,
              messageEn:
                finalClaim.status === 'paid'
                  ? `Job #${finalClaim.numericJobId} (${finalClaim.jobTitle}) was auto-approved after 24h and ৳${finalClaim.rewardPerTaskBdt.toFixed(2)} was credited to your wallet.`
                  : `Job #${finalClaim.numericJobId} (${finalClaim.jobTitle}) was auto-approved after 24h (৳${finalClaim.rewardPerTaskBdt.toFixed(2)} payout queued).`,
              nowIso: autoIso,
            }),
            emitMicroJobNotificationSafe(memAdapter, {
              recipientUid: finalClaim.resellerUid,
              audience: 'owner',
              eventType: 'owner_proof_auto_approved_24h',
              entityId: finalClaim.claimId,
              jobId: finalClaim.jobId,
              claimId: finalClaim.claimId,
              titleBn: '২৪ ঘণ্টা পেরিয়ে যাওয়ায় প্রমাণ অটো-অ্যাপ্রুভ হয়েছে',
              titleEn: 'Submitted proof auto-approved after 24h',
              messageBn: `জব #${finalClaim.numericJobId} (${finalClaim.jobTitle})-এর একটি জমা দেওয়া প্রমাণ ২৪ ঘণ্টার মধ্যে রিভিউ না করায় স্বয়ংক্রিয়ভাবে অনুমোদিত হয়েছে।`,
              messageEn: `A proof submission for job #${finalClaim.numericJobId} (${finalClaim.jobTitle}) was auto-approved after 24 hours without manual review.`,
              nowIso: autoIso,
            }),
          ]);
        } catch {
          failedClaimCount += 1;
          failedClaimIds.push(fresh.claimId);
        }
      }

      return {
        ok: true,
        checkedCount,
        approvedCount,
        paidCount,
        pendingPayoutCount,
        payoutFailedCount,
        skippedCount,
        failedClaimCount,
        failedClaimIds,
        processedClaimIds,
        hasMore,
        nextCursor,
        messageBn: `অটো-অ্যাপ্রুভাল সম্পন্ন: ${approvedCount}টি অনুমোদিত (${paidCount}টি পেইড, ${pendingPayoutCount}টি পেআউট প্রক্রিয়াধীন, ${payoutFailedCount}টি রিট্রাই প্রয়োজন${failedClaimCount > 0 ? `, ${failedClaimCount}টি ক্লেইম ব্যর্থ` : ''})।`,
      };
    },
    async retryClaimPayoutForAdmin({ claimId, adminUid, adminEmail }) {
      if (!workerPayoutAdapter) {
        return {
          ok: false,
          status: 400,
          errorCode: 'WORKER_PAYOUT_ADAPTER_DISABLED',
          messageBn:
            'অটোমেটিক ওয়ালেট পেআউট বর্তমানে নিরাপত্তাজনিত কারণে নিষ্ক্রিয় রয়েছে (MICRO_JOB_AUTO_PAYOUTS_ENABLED=false)।',
        };
      }
      const claim = claims.get(claimId);
      if (!claim) {
        return { ok: false, status: 404, errorCode: 'CLAIM_NOT_FOUND', messageBn: 'টাস্ক প্রমাণটি পাওয়া যায়নি।' };
      }
      if (claim.status === 'paid') {
        return { ok: true, status: 200, alreadyPaid: true, claim: cloneClaim(claim) };
      }
      if (claim.status !== 'verified_pending_payout') {
        return {
          ok: false,
          status: 400,
          errorCode: 'CLAIM_NOT_ELIGIBLE_FOR_PAYOUT',
          messageBn: 'শুধুমাত্র অনুমোদিত (Approved) টাস্কের পেআউট রিট্রাই করা যাবে।',
        };
      }
      const settled = await settleApprovedClaimPayout(claim, 'admin_payout_retry', adminUid, adminEmail);
      if (settled.status !== 'paid') {
        return {
          ok: false,
          status: 500,
          claim: cloneClaim(settled),
          errorCode: 'PAYOUT_RETRY_FAILED',
          messageBn: settled.payoutError || 'পেআউট রিট্রাই ব্যর্থ হয়েছে।',
        };
      }
      return { ok: true, status: 200, alreadyPaid: false, claim: cloneClaim(settled) };
    },
    async upsertNotification(notif) {
      if (!notifications.has(notif.notifId)) {
        notifications.set(notif.notifId, { ...notif });
      }
      return { ok: true };
    },
    async listNotificationsByRecipientUid(recipientUid, _idToken, pagination) {
      const own = Array.from(notifications.values())
        .filter((n) => n.recipientUid === recipientUid)
        .map((n) => ({ ...n }));
      const { page, nextCursor, hasMore } = paginateDesc(
        own,
        (n) => String(n.createdAt || ''),
        (n) => n.notifId,
        pagination,
        60
      );
      return { ok: true, notifications: page, nextCursor, hasMore };
    },
    async markNotificationRead(notifId, recipientUid) {
      const existing = notifications.get(notifId);
      if (!existing) return { ok: false, status: 404, errorCode: 'NOTIF_NOT_FOUND' };
      if (existing.recipientUid !== recipientUid) return { ok: false, status: 403, errorCode: 'FORBIDDEN' };
      notifications.set(notifId, { ...existing, read: true, updatedAt: new Date().toISOString() });
      return { ok: true, status: 200 };
    },
    async savePendingJobDraft(draft) {
      pendingDrafts.set(draft.invoiceId, { ...draft });
      return { ok: true };
    },
    async getPendingJobDraft(invoiceId) {
      const found = pendingDrafts.get(invoiceId);
      return { ok: true, draft: found ? { ...found } : null };
    },
    async markPendingJobDraftStatus(invoiceId, status, finalizedJobId) {
      const existing = pendingDrafts.get(invoiceId);
      if (!existing) return { ok: false };
      if (existing.status === 'finalized' && status !== 'finalized') {
        return { ok: true };
      }
      pendingDrafts.set(invoiceId, {
        ...existing,
        status,
        ...(finalizedJobId ? { finalizedJobId } : {}),
        updatedAt: new Date().toISOString(),
      });
      return { ok: true };
    },
  };

  return memAdapter;
}
